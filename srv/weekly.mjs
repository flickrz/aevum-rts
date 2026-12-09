// Aevum - weekly top players leaderboard (rolling last 7 days, Turkey time UTC+3).
// Pure node (no npm deps); loaded by server.js, tested by test/weekly-test.mjs.
//
// Only the server calls add() when it grants/signs TP (POST /mp/tp/claim): client numbers are never trusted.
// Enforces its own anti-farming guards independently of the client-held TP ledger (no overlapping/parallel
// matches, rolling hourly win cap, rolling hourly TP cap, daily Turkey-day TP cap), persisted compactly in
// one Firestore document (serverState/weekly) so restarts do not reset the guards. Bounded to MAX_PLAYERS.
export const WINDOW_DAYS = 7;
export const MAX_PLAYERS = 500;
export const TOP_LIMIT = 50;
export const CACHE_MS = 60 * 1000;
export const HOURLY_CAP_TP = 24;
export const HOURLY_WIN_CAP = 6;
export const HOURLY_CAP_MS = 3600 * 1000;
export const DAILY_CAP_TP = 60;
export const OVERLAP_GRACE_MS = 60 * 1000;
export const MID_TTL_MS = 48 * 3600 * 1000;
export const WEEKLY_DOC = 'serverState/weekly';

const SEEN_MIDS_MAX = 50000;
const FB_RE = /^[A-Za-z0-9]{1,128}$/;
const AV_RE = /^[a-z0-9-]{1,24}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const cleanName = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 20) : '');
const cleanAv = (s) => (typeof s === 'string' && AV_RE.test(s) ? s : '');

// calendar day in Turkey time (UTC+3), matching srv/stats.mjs
export const dayOf = (t) => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10);

// the Set of valid YYYY-MM-DD day keys for the rolling WINDOW_DAYS window ending at `t`
export function windowDays(t) {
  const s = new Set();
  for (let i = 0; i < WINDOW_DAYS; i++) s.add(dayOf(t - i * 86400000));
  return s;
}

