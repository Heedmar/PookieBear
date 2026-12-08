'use strict';
// Watch·Next — our shared watchlist.
// Data: Supabase (see supabase/*.sql). Posters, trailers and streaming: TMDB.
// Add ?demo to the URL to try it with sample data that never touches the real list.

// ============================================================
//  Config
// ============================================================
const SUPABASE_URL = 'https://ekmdskkryigycmuepuhy.supabase.co';
const SUPABASE_KEY = 'sb_publishable_ZAt00p4k-CvSLn6hpU2oLg_xCmYp5gD';
const TMDB_KEY = 'ff3f0aa181d0a133d77d627b1457b3ba';
const IMG = (p, size) => (p ? 'https://image.tmdb.org/t/p/' + (size || 'w342') + p : '');
const IMG_MD = 'https://image.tmdb.org/t/p/w342';
const REGION = ((navigator.language || 'en-US').split('-')[1] || 'US').toUpperCase();
const PARAMS = new URLSearchParams(location.search);
const DEMO = PARAMS.has('demo');
const YEAR = String(new Date().getFullYear());
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SCREENS = ['queue', 'tonight', 'swipe', 'watched']; // Wrapped opens over Watched

const GENRE_NAMES = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary',
  18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music',
  9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western',
  10759: 'Action', 10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi',
  10766: 'Soap', 10767: 'Talk', 10768: 'War', 10770: 'TV Movie'
};
const DISCOVER_GENRES = [
  { name: 'Action', movie: 28, tv: 10759 }, { name: 'Comedy', movie: 35, tv: 35 }, { name: 'Drama', movie: 18, tv: 18 },
  { name: 'Animation', movie: 16, tv: 16 }, { name: 'Sci-Fi', movie: 878, tv: 10765 }, { name: 'Mystery', movie: 9648, tv: 9648 },
  { name: 'Horror', movie: 27, tv: null }, { name: 'Romance', movie: 10749, tv: null }, { name: 'Documentary', movie: 99, tv: 99 }
];

// ============================================================
//  Helpers
// ============================================================
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const norm = (t) => String(t || '').trim().toLowerCase();
const rand = (a, b) => a + Math.random() * (b - a);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const starsText = (n) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
function haptic(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* ignore */ } } }

const state = {
  items: [],            // every row of the watchlist (newest first)
  people: [],           // [{ email, name, is_me }] — the two of you, sorted by email
  me: null,             // my email
  ratings: {},          // item id -> { email: stars, or null while it's still hidden }
  swipes: {},           // 'movie:123' -> { mine: true/false/null, partner: bool }
  deck: null,           // this week's trending titles to swipe on
  loaded: false,
  knownMatches: null,   // ids of "you both said yes" titles already seen on this phone
  ownMatches: new Set(),// titles this phone just matched (so we don't celebrate twice)
  pendingDelete: null,
  discoverType: 'movie', discoverGenre: 'All', discoverCache: {}, discoverItems: {}
};
const queued = () => state.items.filter((i) => i.status !== 'watched');
const watched = () => state.items.filter((i) => i.status === 'watched');
const byId = (id) => state.items.find((i) => String(i.id) === String(id));
const kindOf = (it) => (it.type === 'Movie' ? 'movie' : 'tv');
const typeLabel = (it) => (it.type === 'Movie' ? 'Movie' : 'TV show');
const onList = (title, tmdbId, kind) => state.items.find((i) => (tmdbId && i.tmdb_id === tmdbId && (!kind || kindOf(i) === kind)) || norm(i.title) === norm(title));

