'use strict';

// ============================================================
//  Config
// ============================================================
const SUPABASE_URL = 'https://ekmdskkryigycmuepuhy.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ZAt00p4k-CvSLn6hpU2oLg_xCmYp5gD';
const TMDB_KEY = 'ff3f0aa181d0a133d77d627b1457b3ba';
const IMG_SM = 'https://image.tmdb.org/t/p/w92';
const IMG_MD = 'https://image.tmdb.org/t/p/w342';

// Add ?demo to the URL to try the app with sample data (never touches the real list).
const DEMO = new URLSearchParams(location.search).has('demo');

const GENRE_NAMES = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
  18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action', 10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi',
  10766: 'Soap', 10767: 'Talk', 10768: 'War', 10770: 'TV Movie'
};

const DISCOVER_GENRES = [
  { name: 'Action', movie: 28, tv: 10759 },
  { name: 'Comedy', movie: 35, tv: 35 },
  { name: 'Drama', movie: 18, tv: 18 },
  { name: 'Animation', movie: 16, tv: 16 },
  { name: 'Sci-Fi', movie: 878, tv: 10765 },
  { name: 'Mystery', movie: 9648, tv: 9648 },
  { name: 'Horror', movie: 27, tv: null },
  { name: 'Romance', movie: 10749, tv: null },
  { name: 'Documentary', movie: 99, tv: 99 }
];

const SCREENS = ['add', 'pick', 'discover', 'watched'];

// ============================================================
//  State + helpers
// ============================================================
const state = {
  queued: [],
  watched: [],
  screen: 'add',
  filter: 'all',
  discoverType: 'movie',
  discoverGenre: 'All',
  discoverCache: {},
  discoverItems: {},
  results: [],
  activeSuggestion: -1,
  selected: null,       // { type, poster } from a picked search result
  pick: null,           // item currently shown on the ticket
  rating: 0,
  spinning: false,
  pendingDelete: null,
  lastAddedId: null,
  sigs: {}
};

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const norm = (t) => String(t || '').trim().toLowerCase();
const typeLabel = (it) => (it.type === 'Movie' ? 'Movie' : 'TV show');
const kindOf = (it) => (it.type === 'Movie' ? 'movie' : 'show');
const inQueue = (title) => state.queued.some((i) => norm(i.title) === norm(title));
const inList = (title) => inQueue(title) || state.watched.some((i) => norm(i.title) === norm(title));

// ============================================================
//  Motion setup (GSAP + Lenis)
// ============================================================
gsap.registerPlugin(ScrollTrigger, SplitText, Flip);
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const M = (v) => (REDUCED ? 0 : v); // durations/staggers collapse to 0 for reduced motion
gsap.defaults({ ease: 'power3.out', duration: M(0.5) });

let lenis = null;
if (!REDUCED && typeof Lenis !== 'undefined') {
  lenis = new Lenis({ lerp: 0.12, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  lenis.on('scroll', (l) => onScroll(l.scroll));
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
} else {
  window.addEventListener('scroll', () => onScroll(window.scrollY), { passive: true });
}
function onScroll(y) { $('.app-header').classList.toggle('is-scrolled', y > 8); }
function scrollToTop() { if (lenis) lenis.scrollTo(0, { immediate: true }); else window.scrollTo(0, 0); }
function scrollToEl(el, offset) {
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { offset: offset || -90, duration: 0.9 });
  else el.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
}
function haptic(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* ignore */ } } }

// ============================================================
//  Data layer (Supabase, or an in-memory demo store)
// ============================================================
function createDemoClient() {
  const seed = [
    { title: 'Past Lives', type: 'Movie', genre: 'Romance' },
    { title: 'Severance', type: 'Show', genre: 'Sci-Fi' },
    { title: 'The Grand Budapest Hotel', type: 'Movie', genre: 'Comedy' },
    { title: 'Arrival', type: 'Movie', genre: 'Sci-Fi' },
    { title: 'Normal People', type: 'Show', genre: 'Drama' },
    { title: 'Paddington 2', type: 'Movie', genre: 'Comedy' },
    { title: 'Spirited Away', type: 'Movie', genre: 'Animation', status: 'watched', rating: 5 },
    { title: 'The Bear', type: 'Show', genre: 'Drama', status: 'watched', rating: 4 },
    { title: 'Knives Out', type: 'Movie', genre: 'Mystery', status: 'watched', rating: 4 },
    { title: 'La La Land', type: 'Movie', genre: 'Romance', status: 'watched', rating: 5 }
  ];
  let rows = seed.map((r, i) => Object.assign({
    id: i + 1, status: 'queued', rating: null, poster_url: null,
    created_at: new Date(Date.now() - (seed.length - i) * 864e5).toISOString()
  }, r));
  let nextId = rows.length + 1;
  let hydrated = null;
  const hydrate = () => hydrated || (hydrated = Promise.all(rows.map(async (r) => {
    try {
      const hit = (await searchTitles(r.title)).find((x) => (x.media_type === 'movie') === (r.type === 'Movie'));
      if (hit && hit.poster_path) r.poster_url = IMG_MD + hit.poster_path;
    } catch (e) { /* offline: letters instead of posters */ }
  })));
  const ok = (v) => Promise.resolve(Object.assign({ error: null }, v));
  return {
    from() {
      return {
        select() { return { order: async () => { await hydrate(); return ok({ data: rows.map((r) => Object.assign({}, r)) }); } }; },
        insert(arr) {
          const added = arr.map((r) => Object.assign({ id: nextId++, rating: null, created_at: new Date().toISOString() }, r));
          rows = rows.concat(added);
          return { select: () => ok({ data: added }) };
        },
        update(vals) { return { eq: (k, v) => { rows = rows.map((r) => (r[k] === v ? Object.assign({}, r, vals) : r)); return ok({}); } }; },
        delete() { return { eq: (k, v) => { rows = rows.filter((r) => r[k] !== v); return ok({}); } }; }
      };
    }
  };
}

const sb = DEMO ? createDemoClient()
  : (window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null);

function setSync(s) {
  const el = $('#sync');
  if (!el) return; // an old cached index.html is paired with this script
  el.dataset.state = s;
  $('.sync-text', el).textContent = { syncing: 'Syncing…', synced: DEMO ? 'Demo mode' : 'Synced', error: 'Offline' }[s];
}

