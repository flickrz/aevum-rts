// Aevum - ranked skill rating (srv/ranks.mjs): Elo math, placement, the anti-abuse rules, persistence, and the relay
// endpoints that use them (server.js spawned with AEVUM_NO_AUTH=1: /mp/tp/start + /mp/tp/claim, /mp/rank/me,
// /mp/ranks, the general chat tier stamp, /mp/admin/rank-reset).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { createIdentity } from '../srv/identity.mjs';
import { createRanks, computeDeltas, tierOf, kFactor, dayOf, START_RATING, K_NEW, K_ESTABLISHED, PLACEMENT_MATCHES, PLACEMENT_AGE_MS, RANK_MIN_MS } from '../srv/ranks.mjs';

let fails = 0, passes = 0;
const ok = (c, msg) => { if (c) passes++; else { fails++; console.error('FAIL', msg); } };
const DAY = 86400000;

// ---------- Elo math ----------
{
  const team = (key, ...ps) => ({ key, players: ps.map(([fb, r, n = 0]) => ({ fb, r, n })) });
  let d = computeDeltas([team('a', ['A', 1000]), team('b', ['B', 1000])], 'a');
  ok(d.get('A').delta === 16 && d.get('B').delta === -16 && d.get('A').newR === 1016, 'elo: equal 1v1 with K=32 -> +16 / -16');
  d = computeDeltas([team('a', ['A', 1000, 30]), team('b', ['B', 1000, 30])], 'a');
  ok(d.get('A').delta === 10 && d.get('B').delta === -10, 'elo: after 30 rated matches K=20 -> +10 / -10');
  ok(kFactor(0) === K_NEW && kFactor(29) === K_NEW && kFactor(30) === K_ESTABLISHED, 'elo: K 32 for the first 30 rated matches, then 20');
  d = computeDeltas([team('a', ['A', 1200]), team('b', ['B', 1000])], 'a');
  ok(d.get('A').delta === 8 && d.get('B').delta === -8, 'elo: the favourite gains less (' + d.get('A').delta + ')');
  d = computeDeltas([team('a', ['A', 1000]), team('b', ['B', 1200])], 'a');
  ok(d.get('A').delta === 24 && d.get('B').delta === -24, 'elo: an upset gains more (' + d.get('A').delta + ')');
  // teams: the average rating per team, every member gets the team's result with its own K
  d = computeDeltas([team('a', ['A1', 1100], ['A2', 900, 40]), team('b', ['B1', 1000], ['B2', 1000])], 'a');
  ok(d.get('A1').delta === 16 && d.get('A2').delta === 10 && d.get('B1').delta === -16 && d.get('B2').delta === -16, 'elo: team averages (1000 vs 1000), per-player K');
  // free-for-all: pairwise, summed, divided by teams - 1 (the losers tie each other)
  d = computeDeltas([team('a', ['A', 1000]), team('b', ['B', 1000]), team('c', ['C', 1000])], 'a');
  ok(d.get('A').delta === 16 && d.get('B').delta === -8 && d.get('C').delta === -8, 'elo: 3-team FFA, winner +16, losers -8 each');
  d = computeDeltas([team('a', ['A', 10]), team('b', ['B', 10])], 'a');
  ok(d.get('B').newR === 0 && d.get('B').delta === -10, 'elo: the rating never goes below 0');
  ok(Number.isInteger(computeDeltas([team('a', ['A', 1013]), team('b', ['B', 977])], 'b').get('A').delta), 'elo: deltas are integers');
  ok(tierOf(1099) === 'bronz' && tierOf(1100) === 'gumus' && tierOf(1249) === 'gumus' && tierOf(1250) === 'altin' && tierOf(1399) === 'altin' && tierOf(1400) === 'elmas' && tierOf(1599) === 'elmas' && tierOf(1600) === 'efsane' && tierOf(0) === 'bronz', 'tiers: Bronz < 1100 <= Gümüş < 1250 <= Altın < 1400 <= Elmas < 1600 <= Efsane');
}

