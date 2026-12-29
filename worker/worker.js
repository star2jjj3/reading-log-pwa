/* 독서 기록 — 알라딘 검색/상세 프록시 (Cloudflare Worker, ES module)
 *
 * 엔드포인트
 *   GET /search?q=<검색어>      → 알라딘 국내도서 검색 결과(최대 10건)
 *                                  { ok, source:'aladin', query, count, results:[{ itemId, title, subtitle, author, publisher, year, cover, link }] }
 *   GET /detail?itemId=<ItemId> → 상세({ totalPages, isbn, cover, title, author, publisher, year, link })
 *   GET /cover?url=<https://image.aladin.co.kr/...>  → 표지 이미지 프록시(화이트리스트 image.aladin.co.kr 전용)
 *   GET /                       → 상태 확인
 *
 * 시크릿/토큰 없음: 이 Worker는 공개 알라딘 페이지를 읽어 JSON으로 돌려주기만 한다.
 * CORS: https://star2jjj3.github.io + 로컬 테스트용 localhost/127.0.0.1만 허용.
 */

const ALADIN_BASE = 'https://www.aladin.co.kr';
const IMAGE_HOST = 'image.aladin.co.kr';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MAX_RESULTS = 10;
const UPSTREAM_TIMEOUT_MS = 9000;

const ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/star2jjj3\.github\.io$/,
  /^http:\/\/localhost(:\d{1,5})?$/,
  /^http:\/\/127\.0\.0\.1(:\d{1,5})?$/,
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    }

    try {
      if (url.pathname === '/' || url.pathname === '/health') {
        return json({
          ok: true,
          service: 'reading-log-aladin-proxy',
          endpoints: ['/search?q=', '/detail?itemId=', '/cover?url='],
        }, 200, cors);
      }
      if (url.pathname === '/search') return await handleSearch(url, cors, ctx);
      if (url.pathname === '/detail') return await handleDetail(url, cors, ctx);
      if (url.pathname === '/cover') return await handleCover(url, cors, ctx);
      return json({ ok: false, error: 'not_found' }, 404, cors);
    } catch (err) {
      const timedOut = err && (err.name === 'AbortError' || err.name === 'TimeoutError');
      return json({
        ok: false,
        error: timedOut ? 'upstream_timeout' : 'upstream_error',
        message: timedOut ? '알라딘 응답이 늦어요. 잠시 뒤 다시 시도해 주세요.' : '알라딘에서 정보를 불러오지 못했어요.',
      }, timedOut ? 504 : 502, cors);
    }
  },
};

/* ============================================================
 * CORS / response helpers
 * ============================================================ */
function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (origin && ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(cors || {}),
    },
  });
}

/* ============================================================
 * Upstream fetch
 * ============================================================ */
