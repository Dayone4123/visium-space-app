import { isSupportedShortLink, productLinkIdentity } from './procurementIdentity.ts';
import { resolveProductShortLink } from './productShortLink.ts';

export type PhotoShop = 'ozon' | 'lemana' | 'divan';
export class ProductPhotoError extends Error {}
const tracking = /^(utm_.+|gclid|dclid|fbclid|yclid|ysclid|mc_cid|mc_eid|_openstat)$/i;
export function photoShop(value: string): PhotoShop | null {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || value.length > 2000) return null;
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'ozon.ru' && (isSupportedShortLink(value) || /^\/product\/(?:[^/]*-)?\d+\/?$/.test(u.pathname))) return 'ozon';
    if ((host === 'lemanapro.ru' || /^[a-z0-9-]+\.lemanapro\.ru$/.test(host)) && /^\/product\/[^/]+-\d+\/?$/.test(u.pathname)) return 'lemana';
    if (host === 'divan.ru' && /^\/(?:[a-z-]+\/)?product\/[^/]+\/?$/.test(u.pathname)) return 'divan';
  } catch { /* invalid URL */ }
  return null;
}
function allowedPage(value: string, shop: PhotoShop) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    const h = u.hostname.replace(/^www\./, '');
    return shop === 'ozon' ? h === 'ozon.ru' : shop === 'divan' ? h === 'divan.ru'
      : h === 'lemanapro.ru' || /^[a-z0-9-]+\.lemanapro\.ru$/.test(h);
  } catch { return false; }
}
export function allowedPhotoImage(value: string, shop: PhotoShop) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || /(?:logo|banner|placeholder|favicon|advert)/i.test(u.pathname)) return false;
    return shop === 'ozon' ? ['ir.ozone.ru', 'cdn1.ozone.ru', 'cdn2.ozone.ru'].includes(u.hostname)
      : shop === 'lemana' ? u.hostname === 'cdn.lemanapro.ru' && u.pathname.startsWith('/lmru/image/')
      : /^cdn\d*\.divan\.ru$/.test(u.hostname) || (u.hostname === 'cdn.servicecdn.ru' && u.pathname.startsWith('/@wmp-core/img/'));
  } catch { return false; }
}
export function publicPhotoAddress(value: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) {
    const p = value.split('.').map(Number);
    if (p.some(n => n > 255)) return false;
    const [a,b,c] = p;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 192 && b === 0) || (a === 192 && b === 88 && c === 99)
      || (a === 198 && [18,19].includes(b)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113));
  }
  // Permit globally routed IPv6 only, excluding transition/documentation ranges.
  return /^[0-9a-f:]+$/i.test(value) && /^[23][0-9a-f]{3}:/i.test(value)
    && !/^2001:(?:0{0,4}:|0?db8:|0{0,3}10:|0{0,3}20:)/i.test(value) && !/^2002:/i.test(value);
}
function linkKey(value: string, shop: PhotoShop): string | null {
  try {
    const u = new URL(value);
    if (shop === 'ozon') {
      if (/^share_(?:ios|android)$/.test(u.searchParams.get('from') || '')) {
        for (const key of ['from','perehod','sh','short','__rr']) u.searchParams.delete(key);
      }
      return productLinkIdentity(u.href);
    }
    const pathname = shop === 'divan' ? u.pathname.replace(/^\/[a-z-]+\/product\//, '/product/') : u.pathname;
    const params = [...u.searchParams.entries()].filter(([key]) => !tracking.test(key)).sort();
    return JSON.stringify([pathname.replace(/\/$/, ''), params, u.hash]);
  } catch { return null; }
}
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(m => [m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4])]));
function imageUrl(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return imageUrl(value[0]);
  if (value && typeof value === 'object') { const v = value as Record<string, unknown>; return imageUrl(v.contentUrl || v.url); }
  return null;
}
export function extractProductDetails(html: string, page: string): { image: string; price: number | null } {
  const shop = photoShop(page); if (!shop) throw new ProductPhotoError('not_product_page');
  const meta: Record<string,string> = {};
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) { const a = attributes(match[0]); if (a.content) meta[a.property || a.name] = a.content; }
  let canonical = '';
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) { const a = attributes(match[0]); if (a.rel === 'canonical' && a.href) canonical = new URL(a.href, page).href; }
  const products: Record<string,unknown>[] = [];
  const primaryProducts = new Set<Record<string,unknown>>();
  const walk = (v: unknown, depth = 0, variant = false) => {
    if (depth > 12 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const node of v.slice(0, 200)) walk(node, depth + 1, variant); return; }
    const node = v as Record<string,unknown>;
    if (node['@type'] === 'Product' || (Array.isArray(node['@type']) && node['@type'].includes('Product'))) { products.push(node); if (!variant) primaryProducts.add(node); }
    if (node['@graph']) walk(node['@graph'], depth + 1, variant);
    if (node.mainEntity) walk(node.mainEntity, depth + 1, variant);
    if (node.hasVariant) walk(node.hasVariant, depth + 1, true);
  };
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (attributes(match[1]).type !== 'application/ld+json') continue;
    try { walk(JSON.parse(match[2])); } catch { /* malformed structured data does not select a random image */ }
  }
  const key = linkKey(page, shop);
  const matched = products.filter(p => {
    if (typeof p.name !== 'string' || !p.name.trim()) return false;
    const id = typeof p['@id'] === 'string' ? new URL(p['@id'], page) : null;
    if (!primaryProducts.has(p) && !p.url && id?.hash) return false;
    const url = typeof p.url === 'string' ? new URL(p.url, page).href : id ? new URL(String(p['@id']).split('#')[0], page).href : canonical;
    return url && allowedPage(url, shop) && linkKey(url, shop) === key;
  });
  // Stores can repeat the same selected SKU in Product and ProductGroup.hasVariant.
  // Different SKUs or characteristics remain ambiguous; do not pick the first variant.
  const unique = new Map<string, Record<string, unknown>>();
  const primary = matched.filter(p => primaryProducts.has(p));
  (primary.length ? primary : matched).forEach((p, i) => {
    const sku = p.sku || p.mpn;
    const id = sku ? JSON.stringify([sku, p.name, p.color || null, p.size || null, p.additionalProperty || null]) : `unverified-${i}`;
    if (!unique.has(id)) unique.set(id, p);
  });
  const matches = [...unique.values()];
  let candidate: string | null = null;
  if (matches.length === 1) candidate = imageUrl(matches[0].image);
  if (!candidate && products.length === 0 && meta['og:type'] === 'product' && canonical && linkKey(canonical, shop) === key && /<h1\b/i.test(html)) candidate = meta['og:image'] || null;
  if (!candidate) throw new ProductPhotoError(matches.length > 1 ? 'ambiguous_product' : 'image_not_found');
  const url = new URL(candidate, page);
  if (!allowedPhotoImage(url.href, shop)) throw new ProductPhotoError('image_host_not_allowed');
  // Divan's own image endpoint otherwise negotiates AVIF despite the raster Accept header.
  // Request a supported raster representation of the same JSON-LD image, not a different asset.
  if (shop === 'divan' && url.hostname === 'cdn.servicecdn.ru' && url.pathname.startsWith('/@wmp-core/img/v1/')) {
    url.pathname = url.pathname.replace('/@wmp-core/img/v1/', '/@wmp-core/img/v1/f:jpg/');
  }
  let price: number | null = null;
  // Only the unique selected Product and a single RUB Offer, never AggregateOffer/minimum price.
  if (matches.length === 1) {
    const raw = matches[0].offers;
    const offers = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (offers.length === 1 && offers[0] && typeof offers[0] === 'object') {
      const offer = offers[0] as Record<string, unknown>;
      const value = typeof offer.price === 'number' || typeof offer.price === 'string' ? String(offer.price) : '';
      let offerUrl='';
      try { offerUrl=typeof offer.url==='string'?new URL(offer.url,page).href:page; } catch { /* optional price must not break the photo */ }
      if (offer['@type'] === 'Offer' && offer.priceCurrency === 'RUB' && allowedPage(offerUrl,shop) && linkKey(offerUrl, shop) === key
        && /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value)>0 && Number(value)<=100000000) price=Number(value);
    }
  }
  return { image: url.href, price };
}
export function extractProductPhoto(html: string, page: string): string { return extractProductDetails(html,page).image; }
export const PHOTO_PAGE_BYTES = 2 * 1024 * 1024;
export const PHOTO_IMAGE_BYTES = 8 * 1024 * 1024;
export function rasterPhotoMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137,80,78,71,13,10,26,10].every((n,i) => bytes[i] === n)) return 'image/png';
  if (new TextDecoder().decode(bytes.slice(0,4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8,12)) === 'WEBP') return 'image/webp';
  return null;
}
export interface PhotoFetchDependencies { fetch: typeof fetch; resolve: (host: string) => Promise<string[]> }
export async function fetchProductPhoto(link: string, deps: PhotoFetchDependencies): Promise<{ bytes: Uint8Array; mime: string; shop: PhotoShop; price: number | null }> {
  const shop = photoShop(link); if (!shop) throw new ProductPhotoError('unsupported_link');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  const read = async (r: Response, max: number) => {
    if (Number(r.headers.get('content-length') || 0) > max) { await r.body?.cancel(); throw new ProductPhotoError('too_large'); }
    const chunks: Uint8Array[] = []; let total = 0;
    const reader = r.body?.getReader(); if (!reader) throw new ProductPhotoError('empty_response');
    try { for (;;) { const {done,value} = await reader.read(); if (done) break; total += value.length; if (total > max) throw new ProductPhotoError('too_large'); chunks.push(value); } }
    finally { await reader.cancel().catch(() => {}); }
    const bytes = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; } return bytes;
  };
  const request = async (start: string, image: boolean): Promise<{ response: Response; url: string }> => {
    let url = start;
    for (let hop = 0; hop <= 3; hop++) {
      if (!(image ? allowedPhotoImage(url, shop) : allowedPage(url, shop))) throw new ProductPhotoError('host_not_allowed');
      let dnsTimer: ReturnType<typeof setTimeout> | undefined;
      let addresses: string[];
      try { addresses = await Promise.race([deps.resolve(new URL(url).hostname), new Promise<never>((_, reject) => { dnsTimer = setTimeout(() => reject(new ProductPhotoError('dns_timeout')), 2500); })]); }
      finally { if (dnsTimer) clearTimeout(dnsTimer); }
      if (!addresses.length || !addresses.every(publicPhotoAddress)) throw new ProductPhotoError('address_not_allowed');
      if (controller.signal.aborted) throw new ProductPhotoError('timeout');
      const r = await deps.fetch(url, { redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { 'User-Agent': 'Vizium-Product-Photo/1.0', 'Accept': image ? 'image/jpeg,image/png,image/webp' : 'text/html' } });
      if (r.status >= 300 && r.status <= 399) {
        const location = r.headers.get('location'); await r.body?.cancel();
        if (!location || hop === 3) throw new ProductPhotoError('redirect_limit');
        const next = new URL(location, url);
        // Same preservation rule as the existing Ozon short-link resolver.
        if (isSupportedShortLink(url)) { const origin = new URL(url); for (const [key,value] of origin.searchParams) if (!next.searchParams.has(key)) next.searchParams.append(key,value); if (!next.hash) next.hash = origin.hash; }
        url = next.href; continue;
      }
      if (!r.ok) { await r.body?.cancel(); throw new ProductPhotoError(`shop_http_${r.status}`); }
      return { response: r, url };
    }
    throw new ProductPhotoError('redirect_limit');
  };
  try {
    let target = link;
    if (isSupportedShortLink(link)) {
      const resolved = await resolveProductShortLink(link, { fetch: deps.fetch, beforeRequest: async url => {
        let dnsTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const addresses = await Promise.race([deps.resolve(new URL(url).hostname),new Promise<never>((_,reject)=>{dnsTimer=setTimeout(()=>reject(new ProductPhotoError('dns_timeout')),2500);})]);
          if (controller.signal.aborted || !addresses.length || !addresses.every(publicPhotoAddress)) throw new ProductPhotoError('address_not_allowed');
        } finally { if (dnsTimer) clearTimeout(dnsTimer); }
      } });
      if (!resolved) throw new ProductPhotoError('ozon_link_unresolved');
      target = resolved;
    }
    const page = await request(target, false);
    if (!/text\/html/i.test(page.response.headers.get('content-type') || '')) { await page.response.body?.cancel(); throw new ProductPhotoError('not_html'); }
    const product = extractProductDetails(new TextDecoder().decode(await read(page.response, PHOTO_PAGE_BYTES)), page.url);
    const fetched = await request(product.image, true), bytes = await read(fetched.response, PHOTO_IMAGE_BYTES), mime = rasterPhotoMime(bytes);
    if (!mime || bytes.length < 100) throw new ProductPhotoError('invalid_image');
    return { bytes, mime, shop, price: product.price };
  } catch (e) { if (e instanceof ProductPhotoError) throw e; throw new ProductPhotoError('photo_unavailable'); }
  finally { clearTimeout(timer); controller.abort(); }
}