// ---------- settleMatch: placement and the anti-abuse rules ----------
{
  let clock = Date.UTC(2026, 11, 3, 9);   // 12:00 Turkey time
  const docs = new Map();
  let reads = 0;
  const store = {
    async query() { reads++; return [...docs].map(([p, fields]) => ({ name: 'projects/x/databases/(default)/documents/' + p, fields })); },
    async doc(p) { reads++; const f = docs.get(p); return f ? { name: p, fields: f } : null; },
    async patch(p, fields) { docs.set(p, Object.assign({}, docs.get(p) || {}, fields)); },
    async remove(p) { docs.delete(p); },
  };
  const banned = new Set();
  const R = createRanks({ store, now: () => clock, isBanned: (fb) => banned.has(fb) });
  await R.load();
  const old = clock - 10 * DAY;
  // a match: teams {fb: team}, the winning team's players report 'won', the others 'lost' (unless given)
  const match = (teams, winTeam, o = {}) => {
    const holders = new Map(Object.entries(teams).map(([fb, tk]) => [fb, 't' + tk]));
    const reports = new Map();
    for (const [fb, tk] of Object.entries(teams)) if (!(o.missing || []).includes(fb)) reports.set(fb, { result: (o.results && o.results[fb]) || (tk === winTeam ? 'won' : 'lost'), t: clock });
    const info = new Map(Object.keys(teams).map((fb) => [fb, { name: 'P' + fb, av: 'crown', cr: o.cr && o.cr[fb] != null ? o.cr[fb] : old }]));
    return Object.assign({ t0: clock - 10 * 60000, t: clock, hasAi: false, conflict: false, holders, holderInfo: info, reports, ips: new Map(), vids: new Map(), inRoom: new Set(Object.keys(teams)), waited: false }, o.extra || {});
  };
  // placement: 10 finished human matches -> counted, no rating change
  let res;
  for (let i = 0; i < PLACEMENT_MATCHES; i++) {
    res = await R.settleMatch(match({ A: 0, B: 1 }, 0));
    ok(!res.rated && res.placement && res.changes.get('A').delta === 0 && res.changes.get('A').r === START_RATING, 'placement match ' + (i + 1) + ': unranked, counted');
  }
  ok(res.changes.get('A').mp === PLACEMENT_MATCHES && res.changes.get('A').placed === true, 'placement: placed after ' + PLACEMENT_MATCHES + ' matches');
  ok(R.summary('A').placed && R.summary('A').tier === 'bronz', 'placement: summary placed, tier bronz');
  // account age: 10 matches but a profile younger than 3 days -> still in placement, and it makes the match unranked
  for (let i = 0; i < PLACEMENT_MATCHES; i++) await R.settleMatch(match({ C: 0, D: 1 }, 0, { cr: { C: old, D: clock - 2 * DAY } }));
  const sD = R.summary('D');
  ok(!sD.placed && sD.mp === PLACEMENT_MATCHES && sD.ageOk === false && sD.daysLeft === 1, 'placement: a profile younger than 3 days stays unplaced (' + JSON.stringify(sD) + ')');
  res = await R.settleMatch(match({ A: 0, D: 1 }, 0));
  ok(!res.rated && res.placement && R.summary('A').r === START_RATING, 'placement: a placed account vs an unplaced one -> unranked for both');
  ok(R.summary('A').mp === PLACEMENT_MATCHES + 1, 'placement: the placed account keeps counting matches');

  // a rated match
  res = await R.settleMatch(match({ A: 0, B: 1 }, 0));
  ok(res.rated && res.changes.get('A').delta === 16 && res.changes.get('B').delta === -16 && R.summary('A').r === 1016 && R.summary('B').r === 984, 'rated: A +16, B -16');
  ok(R.summary('A').n === 1 && R.summary('A').w === 1 && R.summary('B').l === 1, 'rated: n / w / l counted');
  ok(docs.get('ranks/A') && docs.get('ranks/A').r.integerValue === '1016' && docs.get('ranks/B').l.integerValue === '1', 'rated: saved to ranks/{fb}');
  // daily pair cap (Turkey time): 2 rated matches a day between the same opponents
  res = await R.settleMatch(match({ A: 0, B: 1 }, 1));
  ok(res.rated, 'pair cap: the 2nd match of the day is rated');
  const before = R.summary('A').r;
  res = await R.settleMatch(match({ A: 0, B: 1 }, 0));
  ok(!res.rated && /günde en fazla 2/.test(res.reason) && R.summary('A').r === before, 'pair cap: the 3rd match of the day is unranked (' + res.reason + ')');
  // the day's pair counts are saved with the rank docs: a restarted server (a new instance) still applies the cap
  ok(docs.get('ranks/A').pd && docs.get('ranks/A').pd.mapValue.fields.m.mapValue.fields.B.integerValue === '2', 'pair cap: saved in ranks/{fb} (pd)');
  {
    const R3 = createRanks({ store, now: () => clock });
    await R3.load();
    const x = await R3.settleMatch(match({ A: 0, B: 1 }, 0));
    ok(!x.rated && /günde en fazla 2/.test(x.reason), 'pair cap: still applied after a restart (' + x.reason + ')');
    const R4 = createRanks({ store, now: () => clock + 21 * 3600 * 1000 });
    await R4.load();
    ok(R4._pairDays.size === 0, 'pair cap: the counts of another day are not loaded');
  }
  clock += 21 * 3600 * 1000;   // 09:00 next day (Turkey time)
  ok(dayOf(clock) !== dayOf(clock - 21 * 3600 * 1000), 'pair cap: a new Turkey-time day');
  res = await R.settleMatch(match({ A: 0, B: 1 }, 0));
  ok(res.rated, 'pair cap: rated again the next day');
  // place a third and fourth account for the rest
  for (let i = 0; i < PLACEMENT_MATCHES; i++) await R.settleMatch(match({ E: 0, F: 1 }, 0));
  const rE = () => R.summary('E').r;
  const unranked = async (m, re, label) => { const r0 = rE(), n0 = R.summary('E').mp; const x = await R.settleMatch(m); ok(!x.rated && !x.placement && re.test(x.reason) && rE() === r0 && R.summary('E').mp === n0, label + ' (' + x.reason + ')'); };
  // short match
  await unranked(match({ E: 0, F: 1 }, 0, { extra: { t0: clock - RANK_MIN_MS + 1000 } }), /5 dakikadan kısa/, 'short: under 5 minutes -> unranked');
  // the end is the first report, not the claim that settles: a 2-minute win claimed at minute 10 is short
  {
    const m = match({ E: 0, F: 1 }, 0);
    m.reports.get('F').t = m.t0 + 2 * 60000;
    await unranked(m, /5 dakikadan kısa/, 'short: measured to the first report (the loser reported at minute 2)');
    // 3+ teams: a beaten player's early loss is not the end of the match (only the first win report is)
    const m3 = match({ E: 0, F: 1, A: 2 }, 0);
    m3.reports.get('A').t = m3.t0 + 60000;
    m3.hasAi = true;   // (the next check after the length: nothing is rated here)
    const x3 = await R.settleMatch(m3);
    ok(/Yapay/.test(x3.reason),'short: with 3 teams an early loss report does not end the match (' + x3.reason + ')');
  }
  // AI in the match
  await unranked(match({ E: 0, F: 1 }, 0, { extra: { hasAi: true } }), /Yapay zekâ/, 'ai: a match with AI -> unranked');
  // same IP / same browser id between opponents
  await unranked(match({ E: 0, F: 1 }, 0, { extra: { ips: new Map([['E', new Set(['1.2.3.4'])], ['F', new Set(['9.9.9.9', '1.2.3.4'])]]) } }), /Aynı ağ/, 'ip: opponents on the same IP -> unranked');
  await unranked(match({ E: 0, F: 1 }, 0, { extra: { vids: new Map([['E', new Set(['vidAAAA'])], ['F', new Set(['vidAAAA'])]]) } }), /Aynı cihaz/, 'vid: opponents with the same browser id -> unranked');
  // conflicting reports
  await unranked(match({ E: 0, F: 1 }, 0, { extra: { conflict: true } }), /çelişiyor/, 'reports: a conflict flag -> unranked');
  await unranked(match({ E: 0, F: 1 }, 0, { results: { F: 'won' } }), /doğrulanamadı/, 'reports: both sides claim the win -> unranked');
  await unranked(match({ E: 0, F: 0, A: 1 }, 0, { results: { F: 'lost' } }), /çelişiyor/, 'reports: a winner teammate reports a loss -> unranked');
  // missing reports and leavers
  await unranked(match({ E: 0, F: 1 }, 0, { missing: ['F'] }), /bekleniyor/, 'missing: not waited yet -> unranked');
  await unranked(match({ E: 0, F: 1 }, 0, { missing: ['F'], extra: { waited: true } }), /Eksik/, 'missing: the silent opponent is still in the room -> unranked');
  ok((await R.settleMatch(match({ E: 0, F: 1 }, 0, { missing: ['F'], extra: { waited: true } }))).final === false && (await R.settleMatch(match({ E: 0, F: 1 }, 0, { missing: ['F'] }))).final === false, 'missing: a missing report is no final verdict (it may be settled again)');
  ok((await R.settleMatch(match({ E: 0, F: 1 }, 0, { extra: { hasAi: true } }))).final !== false, 'final: a real unranked verdict is final');
  const fR = R.summary('F').r;
  res = await R.settleMatch(match({ E: 0, F: 1 }, 0, { missing: ['F'], extra: { t0: clock - 6 * 60000, waited: true, inRoom: new Set(['E']) } }));
  ok(res.rated && R.summary('F').r < fR && R.summary('F').l >= 1, 'leaver: an opponent who left a 6-min match without report counts as a loss');
  // teammates on one IP are fine
  res = await R.settleMatch(match({ A: 0, E: 0, B: 1, F: 1 }, 1, { extra: { ips: new Map([['A', new Set(['5.5.5.5'])], ['E', new Set(['5.5.5.5'])]]) } }));
  ok(res.rated, 'ip: teammates on the same IP are allowed');
  // the leaderboard: placed accounts only, no fb ids, banned left out
  const top = R.top();
  const names = top.players.map((p) => p.name);
  ok(names.includes('PA') && names.includes('PE') && !names.includes('PD'), 'top: placed accounts only (' + names.join(',') + ')');
  ok(top.players.every((p, i) => i === 0 || top.players[i - 1].r >= p.r) && top.players.every((p) => !('fb' in p) && Object.keys(p).sort().join() === 'avatar,l,name,r,tier,w'), 'top: sorted by rating, no fb ids');
  ok(R.tierFor('A') === tierOf(R.summary('A').r) && R.tierFor('D') === null, 'tierFor: only placed accounts have a tier');
  banned.add('A'); R.invalidateCache();
  ok(!R.top().players.some((p) => p.name === 'PA') && R.tierFor('A') === null, 'top: a banned account is not listed');
  banned.delete('A'); R.invalidateCache();
  // persistence: a new instance loads ranks/{fb}; a missing account is not read again after the load
  const R2 = createRanks({ store, now: () => clock });
  await R2.load();
  const r0 = reads;
  ok(R2.summary('A').r === R.summary('A').r && R2.summary('A').placed && R2.summary('D').mp === R.summary('D').mp && !R2.summary('D').placed, 'load: ratings and placement counts come back from the store');
  await R2.ensure('nobodyHere');
  ok(reads === r0, 'load: after the collection load, an unknown account costs no read');
  // owner reset
  ok(R.findByName('pa') === 'A', 'reset: find by name (case-insensitive)');
  await R.reset('A');
  ok(!docs.has('ranks/A') && R.summary('A').r === START_RATING && !R.summary('A').placed && !R.top().players.some((p) => p.name === 'PA'), 'reset: the rank doc is removed and the account starts over');
  ok(PLACEMENT_AGE_MS === 3 * DAY, 'placement age is 3 days');
}