// store: {doc(path) -> rawDoc|null, patch(path, fields) -> Promise} or null
export function createWeekly({
  now = () => Date.now(),
  store = null,
  log = () => {},
  hourlyCap = HOURLY_CAP_TP,
  winCap = HOURLY_WIN_CAP,
  dailyCap = DAILY_CAP_TP,
} = {}) {
  // fb -> { name, av, days: { 'YYYY-MM-DD': tp }, last, lastT0, wt: [t], ht: [[t, pts]] }
  const players = new Map();
  const seenMids = new Map();   // mid -> time (in-memory bonus dedupe, bounded)
  let midsSweptAt = 0;
  let dirty = false, loadOk = !store, loadP = null;
  let cache = null;             // { day, t, limit, out }

  function sweepMids(t) {
    if (t - midsSweptAt < 60000 && seenMids.size < SEEN_MIDS_MAX) return;
    midsSweptAt = t;
    for (const [id, at] of seenMids) if (t - at > MID_TTL_MS) seenMids.delete(id);
    while (seenMids.size >= SEEN_MIDS_MAX) {
      const first = seenMids.keys().next().value;
      if (first === undefined) break;
      seenMids.delete(first);
    }
  }

  function sumDays(days, valid) {
    let total = 0;
    for (const [d, v] of Object.entries(days)) {
      if (valid.has(d) && v > 0) total += v;
    }
    return total;
  }

  function prunePlayer(p, t) {
    p.wt = (p.wt || []).filter((x) => t - x < HOURLY_CAP_MS && t >= x).slice(-HOURLY_WIN_CAP);
    p.ht = (p.ht || []).filter((e) => t - e[0] < HOURLY_CAP_MS && t >= e[0]);
  }

  function prune(t) {
    const valid = windowDays(t);
    const totals = [];
    for (const [fb, p] of players) {
      prunePlayer(p, t);
      let total = 0;
      for (const d of Object.keys(p.days)) {
        if (!valid.has(d) || !(p.days[d] > 0)) delete p.days[d];
        else total += p.days[d];
      }
      if (total <= 0) players.delete(fb);
      else totals.push([fb, total, p.last || 0]);
    }
    if (totals.length > MAX_PLAYERS) {
      totals.sort((a, b) => (b[1] - a[1]) || (b[2] - a[2]));
      for (let i = MAX_PLAYERS; i < totals.length; i++) players.delete(totals[i][0]);
    }
  }

  function encode() {
    const t = now();
    prune(t);
    const out = {};
    for (const [fb, p] of players) {
      const rec = { n: p.name, a: p.av, d: p.days, t: Math.trunc(p.last || 0) };
      if (p.lastT0) rec.s = Math.trunc(p.lastT0);
      if (p.wt && p.wt.length) rec.w = p.wt.map((x) => Math.trunc(x));
      if (p.ht && p.ht.length) rec.h = p.ht.map((e) => [Math.trunc(e[0]), Math.trunc(e[1])]);
      out[fb] = rec;
    }
    return JSON.stringify({ v: 1, p: out });
  }

  function mergeJson(raw) {
    if (typeof raw !== 'string' || !raw) return;
    let obj;
    try { obj = JSON.parse(raw); } catch { return; }
    const map = obj && typeof obj.p === 'object' && obj.p ? obj.p : null;
    if (!map) return;
    const t = now(), valid = windowDays(t);
    for (const [fb, rec] of Object.entries(map)) {
      if (!FB_RE.test(fb) || !rec || typeof rec !== 'object' || !rec.d || typeof rec.d !== 'object') continue;
      const cur = players.get(fb) || { name: '', av: '', days: {}, last: 0, lastT0: 0, wt: [], ht: [] };
      const recLast = Math.trunc(Number(rec.t) || 0);
      const recT0 = Math.trunc(Number(rec.s) || 0);
      const recName = cleanName(rec.n);
      const recAv = cleanAv(rec.a);
      if (recName && (!cur.name || recLast >= cur.last)) cur.name = recName;
      if (recAv && (!cur.av || recLast >= cur.last)) cur.av = recAv;
      if (recLast > cur.last) cur.last = recLast;
      if (recT0 > cur.lastT0) cur.lastT0 = recT0;
      for (const [d, v] of Object.entries(rec.d)) {
        const n = Math.trunc(Number(v));
        if (DAY_RE.test(d) && valid.has(d) && n > 0 && n <= 100000) {
          const merged = Math.max(cur.days[d] | 0, n);
          cur.days[d] = Number.isFinite(dailyCap) ? Math.min(dailyCap, merged) : merged;
        }
      }
      if (Array.isArray(rec.w)) {
        const set = new Set((cur.wt || []).filter((x) => t - x < HOURLY_CAP_MS && t >= x));
        for (const x of rec.w) {
          const ts = Math.trunc(Number(x));
          if (Number.isFinite(ts) && t - ts < HOURLY_CAP_MS && t >= ts) set.add(ts);
        }
        cur.wt = [...set].sort((a, b) => a - b).slice(-HOURLY_WIN_CAP);
      }
      if (Array.isArray(rec.h)) {
        const byT = new Map();
        for (const e of cur.ht || []) {
          if (t - e[0] < HOURLY_CAP_MS && t >= e[0] && e[1] > 0) byT.set(e[0], Math.max(byT.get(e[0]) | 0, e[1]));
        }
        for (const e of rec.h) {
          if (!Array.isArray(e) || e.length < 2) continue;
          const ts = Math.trunc(Number(e[0])), pts = Math.trunc(Number(e[1]));
          if (Number.isFinite(ts) && pts > 0 && pts <= 1000 && t - ts < HOURLY_CAP_MS && t >= ts) {
            byT.set(ts, Math.max(byT.get(ts) | 0, pts));
          }
        }
        cur.ht = [...byT.entries()].sort((a, b) => a[0] - b[0]);
      }
      if (sumDays(cur.days, valid) > 0) {
        if (!cur.name) cur.name = 'Oyuncu';
        players.set(fb, cur);
      }
    }
    prune(t);
    cache = null;
  }

  function load() {
    if (!store) { loadOk = true; return Promise.resolve(true); }
    if (loadP) return loadP;
    loadP = Promise.resolve().then(() => store.doc(WEEKLY_DOC)).then((d) => {
      const s = d && d.fields && d.fields.data && d.fields.data.stringValue;
      if (s) mergeJson(s);
      loadOk = true;
      return true;
    }).catch((e) => {
      log('weekly load', e);
      return false;
    }).finally(() => { loadP = null; });
    return loadP;
  }

  // meta (from server-verified match ticket): { mid?, t0?, result? 'won'|'lost' }
  function add(ident, gained, meta = null) {
    if (!ident || typeof ident.fb !== 'string' || !FB_RE.test(ident.fb)) return false;
    const pts = Math.trunc(Number(gained));
    if (!Number.isFinite(pts) || pts <= 0) return false;
    const t = now(), d = dayOf(t);
    const mid = meta && typeof meta.mid === 'string' && meta.mid ? meta.mid : null;
    if (mid) {
      const seenAt = seenMids.get(mid);
      if (seenAt != null && t - seenAt <= MID_TTL_MS) return false;
    }
    const existing = players.get(ident.fb);
    if (existing) prunePlayer(existing, t);
    const hasT0 = !!(meta && meta.t0 != null && Number.isFinite(Number(meta.t0)));
    const t0 = hasT0 ? Math.trunc(Number(meta.t0)) : 0;
    // no parallel / overlapping matches: ticket start must not precede the last counted claim minus 60 s
    if (hasT0 && existing && existing.last > 0 && t0 < existing.last - OVERLAP_GRACE_MS) return false;
    const isWin = !!(meta && meta.result === 'won');
    const wt = existing ? existing.wt.slice() : [];
    if (isWin && Number.isFinite(winCap) && wt.length >= winCap) return false;
    let addPts = pts;
    // Turkey-day daily cap
    if (Number.isFinite(dailyCap)) {
      const dayUsed = existing ? (existing.days[d] | 0) : 0;
      const dayRem = Math.max(0, dailyCap - dayUsed);
      if (dayRem <= 0) return false;
      addPts = Math.min(addPts, dayRem);
    }
    // rolling hourly TP cap
    const ht = existing ? existing.ht.slice() : [];
    if (Number.isFinite(hourlyCap)) {
      let hourUsed = 0;
      for (const e of ht) hourUsed += e[1];
      const hourRem = Math.max(0, hourlyCap - hourUsed);
      if (hourRem <= 0) return false;
      addPts = Math.min(addPts, hourRem);
    }
    let p = existing;
    if (!p) { p = { name: 'Oyuncu', av: '', days: {}, last: 0, lastT0: 0, wt: [], ht: [] }; players.set(ident.fb, p); }
    const nm = cleanName(ident.name);
    if (nm) p.name = nm;
    const av = cleanAv(ident.av);
    if (av) p.av = av;
    p.days[d] = (p.days[d] | 0) + addPts;
    p.last = t;
    if (hasT0) p.lastT0 = t0;
    if (isWin) wt.push(t);
    p.wt = wt.slice(-HOURLY_WIN_CAP);
    ht.push([t, addPts]);
    p.ht = ht;
    if (mid) { sweepMids(t); seenMids.set(mid, t); }
    prune(t);
    dirty = true;
    cache = null;
    return true;
  }

  // refreshes display name / avatar of an already-ranked player (e.g. after rename or avatar change)
  function touch(ident) {
    if (!ident || typeof ident.fb !== 'string') return false;
    const p = players.get(ident.fb);
    if (!p) return false;
    let changed = false;
    const nm = cleanName(ident.name);
    if (nm && nm !== p.name) { p.name = nm; changed = true; }
    const av = cleanAv(ident.av);
    if (av && av !== p.av) { p.av = av; changed = true; }
    if (changed) { dirty = true; cache = null; }
    return changed;
  }

  function top(limit = TOP_LIMIT, opts = null) {
    const n = Math.max(1, Math.min(TOP_LIMIT, limit | 0));
    const withFb = !!(opts && opts.withFb);
    const fmt = (list) => (withFb
      ? list.slice(0, n).map(({ fb, name, avatar, tp }) => ({ fb, name, avatar, tp }))
      : list.slice(0, n).map(({ name, avatar, tp }) => ({ name, avatar, tp })));
    const t = now(), d = dayOf(t);
    if (cache && cache.day === d && t - cache.t >= 0 && t - cache.t < CACHE_MS && cache.limit >= n) {
      return { updated: cache.out.updated, players: fmt(cache.out.rows) };
    }
    prune(t);
    const valid = windowDays(t);
    const rows = [];
    for (const [fb, p] of players) {
      const tp = sumDays(p.days, valid);
      if (tp > 0) rows.push({ fb, name: p.name || 'Oyuncu', avatar: p.av || null, tp });
    }
    rows.sort((a, b) => (b.tp - a.tp) || a.name.localeCompare(b.name, 'tr'));
    const out = { updated: t, rows: rows.slice(0, TOP_LIMIT) };
    cache = { day: d, t, limit: TOP_LIMIT, out };
    return { updated: out.updated, players: fmt(out.rows) };
  }

  async function flush() {
    if (!store || !dirty) return false;
    // read-merge-write: always load & merge from the store first so a failed initial load or a
    // second instance during a rolling deploy never loses stored history; keep dirty if read fails
    const okRead = await load();
    if (!okRead || !loadOk) return false;
    dirty = false;
    try {
      await store.patch(WEEKLY_DOC, {
        data: { stringValue: encode() },
        at: { timestampValue: new Date(now()).toISOString() },
      });
      return true;
    } catch (e) {
      dirty = true;
      log('weekly save', e);
      return false;
    }
  }

  return { add, touch, top, load, flush, encode, mergeJson, _players: players };
}
