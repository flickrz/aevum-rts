// Aevum - multiplayer skill rating (Elo) and ranked leaderboard.
// Pure node (no npm deps); loaded by server.js, unit- and integration-tested by test/rank-test.mjs.
//
// Rules:
// - Only human-only multiplayer matches count (any AI opponent or AI teammate makes a match unranked).
// - Elo starts at 1000; K = 32 for an account's first 30 rated matches, then 20.
// - Team matches use each team's average rating; every player of a team gets that team's score diff applied with their K.
// - Free-for-all with 3+ teams uses pairwise Elo (losing teams tie each other at 0.5), deltas summed and divided by (teams - 1).
// - Deltas are rounded to integers; rating never drops below 0.
// - Anti-abuse (all server-side; any failure makes the whole match unranked, nothing changes):
//   * placement: an account gives and gets rank only after 10 finished human MP matches and >= 3 days since profile creation.
//   * two opponents sharing the same browser id (aevum.vid) or IP during the match -> unranked (in memory only; never stored).
//   * at most 2 rated matches per day (Turkey time UTC+3) between the same two accounts as opponents.
//   * matches shorter than 5 minutes do not count; a player who left a match their side lost counts as a loss.
// - Persisted in Firestore `ranks/{fb}` via SA_STORE.doc / patch / query / remove with an in-memory cache (memory-only without SA).
//   Players can never write `ranks/{fb}`.
import { nameKey } from './identity.mjs';

export const START_RATING = 1000;
export const K_NEW = 32;
export const K_ESTABLISHED = 20;
export const K_NEW_MATCHES = 30;
export const PLACEMENT_MATCHES = 10;
export const PLACEMENT_AGE_MS = 3 * 24 * 3600 * 1000;
export const DAILY_PAIR_CAP = 2;
export const RANK_MIN_MS = 5 * 60 * 1000;
export const TOP_LIMIT = 50;
export const CACHE_MS = 60 * 1000;
export const RANKS_COL = 'ranks';
// ensure(fb) when the store could not be read (unlike null: no doc / not a valid account)
export const READ_FAILED = Symbol('rank read failed');

const FB_RE = /^[A-Za-z0-9]{1,128}$/;
const AV_RE = /^[a-z0-9-]{1,24}$/;
const cleanName = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 20) : '');
const cleanAv = (s) => (typeof s === 'string' && AV_RE.test(s) ? s : '');

// calendar day in Turkey time (UTC+3), matching srv/weekly.mjs and srv/stats.mjs
export const dayOf = (t) => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10);

export const TIERS = [
  { id: 'bronz', name: 'Bronz', min: 0, max: 1099 },
  { id: 'gumus', name: 'Gümüş', min: 1100, max: 1249 },
  { id: 'altin', name: 'Altın', min: 1250, max: 1399 },
  { id: 'elmas', name: 'Elmas', min: 1400, max: 1599 },
  { id: 'efsane', name: 'Efsane', min: 1600, max: Infinity },
];

export function tierOf(r) {
  const v = Math.max(0, Math.floor(Number(r) || 0));
  if (v < 1100) return 'bronz';
  if (v < 1250) return 'gumus';
  if (v < 1400) return 'altin';
  if (v < 1600) return 'elmas';
  return 'efsane';
}

export const kFactor = (n) => ((n | 0) < K_NEW_MATCHES ? K_NEW : K_ESTABLISHED);
export const expectedScore = (rA, rB) => 1 / (1 + Math.pow(10, (rB - rA) / 400));
export const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