// Posters are stored as full TMDB URLs; swap the size for where they're shown.
const posterUrl = (it, size) => (it.poster_url ? it.poster_url.replace(/\/t\/p\/[^/]+\//, '/t/p/' + (size || 'w342') + '/') : '');
const letterOf = (it) => (String(it.title || '').trim().charAt(0) || '?').toUpperCase();
const posterImg = (it, size) => (it.poster_url ? '<img src="' + esc(posterUrl(it, size)) + '" alt="" draggable="false" loading="lazy" decoding="async">' : '<span class="letter ' + kindOf(it) + '">' + esc(letterOf(it)) + '</span>');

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
const avatar = (email, mini) => '<span class="avatar' + (mini ? ' mini' : '') + '" data-tone="' + toneOf(email) + '">' + esc(initialOf(email)) + '</span>';

// ---------- Ratings ----------
// Before blind ratings you shared one rating per title ("legacy").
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
gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin, Draggable);
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const COARSE = window.matchMedia('(pointer: coarse)').matches;
const M = (v) => (REDUCED ? 0 : v);
gsap.defaults({ ease: 'power3.out', duration: M(0.5) });

let lenis = null;
if (!REDUCED && typeof Lenis !== 'undefined') {
  lenis = new Lenis({ lerp: 0.1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  ScrollTrigger.addEventListener('refresh', () => lenis.resize());
}
// iPhone's address bar resizes the viewport while scrolling; don't re-measure pins for that.
ScrollTrigger.config({ ignoreMobileResize: true });
let lastScrollAt = 0;
window.addEventListener('scroll', () => {
  lastScrollAt = performance.now();
  $('.app-top').classList.toggle('is-scrolled', window.scrollY > 8);
}, { passive: true });
let scrollLocks = 0;
function lockScroll(on) {
  scrollLocks = Math.max(0, scrollLocks + (on ? 1 : -1));
  document.documentElement.classList.toggle('no-scroll', scrollLocks > 0);
  if (lenis) { if (scrollLocks > 0) lenis.stop(); else lenis.start(); }
}
function scrollTop() { if (lenis) lenis.scrollTo(0, { immediate: true, force: true }); window.scrollTo(0, 0); }

// ============================================================
//  Data layer (Supabase, or an in-memory demo that plays both of you)
// ============================================================
// The demo starts as Matt; tap the initial (top right) to switch to Shaniah.
// It mirrors the real database, including hiding the other person's stars until you've both rated.
function createDemoClient() {
  const M_ = 'matt@demo.test', S_ = 'shaniah@demo.test';
  const people = [{ email: M_, name: 'Matt' }, { email: S_, name: null }]; // Shaniah hasn't picked a name yet: switch to see the prompt
  let me = M_;
  const other = (e) => (e === M_ ? S_ : M_);
  const seed = [
    ['Past Lives', 'Movie', 'Romance', 'M'], ['Dune: Part Two', 'Movie', 'Sci-Fi', 'both'], ['Severance', 'Show', 'Sci-Fi', 'S'],
    ['The Grand Budapest Hotel', 'Movie', 'Comedy', 'M'], ['Arrival', 'Movie', 'Sci-Fi', 'M'], ['Normal People', 'Show', 'Drama', 'S'],
    ['Paddington 2', 'Movie', 'Comedy', 'both'], ['Interstellar', 'Movie', 'Sci-Fi', 'M'], ['Fleabag', 'Show', 'Comedy', 'S']
  ].map(([title, type, genre, by]) => ({ title, type, genre, status: 'queued', added_by: by === 'both' ? null : (by === 'M' ? M_ : S_), matched: by === 'both' }));
  const watchedSeed = [
    // [title, type, genre, watched on, Matt's stars, Shaniah's stars, shared rating from before blind ratings]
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
  let swipes = [];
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
  const personFor = (e) => people.find((p) => p.email === e);
  const rpcs = {
    couple: () => people.map((p) => ({ email: p.email, name: p.name, is_me: p.email === me })),
    set_my_name: ({ p_name }) => { personFor(me).name = String(p_name || '').trim().slice(0, 30) || null; return null; },
    get_ratings: () => ratings.map((r) => ({ item_id: r.item_id, email: r.email, stars: r.email === me || countFor(r.item_id) >= 2 ? r.stars : null })),
    rate_item: ({ p_item, p_stars }) => {
      ratings = ratings.filter((r) => !(r.item_id === p_item && r.email === me)).concat({ item_id: p_item, email: me, stars: p_stars });
      const all = ratings.filter((r) => r.item_id === p_item);
      rows = rows.map((r) => (r.id === p_item && all.length >= 2 ? Object.assign({}, r, { rating: Math.round(all.reduce((s, x) => s + x.stars, 0) / all.length) }) : r));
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
  return {
    // Pretend the other person has already been through most of this week's list.
    seedDeck(deck) {
      deck.forEach((d, i) => {
        if (i % 10 >= 7 || swipes.some((s) => s.tmdb_id === d.tmdb_id && s.media === d.media)) return;
        swipes.push({ tmdb_id: d.tmdb_id, media: d.media, email: other(me), yes: ((d.tmdb_id * 2654435761) >>> 0) % 100 < 55 });
      });
    },
    switchPerson() { me = other(me); return personFor(me); },
    rpc(name, args) { return new Promise((resolve) => setTimeout(() => resolve({ data: rpcs[name](args || {}), error: null }), 120)); },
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
  if (!el) return;
  el.dataset.state = s;
  $('.sync-text', el).textContent = { syncing: 'Syncing…', synced: DEMO ? 'Demo mode' : 'Synced', error: 'Offline' }[s];
}

async function callRpc(name, args) {
  if (!sb) throw new Error('Supabase failed to load');
  const res = await sb.rpc(name, args || {});
  if (res.error) throw res.error;
  return res.data;
}

// The list, everyone's ratings (hidden ones blanked) and, the first time, who the two of you are.
async function fetchAll() {
  if (!sb) throw new Error('Supabase failed to load');
  // Never sit on "Syncing…" forever: give up after 15s and show Offline (tap to retry).
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Sync timed out')), 15000));
  const rowsJob = sb.from('watchlist').select('*').order('created_at', { ascending: true }).then((r) => { if (r.error) throw r.error; return r.data || []; });
  const jobs = [rowsJob, callRpc('get_ratings'), state.people.length ? null : callRpc('couple')];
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
      state.items = rows.reverse(); // newest first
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
//  Sign in (Supabase Auth, email + password; accounts are made in the dashboard)
//  ?demo skips this. ?demo&signin previews the screen (password "demo").
// ============================================================
const PREVIEW_GATE = DEMO && PARAMS.has('signin');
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
  if (/row-level security|permission denied|42501|JWT|not allowed/i.test(msg)) return 'This account doesn\'t have access to the list.';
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

let gateSplit = null;
function showGate() {
  const gate = $('#gate');
  gate.hidden = false;
  document.body.classList.add('on-gate');
  $('#account').hidden = true;
  gsap.set('.app-top, .dock', { autoAlpha: 0 });
  gsap.fromTo(gate, { autoAlpha: 0 }, { autoAlpha: 1, duration: M(0.4) });
  if (!gateSplit) gateSplit = SplitText.create('#gate-mark', { type: 'chars' });
  gsap.from(gateSplit.chars, { autoAlpha: 0, yPercent: 70, rotationX: -90, transformOrigin: '50% 100%', stagger: M(0.04), duration: M(0.9), ease: 'expo.out' });
  gsap.fromTo($$('.gate-card > :not(.gate-mark)'), { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, stagger: M(0.05), duration: M(0.5), delay: M(0.3), ease: 'expo.out', clearProps: 'opacity,visibility,transform' });
}
function hideGate() {
  const gate = $('#gate');
  if (gate.hidden) { document.body.classList.remove('on-gate'); return; }
  gsap.to(gate, { autoAlpha: 0, scale: 1.04, filter: 'blur(8px)', duration: M(0.5), ease: 'power2.in', onComplete: () => {
    gate.hidden = true; gsap.set(gate, { clearProps: 'all' }); document.body.classList.remove('on-gate'); if (initSilk.resize) initSilk.resize();
  } });
}
function setAccount() {
  const email = state.me || (session && session.user && session.user.email) || '';
  const b = $('#account');
  b.hidden = !email && !DEMO;
  const a = $('#me-avatar');
  a.textContent = email ? initialOf(email) : '?';
  a.dataset.tone = email ? toneOf(email) : 'p0';
  $('#me-label').textContent = email ? nameOf(email) : '';
  b.setAttribute('aria-label', (email ? nameOf(email) : 'Account') + ': your name, settings and sign out');
}

let started = false;
function enterApp() {
  hideGate();
  setAccount();
  startLive();
  if (!started) { started = true; init(); } else { introChrome(); refreshAll(); }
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
  if (detailOpen) closeDetail(null, true);
  closeWrapped(true);
  resetPeople();
  state.items = [];
  try { renderAll(); } catch (e) { /* nothing to show */ }
  $('#gate-pass').value = '';
  showGate();
}
function resetPeople() {
  state.people = []; state.me = null; state.ratings = {}; state.swipes = {}; state.deck = null;
  state.loaded = false; state.knownMatches = null; state.ownMatches = new Set();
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
const resultTitle = (r) => r.title || r.name || '';
const resultYear = (r) => (r.release_date || r.first_air_date || '').slice(0, 4);
const resultGenre = (r) => (r.genre_ids && r.genre_ids.length ? GENRE_NAMES[r.genre_ids[0]] || '' : '');

// ============================================================
//  Toast (with an optional action, e.g. Undo)
// ============================================================
let toastTimer = null;
function showToast(msg, actionLabel, action, ms) {
  const t = $('#toast');
  $('.toast-msg', t).textContent = msg;
  const b = $('.toast-action', t);
  b.hidden = !actionLabel;
  if (actionLabel) { b.textContent = actionLabel; b.onclick = () => { hideToast(); action(); }; }
  gsap.killTweensOf(t);
  gsap.fromTo(t, { autoAlpha: 0, y: 18, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: M(0.35), ease: 'back.out(1.8)' });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms || (actionLabel ? 5000 : 2600));
}
function hideToast() { gsap.to('#toast', { autoAlpha: 0, y: 12, duration: M(0.25), ease: 'power2.in' }); }

// ============================================================
//  Sound (synthesized, off by default) and little celebrations
// ============================================================
const Sound = {
  on: false, ctx: null,
  c() { if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)(); return this.ctx; },
  whir(dur) {
    if (!this.on) return;
    const c = this.c(), t = c.currentTime, len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(1400, t); bp.frequency.exponentialRampToValueAtTime(380, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.25); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const lfo = c.createOscillator(); lfo.frequency.setValueAtTime(26, t); lfo.frequency.exponentialRampToValueAtTime(6, t + dur);
    const lg = c.createGain(); lg.gain.value = 0.05; lfo.connect(lg).connect(g.gain);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t); lfo.start(t); src.stop(t + dur); lfo.stop(t + dur);
  },
  ding() {
    if (!this.on) return;
    const c = this.c(), t = c.currentTime;
    [880, 1320, 1760].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14 / (i + 1), t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + 1.9);
    });
  },
  pop() {
    if (!this.on) return;
    const c = this.c(), t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.12);
  }
};
function popcorn(fromEl) {
  if (REDUCED || !fromEl) return;
  const r = fromEl.getBoundingClientRect();
  for (let i = 0; i < 22; i++) {
    const p = document.createElement('span');
    p.className = 'popcorn'; p.textContent = '🍿';
    Object.assign(p.style, { left: r.left + r.width / 2 + 'px', top: r.top + 'px' });
    document.body.appendChild(p);
    const dx = rand(-170, 170), up = rand(120, 260), dur = rand(1.1, 1.7);
    gsap.timeline({ onComplete: () => p.remove() })
      .to(p, { x: dx, duration: dur, ease: 'none' }, 0)
      .to(p, { y: -up, duration: dur * 0.4, ease: 'power2.out' }, 0)
      .to(p, { y: rand(120, 260), duration: dur * 0.6, ease: 'power2.in' }, dur * 0.4)
      .to(p, { rotation: rand(-540, 540), scale: rand(0.6, 1.3), duration: dur, ease: 'none' }, 0)
      .to(p, { autoAlpha: 0, duration: 0.3 }, dur - 0.3);
    if (i % 4 === 0) setTimeout(() => Sound.pop(), i * 25);
  }
}
function sparkle(el) {
  if (REDUCED || !el) return;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    Object.assign(s.style, { left: r.left + r.width / 2 + 'px', top: r.top + r.height / 2 + 'px' });
    document.body.appendChild(s);
    const a = rand(0, Math.PI * 2), d = rand(80, 220);
    gsap.to(s, { x: Math.cos(a) * d, y: Math.sin(a) * d, scale: rand(0.3, 1.4), autoAlpha: 0, duration: rand(0.8, 1.4), ease: 'power3.out', onComplete: () => s.remove() });
  }
}

// ============================================================
//  Living silk background (WebGL)
// ============================================================
let current = null;
let silkAwakeUntil = 0;
const wakeSilk = (ms) => { silkAwakeUntil = Math.max(silkAwakeUntil, performance.now() + (ms || 5000)); };
function initSilk() {
  const canvas = $('#silk');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: false });
  if (!gl) { canvas.remove(); return; }
  const vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const fs = [
    'precision mediump float;uniform float t;uniform vec2 r;',
    'void main(){',
    ' vec2 uv=gl_FragCoord.xy/r; vec2 p=uv*vec2(r.x/r.y,1.)*2.4; float tt=t*.11;',
    ' for(int i=1;i<6;i++){float fi=float(i);',
    '  p.x+=.38/fi*sin(fi*p.y*1.25+tt*1.6+.3*fi);',
    '  p.y+=.34/fi*cos(fi*p.x*1.05+tt*1.2);}',
    ' float v=.5+.5*sin(p.x*1.7+p.y*.8);',
    ' vec3 dark=vec3(.055,.063,.086); vec3 gold=vec3(.91,.64,.24);',
    ' vec3 col=mix(dark,gold*.55,pow(v,2.6)); col+=vec3(1.,.85,.55)*pow(v,12.)*.4;',
    ' gl_FragColor=vec4(col,1.);}'
  ].join('\n');
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uT = gl.getUniformLocation(prog, 't'), uR = gl.getUniformLocation(prog, 'r');
  const size = () => {
    // It's a soft blur anyway: render at 1x on phones to save battery.
    const dpr = Math.min(window.devicePixelRatio || 1, COARSE ? 1 : 1.5);
    canvas.width = Math.floor(canvas.clientWidth * dpr); canvas.height = Math.floor(canvas.clientHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  size(); window.addEventListener('resize', size);
  const start = performance.now();
  const draw = () => { gl.uniform1f(uT, (performance.now() - start) / 1000); gl.uniform2f(uR, canvas.width, canvas.height); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  initSilk.resize = () => { size(); draw(); };
  draw();
  if (REDUCED) return;
  // Battery: the silk only moves on the sign-in screen, in Wrapped, and for a few
  // seconds after changing screens. Otherwise it holds still (the last frame stays).
  gsap.ticker.add(() => {
    if (document.hidden) return;
    if (document.body.classList.contains('on-gate') || wrappedOpen || performance.now() < silkAwakeUntil) draw();
  });
}

// ============================================================
//  Holo poster cards (Queue and Watched)
// ============================================================
const tiltCtl = new WeakMap();
function ctlFor(card) {
  let c = tiltCtl.get(card);
  if (!c) {
    gsap.set(card, { transformPerspective: 700 });
    c = { rx: gsap.quickTo(card, 'rotationX', { duration: 0.5, ease: 'power3' }), ry: gsap.quickTo(card, 'rotationY', { duration: 0.5, ease: 'power3' }) };
    tiltCtl.set(card, c);
  }
  return c;
}
function resetCard(card) { const c = ctlFor(card); c.rx(0); c.ry(0); card.classList.remove('is-live'); }
function bindHolo(grid) {
  let last = null;
  grid.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || REDUCED) return;
    const b = e.target.closest('.holo');
    const card = b && $('.holo-card', b);
    if (last && last !== card) { resetCard(last); last = null; }
    if (!card) return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const c = ctlFor(card);
    c.ry((px - 0.5) * 24); c.rx(-(py - 0.5) * 24);
    card.style.setProperty('--gx', px * 100 + '%'); card.style.setProperty('--gy', py * 100 + '%');
    card.classList.add('is-live');
    last = card;
  });
  grid.addEventListener('pointerleave', () => { if (last) resetCard(last); last = null; });
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.holo');
    if (!b) return;
    const it = byId(b.dataset.id);
    if (it) openDetail(it, $('.holo-art', b));
  });
}
// Little circle on a poster: who added it (or a heart if you both swiped yes).
function byBadge(it) {
  if (it.matched) return '<i class="by by-both" role="img" aria-label="You both said yes">&#9829;</i>';
  if (!it.added_by || !personOf(it.added_by)) return '';
  return '<i class="by" data-tone="' + toneOf(it.added_by) + '" role="img" aria-label="Added by ' + esc(nameOf(it.added_by)) + '">' + esc(initialOf(it.added_by)) + '</i>';
}
function holoHTML(it, below) {
  return '<button class="holo" data-id="' + it.id + '" type="button" aria-label="Open ' + esc(it.title) + '">'
    + '<div class="holo-card"><div class="holo-art">' + posterImg(it) + '</div><div class="foil"></div><div class="glare"></div>' + byBadge(it) + '</div>'
    + '<div class="p-title">' + esc(it.title) + '</div>' + (below || '') + '</button>';
}