async function fetchRows() {
  if (!sb) throw new Error('Supabase failed to load');
  // Never sit on "Syncing…" forever: give up after 15s and show Offline (tap to retry).
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Sync timed out')), 15000));
  const res = await Promise.race([sb.from('watchlist').select('*').order('created_at', { ascending: true }), timeout]);
  if (res.error) throw res.error;
  return res.data || [];
}

let refreshing = false;
let refreshAgain = false;
async function refreshAll() {
  if (!signedIn()) return;
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true;
  do {
    refreshAgain = false;
    setSync('syncing');
    try {
      const pendingId = state.pendingDelete && state.pendingDelete.item.id;
      const rows = (await fetchRows()).filter((r) => r.id !== pendingId);
      state.queued = rows.filter((r) => r.status !== 'watched').reverse(); // newest first
      state.watched = rows.filter((r) => r.status === 'watched').reverse();
      setSync('synced');
    } catch (e) {
      console.error(e);
      setSync('error');
    }
    try { renderAll(); } catch (e) { console.error('Render failed', e); }
  } while (refreshAgain);
  refreshing = false;
}

let refreshTimer = null;
function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshAll, 250); }

// Live updates: when one of you changes the list, the other phone updates by itself.
// (Needs Realtime turned on for the watchlist table in Supabase; harmless if it isn't.)
// Starts only once signed in, so it carries your sign-in through the database's access rules.
let live = null;
function startLive() {
  if (DEMO || live || !sb || !sb.channel) return;
  try {
    live = sb.channel('watchlist-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watchlist' }, scheduleRefresh)
      .subscribe();
  } catch (e) { console.warn('Realtime unavailable', e); }
}
function stopLive() {
  if (!live) return;
  try { sb.removeChannel(live); } catch (e) { /* ignore */ }
  live = null;
}

// ============================================================
//  Sign in (Supabase Auth, email + password)
//  Accounts are created in the Supabase dashboard; there is no sign-up.
//  ?demo skips this. ?demo&signin previews the screen (password "demo").
// ============================================================
const PREVIEW_GATE = DEMO && new URLSearchParams(location.search).has('signin');
let session = null;
const signedIn = () => (DEMO && !PREVIEW_GATE) || !!session;

const Auth = {
  async current() {
    if (DEMO) return null;
    if (!sb || !sb.auth) throw new Error('Supabase failed to load');
    const { data } = await sb.auth.getSession();
    return data ? data.session : null;
  },
  async signIn(email, password) {
    if (DEMO) {
      await new Promise((r) => setTimeout(r, 500));
      return password === 'demo' ? { session: { user: { email } } } : { error: { message: 'Invalid login credentials' } };
    }
    if (!sb || !sb.auth) throw new Error('Supabase failed to load');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    return { session: data && data.session, error };
  },
  async signOut() { if (!DEMO && sb && sb.auth) await sb.auth.signOut(); }
};

function whyFailed(e, fallback) {
  const msg = String((e && (e.message || e.code)) || '');
  if (!DEMO && !session) return 'You\'ve been signed out — sign in again.';
  if (/row-level security|permission denied|42501|JWT/i.test(msg)) return 'This account doesn\'t have access to the list.';
  return fallback;
}

function authMessage(error) {
  const m = String((error && error.message) || '');
  if (/invalid login credentials/i.test(m)) return 'That email or password isn\'t right.';
  if (/email not confirmed/i.test(m)) return 'This account isn\'t confirmed yet. In Supabase, open Authentication → Users and confirm it.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/fetch|network|failed to load/i.test(m)) return 'Can\'t reach the server. Check your connection.';
  return 'Couldn\'t sign in. ' + m;
}

function showGate() {
  const gate = $('#gate');
  gate.hidden = false;
  $('#account').hidden = true;
  gsap.fromTo(gate, { autoAlpha: 0 }, { autoAlpha: 1, duration: M(0.4) });
  gsap.fromTo($$('.gate-card > *', gate), { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, stagger: M(0.05), duration: M(0.5), ease: 'expo.out', clearProps: 'opacity,visibility,transform' });
}
function hideGate() {
  const gate = $('#gate');
  if (gate.hidden) return;
  gsap.to(gate, { autoAlpha: 0, duration: M(0.45), ease: 'power2.in', onComplete: () => { gate.hidden = true; gsap.set(gate, { clearProps: 'all' }); } });
}
function setAccount() {
  const email = (session && session.user && session.user.email) || (DEMO ? 'demo' : '');
  const b = $('#account');
  b.hidden = !email;
  b.textContent = email.charAt(0) || '?';
  b.setAttribute('aria-label', 'Signed in as ' + email + '. Tap to sign out.');
}

let started = false;
function enterApp() {
  hideGate();
  setAccount();
  startLive();
  if (!started) { started = true; init(); } else refreshAll();
}

async function signOut() {
  hideToast();
  try { await Auth.signOut(); } catch (e) { console.warn(e); }
  leaveApp();
}
function leaveApp() {
  session = null;
  stopLive();
  state.queued = []; state.watched = []; state.pick = null;
  try { renderAll(); } catch (e) { /* nothing to show */ }
  $('#gate-pass').value = '';
  showGate();
}

$('#gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#gate-email').value.trim();
  const password = $('#gate-pass').value;
  const err = $('#gate-error');
  err.classList.remove('show');
  if (!email || !password) { err.textContent = 'Enter your email and password.'; err.classList.add('show'); return; }
  const btn = $('#gate-btn');
  btn.disabled = true; btn.classList.add('is-loading');
  let res;
  try { res = await Auth.signIn(email, password); } catch (x) { res = { error: x }; }
  btn.disabled = false; btn.classList.remove('is-loading');
  if (res.error || !res.session) {
    err.textContent = authMessage(res.error);
    err.classList.add('show');
    gsap.fromTo('.gate-card', { x: -8 }, { x: 0, duration: M(0.5), ease: 'elastic.out(1, 0.3)' });
    haptic(30);
    return;
  }
  session = res.session;
  $('#gate-pass').value = '';
  haptic(10);
  enterApp();
});

$('#account').addEventListener('click', () => {
  const email = (session && session.user && session.user.email) || 'demo';
  showToast('Signed in as ' + email, 'Sign out', signOut, 5000);
});

