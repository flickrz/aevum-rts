// Picking mines/berries with ground fallback so TC rally & gather clicks don't miss rocks: node test/mine-pick-rally-test.mjs
import { readFileSync } from 'node:fs';
import { Game } from '../src/sim/game.js';

const rSrc = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const start = rSrc.indexOf('  pick(clientX, clientY');
const end = rSrc.indexOf('\n  worldToScreen(', start);
if (start < 0 || end < 0) throw new Error('could not locate pick(clientX, clientY) in src/render/renderer.js');
const pick = new Function('return ({' + rSrc.slice(start, end) + '}).pick;')();

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };

const g = new Game({ mapSize: 128, mapType: 'plains', enemies: 1, seed: 7, fog: 'explored' });
g.ais.length = 0;
const tc = g.buildingsOf(0).find((b) => b.type === 'towncenter');
const findRes = (type) => [...g.entities.values()].find((e) => e.kind === 'resource' && e.type === type && !e.dead);
const gold = findRes('gold');
const stone = findRes('stone');
const berries = findRes('berries');
const tree = findRes('tree');
ok(!!gold && !!stone && !!berries && !!tree, 'found gold, stone, berries, and tree on map');

const makeCtx = (gx, gz, fogVal = 2) => ({
  game: g,
  camera: {},
  _ray: { setFromCamera() {} },
  _ndc: () => ({}),
  entityView: { pick: () => null }, // simulates missing the small 0.95x0.7 rock proxy by a fraction of a tile
  screenToGround: () => ({ x: gx, z: gz }),
  _fogAt: () => fogVal,
});

// 1) Clicking 0.7 tiles beside a gold mine / stone mine / berry bush still picks that resource type
const pickType = (gx, gz) => { const id = pick.call(makeCtx(gx, gz), 0, 0); const e = id != null ? g.getEntity(id) : null; return e ? e.type : null; };
ok(pickType(gold.x + 0.7, gold.z + 0.4) === 'gold', 'ground fallback picks nearby gold mine (0.8 tiles off center)');
ok(pickType(stone.x - 0.6, stone.z + 0.6) === 'stone', 'ground fallback picks nearby stone mine');
ok(pickType(berries.x + 0.5, berries.z - 0.5) === 'berries', 'ground fallback picks nearby berry bush');
ok(pickType(tree.x + 1.0, tree.z + 0.8) === 'tree', 'ground fallback still picks nearby tree within 1.4 tiles');

// 2) Unexplored fog hides the resource from ground fallback
ok(pick.call(makeCtx(gold.x + 0.3, gold.z, 0), 0, 0) === null, 'unexplored gold mine is not picked through fog');

// 3) Far open ground (> 1.2 tiles from mine) returns null so ground move/rally still works
const clearSpot = (() => {
  const N = g.map.size;
  for (let z = 10; z < N - 10; z++) for (let x = 10; x < N - 10; x++) {
    if (!g.resourceNear(x + 0.5, z + 0.5, 3)) return { x: x + 0.5, z: z + 0.5 };
  }
  return null;
})();
ok(!!clearSpot && pick.call(makeCtx(clearSpot.x, clearSpot.z), 0, 0) === null, 'open ground returns null');

// 4) End-to-end: picked gold mine set as TC rally sends newly trained villager directly to mine gold
const pickedId = pick.call(makeCtx(gold.x + 0.7, gold.z + 0.3), 0, 0);
g.setRally(tc.id, gold.x, gold.z, pickedId);
const goldBefore = g.players[0].res.gold;
g.train(tc.id, 'villager');
for (let i = 0; i < 1800; i++) g.update(1 / 30);
const vs = g.unitsOf(0).filter((u) => u.type === 'villager');
const newest = vs[vs.length - 1];
ok(newest.order && (newest.order.type === 'gather' || newest.order.type === 'return') && (g.players[0].res.gold > goldBefore || newest.state === 'gather'),
  `newly trained villager went straight to mine gold (state=${newest.state}, gold ${goldBefore}->${g.players[0].res.gold})`);

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