// Phone tilt drives every visible card (opt-in, and paused while scrolling).
let tiltOn = false;
const TILT_OK = ('ontouchstart' in window) && ('DeviceOrientationEvent' in window) && !REDUCED;
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('watchnext-' + k); localStorage.setItem('watchnext-' + k, v); } catch (e) { return null; } return null; };
function onTilt(e) {
  if (e.gamma == null || performance.now() - lastScrollAt < 350) return;
  const g = gsap.utils.clamp(-30, 30, e.gamma), b = gsap.utils.clamp(-30, 30, (e.beta || 45) - 45);
  $$('.screen.is-active .holo-card').forEach((card) => {
    const c = ctlFor(card); c.ry(g * 0.6); c.rx(-b * 0.6);
    card.style.setProperty('--gx', 50 + g * 1.6 + '%'); card.style.setProperty('--gy', 50 + b * 1.6 + '%');
    card.classList.add('is-live');
  });
}
function renderTiltUI() {
  $('#tilt-chip').hidden = !TILT_OK || tiltOn || pref('tilt-dismissed') === '1';
  const b = $('#tilt-btn');
  b.hidden = !TILT_OK;
  b.textContent = 'Poster shimmer on tilt: ' + (tiltOn ? 'on' : 'off');
}
async function setTilt(on) {
  if (on) {
    // iPhone asks permission, and only from a tap.
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') { showToast('Motion access was declined'); return; } }
      catch (e) { showToast('Tilt isn\'t available on this phone'); return; }
    }
    window.addEventListener('deviceorientation', onTilt);
    tiltOn = true;
    showToast('Tilt your phone over the posters ✨');
  } else {
    window.removeEventListener('deviceorientation', onTilt);
    tiltOn = false;
    $$('.holo-card').forEach(resetCard);
  }
  pref('tilt', on ? '1' : '0');
  const chip = $('#tilt-chip');
  if (on && !chip.hidden) gsap.to(chip, { autoAlpha: 0, height: 0, marginBottom: 0, duration: M(0.35), onComplete: () => { gsap.set(chip, { clearProps: 'all' }); renderTiltUI(); } });
  else renderTiltUI();
}
function initTilt() {
  if (!TILT_OK) { renderTiltUI(); return; }
  // Android needs no permission, so a previous "yes" switches straight back on.
  if (pref('tilt') === '1' && typeof DeviceOrientationEvent.requestPermission !== 'function') { window.addEventListener('deviceorientation', onTilt); tiltOn = true; }
  $('#tilt-on').addEventListener('click', () => setTilt(true));
  $('#tilt-x').addEventListener('click', () => {
    pref('tilt-dismissed', '1');
    gsap.to('#tilt-chip', { autoAlpha: 0, height: 0, marginBottom: 0, duration: M(0.3), onComplete: () => { gsap.set('#tilt-chip', { clearProps: 'all' }); renderTiltUI(); } });
  });
  $('#tilt-btn').addEventListener('click', () => setTilt(!tiltOn));
  renderTiltUI();
}

// ============================================================
//  Queue screen
// ============================================================
let queueFilter = 'all';
let lastAddedId = null;
function renderQueue() {
  const all = queued();
  const opts = [['all', 'All', all.length], ['both', '&#9829; Matches', all.filter((i) => i.matched).length]];
  state.people.forEach((p) => { opts.push([p.email, 'Added by ' + esc(nameOf(p.email)), all.filter((i) => i.added_by === p.email && !i.matched).length]); });
  if (!opts.some((o) => o[0] === queueFilter)) queueFilter = 'all';
  $('#queue-filter').innerHTML = opts.map(([k, l, n]) => '<button type="button" data-f="' + esc(k) + '" class="' + (queueFilter === k ? 'is-active' : '') + '">' + l + ' <span class="n">' + n + '</span></button>').join('');
  const list = queueFilter === 'all' ? all : queueFilter === 'both' ? all.filter((i) => i.matched) : all.filter((i) => i.added_by === queueFilter && !i.matched);
  $('#queue-grid').innerHTML = list.map((it) => holoHTML(it)).join('');
  const empty = $('#queue-empty');
  empty.hidden = list.length > 0;
  if (!list.length) empty.innerHTML = !state.loaded ? '<b>Loading…</b>' : all.length ? '<b>Nothing here yet</b>Try another filter.' : '<b>The queue is empty</b>Search above, or go swipe to find something together.';
  const fresh = lastAddedId && $('#queue-grid .holo[data-id="' + lastAddedId + '"]');
  lastAddedId = null;
  if (fresh && current === 'queue') {
    gsap.fromTo(fresh, { autoAlpha: 0, scale: 0.4, y: -60, rotation: -8 }, { autoAlpha: 1, scale: 1, y: 0, rotation: 0, duration: M(0.8), ease: 'back.out(1.6)', clearProps: 'transform,opacity,visibility' });
    setTimeout(() => sparkle(fresh), REDUCED ? 0 : 450);
  }
}
$('#queue-filter').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  queueFilter = b.dataset.f;
  renderQueue();
  gsap.fromTo('#queue-grid .holo', { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, stagger: M(0.03), duration: M(0.4), clearProps: 'opacity,visibility,transform' });
});

// ---------- Search to add ----------
let sTimer = null, sResults = [], sActive = -1, sSeq = 0;
const qInput = $('#q'), sugg = $('#sugg');
qInput.addEventListener('input', () => {
  clearTimeout(sTimer);
  const q = qInput.value.trim();
  if (q.length < 2) { hideSugg(); return; }
  sTimer = setTimeout(async () => {
    const seq = ++sSeq;
    try {
      const results = await searchTitles(q);
      if (seq !== sSeq || qInput.value.trim() !== q) return;
      sResults = results.slice(0, COARSE ? 4 : 6);
      sActive = -1;
      renderSugg();
    } catch (e) { console.warn(e); }
  }, 250);
});
function renderSugg() {
  if (!sResults.length) { sugg.innerHTML = '<div class="suggestion" style="cursor:default">No matches</div>'; sugg.hidden = false; return; }
  sugg.innerHTML = sResults.map((r, i) => {
    const there = onList(resultTitle(r), r.id, r.media_type);
    const year = resultYear(r);
    return '<button class="suggestion' + (i === sActive ? ' is-active' : '') + '" data-i="' + i + '" type="button">'
      + (r.poster_path ? '<img src="' + IMG(r.poster_path, 'w92') + '" alt="">' : '<span class="thumb"></span>')
      + '<div><div class="s-t">' + esc(resultTitle(r)) + '</div><div class="s-m">' + (r.media_type === 'movie' ? 'Movie' : 'TV show') + (year ? ' · ' + year : '')
      + (resultGenre(r) ? ' · ' + esc(resultGenre(r)) : '') + (there ? ' · <b>' + (there.status === 'watched' ? 'Watched' : 'In the queue') + '</b>' : '') + '</div></div></button>';
  }).join('');
  sugg.hidden = false;
}
function hideSugg() { sugg.hidden = true; sResults = []; }
sugg.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
sugg.addEventListener('click', (e) => { const b = e.target.closest('.suggestion[data-i]'); if (b) addFromResult(sResults[+b.dataset.i]); });
qInput.addEventListener('keydown', (e) => {
  if (sugg.hidden || !sResults.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sActive = (sActive + (e.key === 'ArrowDown' ? 1 : -1) + sResults.length) % sResults.length; renderSugg(); }
  else if (e.key === 'Enter') { e.preventDefault(); addFromResult(sResults[Math.max(0, sActive)]); }
  else if (e.key === 'Escape') hideSugg();
});
qInput.addEventListener('blur', () => setTimeout(hideSugg, 120));
// On a phone the keyboard takes half the screen: lift the search bar to just under the header.
qInput.addEventListener('focus', () => {
  if (!COARSE) return;
  const y = $('#search').getBoundingClientRect().top + window.scrollY - $('.app-top').offsetHeight - 10;
  if (lenis) lenis.scrollTo(y, { duration: 0.5 }); else window.scrollTo({ top: y, behavior: 'smooth' });
});

async function insertItem(fields) {
  const res = await sb.from('watchlist').insert([Object.assign({ status: 'queued' }, fields)]).select();
  if (res.error) throw res.error;
  return res.data && res.data[0];
}
async function addFromResult(r) {
  if (!r) return;
  const exists = onList(resultTitle(r), r.id, r.media_type);
  if (exists) { showToast(exists.status === 'watched' ? 'You\'ve already watched that one' : 'Already in the queue'); return; }
  qInput.value = ''; hideSugg(); qInput.blur();
  try {
    const row = await insertItem({ title: resultTitle(r), type: r.media_type === 'movie' ? 'Movie' : 'Show', genre: resultGenre(r),
      poster_url: r.poster_path ? IMG_MD + r.poster_path : null, tmdb_id: r.id });
    if (row) lastAddedId = row.id;
    queueFilter = 'all';
    haptic(12);
    showToast('Added ' + resultTitle(r) + ' to the queue');
    await refreshAll();
  } catch (e) {
    console.error(e);
    showToast(whyFailed(e, 'Could not add — check your connection'));
  }
}

