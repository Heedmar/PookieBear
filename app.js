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

const SCREENS = ['add', 'pick', 'discover', 'watched', 'wrapped']; // wrapped opens from Watched
const YEAR = String(new Date().getFullYear());
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
  sigs: {},
  loaded: false,
  people: [],           // [{ email, name, is_me }] — the two of you, sorted by email
  me: null,             // my email
  ratings: {},          // item id -> { email: stars, or null while it's still hidden }
  swipes: {},           // 'movie:123' -> { mine: true/false/null, partner: bool }
  deck: null,           // this week's trending titles to swipe on
  discoverMode: localStorage.getItem('watchnext-discover-mode') || 'swipe',
  knownMatches: null,   // ids of "you both said yes" titles already seen on this phone
  ownMatches: new Set() // titles this phone just matched (so we don't celebrate twice)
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
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// ---------- The two of you ----------
// Names come from Supabase (each of you sets your own). Until then, a guess from the email.
const guessName = (email) => { const w = String(email || '').split(/[^a-z]/i)[0] || 'Someone'; return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); };
const personOf = (email) => state.people.find((p) => p.email === email);
const partner = () => state.people.find((p) => !p.is_me);
const partnerEmail = () => { const p = partner(); return p ? p.email : null; };
const nameOf = (email) => { const p = personOf(email); return (p && p.name) || guessName(email); };
const partnerName = () => (partner() ? nameOf(partner().email) : 'your partner');
const toneOf = (email) => 'p' + Math.max(0, state.people.findIndex((p) => p.email === email)); // p0 gold, p1 teal
const initialOf = (email) => nameOf(email).charAt(0).toUpperCase();

// ---------- Ratings ----------
// Before this update the two of you shared one rating per title ("legacy").
const rOf = (it) => state.ratings[it.id] || {};
const myStars = (it) => rOf(it)[state.me] || null;
const partnerRated = (it) => { const e = partnerEmail(); return !!e && e in rOf(it); };
const partnerStars = (it) => rOf(it)[partnerEmail()] || null;
const bothRated = (it) => !!myStars(it) && !!partnerStars(it);
const isLegacy = (it) => it.rating != null && !Object.keys(rOf(it)).length;
const seenKey = (it) => 'wn-seen:' + state.me + ':' + it.id;
const seenStore = DEMO ? {} : null;
const hasSeen = (it) => (seenStore ? !!seenStore[seenKey(it)] : localStorage.getItem(seenKey(it)) === '1');
const markSeen = (it) => { if (seenStore) seenStore[seenKey(it)] = 1; else try { localStorage.setItem(seenKey(it), '1'); } catch (e) { /* private mode */ } };
const isDone = (it) => isLegacy(it) || (bothRated(it) && hasSeen(it));
const avgOf = (it) => (bothRated(it) ? (myStars(it) + partnerStars(it)) / 2 : (it.rating || 0));
const needsMe = (it) => !isDone(it) && (!myStars(it) || bothRated(it));
const dateOf = (it) => it.watched_on || String(it.created_at || '').slice(0, 10);

