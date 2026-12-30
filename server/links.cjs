'use strict';

const { fetchAllowed, redirectOf } = require('./fetch.cjs');
const { pageInfo } = require('../shared/page-info.cjs');
const { isShort, platformOf: siteRow, siteOf } = require('../shared/platforms.cjs');

const MAX_PAGE_BYTES = 6_000_000;
const MAX_IMAGE_BYTES = 1_500_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// `page` turns a pasted link into the one address the server reads, built from the listing's own number, or null.
const PLATFORMS = [
  {
    id: 'airbnb',
    hosts: ['www.airbnb.com'],
    images: ['a0.muscache.com'],
    page: ({ hostname, pathname }) => {
      const id =
        /^([a-z-]+\.)?airbnb\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(hostname) &&
        /^\/rooms\/(?:plus\/)?(\d+)/.exec(pathname)?.[1];
      return id ? `https://www.airbnb.com/rooms/${id}` : null;
    },
    shrink: (image) => image.searchParams.set('im_w', '1440'),
  },
  {
    id: 'jalan',
    hosts: ['www.jalan.net'],
    images: ['cdn.jalan.jp', 'www.jalan.net'],
    page: ({ hostname, pathname }) => {
      const id = /^(www\.)?jalan\.net$/.test(hostname) && /^\/yad(\d{6})(?:\/|$)/.exec(pathname)?.[1];
      return id ? `https://www.jalan.net/yad${id}/` : null;
    },
  },
  {
    id: 'trip',
    hosts: ['www.trip.com'],
    images: ['*.tripcdn.com'],
    page: ({ hostname, pathname }) => {
      const path =
        /^[a-z]+\.trip\.com$/.test(hostname) && /^\/hotels\/[\w-]+-hotel-detail-\d+\/[\w-]*/.exec(pathname)?.[0];
      return path ? `https://www.trip.com${path.replace(/\/?$/, '/')}` : null;
    },
  },
  {
    id: 'rakuten',
    hosts: ['travel.rakuten.co.jp'],
    images: ['trvimg.r10s.jp'],
    page: ({ hostname, pathname }) => {
      const id =
        /^((hotel\.)?travel|img\.travel)\.rakuten\.co\.jp$/.test(hostname) &&
        /^\/(?:HOTEL|hotelinfo\/plan|hotelinfo)\/(\d+)/.exec(pathname)?.[1];
      return id ? `https://travel.rakuten.co.jp/HOTEL/${id}/${id}.html` : null;
    },
    name_of: (title) => title.replace(/^楽天トラベル\s*[:：]\s*/, '').replace(/\s*宿泊予約\s*$/, ''),
  },
];

function platformOf(raw) {
  const url = new URL(raw);
  const platform = PLATFORMS.find((entry) => entry.page(url));
  return {
    platform: platform ?? null,
    page: platform?.page(url) ?? null,
    site: siteOf(raw)[1],
  };
}

const decodeEntities = (value) =>
  value.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_all, dec, hex, name) =>
    name
      ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name.toLowerCase()]
      : String.fromCodePoint(Math.min(dec ? Number(dec) : parseInt(hex, 16), 0x10ffff)),
  );

function decodePage(bytes, contentType) {
  const label =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.toString('latin1', 0, 4096))?.[1];
  try {
    return new TextDecoder(label ?? 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('utf8');
  }
}

function parsePage(html) {
  const ld = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].flatMap(
    ([, json]) => {
      // Jalan leaves raw line breaks inside strings, which JSON.parse refuses.
      try {
        return [JSON.parse(json.replace(/[\u0000-\u001f]+/g, ' '))];
      } catch {
        return [];
      }
    },
  );
  const og = Object.fromEntries(
    [...html.matchAll(/<meta\b[^>]*>/gi)].flatMap(([tag]) => {
      const property = /(?:property|name)=["']og:([\w:]+)["']/i.exec(tag)?.[1];
      const content = /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
      return property && content ? [[property, decodeEntities(content[1] ?? content[2])]] : [];
    }),
  );
  return { ld, og };
}

// The short link of a map says nothing itself. Where it leads does, and the form takes the place from that address; it is never opened.
async function readShort(raw, log) {
  const { id: platform, short } = siteRow(raw);
  const { pathname, search } = new URL(raw);
  const known = { platform, site: siteOf(raw)[1] };
  try {
    const target = await redirectOf(`https://${short}${pathname}${search}`, [short]);
    if (target && /^https?:/.test(target) && siteRow(target)?.id === platform && !isShort(target)) return { ...known, target };
    log.warn(`Could not read a short link of ${platform}: it does not lead to the map`);
  } catch (error) {
    log.warn(`Could not read a short link of ${platform}: ${error.message}`);
  }
  return { ...known, failed: true };
}

async function readLink(raw, log) {
  if (isShort(raw)) return readShort(raw, log);
  const { platform, page, site } = platformOf(raw);
  if (!platform) return { platform: null, site };
  try {
    const { bytes, contentType, url } = await fetchAllowed(page, {
      hosts: platform.hosts,
      accept: 'text/html',
      types: ['text/html'],
      maxBytes: MAX_PAGE_BYTES,
    });
    const info = pageInfo({ url: url.href, ...parsePage(decodePage(bytes, contentType)) });
    if (platform.name_of) info.name = platform.name_of(info.name);
    // A listing that no longer exists still answers with the site's generic page, which carries neither of these.
    if (!info.name || !(info.address || info.rating || info.image))
      return { platform: platform.id, site, failed: true };
    return { platform: platform.id, site, ...info, image: await readImage(info.image, platform, log) };
  } catch (error) {
    log.warn(`Could not read ${platform.id}: ${error.message}`);
    return { platform: platform.id, site, failed: true };
  }
}

// A missing picture never costs the rest of what was read.
async function readImage(raw, platform, log) {
  if (!raw) return '';
  try {
    const url = new URL(raw);
    platform.shrink?.(url);
    const { bytes, type } = await fetchAllowed(url.href, {
      hosts: platform.images,
      accept: 'image/jpeg,image/png,image/webp',
      types: IMAGE_TYPES,
      maxBytes: MAX_IMAGE_BYTES,
    });
    return `data:${type};base64,${bytes.toString('base64')}`;
  } catch (error) {
    log.warn(`Could not read a ${platform.id} picture: ${error.message}`);
    return '';
  }
}

module.exports = { PLATFORMS, platformOf, readLink };
