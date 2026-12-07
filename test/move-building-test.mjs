// Moving finished buildings (owner approved 2026-11-29): node test/move-building-test.mjs
import { readFileSync } from 'node:fs';
import { Game, CMD_METHODS, NO_MOVE, NO_ROTATE, MOVE_RANGE } from '../src/sim/game.js';
import { METHODS } from '../src/net/session.js';
import { BUILDINGS } from '../src/data.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };
const mk = () => {
  const g = new Game({ mapSize: 256, mapType: 'plains', enemies: 1, difficulty: 'easy', startRes: 'high', startAge: 1, seed: 19 });
  g.ais.length = 0;
  g.cfg.fog = 'explored';   // (the explored-spot rule has its own case below)
  for (const p of g.players) for (const k in p.res) p.res[k] = 50000;
  return g;
};
const step = (g, s, fn) => { for (let i = 0; i < s * 30; i++) { g.update(1 / 30); if (fn && fn()) return true; } return false; };
const spot = (g, type, skip = 0, from = null, ignore = null) => {
  const p = g.players[0], cx = from ? from[0] : p.startX | 0, cz = from ? from[1] : p.startZ | 0;
  for (let r = 8; r < 60; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    if (g.canPlace(type, cx + i, cz + j, 0, ignore) && skip-- <= 0) return [cx + i, cz + j];
  }
  return null;
};
const spotNear = (g, b, minR = 4, skip = 0) => {
  const hx = b.homeTx != null ? b.homeTx : b.tx, hz = b.homeTz != null ? b.homeTz : b.tz;
  for (let r = minR; r <= MOVE_RANGE; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    if (i * i + j * j > MOVE_RANGE * MOVE_RANGE) continue;
    if (g.canMoveBuildingTo(b.owner, b.id, hx + i, hz + j) && skip-- <= 0) return [hx + i, hz + j];
  }
  return null;
};

// 1) Network command plumbing
ok(CMD_METHODS.includes('cmdMoveBuilding') && METHODS.includes('cmdMoveBuilding'), 'Game and lockstep lists include cmdMoveBuilding');
{
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const m = src.match(/const NET_METHODS = \[([^\]]*)\]/);
  ok(!!m && /'cmdMoveBuilding'/.test(m[1]), 'main.js NET_METHODS includes cmdMoveBuilding');
}

// 1b) guard: no teleporting into an enemy base, into the unexplored, or while under fire
{
  const g = mk();
  const a1 = spot(g, 'barracks'); const b = g._addBuilding('barracks', 0, a1[0], a1[1], true);
  const e = g.players[1];
  const near = spot(g, 'barracks', 0, [e.startX | 0, e.startZ | 0]);
  ok(!!near && !g.canMoveBuildingTo(0, b.id, near[0], near[1]), 'cannot move next to enemy buildings');
  const far = spotNear(g, b, 5);
  b.hitT = g.time;
  ok(!!far && !g.canMoveBuildingTo(0, b.id, far[0], far[1]), 'cannot move right after being hit');
  b.hitT = g.time - 11;
  ok(!!far && g.canMoveBuildingTo(0, b.id, far[0], far[1]), 'can move again 10 s after a hit');
  g.cfg.fog = undefined;
  const dark = spot(g, 'barracks', 0, [(g.map.size / 2) | 0, 4]);
  ok(!dark || !g.canMoveBuildingTo(0, b.id, dark[0], dark[1]) || g._isExplored(0, dark[0] + 0.5, dark[1] + 0.5), 'cannot move into unexplored land');
}