// ============================================================
//  Motion setup (GSAP + Lenis)
// ============================================================
gsap.registerPlugin(ScrollTrigger, SplitText, Flip, Draggable);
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
if (lenis) ScrollTrigger.addEventListener('refresh', () => lenis.resize()); // keep Lenis's scroll limit in step with pinned sections
function onScroll(y) { $('.app-header').classList.toggle('is-scrolled', y > 8); }
let scrollLocks = 0;
function lockScroll(on) {
  scrollLocks = Math.max(0, scrollLocks + (on ? 1 : -1));
  const locked = scrollLocks > 0;
  document.documentElement.classList.toggle('is-locked', locked);
  if (lenis) { if (locked) lenis.stop(); else lenis.start(); }
}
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
// The demo plays both sides: you start as Matt and can switch to Shaniah (tap the initial, top right).
// It mirrors the real database, including the rule that hides the other person's stars until you've both rated.
function createDemoClient() {
  const M_ = 'matt@demo.test', S_ = 'shaniah@demo.test';
  const people = [{ email: M_, name: 'Matt' }, { email: S_, name: null }]; // Shaniah hasn't picked a name yet: switch to her to see the prompt
  let me = M_;
  const other = (e) => (e === M_ ? S_ : M_);
  const seed = [
    // queue: [title, type, genre, added by ('M', 'S' or 'both')]
    ['Past Lives', 'Movie', 'Romance', 'M'], ['Dune: Part Two', 'Movie', 'Sci-Fi', 'both'], ['Severance', 'Show', 'Sci-Fi', 'S'],
    ['The Grand Budapest Hotel', 'Movie', 'Comedy', 'M'], ['Arrival', 'Movie', 'Sci-Fi', 'M'], ['Normal People', 'Show', 'Drama', 'S'],
    ['Paddington 2', 'Movie', 'Comedy', 'both'], ['Fleabag', 'Show', 'Comedy', 'S']
  ].map(([title, type, genre, by]) => ({ title, type, genre, status: 'queued', added_by: by === 'both' ? null : (by === 'M' ? M_ : S_), matched: by === 'both' }));
  const watchedSeed = [
    // [title, type, genre, watched on, Matt's stars, Shaniah's stars]; no stars = from before blind ratings
    ['Spirited Away', 'Movie', 'Animation', null, null, null, 5], ['The Bear', 'Show', 'Drama', null, null, null, 4],
    ['Everything Everywhere All at Once', 'Movie', 'Sci-Fi', YEAR + '-02-14', 5, 4], ['Knives Out', 'Movie', 'Mystery', YEAR + '-03-08', 4, 4],
    ['La La Land', 'Movie', 'Romance', YEAR + '-04-19', 5, 5], ['Oppenheimer', 'Movie', 'Drama', YEAR + '-05-24', 4, 3],
    ['Barbie', 'Movie', 'Comedy', YEAR + '-07-12', 3, 5], ['Aftersun', 'Movie', 'Drama', YEAR + '-08-30', 5, 4],
    ['Before Sunrise', 'Movie', 'Romance', YEAR + '-09-20', 4, 5], ['The Holdovers', 'Movie', 'Drama', YEAR + '-11-02', 4, 4],
    ['Decision to Leave', 'Movie', 'Mystery', YEAR + '-12-05', null, 4] // Shaniah has rated; waiting on Matt
  ];
  let rows = seed.concat(watchedSeed.map(([title, type, genre, on, m, s, legacy], i) => ({
    title, type, genre, status: 'watched', watched_on: on, rating: legacy || (m && s ? Math.round((m + s) / 2) : null),
    added_by: i % 2 ? S_ : M_, matched: false, _m: m, _s: s
  }))).map((r, i, all) => Object.assign({ id: i + 1, rating: null, poster_url: null, tmdb_id: null, watched_on: null,
    created_at: new Date(Date.now() - (all.length - i) * 864e5 * 3).toISOString() }, r));
  let ratings = [];
  rows.forEach((r) => {
    if (r._m) ratings.push({ item_id: r.id, email: M_, stars: r._m });
    if (r._s) ratings.push({ item_id: r.id, email: S_, stars: r._s });
    if (r._m && r._s) [M_, S_].forEach((e) => { seenStore['wn-seen:' + e + ':' + r.id] = 1; }); // already flipped
    delete r._m; delete r._s;
  });
  let swipes = []; // { tmdb_id, media, email, yes }
  let nextId = rows.length + 1;
  let hydrated = null;
  const hydrate = () => hydrated || (hydrated = Promise.all(rows.map(async (r) => {
    try {
      const hit = (await searchTitles(r.title)).find((x) => (x.media_type === 'movie') === (r.type === 'Movie'));
      if (hit) { r.tmdb_id = hit.id; if (hit.poster_path) r.poster_url = IMG_MD + hit.poster_path; }
    } catch (e) { /* offline: letters instead of posters */ }
  })));
  const ok = (v) => Promise.resolve(Object.assign({ error: null }, v));
  const countFor = (id) => ratings.filter((r) => r.item_id === id).length;
  const rpcs = {
    couple: () => people.map((p) => ({ email: p.email, name: p.name, is_me: p.email === me })),
    set_my_name: ({ p_name }) => { personFor(me).name = String(p_name || '').trim().slice(0, 30) || null; return null; },
    get_ratings: () => ratings.map((r) => ({ item_id: r.item_id, email: r.email, stars: r.email === me || countFor(r.item_id) >= 2 ? r.stars : null })),
    rate_item: ({ p_item, p_stars }) => {
      ratings = ratings.filter((r) => !(r.item_id === p_item && r.email === me)).concat({ item_id: p_item, email: me, stars: p_stars });
      const mine = ratings.filter((r) => r.item_id === p_item);
      rows = rows.map((r) => (r.id === p_item && mine.length >= 2 ? Object.assign({}, r, { rating: Math.round(mine.reduce((s, x) => s + x.stars, 0) / mine.length) }) : r));
      return null;
    },
    get_swipes: () => {
      const out = {};
      swipes.forEach((s) => {
        const k = s.media + ':' + s.tmdb_id;
        const o = out[k] || (out[k] = { tmdb_id: s.tmdb_id, media: s.media, mine: null, partner_swiped: false });
        if (s.email === me) o.mine = s.yes; else o.partner_swiped = true;
      });
      return Object.values(out);
    },
    swipe: ({ p_tmdb, p_media, p_yes, p_title, p_genre, p_poster }) => {
      swipes = swipes.filter((s) => !(s.tmdb_id === p_tmdb && s.media === p_media && s.email === me)).concat({ tmdb_id: p_tmdb, media: p_media, email: me, yes: p_yes });
      if (!p_yes || !swipes.some((s) => s.tmdb_id === p_tmdb && s.media === p_media && s.email !== me && s.yes)) return false;
      const t = p_media === 'movie' ? 'Movie' : 'Show';
      if (rows.some((r) => (r.tmdb_id === p_tmdb && r.type === t) || norm(r.title) === norm(p_title))) return false;
      rows.push({ id: nextId++, title: p_title, type: t, genre: p_genre || '', status: 'queued', poster_url: p_poster, tmdb_id: p_tmdb,
        matched: true, added_by: null, rating: null, watched_on: null, created_at: new Date().toISOString() });
      return true;
    }
  };
  function personFor(e) { return people.find((p) => p.email === e); }
  return {
    demo: true,
    // Pretend the other person has already been through most of this week's list.
    seedDeck(deck) {
      deck.forEach((d, i) => {
        if (i % 10 >= 7 || swipes.some((s) => s.tmdb_id === d.tmdb_id && s.media === d.media)) return;
        swipes.push({ tmdb_id: d.tmdb_id, media: d.media, email: other(me), yes: ((d.tmdb_id * 2654435761) >>> 0) % 100 < 55 });
      });
    },
    switchPerson() { me = other(me); return personFor(me); },
    rpc(name, args) {
      return new Promise((resolve) => setTimeout(() => resolve({ data: rpcs[name](args || {}), error: null }), 120));
    },
    from() {
      return {
        select() { return { order: async () => { await hydrate(); return ok({ data: rows.map((r) => Object.assign({}, r)) }); } }; },
        insert(arr) {
          const added = arr.map((r) => Object.assign({ id: nextId++, rating: null, added_by: me, matched: false, watched_on: null, created_at: new Date().toISOString() }, r));
          rows = rows.concat(added);
          return { select: () => ok({ data: added }) };
        },
        update(vals) { return { eq: (k, v) => { rows = rows.map((r) => (r[k] === v ? Object.assign({}, r, vals) : r)); return ok({}); } }; },
        delete() { return { eq: (k, v) => { rows = rows.filter((r) => r[k] !== v); ratings = ratings.filter((r) => r.item_id !== v); return ok({}); } }; }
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

async function callRpc(name, args) {
  if (!sb) throw new Error('Supabase failed to load');
  const res = await sb.rpc(name, args || {});
  if (res.error) throw res.error;
  return res.data;
}

async function fetchRows() {
  if (!sb) throw new Error('Supabase failed to load');
  const res = await sb.from('watchlist').select('*').order('created_at', { ascending: true });
  if (res.error) throw res.error;
  return res.data || [];
}

// The list, everyone's ratings (with hidden ones blanked) and, the first time, who the two of you are.
async function fetchAll() {
  // Never sit on "Syncing…" forever: give up after 15s and show Offline (tap to retry).
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Sync timed out')), 15000));
  const jobs = [fetchRows(), callRpc('get_ratings'), state.people.length ? null : callRpc('couple')];
  const [rows, ratings, people] = await Promise.race([Promise.all(jobs), timeout]);
  if (people) {
    state.people = people;
    const mine = people.find((p) => p.is_me);
    state.me = mine ? mine.email : null;
  }
  const map = {};
  (ratings || []).forEach((r) => { (map[r.item_id] || (map[r.item_id] = {}))[r.email] = r.stars; });
  state.ratings = map;
  return rows;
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
      const rows = (await fetchAll()).filter((r) => r.id !== pendingId);
      state.queued = rows.filter((r) => r.status !== 'watched').reverse(); // newest first
      state.watched = rows.filter((r) => r.status === 'watched').reverse();
      const firstLoad = !state.loaded;
      state.loaded = true;
      setSync('synced');
      checkNewMatches(rows);
      if (firstLoad) afterFirstLoad();
    } catch (e) {
      console.error(e);
      setSync('error');
      if (/function|schema cache|PGRST202/i.test(String(e && (e.message || e.code)))) {
        showToast('The database needs its update: run supabase/phase-2.sql', null, null, 8000);
      }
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
  const email = state.me || (session && session.user && session.user.email) || '';
  const b = $('#account');
  b.hidden = !email && !DEMO;
  b.textContent = email ? initialOf(email) : '?';
  b.dataset.tone = email ? toneOf(email) : 'p0';
  b.setAttribute('aria-label', (email ? nameOf(email) : 'Account') + ': your name and sign out');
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
  closeSheet(null, null, true);
  resetPeople();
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

function resetPeople() {
  state.people = []; state.me = null; state.ratings = {}; state.swipes = {}; state.deck = null;
  state.loaded = false; state.knownMatches = null; state.ownMatches = new Set(); state.sigs = {};
}

// ---------- Account sheet: your name, sign out (and, in the demo, switch person) ----------
function openMe(firstTime) {
  if (!state.me) return;
  $('#me-title').textContent = firstTime ? 'What should we call you?' : 'You';
  $('#me-note').textContent = firstTime
    ? 'Your name shows on what you add and how you rate. ' + partnerName() + ' sees it too. You can change it later by tapping your initial.'
    : 'Shown on what you add and how you rate.';
  $('#me-name').value = nameOf(state.me);
  $('#me-email').textContent = DEMO ? 'Demo mode: nothing here touches your real list.' : 'Signed in as ' + state.me;
  const sw = $('#me-switch');
  sw.hidden = !DEMO;
  if (DEMO) sw.textContent = 'Switch to ' + partnerName() + ' (demo)';
  openSheet('#me-sheet');
}
async function saveName() {
  const name = $('#me-name').value.trim();
  if (!name) { $('#me-name').focus(); return; }
  const btn = $('#me-save');
  btn.disabled = true;
  try {
    await callRpc('set_my_name', { p_name: name });
    const p = personOf(state.me);
    if (p) p.name = name.slice(0, 30);
    state.sigs = {};
    setAccount();
    renderAll();
    closeSheet('#me-sheet');
    showToast('Saved. Hi, ' + name.slice(0, 30) + '!');
  } catch (e) {
    console.error(e);
    showToast(whyFailed(e, 'Could not save your name — check your connection'));
  } finally { btn.disabled = false; }
}
function demoSwitch() {
  if (!DEMO || !sb.switchPerson) return;
  const p = sb.switchPerson();
  closeSheet('#me-sheet', () => {
    resetPeople();
    if (state.screen === 'discover') { state.deck = null; }
    refreshAll().then(() => { setAccount(); if (state.screen === 'discover' && state.discoverMode === 'swipe') loadDeck(); });
    showToast('You\'re now ' + (p.name || guessName(p.email)) + ' (demo)');
  });
}
$('#account').addEventListener('click', () => openMe(false));
$('#me-save').addEventListener('click', saveName);
$('#me-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveName(); } });
$('#me-signout').addEventListener('click', () => closeSheet('#me-sheet', signOut));
$('#me-switch').addEventListener('click', demoSwitch);

// Once per sign-in: ask for a name if there isn't one yet.
let nameWanted = false;
function afterFirstLoad() {
  setAccount();
  const p = personOf(state.me);
  nameWanted = !!(p && !p.name);
  if (nameWanted) setTimeout(maybeAskName, REDUCED ? 0 : 900);
}
// Ask when nothing else is on screen (otherwise, as soon as the open sheet closes).
function maybeAskName() {
  if (!nameWanted || openSheetId || !$('#match').hidden || !state.me) return;
  nameWanted = false;
  openMe(true);
}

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
    if (top) return { type: top.media_type === 'movie' ? 'Movie' : 'Show', poster: top.poster_path ? IMG_MD + top.poster_path : null, genre: resultGenre(top), tmdbId: top.id };
  } catch (e) { console.error(e); }
  return { type: 'Movie', poster: null, genre: '', tmdbId: null };
}

// ============================================================
//  Shared render helpers
// ============================================================
function posterArt(item, extra) {
  const k = kindOf(item);
  if (item.poster_url) return '<div class="poster-art ' + k + '"><img src="' + esc(item.poster_url) + '" alt="" loading="lazy" decoding="async">' + (extra || '') + '</div>';
  const letter = (String(item.title || '').trim().charAt(0) || '?').toUpperCase();
  return '<div class="poster-art ' + k + '"><span>' + esc(letter) + '</span>' + (extra || '') + '</div>';
}
// Little circle on a poster: who added it (or a heart if you both swiped yes).
function byBadge(it) {
  if (it.matched) return '<i class="by by-both" role="img" aria-label="You both said yes">&#9829;</i>';
  if (!it.added_by || !personOf(it.added_by)) return '';
  return '<i class="by" data-tone="' + toneOf(it.added_by) + '" role="img" aria-label="Added by ' + esc(nameOf(it.added_by)) + '">' + esc(initialOf(it.added_by)) + '</i>';
}
function avatar(email, cls) {
  return '<span class="avatar ' + (cls || '') + '" data-tone="' + toneOf(email) + '">' + esc(initialOf(email)) + '</span>';
}
function starsText(n) { let s = ''; for (let i = 1; i <= 5; i++) s += i <= n ? '★' : '☆'; return s; }
function emptyHTML(big, small) { return '<div class="empty"><span class="big">' + esc(big) + '</span>' + esc(small || '') + '</div>'; }
function miniStars(n) {
  let s = '';
  for (let i = 1; i <= 5; i++) s += '<span class="' + (i <= n ? 'on' : '') + '">★</span>';
  return '<div class="mini-stars" aria-label="' + (n || 0) + ' out of 5 stars">' + s + '</div>';
}
function changed(key, list, extra) {
  const sig = list.map((i) => i.id + ':' + i.status + ':' + (i.rating || 0) + ':' + (i.poster_url ? 1 : 0) + ':' + i.title + ':' + (i.added_by || '') + (i.matched ? '+' : '')).join('|')
    + '#' + (extra || '') + '#' + state.people.map((p) => p.name).join(',');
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
  setBadge('#queue-badge', state.queued.length);
  setBadge('#watched-badge', state.watched.filter(needsMe).length);
  if (state.pick && !state.queued.some((i) => i.id === state.pick.id)) clearTicket(); // picked elsewhere
  syncRateSheet();
}
function setBadge(sel, n) {
  const b = $(sel);
  if (!b) return;
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : n;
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
    + '<div class="thumb">' + posterArt(it) + byBadge(it) + '</div>'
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
  state.selected = { type: r.media_type === 'movie' ? 'Movie' : 'Show', poster: r.poster_path ? IMG_MD + r.poster_path : null, thumb: r.poster_path ? IMG_SM + r.poster_path : null, tmdbId: r.id };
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
    let tmdbId = state.selected && state.selected.tmdbId;
    let genre = genreInput.value.trim();
    if (!type) {
      const g = await guessFromTitle(title);
      type = g.type; poster = g.poster; tmdbId = g.tmdbId;
      if (!genre) genre = g.genre;
    }
    const res = await sb.from('watchlist').insert([{ title: title, type: type, genre: genre, status: 'queued', poster_url: poster || null, tmdb_id: tmdbId || null }]).select();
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
    + posterArt(it, byBadge(it)) + '<div class="p-title">' + esc(it.title) + '</div>'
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
  const el = $('#pick-result');
  const who = item.matched ? 'You both said yes' : (item.added_by && personOf(item.added_by) ? 'Added by ' + nameOf(item.added_by) : '');
  el.innerHTML =
    '<article class="ticket">'
    + '<div class="ticket-stub">' + posterArt(item) + '</div>'
    + '<div class="ticket-body">'
    + '<div class="admit">Admit two · Tonight</div>'
    + '<h3 class="ticket-title">' + esc(item.title) + '</h3>'
    + '<div class="ticket-meta"><span class="kind ' + kindOf(item) + '"></span>' + typeLabel(item) + (item.genre ? ' · ' + esc(item.genre) : '') + '</div>'
    + (who ? '<div class="ticket-who">' + (item.matched ? '<i class="by by-both">&#9829;</i>' : avatar(item.added_by, 'mini')) + esc(who) + '</div>' : '')
    + '<div class="rate-label">After the credits, you\'ll each rate it in secret.</div>'
    + '<div class="ticket-actions">'
    + '<button type="button" class="btn btn-ghost" data-act="reroll">Reroll</button>'
    + '<button type="button" class="btn btn-primary" data-act="watched">We watched it</button>'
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
  $('#pick-result').innerHTML = '';
  if (!keepReel) { state.sigs.reel = null; renderReel(); }
}

// "We watched it": stamp the ticket, move it to Watched, then open your secret rating.
async function markWatched() {
  const item = state.pick;
  if (!item) return;
  const btn = $('#pick-result [data-act="watched"]');
  btn.disabled = true;
  try {
    const res = await sb.from('watchlist').update({ status: 'watched', watched_on: today() }).eq('id', item.id);
    if (res.error) throw res.error;
    const t = $('#pick-result .ticket');
    haptic(25);
    await gsap.timeline()
      .fromTo($('.stamp', t), { autoAlpha: 0, scale: 2.6, rotation: -26 }, { autoAlpha: 1, scale: 1, rotation: -12, duration: M(0.32), ease: 'power4.in' })
      .to(t, { x: 5, duration: M(0.05), yoyo: true, repeat: 3 })
      .to(t, { autoAlpha: 0, y: 30, scale: 0.96, duration: M(0.4), delay: M(0.5), ease: 'power2.in' });
    clearTicket();
    await refreshAll();
    const fresh = state.watched.find((i) => i.id === item.id) || Object.assign({}, item, { status: 'watched' });
    openRate(fresh);
  } catch (e) {
    console.error(e);
    btn.disabled = false;
    showToast(whyFailed(e, 'Could not save — check your connection'));
  }
}

// ============================================================
//  Blind ratings: you each rate in secret, then flip them over together
// ============================================================
let rateItem = null;
let rateFlipped = false; // the cards in the open sheet have been turned over
let rateSig = '';        // the ratings the open sheet is showing

function bcardHTML(it, email, mine) {
  const r = rOf(it)[email];
  const rated = email in rOf(it);
  let front = '<div class="who">' + esc(nameOf(email)) + '</div>';
  if (rated) front += '<div class="locked-in">Locked in &#10003;</div>';
  else if (mine) {
    front += '<div class="bstars" role="radiogroup" aria-label="Your rating">';
    for (let i = 1; i <= 5; i++) front += '<button class="star" data-v="' + i + '" type="button" role="radio" aria-checked="false" aria-label="' + i + ' star' + (i > 1 ? 's' : '') + '">★</button>';
    front += '</div>';
  } else front += '<div class="waiting">Hasn\'t rated yet</div>';
  const back = '<div class="who">' + esc(nameOf(email)) + '</div><div class="bscore">' + (r || '') + '</div><div class="bmini">' + (r ? starsText(r) : '') + '</div>';
  return '<div class="bcard' + (rated ? ' is-locked' : '') + (mine ? ' is-me' : '') + '" data-tone="' + toneOf(email) + '" data-email="' + esc(email) + '">'
    + '<div class="bcard-inner"><div class="bface bface-front">' + front + '</div><div class="bface bface-back">' + back + '</div></div></div>';
}
function verdictHTML(it) {
  const a = myStars(it), b = partnerStars(it);
  const diff = Math.abs(a - b);
  return diff === 0
    ? '<div class="v1">Perfect match!</div><div class="v2">You both gave it ' + a + ' star' + (a > 1 ? 's' : '') + '.</div>'
    : '<div class="v1">' + diff + ' star' + (diff > 1 ? 's' : '') + ' apart</div><div class="v2">' + (diff >= 2 ? 'Sounds like a debate over dessert.' : 'Close enough to call it a hit.') + '</div>';
}
function renderRate() {
  const it = rateItem;
  const pe = partnerEmail();
  $('#rate-film').innerHTML = posterArt(it) + '<div><div class="t">' + esc(it.title) + '</div><div class="s">Rate it without peeking. The scores flip over together.</div></div>';
  $('#rate-cards').innerHTML = bcardHTML(it, state.me, true) + (pe ? bcardHTML(it, pe, false) : '');
  $('#verdict').innerHTML = '';
  rateFlipped = false;
  updateRateState();
}
function updateRateState() {
  const it = rateItem;
  const btn = $('#rate-reveal');
  const foot = $('#rate-foot');
  const p = partnerName();
  rateSig = JSON.stringify(rOf(it));
  btn.hidden = false;
  if (bothRated(it) && hasSeen(it)) {
    btn.hidden = true;
    if (!rateFlipped) { gsap.set('#rate-cards .bcard-inner', { rotationY: 180 }); rateFlipped = true; }
    $('#verdict').innerHTML = verdictHTML(it);
    foot.innerHTML = '<button class="btn btn-ghost btn-sm" data-r="close" type="button">Done</button>';
  } else if (!myStars(it)) {
    btn.disabled = true; btn.textContent = 'Tap the stars to lock in';
    foot.textContent = partnerRated(it) ? p + ' has already locked in. Your turn.' : 'Your stars stay hidden until you\'ve both rated.';
  } else if (!partnerRated(it)) {
    btn.disabled = true; btn.textContent = 'Waiting for ' + p;
    foot.innerHTML = 'It\'ll show on ' + esc(p) + '\'s phone under Watched.' + (DEMO ? '<br><button class="btn btn-ghost btn-sm" data-r="switch" type="button">Switch to ' + esc(p) + ' (demo)</button>' : '');
  } else {
    btn.disabled = false; btn.textContent = 'Flip them over';
    foot.textContent = 'You\'re both locked in.';
  }
}
function openRate(it) {
  rateItem = it;
  renderRate();
  openSheet('#rate-sheet');
}
// Live update while the sheet is open (e.g. the other person just rated).
function syncRateSheet() {
  if (!rateItem || openSheetId !== '#rate-sheet' || rateFlipped) return;
  const fresh = state.watched.find((i) => i.id === rateItem.id);
  if (!fresh) return;
  rateItem = fresh;
  if (JSON.stringify(rOf(fresh)) === rateSig) return;
  const pe = partnerEmail();
  const pc = pe && $('#rate-cards .bcard[data-email="' + pe + '"]');
  if (pc) {
    pc.outerHTML = bcardHTML(fresh, pe, false);
    const n = $('#rate-cards .bcard[data-email="' + pe + '"]');
    if (n && partnerRated(fresh)) gsap.fromTo($('.locked-in', n), { scale: 0.6, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: M(0.4), ease: 'back.out(3)' });
  }
  const mc = $('#rate-cards .bcard[data-email="' + state.me + '"]');
  if (mc && myStars(fresh) && !mc.classList.contains('is-locked')) mc.outerHTML = bcardHTML(fresh, state.me, true);
  updateRateState();
}
async function lockIn(n, card) {
  const it = rateItem;
  if (!it || myStars(it)) return;
  const st = $$('.star', card);
  st.forEach((x) => { x.classList.toggle('on', +x.dataset.v <= n); x.disabled = true; });
  gsap.fromTo(st.slice(0, n), { scale: 0.5 }, { scale: 1, stagger: M(0.04), duration: M(0.3), ease: 'back.out(3)' });
  haptic(10);
  try {
    await callRpc('rate_item', { p_item: it.id, p_stars: n });
    (state.ratings[it.id] || (state.ratings[it.id] = {}))[state.me] = n;
    card.outerHTML = bcardHTML(it, state.me, true);
    const fresh = $('#rate-cards .bcard[data-email="' + state.me + '"]');
    gsap.fromTo($('.locked-in', fresh), { scale: 0.6, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: M(0.4), ease: 'back.out(3)' });
    updateRateState();
    refreshAll(); // pick up the other person's stars if they'd already rated
  } catch (e) {
    console.error(e);
    st.forEach((x) => { x.classList.remove('on'); x.disabled = false; });
    showToast(whyFailed(e, 'Could not save your rating — check your connection'));
  }
}
function flipCards() {
  const it = rateItem;
  if (!it || !bothRated(it) || rateFlipped) return;
  rateFlipped = true;
  markSeen(it);
  $('#rate-reveal').disabled = true;
  haptic([10, 60, 20]);
  gsap.to('#rate-cards .bcard-inner', { rotationY: 180, duration: M(0.9), stagger: M(0.18), ease: 'back.inOut(1.4)' });
  const v = $('#verdict');
  v.innerHTML = verdictHTML(it);
  gsap.fromTo(v.children, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, stagger: M(0.1), delay: M(1.1), duration: M(0.5) });
  setTimeout(() => {
    if (myStars(it) === partnerStars(it)) gsap.fromTo('#rate-cards .bcard', { scale: 1 }, { scale: 1.05, yoyo: true, repeat: 1, duration: M(0.2), ease: 'power2.out' });
    $('#rate-reveal').hidden = true;
    $('#rate-foot').innerHTML = '<button class="btn btn-ghost btn-sm" data-r="close" type="button">Done</button>';
    state.sigs.watched = null;
    renderAll();
  }, REDUCED ? 0 : 1100);
}
$('#rate-cards').addEventListener('click', (e) => {
  const s = e.target.closest('.bcard.is-me .star');
  if (s) lockIn(+s.dataset.v, s.closest('.bcard'));
});
$('#rate-reveal').addEventListener('click', flipCards);
$('#rate-foot').addEventListener('click', (e) => {
  const b = e.target.closest('[data-r]');
  if (!b) return;
  if (b.dataset.r === 'close') closeSheet('#rate-sheet');
  if (b.dataset.r === 'switch') {
    const id = rateItem.id;
    closeSheet('#rate-sheet', () => {
      const p = sb.switchPerson();
      resetPeople();
      showToast('You\'re now ' + (p.name || guessName(p.email)) + ' (demo)');
      refreshAll().then(() => { setAccount(); const it = state.watched.find((i) => i.id === id); if (it) setTimeout(() => openRate(it), REDUCED ? 0 : 300); });
    });
  }
});

// ============================================================
//  Sheets (slide up from the bottom; pull down or tap outside to close)
// ============================================================
let openSheetId = null;
function openSheet(id) {
  if (openSheetId && openSheetId !== id) {
    const p = personOf(state.me);
    if (openSheetId === '#me-sheet' && p && !p.name) nameWanted = true; // bumped: ask again afterwards
    closeSheet(openSheetId, null, true);
  }
  const s = $(id);
  if (openSheetId !== id) lockScroll(true);
  openSheetId = id;
  s.hidden = false;
  gsap.to('#scrim', { autoAlpha: 1, duration: M(0.3) });
  gsap.fromTo(s, { autoAlpha: 1, yPercent: 100, y: 0 }, { yPercent: 0, duration: M(0.55), ease: 'expo.out' });
  s.scrollTop = 0;
}
function closeSheet(id, then, instant) {
  id = id || openSheetId;
  if (!id || openSheetId !== id) { if (then) then(); return; }
  const s = $(id);
  openSheetId = null;
  if (id === '#rate-sheet') rateItem = null;
  const done = () => { gsap.set(s, { autoAlpha: 0, y: 0 }); s.hidden = true; lockScroll(false); if (then) then(); setTimeout(maybeAskName, 400); };
  if (instant || REDUCED) { gsap.set('#scrim', { autoAlpha: 0 }); done(); return; }
  gsap.to('#scrim', { autoAlpha: 0, duration: 0.3 });
  gsap.to(s, { yPercent: 100, duration: 0.4, ease: 'power3.in', onComplete: done });
}
function makeSheetDraggable(id) {
  const s = $(id);
  let t0 = 0;
  Draggable.create(s, {
    type: 'y', trigger: $$('.sheet-grab, .sheet-drag', s), bounds: { minY: 0, maxY: 3000 }, allowContextMenu: true,
    onPress() { t0 = performance.now(); },
    onDrag() { gsap.set('#scrim', { opacity: gsap.utils.clamp(0, 1, 1 - this.y / 400) }); },
    onRelease() {
      const flick = this.y > 40 && performance.now() - t0 < 260;
      if (this.y > 110 || flick) closeSheet(id);
      else { gsap.to(s, { y: 0, duration: 0.35, ease: 'power3.out' }); gsap.to('#scrim', { opacity: 1, duration: 0.2 }); }
    }
  });
}
makeSheetDraggable('#rate-sheet');
makeSheetDraggable('#me-sheet');
$('#scrim').addEventListener('click', () => closeSheet());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openSheetId) closeSheet(); });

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
    state.discoverItems[key] = { title: title, type: type === 'movie' ? 'Movie' : 'Show', poster: poster, genre: resultGenre(r), tmdbId: r.id };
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
    const res = await sb.from('watchlist').insert([{ title: data.title, type: data.type, genre: genre || '', status: 'queued', poster_url: data.poster || null, tmdb_id: data.tmdbId || null }]).select();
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

