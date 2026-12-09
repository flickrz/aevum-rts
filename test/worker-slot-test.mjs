// Worker places on a pasture / farm (player report 2026-11-23: "villagers sent to the pen and called back on the way
// still count as its workers"). Only villagers really there make food and count as workers (b.wk); a cancelled
// assignment (stop, a new order, death) frees its place at once. node test/worker-slot-test.mjs
import { Game } from '../src/sim/game.js';

const fails = [];
const ok = (c, m) => { if (!c) { fails.push(m); console.log('  FAIL', m); } else console.log('  ok ', m); return !!c; };
const step = (g, sec) => { for (let i = 0, n = Math.round(sec * 30); i < n; i++) g.update(1 / 30); };

// player 0 alone with a finished `type` building and `n` villagers `dist` tiles away; the start villagers stay idle
function setup(type, n, dist) {
  const g = new Game({ mapSize: 128, enemies: 1, difficulty: 'easy', seed: 11 }); g.ais.length = 0;
  const p = g.players[0];
  let spot = null;
  for (let r = 8; r < 40 && !spot; r++) for (let dz = -r; dz <= r && !spot; dz++) for (let dx = -r; dx <= r; dx++) { const tx = Math.floor(p.startX) + dx, tz = Math.floor(p.startZ) + dz; if (g.canPlace(type, tx, tz, 0)) { spot = [tx, tz]; break; } }
  const b = g._addBuilding(type, 0, spot[0], spot[1], true); g._complete(b);
  g.cmdStop(g.unitsOf(0).map(u => u.id));
  const vs = []; for (let i = 0; i < n; i++) { const f = g._freeNear(b.x + dist, b.z + dist, 0); vs.push(g._addUnit('villager', 0, f.x, f.z)); }
  return { g, p, b, vs, ids: vs.map(v => v.id) };
}

console.log('pasture: called back on the way');
{
  const base = setup('pasture', 4, 30); const f0 = base.p.res.food; step(base.g, 31); const idle = base.p.res.food - f0;
  const { g, p, b, ids } = setup('pasture', 4, 30);
  const f1 = p.res.food;
  g.cmdGather(ids, b.id); step(g, 1);
  ok((b.wk | 0) === 0, 'walking herders are not working yet (wk ' + b.wk + ')');
  g.cmdMove(ids, b.x + 20, b.z - 20); step(g, 30);
  ok(p.res.food - f1 === idle, 'after the recall only the idle flock gives food (' + (p.res.food - f1) + ' vs ' + idle + ')');
  ok((b.wk | 0) === 0, 'no workers counted after the recall');
}

console.log('pasture: herders working, then stopped');
{
  const { g, b, ids } = setup('pasture', 3, 5);
  g.cmdGather(ids, b.id); step(g, 20);
  ok(b.wk === 3, 'three herders working (wk ' + b.wk + ')');
  g.cmdStop(ids.slice(0, 2)); step(g, 1 / 30);
  ok(b.wk === 1, 'stop frees their places at once (wk ' + b.wk + ')');
}

console.log('farm: plots freed when the farmer leaves or dies');
{
  const { g, b, vs, ids } = setup('farm', 3, 4);
  g.cmdGather(ids, b.id); step(g, 20);
  const w = b.farm.w;
  ok(w.filter(Boolean).length === 3 && b.wk === 3, 'three farmers on plots (w ' + w.join(',') + ', wk ' + b.wk + ')');
  const tree = g.resourceNear(b.x, b.z, 40, 'tree');
  g.cmdGather([ids[0]], tree.id); g._kill(vs[1], null); step(g, 1 / 30);
  ok(!w.includes(ids[0]) && !w.includes(ids[1]) && w.includes(ids[2]), 'reassigned and dead farmers lose their plots at once (w ' + w.join(',') + ')');
  ok(b.wk === 1, 'one farmer left working (wk ' + b.wk + ')');
  g.cmdStop([ids[2]]); step(g, 1 / 30);
  ok(w.every(x => !x) && (b.wk | 0) === 0, 'stopped: every plot free, no workers');
}

