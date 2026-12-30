'use strict';

const dns = require('node:dns/promises');
const https = require('node:https');
const { BlockList, isIP } = require('node:net');
const { fail } = require('./common.cjs');

const TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 3;
const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  PRIVATE.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])
  PRIVATE.addSubnet(network, prefix, 'ipv6');
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');

function isPublic(address) {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, 'ipv4');
  return family === 6 && GLOBAL_V6.check(address, 'ipv6') && !PRIVATE.check(address, 'ipv6');
}

const allowed = (host, hosts) =>
  hosts.some((entry) => (entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry));

function checkedUrl(raw, hosts) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(502, 'read_failed', 'Unreadable address.');
  }
  const plain = url.protocol === 'https:' && !url.username && !url.password && !url.port;
  if (!plain || !allowed(url.hostname, hosts)) fail(502, 'read_failed', `Address not allowed: ${url.hostname}`);
  return url;
}

async function publicAddresses(host) {
  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length || !addresses.every(({ address }) => isPublic(address)))
    fail(502, 'read_failed', `Private address: ${host}`);
  return addresses;
}

function request(url, addresses, headers, signal) {
  // The socket may only use the addresses checked above, so a second DNS answer cannot redirect it.
  const lookup = (_host, options, callback) => {
    const usable = options.family ? addresses.filter(({ family }) => family === options.family) : addresses;
    if (!usable.length)
      return callback(Object.assign(new Error('No checked address for this family.'), { code: 'EAI_ADDRFAMILY' }));
    return options.all ? callback(null, usable) : callback(null, usable[0].address, usable[0].family);
  };
  return new Promise((resolve, reject) => {
    https
      .request(url, { agent: false, headers, signal, lookup, servername: url.hostname }, resolve)
      .once('error', reject)
      .end();
  });
}

const headersFor = (accept) => ({
  accept,
  'accept-language': 'en',
  'user-agent': 'Mozilla/5.0 (compatible; TREK plugin link preview)',
});

// Where a link leads, or '' if nowhere. Its body is not read and nothing is asked of that address, so it can be any: the caller has to
// check whether it is one it wants.
async function redirectOf(raw, hosts, timeout = TIMEOUT_MS) {
  const url = checkedUrl(raw, hosts);
  const response = await request(url, await publicAddresses(url.hostname), headersFor('text/html'), AbortSignal.timeout(timeout));
  response.destroy();
  const { statusCode: status, headers } = response;
  return status >= 300 && status < 400 && headers.location ? new URL(headers.location, url).href : '';
}

// The only way this plugin reads another website: HTTPS, a host on the platform's own list, never an address inside the server's
// network, and all of that checked again after every redirect.
async function fetchAllowed(raw, { hosts, accept, types, maxBytes, timeout = TIMEOUT_MS }) {
  const signal = AbortSignal.timeout(timeout);
  const headers = headersFor(accept);
  let url = checkedUrl(raw, hosts);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await request(url, await publicAddresses(url.hostname), headers, signal);
    const {
      statusCode: status,
      headers: { location },
    } = response;
    if (status >= 300 && status < 400 && location) {
      response.destroy();
      url = checkedUrl(new URL(location, url).href, hosts);
      continue;
    }
    const contentType = String(response.headers['content-type'] ?? '');
    const type = contentType.split(';')[0].trim().toLowerCase();
    if (status !== 200 || !types.includes(type)) {
      response.destroy();
      fail(502, 'read_failed', `${url.hostname} answered ${status} ${type}`, status);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxBytes) {
        response.destroy();
        fail(502, 'read_failed', `${url.hostname} sent too much`);
      }
      chunks.push(chunk);
    }
    return { url, type, contentType, bytes: Buffer.concat(chunks) };
  }
  return fail(502, 'read_failed', 'Too many redirects.');
}

module.exports = { fetchAllowed, isPublic, redirectOf };