// ============================================================
//  Swipe together: you each swipe on this week's trending titles.
//  When you've both said yes, it goes straight into the queue.
// ============================================================
function setDiscoverMode(mode) {
  if (state.discoverMode === mode && $('#swipe-panel').dataset.ready) return;
  state.discoverMode = mode;
  $('#swipe-panel').dataset.ready = '1';
  try { localStorage.setItem('watchnext-discover-mode', mode); } catch (e) { /* private mode */ }
  $$('#disc-mode-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
  movePill('#disc-mode-row');
  $('#swipe-panel').hidden = mode !== 'swipe';
  $('#browse-panel').hidden = mode !== 'browse';
  if (mode === 'swipe') loadDeck();
  else {
    movePill('#disc-type-row', true);
    if (!$('#genre-chips').children.length) { renderGenreChips(); loadDiscover(); }
    ScrollTrigger.refresh();
  }
}

const swipeKey = (d) => d.media + ':' + d.tmdb_id;
let deckLoading = null;
async function loadDeck(force) {
  if (deckLoading) return deckLoading;
  if (state.deck && !force) { renderSwipe(); return; }
  $('#swipe-stack').innerHTML = '<div class="scard skeleton-card"></div>';
  deckLoading = (async () => {
    try {
      const pages = await Promise.all([1, 2, 3].map((page) => tmdb('trending/all/week', { page: page })));
      state.deck = pages.reduce((all, d) => all.concat(d.results || []), [])
        .filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path && !r.adult)
        .map((r) => ({ tmdb_id: r.id, media: r.media_type, title: r.title || r.name, poster: r.poster_path,
          year: resultYear(r), genre: resultGenre(r) }));
      if (DEMO && sb.seedDeck) sb.seedDeck(state.deck);
      const rows = (await callRpc('get_swipes')) || [];
      state.swipes = {};
      rows.forEach((s) => { state.swipes[s.media + ':' + s.tmdb_id] = { mine: s.mine, partner: !!s.partner_swiped }; });
    } catch (e) {
      console.error(e);
      if (!state.deck) state.deck = [];
      showToast(whyFailed(e, 'Couldn\'t load this week\'s titles'));
    }
    deckLoading = null;
    renderSwipe();
  })();
  return deckLoading;
}
const swipedByMe = (d) => { const s = state.swipes[swipeKey(d)]; return !!s && s.mine !== null && s.mine !== undefined; };
const onOurList = (d) => [...state.queued, ...state.watched].some((i) => (i.tmdb_id === d.tmdb_id && kindOf(i) === (d.media === 'movie' ? 'movie' : 'show')) || norm(i.title) === norm(d.title));
const myDeck = () => (state.deck || []).filter((d) => !swipedByMe(d) && !onOurList(d));
let sessionMatches = 0;