// ---------- Browse new releases (by genre) ----------
let discoverSeq = 0, discoverTriggers = [];
$('#browse-toggle').addEventListener('click', () => {
  const box = $('#browse');
  const open = box.hidden;
  box.hidden = !open;
  $('#browse-toggle').setAttribute('aria-expanded', String(open));
  if (open) {
    movePill('#disc-type-row', true);
    if (!$('#genre-chips').children.length) { renderGenreChips(); loadDiscover(); }
    gsap.fromTo(box, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: M(0.4) });
    if (lenis) lenis.scrollTo('#browse-toggle', { offset: -90, duration: 0.8 });
  }
  ScrollTrigger.refresh();
});
function movePill(rowSel, instant) {
  const row = $(rowSel);
  const btn = $('button.is-active', row);
  if (!btn || !row.offsetParent) return;
  gsap.to($('.pill', row), { x: btn.offsetLeft, width: btn.offsetWidth, duration: instant ? 0 : M(0.45), ease: 'expo.out' });
}
function genreIdFor(name, type) {
  if (name === 'All') return 'all';
  const g = DISCOVER_GENRES.find((x) => x.name === name);
  return g ? (type === 'movie' ? g.movie : g.tv) : null;
}
function renderGenreChips() {
  const chip = (name, disabled) => '<button type="button" class="chip' + (name === state.discoverGenre ? ' is-active' : '') + '" data-genre="' + name + '"' + (disabled ? ' disabled' : '') + '>' + name + '</button>';
  $('#genre-chips').innerHTML = chip('All') + DISCOVER_GENRES.map((g) => chip(g.name, (state.discoverType === 'movie' ? g.movie : g.tv) === null)).join('');
}
function emptyHTML(big, small) { return '<div class="empty"><b>' + esc(big) + '</b>' + esc(small || '') + '</div>'; }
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
    const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date';
    const pages = await Promise.all([1, 2, 3].map((page) => {
      const params = { sort_by: dateField + '.desc', 'vote_count.gte': 50, include_adult: 'false', page: page };
      params[dateField + '.lte'] = today();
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
function addBtnHTML(key, title, added) {
  return '<button type="button" class="add-btn' + (added ? ' added' : '') + '" data-add="' + key + '"' + (added ? ' disabled' : '')
    + ' aria-label="' + (added ? esc(title) + ' is on your list' : 'Add ' + esc(title)) + '">'
    + (added
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17 19 7"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>')
    + '</button>';
}
function renderDiscover(results, type) {
  const grid = $('#discover-grid');
  discoverTriggers.forEach((t) => t.kill());
  discoverTriggers = [];
  if (!results.length) { grid.innerHTML = emptyHTML('Nothing found', 'Try another genre.'); return; }
  grid.innerHTML = results.map((r) => {
    const title = resultTitle(r);
    const key = type + '-' + r.id;
    const poster = r.poster_path ? IMG_MD + r.poster_path : '';
    state.discoverItems[key] = { title: title, type: type === 'movie' ? 'Movie' : 'Show', poster: poster, genre: resultGenre(r), tmdbId: r.id };
    const art = poster ? '<img src="' + poster + '" alt="" loading="lazy" decoding="async">' : '<span>' + esc(title.charAt(0).toUpperCase()) + '</span>';
    return '<div class="poster-card" data-key="' + key + '"><div class="poster-art">' + art + '</div>'
      + addBtnHTML(key, title, !!onList(title, r.id, type))
      + '<div class="p-title">' + esc(title) + '</div><div class="p-meta">' + (resultYear(r) || '') + (resultGenre(r) ? ' · ' + esc(resultGenre(r)) : '') + '</div></div>';
  }).join('');
  if (REDUCED) return;
  const cards = $$('.poster-card', grid);
  gsap.set(cards, { autoAlpha: 0, y: 26 });
  discoverTriggers = ScrollTrigger.batch(cards, {
    start: 'top 96%', once: true,
    onEnter: (els) => gsap.to(els, { autoAlpha: 1, y: 0, duration: 0.55, stagger: 0.05, ease: 'power3.out', overwrite: true })
  });
  ScrollTrigger.refresh();
}
function syncDiscoverButtons() {
  $$('#discover-grid .add-btn').forEach((b) => {
    const d = state.discoverItems[b.dataset.add];
    if (!d) return;
    const added = !!onList(d.title, d.tmdbId, d.type === 'Movie' ? 'movie' : 'tv');
    if (added !== b.classList.contains('added')) b.outerHTML = addBtnHTML(b.dataset.add, d.title, added);
  });
}
$('#disc-type-row').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || state.discoverType === b.dataset.type) return;
  state.discoverType = b.dataset.type;
  $$('#disc-type-row button').forEach((x) => x.classList.toggle('is-active', x === b));
  movePill('#disc-type-row');
  if (genreIdFor(state.discoverGenre, state.discoverType) === null) state.discoverGenre = 'All';
  renderGenreChips();
  loadDiscover();
});
$('#genre-chips').addEventListener('click', (e) => {
  const c = e.target.closest('.chip');
  if (!c || c.disabled || state.discoverGenre === c.dataset.genre) return;
  state.discoverGenre = c.dataset.genre;
  $$('#genre-chips .chip').forEach((x) => x.classList.toggle('is-active', x === c));
  c.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  loadDiscover();
});
$('#discover-grid').addEventListener('click', async (e) => {
  const b = e.target.closest('.add-btn');
  if (!b || b.disabled) return;
  const d = state.discoverItems[b.dataset.add];
  if (!d || onList(d.title, d.tmdbId, d.type === 'Movie' ? 'movie' : 'tv')) return;
  b.disabled = true;
  try {
    await insertItem({ title: d.title, type: d.type, genre: state.discoverGenre !== 'All' ? state.discoverGenre : d.genre || '', poster_url: d.poster || null, tmdb_id: d.tmdbId });
    haptic(12);
    sparkle(b);
    showToast('Added ' + d.title + ' to the queue');
    await refreshAll();
    const fresh = $('#discover-grid [data-add="' + b.dataset.add + '"]');
    if (fresh) gsap.fromTo(fresh, { scale: 0.4 }, { scale: 1, duration: M(0.5), ease: 'back.out(3)' });
  } catch (x) {
    console.error(x);
    b.disabled = false;
    showToast(whyFailed(x, 'Could not add — check your connection'));
  }
});

// ============================================================
//  Detail page (the poster flies in)
// ============================================================
let detailOpen = null;
function fly(fromEl, toEl, src, onDone) {
  const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
  const f = document.createElement('div');
  f.className = 'flight';
  f.innerHTML = '<img src="' + esc(src) + '" alt="">';
  Object.assign(f.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.appendChild(f);
  gsap.to(f, { left: b.left, top: b.top, width: b.width, height: b.height, duration: M(0.75), ease: 'power3.inOut', onComplete: () => { f.remove(); if (onDone) onDone(); } });
}
function detailExtra(it) {
  if (it.status === 'watched' && bothRated(it) && hasSeen(it)) {
    return '<div class="detail-rates"><div data-tone="' + toneOf(state.me) + '"><b>' + myStars(it) + '★</b><span>' + esc(nameOf(state.me)) + '</span></div>'
      + '<div data-tone="' + toneOf(partnerEmail()) + '"><b>' + partnerStars(it) + '★</b><span>' + esc(partnerName()) + '</span></div></div>';
  }
  if (it.status === 'watched' && isLegacy(it)) return '<div class="detail-who">You rated it ' + starsText(it.rating) + '</div>';
  if (it.status === 'queued') {
    if (it.matched) return '<div class="detail-who"><i class="by by-both">&#9829;</i> You both said yes to this one</div>';
    if (it.added_by && personOf(it.added_by)) return '<div class="detail-who">' + avatar(it.added_by, true) + ' Added by ' + esc(nameOf(it.added_by)) + '</div>';
  }
  return '';
}
function detailActions(it) {
  if (it.status === 'deck') return '';
  if (it.status !== 'watched') {
    return '<button class="btn btn-primary btn-xl full" data-act="tonight" type="button">Pick this for tonight</button>'
      + '<button class="btn btn-ghost" data-act="watched" type="button">We watched it</button>'
      + '<button class="btn btn-danger" data-act="remove" type="button">Remove</button>';
  }
  if (!isDone(it)) return '<button class="btn btn-primary btn-xl full" data-act="rate" type="button">' + (myStars(it) ? (bothRated(it) ? 'Flip the ratings' : 'See ratings') : 'Rate it') + '</button>';
  return '';
}
// Older titles were saved without a TMDB id: find it by title.
async function tmdbIdFor(it) {
  if (it.tmdb_id) return it.tmdb_id;
  const hit = (await searchTitles(it.title)).find((x) => x.media_type === kindOf(it));
  if (hit) it.tmdb_id = hit.id;
  return it.tmdb_id;
}
async function openDetail(it, artEl) {
  if (detailOpen) return;
  detailOpen = { it, artEl };
  const ov = $('#detail');
  $('#detail-scroll').scrollTop = 0;
  $('#detail-slot').innerHTML = posterImg(it, 'w342');
  $('#detail-backdrop').removeAttribute('src');
  gsap.set('#detail-backdrop', { autoAlpha: 0 });
  $('#detail-kicker').textContent = typeLabel(it) + (it.genre ? ' · ' + it.genre : '');
  $('#detail-title').textContent = '';
  ['#detail-meta', '#detail-tagline', '#detail-providers'].forEach((s) => { $(s).innerHTML = ''; });
  $('#detail-overview').textContent = 'Loading…';
  $('#detail-trailer').innerHTML = '';
  $('#providers-head').textContent = 'Where to watch · ' + REGION;
  $('#detail-extra').innerHTML = detailExtra(it);
  $('#detail-actions').innerHTML = detailActions(it);

  ov.hidden = false;
  lockScroll(true);
  gsap.set('#detail-slot', { autoAlpha: 0 });
  gsap.fromTo(ov, { autoAlpha: 0 }, { autoAlpha: 1, duration: M(0.4) });
  gsap.fromTo('#detail .dr', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, stagger: M(0.05), duration: M(0.6), delay: M(0.45) });
  gsap.fromTo('#detail-close', { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: M(0.4), delay: M(0.4), ease: 'back.out(2)' });
  if (artEl && it.poster_url && !REDUCED) {
    artEl.style.visibility = 'hidden';
    fly(artEl, $('#detail-slot'), posterUrl(it, 'w342'), () => gsap.set('#detail-slot', { autoAlpha: 1 }));
  } else gsap.to('#detail-slot', { autoAlpha: 1, duration: M(0.4), delay: M(0.2) });
  gsap.to('#detail-title', { duration: M(1.3), delay: M(0.35), scrambleText: { text: it.title, chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', speed: 0.5, revealDelay: 0.2 } });
  if (REDUCED) $('#detail-title').textContent = it.title;

  try {
    const id = await tmdbIdFor(it);
    if (!id) throw new Error('Not found on TMDB');
    const kind = kindOf(it);
    const d = await tmdb(kind + '/' + id, { append_to_response: 'videos,watch/providers' });
    if (!detailOpen || detailOpen.it !== it) return;
    if (d.backdrop_path) {
      const bd = $('#detail-backdrop');
      bd.onload = () => gsap.fromTo(bd, { scale: 1.18, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: M(1.4), ease: 'power2.out' });
      bd.src = IMG(d.backdrop_path, 'w1280');
    }
    const runtime = kind === 'movie' ? d.runtime : (d.episode_run_time || [])[0];
    const year = (d.release_date || d.first_air_date || '').slice(0, 4);
    if (year) $('#detail-kicker').textContent = typeLabel(it) + ' · ' + year;
    const chips = [];
    if (d.vote_average) chips.push('<span class="meta-chip gold">★ ' + d.vote_average.toFixed(1) + '</span>');
    if (kind === 'movie' && runtime) chips.push('<span class="meta-chip">' + Math.floor(runtime / 60) + 'h ' + (runtime % 60) + 'm</span>');
    if (kind === 'tv' && d.number_of_seasons) chips.push('<span class="meta-chip">' + d.number_of_seasons + ' season' + (d.number_of_seasons > 1 ? 's' : '') + '</span>');
    (d.genres || []).slice(0, 2).forEach((g) => chips.push('<span class="meta-chip">' + esc(g.name) + '</span>'));
    $('#detail-meta').innerHTML = chips.join('');
    gsap.from('#detail-meta .meta-chip', { autoAlpha: 0, y: 8, stagger: M(0.05), duration: M(0.4) });
    $('#detail-tagline').textContent = d.tagline || '';
    $('#detail-overview').textContent = d.overview || 'No description yet.';

    const vids = (d.videos && d.videos.results) || [];
    const v = vids.find((x) => x.site === 'YouTube' && x.type === 'Trailer') || vids.find((x) => x.site === 'YouTube');
    const tr = $('#detail-trailer');
    if (v) {
      tr.innerHTML = '<img src="https://i.ytimg.com/vi/' + esc(v.key) + '/hqdefault.jpg" alt=""><span class="play" aria-hidden="true"></span>';
      tr.setAttribute('role', 'button'); tr.setAttribute('aria-label', 'Play trailer'); tr.tabIndex = 0;
      tr.onclick = () => { tr.onclick = null; tr.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + esc(v.key) + '?autoplay=1&rel=0&playsinline=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="Trailer"></iframe>'; };
    } else { tr.onclick = null; tr.innerHTML = '<div class="none">No trailer available</div>'; }

    const p = ((d['watch/providers'] || {}).results || {})[REGION];
    const list = p ? (p.flatrate || []).map((x) => [x, 'stream']).concat(!p.flatrate ? (p.rent || []).slice(0, 4).map((x) => [x, 'rent']) : []) : [];
    $('#detail-providers').innerHTML = list.length
      ? list.slice(0, 6).map(([x, how]) => '<div class="provider"><img src="' + IMG(x.logo_path, 'w92') + '" alt="">' + esc(x.provider_name) + (how === 'rent' ? '<small>rent</small>' : '') + '</div>').join('')
      : '<div class="none">Not streaming in ' + REGION + ' right now.</div>';
    gsap.from('#detail-providers > *', { autoAlpha: 0, scale: 0.85, stagger: M(0.06), duration: M(0.45), ease: 'back.out(2)' });
  } catch (e) {
    console.error(e);
    if (detailOpen && detailOpen.it === it) { $('#detail-overview').textContent = 'Couldn\'t load the details.'; $('#detail-trailer').innerHTML = '<div class="none">No trailer available</div>'; }
  }
}
function closeDetail(then, instant) {
  if (!detailOpen) return;
  const { it, artEl } = detailOpen;
  const ov = $('#detail');
  $('#detail-trailer').innerHTML = '';
  gsap.set('#detail-slot', { autoAlpha: 0 });
  const done = () => { if (artEl) artEl.style.visibility = ''; };
  if (!instant && artEl && it.poster_url && document.body.contains(artEl) && !REDUCED) fly($('#detail-slot'), artEl, posterUrl(it, 'w342'), done); else done();
  const finish = () => { ov.hidden = true; gsap.set('#detail-scroll', { x: 0, y: 0 }); lockScroll(false); detailOpen = null; if (typeof then === 'function') then(); else setTimeout(maybeAskName, 300); };
  if (instant) { gsap.set(ov, { autoAlpha: 0 }); finish(); return; }
  gsap.to(ov, { autoAlpha: 0, duration: M(0.45), delay: M(0.1), onComplete: finish });
}
$('#detail-scroll').addEventListener('scroll', (e) => gsap.set('#detail-backdrop', { y: e.target.scrollTop * 0.45 }), { passive: true });
// Phone gestures: pull down from the top, or swipe in from the left edge, to close.
(() => {
  const sc = $('#detail-scroll');
  let sx = 0, sy = 0, mode = null;
  sc.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY;
    mode = sx < 28 ? 'edge' : (sc.scrollTop <= 0 ? 'pull' : null);
  }, { passive: true });
  sc.addEventListener('touchmove', (e) => {
    if (!mode) return;
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (mode === 'pull') {
      if (dy <= 0 || sc.scrollTop > 0 || Math.abs(dx) > dy) { mode = null; gsap.to(sc, { y: 0, duration: 0.2 }); return; }
      gsap.set(sc, { y: dy * 0.45 });
    } else if (dx > 0) gsap.set(sc, { x: dx * 0.6 });
  }, { passive: true });
  sc.addEventListener('touchend', () => {
    if (!mode) return;
    mode = null;
    const far = gsap.getProperty(sc, 'y') > 70 || gsap.getProperty(sc, 'x') > 90;
    if (far) closeDetail();
    gsap.to(sc, { x: 0, y: 0, duration: 0.35, ease: 'power3.out' });
  });
})();
$('#detail-close').addEventListener('click', () => closeDetail());
$('#detail-actions').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !detailOpen) return;
  const it = detailOpen.it, act = b.dataset.act;
  if (act === 'tonight') closeDetail(() => { showScreen('tonight'); setTimeout(() => runReveal(it), REDUCED ? 0 : 500); });
  if (act === 'watched') closeDetail(() => markWatched(it));
  if (act === 'rate') closeDetail(() => openRate(it));
  if (act === 'remove') closeDetail(() => requestRemove(it));
});