if (!DEMO && sb && sb.auth) {
  sb.auth.onAuthStateChange((event, s) => {
    if (event === 'SIGNED_OUT') { if (session) leaveApp(); return; }
    if (s) session = s;
  });
}

// ============================================================
//  TMDB
// ============================================================
async function tmdb(path, params) {
  const u = new URL('https://api.themoviedb.org/3/' + path);
  u.searchParams.set('api_key', TMDB_KEY);
  Object.keys(params || {}).forEach((k) => u.searchParams.set(k, params[k]));
  const r = await fetch(u);
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
}
async function searchTitles(q) {
  const d = await tmdb('search/multi', { query: q, include_adult: 'false' });
  return (d.results || []).filter((r) => r.media_type === 'movie' || r.media_type === 'tv');
}
const resultTitle = (r) => (r.media_type === 'movie' ? r.title : r.name) || r.title || r.name || '';
const resultYear = (r) => ((r.release_date || r.first_air_date || '').slice(0, 4));
const resultGenre = (r) => (r.genre_ids && r.genre_ids.length ? GENRE_NAMES[r.genre_ids[0]] || '' : '');

async function guessFromTitle(title) {
  try {
    const top = (await searchTitles(title))[0];
    if (top) return { type: top.media_type === 'movie' ? 'Movie' : 'Show', poster: top.poster_path ? IMG_MD + top.poster_path : null, genre: resultGenre(top) };
  } catch (e) { console.error(e); }
  return { type: 'Movie', poster: null, genre: '' };
}

// ============================================================
//  Shared render helpers
// ============================================================
function posterArt(item) {
  const k = kindOf(item);
  if (item.poster_url) return '<div class="poster-art ' + k + '"><img src="' + esc(item.poster_url) + '" alt="" loading="lazy" decoding="async"></div>';
  const letter = (String(item.title || '').trim().charAt(0) || '?').toUpperCase();
  return '<div class="poster-art ' + k + '"><span>' + esc(letter) + '</span></div>';
}
function emptyHTML(big, small) { return '<div class="empty"><span class="big">' + esc(big) + '</span>' + esc(small || '') + '</div>'; }
function miniStars(n) {
  let s = '';
  for (let i = 1; i <= 5; i++) s += '<span class="' + (i <= n ? 'on' : '') + '">★</span>';
  return '<div class="mini-stars" aria-label="' + (n || 0) + ' out of 5 stars">' + s + '</div>';
}
function changed(key, list, extra) {
  const sig = list.map((i) => i.id + ':' + i.status + ':' + (i.rating || 0) + ':' + (i.poster_url ? 1 : 0) + ':' + i.title).join('|') + '#' + (extra || '');
  if (state.sigs[key] === sig) return false;
  state.sigs[key] = sig;
  return true;
}
function isVisible(screen) { return state.screen === screen; }
function staggerIn(els, opts) {
  if (!els.length) return;
  gsap.fromTo(els, { autoAlpha: 0, y: 16 }, Object.assign({ autoAlpha: 1, y: 0, duration: M(0.5), stagger: M(0.035), clearProps: 'transform' }, opts || {}));
}

function renderAll() {
  renderQueue();
  renderPickGrid();
  renderReel();
  renderWatched();
  syncDiscoverButtons();
  const badge = $('#queue-badge');
  badge.hidden = !state.queued.length;
  badge.textContent = state.queued.length > 99 ? '99+' : state.queued.length;
  if (state.pick && !state.queued.some((i) => i.id === state.pick.id)) clearTicket(); // picked elsewhere
}

// ============================================================
//  Add screen
// ============================================================
const titleInput = $('#new-title');
const genreInput = $('#new-genre');
let searchTimer = null;
let searchSeq = 0;

function renderQueue() {
  const el = $('#queue-rows');
  $('#queue-count').textContent = state.queued.length || '';
  if (!changed('queue', state.queued)) return;
  if (!state.queued.length) {
    el.innerHTML = emptyHTML('Nothing queued yet', 'Search above and add your first pick.');
    return;
  }
  el.innerHTML = state.queued.map((it) =>
    '<div class="ticket-row" data-id="' + it.id + '">'
    + '<div class="thumb">' + posterArt(it) + '</div>'
    + '<div class="info"><div class="title">' + esc(it.title) + '</div>'
    + '<div class="meta"><span class="kind ' + kindOf(it) + '"></span>' + typeLabel(it) + (it.genre ? ' · ' + esc(it.genre) : '') + '</div></div>'
    + '<button class="icon-btn" type="button" data-remove="' + it.id + '" aria-label="Remove ' + esc(it.title) + '">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>'
    + '</button></div>'
  ).join('');

  const fresh = state.lastAddedId && el.querySelector('[data-id="' + state.lastAddedId + '"]');
  state.lastAddedId = null;
  if (fresh && isVisible('add')) {
    gsap.fromTo(fresh, { autoAlpha: 0, y: -14, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: M(0.55), ease: 'back.out(1.6)', clearProps: 'transform' });
    gsap.fromTo(fresh, { boxShadow: '0 0 0 2px rgba(232,163,61,0.9)' }, { boxShadow: '0 0 0 0px rgba(232,163,61,0)', duration: M(1.6), ease: 'power2.out' });
  }
}

function onTitleInput() {
  state.selected = null;
  updateSearchThumb();
  showError('');
  const q = titleInput.value.trim();
  clearTimeout(searchTimer);
  if (q.length < 2) { hideSuggestions(); return; }
  searchTimer = setTimeout(() => runSearch(q), 300);
}

async function runSearch(q) {
  const seq = ++searchSeq;
  try {
    const results = (await searchTitles(q)).slice(0, 6);
    if (seq !== searchSeq) return;
    state.results = results;
    renderSuggestions();
  } catch (e) {
    console.error(e);
    hideSuggestions();
  }
}