// ---------- a Firestore read that fails during a settle never overwrites a stored rating ----------
{
  const clock = Date.UTC(2026, 11, 3, 9);
  const enc = (r, mp) => ({ r: { integerValue: String(r) }, n: { integerValue: '40' }, w: { integerValue: '25' }, l: { integerValue: '15' }, mp: { integerValue: String(mp) }, cr: { integerValue: String(clock - 30 * DAY) }, at: { integerValue: '1' }, name: { stringValue: 'P' }, av: { stringValue: '' } });
  const docs = new Map([['ranks/G', enc(1500, 60)], ['ranks/H', enc(1450, 60)]]);
  let down = true, patches = 0;
  const store = {
    async query() { throw new Error('firestore down'); },
    async doc(p) { if (down) throw new Error('firestore down'); const f = docs.get(p); return f ? { name: p, fields: f } : null; },
    async patch(p, fields) { patches++; docs.set(p, Object.assign({}, docs.get(p) || {}, fields)); },
    async remove(p) { docs.delete(p); },
  };
  const R = createRanks({ store, now: () => clock });
  ok((await R.load()) === false, 'read error: the collection load fails');
  const m = { t0: clock - 10 * 60000, t: clock, hasAi: false, conflict: false, holders: new Map([['G', 't0'], ['H', 't1']]), holderInfo: new Map(), reports: new Map([['G', { result: 'won', t: clock }], ['H', { result: 'lost', t: clock }]]), ips: new Map(), vids: new Map(), inRoom: new Set(['G', 'H']), waited: false };
  let x = await R.settleMatch(m);
  ok(!x.rated && x.final === false && /Sunucu hatası/.test(x.reason) && patches === 0 && docs.get('ranks/G').r.integerValue === '1500', 'read error: no verdict, nothing saved over the stored rating (' + x.reason + ')');
  down = false;
  x = await R.settleMatch(m);
  ok(x.rated && x.changes.get('G').oldR === 1500 && Number(docs.get('ranks/G').r.integerValue) > 1500 && docs.get('ranks/G').n.integerValue === '41', 'read error: settled again once the store answers, from the real ratings');
}