// Remove with a 5-second undo; the real delete happens when that window closes.
function requestRemove(it) {
  commitPendingDelete();
  state.pendingDelete = { item: it, timer: setTimeout(commitPendingDelete, 5000) };
  const card = $('#queue-grid .holo[data-id="' + it.id + '"]');
  const finish = () => { state.items = state.items.filter((i) => i.id !== it.id); renderAll(); };
  if (card && !REDUCED) gsap.to(card, { autoAlpha: 0, scale: 0.6, rotation: 6, duration: 0.35, ease: 'power2.in', onComplete: finish }); else finish();
  showToast('Removed ' + it.title, 'Undo', undoRemove, 5000);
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
  lastAddedId = p.item.id;
  refreshAll();
}

// ============================================================
//  Tonight: the curtain reveal
// ============================================================
const REEL_W = 104, REEL_GAP = 12;
let revealBusy = false, curtainsOpen = false, dustOn = false, pickFrom = 'all', sizeDust = () => {};
const reelHTML = (it) => '<div class="reel-item">' + posterImg(it) + '</div>';
const pickPool = () => queued().filter((q) => pickFrom === 'all' || q.matched);
function renderPickFrom() {
  const n = queued().filter((q) => q.matched).length;
  if (pickFrom === 'both' && !n) pickFrom = 'all';
  $('#pick-from').innerHTML = '<button type="button" data-f="all" class="' + (pickFrom === 'all' ? 'is-active' : '') + '">Whole queue <span class="n">' + queued().length + '</span></button>'
    + '<button type="button" data-f="both" class="' + (pickFrom === 'both' ? 'is-active' : '') + '"' + (n ? '' : ' disabled') + '>&#9829; Only matches <span class="n">' + n + '</span></button>';
}
$('#pick-from').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || revealBusy) return;
  pickFrom = b.dataset.f;
  renderPickFrom();
  if (!curtainsOpen) idleReel();
});
function idleReel() {
  const pool = pickPool();
  $('#stage-empty').hidden = pool.length > 0 || !state.loaded;
  $('#reveal-btn').disabled = !pool.length;
  if (!pool.length) { $('#reel').innerHTML = ''; return; }
  let base = pool;
  while (base.length < 9) base = base.concat(pool);
  $('#reel').innerHTML = base.map(reelHTML).join('');
  const w = $('#stage').clientWidth;
  gsap.set('#reel', { x: w / 2 - REEL_W / 2 - Math.min(4, base.length - 1) * (REEL_W + REEL_GAP) });
}
function initDust() {
  const c = $('#dust'), ctx = c.getContext('2d');
  let parts = [];
  sizeDust = () => { c.width = c.clientWidth; c.height = c.clientHeight; parts = Array.from({ length: 46 }, () => ({ x: rand(-1, 1), y: rand(0, 1), s: rand(0.6, 2), v: rand(0.0006, 0.002), a: rand(0.2, 0.9), p: rand(0, 6) })); };
  window.addEventListener('resize', () => sizeDust());
  gsap.ticker.add(() => {
    if (!dustOn || document.hidden || !c.width) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const cx = c.width / 2, t = performance.now() / 1000;
    parts.forEach((q) => {
      q.y -= q.v; if (q.y < 0) q.y = 1;
      const spread = 20 + q.y * 150;
      const x = cx + q.x * spread + Math.sin(t * 0.7 + q.p) * 6, y = q.y * c.height;
      ctx.globalAlpha = q.a * (0.55 + 0.45 * Math.sin(t * 2 + q.p));
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath(); ctx.arc(x, y, q.s, 0, Math.PI * 2); ctx.fill();
    });
  });
}
function setLights(on) {
  dustOn = on;
  gsap.to('#beam', { opacity: on ? 1 : 0, duration: M(on ? 0.9 : 0.4) });
  gsap.to('#dust', { opacity: on ? 1 : 0, duration: M(on ? 1.2 : 0.3) });
}
function curtains(open) {
  curtainsOpen = open;
  return gsap.timeline()
    .to('#curtain-l', { scaleX: open ? 0.17 : 1, duration: M(open ? 1.3 : 0.8), ease: open ? 'power3.inOut' : 'power2.inOut' }, 0)
    .to('#curtain-r', { scaleX: open ? 0.17 : 1, duration: M(open ? 1.3 : 0.8), ease: open ? 'power3.inOut' : 'power2.inOut' }, 0);
}
async function runReveal(forced) {
  if (revealBusy) return;
  const pool = pickPool();
  if (!pool.length) { showToast('The queue is empty. Add something first.'); return; }
  revealBusy = true;
  $('#reveal-btn').disabled = true;
  if (lenis) lenis.scrollTo('#stage', { offset: -110, duration: 0.8 });
  $('#reveal-ticket').innerHTML = '';
  if (curtainsOpen) { setLights(false); await curtains(false); }

  const choice = forced || pool[Math.floor(Math.random() * pool.length)];
  const count = 34, win = count - 4, seq = [];
  for (let i = 0; i < count; i++) seq.push(pool[Math.floor(Math.random() * pool.length)]);
  seq[win] = choice;
  $('#reel').innerHTML = seq.map(reelHTML).join('');
  const center = $('#stage').clientWidth / 2 - REEL_W / 2;
  const winner = $('#reel').children[win];
  Sound.whir(3.2);
  haptic(8);

  await gsap.timeline()
    .fromTo('#reel', { x: center }, { x: center - win * (REEL_W + REEL_GAP), duration: M(3.2), ease: 'power4.out' }, 0)
    .to('.curtain', { x: '+=3', duration: 0.12, yoyo: true, repeat: 15, ease: 'sine.inOut' }, 0.2)
    .add(() => { winner.classList.add('is-winner'); Sound.ding(); haptic([10, 40, 18]); })
    .add(curtains(true), '+=0.15')
    .add(() => setLights(true), '-=0.9')
    .fromTo(winner, { scale: 1 }, { scale: 1.14, duration: M(0.6), ease: 'back.out(2.2)' }, '-=0.6');

  showTicket(choice);
  revealBusy = false;
  $('#reveal-btn').disabled = false;
  $('#reveal-btn').textContent = 'Pick again';
}
function showTicket(it) {
  const who = it.matched ? '<i class="by by-both">&#9829;</i> a match'
    : (it.added_by && personOf(it.added_by) ? avatar(it.added_by, true) + ' ' + esc(nameOf(it.added_by)) + '\'s pick' : '');
  $('#reveal-ticket').innerHTML = '<article class="ticket" data-id="' + it.id + '"><div class="ticket-stub">' + posterImg(it) + '</div>'
    + '<div class="ticket-body"><div class="admit">Admit two · Tonight</div><h3 class="ticket-title">' + esc(it.title) + '</h3>'
    + '<div class="ticket-meta">' + typeLabel(it) + (it.genre ? ' · ' + esc(it.genre) : '') + (who ? ' · ' + who : '') + '</div>'
    + '<div class="ticket-actions"><button class="btn btn-ghost btn-sm" data-t="details" type="button">Details</button><button class="btn btn-primary btn-sm" data-t="watched" type="button">We watched it &#10003;</button></div></div></article>';
  const t = $('#reveal-ticket .ticket');
  gsap.fromTo(t, { autoAlpha: 0, y: -30, rotationX: -50, transformOrigin: '50% 0%' }, { autoAlpha: 1, y: 0, rotationX: 0, duration: M(0.9), ease: 'expo.out' });
}
function resetStage() {
  $('#reveal-ticket').innerHTML = '';
  if (curtainsOpen) { setLights(false); curtains(false); }
  $('#reveal-btn').textContent = 'Pick for us';
  idleReel();
}
$('#reveal-ticket').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]');
  if (!b) return;
  const t = b.closest('.ticket'), it = byId(t.dataset.id);
  if (!it) return;
  if (b.dataset.t === 'details') openDetail(it, $('.ticket-stub', t));
  if (b.dataset.t === 'watched') {
    gsap.to(t, { autoAlpha: 0, y: 20, duration: M(0.3) });
    markWatched(it).then(resetStage);
  }
});
$('#reveal-btn').addEventListener('click', () => runReveal());
$('#sound-btn').addEventListener('click', (e) => {
  Sound.on = !Sound.on;
  if (Sound.on) Sound.c().resume();
  e.currentTarget.setAttribute('aria-pressed', String(Sound.on));
  e.currentTarget.textContent = Sound.on ? 'Sound on' : 'Sound off';
  if (Sound.on) Sound.ding();
});

