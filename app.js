/* 독서 기록 — reading log PWA (vanilla JS, localStorage only) */
(function () {
  'use strict';

  /* ============================================================
   * Constants & tiny helpers
   * ============================================================ */
  const STORAGE_KEY = 'reading_log_pwa_v1';
  const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  // 알라딘 검색/상세 프록시(Cloudflare Worker) 주소. 비어 있으면 Google Books → Open Library만 사용.
  const ALADIN_API_BASE = 'https://reading-log-aladin.kimstella0222.workers.dev';
  function apiBase() {
    try {
      const custom = localStorage.getItem('reading_log_api_base');
      if (custom) return String(custom).trim().replace(/\/+$/, '');
    } catch (e) { /* noop */ }
    return ALADIN_API_BASE.replace(/\/+$/, '');
  }
  const STATUS_ORDER = ['reading', 'toRead', 'finished'];
  const STATUS_LABEL = { reading: '읽는 중', toRead: '읽을 책', finished: '다 읽은 책' };
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  const $ = (id) => document.getElementById(id);

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  const escAttr = esc;

  function toInt(value, fallback = 0) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) ? n : fallback;
  }
  function str(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }
  function uid(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function isDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00');
    if (isNaN(d.getTime())) return false;
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) === s;
  }
  function fmtDate(s) {
    if (!isDateStr(s)) return str(s);
    const d = new Date(s + 'T00:00:00');
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' (' + WEEKDAYS[d.getDay()] + ')';
  }
  function fmtDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function normalizeCover(u) {
    u = str(u);
    if (!u) return '';
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('http://')) return 'https://' + u.slice(7);
    if (u.startsWith('https://')) return u;
    return '';
  }

  /* ============================================================
   * Icons (inline SVG)
   * ============================================================ */
  const ICONS = {
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    quote: '<path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    settings: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h2"/><path d="M10 12h10"/><circle cx="8" cy="12" r="2"/><path d="M4 18h10"/><path d="M18 18h2"/><circle cx="16" cy="18" r="2"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    arrowLeft: '<path d="m15 18-6-6 6-6"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    upload: '<path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    rotate: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    sparkle: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
  };
  function icon(name, size = 22) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  /* ============================================================
   * State & storage
   * ============================================================ */
  function emptyState() {
    return { version: 1, books: [], settings: {} };
  }

  function normalizeLog(l) {
    l = (l && typeof l === 'object') ? l : {};
    const quotes = Array.isArray(l.quotes) ? l.quotes : [];
    return {
      id: str(l.id) || uid('l_'),
      date: isDateStr(l.date) ? l.date : todayStr(),
      page: (l.page === null || l.page === undefined || l.page === '') ? null : Math.max(0, toInt(l.page, 0)),
      note: str(l.note),
      quotes: quotes.filter((q) => q && str(q.text)).map((q) => ({
        id: str(q.id) || uid('q_'),
        text: str(q.text),
        page: (q.page === null || q.page === undefined || q.page === '') ? null : Math.max(0, toInt(q.page, 0)),
        note: str(q.note),
      })),
      createdAt: l.createdAt || new Date().toISOString(),
      updatedAt: l.updatedAt || l.createdAt || new Date().toISOString(),
    };
  }

  function normalizeBook(b) {
    b = (b && typeof b === 'object') ? b : {};
    const book = {
      id: str(b.id) || uid('b_'),
      title: str(b.title) || '제목 없음',
      author: str(b.author),
      publisher: str(b.publisher),
      isbn: str(b.isbn),
      totalPages: Math.max(0, toInt(b.totalPages, 0)),
      cover: normalizeCover(b.cover),
      status: STATUS_ORDER.includes(b.status) ? b.status : 'toRead',
      currentPage: Math.max(0, toInt(b.currentPage, 0)),
      createdAt: b.createdAt || new Date().toISOString(),
      updatedAt: b.updatedAt || b.createdAt || new Date().toISOString(),
      logs: Array.isArray(b.logs) ? b.logs.map(normalizeLog) : [],
    };
    if (book.totalPages > 0) book.currentPage = Math.min(book.currentPage, book.totalPages);
    if (book.totalPages > 0 && book.currentPage >= book.totalPages) book.status = 'finished';
    book.logs.sort((x, y) => (y.date || '').localeCompare(x.date || '') || (y.createdAt || '').localeCompare(x.createdAt || ''));
    return book;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return emptyState();
      const books = Array.isArray(parsed.books) ? parsed.books : [];
      return {
        version: 1,
        books: books.map(normalizeBook),
        settings: (parsed.settings && typeof parsed.settings === 'object') ? parsed.settings : {},
      };
    } catch (e) {
      return emptyState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      showToast('기기에 저장하지 못했어요. 저장 공간을 확인해 주세요.');
      return false;
    }
  }

  let state = loadState();

  const ui = {
    route: { name: 'library' },
    filter: 'reading',
    quoteSearch: '',
    quoteBookFilter: 'all',
    year: new Date().getFullYear(),
    yearView: 'grid',
  };

  let deferredPrompt = null;
  let pendingConfirm = null;
  let pendingImport = null;
  let bookFormCtx = null;
  let logFormCtx = null;
  let lastQuoteRow = null;
  let scanCtx = null;
  let tesseractLoading = null;
  const search = { query: '', loading: false, results: [], source: null, error: null, done: false };
  let searchSeq = 0;

  function getBook(id) { return state.books.find((b) => b.id === id) || null; }

  function progressOf(book) {
    const total = book.totalPages > 0 ? book.totalPages : 0;
    const cur = Math.max(0, Math.min(book.currentPage || 0, total > 0 ? total : (book.currentPage || 0)));
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((cur / total) * 100))) : 0;
    return { total, cur, pct };
  }
  function progressText(book) {
    const p = progressOf(book);
    if (p.total > 0) return p.total + '쪽 중 ' + p.cur + '쪽 · ' + p.pct + '%';
    if (p.cur > 0) return p.cur + '쪽 읽음 · 총 페이지 미입력';
    return '총 페이지 미입력';
  }
  function logPageText(book, page) {
    if (page === null || page === undefined) return '쪽수 기록 없음';
    if (book.totalPages > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((page / book.totalPages) * 100)));
      return page + '쪽까지 · ' + pct + '%';
    }
    return page + '쪽까지';
  }
  function countAll() {
    let logs = 0, quotes = 0;
    for (const b of state.books) {
      logs += b.logs.length;
      for (const l of b.logs) quotes += (l.quotes || []).length;
    }
    return { books: state.books.length, logs: logs, quotes: quotes };
  }

  /* ============================================================
   * Cover
   * ============================================================ */
  function coverHtml(cover, title, cls) {
    const ch = (str(title) || '책').charAt(0);
    const img = cover ? '<img src="' + escAttr(cover) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-cover-img>' : '';
    return '<div class="cover ' + (cls || '') + '"><span class="cover-ph" aria-hidden="true">' + esc(ch) + '</span>' + img + '</div>';
  }
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.hasAttribute('data-cover-img')) {
      const base = apiBase();
      const src = t.getAttribute('src') || '';
      if (base && !t.dataset.coverProxy && /^https:\/\/image\.aladin\.co\.kr\//.test(src)) {
        t.dataset.coverProxy = '1';
        t.src = base + '/cover?url=' + encodeURIComponent(src);
        return;
      }
      t.remove();
    }
  }, true);

  /* ============================================================
   * Router & rendering
   * ============================================================ */
  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    if (!raw) return { name: 'library' };
    const parts = raw.split('/');
    if (parts[0] === 'book' && parts[1]) return { name: 'book', bookId: decodeURIComponent(parts.slice(1).join('/')) };
    if (parts[0] === 'year') return { name: 'year' };
    if (parts[0] === 'quotes') return { name: 'quotes' };
    if (parts[0] === 'settings') return { name: 'settings' };
    return { name: 'library' };
  }

  function renderHeader(route) {
    const h = $('appHeader');
    if (route.name === 'library') {
      h.className = 'app-header';
      h.innerHTML = '<h1 class="header-title">독서 기록</h1>' +
        '<div class="header-side"><button type="button" class="btn btn-primary btn-sm" data-action="open-search">' + icon('plus', 16) + '<span>책 추가</span></button></div>';
    } else if (route.name === 'book') {
      h.className = 'app-header is-detail';
      h.innerHTML = '<a class="icon-btn" href="#/library" aria-label="서재로 돌아가기">' + icon('arrowLeft', 22) + '</a>' +
        '<div class="header-center">책 상세</div>' +
        '<button type="button" class="btn btn-sm" data-action="edit-book" data-book-id="' + escAttr(route.bookId) + '">수정</button>';
    } else if (route.name === 'year') {
      h.className = 'app-header';
      h.innerHTML = '<h1 class="header-title">연력</h1>';
    } else if (route.name === 'quotes') {
      h.className = 'app-header';
      h.innerHTML = '<h1 class="header-title">문장</h1>';
    } else {
      h.className = 'app-header';
      h.innerHTML = '<h1 class="header-title">설정</h1>';
    }
  }

  function renderTabbar(route) {
    const active = route.name === 'book' ? 'library' : route.name;
    const tabs = [
      { key: 'library', label: '서재', href: '#/library', icon: 'book' },
      { key: 'year', label: '연력', href: '#/year', icon: 'calendar' },
      { key: 'quotes', label: '문장', href: '#/quotes', icon: 'quote' },
      { key: 'settings', label: '설정', href: '#/settings', icon: 'settings' },
    ];
    $('tabbar').innerHTML = tabs.map((t) =>
      '<a class="tab" href="' + t.href + '"' + (active === t.key ? ' aria-current="page"' : '') + '>' + icon(t.icon, 22) + '<span>' + t.label + '</span></a>'
    ).join('');
  }

  function render(opts) {
    opts = opts || {};
    const route = parseRoute();
    ui.route = route;

    if (route.name === 'book' && !getBook(route.bookId)) {
      location.hash = '#/library';
      return;
    }

    renderHeader(route);
    renderTabbar(route);

    const viewEl = $('view');
    let html = '';
    if (route.name === 'library') html = viewLibrary();
    else if (route.name === 'book') html = viewBook(getBook(route.bookId));
    else if (route.name === 'year') html = viewYear();
    else if (route.name === 'quotes') html = viewQuotes();
    else html = viewSettings();
    viewEl.innerHTML = html;

    if (opts.scrollTop) window.scrollTo(0, 0);
  }

  /* ============================================================
   * View: Library
   * ============================================================ */
  function bookCardHtml(b) {
    const p = progressOf(b);
    const sub = [b.author, b.publisher].filter(Boolean).join(' · ') || '저자 미입력';
    return '<a class="book-card" href="#/book/' + escAttr(b.id) + '">' +
      coverHtml(b.cover, b.title) +
      '<div class="book-info">' +
        '<h3 class="book-title">' + esc(b.title) + '</h3>' +
        '<p class="book-meta">' + esc(sub) + '</p>' +
        '<div class="progress-block">' +
          '<div class="progress-row"><div class="bar"><span style="width:' + (p.total > 0 ? p.pct : 0) + '%"></span></div>' +
          (p.total > 0 ? '<span class="progress-num">' + p.pct + '%</span>' : '') + '</div>' +
          '<p class="progress-text">' + esc(progressText(b)) + '</p>' +
        '</div>' +
      '</div>' +
    '</a>';
  }

  function viewLibrary() {
    const counts = { reading: 0, toRead: 0, finished: 0 };
    state.books.forEach((b) => { counts[b.status] += 1; });
    const total = state.books.length;
    const list = state.books
      .filter((b) => b.status === ui.filter)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    const seg = '<div class="segmented" role="group" aria-label="서재 분류">' +
      STATUS_ORDER.map((k) =>
        '<button type="button" data-action="set-filter" data-filter="' + k + '" aria-pressed="' + (ui.filter === k) + '">' +
        STATUS_LABEL[k] + '<span class="n">' + counts[k] + '</span></button>'
      ).join('') + '</div>';

    if (total === 0) {
      return seg + '<div class="empty" style="margin-top:12px">' +
        '<div class="empty-icon">' + icon('book', 28) + '</div>' +
        '<h3>아직 서재가 비어 있어요</h3>' +
        '<p>책을 검색해서 표지·쪽수와 함께 추가하거나,<br>직접 입력해서 시작할 수 있어요.</p>' +
        '<div class="empty-actions">' +
          '<button type="button" class="btn btn-primary btn-block" data-action="open-search">책 검색해서 추가</button>' +
          '<button type="button" class="btn btn-block" data-action="manual-add">직접 입력으로 추가</button>' +
        '</div>' +
      '</div>';
    }

    if (!list.length) {
      return seg + '<div class="empty" style="margin-top:12px">' +
        '<h3>‘' + esc(STATUS_LABEL[ui.filter]) + '’ 책이 없어요</h3>' +
        '<p>다른 분류를 보거나 새 책을 추가해 보세요.</p>' +
      '</div>';
    }

    return seg + '<div class="book-list">' + list.map(bookCardHtml).join('') + '</div>';
  }

  /* ============================================================
   * View: Book detail
   * ============================================================ */
  function logCardHtml(book, log) {
    const quotes = log.quotes || [];
    return '<article class="log-card" data-log-id="' + escAttr(log.id) + '">' +
      '<div class="log-head"><span class="log-date">' + esc(fmtDate(log.date)) + '</span>' +
      '<span class="log-pages">' + esc(logPageText(book, log.page)) + '</span></div>' +
      (log.note ? '<p class="log-note">' + esc(log.note) + '</p>' : '') +
      (quotes.length ? '<div class="quote-list">' + quotes.map((q) =>
        '<div class="quote-item"><span class="q-text">' + esc(q.text) + '</span>' +
        (q.page !== null && q.page !== undefined ? '<span class="q-page">p.' + q.page + '</span>' : '') +
        (q.note ? '<span class="q-note">' + esc(q.note) + '</span>' : '') + '</div>'
      ).join('') + '</div>' : '') +
      '<div class="log-actions">' +
        '<button type="button" class="btn-text" data-action="edit-log" data-log-id="' + escAttr(log.id) + '">수정</button>' +
        '<button type="button" class="btn-text" data-action="delete-log" data-log-id="' + escAttr(log.id) + '">삭제</button>' +
      '</div>' +
    '</article>';
  }

  function viewBook(book) {
    const p = progressOf(book);
    const logs = book.logs.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

    return '<section class="card book-hero">' +
        coverHtml(book.cover, book.title, 'cover-lg') +
        '<div class="hero-info">' +
          '<h2>' + esc(book.title) + '</h2>' +
          (book.author ? '<p class="meta">' + esc(book.author) + '</p>' : '') +
          (book.publisher ? '<p class="meta">' + esc(book.publisher) + (book.isbn ? ' · ISBN ' + esc(book.isbn) : '') + '</p>' : (book.isbn ? '<p class="meta">ISBN ' + esc(book.isbn) + '</p>' : '')) +
          '<div class="progress-block">' +
            '<div class="progress-row"><div class="bar"><span style="width:' + p.pct + '%"></span></div><span class="progress-num">' + p.pct + '%</span></div>' +
            '<p class="progress-text">' + esc(progressText(book)) + '</p>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="card status-card">' +
        '<span class="field-label">읽는 상태</span>' +
        '<div class="segmented" role="group" aria-label="읽는 상태">' +
          STATUS_ORDER.map((k) =>
            '<button type="button" data-action="set-status" data-status="' + k + '" aria-pressed="' + (book.status === k) + '">' + STATUS_LABEL[k] + '</button>'
          ).join('') +
        '</div>' +
      '</section>' +
      '<div class="action-row">' +
        '<button type="button" class="btn btn-primary" data-action="add-log">' + icon('plus', 16) + '기록 추가</button>' +
        '<button type="button" class="btn" data-action="add-quote-only">' + icon('quote', 16) + '문장만 추가</button>' +
      '</div>' +
      '<div class="section-title"><span>읽은 기록</span><span class="count">' + logs.length + '개</span></div>' +
      (logs.length
        ? '<div class="log-list">' + logs.map((l) => logCardHtml(book, l)).join('') + '</div>'
        : '<div class="empty is-compact"><h3>아직 기록이 없어요</h3><p>오늘 읽은 쪽수와 감상, 기억하고 싶은 문장을 남겨 보세요.</p></div>') +
      '<div class="danger-zone"><button type="button" class="btn btn-block" data-action="delete-book">' + icon('trash', 16) + '이 책 삭제</button></div>';
  }

  /* ============================================================
   * View: Quotes
   * ============================================================ */
  function collectQuotes() {
    const out = [];
    for (const b of state.books) {
      for (const l of b.logs) {
        for (const q of (l.quotes || [])) {
          out.push({
            id: q.id, text: q.text, page: q.page, note: q.note || '', date: l.date,
            bookId: b.id, bookTitle: b.title, author: b.author, logId: l.id,
          });
        }
      }
    }
    out.sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(a.bookTitle).localeCompare(String(b.bookTitle), 'ko'));
    return out;
  }

  function filteredQuotes() {
    const q = ui.quoteSearch.trim().toLowerCase();
    return collectQuotes().filter((item) => {
      if (ui.quoteBookFilter !== 'all' && item.bookId !== ui.quoteBookFilter) return false;
      if (!q) return true;
      return (item.text || '').toLowerCase().includes(q) ||
        (item.bookTitle || '').toLowerCase().includes(q) ||
        (item.author || '').toLowerCase().includes(q);
    });
  }

  function quotesListHtml() {
    const list = filteredQuotes();
    if (!list.length) {
      return '<div class="search-state">조건에 맞는 문장이 없어요.<br>검색어나 책 필터를 바꿔 보세요.</div>';
    }
    return '<div class="quote-list-view">' + list.map((q) =>
      '<article class="quote-card">' +
        '<p class="q-text">' + esc(q.text) + '</p>' +
        (q.note ? '<p class="q-note">' + esc(q.note) + '</p>' : '') +
        '<p class="q-meta"><strong>' + esc(q.bookTitle) + '</strong>' +
          (q.author ? ' · ' + esc(q.author) : '') +
          (q.page !== null && q.page !== undefined ? ' · p.' + q.page : '') +
        '</p>' +
        '<div class="q-foot"><span class="q-date">' + esc(fmtDate(q.date)) + '</span>' +
        '<a class="btn-text is-accent" href="#/book/' + escAttr(q.bookId) + '">책 보기</a></div>' +
      '</article>'
    ).join('') + '</div>';
  }

  function viewQuotes() {
    const all = collectQuotes();
    if (!all.length) {
      return '<div class="empty">' +
        '<div class="empty-icon">' + icon('quote', 26) + '</div>' +
        '<h3>아직 모아둔 문장이 없어요</h3>' +
        '<p>책 상세 화면의 ‘문장만 추가’로<br>기억하고 싶은 문장을 쪽수와 함께 남겨 보세요.</p>' +
      '</div>';
    }
    const bookIds = [];
    all.forEach((q) => { if (!bookIds.includes(q.bookId)) bookIds.push(q.bookId); });
    if (ui.quoteBookFilter !== 'all' && !bookIds.includes(ui.quoteBookFilter)) ui.quoteBookFilter = 'all';
    const books = bookIds.map((id) => getBook(id)).filter(Boolean);

    return '<div class="view-head"><h2>모아둔 문장</h2><span class="count" id="quoteCount">' + filteredQuotes().length + '개</span></div>' +
      '<div class="quote-tools">' +
        '<input id="quoteSearchInput" class="input" type="search" placeholder="문장, 책 제목, 저자 검색" value="' + escAttr(ui.quoteSearch) + '" autocomplete="off" enterkeyhint="search" aria-label="문장 검색">' +
        '<select id="quoteBookFilter" class="select" aria-label="책으로 거르기">' +
          '<option value="all">모든 책</option>' +
          books.map((b) => '<option value="' + escAttr(b.id) + '"' + (ui.quoteBookFilter === b.id ? ' selected' : '') + '>' + esc(b.title) + '</option>').join('') +
        '</select>' +
      '</div>' +
      '<div id="quoteList">' + quotesListHtml() + '</div>';
  }

  function renderQuoteList() {
    const el = $('quoteList');
    if (el) el.innerHTML = quotesListHtml();
    const count = $('quoteCount');
    if (count) count.textContent = filteredQuotes().length + '개';
  }

  /* ============================================================
   * View: 연력 (1년 달력 — 날짜 칸마다 읽은 책 제목)
   * ============================================================ */
  function logsByDateInYear(year) {
    const y = String(year);
    const map = new Map();
    for (const b of state.books) {
      for (const l of b.logs) {
        if (!l.date || l.date.slice(0, 4) !== y) continue;
        if (!map.has(l.date)) map.set(l.date, []);
        map.get(l.date).push({ book: b, log: l });
      }
    }
    return map;
  }

  function uniqueBooksForDay(items) {
    const seen = new Set();
    const out = [];
    for (const it of items) {
      if (seen.has(it.book.id)) continue;
      seen.add(it.book.id);
      out.push(it.book);
    }
    return out;
  }

  function finishedCountInYear(year) {
    const y = String(year);
    let n = 0;
    for (const b of state.books) {
      if (b.status !== 'finished') continue;
      const dates = b.logs.map((l) => l.date).filter(Boolean).sort();
      const last = dates.length ? dates[dates.length - 1] : String(b.updatedAt || '').slice(0, 10);
      if (last.slice(0, 4) === y) n += 1;
    }
    return n;
  }

  function dayCellHtml(ds, day, items) {
    const today = ds === todayStr();
    const base = 'cal-cell' + (today ? ' is-today' : '');
    if (!items || !items.length) {
      return '<div class="' + base + '" data-date="' + ds + '"><span class="cal-day">' + day + '</span></div>';
    }
    const books = uniqueBooksForDay(items);
    const shown = books.slice(0, 2);
    const multi = books.length > 1;
    const badges = shown.map((b) =>
      '<span class="cal-book' + (multi ? ' is-one-line' : '') + '">' + esc(b.title) + '</span>'
    ).join('');
    const more = books.length > 2 ? '<span class="cal-more">+' + (books.length - 2) + '</span>' : '';
    const label = ds + ' ' + books.map((b) => b.title).join(', ');
    return '<button type="button" class="' + base + ' has-log" data-action="open-day" data-date="' + ds + '" aria-label="' + escAttr(label) + '">' +
      '<span class="cal-day">' + day + '</span>' + badges + more + '</button>';
  }

  function monthCardHtml(year, month, byDate) {
    const first = new Date(year, month - 1, 1);
    const startDow = first.getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<div class="cal-cell is-empty" aria-hidden="true"></div>');
    let monthLogs = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = year + '-' + pad2(month) + '-' + pad2(d);
      const items = byDate.get(ds) || [];
      monthLogs += items.length;
      cells.push(dayCellHtml(ds, d, items));
    }
    while (cells.length % 7 !== 0) cells.push('<div class="cal-cell is-empty" aria-hidden="true"></div>');
    const wd = WEEKDAYS.map((w, i) => '<span' + (i === 0 ? ' class="is-sun"' : i === 6 ? ' class="is-sat"' : '') + '>' + w + '</span>').join('');
    return '<section class="card cal-month" data-month="' + month + '" aria-label="' + year + '년 ' + month + '월">' +
      '<div class="cal-month-head"><h3>' + month + '월</h3>' +
        (monthLogs ? '<span class="cal-month-count">' + monthLogs + '개 기록</span>' : '') + '</div>' +
      '<div class="cal-weekdays" aria-hidden="true">' + wd + '</div>' +
      '<div class="cal-grid">' + cells.join('') + '</div>' +
    '</section>';
  }

  function yearListHtml(year, byDate) {
    if (!byDate.size) {
      return '<div class="empty is-compact"><h3>' + year + '년에는 아직 기록이 없어요</h3><p>책을 읽고 기록을 남기면 날짜별로 여기에 모여요.</p></div>';
    }
    const dates = Array.from(byDate.keys()).sort();
    let html = '<div class="year-list">';
    let curMonth = '';
    dates.forEach((ds) => {
      const m = ds.slice(5, 7);
      if (m !== curMonth) {
        curMonth = m;
        html += '<h3 class="ym-h">' + Number(m) + '월</h3>';
      }
      const items = byDate.get(ds);
      const books = uniqueBooksForDay(items);
      const quoteCount = items.reduce((n, e) => n + ((e.log.quotes || []).length), 0);
      html += '<button type="button" class="ym-row" data-action="open-day" data-date="' + ds + '">' +
        '<span class="ym-date">' + esc(fmtDate(ds)) + '</span>' +
        '<span class="ym-books">' + books.map((b) => '<span class="ym-book">' + esc(b.title) + '</span>').join('') + '</span>' +
        '<span class="ym-meta">기록 ' + items.length + '개' + (quoteCount ? ' · 문장 ' + quoteCount + '개' : '') + ' ›</span>' +
      '</button>';
    });
    return html + '</div>';
  }

  function viewYear() {
    const year = ui.year;
    const byDate = logsByDateInYear(year);
    let logCount = 0;
    byDate.forEach((arr) => { logCount += arr.length; });
    const readDays = byDate.size;
    const finished = finishedCountInYear(year);
    const gridView = ui.yearView !== 'list';

    let html = '<div class="year-head">' +
        '<button type="button" class="icon-btn" data-action="year-prev" aria-label="이전 해">' + icon('chevronLeft', 22) + '</button>' +
        '<div class="year-label" id="yearLabel">' + year + '년</div>' +
        '<button type="button" class="icon-btn" data-action="year-next" aria-label="다음 해">' + icon('chevronRight', 22) + '</button>' +
      '</div>' +
      '<p class="year-summary" id="yearSummary">' + year + '년 · 읽은 날 ' + readDays + '일 · 기록 ' + logCount + '개 · 완독 ' + finished + '권</p>' +
      '<div class="segmented year-toggle" role="group" aria-label="연력 보기 방식">' +
        '<button type="button" data-action="year-view" data-view="grid" aria-pressed="' + gridView + '">격자 보기</button>' +
        '<button type="button" data-action="year-view" data-view="list" aria-pressed="' + (!gridView) + '">한눈에 보기</button>' +
      '</div>';

    if (gridView) {
      for (let m = 1; m <= 12; m++) html += monthCardHtml(year, m, byDate);
    } else {
      html += yearListHtml(year, byDate);
    }
    return html;
  }

  function openDaySheet(dateStr) {
    if (!isDateStr(dateStr)) return;
    const byDate = logsByDateInYear(dateStr.slice(0, 4));
    const items = byDate.get(dateStr) || [];
    if (!items.length) { showToast('이 날은 기록이 없어요.'); return; }
    const sorted = items.slice().sort((a, b) =>
      String(a.book.title).localeCompare(String(b.book.title), 'ko') || String(a.log.createdAt || '').localeCompare(String(b.log.createdAt || '')));
    const body = sorted.map(({ book, log }) => {
      const quotes = log.quotes || [];
      return '<article class="day-entry">' +
        '<div class="day-book">' + coverHtml(book.cover, book.title, 'cover-sm') +
          '<div class="day-book-info">' +
            '<h3>' + esc(book.title) + '</h3>' +
            '<p class="meta">' + esc([book.author, book.publisher].filter(Boolean).join(' · ') || '저자 미입력') + '</p>' +
            '<p class="log-pages">' + esc(logPageText(book, log.page)) + '</p>' +
          '</div>' +
          '<a class="btn btn-sm" href="#/book/' + escAttr(book.id) + '" data-action="day-book-link">책 보기</a>' +
        '</div>' +
        (log.note ? '<p class="log-note"><span class="day-note-label">그날의 감상</span>' + esc(log.note) + '</p>' : '') +
        (quotes.length ? '<div class="quote-list">' + quotes.map((q) =>
          '<div class="quote-item"><span class="q-text">' + esc(q.text) + '</span>' +
          (q.page !== null && q.page !== undefined ? '<span class="q-page">p.' + q.page + '</span>' : '') +
          (q.note ? '<span class="q-note">' + esc(q.note) + '</span>' : '') + '</div>'
        ).join('') + '</div>' : '') +
      '</article>';
    }).join('');
    openSheet(
      '<div class="sheet-head"><h2 class="sheet-title">' + esc(fmtDate(dateStr)) + ' 독서</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<div class="sheet-body"><div class="day-entries">' + body + '</div></div>' +
      '<div class="sheet-foot"><button type="button" class="btn" data-action="close-modal">닫기</button></div>'
    );
  }

  /* ============================================================
   * View: Settings
   * ============================================================ */
  function viewSettings() {
    const totals = countAll();
    const lastBackup = state.settings.lastBackupAt ? fmtDateTime(state.settings.lastBackupAt) : '아직 없음';

    return '' +
      '<h3 class="settings-h">데이터 백업</h3>' +
      '<section class="card setting-card">' +
        '<h3>JSON으로 백업하고 복원해요</h3>' +
        '<p>기록은 이 기기의 브라우저에만 저장돼요. 브라우저 데이터를 지우면 사라질 수 있으니 가끔 JSON 파일로 내보내 두세요.</p>' +
        '<p class="hint">마지막 내보내기: ' + esc(lastBackup) + '</p>' +
        '<div class="setting-actions">' +
          '<button type="button" class="btn btn-primary" data-action="export-json">' + icon('download', 18) + 'JSON 백업 내보내기</button>' +
          '<button type="button" class="btn" data-action="import-pick">' + icon('upload', 18) + 'JSON 백업 가져오기</button>' +
          '<input type="file" id="importFile" class="visually-hidden" accept="application/json,.json">' +
        '</div>' +
      '</section>' +

      '<h3 class="settings-h">홈 화면에 설치</h3>' +
      '<section class="card setting-card">' +
        '<h3>앱처럼 열어 쓰기</h3>' +
        '<p>홈 화면에 추가하면 주소창 없이 앱처럼 열려요. 한 번 열어 두면 오프라인에서도 서재가 열려요.</p>' +
        (deferredPrompt ? '<div class="setting-actions"><button type="button" class="btn btn-primary" data-action="install-app">' + icon('download', 18) + '지금 설치하기</button></div>' : '') +
        '<p class="sub-label">안드로이드 · 크롬</p>' +
        '<ol class="steps">' +
          '<li>크롬에서 이 페이지를 연 뒤 오른쪽 위 ⋮ 메뉴를 누릅니다.</li>' +
          '<li>‘홈 화면에 추가’를 누르고 ‘설치’를 선택합니다.</li>' +
          '<li>홈 화면의 ‘독서 기록’ 아이콘으로 엽니다.</li>' +
        '</ol>' +
        '<p class="sub-label">아이폰 · 사파리</p>' +
        '<ol class="steps">' +
          '<li>사파리 아래쪽 공유 버튼을 누릅니다.</li>' +
          '<li>‘홈 화면에 추가’를 선택하고 오른쪽 위 ‘추가’를 누릅니다.</li>' +
        '</ol>' +
      '</section>' +

      '<h3 class="settings-h">사진 글자 인식</h3>' +
      '<section class="card setting-card">' +
        '<h3>책 페이지를 찍어 문장·감상으로</h3>' +
        '<p>독서 기록의 ‘기억하고 싶은 문장’에서 사진을 찍거나 앨범·이미지 파일을 고르면 기기 안에서 글자를 읽어 문장으로 바꿔요. 스캔 결과에서 쪽수와 그 페이지의 감상까지 적어 바로 기록에 저장할 수 있고, 변환한 텍스트는 <b>.txt 파일</b>로 내려받아 보관할 수도 있어요. 사진은 서버로 보내지 않고 저장되지 않아요.</p>' +
        '<p class="hint">처음 한 번은 인식 프로그램(Tesseract.js)과 한국어 인식 데이터를 내려받아야 해서 인터넷이 필요해요. 이후에는 기기 브라우저에 저장된 데이터를 다시 써요.</p>' +
      '</section>' +

      '<h3 class="settings-h">지금 저장된 내용</h3>' +
      '<section class="card setting-card">' +
        '<div class="stats-grid">' +
          '<div class="stat"><b>' + totals.books + '</b><span>권의 책</span></div>' +
          '<div class="stat"><b>' + totals.logs + '</b><span>개의 기록</span></div>' +
          '<div class="stat"><b>' + totals.quotes + '</b><span>개의 문장</span></div>' +
        '</div>' +
        '<p class="hint">기록은 서버로 보내지 않고 이 브라우저에만 저장됩니다.</p>' +
      '</section>' +

      '<p class="app-foot">독서 기록 · v3.1.0<br>책 검색: 알라딘 → Google Books → Open Library · 사진 글자 인식: Tesseract.js(기기 내 처리) · 연력 달력 · 오프라인 지원(PWA)</p>';
  }

  /* ============================================================
   * Modal helpers
   * ============================================================ */
  function openSheet(html) {
    const root = $('modalRoot');
    root.innerHTML = '<div class="overlay" data-overlay><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>';
    document.body.classList.add('modal-open');
  }
  function openDialog(html) {
    const root = $('modalRoot');
    root.innerHTML = '<div class="overlay is-center" data-overlay><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>';
    document.body.classList.add('modal-open');
  }
  function openStackedSheet(html, modalName) {
    const root = $('modalRoot');
    root.insertAdjacentHTML('beforeend', '<div class="overlay" data-overlay data-modal="' + escAttr(modalName || '') + '"><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>');
    document.body.classList.add('modal-open');
  }
  function closeModal() {
    if (scanCtx) {
      cancelOcr();
      if (scanCtx.targetRow) scanCtx.targetRow.classList.remove('is-scan-target');
      scanCtx = null;
    }
    $('modalRoot').innerHTML = '';
    document.body.classList.remove('modal-open');
    pendingConfirm = null;
    pendingImport = null;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
  }

  function openConfirm(title, message, confirmLabel) {
    openDialog(
      '<div class="dialog-body">' +
        '<h2 class="dialog-title">' + esc(title) + '</h2>' +
        '<p class="dialog-text">' + esc(message) + '</p>' +
      '</div>' +
      '<div class="dialog-actions">' +
        '<button type="button" class="btn" data-action="confirm-no">취소</button>' +
        '<button type="button" class="btn btn-dark" data-action="confirm-yes">' + esc(confirmLabel || '삭제') + '</button>' +
      '</div>'
    );
  }

  /* ============================================================
   * Book search (Google Books first, Open Library fallback)
   * ============================================================ */
  async function fetchJson(url, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchGoogleBooks(q) {
    const url = 'https://www.googleapis.com/books/v1/volumes?q=' + encodeURIComponent(q) + '&maxResults=20&printType=books';
    const data = await fetchJson(url);
    const items = Array.isArray(data.items) ? data.items : [];
    const seen = new Set();
    const out = [];
    for (const it of items) {
      const v = it.volumeInfo || {};
      const title = str(v.title);
      if (!title) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      let cover = normalizeCover(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail));
      cover = cover.replace('&zoom=1', '&zoom=2');
      out.push({
        source: 'google',
        sourceId: str(it.id),
        title: title,
        author: Array.isArray(v.authors) ? v.authors.join(', ') : '',
        publisher: str(v.publisher),
        totalPages: Number(v.pageCount) > 0 ? Number(v.pageCount) : 0,
        cover: cover,
        year: str(v.publishedDate).slice(0, 4),
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  async function fetchOpenLibrary(q) {
    const url = 'https://openlibrary.org/search.json?q=' + encodeURIComponent(q) +
      '&limit=20&fields=key,title,author_name,first_publish_year,publisher,cover_i,number_of_pages_median';
    const data = await fetchJson(url);
    const docs = Array.isArray(data.docs) ? data.docs : [];
    const seen = new Set();
    const out = [];
    for (const d of docs) {
      const title = str(d.title);
      if (!title) continue;
      const author = Array.isArray(d.author_name) ? d.author_name.slice(0, 3).join(', ') : '';
      const key = title.toLowerCase() + '|' + author.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        source: 'openlibrary',
        sourceId: str(d.key),
        title: title,
        author: author,
        publisher: Array.isArray(d.publisher) && d.publisher.length ? str(d.publisher[0]) : '',
        totalPages: Number(d.number_of_pages_median) > 0 ? Number(d.number_of_pages_median) : 0,
        cover: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg' : '',
        year: d.first_publish_year ? String(d.first_publish_year) : '',
      });
      if (out.length >= 20) break;
    }
    return out;
  }

  function searchSourceLabel(source) {
    if (source === 'aladin') return '알라딘';
    if (source === 'google') return 'Google Books';
    return 'Open Library';
  }

  async function fetchAladinSearch(q) {
    const base = apiBase();
    if (!base) throw new Error('aladin_unconfigured');
    const data = await fetchJson(base + '/search?q=' + encodeURIComponent(q), 9000);
    if (!data || !data.ok || !Array.isArray(data.results)) throw new Error('aladin_bad_response');
    const out = [];
    for (const r of data.results) {
      const title = str(r.title);
      const itemId = str(r.itemId);
      if (!title || !itemId) continue;
      out.push({
        source: 'aladin',
        sourceId: itemId,
        itemId: itemId,
        title: title,
        subtitle: str(r.subtitle),
        author: str(r.author),
        publisher: str(r.publisher),
        totalPages: 0,
        cover: normalizeCover(r.cover),
        year: str(r.year),
        link: str(r.link),
      });
    }
    return out;
  }

  async function fetchAladinDetail(itemId) {
    const base = apiBase();
    if (!base) throw new Error('aladin_unconfigured');
    const data = await fetchJson(base + '/detail?itemId=' + encodeURIComponent(itemId), 9000);
    if (!data || !data.ok) throw new Error('aladin_detail_failed');
    return {
      totalPages: Number(data.totalPages) > 0 ? Number(data.totalPages) : 0,
      isbn: str(data.isbn),
      cover: normalizeCover(data.cover),
      title: str(data.title),
      author: str(data.author),
      publisher: str(data.publisher),
      year: str(data.year),
    };
  }

  function searchResultsHtml() {
    if (search.loading) return '<div class="search-state">검색 중…</div>';
    if (search.error) {
      return '<div class="search-state">' + esc(search.error) +
        '<br><button type="button" class="btn" data-action="manual-add">직접 입력하기</button></div>';
    }
    if (!search.done) return '';
    if (!search.results.length) {
      return '<div class="search-state">‘' + esc(search.query) + '’ 검색 결과가 없어요.<br>제목 일부만 넣거나 저자로 다시 찾아보세요.' +
        '<br><button type="button" class="btn" data-action="manual-add">직접 입력하기</button></div>';
    }
    const src = searchSourceLabel(search.source);
    return '<p class="result-source">' + src + ' 검색 결과 ' + search.results.length + '건</p>' +
      '<div class="result-list">' + search.results.map((r, i) => {
        const meta = [
          r.author || '저자 미상',
          r.publisher,
          r.year ? r.year + '년' : '',
          r.totalPages ? r.totalPages + '쪽' : '',
        ].filter(Boolean).join(' · ');
        return '<div class="result-item">' +
          coverHtml(r.cover, r.title, 'cover-sm') +
          '<div class="result-info">' +
            '<h4 class="result-title">' + esc(r.title) + '</h4>' +
            (r.subtitle ? '<p class="result-sub">' + esc(r.subtitle) + '</p>' : '') +
            '<p class="result-meta">' + esc(meta) + '</p>' +
          '</div>' +
          '<button type="button" class="btn btn-sm" data-action="pick-result" data-idx="' + i + '">선택</button>' +
        '</div>';
      }).join('') + '</div>';
  }

  function updateSearchResults() {
    const el = $('searchResults');
    if (el) el.innerHTML = searchResultsHtml();
  }

  async function doSearch(rawQuery) {
    const q = str(rawQuery);
    const seq = ++searchSeq;
    search.query = q;
    if (!q) {
      search.loading = false;
      search.error = '검색어를 입력해 주세요.';
      search.results = [];
      search.done = false;
      updateSearchResults();
      return;
    }
    search.loading = true;
    search.error = null;
    search.results = [];
    search.done = false;
    updateSearchResults();

    let aladin = null;
    let google = null;
    let openlib = null;
    let aladinFailed = false;
    let googleFailed = false;
    let openlibFailed = false;
    try { aladin = await fetchAladinSearch(q); } catch (e) { aladinFailed = true; }
    if (seq !== searchSeq) return;
    if (!aladin || !aladin.length) {
      try { google = await fetchGoogleBooks(q); } catch (e) { googleFailed = true; }
      if (seq !== searchSeq) return;
    }
    if ((!aladin || !aladin.length) && (!google || !google.length)) {
      try { openlib = await fetchOpenLibrary(q); } catch (e) { openlibFailed = true; }
      if (seq !== searchSeq) return;
    }

    search.loading = false;
    search.done = true;
    const results = (aladin && aladin.length) ? aladin : ((google && google.length) ? google : (openlib || []));
    if (results.length) {
      search.results = results;
      search.source = results[0].source;
      search.error = null;
    } else if (aladinFailed && googleFailed && openlibFailed) {
      search.results = [];
      search.source = null;
      search.error = '책 정보를 불러오지 못했어요. 인터넷 연결을 확인하거나 직접 입력해 주세요.';
    } else {
      search.results = [];
      search.source = null;
      search.error = null;
    }
    updateSearchResults();
  }

  function openSearchModal() {
    search.query = '';
    search.loading = false;
    search.results = [];
    search.source = null;
    search.error = null;
    search.done = false;
    searchSeq += 1;
    openSheet(
      '<div class="sheet-head"><h2 class="sheet-title">책 추가</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<div class="sheet-body">' +
        '<form id="searchForm" class="search-bar" role="search" autocomplete="off">' +
          '<input id="searchInput" class="input" type="search" placeholder="책 제목이나 저자로 검색" enterkeyhint="search" aria-label="책 검색어">' +
          '<button type="submit" class="btn btn-primary">검색</button>' +
        '</form>' +
        '<p class="search-note">알라딘에서 먼저 찾고, 연결되지 않거나 결과가 없으면 Google Books와 Open Library에서 다시 찾아요.</p>' +
        '<div id="searchResults" class="search-results">' + searchResultsHtml() + '</div>' +
      '</div>' +
      '<div class="sheet-foot"><button type="button" class="btn btn-block" data-action="manual-add">' + icon('pencil', 16) + '검색 없이 직접 입력</button></div>'
    );
    const inp = $('searchInput');
    // 탭(사용자 제스처) 안에서 바로 포커스해 키보드가 열리게 하고, 위치 보정은
    // v3.1 visualViewport 추적(syncViewportVars·scheduleRevealFocusedField)이 맡는다.
    if (inp) inp.focus({ preventScroll: true });
    scheduleRevealFocusedField();
  }

  /* ============================================================
   * Book add / edit form
   * ============================================================ */
  function openBookForm(opts) {
    opts = opts || {};
    const mode = opts.mode === 'edit' ? 'edit' : 'add';
    let data;
    if (mode === 'edit') {
      const b = getBook(opts.bookId);
      if (!b) return;
      data = { title: b.title, author: b.author, publisher: b.publisher, isbn: b.isbn || '', totalPages: b.totalPages || '', cover: b.cover, status: b.status, currentPage: b.currentPage || '' };
    } else {
      const pf = opts.prefill || {};
      data = {
        title: pf.title || '', author: pf.author || '', publisher: pf.publisher || '', isbn: pf.isbn || '',
        totalPages: pf.totalPages || '', cover: pf.cover || '', status: 'toRead', currentPage: '',
      };
    }
    bookFormCtx = { mode: mode, bookId: opts.bookId || null, aladinItemId: null, aladinDetailDone: false };

    let srcNote = '';
    if (mode === 'add' && opts.prefill && opts.prefill.source) {
      if (opts.prefill.source === 'aladin') {
        srcNote = '<div class="notice" id="bookFormNotice">알라딘에서 가져온 정보예요. 쪽수·표지를 불러오는 중…</div>';
        bookFormCtx.aladinItemId = opts.prefill.itemId || null;
      } else {
        srcNote = '<div class="notice" id="bookFormNotice">' + searchSourceLabel(opts.prefill.source) + '에서 가져온 정보예요. 빠진 항목은 여기서 채울 수 있어요.</div>';
      }
    }

    openSheet(
      '<div class="sheet-head"><h2 class="sheet-title">' + (mode === 'edit' ? '책 정보 수정' : '책 추가') + '</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<form id="bookForm" novalidate>' +
        '<div class="sheet-body">' +
          srcNote +
          '<div class="field"><label class="field-label" for="bfTitle">제목</label>' +
            '<input id="bfTitle" class="input" type="text" required maxlength="200" value="' + escAttr(data.title) + '" placeholder="책 제목"></div>' +
          '<div class="field"><label class="field-label" for="bfAuthor">저자</label>' +
            '<input id="bfAuthor" class="input" type="text" maxlength="120" value="' + escAttr(data.author) + '" placeholder="저자 (선택)"></div>' +
          '<div class="field"><label class="field-label" for="bfPublisher">출판사</label>' +
            '<input id="bfPublisher" class="input" type="text" maxlength="120" value="' + escAttr(data.publisher) + '" placeholder="출판사 (선택)"></div>' +
          '<div class="field"><label class="field-label" for="bfIsbn">ISBN (선택)</label>' +
            '<input id="bfIsbn" class="input" type="text" inputmode="numeric" maxlength="20" value="' + escAttr(data.isbn) + '" placeholder="예: 9791168343443"></div>' +
          '<div class="field"><label class="field-label" for="bfTotal">총 페이지 수</label>' +
            '<input id="bfTotal" class="input" type="number" inputmode="numeric" min="0" max="20000" step="1" value="' + escAttr(data.totalPages) + '" placeholder="예: 416"></div>' +
          '<div class="field"><label class="field-label" for="bfCover">표지 이미지 URL</label>' +
            '<input id="bfCover" class="input" type="url" inputmode="url" value="' + escAttr(data.cover) + '" placeholder="https://... (선택)"></div>' +
          '<div class="field"><label class="field-label" for="bfStatus">읽는 상태</label>' +
            '<select id="bfStatus" class="select">' +
              STATUS_ORDER.map((k) => '<option value="' + k + '"' + (data.status === k ? ' selected' : '') + '>' + STATUS_LABEL[k] + '</option>').join('') +
            '</select></div>' +
          '<div class="field"><label class="field-label" for="bfCurrent">현재 읽은 쪽</label>' +
            '<input id="bfCurrent" class="input" type="number" inputmode="numeric" min="0" max="20000" step="1" value="' + escAttr(data.currentPage) + '" placeholder="0">' +
            '<p class="hint" id="bfHint"></p></div>' +
          '<p class="form-error" id="bookFormError"></p>' +
        '</div>' +
        '<div class="sheet-foot">' +
          '<button type="button" class="btn" data-action="close-modal">취소</button>' +
          '<button type="submit" class="btn btn-primary">' + (mode === 'edit' ? '수정 저장' : '서재에 추가') + '</button>' +
        '</div>' +
      '</form>'
    );
    updateBookFormHint();
    if (mode === 'add' && bookFormCtx && bookFormCtx.aladinItemId) applyAladinDetail(bookFormCtx.aladinItemId);
  }

  async function applyAladinDetail(itemId) {
    const ctx = bookFormCtx;
    if (!ctx || ctx.mode !== 'add' || ctx.aladinDetailDone) return;
    ctx.aladinDetailDone = true;
    const noticeEl = $('bookFormNotice');
    try {
      const d = await fetchAladinDetail(itemId);
      if (bookFormCtx !== ctx || !document.getElementById('bookForm')) return;
      const filled = [];
      if (d.totalPages > 0 && !$('bfTotal').value.trim()) {
        $('bfTotal').value = d.totalPages;
        filled.push(d.totalPages + '쪽');
      }
      if (d.isbn && !$('bfIsbn').value.trim()) $('bfIsbn').value = d.isbn;
      if (d.cover) {
        const cur = $('bfCover').value.trim();
        if (!cur || (/\/cover\d+\//i.test(cur) && !/\/cover500\//i.test(cur))) {
          $('bfCover').value = d.cover;
          filled.push('표지');
        }
      }
      if (d.author && !$('bfAuthor').value.trim()) $('bfAuthor').value = d.author;
      if (d.publisher && !$('bfPublisher').value.trim()) $('bfPublisher').value = d.publisher;
      updateBookFormHint();
      if (noticeEl) {
        noticeEl.textContent = filled.length
          ? '알라딘에서 가져왔어요. ' + filled.join('·') + ' 정보를 자동으로 채웠어요. 빠진 항목은 여기서 채울 수 있어요.'
          : '알라딘에서 가져온 정보예요. 빠진 항목은 여기서 채울 수 있어요.';
      }
    } catch (e) {
      if (bookFormCtx !== ctx || !document.getElementById('bookForm')) return;
      if (noticeEl) noticeEl.textContent = '알라딘 상세 정보를 불러오지 못했어요. 쪽수는 직접 입력할 수 있어요.';
    }
  }

  function updateBookFormHint() {
    const hint = $('bfHint');
    if (!hint) return;
    const totalRaw = $('bfTotal') ? $('bfTotal').value.trim() : '';
    const curRaw = $('bfCurrent') ? $('bfCurrent').value.trim() : '';
    const total = totalRaw === '' ? 0 : toInt(totalRaw, 0);
    const cur = curRaw === '' ? 0 : toInt(curRaw, 0);
    hint.className = 'hint';
    if (total > 0 && cur >= 0 && curRaw !== '') {
      if (cur > total) {
        hint.textContent = '총 페이지 수보다 큰 쪽수예요. 저장하면 총 페이지 수로 맞춰져요.';
        hint.classList.add('is-error');
      } else {
        hint.textContent = total + '쪽 중 ' + cur + '쪽 · ' + Math.round((cur / total) * 100) + '%';
        hint.classList.add('is-accent');
      }
    } else if (total > 0) {
      hint.textContent = '총 ' + total + '쪽';
    } else if (cur > 0) {
      hint.textContent = cur + '쪽 읽음 · 총 페이지를 넣으면 진행률을 계산해요.';
    } else {
      hint.textContent = '총 페이지를 넣으면 진행률이 자동으로 계산돼요.';
    }
  }

  function submitBookForm() {
    const errEl = $('bookFormError');
    const fail = (msg) => { if (errEl) errEl.textContent = msg; };
    const title = $('bfTitle').value.trim();
    const author = $('bfAuthor').value.trim();
    const publisher = $('bfPublisher').value.trim();
    const isbn = $('bfIsbn') ? $('bfIsbn').value.trim() : '';
    const totalRaw = $('bfTotal').value.trim();
    const coverRaw = $('bfCover').value.trim();
    const status = $('bfStatus').value;
    const curRaw = $('bfCurrent').value.trim();

    if (!title) return fail('책 제목을 입력해 주세요.');
    const totalPages = totalRaw === '' ? 0 : toInt(totalRaw, -1);
    if (totalRaw !== '' && (totalPages < 0 || totalPages > 20000)) return fail('총 페이지 수는 0~20000 사이 숫자로 입력해 주세요.');
    let currentPage = curRaw === '' ? 0 : toInt(curRaw, -1);
    if (curRaw !== '' && (currentPage < 0 || currentPage > 20000)) return fail('현재 읽은 쪽은 0 이상의 숫자로 입력해 주세요.');
    if (totalPages > 0 && currentPage > totalPages) currentPage = totalPages;
    if (status === 'finished' && totalPages > 0) currentPage = totalPages;
    let cover = '';
    if (coverRaw) {
      cover = normalizeCover(coverRaw);
      if (!cover) return fail('표지 주소는 https://로 시작하는 주소를 넣어 주세요.');
    }
    const now = new Date().toISOString();

    if (bookFormCtx && bookFormCtx.mode === 'edit') {
      const book = getBook(bookFormCtx.bookId);
      if (!book) return;
      Object.assign(book, {
        title: title, author: author, publisher: publisher, isbn: isbn, totalPages: totalPages,
        cover: cover, status: STATUS_ORDER.includes(status) ? status : 'toRead',
        currentPage: Math.max(0, currentPage), updatedAt: now,
      });
      if (book.totalPages > 0 && book.currentPage >= book.totalPages) book.status = 'finished';
      saveState();
      closeModal();
      render();
      showToast('책 정보를 수정했어요.');
      return;
    }

    const book = normalizeBook({
      id: uid('b_'), title: title, author: author, publisher: publisher, isbn: isbn,
      totalPages: totalPages, cover: cover, status: STATUS_ORDER.includes(status) ? status : 'toRead',
      currentPage: Math.max(0, currentPage), createdAt: now, updatedAt: now, logs: [],
    });
    state.books.unshift(book);
    saveState();
    closeModal();
    ui.filter = book.status;
    if (parseRoute().name !== 'library') {
      location.hash = '#/library';
    } else {
      render({ scrollTop: true });
    }
    showToast('‘' + book.title + '’ 책을 서재에 추가했어요.');
  }

  /* ============================================================
   * Reading log form
   * ============================================================ */
  function quoteRowHtml(q) {
    q = q || {};
    const pageVal = (q.page === null || q.page === undefined || q.page === '') ? '' : q.page;
    return '<div class="quote-row">' +
      '<div class="quote-row-label">문장</div>' +
      '<textarea class="textarea quote-text-input" rows="2" maxlength="2000" placeholder="기억하고 싶은 문장을 그대로 적어 보세요">' + esc(q.text || '') + '</textarea>' +
      '<textarea class="textarea quote-note-input" rows="2" maxlength="1000" aria-label="이 문장에 대한 감상·느낌" placeholder="이 문장을 읽고 든 감상·느낌 (선택)">' + esc(q.note || '') + '</textarea>' +
      '<div class="quote-row-foot">' +
        '<input class="input quote-page-input" type="number" inputmode="numeric" min="0" step="1" placeholder="쪽수" value="' + escAttr(pageVal) + '" aria-label="문장 쪽수">' +
        '<button type="button" class="btn-text" data-action="remove-quote-row">삭제</button>' +
      '</div>' +
    '</div>';
  }

  function addQuoteRow() {
    const rows = $('quoteRows');
    if (!rows) return;
    rows.insertAdjacentHTML('beforeend', quoteRowHtml({}));
    const all = rows.querySelectorAll('.quote-row');
    lastQuoteRow = all[all.length - 1] || null;
    const inputs = rows.querySelectorAll('.quote-text-input');
    const last = inputs[inputs.length - 1];
    if (last) last.focus({ preventScroll: true });
  }

  function updateLogPageHint() {
    if (!logFormCtx) return;
    const book = getBook(logFormCtx.bookId);
    const el = $('logPageHint');
    const input = $('logPageInput');
    if (!book || !el || !input) return;
    el.className = 'hint';
    const raw = input.value.trim();
    if (raw === '') {
      el.textContent = book.totalPages > 0
        ? '쪽수를 비우면 진행률은 그대로예요. (총 ' + book.totalPages + '쪽)'
        : '쪽수를 비우면 진행률은 그대로예요.';
      return;
    }
    const page = toInt(raw, -1);
    if (page < 0) {
      el.textContent = '0 이상의 숫자를 넣어 주세요.';
      el.classList.add('is-error');
      return;
    }
    if (book.totalPages > 0) {
      if (page > book.totalPages) {
        el.textContent = '총 페이지(' + book.totalPages + '쪽)보다 큰 쪽수예요.';
        el.classList.add('is-error');
        return;
      }
      el.textContent = book.totalPages + '쪽 중 ' + page + '쪽 · ' + Math.round((page / book.totalPages) * 100) + '%';
      el.classList.add('is-accent');
    } else {
      el.textContent = page + '쪽까지 읽음';
      el.classList.add('is-accent');
    }
  }

  function openLogForm(bookId, opts) {
    opts = opts || {};
    const book = getBook(bookId);
    if (!book) return;
    const logId = opts.logId || null;
    let log = logId ? book.logs.find((l) => l.id === logId) : null;
    const date = opts.date || todayStr();
    let autoLoaded = false;
    if (!log) {
      const existing = book.logs.find((l) => l.date === date);
      if (existing) { log = existing; autoLoaded = true; }
    }
    const pageLogs = book.logs
      .filter((l) => l.page !== null && l.page !== undefined)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    let pageVal = '';
    if (log) {
      pageVal = (log.page === null || log.page === undefined) ? '' : log.page;
    } else if (!opts.quoteOnly) {
      if (book.currentPage > 0) pageVal = book.currentPage;
      else if (pageLogs.length) pageVal = pageLogs[0].page;
    }

    const quotes = log ? (log.quotes || []).slice() : [];
    logFormCtx = { bookId: bookId, editingLogId: log ? log.id : null, quoteOnly: !!opts.quoteOnly };
    const heading = log ? '독서 기록 수정' : (opts.quoteOnly ? '문장 추가' : '독서 기록 추가');
    const notice = (log && autoLoaded) ? '이 날짜에 이미 기록이 있어 불러왔어요. 이어서 고쳐 저장할 수 있어요.' : '';

    openSheet(
      '<div class="sheet-head"><h2 class="sheet-title" id="logFormTitle">' + heading + '</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<form id="logForm" novalidate>' +
        '<div class="sheet-body">' +
          '<p class="notice" id="logNotice">' + esc(notice) + '</p>' +
          '<div class="field"><label class="field-label" for="logDateInput">날짜</label>' +
            '<input id="logDateInput" class="input" type="date" value="' + escAttr(log ? log.date : date) + '" max="' + todayStr() + '"></div>' +
          '<div class="field"><label class="field-label" for="logPageInput">몇 쪽까지 읽었나요</label>' +
            '<input id="logPageInput" class="input" type="number" inputmode="numeric" min="0" step="1" ' +
              (book.totalPages > 0 ? 'max="' + book.totalPages + '" ' : '') +
              'value="' + escAttr(pageVal) + '" placeholder="예: 42">' +
            '<p class="hint" id="logPageHint"></p></div>' +
          '<div class="field"><label class="field-label" for="logNoteInput">그날의 감상</label>' +
            '<textarea id="logNoteInput" class="textarea" rows="4" maxlength="4000" placeholder="오늘 읽은 느낌, 기억에 남는 부분…">' + esc(log ? log.note : '') + '</textarea></div>' +
          '<div class="field">' +
            '<span class="field-label">기억하고 싶은 문장</span>' +
            '<div class="quote-rows" id="quoteRows">' + quotes.map(quoteRowHtml).join('') + '</div>' +
            '<button type="button" class="btn add-quote-btn" data-action="add-quote-row">' + icon('plus', 16) + '문장 추가</button>' +
            '<div class="scan-actions">' +
              '<button type="button" class="btn" data-action="scan-camera">' + icon('camera', 16) + '사진 찍어 스캔</button>' +
              '<button type="button" class="btn" data-action="scan-album">' + icon('image', 16) + '앨범에서 선택</button>' +
            '</div>' +
            '<input type="file" id="scanCameraInput" class="visually-hidden" accept="image/*" capture="environment">' +
            '<input type="file" id="scanAlbumInput" class="visually-hidden" accept="image/*">' +
            '<p class="hint scan-hint">책 페이지를 <b>사진으로 찍거나</b>(사진 찍어 스캔), 앨범의 <b>스크린샷·이미지 파일</b>을 고르면(앨범에서 선택) 글자를 읽어 문장으로 바꿔요. 스캔 결과에서 쪽수와 이 페이지의 감상을 적어 바로 저장하거나, 텍스트를 <b>.txt 파일</b>로도 내려받을 수 있어요.</p>' +
          '</div>' +
          '<p class="form-error" id="logFormError"></p>' +
        '</div>' +
        '<div class="sheet-foot">' +
          '<button type="button" class="btn" data-action="close-modal">취소</button>' +
          '<button type="submit" class="btn btn-primary">' + (log ? '수정 저장' : '저장') + '</button>' +
        '</div>' +
      '</form>'
    );
    if (!quotes.length) {
      const rows = $('quoteRows');
      if (rows) rows.innerHTML = quoteRowHtml({});
    }
    const rowEls = document.querySelectorAll('#quoteRows .quote-row');
    lastQuoteRow = rowEls.length ? rowEls[rowEls.length - 1] : null;
    updateLogPageHint();
  }

  function changeLogDate() {
    if (!logFormCtx) return;
    const book = getBook(logFormCtx.bookId);
    const dateInput = $('logDateInput');
    if (!book || !dateInput) return;
    const date = dateInput.value;
    if (!isDateStr(date)) return;
    const other = book.logs.find((l) => l.date === date && l.id !== logFormCtx.editingLogId);
    const noticeEl = $('logNotice');
    if (other) {
      logFormCtx.editingLogId = other.id;
      const titleEl = $('logFormTitle');
      if (titleEl) titleEl.textContent = '독서 기록 수정';
      $('logPageInput').value = (other.page === null || other.page === undefined) ? '' : other.page;
      $('logNoteInput').value = other.note || '';
      $('quoteRows').innerHTML = (other.quotes && other.quotes.length) ? other.quotes.map(quoteRowHtml).join('') : quoteRowHtml({});
      if (noticeEl) noticeEl.textContent = '이 날짜의 기존 기록을 불러왔어요.';
      const submitBtn = document.querySelector('#logForm button[type="submit"]');
      if (submitBtn) submitBtn.textContent = '수정 저장';
      updateLogPageHint();
    } else if (noticeEl) {
      noticeEl.textContent = '';
    }
  }

  function submitLogForm() {
    if (!logFormCtx) return;
    const book = getBook(logFormCtx.bookId);
    if (!book) return;
    const errEl = $('logFormError');
    const fail = (msg) => { if (errEl) errEl.textContent = msg; };

    const date = $('logDateInput').value;
    if (!isDateStr(date)) return fail('날짜를 선택해 주세요.');
    const pageRaw = $('logPageInput').value.trim();
    let page = null;
    if (pageRaw !== '') {
      page = toInt(pageRaw, -1);
      if (page < 0) return fail('읽은 쪽수는 0 이상의 숫자로 넣어 주세요.');
      if (book.totalPages > 0 && page > book.totalPages) return fail('총 페이지(' + book.totalPages + '쪽)보다 큰 쪽수는 넣을 수 없어요.');
    }
    const note = $('logNoteInput').value.trim();
    const quotes = [];
    document.querySelectorAll('#quoteRows .quote-row').forEach((row) => {
      const text = row.querySelector('.quote-text-input').value.trim();
      if (!text) return;
      const pRaw = row.querySelector('.quote-page-input').value.trim();
      let qp = null;
      if (pRaw !== '') {
        const n = toInt(pRaw, -1);
        if (n >= 0) qp = n;
      }
      quotes.push({ id: uid('q_'), text: text, page: qp, note: (row.querySelector('.quote-note-input') ? row.querySelector('.quote-note-input').value.trim() : '') });
    });
    if (page === null && !note && quotes.length === 0) {
      return fail('쪽수·감상·문장 중 하나는 적어 주세요.');
    }

    const now = new Date().toISOString();
    let log = logFormCtx.editingLogId ? book.logs.find((l) => l.id === logFormCtx.editingLogId) : null;
    if (!log) {
      const sameDate = book.logs.find((l) => l.date === date);
      if (sameDate) log = sameDate;
    }
    if (!log) {
      log = { id: uid('l_'), date: date, page: null, note: '', quotes: [], createdAt: now, updatedAt: now };
      book.logs.push(log);
    }
    log.date = date;
    log.page = page;
    log.note = note;
    log.quotes = quotes;
    log.updatedAt = now;
    book.logs.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

    const pageLogs = book.logs
      .filter((l) => l.page !== null && l.page !== undefined)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    if (pageLogs.length) book.currentPage = pageLogs[0].page;

    let movedTo = null;
    if (book.totalPages > 0 && book.currentPage >= book.totalPages && book.status !== 'finished') {
      book.status = 'finished';
      movedTo = 'finished';
    } else if (book.status === 'toRead' && book.currentPage > 0) {
      book.status = 'reading';
      movedTo = 'reading';
    }
    book.updatedAt = now;
    saveState();
    closeModal();
    render();
    showToast(movedTo === 'finished' ? '기록을 저장했어요. 다 읽은 책으로 옮겼어요.'
      : movedTo === 'reading' ? '기록을 저장했어요. 읽는 중으로 옮겼어요.' : '기록을 저장했어요.');
  }

  /* ============================================================
   * Photo scan → OCR (Tesseract.js, on-device only)
   * ============================================================ */
  function currentQuoteTargetRow() {
    if (lastQuoteRow && document.contains(lastQuoteRow)) return lastQuoteRow;
    const rows = document.querySelectorAll('#quoteRows .quote-row');
    return rows.length ? rows[rows.length - 1] : null;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
      img.src = url;
    });
  }

  function enhanceCanvas(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    let image;
    try { image = ctx.getImageData(0, 0, w, h); } catch (e) { return; }
    const data = image.data;
    const total = w * h;
    const hist = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      data[i] = data[i + 1] = data[i + 2] = g;
      hist[g] += 1;
    }
    // contrast stretch between the 1% and 99% luminance percentiles
    const lowCut = total * 0.01;
    const highCut = total * 0.99;
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lowCut) { lo = v; break; } }
    acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= highCut) { hi = v; break; } }
    const range = hi - lo;
    if (range >= 16) {
      const lut = new Uint8Array(256);
      for (let v = 0; v < 256; v++) {
        lut[v] = Math.max(0, Math.min(255, Math.round(((v - lo) * 255) / range)));
      }
      for (let i = 0; i < data.length; i += 4) {
        const v = lut[data[i]];
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
    } else {
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }

  function renderScanPreview() {
    const c = scanCtx;
    const canvas = $('scanCanvas');
    if (!c || !c.img || !canvas) return;
    const MAX = 1800;
    const rot = ((c.rotation % 360) + 360) % 360;
    const sw = c.img.naturalWidth || c.img.width;
    const sh = c.img.naturalHeight || c.img.height;
    const swap = rot === 90 || rot === 270;
    const boxW = swap ? sh : sw;
    const boxH = swap ? sw : sh;
    const scale = Math.min(1, MAX / Math.max(boxW, boxH));
    const dw = Math.max(1, Math.round(boxW * scale));
    const dh = Math.max(1, Math.round(boxH * scale));
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dw, dh);
    ctx.translate(dw / 2, dh / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const iw = sw * scale, ih = sh * scale;
    ctx.drawImage(c.img, -iw / 2, -ih / 2, iw, ih);
    ctx.restore();
    if (c.enhance) enhanceCanvas(canvas);
  }

  function scanSheetHtml() {
    return '<div class="sheet-head"><h2 class="sheet-title">사진으로 문장 스캔</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<div class="sheet-body">' +
        '<div class="scan-preview-wrap"><canvas id="scanCanvas" class="scan-canvas" aria-label="스캔 미리보기"></canvas></div>' +
        '<div class="scan-toolbar">' +
          '<button type="button" class="btn btn-sm" data-action="scan-rotate" id="scanRotateBtn">' + icon('rotate', 16) + '90° 회전</button>' +
          '<button type="button" class="btn btn-sm is-toggle-on" data-action="scan-enhance" id="scanEnhanceBtn" aria-pressed="true">' + icon('sparkle', 16) + '선명하게 보정</button>' +
        '</div>' +
        '<p class="hint" id="scanHint"></p>' +
        '<p class="notice" id="scanFirstNote"></p>' +
        '<div class="ocr-progress" id="ocrProgress" hidden>' +
          '<div class="bar"><span id="ocrBar" style="width:0%"></span></div>' +
          '<p class="hint is-accent" id="ocrStatus">준비 중…</p>' +
        '</div>' +
        '<p class="form-error" id="scanError"></p>' +
        '<div class="ocr-result" id="ocrResult" hidden>' +
          '<div class="ocr-result-head">' +
            '<label class="field-label" for="ocrTextArea">변환된 텍스트 — 오타를 고치고 저장하세요</label>' +
            '<button type="button" class="btn btn-sm txt-save-btn" data-action="scan-save-txt">' + icon('download', 16) + '텍스트(.txt)로 저장</button>' +
          '</div>' +
          '<textarea id="ocrTextArea" class="textarea" rows="5" maxlength="4000"></textarea>' +
          '<div class="ocr-fields">' +
            '<div class="field ocr-field-page">' +
              '<label class="field-label" for="ocrPageInput">이 페이지 쪽수</label>' +
              '<input id="ocrPageInput" class="input" type="number" inputmode="numeric" min="0" step="1" placeholder="예: 42"></div>' +
            '<div class="field ocr-field-note">' +
              '<label class="field-label" for="ocrNoteInput">이 페이지 감상·느낌</label>' +
              '<textarea id="ocrNoteInput" class="textarea" rows="3" maxlength="2000" placeholder="이 문장을 읽고 든 생각이나 느낌을 적어 보세요 (선택)"></textarea>' +
              '<p class="hint">내용은 저장하거나 텍스트 파일로 내려받기 전까지만 기기에 머물러요.</p></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-foot" id="scanFoot"></div>';
  }

  async function openScanSheet(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      showToast('이미지 파일만 스캔할 수 있어요.');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      showToast('사진 용량이 너무 커요. 30MB 이하 사진을 골라 주세요.');
      return;
    }
    let targetRow = currentQuoteTargetRow();
    if (!targetRow) { addQuoteRow(); targetRow = currentQuoteTargetRow(); }
    if (targetRow) { lastQuoteRow = targetRow; targetRow.classList.add('is-scan-target'); }
    openStackedSheet(scanSheetHtml(), 'scan');
    scanCtx = {
      file: file, img: null, enhance: true, rotation: 0,
      running: false, ocrState: 'idle', ocrText: '', progress: 0, statusText: '',
      error: null, worker: null, jobId: 0, targetRow: targetRow,
    };
    updateScanUi();
    try {
      const img = await loadImageFromFile(file);
      if (!scanCtx) return;
      scanCtx.img = img;
      renderScanPreview();
    } catch (e) {
      if (!scanCtx) return;
      scanCtx.error = '사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.';
    }
    updateScanUi();
  }

  function closeScanSheet() {
    const c = scanCtx;
    if (c) {
      cancelOcr();
      if (c.targetRow) c.targetRow.classList.remove('is-scan-target');
    }
    scanCtx = null;
    const root = $('modalRoot');
    root.querySelectorAll('.overlay[data-modal="scan"]').forEach((o) => o.remove());
    if (!root.querySelector('.overlay')) document.body.classList.remove('modal-open');
  }

  function cancelOcr() {
    const c = scanCtx;
    if (!c) return;
    c.jobId = (c.jobId || 0) + 1;
    if (c.worker) {
      try { const p = c.worker.terminate(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* noop */ }
      c.worker = null;
    }
    c.running = false;
    if (c.ocrState === 'running') { c.ocrState = 'idle'; c.progress = 0; c.statusText = ''; }
  }

  function resetScanOcrState() {
    const c = scanCtx;
    if (!c) return;
    if (c.ocrState === 'done' || c.ocrState === 'error') {
      c.ocrState = 'idle';
      c.error = null;
      c.ocrText = '';
      c.progress = 0;
      c.statusText = '';
    }
  }

  function ocrStatusLabel(status, p) {
    const pct = Math.round(p * 100);
    if (status.indexOf('recognizing') >= 0) return '글자 인식 중 · ' + pct + '%';
    if (status.indexOf('language') >= 0 || status.indexOf('traineddata') >= 0) return '한국어 인식 데이터 준비 중 · ' + pct + '%';
    if (status.indexOf('core') >= 0) return '인식 엔진 불러오는 중 · ' + pct + '%';
    if (status.indexOf('initializ') >= 0) return '인식 엔진 준비 중…';
    return '준비 중…';
  }

  function updateOcrProgress() {
    const c = scanCtx;
    if (!c) return;
    const bar = $('ocrBar');
    const st = $('ocrStatus');
    const pct = Math.max(0, Math.min(100, Math.round((c.progress || 0) * 100)));
    if (bar) bar.style.width = pct + '%';
    if (st) st.textContent = c.statusText || '준비 중…';
  }

  function updateScanUi() {
    const c = scanCtx;
    if (!c) return;
    const canvas = $('scanCanvas');
    if (!canvas) return;
    const running = !!c.running;
    const btnRotate = $('scanRotateBtn');
    const btnEnhance = $('scanEnhanceBtn');
    if (btnRotate) btnRotate.disabled = running || !c.img;
    if (btnEnhance) {
      btnEnhance.disabled = running || !c.img;
      btnEnhance.setAttribute('aria-pressed', String(!!c.enhance));
      btnEnhance.classList.toggle('is-toggle-on', !!c.enhance);
    }
    const hint = $('scanHint');
    if (hint) {
      if (!c.img) hint.textContent = c.error ? '' : '사진을 불러오는 중…';
      else hint.textContent = c.enhance
        ? '선명하게 보정을 켰어요. 그림자나 어두운 부분이 있으면 90° 회전하거나 보정을 꺼서 원본 그대로도 시도해 보세요.'
        : '원본 그대로예요. 글자가 잘 보이면 이대로 변환해도 좋아요.';
    }
    const note = $('scanFirstNote');
    if (note) {
      note.textContent = (c.ocrState === 'done' || (state.settings && state.settings.ocrUsedBefore))
        ? '한국어 인식 데이터는 기기 브라우저에 저장돼 다음부터는 바로 다시 쓸 수 있어요. 사진은 기기 밖으로 보내지 않고 저장되지 않아요.'
        : '처음 한 번은 한국어 인식 데이터를 내려받아요(약 15MB, 인터넷 필요). 다음부터는 기기 브라우저에 저장된 데이터를 다시 써요. 사진은 기기 밖으로 보내지 않아요.';
    }
    const prog = $('ocrProgress');
    if (prog) prog.hidden = !running;
    if (running) updateOcrProgress();
    const err = $('scanError');
    if (err) err.textContent = c.error || '';
    const res = $('ocrResult');
    const ta = $('ocrTextArea');
    if (res) res.hidden = c.ocrState !== 'done';
    if (ta && document.activeElement !== ta) ta.value = c.ocrText || '';
    if (c.ocrState === 'done' && !c.fieldsPrefilled) {
      c.fieldsPrefilled = true;
      const row = (c.targetRow && document.contains(c.targetRow)) ? c.targetRow : null;
      const rowPage = row && row.querySelector('.quote-page-input') ? row.querySelector('.quote-page-input').value.trim() : '';
      const pageEl = $('ocrPageInput');
      if (pageEl && !pageEl.value && rowPage) pageEl.value = rowPage;
      const noteEl = $('ocrNoteInput');
      if (noteEl && !noteEl.value && row && row.querySelector('.quote-note-input')) noteEl.value = row.querySelector('.quote-note-input').value || '';
    }
    const foot = $('scanFoot');
    if (!foot) return;
    if (running) {
      foot.className = 'sheet-foot';
      foot.innerHTML = '<button type="button" class="btn btn-block" data-action="scan-cancel">인식 취소</button>';
    } else if (c.ocrState === 'done') {
      const row = (c.targetRow && document.contains(c.targetRow)) ? c.targetRow : null;
      const existing = row ? String(row.querySelector('.quote-text-input').value || '').trim() : '';
      foot.className = 'sheet-foot is-column';
      foot.innerHTML = '<button type="button" class="btn btn-primary btn-block" data-action="scan-save-record">문장·감상 저장</button>' +
        '<div class="sheet-foot-row">' +
          '<button type="button" class="btn" data-action="scan-close">취소</button>' +
          (existing ? '<button type="button" class="btn" data-action="scan-insert-overwrite">덮어쓰기</button>' : '') +
          '<button type="button" class="btn" data-action="scan-insert-append">문장 칸에 넣기</button>' +
        '</div>';
    } else {
      foot.className = 'sheet-foot';
      const label = c.error ? '다시 시도' : '텍스트로 변환';
      foot.innerHTML = '<button type="button" class="btn" data-action="scan-close">취소</button>' +
        '<button type="button" class="btn btn-primary" data-action="scan-run"' + (!c.img ? ' disabled' : '') + '>' + label + '</button>';
    }
  }

  function ensureTesseractLoaded() {
    if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') return Promise.resolve();
    if (tesseractLoading) return tesseractLoading;
    tesseractLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_CDN;
      s.async = true;
      s.onload = () => {
        if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') resolve();
        else { tesseractLoading = null; reject(new Error('load failed')); }
      };
      s.onerror = () => { tesseractLoading = null; s.remove(); reject(new Error('script load failed')); };
      document.head.appendChild(s);
    });
    return tesseractLoading;
  }

  function tidyOcrText(text) {
    return String(text || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async function startOcr() {
    const c = scanCtx;
    if (!c || c.running || !c.img) return;
    c.jobId = (c.jobId || 0) + 1;
    const jobId = c.jobId;
    c.running = true;
    c.error = null;
    c.ocrState = 'running';
    c.ocrText = '';
    c.progress = 0;
    c.statusText = '인식 준비 중…';
    updateScanUi();
    try {
      if (navigator.onLine === false) throw new Error('offline');
      await ensureTesseractLoaded();
      if (scanCtx !== c || c.jobId !== jobId) return;
      if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') throw new Error('lib');
      const worker = await window.Tesseract.createWorker('kor+eng', 1, {
        logger: (m) => {
          if (scanCtx !== c || c.jobId !== jobId) return;
          const status = String((m && m.status) || '');
          const p = (m && typeof m.progress === 'number') ? Math.max(0, Math.min(1, m.progress)) : 0;
          const isRec = status.indexOf('recognizing') >= 0;
          c.progress = isRec ? 0.2 + 0.8 * p : 0.2 * p;
          c.statusText = ocrStatusLabel(status, p);
          updateOcrProgress();
        },
      });
      if (scanCtx !== c || c.jobId !== jobId) {
        try { const p = worker.terminate(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* noop */ }
        return;
      }
      c.worker = worker;
      const canvas = $('scanCanvas');
      const result = await worker.recognize(canvas);
      try { const p = worker.terminate(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* noop */ }
      c.worker = null;
      if (scanCtx !== c || c.jobId !== jobId) return;
      const text = tidyOcrText(result && result.data ? result.data.text : '');
      c.running = false;
      if (!text) {
        c.ocrState = 'error';
        c.error = '글자를 찾지 못했어요. 더 밝게 다시 찍거나 회전·보정을 바꿔 다시 시도해 보세요.';
      } else {
        c.ocrState = 'done';
        c.ocrText = text;
        c.progress = 1;
        state.settings = state.settings || {};
        state.settings.ocrUsedBefore = true;
        saveState();
      }
      updateScanUi();
    } catch (err) {
      if (scanCtx !== c || c.jobId !== jobId) return;
      c.running = false;
      c.worker = null;
      c.ocrState = 'error';
      if (err && err.message === 'offline') {
        c.error = '인터넷에 연결되어 있지 않아요. 첫 인식에는 인식 데이터 다운로드가 필요해요.';
      } else if (err && (err.message === 'script load failed' || err.message === 'load failed')) {
        c.error = '인식 프로그램을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
      } else {
        c.error = '글자 인식에 실패했어요. 다시 시도해 주세요.';
      }
      updateScanUi();
    }
  }

  function readScanResult() {
    const c = scanCtx;
    if (!c) return { text: '', page: null, note: '' };
    const ta = $('ocrTextArea');
    const text = tidyOcrText(ta ? ta.value : c.ocrText);
    let page = null;
    const pageRaw = $('ocrPageInput') ? $('ocrPageInput').value.trim() : '';
    if (pageRaw !== '') {
      const n = toInt(pageRaw, -1);
      if (n >= 0) page = n;
    }
    const noteEl = $('ocrNoteInput');
    const note = noteEl ? noteEl.value.trim() : '';
    return { text: text, page: page, note: note };
  }

  function insertOcrText(mode) {
    const c = scanCtx;
    if (!c || c.ocrState !== 'done') return;
    const r = readScanResult();
    if (!r.text) {
      showToast('넣을 텍스트가 없어요.');
      return;
    }
    const row = (c.targetRow && document.contains(c.targetRow)) ? c.targetRow : currentQuoteTargetRow();
    if (!row) {
      showToast('문장 칸을 찾지 못했어요.');
      return;
    }
    const quoteInput = row.querySelector('.quote-text-input');
    if (!quoteInput) return;
    const existing = quoteInput.value.trim();
    if (mode === 'overwrite' || !existing) quoteInput.value = r.text;
    else quoteInput.value = existing + '\n' + r.text;
    if (r.page !== null) {
      const qi = row.querySelector('.quote-page-input');
      if (qi) qi.value = r.page;
    }
    if (r.note) {
      const ni = row.querySelector('.quote-note-input');
      if (ni) {
        const en = ni.value.trim();
        ni.value = !en ? r.note : (en.includes(r.note) ? en : en + '\n' + r.note);
      }
    }
    closeScanSheet();
    quoteInput.focus();
    showToast('변환한 문장과 감상을 넣었어요. 오타를 확인하고 저장을 눌러 주세요.');
  }

  function saveScanToRecord() {
    const c = scanCtx;
    if (!c || c.ocrState !== 'done' || !logFormCtx) {
      showToast('독서 기록 화면에서 다시 시도해 주세요.');
      return;
    }
    const r = readScanResult();
    if (!r.text && !r.note) {
      showToast('변환된 텍스트가 없어요.');
      return;
    }
    const book = getBook(logFormCtx.bookId);
    if (r.page !== null && book && book.totalPages > 0 && r.page > book.totalPages) {
      showToast('총 페이지(' + book.totalPages + '쪽)보다 큰 쪽수예요.');
      return;
    }
    const row = (c.targetRow && document.contains(c.targetRow)) ? c.targetRow : currentQuoteTargetRow();
    if (!row) {
      showToast('문장 칸을 찾지 못했어요.');
      return;
    }
    const quoteInput = row.querySelector('.quote-text-input');
    if (!quoteInput) return;
    if (r.text) {
      const existing = quoteInput.value.trim();
      quoteInput.value = !existing ? r.text : (existing === r.text ? existing : existing + '\n' + r.text);
    }
    if (r.page !== null) {
      const qi = row.querySelector('.quote-page-input');
      if (qi) qi.value = r.page;
      const lp = $('logPageInput');
      if (lp) {
        const cur = lp.value.trim() === '' ? -1 : toInt(lp.value, -1);
        if (r.page > cur) lp.value = r.page;
        updateLogPageHint();
      }
    }
    if (r.note) {
      const ni = row.querySelector('.quote-note-input');
      if (ni) {
        const en = ni.value.trim();
        ni.value = !en ? r.note : (en.includes(r.note) ? en : en + '\n' + r.note);
      }
    }
    closeScanSheet();
    submitLogForm();
    if (!$('logForm')) showToast('스캔한 문장과 감상을 기록에 저장했어요.');
  }

  function downloadTextFile(filename, text) {
    const blob = new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function buildScanTxt() {
    const r = readScanResult();
    const book = logFormCtx ? getBook(logFormCtx.bookId) : null;
    const dateEl = $('logDateInput');
    const date = (dateEl && dateEl.value) || todayStr();
    const lines = [];
    if (book) {
      lines.push('책: ' + book.title + (book.author ? ' / ' + book.author : ''));
      if (book.publisher) lines.push('출판사: ' + book.publisher);
      if (book.isbn) lines.push('ISBN: ' + book.isbn);
    }
    lines.push('날짜: ' + date + (r.page !== null ? ' · ' + r.page + '쪽' : ''));
    lines.push('');
    lines.push('[문장]');
    lines.push(r.text || '');
    if (r.note) {
      lines.push('');
      lines.push('[이 페이지 감상·느낌]');
      lines.push(r.note);
    }
    const rawTitle = (book ? book.title : '독서기록').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || '독서기록';
    const filename = '독서기록_' + rawTitle + (r.page !== null ? '_p' + r.page : '') + '_' + date + '.txt';
    return { filename: filename, text: lines.join('\n') + '\n' };
  }

  function saveScanTxt() {
    const c = scanCtx;
    if (!c || c.ocrState !== 'done') return;
    const r = readScanResult();
    if (!r.text && !r.note) {
      showToast('저장할 텍스트가 없어요.');
      return;
    }
    const file = buildScanTxt();
    downloadTextFile(file.filename, file.text);
    showToast('텍스트 파일(.txt)로 저장했어요.');
  }

  /* ============================================================
   * Status change / delete
   * ============================================================ */
  function setStatus(bookId, status) {
    const book = getBook(bookId);
    if (!book || !STATUS_ORDER.includes(status) || book.status === status) return;
    if (status === 'finished' && book.totalPages > 0) book.currentPage = book.totalPages;
    book.status = status;
    book.updatedAt = new Date().toISOString();
    saveState();
    render();
    showToast('‘' + STATUS_LABEL[status] + '’으로 바꿨어요.');
  }

  function askDeleteLog(bookId, logId) {
    const book = getBook(bookId);
    const log = book && book.logs.find((l) => l.id === logId);
    if (!log) return;
    const qn = (log.quotes || []).length;
    pendingConfirm = () => {
      book.logs = book.logs.filter((l) => l.id !== logId);
      const pageLogs = book.logs
        .filter((l) => l.page !== null && l.page !== undefined)
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      book.currentPage = pageLogs.length ? pageLogs[0].page
        : (book.status === 'finished' && book.totalPages > 0 ? book.totalPages : 0);
      book.updatedAt = new Date().toISOString();
      saveState();
      render();
      showToast('기록을 삭제했어요.');
    };
    openConfirm(
      '기록을 삭제할까요?',
      fmtDate(log.date) + ' 기록이 사라져요.' + (qn ? ' 저장한 문장 ' + qn + '개도 함께 삭제됩니다.' : ''),
      '삭제'
    );
  }

  function askDeleteBook(bookId) {
    const book = getBook(bookId);
    if (!book) return;
    const logs = book.logs.length;
    const quotes = book.logs.reduce((n, l) => n + (l.quotes || []).length, 0);
    pendingConfirm = () => {
      state.books = state.books.filter((b) => b.id !== bookId);
      saveState();
      location.hash = '#/library';
      showToast('책을 삭제했어요.');
    };
    openConfirm(
      '이 책을 삭제할까요?',
      '‘' + book.title + '’을 서재에서 지워요.' +
        (logs ? ' 기록 ' + logs + '개' + (quotes ? '· 문장 ' + quotes + '개' : '') + '도 함께 삭제됩니다.' : '') +
        ' 되돌릴 수 없어요.',
      '삭제'
    );
  }

  /* ============================================================
   * Backup: export / import
   * ============================================================ */
  function exportJson() {
    try {
      state.settings = state.settings || {};
      state.settings.lastBackupAt = new Date().toISOString();
      saveState();
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'reading-log-backup-' + todayStr().replace(/-/g, '') + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      render();
      showToast('백업 파일을 내려받았어요.');
    } catch (e) {
      showToast('백업 파일을 만들지 못했어요.');
    }
  }

  function openImportModal(books, fileName) {
    pendingImport = books;
    let logs = 0, quotes = 0;
    books.forEach((b) => {
      logs += b.logs.length;
      b.logs.forEach((l) => { quotes += (l.quotes || []).length; });
    });
    openSheet(
      '<div class="sheet-head"><h2 class="sheet-title">백업 가져오기</h2>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="닫기">' + icon('x', 22) + '</button></div>' +
      '<div class="sheet-body">' +
        '<p class="notice">' + esc(fileName || '백업 파일') + '</p>' +
        '<div class="import-summary">이 파일에는 <b>책 ' + books.length + '권</b>, <b>기록 ' + logs + '개</b>, <b>문장 ' + quotes + '개</b>가 있어요.</div>' +
        '<div class="field" style="margin-top:14px">' +
          '<p class="field-label">병합하기</p>' +
          '<p class="hint">지금 서재는 그대로 두고, 백업에만 있는 책과 기록을 더해요. 같은 책은 더 최근에 수정한 내용을 남겨요.</p>' +
        '</div>' +
        '<div class="field">' +
          '<p class="field-label">덮어쓰기</p>' +
          '<p class="hint">지금 서재의 책·기록·문장을 모두 지우고, 백업 파일 내용으로 바꿔요. 되돌릴 수 없어요.</p>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-foot is-column">' +
        '<button type="button" class="btn btn-primary" data-action="import-merge">병합하기 (지금 데이터 유지)</button>' +
        '<button type="button" class="btn btn-dark" data-action="import-overwrite">덮어쓰기 (지금 데이터 교체)</button>' +
        '<button type="button" class="btn" data-action="close-modal">취소</button>' +
      '</div>'
    );
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawBooks = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.books) ? parsed.books : null);
      if (!rawBooks) throw new Error('invalid');
      const books = rawBooks.map(normalizeBook);
      if (!books.length) throw new Error('empty');
      openImportModal(books, file.name);
    } catch (e) {
      showToast('백업 파일을 읽지 못했어요. 이 앱에서 내보낸 JSON 파일인지 확인해 주세요.');
    }
  }

  function applyImport(mode) {
    const books = pendingImport;
    if (!books) return;
    if (mode === 'overwrite') {
      state.books = books.map(normalizeBook);
      state.books.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } else {
      for (const inc of books) {
        const cur = state.books.find((b) => b.id === inc.id);
        if (!cur) { state.books.push(inc); continue; }
        const logMap = new Map(cur.logs.map((l) => [l.id, l]));
        for (const il of inc.logs) {
          const cl = logMap.get(il.id);
          if (!cl) cur.logs.push(il);
          else if ((il.updatedAt || '') > (cl.updatedAt || '')) Object.assign(cl, il);
        }
        if ((inc.updatedAt || '') > (cur.updatedAt || '')) {
          const logs = cur.logs;
          Object.assign(cur, inc, { logs: logs });
        }
      }
      state.books = state.books.map(normalizeBook);
    }
    saveState();
    closeModal();
    render();
    showToast(mode === 'overwrite' ? '백업 내용으로 서재를 바꿨어요.' : '백업의 책과 기록을 더했어요.');
  }

  /* ============================================================
   * Install prompt
   * ============================================================ */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (ui.route.name === 'settings') render();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    showToast('홈 화면에 설치됐어요.');
    if (ui.route.name === 'settings') render();
  });
  async function installApp() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (e) { /* noop */ }
    deferredPrompt = null;
    render();
  }

  /* ============================================================
   * Event wiring (delegated)
   * ============================================================ */
  document.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      const action = actionEl.dataset.action;
      const bookId = ui.route.name === 'book' ? ui.route.bookId : null;
      switch (action) {
        case 'open-search': openSearchModal(); break;
        case 'close-modal': {
          const ov = actionEl.closest('[data-overlay]');
          if (ov && ov.dataset.modal === 'scan') closeScanSheet();
          else closeModal();
          break;
        }
        case 'set-filter':
          ui.filter = actionEl.dataset.filter;
          render();
          break;
        case 'year-prev':
          ui.year = Math.max(1990, ui.year - 1);
          render();
          break;
        case 'year-next':
          ui.year = Math.min(2100, ui.year + 1);
          render();
          break;
        case 'year-view':
          ui.yearView = actionEl.dataset.view === 'list' ? 'list' : 'grid';
          render();
          break;
        case 'open-day':
          openDaySheet(actionEl.dataset.date || '');
          break;
        case 'day-book-link':
          closeModal();
          break;
        case 'manual-add':
          closeModal();
          openBookForm({ mode: 'add' });
          break;
        case 'pick-result': {
          const item = search.results[Number(actionEl.dataset.idx)];
          if (item) { closeModal(); openBookForm({ mode: 'add', prefill: item }); }
          break;
        }
        case 'edit-book': openBookForm({ mode: 'edit', bookId: actionEl.dataset.bookId || ui.route.bookId }); break;
        case 'delete-book': askDeleteBook(actionEl.dataset.bookId || ui.route.bookId); break;
        case 'set-status': setStatus(bookId, actionEl.dataset.status); break;
        case 'add-log': openLogForm(bookId, {}); break;
        case 'add-quote-only': openLogForm(bookId, { quoteOnly: true }); break;
        case 'edit-log': openLogForm(bookId, { logId: actionEl.dataset.logId }); break;
        case 'delete-log': askDeleteLog(bookId, actionEl.dataset.logId); break;
        case 'confirm-yes': {
          const fn = pendingConfirm;
          pendingConfirm = null;
          closeModal();
          if (typeof fn === 'function') fn();
          break;
        }
        case 'confirm-no': pendingConfirm = null; closeModal(); break;
        case 'add-quote-row': addQuoteRow(); break;
        case 'remove-quote-row': {
          const row = actionEl.closest('.quote-row');
          if (row) row.remove();
          break;
        }
        case 'export-json': exportJson(); break;
        case 'import-pick': {
          const f = $('importFile');
          if (f) f.click();
          break;
        }
        case 'import-merge': applyImport('merge'); break;
        case 'import-overwrite': applyImport('overwrite'); break;
        case 'install-app': installApp(); break;
        case 'scan-camera':
        case 'scan-album': {
          if (!logFormCtx) break;
          let row = currentQuoteTargetRow();
          if (!row) { addQuoteRow(); row = currentQuoteTargetRow(); }
          if (row) lastQuoteRow = row;
          const inp = $(action === 'scan-camera' ? 'scanCameraInput' : 'scanAlbumInput');
          if (inp) inp.click();
          break;
        }
        case 'scan-rotate':
          if (scanCtx && !scanCtx.running && scanCtx.img) {
            scanCtx.rotation = (scanCtx.rotation + 90) % 360;
            resetScanOcrState();
            renderScanPreview();
            updateScanUi();
          }
          break;
        case 'scan-enhance':
          if (scanCtx && !scanCtx.running && scanCtx.img) {
            scanCtx.enhance = !scanCtx.enhance;
            resetScanOcrState();
            renderScanPreview();
            updateScanUi();
          }
          break;
        case 'scan-run': startOcr(); break;
        case 'scan-cancel': cancelOcr(); updateScanUi(); showToast('글자 인식을 취소했어요.'); break;
        case 'scan-close': closeScanSheet(); break;
        case 'scan-insert-append': insertOcrText('append'); break;
        case 'scan-insert-overwrite': insertOcrText('overwrite'); break;
        case 'scan-save-record': saveScanToRecord(); break;
        case 'scan-save-txt': saveScanTxt(); break;
        default: break;
      }
      return;
    }
    if (e.target.matches('[data-overlay]')) {
      const root = $('modalRoot');
      const overlays = root.querySelectorAll('.overlay');
      if (overlays.length && overlays[overlays.length - 1] === e.target) {
        if (e.target.dataset.modal === 'scan') closeScanSheet();
        else closeModal();
      }
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form.id === 'searchForm') {
      e.preventDefault();
      const input = $('searchInput');
      doSearch(input ? input.value : '');
    } else if (form.id === 'bookForm') {
      e.preventDefault();
      submitBookForm();
    } else if (form.id === 'logForm') {
      e.preventDefault();
      submitLogForm();
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'logPageInput') updateLogPageHint();
    else if (t.id === 'bfTotal' || t.id === 'bfCurrent') updateBookFormHint();
    else if (t.id === 'quoteSearchInput') {
      ui.quoteSearch = t.value;
      renderQuoteList();
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'logDateInput') changeLogDate();
    else if (t.id === 'quoteBookFilter') {
      ui.quoteBookFilter = t.value;
      renderQuoteList();
    } else if (t.id === 'importFile') {
      const f = t.files && t.files[0];
      t.value = '';
      if (f) handleImportFile(f);
    } else if (t.id === 'scanCameraInput' || t.id === 'scanAlbumInput') {
      const f = t.files && t.files[0];
      t.value = '';
      if (f) openScanSheet(f);
    }
  });

  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('quote-text-input')) {
      lastQuoteRow = t.closest('.quote-row');
    }
    // v3.1: 시트 안 입력칸에 포커스가 가면(키보드로 가려지지 않게) 보이도록 스크롤
    scheduleRevealFocusedField();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const root = $('modalRoot');
    if (root.querySelector('.overlay[data-modal="scan"]')) { closeScanSheet(); return; }
    if (root.innerHTML) closeModal();
  });

  window.addEventListener('hashchange', () => render({ scrollTop: true }));

  /* ============================================================
   * v3.1: 모바일 가상 키보드 대응 — visualViewport 추적
   *   · --vv-height / --vv-top / --vv-bottom 을 실시간 갱신해
   *     모달(.overlay)을 항상 키보드 위 가시 영역 안에 둔다.
   *   · 가시 영역이 크게 줄면(키보드 열림) html.vv-compact를 붙여 시트를 위쪽 정렬.
   *   · 시트 안 입력칸에 포커스되면 그 칸이 가려지지 않게 sheet-body를 스크롤.
   * ============================================================ */
  const vv = window.visualViewport || null;
  let vvBaseHeight = Math.max(window.innerHeight || 0, vv ? vv.height : 0);
  let revealTimers = [];

  function clearRevealTimers() {
    revealTimers.forEach((t) => clearTimeout(t));
    revealTimers = [];
  }

  function syncViewportVars() {
    const rootEl = document.documentElement;
    if (!vv) {
      rootEl.style.removeProperty('--vv-height');
      rootEl.style.removeProperty('--vv-top');
      rootEl.style.removeProperty('--vv-bottom');
      rootEl.classList.remove('vv-compact');
      return;
    }
    const vh = Math.max(0, Math.round(vv.height));
    const vt = Math.max(0, Math.round(vv.offsetTop));
    const layoutH = Math.max(window.innerHeight || 0, vh + vt);
    const vb = Math.max(0, Math.round(layoutH - vh - vt));
    rootEl.style.setProperty('--vv-height', vh + 'px');
    rootEl.style.setProperty('--vv-top', vt + 'px');
    rootEl.style.setProperty('--vv-bottom', vb + 'px');
    if (vh > vvBaseHeight) vvBaseHeight = vh;
    // 키보드가 올라와 가시 영역이 120px 이상 줄고 기준의 78% 이하일 때만 '짧은 화면'으로 본다.
    const compact = (vvBaseHeight - vh) >= 120 && vh <= vvBaseHeight * 0.78;
    rootEl.classList.toggle('vv-compact', compact);
  }

  function focusedEditableInOverlay() {
    const el = document.activeElement;
    if (!el || !document.contains(el) || !el.closest) return null;
    if (!el.closest('.overlay')) return null;
    const tag = el.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !el.isContentEditable) return null;
    return el;
  }

  function revealFocusedField(smooth) {
    const el = focusedEditableInOverlay();
    if (!el) return;
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
    } catch (e) { /* noop */ }
  }

  function scheduleRevealFocusedField() {
    clearRevealTimers();
    if (!focusedEditableInOverlay()) return;
    // 키보드가 다 올라온 뒤까지 여러 번 맞춰 준다(안드로이드 키보드 애니메이션 대응).
    requestAnimationFrame(() => revealFocusedField(false));
    revealTimers.push(setTimeout(() => revealFocusedField(false), 120));
    revealTimers.push(setTimeout(() => revealFocusedField(true), 320));
  }

  function handleViewportChange() {
    syncViewportVars();
    scheduleRevealFocusedField();
  }

  if (vv) {
    vv.addEventListener('resize', handleViewportChange);
    vv.addEventListener('scroll', syncViewportVars);
  }
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', () => {
    setTimeout(() => {
      vvBaseHeight = Math.max(window.innerHeight || 0, vv ? vv.height : 0);
      handleViewportChange();
    }, 350);
  });
  syncViewportVars();

  /* ============================================================
   * Service worker
   * ============================================================ */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  /* ============================================================
   * Init
   * ============================================================ */
  if (state.books.length && !state.books.some((b) => b.status === 'reading')) {
    const first = STATUS_ORDER.find((k) => state.books.some((b) => b.status === k));
    if (first) ui.filter = first;
  }
  if (!location.hash) {
    try { history.replaceState(null, '', '#/library'); } catch (e) { /* noop */ }
  }
  render({ scrollTop: true });
})();