function renderSwipe() {
  const stack = $('#swipe-stack');
  if (!state.deck) return;
  const left = myDeck();
  $('#swipe-yes').disabled = $('#swipe-no').disabled = !left.length;
  $('#swipe-left').textContent = left.length ? left.length + ' left this week' : '';
  if (!left.length) {
    stack.innerHTML = '<div class="swipe-done"><div class="big">' + (state.deck.length ? 'You\'re all caught up' : 'Couldn\'t load this week\'s list') + '</div><div>'
      + (sessionMatches ? sessionMatches + ' new match' + (sessionMatches > 1 ? 'es' : '') + ' went into the queue.' : 'New titles arrive every week.') + '</div>'
      + '<button class="btn btn-ghost btn-sm" data-go-pick type="button">Go to the queue</button></div>';
    return;
  }
  const p = partnerName();
  stack.innerHTML = left.slice(0, 3).reverse().map((d) => {
    const sw = state.swipes[swipeKey(d)];
    return '<div class="scard" data-key="' + swipeKey(d) + '"><img src="https://image.tmdb.org/t/p/w500' + d.poster + '" alt="" draggable="false">'
      + '<span class="sstamp yes">Yes</span><span class="sstamp no">Nope</span>'
      + '<div class="s-info"><div class="s-title">' + esc(d.title) + '</div><div class="s-meta">' + (d.media === 'movie' ? 'Movie' : 'TV show') + (d.year ? ' · ' + d.year : '') + (d.genre ? ' · ' + esc(d.genre) : '') + '</div>'
      + (sw && sw.partner ? '<div class="s-chips"><span class="s-chip">' + avatar(partnerEmail(), 'mini') + esc(p) + ' already swiped</span></div>' : '') + '</div></div>';
  }).join('');
  const cards = $$('.scard', stack).reverse();
  cards.forEach((c, i) => gsap.set(c, { scale: 1 - i * 0.05, y: i * 10, zIndex: 10 - i }));
  const top = cards[0];
  Draggable.create(top, {
    type: 'x,y',
    onDrag() {
      gsap.set(this.target, { rotation: this.x * 0.06 });
      gsap.set($('.sstamp.yes', top), { opacity: gsap.utils.clamp(0, 1, this.x / 110) });
      gsap.set($('.sstamp.no', top), { opacity: gsap.utils.clamp(0, 1, -this.x / 110) });
    },
    onRelease() {
      if (this.x > 110) decide(true);
      else if (this.x < -110) decide(false);
      else gsap.to(top, { x: 0, y: 0, rotation: 0, duration: 0.6, ease: 'elastic.out(1, 0.6)', onComplete: () => gsap.set($$('.sstamp', top), { opacity: 0 }) });
    }
  });
}