// 2) Basic move: free, instant, unblocks old spot, blocks new spot, applies rotation
{
  const g = mk();
  const a1 = spot(g, 'barracks');
  const b = g._addBuilding('barracks', 0, a1[0], a1[1], true);
  const a2 = spotNear(g, b, b.size + 1);
  const resBefore = { ...g.players[0].res };
  b.hp = Math.round(b.maxHp * 0.6);
  const hpBefore = b.hp;
  g.setRally(b.id, a2[0] + 10, a2[1] + 10);
  g.train(b.id, 'spearman');
  const qLenBefore = b.queue.length;

  ok(g.canMoveBuilding(0, b.id), 'finished own barracks can move');
  ok(g.canMoveBuildingTo(0, b.id, a2[0], a2[1]), 'target spot is valid');
  const moved = g.execCommand(0, 'cmdMoveBuilding', [0, b.id, a2[0], a2[1], 3]);
  ok(moved === true, 'execCommand cmdMoveBuilding returns true');
  ok(b.tx === a2[0] && b.tz === a2[1] && b.x === a2[0] + b.size / 2 && b.z === a2[1] + b.size / 2, 'building moved to new coordinates');
  ok(b.rot === 3, 'building took requested rotation (3)');
  ok(Object.keys(resBefore).every(k => g.players[0].res[k] === resBefore[k] || k === 'food' || k === 'wood'), 'no extra move cost');
  // exact resource check on a second move without training
  const r2 = { ...g.players[0].res };
  const a3 = spotNear(g, b, b.size + 1, 10);
  ok(!!a3 && g.cmdMoveBuilding(0, b.id, a3[0], a3[1], 2) === true, 'second move succeeds');
  ok(Object.keys(r2).every(k => g.players[0].res[k] === r2[k]), 'resources unchanged by move (0 cost)');
  ok(b.hp === hpBefore, 'damaged hp preserved');
  ok(b.queue.length === qLenBefore && b.queue[0].id === 'spearman', 'training queue preserved');
  ok(b.rally && b.rally.x === a2[0] + 10 && b.rally.z === a2[1] + 10, 'rally point preserved');

  // old footprint unblocked, new footprint blocked
  const N = g.map.size;
  let oldClear = true, newSolid = true;
  for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) {
    if (g.map.blocked[(a1[1] + j) * N + (a1[0] + i)] !== 0 || g.buildingAt(a1[0] + i, a1[1] + j)) oldClear = false;
    if (g.map.blocked[(a3[1] + j) * N + (a3[0] + i)] !== 1 || g.buildingAt(a3[0] + i, a3[1] + j) !== b) newSolid = false;
  }
  ok(oldClear, 'old footprint completely unblocked and cleared from _bAt');
  ok(newSolid, 'new footprint blocked and registered in _bAt');

  // training queue continues and spawns unit
  const uBefore = g.units.length;
  step(g, 30, () => g.units.length > uBefore);
  ok(g.units.length > uBefore, 'queued unit finished training after move');
}

// 3) Overlapping own footprint + same-spot rotate
{
  const g = mk();
  const a = spot(g, 'house');
  const h = g._addBuilding('house', 0, a[0], a[1], true);
  // try shifting 1 tile in any direction where non-self tiles are free
  let shifted = false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (g.canMoveBuildingTo(0, h.id, a[0] + dx, a[1] + dz)) {
      ok(g.cmdMoveBuilding(0, h.id, a[0] + dx, a[1] + dz, 1) === true, 'can move overlapping own footprint by 1 tile');
      ok(h.tx === a[0] + dx && h.tz === a[1] + dz && h.rot === 1, 'overlapping move updated position and rot');
      shifted = true;
      break;
    }
  }
  ok(shifted, 'found an overlapping 1-tile shift');
  const ox = h.tx, oz = h.tz;
  ok(g.cmdMoveBuilding(0, h.id, ox, oz, 2) === true && h.rot === 2, 'moving to same tile with new rot rotates in place');
}

// 4) Research and garrison preserved; garrisoned villagers follow TC and exit at new location
{
  const g = mk();
  const tc = g.buildingsOf(0).find(b => b.type === 'towncenter');
  const bs = g._addBuilding('blacksmith', 0, ...spot(g, 'blacksmith'), true);
  ok(g.research(bs.id, 'forging') === true, 'started research in blacksmith');
  const bsTo = spotNear(g, bs, 5);
  ok(!!bsTo && g.cmdMoveBuilding(0, bs.id, bsTo[0], bsTo[1]) === true, 'moved blacksmith while researching');
  ok(bs.queue.length === 1 && bs.queue[0].kind === 'tech' && bs.queue[0].id === 'forging', 'research queue preserved');

  const tcTo = spotNear(g, tc, 5);
  // garrison villagers via town bell
  g.cmdTownBell(0);
  step(g, 20, () => (tc.garrison || []).length >= 3);
  const gCount = (tc.garrison || []).length;
  ok(gCount >= 3, 'villagers garrisoned in TC (' + gCount + ')');
  ok(!!tcTo && g.cmdMoveBuilding(0, tc.id, tcTo[0], tcTo[1]) === false, 'a TC with villagers inside cannot move (no carrying a garrison across the map)');
  ok(tc.garrison.length === gCount, 'TC kept all garrisoned villagers');
  g.cmdTownBell(0); // ungarrison
  ok(tc.garrison.length === 0, 'ungarrisoned all villagers');
  ok(g.cmdMoveBuilding(0, tc.id, tcTo[0], tcTo[1]) === true, 'empty TC moves');
  const nearNew = g.unitsOf(0).filter(u => u.type === 'villager' && Math.hypot(u.x - tc.x, u.z - tc.z) < tc.size + 4);
  ok(nearNew.length >= gCount, 'exited villagers placed next to NEW TC spot');
}