// teams: [{ key, players: [{ fb, r, n }] }], winnerKey: string
// -> Map(fb -> { fb, oldR, newR, delta, won })
export function computeDeltas(teams, winnerKey) {
  const out = new Map();
  if (!Array.isArray(teams) || teams.length < 2) return out;
  const avgs = teams.map((tm) => {
    const ps = tm.players || [];
    if (!ps.length) return START_RATING;
    let sum = 0;
    for (const p of ps) sum += Math.max(0, Number(p.r) || 0);
    return sum / ps.length;
  });
  const m = teams.length;
  for (let i = 0; i < m; i++) {
    const tm = teams[i];
    const isWin = tm.key === winnerKey;
    let diffSum = 0;
    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      const otherWin = teams[j].key === winnerKey;
      const actual = isWin ? 1 : (otherWin ? 0 : 0.5);
      diffSum += actual - expectedScore(avgs[i], avgs[j]);
    }
    const avgDiff = diffSum / (m - 1);
    for (const p of tm.players || []) {
      const oldR = Math.max(0, Math.round(Number(p.r) || 0));
      const rawDelta = Math.round(kFactor(p.n | 0) * avgDiff);
      const newR = Math.max(0, oldR + rawDelta);
      out.set(p.fb, { fb: p.fb, oldR, newR, delta: newR - oldR, won: isWin });
    }
  }
  return out;
}

// Firestore REST field decode/encode for ranks/{fb}
function numField(f, k, def = 0) {
  const v = f && f[k];
  if (!v) return def;
  if (v.integerValue != null) return Math.trunc(Number(v.integerValue)) || 0;
  if (v.doubleValue != null) return Math.trunc(Number(v.doubleValue)) || 0;
  return def;
}
function strField(f, k) {
  const v = f && f[k];
  return v && typeof v.stringValue === 'string' ? v.stringValue : '';
}
function docIdOf(d) {
  const n = d && typeof d.name === 'string' ? d.name : '';
  const i = n.lastIndexOf('/');
  return i >= 0 ? n.slice(i + 1) : '';
}
function decodeRankDoc(d) {
  if (!d || !d.fields) return null;
  const f = d.fields;
  const r = Math.max(0, numField(f, 'r', START_RATING));
  const n = Math.max(0, numField(f, 'n', 0));
  const w = Math.max(0, numField(f, 'w', 0));
  const l = Math.max(0, numField(f, 'l', 0));
  const mp = Math.max(n, numField(f, 'mp', 0));
  const cr = Math.max(0, numField(f, 'cr', 0));
  const at = Math.max(0, numField(f, 'at', 0));
  const name = cleanName(strField(f, 'name')) || 'Oyuncu';
  const av = cleanAv(strField(f, 'av'));
  return { r, n, w, l, mp, cr, at, name, av, pd: decodePairDay(f.pd) };
}
// pd: the rated matches of one Turkey-time day against each opponent ({day, m: {opponentFb: count}}), so the daily
// pair cap survives a restart (only that day's counts are used)
const PD_MAX = 64;
function decodePairDay(v) {
  const f = v && v.mapValue && v.mapValue.fields;
  const day = f && f.day && typeof f.day.stringValue === 'string' ? f.day.stringValue : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const mf = (f.m && f.m.mapValue && f.m.mapValue.fields) || {};
  const m = {};
  let k = 0;
  for (const opp of Object.keys(mf)) {
    if (k >= PD_MAX || !FB_RE.test(opp)) continue;
    const c = numField(mf, opp, 0);
    if (c > 0) { m[opp] = Math.min(c, 1000); k++; }
  }
  return { day, m };
}
function encodeRankFields(rec) {
  return {
    r: { integerValue: String(Math.max(0, Math.trunc(rec.r))) },
    n: { integerValue: String(Math.max(0, Math.trunc(rec.n))) },
    w: { integerValue: String(Math.max(0, Math.trunc(rec.w))) },
    l: { integerValue: String(Math.max(0, Math.trunc(rec.l))) },
    mp: { integerValue: String(Math.max(0, Math.trunc(rec.mp))) },
    cr: { integerValue: String(Math.max(0, Math.trunc(rec.cr || 0))) },
    at: { integerValue: String(Math.max(0, Math.trunc(rec.at || 0))) },
    name: { stringValue: cleanName(rec.name) || 'Oyuncu' },
    av: { stringValue: cleanAv(rec.av) },
    ...(rec.pd && rec.pd.day ? { pd: { mapValue: { fields: {
      day: { stringValue: rec.pd.day },
      m: { mapValue: { fields: Object.fromEntries(Object.entries(rec.pd.m || {}).slice(0, PD_MAX).map(([opp, c]) => [opp, { integerValue: String(Math.max(0, Math.trunc(c))) }])) } },
    } } } } : {}),
  };
}