async function decide(yes) {
  const top = $$('#swipe-stack .scard:not(.is-gone)').pop(); // skip cards already flying off
  if (!top || !top.dataset.key) return;
  const d = (state.deck || []).find((x) => swipeKey(x) === top.dataset.key);
  if (!d || swipedByMe(d)) return;
  top.classList.add('is-gone');
  const sw = state.swipes[swipeKey(d)] || (state.swipes[swipeKey(d)] = { mine: null, partner: false });
  sw.mine = yes;
  haptic(yes ? [8, 30, 8] : 8);
  const drag = Draggable.get(top);
  if (drag) drag.kill();
  gsap.set($('.sstamp.' + (yes ? 'yes' : 'no'), top), { opacity: 1 });
  gsap.to(top, { x: yes ? 520 : -520, y: '+=60', rotation: yes ? 28 : -28, autoAlpha: 0, duration: M(0.45), ease: 'power2.in', onComplete: renderSwipe });
  try {
    const matched = await callRpc('swipe', { p_tmdb: d.tmdb_id, p_media: d.media, p_yes: yes, p_title: d.title, p_genre: d.genre || '', p_poster: IMG_MD + d.poster });
    if (matched) {
      sessionMatches++;
      state.ownMatches.add(norm(d.title));
      showMatch(d.title, IMG_MD + d.poster);
      refreshAll();
    } else if (yes && !sw.partner) showToast('Saved. If ' + partnerName() + ' says yes too, it\'s a match.');
  } catch (e) {
    console.error(e);
    sw.mine = null;
    showToast(whyFailed(e, 'Couldn\'t save that swipe — check your connection'));
    renderSwipe();
  }
}