console.log('farm: called back on the way');
{
  const { g, p, b, ids } = setup('farm', 4, 30);
  const f1 = p.res.food;
  g.cmdGather(ids, b.id); step(g, 1); g.cmdStop(ids); step(g, 30);
  ok(p.res.food === f1 && b.farm.w.every(x => !x) && (b.wk | 0) === 0, 'no food, no plots, no workers');
}

console.log('rally flag and overflow on full mine / tree obey explored + radius limit');
{
  // 1) dark map: unseen second gold mine within 16 tiles must NOT be redirected to; once explored it IS redirected to
  const g = new Game({ mapSize: 128, enemies: 1, difficulty: 'easy', seed: 43, sandbox: true, fog: 'dark' }); g.ais.length = 0;
  const tc = g.buildingsOf(0).find(b => b.type === 'towncenter');
  g.cmdStop(g.unitsOf(0).map(u => u.id));
  const gold = g.resourceNear(tc.x, tc.z, 30, 'gold');
  const dep1 = g._depOf(gold);
  // find the nearest other gold deposit (seed 43 has one ~14.8 tiles away, initially unexplored)
  let gold2 = null, bd2 = 1e9;
  for (const e of g.entities.values()) {
    if (e.kind !== 'resource' || e.type !== 'gold' || e.dead || g._depOf(e) === dep1) continue;
    const d = Math.hypot(e.x - gold.x, e.z - gold.z); if (d < bd2) { bd2 = d; gold2 = e; }
  }
  ok(gold2 && bd2 <= 16 && !g._isExplored(0, gold2.x, gold2.z), `second gold deposit is nearby (${bd2.toFixed(1)} tiles) and unexplored`);
  const vils = g.unitsOf(0).filter(u => u.type === 'villager');
  g.cmdGather(vils.slice(0, 8).map(u => u.id), gold.id);
  step(g, 1);
  ok(g.mineLoad(dep1, 0) === 8, 'gold deposit filled to 8');
  // overflow villager ordered to full gold must NOT walk to the unseen second mine
  g.cmdGather([vils[8].id], gold.id);
  step(g, 1);
  ok(!vils[8].order || vils[8].order.type !== 'gather', 'overflow villager does not redirect to an unseen gold mine');
  // rally on full gold must NOT redirect to the unseen second mine
  g.setRally(tc.id, gold.x, gold.z, gold.id);
  const beforeUnseen = new Set(g.unitsOf(0).map(u => u.id));
  ok(g.train(tc.id, 'villager'), 'train villager with rally on full gold (second mine unseen)');
  step(g, 20);
  const nvU = g.unitsOf(0).find(u => u.type === 'villager' && !beforeUnseen.has(u.id));
  ok(nvU && (!nvU.order || nvU.order.type !== 'gather'), 'rally on full gold does not send new villager to unseen mine');

  // reveal gold2 via team vision -> now both overflow and rally redirect to nearby explored gold2
  const tv0 = g._tv.get(g.teamOf(0));
  tv0[(gold2.z | 0) * g.map.size + (gold2.x | 0)] = 1;
  ok(g._isExplored(0, gold2.x, gold2.z), 'second gold deposit is now explored');
  const beforeSeen = new Set(g.unitsOf(0).map(u => u.id));
  ok(g.train(tc.id, 'villager'), 'train villager with rally on full gold (second mine explored & nearby)');
  step(g, 20);
  const nv = g.unitsOf(0).find(u => u.type === 'villager' && !beforeSeen.has(u.id));
  const nt = nv && nv.order && g.getEntity(nv.order.targetId);
  ok(nv && nv.order && nv.order.type === 'gather' && nt && nt.type === 'gold' && g._depOf(nt) !== dep1, 'full mine rally -> new villager gathers nearby explored gold deposit');

  // 2) explored map: far second gold deposit (> 16 tiles) must NOT be redirected to
  const gFar = new Game({ mapSize: 128, enemies: 1, difficulty: 'easy', seed: 11, sandbox: true, fog: 'explored' }); gFar.ais.length = 0;
  const tcF = gFar.buildingsOf(0).find(b => b.type === 'towncenter');
  gFar.cmdStop(gFar.unitsOf(0).map(u => u.id));
  const gf1 = gFar.resourceNear(tcF.x, tcF.z, 30, 'gold'), depF1 = gFar._depOf(gf1);
  const vF = gFar.unitsOf(0).filter(u => u.type === 'villager');
  gFar.cmdGather(vF.slice(0, 8).map(u => u.id), gf1.id);
  step(gFar, 1);
  gFar.cmdGather([vF[8].id], gf1.id);
  step(gFar, 1);
  ok(!vF[8].order || vF[8].order.type !== 'gather', 'overflow villager does not redirect to a far (>16 tile) explored gold mine');

  // 3) full tree rally still redirects to an adjacent explored tree
  const tree = g.resourceNear(tc.x, tc.z, 30, 'tree');
  g.cmdGather(vils.slice(9, 12).map(u => u.id), tree.id);
  step(g, 0.2);
  g.setRally(tc.id, tree.x, tree.z, tree.id);
  const before2 = new Set(g.unitsOf(0).map(u => u.id));
  ok(g.train(tc.id, 'villager'), 'train villager with rally on full tree');
  step(g, 20);
  const nv2 = g.unitsOf(0).find(u => u.type === 'villager' && !before2.has(u.id));
  const nt2 = nv2 && nv2.order && g.getEntity(nv2.order.targetId);
  ok(nv2 && nv2.order && nv2.order.type === 'gather' && nt2 && nt2.type === 'tree' && nt2.id !== tree.id, 'full tree rally -> new villager gathers another nearby explored tree');
}