// "We watched it": move it to Watched, then open your secret rating.
async function markWatched(it) {
  try {
    const res = await sb.from('watchlist').update({ status: 'watched', watched_on: today() }).eq('id', it.id);
    if (res.error) throw res.error;
    haptic(25);
    await refreshAll();
    openRate(byId(it.id) || Object.assign({}, it, { status: 'watched' }));
  } catch (e) {
    console.error(e);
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
  const a = myStars(it), b = partnerStars(it), diff = Math.abs(a - b);
  return diff === 0
    ? '<div class="v1">Perfect match!</div><div class="v2">You both gave it ' + a + ' star' + (a > 1 ? 's' : '') + '.</div>'
    : '<div class="v1">' + diff + ' star' + (diff > 1 ? 's' : '') + ' apart</div><div class="v2">' + (diff >= 2 ? 'Sounds like a debate over dessert.' : 'Close enough to call it a hit.') + '</div>';
}
function renderRate() {
  const it = rateItem;
  const pe = partnerEmail();
  $('#rate-film').innerHTML = '<div class="bf-art">' + posterImg(it, 'w185') + '</div><div><div class="t">' + esc(it.title) + '</div><div class="s">Rate it without peeking. The scores flip over together.</div></div>';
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
  if (!it) return;
  rateItem = it;
  renderRate();
  openSheet('#rate-sheet');
}
// Live update while the sheet is open (e.g. the other person just rated).
function syncRateSheet() {
  if (!rateItem || openSheetId !== '#rate-sheet' || rateFlipped) return;
  const fresh = byId(rateItem.id);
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
    if (myStars(it) === partnerStars(it)) sparkle($('#rate-cards'));
    if (myStars(it) === 5 && partnerStars(it) === 5) popcorn($('#rate-cards'));
    Sound.ding();
    $('#rate-reveal').hidden = true;
    $('#rate-foot').innerHTML = '<button class="btn btn-ghost btn-sm" data-r="close" type="button">Done</button>';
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
    closeSheet('#rate-sheet', () => demoSwitch(() => { const it = byId(id); if (it) setTimeout(() => openRate(it), REDUCED ? 0 : 300); }));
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
$('#scrim').addEventListener('click', () => closeSheet());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (detailOpen) closeDetail();
  else if (openSheetId) closeSheet();
  else if (wrappedOpen) closeWrapped();
});