function renderSuggestions() {
  const el = $('#title-suggestions');
  state.activeSuggestion = -1;
  if (!state.results.length) { hideSuggestions(); return; }
  el.innerHTML = state.results.map((r, i) => {
    const thumb = r.poster_path ? '<img src="' + IMG_SM + r.poster_path + '" alt="">' : '<div class="thumb-fallback"></div>';
    const year = resultYear(r);
    const already = inList(resultTitle(r)) ? ' · on your list' : '';
    return '<button type="button" class="suggestion" role="option" data-index="' + i + '">' + thumb
      + '<div><div class="s-title">' + esc(resultTitle(r)) + '</div>'
      + '<div class="s-meta">' + (r.media_type === 'movie' ? 'Movie' : 'TV show') + (year ? ' · ' + year : '') + esc(already) + '</div></div></button>';
  }).join('');
  const wasOpen = el.classList.contains('show');
  el.classList.add('show');
  if (!wasOpen) gsap.fromTo(el, { autoAlpha: 0, y: -6 }, { autoAlpha: 1, y: 0, duration: M(0.25) });
  staggerIn($$('.suggestion', el), { y: 6, duration: M(0.3), stagger: M(0.025) });
}

function hideSuggestions() {
  const el = $('#title-suggestions');
  el.classList.remove('show');
  el.innerHTML = '';
  state.activeSuggestion = -1;
}

function highlightSuggestion(i) {
  const items = $$('.suggestion');
  if (!items.length) return;
  state.activeSuggestion = (i + items.length) % items.length;
  items.forEach((n, idx) => n.classList.toggle('is-active', idx === state.activeSuggestion));
  items[state.activeSuggestion].scrollIntoView({ block: 'nearest' });
}

function pickSuggestion(r) {
  titleInput.value = resultTitle(r);
  state.selected = { type: r.media_type === 'movie' ? 'Movie' : 'Show', poster: r.poster_path ? IMG_MD + r.poster_path : null, thumb: r.poster_path ? IMG_SM + r.poster_path : null };
  if (!genreInput.value.trim()) genreInput.value = resultGenre(r);
  hideSuggestions();
  updateSearchThumb();
  showError('');
}

function updateSearchThumb() {
  const box = $('#search');
  const img = $('#search-thumb');
  const thumb = state.selected && state.selected.thumb;
  box.classList.toggle('has-pick', !!thumb);
  if (thumb) {
    img.src = thumb;
    gsap.fromTo(img, { scale: 0.4, rotation: -10, autoAlpha: 0 }, { scale: 1, rotation: 0, autoAlpha: 1, duration: M(0.45), ease: 'back.out(2)' });
  }
}

function showError(msg) {
  const el = $('#add-error');
  el.textContent = msg;
  el.classList.toggle('show', !!msg);
}

async function addItem() {
  const title = titleInput.value.trim();
  if (!title) {
    showError('Type a title first.');
    gsap.fromTo('#search', { x: -8 }, { x: 0, duration: M(0.5), ease: 'elastic.out(1, 0.3)' });
    titleInput.focus();
    return;
  }
  if (inQueue(title)) { showError('“' + title + '” is already in the queue.'); return; }
  showError('');
  const btn = $('#add-btn');
  btn.disabled = true;
  btn.classList.add('is-loading');
  try {
    let type = state.selected && state.selected.type;
    let poster = state.selected && state.selected.poster;
    let genre = genreInput.value.trim();
    if (!type) {
      const g = await guessFromTitle(title);
      type = g.type; poster = g.poster;
      if (!genre) genre = g.genre;
    }
    const res = await sb.from('watchlist').insert([{ title: title, type: type, genre: genre, status: 'queued', poster_url: poster || null }]).select();
    if (res.error) throw res.error;
    if (res.data && res.data[0]) state.lastAddedId = res.data[0].id;
    titleInput.value = '';
    genreInput.value = '';
    state.selected = null;
    updateSearchThumb();
    hideSuggestions();
    showToast('Added “' + title + '” to the queue');
    haptic(12);
    await refreshAll();
  } catch (e) {
    console.error(e);
    showError(whyFailed(e, 'Could not add — check your connection.'));
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-loading');
  }
}

// Remove with a 5-second undo window; the real delete happens when it closes.
function requestRemove(id) {
  commitPendingDelete();
  const item = state.queued.find((i) => i.id === id);
  if (!item) return;
  state.pendingDelete = { item: item, timer: setTimeout(commitPendingDelete, 5000) };
  const finish = () => {
    state.queued = state.queued.filter((i) => i.id !== id);
    renderAll();
  };
  const row = $('#queue-rows [data-id="' + id + '"]');
  if (row && !REDUCED) {
    gsap.timeline({ onComplete: finish })
      .to(row, { x: 60, autoAlpha: 0, duration: 0.28, ease: 'power2.in' })
      .to(row, { height: 0, paddingTop: 0, paddingBottom: 0, marginTop: -10, borderWidth: 0, duration: 0.25, ease: 'power2.inOut' });
  } else finish();
  showToast('Removed “' + item.title + '”', 'Undo', undoRemove, 5000);
}

async function commitPendingDelete() {
  const p = state.pendingDelete;
  if (!p) return;
  clearTimeout(p.timer);
  state.pendingDelete = null;
  try {
    const res = await sb.from('watchlist').delete().eq('id', p.item.id);
    if (res.error) throw res.error;
  } catch (e) {
    console.error(e);
    setSync('error');
    showToast(whyFailed(e, 'Could not remove — check your connection'));
  }
  refreshAll();
}

function undoRemove() {
  const p = state.pendingDelete;
  if (!p) return;
  clearTimeout(p.timer);
  state.pendingDelete = null;
  hideToast();
  state.lastAddedId = p.item.id;
  refreshAll();
}

// ============================================================
//  Pick screen: filter, reel, ticket
// ============================================================
const REEL_W = 104;
const REEL_GAP = 12;
let idleTween = null;

function filteredQueue() {
  if (state.filter === 'movie') return state.queued.filter((i) => i.type === 'Movie');
  if (state.filter === 'show') return state.queued.filter((i) => i.type !== 'Movie');
  return state.queued;
}
const matchesFilter = (kind) => state.filter === 'all' || state.filter === kind;

function renderPickGrid() {
  const grid = $('#pick-grid');
  if (!changed('pickgrid', state.queued)) { updatePickEmpty(); return; }
  grid.innerHTML = state.queued.map((it) =>
    '<div class="poster-card pickable" role="button" tabindex="0" data-id="' + it.id + '" data-kind="' + kindOf(it) + '"' + (matchesFilter(kindOf(it)) ? '' : ' hidden') + '>'
    + posterArt(it) + '<div class="p-title">' + esc(it.title) + '</div>'
    + '<div class="p-meta">' + typeLabel(it) + (it.genre ? ' · ' + esc(it.genre) : '') + '</div></div>'
  ).join('');
  updatePickEmpty();
  if (isVisible('pick')) staggerIn($$('.poster-card:not([hidden])', grid).slice(0, 16));
}