function showMatch(title, poster) {
  const m = $('#match');
  $('#match-a').src = $('#match-b').src = poster || '';
  $('#match-sub').textContent = 'You both want to watch ' + title + '. It\'s in the queue.';
  gsap.killTweensOf(m); // a closing fade mustn't hide this new match
  if (m.hidden) lockScroll(true);
  m.hidden = false;
  haptic([20, 60, 20, 60, 40]);
  gsap.timeline()
    .fromTo(m, { autoAlpha: 0 }, { autoAlpha: 1, duration: M(0.3) })
    .fromTo('#match-a', { x: -260, rotation: -30 }, { x: 18, rotation: -9, duration: M(0.6), ease: 'back.out(1.6)' }, 0.1)
    .fromTo('#match-b', { x: 260, rotation: 30 }, { x: -18, rotation: 9, duration: M(0.6), ease: 'back.out(1.6)' }, 0.1)
    .fromTo('.match-heart', { scale: 0 }, { scale: 1, duration: M(0.5), ease: 'elastic.out(1, 0.4)' }, 0.55)
    .fromTo('.match-title, .match-sub, #match-close', { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, stagger: M(0.08), duration: M(0.5) }, 0.6);
}
function hideMatch() {
  const m = $('#match');
  if (m.hidden) return;
  gsap.to(m, { autoAlpha: 0, duration: M(0.3), onComplete: () => { m.hidden = true; lockScroll(false); maybeAskName(); } });
}