// 5) Units standing on the new footprint are pushed out
{
  const g = mk();
  const a1 = spot(g, 'house');
  const h = g._addBuilding('house', 0, a1[0], a1[1], true);
  const a2 = spotNear(g, h, 5);
  const v = g.unitsOf(0).find(u => u.type === 'villager');
  v.x = a2[0] + h.size / 2;
  v.z = a2[1] + h.size / 2;
  ok(g.cmdMoveBuilding(0, h.id, a2[0], a2[1]) === true, 'moved house onto villager position');
  const inside = (v.x | 0) >= h.tx && (v.x | 0) < h.tx + h.size && (v.z | 0) >= h.tz && (v.z | 0) < h.tz + h.size;
  ok(!inside, 'villager was pushed out of new footprint');
}

// 6) Guards & exclusions (owner, unfinished, NO_MOVE, invalid spots, hostile args)
{
  const g = mk();
  const enemyTc = g.buildingsOf(1).find(b => b.type === 'towncenter');
  const free = spot(g, 'towncenter', 15);
  ok(g.execCommand(0, 'cmdMoveBuilding', [1, enemyTc.id, free[0], free[1]]) === false, 'cannot move enemy building (forged owner ignored)');
  const fndId = g.placeBuilding(0, 'house', ...spot(g, 'house'));
  const freeH = spot(g, 'house', 25);
  ok(!g.canMoveBuilding(0, fndId) && g.cmdMoveBuilding(0, fndId, freeH[0], freeH[1]) === false, 'cannot move unfinished foundation');

  for (const t of ['wall', 'gate', 'rail', 'tower', 'castle']) {
    ok(NO_MOVE.has(t), 'NO_MOVE excludes ' + t);
    const b = g._addBuilding(t, 0, ...spot(g, t), true);
    const to = spot(g, t, 15);
    ok(!g.canMoveBuilding(0, b.id) && g.cmdMoveBuilding(0, b.id, to[0], to[1]) === false, 'refuses moving ' + t);
  }
  const fm = g._addBuilding('farm', 0, ...spot(g, 'farm'), true);
  const fmTo = spotNear(g, fm, 5);
  ok(NO_ROTATE.has('farm') && !!fmTo && g.cmdMoveBuilding(0, fm.id, fmTo[0], fmTo[1], 2) === true && fm.rot === 0, 'non-rotatable farm moves and keeps rot 0');

  // invalid coordinates / occupied target
  const h = g._addBuilding('house', 0, ...spot(g, 'house'), true);
  ok(g.execCommand(0, 'cmdMoveBuilding', [0, h.id, NaN, 10]) === false, 'NaN coords refused');
  ok(g.execCommand(0, 'cmdMoveBuilding', [0, h.id, -5, -5]) === false, 'out-of-bounds coords refused');
  ok(g.execCommand(0, 'cmdMoveBuilding', [0, h.id, fm.tx, fm.tz]) === false, 'occupied target refused');
}

// 7) Determinism & save/load
{
  const run = () => {
    const g = mk();
    const a1 = spot(g, 'archery');
    const b = g._addBuilding('archery', 0, a1[0], a1[1], true);
    const a2 = spotNear(g, b, 5);
    g.execCommand(0, 'cmdMoveBuilding', JSON.parse(JSON.stringify([0, b.id, a2[0], a2[1], 7])));
    step(g, 8);
    return { g, id: b.id, to: a2 };
  };
  const A = run(), B = run();
  ok(A.g.hash() === B.g.hash(), 'two runs with cmdMoveBuilding produce identical hash');
  ok(A.g.getEntity(A.id).rot === 3, 'execCommand clamped rot 7 -> 3');
  const s = JSON.stringify(A.g.serialize());
  const L = Game.deserialize(s); L.ais.length = 0;
  const lb = L.getEntity(A.id);
  ok(lb && lb.tx === A.to[0] && lb.tz === A.to[1] && lb.rot === 3, 'save/load keeps moved position and rot');
  ok(L.hash() === A.g.hash(), 'loaded hash matches');
  step(A.g, 15); step(L, 15);
  ok(L.hash() === A.g.hash(), 'loaded and original stay in sync');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