function updatePickEmpty() {
  const none = !filteredQueue().length;
  const el = $('#pick-empty');
  el.hidden = !none;
  if (none) el.innerHTML = state.queued.length
    ? '<span class="big">Nothing here yet</span>No ' + (state.filter === 'movie' ? 'movies' : 'TV shows') + ' in the queue.'
    : '<span class="big">The queue is empty</span>Add a few titles, or grab some from Discover.';
}

function setFilter(val) {
  if (state.filter === val) return;
  state.filter = val;
  $$('#filter-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.filter === val));
  movePill('#filter-row');
  const cards = $$('#pick-grid .poster-card');
  const before = Flip.getState(cards);
  cards.forEach((c) => { c.hidden = !matchesFilter(c.dataset.kind); });
  Flip.from(before, {
    duration: M(0.5), ease: 'power2.inOut', scale: true, absolute: true,
    onEnter: (els) => gsap.fromTo(els, { autoAlpha: 0, scale: 0.85 }, { autoAlpha: 1, scale: 1, duration: M(0.4) }),
    onLeave: (els) => gsap.to(els, { autoAlpha: 0, scale: 0.85, duration: M(0.3) })
  });
  updatePickEmpty();
  if (!state.spinning) { clearTicket(); state.sigs.reel = null; renderReel(); }
}

function reelItemHTML(it) { return '<div class="reel-item" data-id="' + it.id + '">' + posterArt(it) + '</div>'; }

// Idle "attract mode": posters drift slowly through the frame.
function renderReel() {
  if (state.spinning || state.pick) return;
  const pool = filteredQueue();
  if (!changed('reel', pool, state.filter)) return;
  const wrap = $('#reel-wrap');
  const reel = $('#reel');
  if (idleTween) { idleTween.kill(); idleTween = null; }
  wrap.classList.toggle('is-empty', !pool.length);
  if (!pool.length) { reel.innerHTML = ''; return; }
  let base = [];
  while (base.length < 8) base = base.concat(pool);
  reel.innerHTML = base.concat(base).map(reelItemHTML).join('');
  const span = base.length * (REEL_W + REEL_GAP);
  gsap.set(reel, { x: 0 });
  if (!REDUCED) idleTween = gsap.to(reel, { x: -span, duration: base.length * 2.6, ease: 'none', repeat: -1 });
}

function spin(target) {
  const pool = filteredQueue();
  if (!pool.length) { showToast('Add something to the queue first'); return; }
  if (state.spinning) return;
  const choice = target || pool[Math.floor(Math.random() * pool.length)];
  const quick = !!target;
  state.spinning = true;
  $('#pick-btn').disabled = true;
  clearTicket(true);
  if (idleTween) { idleTween.kill(); idleTween = null; }

  const wrap = $('#reel-wrap');
  const reel = $('#reel');
  const count = quick ? 9 : 36;
  const win = count - 4;
  const seq = [];
  for (let i = 0; i < count; i++) seq.push(pool[Math.floor(Math.random() * pool.length)]);
  seq[win] = choice;
  reel.innerHTML = seq.map(reelItemHTML).join('');

  const center = wrap.clientWidth / 2 - REEL_W / 2;
  const endX = center - win * (REEL_W + REEL_GAP);
  const winner = reel.children[win];

  if (isVisible('pick')) scrollToEl(wrap, -110);
  gsap.timeline({
    onComplete: () => {
      state.spinning = false;
      $('#pick-btn').disabled = false;
      state.sigs.reel = null;
      showTicket(choice);
    }
  })
    .fromTo(reel, { x: center }, { x: endX, duration: M(quick ? 0.9 : 3.4), ease: quick ? 'power3.out' : 'power4.out' })
    .add(() => { winner.classList.add('is-winner'); haptic([10, 40, 18]); })
    .fromTo(winner, { scale: 1 }, { scale: 1.12, duration: M(0.45), ease: 'back.out(2.2)' });
}

function showTicket(item) {
  state.pick = item;
  state.rating = 0;
  let stars = '';
  for (let i = 1; i <= 5; i++) stars += '<button type="button" class="star" data-val="' + i + '" role="radio" aria-checked="false" aria-label="' + i + ' star' + (i > 1 ? 's' : '') + '">★</button>';
  const el = $('#pick-result');
  el.innerHTML =
    '<article class="ticket">'
    + '<div class="ticket-stub">' + posterArt(item) + '</div>'
    + '<div class="ticket-body">'
    + '<div class="admit">Admit two · Tonight</div>'
    + '<h3 class="ticket-title">' + esc(item.title) + '</h3>'
    + '<div class="ticket-meta"><span class="kind ' + kindOf(item) + '"></span>' + typeLabel(item) + (item.genre ? ' · ' + esc(item.genre) : '') + '</div>'
    + '<div class="rate-label">Rate it after you watch</div>'
    + '<div class="star-picker" role="radiogroup" aria-label="Your rating">' + stars + '</div>'
    + '<div class="ticket-actions">'
    + '<button type="button" class="btn btn-ghost" data-act="reroll">Reroll</button>'
    + '<button type="button" class="btn btn-primary" data-act="watched" disabled>Rate to finish</button>'
    + '</div></div>'
    + '<div class="stamp" aria-hidden="true">Watched</div>'
    + '</article>';
  const t = $('.ticket', el);
  gsap.timeline()
    .fromTo(t, { autoAlpha: 0, y: 40, rotationX: -40, transformOrigin: '50% 0%' }, { autoAlpha: 1, y: 0, rotationX: 0, duration: M(0.85), ease: 'expo.out', clearProps: 'transform' })
    .from($$('.ticket-body > *', t), { autoAlpha: 0, y: 10, stagger: M(0.05), duration: M(0.45) }, M(0.15));
  setTimeout(() => scrollToEl(t, -140), REDUCED ? 0 : 250);
}

function clearTicket(keepReel) {
  state.pick = null;
  state.rating = 0;
  $('#pick-result').innerHTML = '';
  if (!keepReel) { state.sigs.reel = null; renderReel(); }
}

function setRating(n) {
  state.rating = n;
  const stars = $$('#pick-result .star');
  stars.forEach((s) => {
    const on = +s.dataset.val <= n;
    s.classList.toggle('on', on);
    s.setAttribute('aria-checked', String(+s.dataset.val === n));
  });
  gsap.fromTo(stars.slice(0, n), { scale: 0.5 }, { scale: 1, duration: M(0.45), stagger: M(0.04), ease: 'back.out(3)' });
  const btn = $('#pick-result [data-act="watched"]');
  if (btn) { btn.disabled = false; btn.textContent = 'Mark watched'; }
  haptic(8);
}

async function markWatched() {
  const item = state.pick;
  if (!item || !state.rating) return;
  const btn = $('#pick-result [data-act="watched"]');
  btn.disabled = true;
  try {
    const res = await sb.from('watchlist').update({ status: 'watched', rating: state.rating }).eq('id', item.id);
    if (res.error) throw res.error;
    const t = $('#pick-result .ticket');
    haptic(25);
    await gsap.timeline()
      .fromTo($('.stamp', t), { autoAlpha: 0, scale: 2.6, rotation: -26 }, { autoAlpha: 1, scale: 1, rotation: -12, duration: M(0.32), ease: 'power4.in' })
      .to(t, { x: 5, duration: M(0.05), yoyo: true, repeat: 3 })
      .to(t, { autoAlpha: 0, y: 30, scale: 0.96, duration: M(0.4), delay: M(0.7), ease: 'power2.in' });
    clearTicket();
    showToast('“' + item.title + '” saved to Watched');
    await refreshAll();
  } catch (e) {
    console.error(e);
    btn.disabled = false;
    showToast(whyFailed(e, 'Could not save — check your connection'));
  }
}

// ============================================================
//  Discover
// ============================================================
let discoverSeq = 0;
let discoverTriggers = [];

function genreIdFor(name, type) {
  if (name === 'All') return 'all';
  const g = DISCOVER_GENRES.find((x) => x.name === name);
  if (!g) return null;
  return type === 'movie' ? g.movie : g.tv;
}

function renderGenreChips() {
  const el = $('#genre-chips');
  const chip = (name, disabled) => '<button type="button" class="chip' + (name === state.discoverGenre ? ' is-active' : '') + '" data-genre="' + name + '"' + (disabled ? ' disabled' : '') + '>' + name + '</button>';
  el.innerHTML = chip('All') + DISCOVER_GENRES.map((g) => chip(g.name, (state.discoverType === 'movie' ? g.movie : g.tv) === null)).join('');
}

function setDiscoverType(type) {
  if (state.discoverType === type) return;
  state.discoverType = type;
  $$('#disc-type-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.type === type));
  movePill('#disc-type-row');
  if (genreIdFor(state.discoverGenre, type) === null) state.discoverGenre = 'All';
  renderGenreChips();
  loadDiscover();
}

function selectGenre(name) {
  if (state.discoverGenre === name) return;
  state.discoverGenre = name;
  $$('#genre-chips .chip').forEach((c) => c.classList.toggle('is-active', c.dataset.genre === name));
  loadDiscover();
}

async function loadDiscover() {
  const grid = $('#discover-grid');
  const type = state.discoverType;
  const gid = genreIdFor(state.discoverGenre, type);
  const seq = ++discoverSeq;
  if (gid === null) { grid.innerHTML = emptyHTML('No TV equivalent', 'Try another genre.'); return; }
  const key = type + '-' + gid;
  if (state.discoverCache[key]) { renderDiscover(state.discoverCache[key], type); return; }
  grid.innerHTML = Array.from({ length: 9 }, () => '<div class="poster-card skeleton"><div class="poster-art"></div><div class="p-title"></div></div>').join('');
  try {
    const today = new Date().toISOString().slice(0, 10);
    const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date';
    const pages = await Promise.all([1, 2, 3].map((page) => {
      const params = { sort_by: dateField + '.desc', 'vote_count.gte': 50, include_adult: 'false', page: page };
      params[dateField + '.lte'] = today;
      if (gid !== 'all') params.with_genres = gid;
      return tmdb('discover/' + type, params);
    }));
    const results = pages.reduce((all, d) => all.concat(d.results || []), []).slice(0, 51);
    state.discoverCache[key] = results;
    if (seq === discoverSeq) renderDiscover(results, type);
  } catch (e) {
    console.error(e);
    if (seq === discoverSeq) grid.innerHTML = emptyHTML('Could not load', 'Check your connection and try again.');
  }
}

function renderDiscover(results, type) {
  const grid = $('#discover-grid');
  discoverTriggers.forEach((t) => t.kill());
  discoverTriggers = [];
  if (!results.length) { grid.innerHTML = emptyHTML('Nothing found', 'Try another genre.'); return; }
  grid.innerHTML = results.map((r) => {
    const title = type === 'movie' ? r.title : r.name;
    const key = type + '-' + r.id;
    const poster = r.poster_path ? IMG_MD + r.poster_path : '';
    state.discoverItems[key] = { title: title, type: type === 'movie' ? 'Movie' : 'Show', poster: poster, genre: resultGenre(r) };
    const added = inList(title);
    const art = poster ? '<img src="' + poster + '" alt="" loading="lazy" decoding="async">' : '<span>' + esc((title || '?').charAt(0).toUpperCase()) + '</span>';
    return '<div class="poster-card discoverable" data-key="' + key + '">'
      + '<div class="poster-art ' + (type === 'movie' ? 'movie' : 'show') + '">' + art + '</div>'
      + addBtnHTML(key, title, added)
      + '<div class="p-title">' + esc(title) + '</div>'
      + '<div class="p-meta">' + (resultYear(r) || '') + (resultGenre(r) ? ' · ' + esc(resultGenre(r)) : '') + '</div></div>';
  }).join('');

  if (REDUCED) return;
  const cards = $$('.poster-card', grid);
  gsap.set(cards, { autoAlpha: 0, y: 26 });
  discoverTriggers = ScrollTrigger.batch(cards, {
    start: 'top 96%',
    once: true,
    onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 0.55, stagger: 0.05, ease: 'power3.out', overwrite: true })
  });
  ScrollTrigger.refresh();
}