async function fetchAladin(url, accept) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': DESKTOP_UA,
        'Accept': accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5',
        'Cache-Control': 'no-cache',
      },
    });
    if (!res.ok) {
      const e = new Error('aladin_http_' + res.status);
      e.name = 'UpstreamError';
      throw e;
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================
 * Text helpers
 * ============================================================ */
function decodeEntities(input) {
  return String(input == null ? '' : input)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)));
}
function safeCodePoint(n) {
  try {
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  } catch (e) {
    return '';
  }
}
function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function cleanPublisher(name) {
  return stripTags(name)
    .replace(/\(\s*주\s*\)/g, '')
    .replace(/㈜/g, '')
    .replace(/^주식회사\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function upgradeCover(url) {
  let u = decodeEntities(String(url || '').trim());
  if (!u) return '';
  if (u.startsWith('//')) u = 'https:' + u;
  if (u.startsWith('http://')) u = 'https://' + u.slice(7);
  if (!/^https:\/\/image\.aladin\.co\.kr\//.test(u)) {
    if (u.startsWith('/')) u = 'https://image.aladin.co.kr' + u;
    else return '';
  }
  // cover200 → cover500 (같은 파일명의 큰 표지)
  u = u.replace(/\/cover\d+\//i, '/cover500/');
  return u;
}

/* ============================================================
 * Parse: search result page (ss_book_box)
 * ============================================================ */
export function parseSearchHtml(html) {
  const out = [];
  const seen = new Set();
  const boxRe = /<div[^>]*class="[^"]*\bss_book_box\b[^"]*"[^>]*>/gi;
  const starts = [];
  let m;
  while ((m = boxRe.exec(html))) starts.push({ index: m.index, end: boxRe.lastIndex, tag: m[0] });

  for (let i = 0; i < starts.length; i++) {
    const block = html.slice(starts[i].end, i + 1 < starts.length ? starts[i + 1].index : html.length);
    const itemId = (starts[i].tag.match(/itemId=["']?(\d+)/i) || block.match(/itemId=["']?(\d+)/i) || [])[1] || '';
    if (!itemId) continue;

    const catMatch = block.match(/<span[^>]*class="[^"]*tit_category[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const category = catMatch ? stripTags(catMatch[1]) : '';
    // 국내도서만 (전자책·중고·음반·DVD 등 제외)
    if (category && !/국내도서/.test(category)) continue;
    if (/전자책|중고|eBook|음반|DVD|블루레이/i.test(category)) continue;

    const titleMatch = block.match(/<a[^>]*class="[^"]*\bbo3\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!title) continue;

    let subtitle = '';
    const subMatch = block.match(/<span[^>]*class="[^"]*ss_f_g2[^"]*"[^>]*>\s*[-–—]\s*([\s\S]*?)<\/span>/i);
    if (subMatch) subtitle = stripTags(subMatch[1]);

    // 표지: front_cover 이미지 우선(책등 SpineShelf 이미지는 제외), 없으면 coverN/product 이미지
    let cover = '';
    const imgTags = block.match(/<img\b[^>]*>/gi) || [];
    const pickSrc = (tag) => (tag.match(/src=["']([^"']+)["']/i) || [])[1] || '';
    const frontTag = imgTags.find((t) => /front_cover/i.test(t));
    if (frontTag) cover = upgradeCover(pickSrc(frontTag));
    if (!cover) {
      const coverTag = imgTags.find((t) => /\/cover\d+\//i.test(t) && !/SpineShelf/i.test(t));
      if (coverTag) cover = upgradeCover(pickSrc(coverTag));
    }
    if (!cover) {
      const prodTag = imgTags.find((t) => /image\.aladin\.co\.kr\/product\//i.test(t) && !/SpineShelf/i.test(t));
      if (prodTag) cover = upgradeCover(pickSrc(prodTag));
    }

    // 저자·출판사·출간연도 줄: (지은이) / PublisherSearch 가 들어 있는 <li>
    let author = '';
    let publisher = '';
    let year = '';
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let lm;
    while ((lm = liRe.exec(block))) {
      const li = lm[1];
      if (!/PublisherSearch|지은이|옮긴이|글쓴이|저자/i.test(li)) continue;

      const pubMatch = li.match(/<a[^>]*PublisherSearch[^>]*>([\s\S]*?)<\/a>/i);
      if (pubMatch) publisher = cleanPublisher(pubMatch[1]);
      if (!publisher) {
        const bars = stripTags(li).split('|').map((s) => s.trim()).filter(Boolean);
        if (bars.length >= 2 && !/원$/.test(bars[bars.length - 1])) publisher = cleanPublisher(bars[bars.length - 2] || '');
      }
      const ym = stripTags(li).match(/(\d{4})년\s*(\d{1,2})?월?/);
      if (ym) year = ym[1];

      const aRe = /<a[^>]*>([\s\S]*?)<\/a>\s*\(([^)]+)\)/gi;
      let am;
      const primary = [];
      const all = [];
      while ((am = aRe.exec(li))) {
        const name = stripTags(am[1]);
        const role = stripTags(am[2]);
        if (!name) continue;
        all.push(name);
        if (/지은이|글쓴이|지음|저자|원저|편저|엮은이|글\b/.test(role)) primary.push(name);
      }
      if (primary.length) author = primary.join(', ');
      else if (all.length) author = all[0];
      break;
    }

    const key = itemId;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      itemId,
      title,
      subtitle,
      author,
      publisher,
      year,
      cover,
      link: ALADIN_BASE + '/shop/wproduct.aspx?ItemId=' + itemId,
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

/* ============================================================
 * Parse: product detail page
 * ============================================================ */
export function parseDetailHtml(html, itemId) {
  // 기본정보 블록: <div class="conts_info_list1"><ul><li>양장본</li><li>416쪽</li>...<li>ISBN : 9791168343443</li></ul></div>
  let infoBlock = '';
  const ib = html.match(/<div[^>]*class="[^"]*conts_info_list1[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (ib) infoBlock = ib[1];

  let totalPages = 0;
  const pm = infoBlock.match(/<li[^>]*>\s*([\d,]+)\s*쪽\s*<\/li>/i);
  if (pm) totalPages = parseInt(pm[1].replace(/,/g, ''), 10) || 0;
  if (!totalPages) {
    const pm2 = infoBlock.match(/([\d,]+)\s*쪽/);
    if (pm2) totalPages = parseInt(pm2[1].replace(/,/g, ''), 10) || 0;
  }
  if (!totalPages) {
    const basic = html.match(/기본정보[\s\S]{0,4000}?<\/div>\s*<\/div>/);
    if (basic) {
      const pm3 = basic[0].match(/<li[^>]*>\s*([\d,]+)\s*쪽\s*<\/li>/);
      if (pm3) totalPages = parseInt(pm3[1].replace(/,/g, ''), 10) || 0;
    }
  }

  let isbn = '';
  const im = infoBlock.match(/ISBN\s*:?\s*([0-9Xx][0-9Xx\-]{8,20})/i) || html.match(/ISBN\s*:?\s*(97[89][0-9\-]{10,16})/);
  if (im) isbn = im[1].replace(/[^0-9Xx]/g, '').toUpperCase();

  let cover = '';
  const ogImg = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
  if (ogImg) cover = upgradeCover(ogImg[1]);
  if (!cover) {
    const cm = html.match(/<img[^>]*id=["']CoverMainImage["'][^>]*src=["']([^"']+)["']/i);
    if (cm) cover = upgradeCover(cm[1]);
  }

  // 구조화 데이터(ld+json)에서 제목·저자·출판사·출간일 보조 추출
  let ld = null;
  const ldm = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
  if (ldm) {
    try { ld = JSON.parse(ldm[1].trim()); } catch (e) { ld = null; }
  }
  let title = '';
  let author = '';
  let publisher = '';
  let year = '';
  if (ld && typeof ld === 'object') {
    title = stripTags(ld.name || '');
    if (ld.author && ld.author.name) author = stripTags(String(ld.author.name).split(',')[0]);
    if (ld.publisher && ld.publisher.name) publisher = cleanPublisher(ld.publisher.name);
    let datePublished = '';
    if (Array.isArray(ld.workExample) && ld.workExample[0]) {
      datePublished = String(ld.workExample[0].datePublished || '');
      if (!isbn && ld.workExample[0].isbn) isbn = String(ld.workExample[0].isbn).replace(/[^0-9Xx]/g, '').toUpperCase();
    }
    if (datePublished) year = datePublished.slice(0, 4);
    if (!cover && ld.image) cover = upgradeCover(ld.image);
  }
  if (!title) {
    const tm = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i);
    if (tm) title = stripTags(tm[1]);
  }

  let subtitle = '';
  const ogDescTitle = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (ogDescTitle) {
    const t = stripTags(ogDescTitle[1]).replace(/^알라딘\s*[:：]?\s*/, '');
    const dash = t.split(' - ');
    if (dash.length > 1 && title && t.indexOf(title) === 0) subtitle = dash.slice(1).join(' - ').trim();
  }
  if (title && subtitle) title = title.replace(/\s*[-–—]\s*.*$/, '').trim() || title;

  return {
    itemId: String(itemId || ''),
    title,
    subtitle,
    author,
    publisher,
    year,
    totalPages,
    isbn,
    cover,
    link: ALADIN_BASE + '/shop/wproduct.aspx?ItemId=' + encodeURIComponent(String(itemId || '')),
  };
}

/* ============================================================
 * Routes
 * ============================================================ */
async function handleSearch(url, cors, ctx) {
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) return json({ ok: false, error: 'missing_query', message: '검색어를 입력해 주세요.' }, 400, cors);
  if (q.length > 120) return json({ ok: false, error: 'query_too_long' }, 400, cors);

  const cache = caches.default;
  const cacheKeyFinal = new Request(url.origin + '/search?q=' + encodeURIComponent(q) + '&__o=' + encodeURIComponent(cors['Access-Control-Allow-Origin'] || '-'));
  const hit = await cache.match(cacheKeyFinal);
  if (hit) return withCors(hit, cors);

  const target = ALADIN_BASE + '/search/wsearchresult.aspx?SearchTarget=Book&SearchWord=' + encodeURIComponent(q);
  const html = await fetchAladin(target);
  const results = parseSearchHtml(html);
  const res = json({ ok: true, source: 'aladin', query: q, count: results.length, results }, 200, {
    'Cache-Control': 'public, max-age=600',
    ...cors,
  });
  ctx.waitUntil(cache.put(cacheKeyFinal, res.clone()).catch(() => {}));
  return res;
}

async function handleDetail(url, cors, ctx) {
  const itemId = String(url.searchParams.get('itemId') || '').trim();
  if (!/^\d{3,15}$/.test(itemId)) return json({ ok: false, error: 'invalid_item_id' }, 400, cors);

  const cache = caches.default;
  const cacheKeyFinal = new Request(url.origin + '/detail?itemId=' + itemId + '&__o=' + encodeURIComponent(cors['Access-Control-Allow-Origin'] || '-'));
  const hit = await cache.match(cacheKeyFinal);
  if (hit) return withCors(hit, cors);

  const target = ALADIN_BASE + '/shop/wproduct.aspx?ItemId=' + itemId;
  const html = await fetchAladin(target);
  const detail = parseDetailHtml(html, itemId);
  const res = json({ ok: true, source: 'aladin', ...detail }, 200, {
    'Cache-Control': 'public, max-age=3600',
    ...cors,
  });
  ctx.waitUntil(cache.put(cacheKeyFinal, res.clone()).catch(() => {}));
  return res;
}

async function handleCover(url, cors, ctx) {
  const raw = url.searchParams.get('url') || '';
  let target;
  try { target = new URL(raw); } catch (e) { return json({ ok: false, error: 'invalid_url' }, 400, cors); }
  if (target.protocol !== 'https:' || target.hostname !== IMAGE_HOST || target.username || target.password) {
    return json({ ok: false, error: 'host_not_allowed' }, 400, cors);
  }
  target.protocol = 'https:';

  const cache = caches.default;
  const cacheKey = new Request(url.origin + '/cover?url=' + encodeURIComponent(target.toString()));
  const hit = await cache.match(cacheKey);
  if (hit) return withCors(hit, cors);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(target.toString(), {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': DESKTOP_UA,
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Referer': 'https://www.aladin.co.kr/',
      },
    });
    if (!upstream.ok) return json({ ok: false, error: 'cover_upstream_' + upstream.status }, 502, cors);
    // 리다이렉트가 다른 호스트로 갔으면 거절
    if (upstream.url) {
      try {
        const finalUrl = new URL(upstream.url);
        if (finalUrl.hostname !== IMAGE_HOST) return json({ ok: false, error: 'redirect_not_allowed' }, 502, cors);
      } catch (e) { /* noop */ }
    }
    const contentType = upstream.headers.get('Content-Type') || '';
    if (!/^image\//i.test(contentType)) return json({ ok: false, error: 'not_an_image' }, 502, cors);
    const body = await upstream.arrayBuffer();
    const res = new Response(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        ...cors,
      },
    });
    ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function withCors(res, cors) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors || {})) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}