// ============================================================
//  Account sheet: your name, poster shimmer, sign out (and, in the demo, switch person)
// ============================================================
let nameWanted = false;
function openMe(firstTime) {
  if (!state.me) return;
  $('#me-title').textContent = firstTime ? 'What should we call you?' : 'You';
  $('#me-note').textContent = firstTime
    ? 'Your name shows on what you add and how you rate. ' + partnerName() + ' sees it too. You can change it later by tapping your name up top.'
    : 'Shown on what you add and how you rate.';
  $('#me-name').value = nameOf(state.me);
  $('#me-email').textContent = DEMO ? 'Demo mode: nothing here touches your real list.' : 'Signed in as ' + state.me;
  const sw = $('#me-switch');
  sw.hidden = !DEMO;
  if (DEMO) sw.textContent = 'Switch to ' + partnerName() + ' (demo)';
  renderTiltUI();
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
    nameWanted = false;
    setAccount();
    renderAll();
    closeSheet('#me-sheet');
    showToast('Saved. Hi, ' + name.slice(0, 30) + '!');
  } catch (e) {
    console.error(e);
    showToast(whyFailed(e, 'Could not save your name — check your connection'));
  } finally { btn.disabled = false; }
}
function demoSwitch(then) {
  if (!DEMO || !sb.switchPerson) return;
  const p = sb.switchPerson();
  resetPeople();
  showToast('You\'re now ' + (p.name || guessName(p.email)) + ' (demo)');
  gsap.fromTo('#me-avatar', { rotationY: 180 }, { rotationY: 0, duration: M(0.6), ease: 'back.out(1.8)' });
  refreshAll().then(() => {
    setAccount();
    if (current === 'swipe') loadDeck(true);
    if (typeof then === 'function') then();
  });
}
$('#account').addEventListener('click', () => openMe(false));
$('#me-save').addEventListener('click', saveName);
$('#me-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveName(); } });
$('#me-signout').addEventListener('click', () => closeSheet('#me-sheet', signOut));
$('#me-switch').addEventListener('click', () => closeSheet('#me-sheet', () => demoSwitch()));

// Once per sign-in: ask for a name if there isn't one yet (when nothing else is on screen).
function afterFirstLoad() {
  setAccount();
  const p = personOf(state.me);
  nameWanted = !!(p && !p.name);
  if (nameWanted) setTimeout(maybeAskName, REDUCED ? 0 : 1200);
}
function maybeAskName() {
  if (!nameWanted || openSheetId || detailOpen || wrappedOpen || !$('#match').hidden || !state.me || revealBusy) return;
  nameWanted = false;
  openMe(true);
}

// ============================================================
//  Watched
// ============================================================
function renderWatched() {
  const all = watched();
  const done = all.filter(isDone).sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const pending = all.filter((i) => !isDone(i));
  const avg = done.length ? done.reduce((s, i) => s + avgOf(i), 0) / done.length : 0;
  const same = done.filter((i) => bothRated(i) && myStars(i) === partnerStars(i)).length;
  $('#w-stats').innerHTML = '<div class="wstat"><div class="n">' + done.length + '</div><div class="l">Watched</div></div>'
    + '<div class="wstat"><div class="n">' + avg.toFixed(1) + '</div><div class="l">Avg stars</div></div>'
    + '<div class="wstat"><div class="n">' + same + '</div><div class="l">Same score</div></div>';

  renderWrappedBanner(done);

  $('#pending-block').hidden = !pending.length;
  $('#pending-count').textContent = pending.length || '';
  const p = partnerName();
  pending.sort((a, b) => needsMe(b) - needsMe(a)); // yours to do first
  $('#pending').innerHTML = pending.map((it) => {
    let status, btn, mine = true;
    if (!myStars(it)) {
      status = partnerRated(it) ? avatar(partnerEmail(), true) + ' ' + esc(p) + ' locked in. Your turn!' : 'Neither of you has rated yet';
      btn = 'Rate';
    } else if (!partnerRated(it)) { status = 'Waiting for ' + esc(p); btn = 'View'; mine = false; }
    else { status = 'You\'re both locked in. Ready to flip!'; btn = 'Flip'; }
    return '<div class="prow' + (mine ? ' mine' : '') + '"><div class="pthumb">' + posterImg(it, 'w92') + '</div>'
      + '<div class="pinfo"><div class="pt">' + esc(it.title) + '</div><div class="ps">' + status + '</div></div>'
      + '<button class="btn ' + (mine ? 'btn-primary' : 'btn-ghost') + ' btn-sm" data-rate="' + it.id + '" type="button">' + btn + '</button></div>';
  }).join('');

  $('#watched-count').textContent = done.length ? done.length + ' title' + (done.length > 1 ? 's' : '') : '';
  const pe = partnerEmail();
  $('#watched-grid').innerHTML = done.map((it) => holoHTML(it, bothRated(it)
    ? '<div class="p-rates"><span class="pr" data-tone="' + toneOf(state.me) + '">' + esc(initialOf(state.me)) + ' ★' + myStars(it) + '</span>'
      + '<span class="pr" data-tone="' + toneOf(pe) + '">' + esc(initialOf(pe)) + ' ★' + partnerStars(it) + '</span></div>'
    : '<div class="mini-stars">' + starsText(it.rating || 0) + '</div>')).join('');
  const empty = $('#watched-empty');
  empty.hidden = done.length > 0;
  if (!done.length) empty.innerHTML = !state.loaded ? '<b>Loading…</b>' : pending.length ? '<b>Nothing rated yet</b>Rate what you\'ve watched above.' : '<b>Nothing watched yet</b>Pick something on Tonight, then rate it here.';
}
function renderWrappedBanner(done) {
  const b = $('#wrapped-open');
  const yr = done.filter((i) => dateOf(i).startsWith(YEAR));
  b.hidden = yr.length < 3;
  if (b.hidden) return;
  b.innerHTML = '<div class="wb-posters">' + yr.filter((i) => i.poster_url).slice(0, 3).map((i) => '<img src="' + esc(posterUrl(i, 'w154')) + '" alt="">').join('') + '</div>'
    + '<div><div class="wb-k">It\'s ready</div><div class="wb-t">Your ' + YEAR + ' Wrapped</div><div class="wb-s">' + yr.length + ' titles, one couch. Tap to play.</div></div><span class="wb-arrow" aria-hidden="true">&rarr;</span>';
}
$('#pending').addEventListener('click', (e) => { const b = e.target.closest('[data-rate]'); if (b) openRate(byId(b.dataset.rate)); });
$('#wrapped-open').addEventListener('click', openWrapped);

// ============================================================
//  Wrapped: your year together, from watch dates and both ratings
// ============================================================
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
    const id = await tmdbIdFor(it);
    if (id) mins = (await tmdb('movie/' + id)).runtime || 0;
  } catch (e) { return 110; } // offline: assume a typical film, don't remember it
  runtimes[k] = mins;
  try { localStorage.setItem(RUNTIME_KEY, JSON.stringify(runtimes)); } catch (e) { /* private mode */ }
  return mins;
}
const wrappedFilms = () => watched().filter((i) => isDone(i) && dateOf(i).startsWith(YEAR)).sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
function renderWrapped() {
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
  $('#strip-track').innerHTML = films.map((f) => '<div class="frame"><div class="frame-art">' + posterImg(f) + '</div><div class="frame-meta"><b>' + MONTHS[+dateOf(f).slice(5, 7) - 1] + '</b><span class="frame-stars">' + starsText(Math.round(avgOf(f))) + '</span></div></div>').join('');
  $('#wr-stats').innerHTML = [[films.length, 0, 'Watched together', ''], [0, 1, 'Hours of movies', 'wr-hours'], [avg, 1, 'Average stars', ''], [same, 0, 'Same-score nights', '']]
    .map(([n, d, l, id]) => '<div class="wr-stat"><div class="n"' + (id ? ' id="' + id + '"' : '') + ' data-n="' + n + '" data-d="' + d + '">0</div><div class="l">' + l + '</div></div>').join('');
  $('#slide-critic').hidden = dual.length < 2 || !pe;
  if (dual.length >= 2 && pe) {
    const a = dual.reduce((s, f) => s + myStars(f), 0) / dual.length;
    const b = dual.reduce((s, f) => s + partnerStars(f), 0) / dual.length;
    const big = (email) => '<span class="avatar critic-av" data-tone="' + toneOf(email) + '">' + esc(initialOf(email)) + '</span>';
    if (Math.abs(a - b) < 0.05) {
      $('#wr-critic').innerHTML = '<div class="critic-pair">' + big(state.me) + big(pe) + '</div><div class="critic-name">It\'s a tie</div>'
        + '<p class="wr-sub">You both average ' + a.toFixed(1) + '★. You rate things exactly alike. Suspicious.</p>';
    } else {
      const tough = a < b ? state.me : pe, soft = a < b ? pe : state.me;
      $('#wr-critic').innerHTML = '<div class="critic-pair">' + big(tough) + '</div><div class="critic-name">' + esc(nameOf(tough)) + '</div>'
        + '<p class="wr-sub">' + Math.min(a, b).toFixed(1) + '★ on average, vs ' + Math.max(a, b).toFixed(1) + '★ from ' + esc(nameOf(soft)) + '.</p>';
    }
  }
  $('#genre-word').textContent = top;
  $('#genre-sub').textContent = (genres[top] || 0) + ' of your ' + films.length + ' were ' + top.toLowerCase() + '.';
  $('#best-poster').innerHTML = posterImg(best, 'w500');
  $('#best-title').textContent = best.title;
  $('#best-stars').innerHTML = bothRated(best) && pe
    ? esc(nameOf(state.me)) + ' ' + myStars(best) + '★ &nbsp;·&nbsp; ' + esc(nameOf(pe)) + ' ' + partnerStars(best) + '★'
    : starsText(Math.round(avgOf(best)));
  const collage = films.filter((f) => f.poster_url).slice(-6);
  $('#share-card').innerHTML = '<div class="sc-top"><div class="sc-brand">Watch<span>·</span>Next</div><div class="sc-year">Wrapped ' + YEAR + '</div></div>'
    + '<div class="sc-collage">' + collage.map((f) => '<img src="' + esc(posterUrl(f, 'w185')) + '" alt="">').join('') + '</div>'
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
// Full-screen slides: tap the right side (or swipe left) for the next one, the left side to go back.
let wrappedOpen = false, storySlides = [], storyI = 0, storyCtx = null;
function openWrapped() {
  if (wrappedOpen || !renderWrapped()) return;
  wrappedOpen = true;
  storySlides = $$('#wrapped .slide').filter((s) => !s.hidden);
  $('#story-bars').innerHTML = storySlides.map(() => '<span><i></i></span>').join('');
  const w = $('#wrapped');
  w.hidden = false;
  document.body.classList.add('on-story');
  lockScroll(true);
  gsap.fromTo(w, { autoAlpha: 0 }, { autoAlpha: 1, duration: M(0.35) });
  showSlide(0);
}
function closeWrapped(instant) {
  if (!wrappedOpen) return;
  wrappedOpen = false;
  const w = $('#wrapped');
  const done = () => {
    if (storyCtx) { storyCtx.revert(); storyCtx = null; }
    w.hidden = true;
    document.body.classList.remove('on-story');
    lockScroll(false);
    wakeSilk(1500);
  };
  if (instant) { gsap.set(w, { autoAlpha: 0 }); done(); return; }
  gsap.to(w, { autoAlpha: 0, duration: M(0.3), onComplete: done });
}
function showSlide(i) {
  if (i < 0) i = 0;
  if (i >= storySlides.length) { closeWrapped(); return; }
  if (storyCtx) { storyCtx.revert(); storyCtx = null; }
  const back = i < storyI;
  storyI = i;
  storySlides.forEach((s, k) => s.classList.toggle('is-on', k === i));
  $$('#story-bars i').forEach((bar, k) => {
    gsap.killTweensOf(bar);
    if (k === i) gsap.fromTo(bar, { width: back ? '100%' : '0%' }, { width: '100%', duration: M(0.4), ease: 'power2.out' });
    else gsap.set(bar, { width: k < i ? '100%' : '0%' });
  });
  $('#story-prev').disabled = i === 0;
  const s = storySlides[i];
  storyCtx = gsap.context(() => slideMotion(s), s);
}
function slideMotion(s) {
  gsap.from(s.children, { autoAlpha: 0, y: 18, stagger: M(0.08), duration: M(0.5), ease: 'expo.out' });
  if (s.classList.contains('s-intro')) {
    // The year has gradient-clipped text, which breaks if split into letters: animate it whole.
    gsap.from('#wr-year', { yPercent: 30, scale: 0.7, autoAlpha: 0, filter: 'blur(14px)', duration: M(1.1), ease: 'expo.out', delay: M(0.1) });
    const titleSplit = SplitText.create('#wr-title', { type: 'words,chars' });
    gsap.from(titleSplit.chars, { autoAlpha: 0, y: 30, stagger: M(0.025), duration: M(0.7), ease: 'expo.out', delay: M(0.45) });
  }
  if (s.classList.contains('s-strip')) {
    // The film strip pans by itself, back and forth, so there's nothing to scroll.
    const track = $('#strip-track'), view = $('.strip-view', s);
    $$('.frame-art', track).forEach((img, k) => gsap.set(img, { rotation: k % 2 ? 1.5 : -1.5 }));
    gsap.from($$('.frame', track), { autoAlpha: 0, x: 60, stagger: M(0.06), duration: M(0.6), ease: 'expo.out' });
    const dist = Math.max(0, track.scrollWidth - view.clientWidth);
    if (dist && !REDUCED) gsap.fromTo(track, { x: 0 }, { x: -dist, duration: Math.max(4, dist / 70), ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 1 });
  }
  if (s.classList.contains('s-stats')) {
    $$('#wr-stats .n').forEach((el, k) => {
      const o = { v: 0 };
      el.dataset.counted = '1';
      el.textContent = (0).toFixed(+el.dataset.d);
      gsap.to(o, { v: () => +el.dataset.n, duration: M(1.5), delay: M(0.2 + k * 0.12), ease: 'power2.out', onUpdate: () => { el.textContent = o.v.toFixed(+el.dataset.d); } });
    });
    gsap.from('.wr-stat', { scale: 0.85, autoAlpha: 0, stagger: M(0.1), duration: M(0.6), ease: 'back.out(1.8)' });
  }
  if (s.classList.contains('s-critic')) {
    gsap.from('.critic-av', { scale: 0, rotation: -30, stagger: M(0.12), duration: M(0.7), ease: 'back.out(2)', delay: M(0.15) });
  }
  if (s.classList.contains('s-genre') && !REDUCED) {
    const g = SplitText.create('#genre-word', { type: 'chars' });
    gsap.from(g.chars, { yPercent: () => rand(-160, 160), xPercent: () => rand(-60, 60), rotation: () => rand(-50, 50), autoAlpha: 0, stagger: 0.05, duration: 1, ease: 'back.out(1.6)', delay: 0.15 });
  }
  if (s.classList.contains('s-best')) {
    gsap.fromTo('#best-poster', { scale: 0.6, rotation: -8, autoAlpha: 0 }, { scale: 1, rotation: 0, autoAlpha: 1, duration: M(0.9), ease: 'back.out(1.6)', delay: M(0.1) });
    if (!REDUCED) setTimeout(() => { if (wrappedOpen && storySlides[storyI] === s) sparkle($('#best-poster')); }, 700);
  }
  if (s.classList.contains('s-share')) {
    gsap.from('#share-card', { y: 60, rotation: 4, autoAlpha: 0, duration: M(0.9), ease: 'expo.out' });
  }
}
$('#story-next').addEventListener('click', () => { haptic(5); showSlide(storyI + 1); });
$('#story-prev').addEventListener('click', () => { haptic(5); showSlide(storyI - 1); });
$('#wrapped-close').addEventListener('click', () => closeWrapped());
$('#wrapped-done').addEventListener('click', () => closeWrapped());
(() => {
  let sx = 0, sy = 0;
  const w = $('#wrapped');
  w.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  w.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (dy > 90 && Math.abs(dx) < dy) closeWrapped();          // pull down to close
    else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) showSlide(storyI + (dx < 0 ? 1 : -1));
  });
})();