function setsIntersect(a, b) {
  if (!a || !b || !a.size || !b.size) return false;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (x && big.has(x)) return true;
  return false;
}

// store: {query(col, opts), doc(path), patch(path, fields), remove(path)} | null
export function createRanks({
  store = null,
  now = () => Date.now(),
  log = () => {},
  isBanned = () => false,
  rankMinMs = RANK_MIN_MS,
  placementMatches = PLACEMENT_MATCHES,
  placementAgeMs = PLACEMENT_AGE_MS,
  dailyPairCap = DAILY_PAIR_CAP,
} = {}) {
  // fb -> { r, n, w, l, mp, cr, at, name, av }
  const players = new Map();
  // day ('YYYY-MM-DD') -> Map(pairKey -> count)
  const pairDays = new Map();
  let topCache = null; // { t, out }
  let loadP = null;
  // (Firestore read quota) once the whole collection was read, an account missing from memory has no doc: no read
  let loaded = !store;

  function invalidateCache() { topCache = null; }

  function emptyRec(name = '', av = '', cr = 0) {
    return { r: START_RATING, n: 0, w: 0, l: 0, mp: 0, cr: cr > 0 ? Math.trunc(cr) : 0, at: 0, name: cleanName(name) || 'Oyuncu', av: cleanAv(av) };
  }

  function ageOk(cr, t) {
    if (placementAgeMs <= 0) return true;
    return cr > 0 && t - cr >= placementAgeMs;
  }

  function isPlaced(rec, t, fallbackCr = 0) {
    if (!rec) return false;
    const cr = rec.cr > 0 ? rec.cr : (fallbackCr > 0 ? Math.trunc(fallbackCr) : 0);
    return (rec.mp | 0) >= placementMatches && ageOk(cr, t);
  }

  function prunePairs(today) {
    for (const d of pairDays.keys()) if (d !== today) pairDays.delete(d);
  }

  function getPairCount(today, a, b) {
    const m = pairDays.get(today);
    return m ? (m.get(pairKey(a, b)) | 0) : 0;
  }

  function incPairCount(today, a, b) {
    prunePairs(today);
    let m = pairDays.get(today);
    if (!m) { m = new Map(); pairDays.set(today, m); }
    const k = pairKey(a, b);
    m.set(k, (m.get(k) | 0) + 1);
    // (saved with both records of the rated match)
    for (const [x, y] of [[a, b], [b, a]]) {
      const rec = players.get(x);
      if (!rec) continue;
      if (!rec.pd || rec.pd.day !== today) rec.pd = { day: today, m: {} };
      if (rec.pd.m[y] != null || Object.keys(rec.pd.m).length < PD_MAX) rec.pd.m[y] = m.get(k);
    }
  }

  // a loaded record's pair counts of today go back into the daily cap (the larger of the two docs' counts)
  function notePairDay(fb, rec) {
    if (!rec || !rec.pd) return;
    const today = dayOf(now());
    if (rec.pd.day !== today) { rec.pd = null; return; }
    prunePairs(today);
    let m = pairDays.get(today);
    if (!m) { m = new Map(); pairDays.set(today, m); }
    for (const [opp, c] of Object.entries(rec.pd.m)) {
      const k = pairKey(fb, opp);
      if ((m.get(k) | 0) < c) m.set(k, c);
    }
  }

  function load() {
    if (!store || typeof store.query !== 'function') { loaded = true; return Promise.resolve(true); }
    if (loaded) return Promise.resolve(true);
    if (loadP) return loadP;
    loadP = Promise.resolve().then(() => store.query(RANKS_COL, { allDescendants: false })).then((docs) => {
      for (const d of Array.isArray(docs) ? docs : []) {
        const fb = docIdOf(d);
        if (!FB_RE.test(fb)) continue;
        const rec = decodeRankDoc(d);
        if (!rec) continue;
        notePairDay(fb, rec);
        const cur = players.get(fb);
        if (!cur || rec.at > cur.at || rec.n > cur.n || rec.mp > cur.mp) players.set(fb, rec);
      }
      topCache = null;
      loaded = true;
      return true;
    }).catch((e) => {
      log('ranks load', e);
      return false;
    }).finally(() => { loadP = null; });
    return loadP;
  }

  async function ensure(fb) {
    if (!FB_RE.test(String(fb || ''))) return null;
    if (players.has(fb)) return players.get(fb);
    if (loaded || !store || typeof store.doc !== 'function') return null;
    try {
      const d = await store.doc(RANKS_COL + '/' + fb);
      const rec = decodeRankDoc(d);
      if (rec) {
        notePairDay(fb, rec);
        const cur = players.get(fb);
        if (!cur || rec.at > cur.at || rec.n > cur.n || rec.mp > cur.mp) {
          players.set(fb, rec);
          topCache = null;
        }
        return players.get(fb);
      }
      return null;
    } catch (e) {
      // a failed read is not 'no doc': a settle must not take it for a new account and overwrite the stored rating
      log('ranks read', e);
      return READ_FAILED;
    }
  }

  // the writes of one account run one after another (a save never lands after a reset's delete, see reset). A save
  // writes the record as it is when its turn comes; a record that is gone by then (reset) is not written.
  const writing = new Map();   // fb -> promise of the account's last queued write (never rejects)
  function queueWrite(fb, fn) {
    const p = (writing.get(fb) || Promise.resolve()).then(fn);
    const tail = p.then(() => {}, () => {});
    writing.set(fb, tail);
    tail.then(() => { if (writing.get(fb) === tail) writing.delete(fb); });
    return p;
  }
  function save(fb) {
    if (!store || typeof store.patch !== 'function') return Promise.resolve(true);
    if (!players.get(fb)) return Promise.resolve(false);
    return queueWrite(fb, async () => {
      const rec = players.get(fb);
      if (!rec) return false;
      try {
        await store.patch(RANKS_COL + '/' + fb, encodeRankFields(rec));
        return true;
      } catch (e) {
        log('ranks save', e);
        return false;
      }
    });
  }

  function summaryOfRec(rec, crInput, t) {
    const mp = rec ? (rec.mp | 0) : 0;
    const r = rec ? (rec.r | 0) : START_RATING;
    const n = rec ? (rec.n | 0) : 0;
    const w = rec ? (rec.w | 0) : 0;
    const l = rec ? (rec.l | 0) : 0;
    const cr = (rec && rec.cr > 0) ? rec.cr : (Number.isFinite(Number(crInput)) && Number(crInput) > 0 ? Math.trunc(Number(crInput)) : 0);
    const okAge = ageOk(cr, t);
    const placed = mp >= placementMatches && okAge;
    const daysLeft = okAge ? 0 : (cr > 0 ? Math.max(1, Math.ceil((placementAgeMs - Math.max(0, t - cr)) / 86400000)) : Math.ceil(placementAgeMs / 86400000));
    return {
      r,
      n,
      w,
      l,
      mp,
      mpNeed: placementMatches,
      placed,
      tier: placed ? tierOf(r) : null,
      ageOk: okAge,
      daysLeft,
    };
  }

  function summary(fb, cr = 0) {
    const rec = FB_RE.test(String(fb || '')) ? players.get(fb) || null : null;
    return summaryOfRec(rec, cr, now());
  }

  function tierFor(fb) {
    if (!FB_RE.test(String(fb || '')) || isBanned(fb)) return null;
    const rec = players.get(fb);
    if (!isPlaced(rec, now())) return null;
    return tierOf(rec.r);
  }

  function ratingFor(fb) {
    if (!FB_RE.test(String(fb || '')) || isBanned(fb)) return null;
    const rec = players.get(fb);
    if (!isPlaced(rec, now())) return null;
    return rec.r | 0;
  }

  // refreshes name / avatar / created time on an already-tracked account (does not create a Firestore doc by itself)
  function touch(ident) {
    if (!ident || !FB_RE.test(String(ident.fb || ''))) return false;
    const rec = players.get(ident.fb);
    if (!rec) return false;
    let changed = false;
    const nm = cleanName(ident.name);
    if (nm && nm !== rec.name) { rec.name = nm; changed = true; }
    const av = cleanAv(ident.av);
    if (av && av !== rec.av) { rec.av = av; changed = true; }
    const cr = Number.isFinite(Number(ident.cr)) && Number(ident.cr) > 0 ? Math.trunc(Number(ident.cr)) : 0;
    if (cr > 0 && (!rec.cr || cr > rec.cr)) {
      // never move cr earlier via a client value; keep earliest verified cr once stored
      if (!rec.cr) { rec.cr = cr; changed = true; }
    }
    if (changed) {
      topCache = null;
      save(ident.fb);
    }
    return changed;
  }

  // Settle a finished multiplayer match once.
  // match: {
  //   t0: ms epoch start (the server's time of the match start),
  //   t: ms epoch settle (optional, defaults to now()); the match ends at its first report (see below),
  //   hasAi: bool,
  //   conflict: bool,
  //   holders: Map(fb -> teamKey string),
  //   holderInfo: Map(fb -> { name, av, cr }),
  //   reports: Map(fb -> { result: 'won'|'lost', t }),
  //   ips: Map(fb -> Set(ip)),
  //   vids: Map(fb -> Set(vid)),
  //   inRoom: Set(fb) (accounts in the relay room, or out of it for less than the relay's leave time),
  //   waited: bool (true if MP_WAIT_MS elapsed since first win report),
  // }
  // -> Promise<{ rated, placement?, reason, final?, changes: Map(fb -> per-player summary + delta) | null }>
  //    final === false: no verdict yet (nothing changed); the caller must not keep it and may settle again later
  async function settleMatch(match) {
    const unranked = (reason) => ({ rated: false, placement: false, reason, changes: null });
    const notYet = (reason) => ({ rated: false, placement: false, reason, changes: null, final: false });
    if (!match || !match.holders || !(match.holders instanceof Map) || match.holders.size < 2) {
      return unranked('Yeterli insan oyuncu yok.');
    }
    const t = match.t != null ? match.t : now();
    // the match's length: from its start (t0, when the relay saw the host's start) to its end, which is the first
    // report of a player (the first win report with 3+ teams, where a beaten player reports while the others play
    // on), not the time of the claim that settles it: a winner cannot hold back his claim to pass the 5 minutes
    let end = t;
    const nTeams = new Set(match.holders.values()).size;
    for (const [fb, rep] of match.reports || []) {
      if (!rep || !match.holders.has(fb) || !Number.isFinite(rep.t)) continue;
      if (nTeams > 2 && rep.result !== 'won') continue;
      if (rep.t < end) end = rep.t;
    }
    if (match.t0 == null || end - match.t0 < rankMinMs) {
      return unranked('Maç 5 dakikadan kısa sürdü: dereceli sayılmaz.');
    }
    if (match.hasAi) {
      return unranked('Yapay zekâ içeren maçlar dereceli sayılmaz.');
    }
    if (match.conflict) {
      return unranked('Oyuncuların bildirdiği sonuçlar çelişiyor.');
    }

    // Group holders by start team
    const teamMap = new Map(); // teamKey -> [fb]
    for (const [fb, tk] of match.holders) {
      if (!FB_RE.test(fb)) return unranked('Geçersiz oyuncu.');
      let arr = teamMap.get(tk);
      if (!arr) { arr = []; teamMap.set(tk, arr); }
      arr.push(fb);
    }
    if (teamMap.size < 2) {
      return unranked('En az iki farklı insan takım gerekli.');
    }

    // Check report consistency
    const reports = match.reports || new Map();
    const winTeams = new Set();
    const lossTeams = new Set();
    let aLoss = false;
    for (const [fb, rep] of reports) {
      if (!match.holders.has(fb) || !rep) continue;
      const tk = match.holders.get(fb);
      if (rep.result === 'won') winTeams.add(tk);
      else if (rep.result === 'lost') { lossTeams.add(tk); aLoss = true; }
      else return unranked('Geçersiz sonuç.');
    }
    if (winTeams.size !== 1) {
      return unranked('Sonuç doğrulanamadı.');
    }
    const winnerKey = [...winTeams][0];
    if (lossTeams.has(winnerKey)) {
      return unranked('Oyuncuların bildirdiği sonuçlar çelişiyor.');
    }

    // Check missing reports vs leavers
    const missing = [];
    for (const fb of match.holders.keys()) {
      if (!reports.has(fb)) missing.push(fb);
    }
    if (missing.length) {
      // not final: a later report, or the missing player leaving the room, settles the match again
      if (!match.waited) return notYet('Diğer oyuncuların sonucu bekleniyor.');
      const inRoom = match.inRoom || new Set();
      // If nobody on any losing side reported a loss, every missing opponent must have left the room
      // (a non-reporting opponent still sitting in the room means missing report, not a leaver). Such an opponent is
      // not counted as a loss while he is there: the server cannot tell a loser who holds back his report from a
      // player whose game still runs (a false early win claim), so the match waits until he reports or leaves.
      if (!aLoss) {
        const oppStillInRoom = missing.some((fb) => match.holders.get(fb) !== winnerKey && inRoom.has(fb));
        if (oppStillInRoom) return notYet('Eksik maç bildirimi: dereceli sayılmaz.');
      }
    }

    // Check same IP / same browser vid between any two opponents (in memory only)
    const ips = match.ips || new Map();
    const vids = match.vids || new Map();
    const allFbs = [...match.holders.keys()];
    for (let i = 0; i < allFbs.length; i++) {
      for (let j = i + 1; j < allFbs.length; j++) {
        const a = allFbs[i], b = allFbs[j];
        if (match.holders.get(a) === match.holders.get(b)) continue; // teammates allowed
        if (setsIntersect(ips.get(a), ips.get(b))) {
          return unranked('Aynı ağdaki rakipler arasında dereceli sayılmaz.');
        }
        if (setsIntersect(vids.get(a), vids.get(b))) {
          return unranked('Aynı cihazdaki rakipler arasında dereceli sayılmaz.');
        }
      }
    }

    // Ensure every holder's rank record is loaded from store (if any). A read that failed: no verdict now (not
    // final, the match is settled again later), never a fresh 1000 record saved over the real one
    const got = await Promise.all(allFbs.map((fb) => ensure(fb)));
    if (got.includes(READ_FAILED)) return notYet('Sunucu hatası.');

    // Build / refresh records in memory (without mutating ratings yet)
    const info = match.holderInfo || new Map();
    const recs = new Map();
    for (const fb of allFbs) {
      const hi = info.get(fb) || {};
      let rec = players.get(fb);
      if (!rec) {
        rec = emptyRec(hi.name, hi.av, hi.cr);
        players.set(fb, rec);
      } else {
        const nm = cleanName(hi.name); if (nm) rec.name = nm;
        const av = cleanAv(hi.av); if (av) rec.av = av;
        if (!rec.cr && Number.isFinite(Number(hi.cr)) && Number(hi.cr) > 0) rec.cr = Math.trunc(Number(hi.cr));
      }
      recs.set(fb, rec);
    }

    // Placement check: ALL players must already be placed (>= 10 finished MP matches AND >= 3 days old)
    const allPlaced = allFbs.every((fb) => isPlaced(recs.get(fb), t, (info.get(fb) || {}).cr));
    if (!allPlaced) {
      // Unranked for everyone (no rating/w/l/n changes), but count this finished human MP match toward placement
      const changes = new Map();
      for (const fb of allFbs) {
        const rec = recs.get(fb);
        rec.mp = (rec.mp | 0) + 1;
        rec.at = t;
        changes.set(fb, Object.assign(summaryOfRec(rec, (info.get(fb) || {}).cr, t), { delta: 0, rated: false, placement: true }));
      }
      topCache = null;
      await Promise.all(allFbs.map((fb) => save(fb)));
      return { rated: false, placement: true, reason: 'Yerleştirme maçı: rank puanı değişmedi.', changes };
    }

    // Daily pair cap (Turkey time): at most 2 rated matches/day between the same two accounts as opponents
    const today = dayOf(t);
    prunePairs(today);
    for (let i = 0; i < allFbs.length; i++) {
      for (let j = i + 1; j < allFbs.length; j++) {
        const a = allFbs[i], b = allFbs[j];
        if (match.holders.get(a) === match.holders.get(b)) continue;
        if (getPairCount(today, a, b) >= dailyPairCap) {
          return unranked('Aynı rakiple günde en fazla ' + dailyPairCap + ' dereceli maç sayılır.');
        }
      }
    }

    // Compute Elo deltas
    const teams = [];
    for (const [tk, fbs] of teamMap) {
      teams.push({
        key: tk,
        players: fbs.map((fb) => {
          const rec = recs.get(fb);
          return { fb, r: rec.r, n: rec.n };
        }),
      });
    }
    const deltas = computeDeltas(teams, winnerKey);
    const changes = new Map();
    for (const fb of allFbs) {
      const rec = recs.get(fb);
      const d = deltas.get(fb);
      if (!d) continue;
      rec.r = d.newR;
      rec.n = (rec.n | 0) + 1;
      if (d.won) rec.w = (rec.w | 0) + 1;
      else rec.l = (rec.l | 0) + 1;
      rec.mp = Math.max(rec.mp | 0, placementMatches) + 1;
      rec.at = t;
      changes.set(fb, Object.assign(summaryOfRec(rec, rec.cr, t), { oldR: d.oldR, delta: d.delta, won: d.won, rated: true, placement: false }));
    }

    // Record opponent pairs for today's daily cap
    for (let i = 0; i < allFbs.length; i++) {
      for (let j = i + 1; j < allFbs.length; j++) {
        const a = allFbs[i], b = allFbs[j];
        if (match.holders.get(a) === match.holders.get(b)) continue;
        incPairCount(today, a, b);
      }
    }

    topCache = null;
    await Promise.all(allFbs.map((fb) => save(fb)));
    return { rated: true, placement: false, reason: '', changes };
  }

  // Public leaderboard: top 50 placed, non-banned accounts, sorted by rating desc.
  // Never exposes fb/uid/email by default; signed-in requests may opt in to fb via { withFb: true } to open profiles.
  function top(limit = TOP_LIMIT, opts = null) {
    const n = Math.max(1, Math.min(TOP_LIMIT, limit | 0));
    const withFb = !!(opts && opts.withFb);
    const fmt = (list) => (withFb
      ? list.slice(0, n).map(({ fb, name, avatar, r, tier, w, l }) => ({ fb, name, avatar, r, tier, w, l }))
      : list.slice(0, n).map(({ name, avatar, r, tier, w, l }) => ({ name, avatar, r, tier, w, l })));
    const t = now();
    if (topCache && t - topCache.t >= 0 && t - topCache.t < CACHE_MS && topCache.limit >= n) {
      return { updated: topCache.out.updated, players: fmt(topCache.out.rows) };
    }
    const rows = [];
    for (const [fb, rec] of players) {
      if (isBanned(fb)) continue;
      if (!isPlaced(rec, t)) continue;
      rows.push({
        fb,
        name: rec.name || 'Oyuncu',
        avatar: rec.av || null,
        r: rec.r | 0,
        tier: tierOf(rec.r),
        w: rec.w | 0,
        l: rec.l | 0,
      });
    }
    rows.sort((a, b) => (b.r - a.r) || (b.w - a.w) || a.name.localeCompare(b.name, 'tr'));
    const out = { updated: t, rows: rows.slice(0, TOP_LIMIT) };
    topCache = { t, limit: TOP_LIMIT, out };
    return { updated: out.updated, players: fmt(out.rows) };
  }

  function findByName(name) {
    const target = nameKey(String(name || ''));
    if (!target) return null;
    for (const [fb, rec] of players) {
      if (rec && rec.name && nameKey(rec.name) === target) return fb;
    }
    return null;
  }

  // the owner's reset: the delete waits for the account's writes in flight (none lands after it); a failed delete
  // throws to the caller (the admin route answers with an error instead of 'reset')
  async function reset(fb) {
    if (!FB_RE.test(String(fb || ''))) return false;
    players.delete(fb);
    topCache = null;
    if (store && typeof store.remove === 'function') {
      await queueWrite(fb, () => store.remove(RANKS_COL + '/' + fb)).catch((e) => { log('ranks reset', e); throw e; });
    }
    return true;
  }

  return {
    load,
    ensure,
    touch,
    summary,
    tierFor,
    ratingFor,
    settleMatch,
    top,
    findByName,
    reset,
    invalidateCache,
    _players: players,
    _pairDays: pairDays,
  };
}
