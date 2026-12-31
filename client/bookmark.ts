import { pageInfo } from '../shared/page-info.cjs';
import type { ReadResult } from './api';
import { t, tFor } from './i18n';
import manifest from '../trek-plugin.json';

// Runs on the lodging site itself: collects what the page says about itself, plus its picture, and copies it. It reads only
// the page the person has open and sends nothing anywhere. `at` is where the map in the heading of a Booking.com page points:
// the place itself, while maps further down may be of others.
const script = (done: string, failed: string) => `(async()=>{const ld=[],og={};
for(const s of document.querySelectorAll('script[type="application/ld+json"]'))try{ld.push(JSON.parse(s.textContent))}catch{}
for(const m of document.querySelectorAll('meta[property^="og:"]'))og[m.getAttribute("property").slice(3)]=m.content;
const at=[...document.querySelectorAll('[id^="map_trigger_header"][data-atlas-latlng]')].map((e)=>e.getAttribute("data-atlas-latlng"));
let image="";try{const b=await createImageBitmap(await(await fetch(new URL(og.image,location.href))).blob()),c=document.createElement("canvas"),k=Math.min(1,1600/b.width);
c.width=b.width*k;c.height=b.height*k;c.getContext("2d").drawImage(b,0,0,c.width,c.height);image=c.toDataURL("image/jpeg",.8)}catch{}
const text=JSON.stringify({clip:"${manifest.id}",url:location.origin+location.pathname,title:document.title,og,ld,at,image});let ok=true;
try{await navigator.clipboard.writeText(text)}catch{const a=document.createElement("textarea");a.value=text;document.body.append(a);a.select();ok=document.execCommand("copy");a.remove()}
const d=document.createElement("div");d.textContent=ok?${JSON.stringify(done)}:${JSON.stringify(failed)};d.setAttribute("role","alert");
d.style.cssText="position:fixed;z-index:2147483647;top:20px;right:20px;padding:12px 18px;border-radius:12px;background:#111827;color:#fff;font:500 15px system-ui";
document.body.append(d);setTimeout(()=>d.remove(),4000)})()`;

// It goes on speaking the language it was dragged in.
export const bookmarkHref = () => {
  const done = t('已复制，请回到 {app} 粘贴', 'Copied. Go back to {app} and paste', { app: manifest.name });
  const code = script(done, t('复制失败，请重试', 'Could not copy. Try again'));
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ''))}`;
};

// The bookmark under the one name it has everywhere. What it copies does not depend on that, so one installed under another goes on
// working.
export const bookmarkName = () => t('{app} 一键拾取', '{app} Quick Pick', { app: manifest.name });

// What a browser calls its bar, how to bring that up, and what adding a bookmark by hand is called there. Safari has no such entry. The
// words are those of the browsers themselves, read 2026-12-30.
export function wordsOf(userAgent: string) {
  const words = (bar: string, add: string, url: string, hint: string) => ({ bar, add, url, hint });
  const keys = (bar: string) =>
    t('{bar}没有显示？Mac 按 ⌘⇧B，Windows 和 Linux 按 Ctrl+Shift+B。', 'No {bar}? Press ⌘⇧B on a Mac, or Ctrl+Shift+B on Windows and Linux.', {
      bar,
    });
  const url = t('“网址”', '“URL”');
  if (/ Edg\//.test(userAgent)) {
    const bar = tFor('Edge', '收藏夹栏', 'favorites bar');
    return words(bar, tFor('Edge', '“添加页面”', '“Add page”'), tFor('Edge', '“URL”', '“URL”'), keys(bar));
  }
  if (/ Firefox\//.test(userAgent)) {
    const bar = t('书签工具栏', 'bookmarks toolbar');
    return words(bar, t('“新建书签”', '“Add Bookmark”'), url, keys(bar));
  }
  if (/ Version\/.* Safari\//.test(userAgent)) {
    const bar = tFor('Safari', '个人收藏栏', 'favorites bar');
    const hint = t('{bar}没有显示？选取“显示”>“显示个人收藏栏”。', 'No {bar}? Choose View > Show Favorites Bar.', { bar });
    return words(bar, '', t('“地址”', '“Address”'), hint);
  }
  const bar = t('书签栏', 'bookmarks bar');
  // Others built on Chrome add a name of their own.
  if (/ Chrome\/\S+ Safari\/\S+$/.test(userAgent)) return words(bar, tFor('Chrome', '“添加网页”', '“Add page”'), url, keys(bar));
  const hint = t(
    '{bar}没有显示？多数浏览器里，Mac 按 ⌘⇧B，Windows 和 Linux 按 Ctrl+Shift+B。',
    'No {bar}? In most browsers, press ⌘⇧B on a Mac, or Ctrl+Shift+B on Windows and Linux.',
    { bar },
  );
  return words(bar, t('“添加网页”或“新建书签”', '“Add page” or “Add bookmark”'), t('“网址”或“URL”', '“URL” or “Address”'), hint);
}

// What the button copied, or null for any other text. The page wrote it, so it is read as defensively as one the server fetched.
export function readClip(text: string): (ReadResult & { url: string }) | null {
  if (!text.trimStart().startsWith('{"clip"')) return null;
  try {
    const clip = JSON.parse(text);
    const url = new URL(clip.url);
    if (clip.clip !== manifest.id || url.protocol !== 'https:') return null;
    const info = pageInfo({ url: url.href, title: clip.title, og: clip.og ?? {}, ld: clip.ld ?? [], at: clip.at });
    return {
      ...info,
      image: typeof clip.image === 'string' ? clip.image : '',
      url: url.href,
      platform: 'clip',
      site: url.hostname.replace(/^www\./, ''),
    };
  } catch {
    return null;
  }
}