// ============================================================
//  Swipe together: when you've both said yes, it goes straight into the queue
// ============================================================
const swipeKey = (d) => d.media + ':' + d.tmdb_id;
let deckLoading = null;
async function loadDeck(force) {
  if (deckLoading) return deckLoading;
  if (state.deck && !force) { renderSwipe(); return null; }
  if (!state.deck) $('#swipe-stack').innerHTML = '<div class="scard skeleton-card"></div>';
  deckLoading = (async () => {
    try {
      if (!state.deck || !state.deck.length) {
        const pages = await Promise.all([1, 2, 3].map((page) => tmdb('trending/all/week', { page: page })));
        state.deck = pages.reduce((all, d) => all.concat(d.results || []), [])
          .filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path && !r.adult)
          .map((r) => ({ tmdb_id: r.id, media: r.media_type, title: resultTitle(r), poster: r.poster_path, year: resultYear(r), genre: resultGenre(r) }));
        if (DEMO && sb.seedDeck) sb.seedDeck(state.deck);
      }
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
    renderBadges();
  })();
  return deckLoading;
}
const swipedByMe = (d) => { const s = state.swipes[swipeKey(d)]; return !!s && s.mine !== null && s.mine !== undefined; };
const myDeck = () => (state.deck || []).filter((d) => !swipedByMe(d) && !onList(d.title, d.tmdb_id, d.media));
let sessionMatches = 0;
function renderSwipe() {
  const stack = $('#swipe-stack');
  if (!state.deck) return;
  const left = myDeck();
  $('#swipe-yes').disabled = $('#swipe-no').disabled = !left.length;
  if (!left.length) {
    stack.innerHTML = '<div class="swipe-done"><div class="big">' + (state.deck.length ? 'You\'re all caught up' : 'Couldn\'t load this week\'s list') + '</div><div>'
      + (sessionMatches ? sessionMatches + ' new match' + (sessionMatches > 1 ? 'es' : '') + ' went into the queue.' : 'New titles arrive every week.') + '</div>'
      + '<button class="btn btn-ghost btn-sm" data-go-queue type="button">Go to the queue</button></div>';
    return;
  }
  const p = partnerName();
  stack.innerHTML = left.slice(0, 3).reverse().map((d) => {
    const sw = state.swipes[swipeKey(d)];
    return '<div class="scard" data-key="' + swipeKey(d) + '"><img src="' + IMG(d.poster, 'w500') + '" alt="" draggable="false">'
      + '<span class="sstamp yes">Yes</span><span class="sstamp no">Nope</span>'
      + '<div class="s-info"><div class="s-title">' + esc(d.title) + '</div><div class="s-meta">' + (d.media === 'movie' ? 'Movie' : 'TV show') + (d.year ? ' · ' + d.year : '') + (d.genre ? ' · ' + esc(d.genre) : '') + '</div>'
      + (sw && sw.partner ? '<div class="s-chips"><span class="s-chip">' + avatar(partnerEmail(), true) + esc(p) + ' already swiped</span></div>' : '') + '</div></div>';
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
    },
    onClick() { const d = state.deck.find((x) => swipeKey(x) === top.dataset.key); if (d) openDetail(deckItem(d), null); }
  });
}
// A swipe card shown on the detail page (it isn't on your list yet).
const deckItem = (d) => ({ id: 'deck-' + swipeKey(d), title: d.title, type: d.media === 'movie' ? 'Movie' : 'Show', genre: d.genre, status: 'deck',
  poster_url: IMG(d.poster, 'w342'), tmdb_id: d.tmdb_id });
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
  gsap.to(top, { x: yes ? 520 : -520, y: '+=60', rotation: yes ? 28 : -28, autoAlpha: 0, duration: M(0.45), ease: 'power2.in', onComplete: () => { renderSwipe(); renderBadges(); } });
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
    .fromTo('.match-title, .match-sub, #match-close', { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, stagger: M(0.08), duration: M(0.5) }, 0.6)
    .add(() => sparkle($('.match-posters')), 0.6);
  Sound.ding();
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
$('#swipe-yes').addEventListener('click', () => decide(true));
$('#swipe-no').addEventListener('click', () => decide(false));
$('#swipe-stack').addEventListener('click', (e) => { if (e.target.closest('[data-go-queue]')) showScreen('queue'); });
$('#match-close').addEventListener('click', hideMatch);

// ============================================================
//  Navigation
// ============================================================
function moveIndicator(name, instant) {
  const btn = $('.dock-btn[data-go="' + name + '"]');
  $$('.dock-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
  if (!btn.offsetWidth) return;
  gsap.to('#dock-ind', { left: btn.offsetLeft, width: btn.offsetWidth, duration: instant ? 0 : M(0.5), ease: 'expo.out' });
}
function showScreen(name, instant) {
  if (!SCREENS.includes(name)) name = 'queue';
  if (name === current) { if (lenis) lenis.scrollTo(0, { duration: 0.8 }); else window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  hideSugg();
  $$('.screen').forEach((s) => s.classList.toggle('is-active', s.dataset.screen === name));
  current = name;
  history.replaceState(null, '', location.pathname + location.search + '#' + name);
  wakeSilk(4500);
  moveIndicator(name, instant);
  scrollTop();
  const scr = $('#screen-' + name);
  if (name === 'tonight') { sizeDust(); if (!curtainsOpen && !revealBusy) idleReel(); }
  if (name === 'swipe') loadDeck(!!state.deck);
  if (name === 'queue' && !$('#browse').hidden) movePill('#disc-type-row', true);
  gsap.fromTo($$('.wrap > *, .stage', scr).filter((el) => !el.hidden && el.id !== 'browse'), { autoAlpha: 0, y: 18 },
    { autoAlpha: 1, y: 0, stagger: M(0.04), duration: M(0.5), ease: 'power3.out', clearProps: 'opacity,visibility,transform' });
  ScrollTrigger.refresh();
  if (state.loaded) refreshAll();
}
$('#dock').addEventListener('click', (e) => { const b = e.target.closest('.dock-btn'); if (b) { haptic(6); showScreen(b.dataset.go); } });
$('#sync').addEventListener('click', refreshAll);
$('#wordmark').addEventListener('click', () => showScreen('queue'));

function setBadge(sel, n) { const b = $(sel); b.hidden = !n; b.textContent = n > 99 ? '99+' : n; }
function renderBadges() {
  setBadge('#badge-queue', 0);
  setBadge('#badge-swipe', state.deck ? myDeck().length : 0);
  setBadge('#badge-watched', watched().filter(needsMe).length);
}
function renderAll() {
  renderQueue();
  renderPickFrom();
  if (current === 'tonight' && !curtainsOpen && !revealBusy) idleReel();
  renderWatched();
  renderBadges();
  syncDiscoverButtons();
  if (current === 'swipe' && state.deck && !$('#swipe-stack .scard.is-gone')) renderSwipe();
  syncRateSheet();
}

window.addEventListener('resize', () => { if (current) moveIndicator(current, true); movePill('#disc-type-row', true); });
window.addEventListener('focus', scheduleRefresh);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) commitPendingDelete(); // don't lose a pending delete if the app is closed
  else scheduleRefresh();
});
window.addEventListener('pagehide', commitPendingDelete);

// ---------- Cursor glow + magnetic button (desktop only) ----------
function initChrome() {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || REDUCED) return;
  const gx = gsap.quickTo('.cursor-glow', 'x', { duration: 0.6, ease: 'power3' });
  const gy = gsap.quickTo('.cursor-glow', 'y', { duration: 0.6, ease: 'power3' });
  window.addEventListener('pointermove', (e) => { gx(e.clientX); gy(e.clientY); });
  $$('.magnetic').forEach((btn) => {
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      gsap.to(btn, { x: (e.clientX - r.left - r.width / 2) * 0.18, y: (e.clientY - r.top - r.height / 2) * 0.35, duration: 0.3 });
    });
    btn.addEventListener('pointerleave', () => gsap.to(btn, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.4)' }));
  });
}

// ============================================================
//  Boot
// ============================================================
function introChrome() {
  gsap.fromTo('.app-top', { autoAlpha: 0, y: -20 }, { autoAlpha: 1, y: 0, duration: M(0.7), delay: M(0.3), ease: 'expo.out', clearProps: 'transform' });
  gsap.fromTo('.dock', { autoAlpha: 0, y: 30 }, { autoAlpha: 1, y: 0, duration: M(0.7), delay: M(0.4), ease: 'expo.out', clearProps: 'transform',
    onComplete: () => { if (current) moveIndicator(current, true); } });
}
function init() {
  initDust();
  initChrome();
  initTilt();
  bindHolo($('#queue-grid'));
  bindHolo($('#watched-grid'));
  makeSheetDraggable('#rate-sheet');
  makeSheetDraggable('#me-sheet');
  document.documentElement.classList.remove('js');
  introChrome();
  renderAll();
  const start = location.hash.slice(1);
  current = null;
  showScreen(SCREENS.includes(start) ? start : (start === 'wrapped' ? 'watched' : 'queue'), true);
  refreshAll();
}
// Signed in already (this phone remembers you)? Straight in. Otherwise, the sign-in screen.
async function boot() {
  initSilk();
  if (signedIn()) { enterApp(); return; }
  try { session = await Auth.current(); } catch (e) { console.error(e); session = null; }
  if (session) enterApp();
  else { document.documentElement.classList.remove('js'); showGate(); }
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(boot);
else boot();