// ---------- owner reset: a failed delete is reported, a save in flight never brings the doc back ----------
{
  const clock = Date.UTC(2026, 11, 3, 9);
  const docs = new Map();
  let slow = null, failRemove = false;
  const store = {
    async query() { return []; },
    async doc() { return null; },
    async patch(p, fields) { if (slow) await slow; docs.set(p, Object.assign({}, docs.get(p) || {}, fields)); },
    async remove(p) { if (failRemove) throw new Error('delete failed'); docs.delete(p); },
  };
  const R = createRanks({ store, now: () => clock });
  await R.load();
  const m = (t) => ({ t0: t - 10 * 60000, t, hasAi: false, conflict: false, holders: new Map([['K', 't0'], ['L', 't1']]), holderInfo: new Map([['K', { name: 'Kaan', cr: clock - 10 * DAY }], ['L', { name: 'Lale', cr: clock - 10 * DAY }]]), reports: new Map([['K', { result: 'won', t }], ['L', { result: 'lost', t }]]), ips: new Map(), vids: new Map(), inRoom: new Set(['K', 'L']), waited: false });
  await R.settleMatch(m(clock));
  ok(docs.has('ranks/K'), 'reset: the doc exists');
  failRemove = true;
  let threw = false;
  try { await R.reset('K'); } catch { threw = true; }
  ok(threw && docs.has('ranks/K'), 'reset: a failed delete throws (not a silent ok)');
  failRemove = false;
  // a save that is still on its way when the owner resets: the delete waits for it, the doc stays gone
  let release; slow = new Promise((r) => { release = r; });
  const settling = R.settleMatch(m(clock + 1000));
  await new Promise((r) => setTimeout(r, 20));
  const resetting = R.reset('L');
  await new Promise((r) => setTimeout(r, 20));
  release(); slow = null;
  await settling; await resetting;
  ok(!docs.has('ranks/L') && R.summary('L').mp === 0, 'reset: a save in flight does not bring the reset doc back');
}