// The other person's swipe completed a match: celebrate it on this phone too.
function checkNewMatches(rows) {
  const matched = rows.filter((r) => r.matched);
  if (state.knownMatches === null) { state.knownMatches = new Set(matched.map((r) => r.id)); return; }
  const fresh = matched.filter((r) => !state.knownMatches.has(r.id));
  fresh.forEach((r) => state.knownMatches.add(r.id));
  const theirs = fresh.filter((r) => !state.ownMatches.has(norm(r.title)));
  if (theirs.length) showMatch(theirs[0].title, theirs[0].poster_url);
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
  const ratingSig = state.watched.map((i) => JSON.stringify(rOf(i)) + (isDone(i) ? 'd' : '')).join('|');
  if (!changed('watched', state.watched, ratingSig)) return;
  const done = state.watched.filter(isDone).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const pending = state.watched.filter((i) => !isDone(i));
  const avg = done.length ? done.reduce((s, i) => s + avgOf(i), 0) / done.length : 0;
  setCount('#stat-count', done.length);
  setCount('#stat-avg', avg);
  setCount('#stat-fives', done.filter((i) => avgOf(i) === 5).length);

  renderWrappedBanner(done);
  renderPending(pending);

  $('#watched-count').textContent = done.length || '';
  if (!done.length) {
    grid.innerHTML = emptyHTML(pending.length ? 'Nothing rated yet' : 'Nothing watched yet', pending.length ? 'Rate what you\'ve watched above.' : 'Spin the reel on the Pick tab, then rate what you watch.');
    return;
  }
  const pe = partnerEmail();
  grid.innerHTML = done.map((it) => {
    const scores = bothRated(it)
      ? '<div class="p-rates"><span class="pr" data-tone="' + toneOf(state.me) + '">' + esc(initialOf(state.me)) + ' ★' + myStars(it) + '</span>'
        + '<span class="pr" data-tone="' + toneOf(pe) + '">' + esc(initialOf(pe)) + ' ★' + partnerStars(it) + '</span></div>'
      : miniStars(it.rating);
    return '<div class="poster-card" data-id="' + it.id + '">' + posterArt(it) + '<div class="p-title">' + esc(it.title) + '</div>' + scores + '</div>';
  }).join('');
  if (isVisible('watched')) staggerIn($$('.poster-card', grid).slice(0, 16));
}

