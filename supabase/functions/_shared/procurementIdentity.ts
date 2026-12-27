// Conservative product identities. Unknown query parameters are variant-relevant.
const tracking = /^(utm_.+|gclid|dclid|fbclid|yclid|ysclid|mc_cid|mc_eid|_openstat)$/i;
export function productLinkIdentity(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let product: string | null = null;
    if (host === 'ozon.ru') {
      const match = url.pathname.match(/^\/product\/(?:[^/]*-)?(\d+)\/?$/);
      if (match) product = 'ozon:' + match[1];
    } else if (host === 'wildberries.ru') {
      const match = url.pathname.match(/^\/catalog\/(\d+)\/detail\.aspx$/i);
      if (match) product = 'wildberries:' + match[1];
    } else if (host === 'market.yandex.ru') {
      const match = url.pathname.match(/^\/(?:product--\/[^/]+|product)\/(\d+)\/?$/);
      if (match) product = 'yandex-market:' + match[1];
    }
    if (!product) return null; // A category, domain or opaque short token is not a product ID.
    const params = [...url.searchParams.entries()].filter(([key]) => !tracking.test(key));
    params.sort(([a,av],[b,bv]) => a.localeCompare(b) || av.localeCompare(bv));
    // Preserve fragment too: some stores encode the selected variant in it.
    return JSON.stringify([product, params, url.hash]);
  } catch { return null; }
}
export function isSupportedShortLink(value: string): boolean {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && !u.port && ['ozon.ru','www.ozon.ru'].includes(u.hostname) && /^\/t\/[A-Za-z0-9_-]+\/?$/.test(u.pathname); } catch { return false; }
}