// ---------- match groups (srv/identity.mjs): a ranked match's players come from the host's start, not from requests ----------
{
  let clock = Date.UTC(2026, 11, 3, 9);
  const ID = createIdentity({ keys: [Buffer.from('rank-test-key-0123456789')], noAuth: true, now: () => clock, tpMinMs: 0, mpWaitMs: 1000 });
  const who = (fb) => ({ fb, name: 'N' + fb, av: 'crown', cr: clock - 10 * DAY });
  const slots = new Map([['fA', 1], ['fB', 2]]);
  const ctx = (extra) => Object.assign({ room: 'R1', humans: ['fA', 'fB', 'fX'], slots, startKey: 7, startedAt: clock }, extra || {});
  ID.matchStart(who('fA'), { mode: 'mp', room: 'R1', team: 5 }, ctx());
  const mtB = ID.matchStart(who('fB'), { mode: 'mp', room: 'R1', team: 1 }, ctx()).mt;
  // an alt in the same room names A's team: it is not a player of this start
  const mtX = ID.matchStart(who('fX'), { mode: 'mp', room: 'R1', team: 1 }, ctx()).mt;
  const g = ID.groupByRoom('R1');
  const teams = ID.groupTeams(g);
  ok(g.strict && teams.size === 2 && teams.get('fA') === 't1' && teams.get('fB') === 't2' && !teams.has('fX'), 'strict group: holders and teams come from the start slots (' + JSON.stringify([...teams]) + ')');
  clock += 60000;
  const cx = ID.matchClaim(who('fX'), { mt: mtX, result: 'won', ledger: '' });
  ok(!cx.gained && !g.reports.has('fX') && !g.conflict, 'strict group: an account outside the slots cannot report (no conflict, no TP)');
  ID.matchClaim(who('fB'), { mt: mtB, result: 'won', ledger: '' });
  ok(g.reports.get('fB').result === 'won' && !g.conflict, 'strict group: a player of the start reports');
  // the same start always finds the same group; a new start makes a new one
  ID.matchStart(who('fA'), { mode: 'mp', room: 'R1' }, ctx());
  ok(ID.groupByRoom('R1') === g, 'strict group: the same start -> the same group (even after reports)');
  ID.matchStart(who('fA'), { mode: 'mp', room: 'R1' }, ctx({ startKey: 8 }));
  ok(ID.groupByRoom('R1') !== g && ID.groupByRoom('R1').strict, 'strict group: a new start -> a new group');
  // a claim under the 5-minute TP limit gives no TP, but its report is kept: the match is known to be short
  const ID2 = createIdentity({ keys: [Buffer.from('rank-test-key-0123456789')], noAuth: true, now: () => clock, mpWaitMs: 1000 });
  const ctx2 = { room: 'R2', humans: ['fA', 'fB'], slots, startKey: 9, startedAt: clock };
  ID2.matchStart(who('fA'), { mode: 'mp', room: 'R2' }, ctx2);
  const mtB2 = ID2.matchStart(who('fB'), { mode: 'mp', room: 'R2' }, ctx2).mt;
  clock += 2 * 60000;
  const cs = ID2.matchClaim(who('fB'), { mt: mtB2, result: 'lost', ledger: '' });
  const g2 = ID2.groupByRoom('R2');
  ok(!cs.gained && /kısa/.test(cs.reason) && g2.reports.get('fB') && g2.reports.get('fB').t === clock && cs._mp && cs._mp.gid === g2.id, 'short claim: no TP, but the report is kept for the rank (' + cs.reason + ')');
  ok(g2.startedAt === clock - 2 * 60000, 'strict group: the start time is the relay\'s');
}

