// Runs inside a pinterest.com tab (main world), using Ben's own signed-in session.
// It must be fully self-contained: Chrome serialises this function into the page.
// Three sources, best first:
//   1. Pinterest's own home feed request (the one the page itself makes when you scroll)
//   2. The feed data embedded in the page when it first loads
//   3. Reading the pin images on screen while scrolling
export async function pageCollector(max, startBookmark, skipIds) {
  const skip = new Set(skipIds || []);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pins = new Map();
  const debug = { embedded: 0, api: 0, dom: 0, apiPages: 0, errors: [] };

  const sizeVariant = (url, size) =>
    url ? url.replace(/\/(\d+x\d*|originals)\//, '/' + size + '/') : url;

  function addPin(p, source) {
    if (!p.id || !p.url || pins.has(p.id) || skip.has(p.id)) return;
    pins.set(p.id, p);
    debug[source]++;
  }

  // Ads: Pinterest marks them in several ways. Anything carrying one of these
  // markers is skipped, and so is everything nested inside it (ads often wrap
  // ordinary-looking pins in carousels, which were slipping through before).
  const AD_KEY = /promot|sponsor|ad_match|advertiser|campaign_id|is_ad\b|ad_destination|shopping_ad|third_party_ad/i;
  function isAd(o) {
    if (o.is_promoted || o.promoter || o.sponsorship || o.ad_match_reason || o.promoted_by || o.is_ad) return true;
    if (o.type && /ad|promot|sponsor/i.test(String(o.type)) && o.type !== 'pin') return true;
    for (const k in o) {
      if (AD_KEY.test(k)) {
        const v = o[k];
        if (v === true || (v && typeof v === 'object' && Object.keys(v).length) || (typeof v === 'string' && v && v !== '0' && v !== 'false') || (typeof v === 'number' && v > 0)) return true;
      }
    }
    return false;
  }

  // Recognise anything in Pinterest's JSON that looks like a pin with images.
  function walk(obj, source, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 14 || pins.size >= max) return;
    if (Array.isArray(obj)) {
      for (const v of obj) walk(v, source, depth + 1);
      return;
    }
    if (isAd(obj)) { debug.ads = (debug.ads || 0) + 1; return; }
    const imgs = obj.images;
    const isPin = (!obj.type || obj.type === 'pin') && /^\d+$/.test(String(obj.id || ''));
    if (imgs && typeof imgs === 'object' && (imgs.orig || imgs['736x']) && isPin) {
      const orig = imgs.orig || imgs['736x'];
      const mid = imgs['736x'] || imgs['474x'] || orig;
      const small = imgs['236x'] || imgs['170x'] || mid;
      addPin(
        {
          id: String(obj.id),
          url: orig.url,
          fallback: mid.url,
          thumb: small.url,
          w: orig.width || 0,
          h: orig.height || 0,
          color: obj.dominant_color || null,
          link: 'https://www.pinterest.com/pin/' + obj.id + '/',
          promoted: false,
          video: !!obj.videos,
        },
        source
      );
    }
    for (const k in obj) {
      const v = obj[k];
      if (v && typeof v === 'object') walk(v, source, depth + 1);
    }
  }

  if (/\/login|\/signup/i.test(location.pathname)) return { error: 'not_logged_in', debug };
  let lastBookmark = null;

  // 1. Pinterest's home feed request, page by page.
  try {
    const csrf = (document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) || [])[1] || '';
    let bookmark = startBookmark || null;
    lastBookmark = bookmark;
    for (let page = 0; page < 12 && pins.size < max; page++) {
      const data = {
        options: {
          bookmarks: bookmark ? [bookmark] : [],
          field_set_key: 'hf_grid',
          in_nux: false,
          prependPartner: false,
          prependUserNews: false,
          static_feed: false,
        },
        context: {},
      };
      const url =
        '/resource/UserHomefeedResource/get/?source_url=%2F&data=' +
        encodeURIComponent(JSON.stringify(data)) +
        '&_=' + Date.now();
      const resp = await fetch(url, {
        credentials: 'include',
        headers: {
          Accept: 'application/json, text/javascript, */*, q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Pinterest-AppState': 'active',
          'X-Pinterest-Source-Url': '/',
          'X-Pinterest-PWS-Handler': 'www/index.js',
          'X-CSRFToken': csrf,
        },
      });
      if (resp.status === 401 || resp.status === 403) {
        debug.errors.push('api ' + resp.status);
        break;
      }
      if (!resp.ok) {
        debug.errors.push('api ' + resp.status);
        break;
      }
      const json = await resp.json();
      debug.apiPages++;
      const rr = json.resource_response || {};
      walk(rr.data, 'api');
      bookmark = rr.bookmark || (json.resource && json.resource.options && (json.resource.options.bookmarks || [])[0]);
      lastBookmark = bookmark;
      if (!bookmark || bookmark === '-end-') { lastBookmark = null; break; }
      await sleep(600 + Math.random() * 600);
    }
  } catch (e) {
    debug.errors.push('api ' + (e && e.message));
  }

  // 2. Data embedded in the page (only for a fresh start from the top of the feed).
  if (pins.size < max && !startBookmark) {
    try {
      const scripts = document.querySelectorAll('script[type="application/json"], script#__PWS_DATA__, script#__PWS_INITIAL_PROPS__');
      for (const s of scripts) {
        try { walk(JSON.parse(s.textContent), 'embedded'); } catch (_) { /* not JSON */ }
      }
    } catch (e) {
      debug.errors.push('embedded ' + (e && e.message));
    }
  }

  // 3. Read the images on the page while scrolling.
  if (pins.size < Math.min(40, max)) {
    const largest = (img) => {
      const set = (img.getAttribute('srcset') || '').split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
      return set[set.length - 1] || img.currentSrc || img.src;
    };
    for (let i = 0; i < 10 && pins.size < max; i++) {
      for (const img of document.querySelectorAll('img[src*="pinimg.com"]')) {
        const a = img.closest('a[href*="/pin/"]');
        if (!a) continue;
        const card = img.closest('[data-test-id="pin"], [data-grid-item]') || a.parentElement;
        if (card && /\b(Promoted|Sponsored)\b/.test(card.innerText || '')) { debug.ads = (debug.ads || 0) + 1; continue; }
        const m = a.getAttribute('href').match(/\/pin\/(\d+)/);
        if (!m) continue;
        const src = largest(img);
        addPin(
          {
            id: m[1],
            url: sizeVariant(src, 'originals'),
            fallback: sizeVariant(src, '736x'),
            thumb: sizeVariant(src, '236x'),
            w: 0,
            h: 0,
            color: null,
            link: 'https://www.pinterest.com/pin/' + m[1] + '/',
            promoted: false,
            video: false,
          },
          'dom'
        );
      }
      window.scrollBy(0, window.innerHeight * 2);
      await sleep(1400);
    }
  }

  return { pins: Array.from(pins.values()).slice(0, max), bookmark: lastBookmark, debug };
}