function addBtnHTML(key, title, added) {
  return '<button type="button" class="add-btn' + (added ? ' added' : '') + '" data-add="' + key + '"' + (added ? ' disabled' : '')
    + ' aria-label="' + (added ? esc(title) + ' is on your list' : 'Add ' + esc(title)) + '">'
    + (added
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17 19 7"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>')
    + '</button>';
}

function syncDiscoverButtons() {
  $$('#discover-grid .add-btn').forEach((b) => {
    const data = state.discoverItems[b.dataset.add];
    if (!data) return;
    const added = inList(data.title);
    if (added !== b.classList.contains('added')) b.outerHTML = addBtnHTML(b.dataset.add, data.title, added);
  });
}

async function addFromDiscover(key, btn) {
  const data = state.discoverItems[key];
  if (!data || inList(data.title)) return;
  btn.disabled = true;
  const genre = state.discoverGenre !== 'All' ? state.discoverGenre : data.genre;
  flyToDock($('.poster-art', btn.closest('.poster-card')), 'pick');
  try {
    const res = await sb.from('watchlist').insert([{ title: data.title, type: data.type, genre: genre || '', status: 'queued', poster_url: data.poster || null }]).select();
    if (res.error) throw res.error;
    btn.outerHTML = addBtnHTML(key, data.title, true);
    const fresh = $('#discover-grid [data-add="' + key + '"]');
    if (fresh) gsap.fromTo(fresh, { scale: 0.4 }, { scale: 1, duration: M(0.5), ease: 'back.out(3)' });
    haptic(12);
    await refreshAll();
  } catch (e) {
    console.error(e);
    btn.disabled = false;
    showToast(whyFailed(e, 'Could not add — check your connection'));
  }
}

// A copy of the poster arcs down into the Pick tab.
function flyToDock(fromEl, screen) {
  if (REDUCED || !fromEl) return;
  const r = fromEl.getBoundingClientRect();
  const icon = $('.dock-btn[data-go="' + screen + '"] svg');
  const t = icon.getBoundingClientRect();
  const clone = fromEl.cloneNode(true);
  Object.assign(clone.style, {
    position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
    margin: '0', zIndex: '80', pointerEvents: 'none'
  });
  document.body.appendChild(clone);
  const dx = t.left + t.width / 2 - (r.left + r.width / 2);
  const dy = t.top + t.height / 2 - (r.top + r.height / 2);
  gsap.timeline({ onComplete: () => clone.remove() })
    .to(clone, { x: dx, duration: 0.75, ease: 'power1.inOut' }, 0)
    .to(clone, { y: dy, duration: 0.75, ease: 'back.in(1.4)' }, 0)
    .to(clone, { scale: 0.12, rotation: -14, duration: 0.75, ease: 'power2.in' }, 0)
    .to(clone, { autoAlpha: 0, duration: 0.15 }, 0.62)
    .fromTo(icon, { scale: 1.5 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.35)' }, 0.7);
}

// ============================================================
//  Watched
// ============================================================
function renderWatched() {
  const grid = $('#watched-grid');
  if (!changed('watched', state.watched)) return;
  const rated = state.watched.filter((i) => i.rating);
  const avg = rated.length ? rated.reduce((s, i) => s + i.rating, 0) / rated.length : 0;
  setCount('#stat-count', state.watched.length);
  setCount('#stat-avg', avg);
  setCount('#stat-fives', state.watched.filter((i) => i.rating === 5).length);
  if (!state.watched.length) {
    grid.innerHTML = emptyHTML('Nothing watched yet', 'Spin the reel on the Pick tab and rate what you watch.');
    return;
  }
  grid.innerHTML = state.watched.map((it) =>
    '<div class="poster-card">' + posterArt(it) + '<div class="p-title">' + esc(it.title) + '</div>' + miniStars(it.rating) + '</div>'
  ).join('');
  if (isVisible('watched')) staggerIn($$('.poster-card', grid).slice(0, 16));
}

function setCount(sel, value) {
  const el = $(sel);
  el.dataset.count = value;
  if (isVisible('watched')) countUp(el, +el.textContent || 0);
  else el.textContent = (+value).toFixed(+(el.dataset.decimals || 0));
}

function countUp(el, from) {
  const to = +el.dataset.count;
  const dec = +(el.dataset.decimals || 0);
  const o = { v: from || 0 };
  gsap.to(o, { v: to, duration: M(1.1), ease: 'power2.out', onUpdate: () => { el.textContent = o.v.toFixed(dec); } });
}

// ============================================================
//  Navigation, dock, segmented pills
// ============================================================
const splits = {};
let revealTl = null;

function movePill(rowSel, instant) {
  const row = $(rowSel);
  const btn = $('button.is-active', row);
  if (!btn || !row.offsetParent) return;
  gsap.to($('.pill', row), { x: btn.offsetLeft, width: btn.offsetWidth, duration: instant ? 0 : M(0.45), ease: 'expo.out' });
}

function moveIndicator(instant) {
  const btn = $('.dock-btn.is-active');
  gsap.to('.dock-indicator', { x: btn.offsetLeft, width: btn.offsetWidth, duration: instant ? 0 : M(0.5), ease: 'expo.out' });
}

function showScreen(name, instant) {
  if (!SCREENS.includes(name)) name = 'add';
  if (name === state.screen && !instant) { scrollToTop(); return; }
  const prev = $('#screen-' + state.screen);
  const next = $('#screen-' + name);
  state.screen = name;
  history.replaceState(null, '', location.pathname + location.search + '#' + name);
  $$('.dock-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.go === name));
  moveIndicator(instant);
  hideSuggestions();

  const swap = () => {
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s === next));
    gsap.set(next, { clearProps: 'opacity,visibility,transform' });
    scrollToTop();
    onEnter(name);
    revealScreen(next, name);
    ScrollTrigger.refresh();
  };
  if (instant || prev === next || REDUCED) swap();
  else gsap.to(prev, { autoAlpha: 0, y: -10, duration: 0.18, ease: 'power2.in', onComplete: () => { gsap.set(prev, { clearProps: 'all' }); swap(); } });
  refreshAll();
}

function onEnter(name) {
  if (name === 'pick') { movePill('#filter-row', true); state.sigs.reel = state.pick ? state.sigs.reel : null; renderReel(); }
  if (name === 'discover') {
    movePill('#disc-type-row', true);
    if (!$('#genre-chips').children.length) { renderGenreChips(); loadDiscover(); }
  }
}

function revealScreen(el, name) {
  if (revealTl) revealTl.progress(1).kill();
  revealTl = gsap.timeline();
  const split = splits[name];
  const shown = { autoAlpha: 1, y: 0, clearProps: 'opacity,visibility,transform' };
  revealTl.fromTo($('.eyebrow', el), { autoAlpha: 0, y: 10 }, Object.assign({ duration: M(0.45) }, shown), 0);
  if (split) revealTl.fromTo(split.chars, { autoAlpha: 0, yPercent: 55, rotationX: -80, transformOrigin: '50% 100%' }, { autoAlpha: 1, yPercent: 0, rotationX: 0, stagger: M(0.022), duration: M(0.7), ease: 'expo.out' }, 0.03);
  revealTl.fromTo($$('.reveal', el), { autoAlpha: 0, y: 18 }, Object.assign({ stagger: M(0.06), duration: M(0.55) }, shown), 0.12);
  const items = $$('.js-stagger > :not([hidden])', el).slice(0, 15);
  if (items.length) revealTl.fromTo(items, { autoAlpha: 0, y: 16 }, Object.assign({ stagger: M(0.035), duration: M(0.45) }, shown), 0.22);
  if (name === 'watched') $$('.stat .num', el).forEach((n) => countUp(n, 0));
}

// ============================================================
//  Toast
// ============================================================
let toastTimer = null;
function showToast(msg, actionLabel, action, ms) {
  const t = $('#toast');
  $('.toast-msg', t).textContent = msg;
  const b = $('.toast-action', t);
  b.hidden = !actionLabel;
  if (actionLabel) { b.textContent = actionLabel; b.onclick = action; }
  gsap.killTweensOf(t);
  gsap.fromTo(t, { autoAlpha: 0, y: 18, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: M(0.35), ease: 'back.out(1.8)' });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms || 2600);
}
function hideToast() { gsap.to('#toast', { autoAlpha: 0, y: 12, duration: M(0.25), ease: 'power2.in' }); }