console.log('pasture: full capacity refuse, redirect, and warning');
{
  const { g, b, vs, ids } = setup('pasture', 9, 15);
  const notes = [];
  g.events.on('notify', (n) => { if (n && n.text && n.text.includes('ağıl')) notes.push(n); });
  // send 6 villagers -> fills pasture, no warning
  ok(g.cmdGather(ids.slice(0, 6), b.id) === true, 'first 6 villagers accepted at pasture');
  ok(notes.length === 0, 'no warning at 6 workers');
  // send 2 more to full pasture (no other pasture nearby) -> refused, do not walk there, warn emitted
  ok(g.cmdGather(ids.slice(6, 8), b.id) === false, 'overflow villagers refused when pasture full and none nearby');
  ok(!vs[6].order && !vs[7].order, 'refused villagers do not get gather order to walk to full pasture');
  ok(notes.length === 1 && notes[0].type === 'warn' && notes[0].text.includes('6'), 'full pasture warning emitted');
  step(g, 2);
  ok(!vs[6].order && Math.hypot(vs[6].x - b.x, vs[6].z - b.z) > 10, 'refused villager stays away instead of walking to full pasture');
  // re-ordering existing workers on the same full pasture still works without false warning
  step(g, 7);
  ok(g.cmdGather(ids.slice(0, 4), b.id) === true && notes.length === 1, 're-clicking full pasture with its own workers gives no false warning');
  // add a second nearby pasture within 16 tiles -> overflow redirects there with info notice
  let spot2 = null;
  for (let r = 8; r <= 15 && !spot2; r++) for (let dz = -r; dz <= r && !spot2; dz++) for (let dx = -r; dx <= r && !spot2; dx++) {
    const tx = b.tx + dx, tz = b.tz + dz;
    if (Math.hypot(dx, dz) <= 15 && g.canPlace('pasture', tx, tz, 0)) spot2 = [tx, tz];
  }
  ok(!!spot2, 'found spot for second nearby pasture');
  const b2 = g._addBuilding('pasture', 0, spot2[0], spot2[1], true); g._complete(b2);
  ok(g.cmdGather(ids.slice(6, 9), b.id) === true, 'overflow villagers accepted via redirect to second pasture');
  ok(vs[6].order?.targetId === b2.id && vs[7].order?.targetId === b2.id && vs[8].order?.targetId === b2.id, 'overflow villagers redirected to nearby open pasture');
  ok(notes.length === 2 && notes[1].type === 'info', 'redirect info warning emitted');
}

console.log('determinism');
{
  const run = () => { const { g, b, ids } = setup('pasture', 4, 12); g.cmdGather(ids, b.id); step(g, 6); g.cmdMove(ids.slice(0, 2), b.x - 10, b.z); step(g, 10); return g.hash(); };
  ok(run() === run(), 'same hash on two runs');
}

if (fails.length) { console.log('\n' + fails.length + ' FAILED'); process.exit(1); }
console.log('\nall ok');