// ---------- the relay endpoints ----------
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- every reason a settle gives has an English text (the client shows it, src/main.js) ----------
{
  const src = fs.readFileSync(path.join(ROOT, 'srv', 'ranks.mjs'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'i18n.js'), 'utf8');
  const EN = (await import('../src/i18n/en-misc.js')).default;
  const reasons = [...src.matchAll(/(?:unranked|notYet)\('([^']+)'\)|reason: '([^']+)'/g)].map((m) => m[1] || m[2]);
  const missing = reasons.filter((s) => EN[s] == null);
  ok(reasons.length >= 15 && !missing.length, 'i18n: every settle reason has an English text (' + reasons.length + ' reasons, missing: ' + missing.join(' | ') + ')');
  ok(/Aynı rakiple günde en fazla \(\\d\+\) dereceli maç sayılır/.test(i18nSrc) && EN['Aynı rakiple günde en fazla {0} dereceli maç sayılır.'], 'i18n: the pair-cap text (with its number) is translated (SRV_RX)');
}
function startServer(port, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(port), AEVUM_SECRET: '', AEVUM_SA: '' }, env), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const to = setTimeout(() => reject(new Error('server did not start: ' + out)), 8000);
    p.stdout.on('data', (d) => { out += d; if (out.includes('calisiyor')) { clearTimeout(to); resolve(p); } });
    p.stderr.on('data', (d) => { out += d; });
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LEAVE_MS = 1200, LEAVE_WAIT = 1600;   // the relay's leave time in this test (AEVUM_RANK_LEAVE_MS), and a bit more   // how long the test waits for the relay to settle a match after a player left
{
  const port = 6200 + Math.floor(Math.random() * 300);
  const base = 'http://127.0.0.1:' + port;
  const srv = await startServer(port, { AEVUM_NO_AUTH: '1', AEVUM_TP_MIN_MS: '0', AEVUM_RANK_MIN_MS: '0', AEVUM_MP_WAIT_MS: '400', AEVUM_RANK_LEAVE_MS: String(LEAVE_MS), AEVUM_OWNERS: 'fbA' });
  const open = [];
  try {
    const created = Date.now() - 5 * DAY;
    const auth = async (fb, uid, name, cr = created) => (await (await fetch(base + '/mp/auth', { method: 'POST', body: JSON.stringify({ dev: { fb, uid, name, av: 'crown', created: cr } }) })).json());
    const A = await auth('fbA', 'a'.repeat(32), 'Ali');
    const B = await auth('fbB', 'b'.repeat(32), 'Banu');
    const C = await auth('fbC', 'c'.repeat(32), 'Cem');
    const D = await auth('fbD', 'd'.repeat(32), 'Deniz');
    ok(A.rank && A.rank.placed === false && A.rank.mp === 0 && A.rank.mpNeed === PLACEMENT_MATCHES, '/mp/auth: carries the rank summary (placement 0/10)');
    // a relay connection held open (SSE) from a given address
    const join = (room, peer, tk, ip) => {
      const ctl = new AbortController();
      const p = fetch(base + '/mp/events?room=' + room + '&peer=' + peer + '&tk=' + encodeURIComponent(tk), { signal: ctl.signal, headers: { 'X-Forwarded-For': ip } })
        .then((r) => r.body && r.body.getReader().read()).catch(() => {});   // (the stream stays open until close())
      const c = { close: () => { try { ctl.abort(); } catch { /* ignore */ } }, p };
      open.push(c); return c;
    };
    const post = (p, tk, body, ip = '10.0.0.250') => fetch(base + p, { method: 'POST', headers: Object.assign({ 'X-Forwarded-For': ip }, tk ? { 'X-Aevum-Ticket': tk } : {}), body: JSON.stringify(body) });
    const tp = async (p, who, body) => (await post(p, who.t.ticket, body, who.ip)).json();
    const P = (t, ip, peer) => ({ t, ip, peer });
    const pa = P(A, '10.0.0.1', 'pa'), pb = P(B, '10.0.0.2', 'pb'), pc = P(C, '10.0.0.9', 'pc'), pd = P(D, '10.0.0.9', 'pd');
    const send = (room, peer, who, data) => fetch(base + '/mp/send?room=' + room + '&peer=' + peer, { method: 'POST', headers: { 'X-Aevum-Ticket': who.t.ticket, 'X-Forwarded-For': who.ip }, body: JSON.stringify({ topic: 'lobby', data }) });
    // the host (the first player) starts a match: its slots name the players and their teams (the relay rates only those)
    let seedN = 100;
    const startMatch = (room, players, extraSlots = []) => send(room, players[0][0].peer, players[0][0], { k: 'start', start: { seed: ++seedN, settings: {}, slots: players.map(([w, team]) => ({ kind: 'human', peer: w.peer, team })).concat(extraSlots) } });
    // one match: the host starts it, everyone asks for a ticket, then the given results are claimed in order -> the claim replies by fb
    const play = async (room, players, results, opts = {}) => {
      if (!opts.noStart) await startMatch(room, players, opts.extraSlots);
      const mts = new Map();
      for (const [who, team] of players) mts.set(who, (await tp('/mp/tp/start', who, Object.assign({ mode: 'mp', room, team }, opts.ai ? { ai: true } : {}))).mt);
      const out = new Map();
      for (const [who, result] of results) out.set(who.t.ident.fb, await tp('/mp/tp/claim', who, { mt: mts.get(who), result, ledger: '' }));
      return out;
    };
    const me = async (who) => (await fetch(base + '/mp/rank/me', { headers: { 'X-Aevum-Ticket': who.t.ticket } })).json();
    let jA = join('RK1', 'pa', A.ticket, pa.ip); await wait(150);
    let jB = join('RK1', 'pb', B.ticket, pb.ip);
    await wait(300);
    // placement: 10 human matches
    let r;
    for (let i = 0; i < PLACEMENT_MATCHES; i++) r = await play('RK1', [[pa, 0], [pb, 1]], [[pb, 'lost'], [pa, 'won']]);
    const ra = r.get('fbA').rank;
    ok(ra && ra.placement === true && ra.rated === false && ra.mp === PLACEMENT_MATCHES && ra.placed === true, 'relay: 10 placement matches, then placed (' + JSON.stringify(ra) + ')');
    // a rated match: the winner's claim settles it, the loser sees it in /mp/rank/me
    r = await play('RK1', [[pa, 0], [pb, 1]], [[pb, 'lost'], [pa, 'won']]);
    ok(r.get('fbA').rank && r.get('fbA').rank.rated && r.get('fbA').rank.delta === 16 && r.get('fbA').rank.r === 1016, 'relay: a rated win +16 (' + JSON.stringify(r.get('fbA').rank) + ')');
    const mb = await me(pb);
    ok(mb.r === 984 && mb.l === 1 && mb.placed && mb.tier === 'bronz', '/mp/rank/me: the loser 984, bronz');
    ok((await fetch(base + '/mp/rank/me')).status === 401, '/mp/rank/me: needs a ticket');
    // the silent loser: B starts, stays in the room and never reports. A's win waits; the 'missing report' verdict is
    // not final, so once B leaves the room the relay settles the match itself: A's win is rated, B gets the loss
    await startMatch('RK1', [[pa, 0], [pb, 1]]);
    const mtA = (await tp('/mp/tp/start', pa, { mode: 'mp', room: 'RK1', team: 0 })).mt;
    await tp('/mp/tp/start', pb, { mode: 'mp', room: 'RK1', team: 1 });
    let c1 = await tp('/mp/tp/claim', pa, { mt: mtA, result: 'won', ledger: '' });
    ok(c1.pending === true, 'relay silent loser: the win waits for the missing report');
    await wait(500);
    c1 = await tp('/mp/tp/claim', pa, { mt: mtA, result: 'won', ledger: '' });
    ok(c1.rank && !c1.rank.rated && c1.rank.pending === true && c1.rank.retryIn > 0 && /Eksik/.test(c1.rank.reason) && (await me(pb)).l === 1, 'relay silent loser: still in the room -> interim pending verdict (' + JSON.stringify(c1.rank) + ')');
    c1 = await tp('/mp/tp/claim', pa, { mt: mtA, result: 'won', ledger: '' });
    ok(c1.reason && c1.rank && c1.rank.pending === true && /Eksik/.test(c1.rank.reason), 'relay silent loser: a claim again asks again (the verdict was not kept)');
    // a short disconnect (reload, network blip) is no leave: B drops, A claims at once, B comes back in time
    jB.close(); await wait(200);
    c1 = await tp('/mp/tp/claim', pa, { mt: mtA, result: 'won', ledger: '' });
    ok(c1.rank && !c1.rank.rated && c1.rank.pending === true && (await me(pb)).l === 1, 'relay blip: an opponent gone for a moment is not a leaver (' + (c1.rank && c1.rank.reason) + ')');
    jB = join('RK1', 'pb', B.ticket, pb.ip); await wait(LEAVE_WAIT);
    ok((await me(pb)).l === 1 && (await me(pa)).w === 1, 'relay blip: back in time -> still no verdict after the leave time');
    jB.close(); await wait(LEAVE_WAIT);
    const mbl = await me(pb), mal = await me(pa);
    ok(mbl.l === 2 && mal.r > 1016 && mal.w === 2, 'relay silent loser: once he left, the relay rates the match, the leaver loses (' + JSON.stringify([mal, mbl]) + ')');
    c1 = await tp('/mp/tp/claim', pa, { mt: mtA, result: 'won', ledger: '' });
    ok(c1.rank && c1.rank.rated && !c1.rank.pending && c1.rank.r === mal.r && c1.rank.delta > 0, 'relay silent loser: follow-up claim gets the final rated verdict (' + JSON.stringify(c1.rank) + ')');
    jB = join('RK1', 'pb2', B.ticket, pb.ip); pb.peer = 'pb2'; await wait(300);
    // the daily pair cap: a 3rd rated match today is unranked
    const rBefore = (await me(pa)).r;
    r = await play('RK1', [[pa, 0], [pb, 1]], [[pb, 'lost'], [pa, 'won']]);
    ok(r.get('fbA').rank && !r.get('fbA').rank.rated && /günde en fazla/.test(r.get('fbA').rank.reason) && (await me(pa)).r === rBefore, 'relay: the 3rd match of the day between two accounts is unranked (' + (r.get('fbA').rank && r.get('fbA').rank.reason) + ')');
    // mismatching reports: both claim the win
    r = await play('RK1', [[pa, 0], [pb, 1]], [[pa, 'won'], [pb, 'won']]);
    ok(r.get('fbB').rank && !r.get('fbB').rank.rated && /çelişiyor/.test(r.get('fbB').rank.reason), 'relay: conflicting reports -> unranked (' + (r.get('fbB').rank && r.get('fbB').rank.reason) + ')');
    // AI: the host's lobby start with an AI slot, and the client's ai flag
    r = await play('RK1', [[pa, 0], [pb, 1]], [[pb, 'lost'], [pa, 'won']], { extraSlots: [{ kind: 'ai', team: 1, name: 'AI' }] });
    ok(r.get('fbA').rank && !r.get('fbA').rank.rated && /Yapay zekâ/.test(r.get('fbA').rank.reason), 'relay: an AI slot in the started lobby -> unranked');
    r = await play('RK1', [[pa, 0], [pb, 1]], [[pb, 'lost'], [pa, 'won']], { ai: true });
    ok(r.get('fbA').rank && /Yapay zekâ/.test(r.get('fbA').rank.reason), 'relay: the client ai flag -> unranked');
    // same address: two opponents on one IP
    join('RK2', 'pc', C.ticket, pc.ip); await wait(150); join('RK2', 'pd', D.ticket, pd.ip); await wait(300);
    r = await play('RK2', [[pc, 0], [pd, 1]], [[pd, 'lost'], [pc, 'won']]);
    ok(r.get('fbC').rank && !r.get('fbC').rank.rated && !r.get('fbC').rank.placement && /Aynı ağ/.test(r.get('fbC').rank.reason) && (await me(pc)).mp === 0, 'relay: opponents on the same IP -> unranked, not even a placement match (' + (r.get('fbC').rank && r.get('fbC').rank.reason) + ')');
    // same browser id (the beat's aevum.vid) for two opponents
    const C2 = P(C, '10.0.0.30', 'pc3'), D2 = P(D, '10.0.0.31', 'pd3');
    join('RK3', 'pc3', C.ticket, C2.ip); await wait(150); join('RK3', 'pd3', D.ticket, D2.ip); await wait(300);
    await fetch(base + '/mp/beat?v=sharedVid01&s=game&tk=' + encodeURIComponent(C.ticket), { headers: { 'X-Forwarded-For': C2.ip } });
    await fetch(base + '/mp/beat?v=sharedVid01&s=game&tk=' + encodeURIComponent(D.ticket), { headers: { 'X-Forwarded-For': D2.ip } });
    r = await play('RK3', [[C2, 0], [D2, 1]], [[D2, 'lost'], [C2, 'won']]);
    ok(r.get('fbC').rank && /Aynı cihaz/.test(r.get('fbC').rank.reason), 'relay: opponents with the same browser id -> unranked (' + (r.get('fbC').rank && r.get('fbC').rank.reason) + ')');
    // the general chat line carries the server-stamped tier of a placed account
    const gl = await (await post('/mp/gchat', A.ticket, { text: 'merhaba' }, pa.ip)).json();
    ok(gl.m && gl.m.rt === tierOf(gl.m.rr) && Number.isInteger(gl.m.rr), 'gchat: a placed account\'s line carries its tier (' + (gl.m && gl.m.rt) + ')');
    const gc = await (await post('/mp/gchat', C.ticket, { text: 'selam' }, pc.ip)).json();
    ok(gc.m && !('rt' in gc.m), 'gchat: an account in placement has no tier on its line');
    // the public leaderboard: no account ids
    const lbRes = await fetch(base + '/mp/ranks');
    const lbTxt = await lbRes.text(); const lb = JSON.parse(lbTxt);
    ok(lbRes.status === 200 && lb.players.length === 2 && lb.players[0].name === 'Ali' && lb.players[1].name === 'Banu' && lb.players[0].tier === 'bronz', '/mp/ranks: the placed accounts by rating');
    ok(!/fb[A-D]/.test(lbTxt) && !/"fb"|"uid"/.test(lbTxt), '/mp/ranks: no account ids in the reply');
    // authenticated leaderboard: includes fb ids so players can click to open profiles
    const lbAuthRes = await fetch(base + '/mp/ranks', { headers: { 'X-Aevum-Ticket': A.ticket } });
    const lbAuth = await lbAuthRes.json();
    ok(lbAuthRes.status === 200 && /private/.test(lbAuthRes.headers.get('cache-control') || '') && lbAuth.players[0].fb === 'fbA' && lbAuth.players[1].fb === 'fbB', '/mp/ranks with ticket includes fb ids with private cache');
    // the owner resets a rank (by name); others cannot
    ok((await post('/mp/admin/rank-reset', B.ticket, { name: 'Banu' })).status === 403, 'rank-reset: not the owner -> 403');
    ok((await post('/mp/admin/rank-reset', null, { name: 'Banu' })).status === 401, 'rank-reset: no ticket -> 401');
    ok((await post('/mp/admin/rank-reset', A.ticket, { name: 'Nobody Here' })).status === 404, 'rank-reset: an unknown name -> 404');
    const rs = await post('/mp/admin/rank-reset', A.ticket, { name: 'banu' });
    const mb2 = await me(pb);
    ok(rs.status === 200 && mb2.r === START_RATING && !mb2.placed && mb2.mp === 0, 'rank-reset: the owner resets a player by name');
    const lb2 = await (await fetch(base + '/mp/ranks')).json();
    ok(lb2.players.length === 1 && lb2.players[0].name === 'Ali', 'rank-reset: the player leaves the leaderboard');
    // a young account: matches count for placement, but no tier before 3 days
    const Y = await auth('fbY', 'e'.repeat(32), 'Yeni', Date.now() - DAY);
    ok(Y.rank && Y.rank.ageOk === false && Y.rank.daysLeft === 2, '/mp/auth: a 1-day-old account waits 2 more days (' + JSON.stringify(Y.rank) + ')');
    jA.close(); jB.close();
  } finally {
    for (const c of open) c.close();
    srv.kill();
  }
}

console.log(`rank-test: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