// ============================================================
//  Events
// ============================================================
titleInput.addEventListener('input', onTitleInput);
titleInput.addEventListener('keydown', (e) => {
  const open = $('#title-suggestions').classList.contains('show');
  if (e.key === 'ArrowDown' && open) { e.preventDefault(); highlightSuggestion(state.activeSuggestion + 1); }
  else if (e.key === 'ArrowUp' && open) { e.preventDefault(); highlightSuggestion(state.activeSuggestion - 1); }
  else if (e.key === 'Escape') hideSuggestions();
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (open && state.activeSuggestion >= 0) pickSuggestion(state.results[state.activeSuggestion]);
    else { hideSuggestions(); addItem(); }
  }
});
genreInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
$('#add-btn').addEventListener('click', addItem);

$('#title-suggestions').addEventListener('mousedown', (e) => e.preventDefault()); // keep input focus
$('#title-suggestions').addEventListener('click', (e) => {
  const item = e.target.closest('.suggestion');
  if (item) pickSuggestion(state.results[+item.dataset.index]);
});
document.addEventListener('click', (e) => { if (!e.target.closest('#search')) hideSuggestions(); });

$('#queue-rows').addEventListener('click', (e) => {
  const b = e.target.closest('[data-remove]');
  if (b) requestRemove(+b.dataset.remove);
});