function renderPending(pending) {
  const block = $('#pending-block');
  block.hidden = !pending.length;
  if (!pending.length) { $('#pending').innerHTML = ''; return; }
  const p = partnerName();
  // Yours to do first, then the ones waiting on the other person.
  pending.sort((a, b) => needsMe(b) - needsMe(a));
  $('#pending-count').textContent = pending.length;
  $('#pending').innerHTML = pending.map((it) => {
    let status, btn, mine = true;
    if (!myStars(it)) {
      status = partnerRated(it) ? avatar(partnerEmail(), 'mini') + esc(p) + ' locked in. Your turn!' : 'Neither of you has rated yet';
      btn = 'Rate';
    } else if (!partnerRated(it)) { status = 'Waiting for ' + esc(p); btn = 'View'; mine = false; }
    else { status = 'You\'re both locked in. Ready to flip!'; btn = 'Flip'; }
    return '<div class="prow' + (mine ? ' mine' : '') + '">' + '<div class="pthumb">' + posterArt(it) + '</div>'
      + '<div class="pinfo"><div class="pt">' + esc(it.title) + '</div><div class="ps">' + status + '</div></div>'
      + '<button class="btn ' + (mine ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-rate="' + it.id + '" type="button">' + btn + '</button></div>';
  }).join('');
}

function renderWrappedBanner(done) {
  const b = $('#wrapped-open');
  const yr = done.filter((i) => dateOf(i).startsWith(YEAR));
  b.hidden = yr.length < 3;
  if (b.hidden) return;
  const withPosters = yr.filter((i) => i.poster_url).slice(0, 3);
  b.innerHTML = '<div class="wb-posters">' + withPosters.map((i) => '<img src="' + esc(i.poster_url) + '" alt="">').join('') + '</div>'
    + '<div><div class="wb-k">It\'s ready</div><div class="wb-t">Your ' + YEAR + ' Wrapped</div><div class="wb-s">' + yr.length + ' titles, one couch. Tap to play.</div></div><span class="wb-arrow" aria-hidden="true">&rarr;</span>';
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
//  Wrapped: your year together, built from watch dates and both ratings
// ============================================================
let wrappedCtx = null;
const RUNTIME_KEY = 'watchnext-runtimes';
let runtimes = {};
try { runtimes = JSON.parse(localStorage.getItem(RUNTIME_KEY)) || {}; } catch (e) { runtimes = {}; }

// Minutes for a movie (TV shows don't count toward the hours: episodes vary too much).
async function runtimeOf(it) {
  if (it.type !== 'Movie') return 0;
  const k = it.tmdb_id ? 'm' + it.tmdb_id : 't:' + norm(it.title);
  if (k in runtimes) return runtimes[k];
  let mins = 0;
  try {
    let id = it.tmdb_id;
    if (!id) { const d = await tmdb('search/movie', { query: it.title, include_adult: 'false' }); id = d.results && d.results[0] && d.results[0].id; }
    if (id) mins = (await tmdb('movie/' + id)).runtime || 0;
  } catch (e) { return 110; } // offline: assume a typical film, don't remember it
  runtimes[k] = mins;
  try { localStorage.setItem(RUNTIME_KEY, JSON.stringify(runtimes)); } catch (e) { /* private mode */ }
  return mins;
}

const wrappedFilms = () => state.watched.filter((i) => isDone(i) && dateOf(i).startsWith(YEAR)).sort((a, b) => dateOf(a).localeCompare(dateOf(b)));

function buildWrapped() {
  const films = wrappedFilms();
  if (films.length < 3) return false;
  const dual = films.filter(bothRated);
  const avg = films.reduce((s, f) => s + avgOf(f), 0) / films.length;
  const months = new Set(films.map((f) => dateOf(f).slice(5, 7))).size;
  const same = dual.filter((f) => myStars(f) === partnerStars(f)).length;
  const genres = {};
  films.forEach((f) => { if (f.genre) genres[f.genre] = (genres[f.genre] || 0) + 1; });
  const top = Object.keys(genres).sort((a, b) => genres[b] - genres[a])[0] || 'Everything';
  const best = films.slice().sort((a, b) => avgOf(b) - avgOf(a) || dateOf(b).localeCompare(dateOf(a)))[0];
  const pe = partnerEmail();

  $('#wr-year').textContent = YEAR;
  $('#strip-count').textContent = films.length + ' title' + (films.length > 1 ? 's' : '') + ' · ' + months + ' month' + (months > 1 ? 's' : '') + ' · 1 couch';
  $('#strip-track').innerHTML = films.map((f) => '<div class="frame">' + posterArt(f) + '<div class="frame-meta"><b>' + MONTHS[+dateOf(f).slice(5, 7) - 1] + '</b><span class="frame-stars">' + starsText(Math.round(avgOf(f))) + '</span></div></div>').join('');
  $('#wr-stats').innerHTML = [[films.length, 0, 'Watched together', ''], [0, 1, 'Hours of movies', 'wr-hours'], [avg, 1, 'Average stars', ''], [same, 0, 'Same-score nights', '']]
    .map(([n, d, l, id]) => '<div class="wr-stat"><div class="n"' + (id ? ' id="' + id + '"' : '') + ' data-n="' + n + '" data-d="' + d + '">0</div><div class="l">' + l + '</div></div>').join('');

  const critic = $('#wr-critic');
  critic.hidden = dual.length < 2 || !pe;
  if (!critic.hidden) {
    const a = dual.reduce((s, f) => s + myStars(f), 0) / dual.length;
    const b = dual.reduce((s, f) => s + partnerStars(f), 0) / dual.length;
    critic.innerHTML = Math.abs(a - b) < 0.05 ? 'You rate things exactly alike. Suspicious.'
      : 'Tougher critic: <b>' + esc(a < b ? nameOf(state.me) : nameOf(pe)) + '</b>, ' + Math.min(a, b).toFixed(1) + '★ average vs ' + Math.max(a, b).toFixed(1) + '★';
  }
  $('#genre-word').textContent = top;
  $('#genre-sub').textContent = (genres[top] || 0) + ' of your ' + films.length + ' were ' + top.toLowerCase() + '.';
  $('#best-poster').innerHTML = posterArt(best);
  $('#best-title').textContent = best.title;
  $('#best-stars').innerHTML = bothRated(best) && pe
    ? esc(nameOf(state.me)) + ' ' + myStars(best) + '★ &nbsp;·&nbsp; ' + esc(nameOf(pe)) + ' ' + partnerStars(best) + '★'
    : starsText(Math.round(avgOf(best)));
  const collage = films.filter((f) => f.poster_url).slice(-6);
  $('#share-card').innerHTML = '<div class="sc-top"><div class="sc-brand">Watch<span>·</span>Next</div><div class="sc-year">Wrapped ' + YEAR + '</div></div>'
    + '<div class="sc-collage">' + collage.map((f) => '<img src="' + esc(f.poster_url) + '" alt="">').join('') + '</div>'
    + '<div class="sc-stats"><div><b>' + films.length + '</b><span>Watched</span></div><div><b id="sc-hours">…</b><span>Hours</span></div><div><b>' + avg.toFixed(1) + '★</b><span>Average</span></div></div>'
    + '<div class="sc-foot">Genre of the year: ' + esc(top) + '</div>';

  // Hours arrive once TMDB answers; the counter picks up the real number.
  Promise.all(films.map(runtimeOf)).then((mins) => {
    const h = mins.reduce((s, m) => s + m, 0) / 60;
    const el = $('#wr-hours');
    if (el) { el.dataset.n = h; if (el.dataset.counted) el.textContent = h.toFixed(1); }
    const sc = $('#sc-hours');
    if (sc) sc.textContent = Math.round(h) + 'h';
  });
  return true;
}

function initWrappedMotion() {
  wrappedCtx = gsap.context(() => {
    const yearSplit = SplitText.create('#wr-year', { type: 'chars' });
    gsap.from(yearSplit.chars, { yPercent: 60, autoAlpha: 0, rotationX: -90, stagger: M(0.08), duration: M(1), ease: 'expo.out', delay: M(0.15) });
    const titleSplit = SplitText.create('#wr-title', { type: 'words,chars' });
    gsap.from(titleSplit.chars, { autoAlpha: 0, y: 30, stagger: M(0.025), duration: M(0.7), ease: 'expo.out', delay: M(0.4) });
    gsap.from('.wr-intro .wr-sub, .scroll-cue', { autoAlpha: 0, y: 12, stagger: M(0.1), duration: M(0.6), delay: M(0.7) });

    const track = $('#strip-track');
    $$('.frame .poster-art', track).forEach((img, i) => gsap.set(img, { rotation: i % 2 ? 1.5 : -1.5 }));
    const dist = () => Math.max(0, track.scrollWidth - window.innerWidth + 40);
    if (!REDUCED) {
      gsap.to(track, { x: () => -dist(), ease: 'none', scrollTrigger: { trigger: '#strip-pin', start: 'top top', end: () => '+=' + dist(), pin: true, scrub: 1, invalidateOnRefresh: true } });
    }

    $$('#wr-stats .n').forEach((el) => {
      const o = { v: 0 };
      ScrollTrigger.create({ trigger: el, start: 'top 90%', once: true, onEnter: () => {
        el.dataset.counted = '1';
        gsap.to(o, { v: +el.dataset.n, duration: M(1.6), ease: 'power2.out', onUpdate: () => { el.textContent = o.v.toFixed(+el.dataset.d); } });
        gsap.from(el.parentElement, { y: 30, autoAlpha: 0, duration: M(0.7) });
      } });
    });
    if (!REDUCED) {
      const rand = gsap.utils.random;
      const g = SplitText.create('#genre-word', { type: 'chars' });
      gsap.from(g.chars, { yPercent: () => rand(-160, 160), xPercent: () => rand(-60, 60), rotation: () => rand(-50, 50), autoAlpha: 0, stagger: 0.05, duration: 1, ease: 'back.out(1.6)',
        scrollTrigger: { trigger: '#genre-word', start: 'top 82%' } });
      gsap.fromTo('#best-poster', { scale: 0.7, rotation: -6, autoAlpha: 0.4 }, { scale: 1, rotation: 0, autoAlpha: 1, ease: 'none',
        scrollTrigger: { trigger: '#wr-best', start: 'top 85%', end: 'center 55%', scrub: 1 } });
      gsap.from('#share-card', { y: 80, rotation: 4, autoAlpha: 0, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '#share-card', start: 'top 90%' } });
    }
  });
  ScrollTrigger.refresh();
}
function teardownWrapped() {
  if (wrappedCtx) { wrappedCtx.revert(); wrappedCtx = null; }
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
  if (name === 'wrapped' && wrappedFilms().length < 3) name = 'watched';
  if (name === state.screen && !instant) { scrollToTop(); return; }
  const prevName = state.screen;
  const prev = $('#screen-' + state.screen);
  const next = $('#screen-' + name);
  state.screen = name;
  history.replaceState(null, '', location.pathname + location.search + '#' + name);
  const tab = name === 'wrapped' ? 'watched' : name;
  $$('.dock-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.go === tab));
  moveIndicator(instant);
  hideSuggestions();

  const swap = () => {
    if (prevName === 'wrapped') teardownWrapped();
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s === next));
    gsap.set(next, { clearProps: 'opacity,visibility,transform' });
    scrollToTop();
    onEnter(name);
    if (name === 'wrapped') { buildWrapped(); initWrappedMotion(); return; }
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
    delete $('#swipe-panel').dataset.ready;
    setDiscoverMode(state.discoverMode === 'browse' ? 'browse' : 'swipe');
    movePill('#disc-mode-row', true);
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
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'reroll') spin();
  if (act.dataset.act === 'watched') markWatched();
});

$('#disc-mode-row').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setDiscoverMode(b.dataset.mode); });
$('#swipe-yes').addEventListener('click', () => decide(true));
$('#swipe-no').addEventListener('click', () => decide(false));
$('#swipe-stack').addEventListener('click', (e) => { if (e.target.closest('[data-go-pick]')) showScreen('add'); });
$('#match-close').addEventListener('click', hideMatch);

$('#pending').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rate]');
  const it = b && state.watched.find((i) => i.id === +b.dataset.rate);
  if (it) openRate(it);
});
$('#watched-grid').addEventListener('click', (e) => {
  const c = e.target.closest('.poster-card[data-id]');
  const it = c && state.watched.find((i) => i.id === +c.dataset.id);
  if (it && bothRated(it)) openRate(it); // see both scores again
});
$('#wrapped-open').addEventListener('click', () => showScreen('wrapped'));
$('#wrapped-back').addEventListener('click', () => showScreen('watched'));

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

window.addEventListener('resize', () => { moveIndicator(true); movePill('#filter-row', true); movePill('#disc-type-row', true); movePill('#disc-mode-row', true); });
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