$('#filter-row').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setFilter(b.dataset.filter); });
$('#pick-btn').addEventListener('click', () => spin());
$('#pick-grid').addEventListener('click', (e) => {
  const c = e.target.closest('.poster-card');
  if (!c || state.spinning) return;
  const item = state.queued.find((i) => i.id === +c.dataset.id);
  if (item) spin(item);
});
$('#pick-grid').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.poster-card')) { e.preventDefault(); e.target.click(); }
});
$('#pick-result').addEventListener('click', (e) => {
  const star = e.target.closest('.star');
  if (star) { setRating(+star.dataset.val); return; }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'reroll') spin();
  if (act.dataset.act === 'watched') markWatched();
});

$('#disc-type-row').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setDiscoverType(b.dataset.type); });
$('#genre-chips').addEventListener('click', (e) => {
  const c = e.target.closest('.chip');
  if (!c || c.disabled) return;
  selectGenre(c.dataset.genre);
  c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
});
$('#discover-grid').addEventListener('click', (e) => {
  const b = e.target.closest('.add-btn');
  if (b && !b.disabled) addFromDiscover(b.dataset.add, b);
});

$('#dock').addEventListener('click', (e) => { const b = e.target.closest('.dock-btn'); if (b) { haptic(6); showScreen(b.dataset.go); } });
$('#sync').addEventListener('click', refreshAll);

window.addEventListener('resize', () => { moveIndicator(true); movePill('#filter-row', true); movePill('#disc-type-row', true); });
window.addEventListener('focus', scheduleRefresh);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) commitPendingDelete(); // don't lose a pending delete if the app is closed
  else scheduleRefresh();
});
window.addEventListener('pagehide', commitPendingDelete);

// ============================================================
//  Init + intro
// ============================================================
function init() {
  $$('.screen').forEach((s) => {
    const t = $('.screen-title', s);
    if (t) splits[s.dataset.screen] = SplitText.create(t, { type: 'words,chars' });
  });
  const wordmark = SplitText.create('#wordmark', { type: 'chars' });

  document.documentElement.classList.remove('js');
  const start = location.hash.slice(1);
  showScreen(SCREENS.includes(start) ? start : 'add', true);

  gsap.timeline({ defaults: { ease: 'expo.out' } })
    .from(wordmark.chars, { autoAlpha: 0, yPercent: 80, rotationX: -90, transformOrigin: '50% 100%', stagger: M(0.04), duration: M(0.9) }, 0)
    .from('#sync', { autoAlpha: 0, x: 12, duration: M(0.6) }, 0.3)
    .from('#dock', { y: 110, autoAlpha: 0, duration: M(1) }, 0.1)
    .add(() => moveIndicator(true));
}

// Signed in already (this phone remembers you)? Straight in. Otherwise, the sign-in screen.
async function boot() {
  if (signedIn()) { enterApp(); return; }
  try { session = await Auth.current(); } catch (e) { console.error(e); session = null; }
  if (session) enterApp();
  else { document.documentElement.classList.remove('js'); showGate(); }
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(boot);
else boot();
