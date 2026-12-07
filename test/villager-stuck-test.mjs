// Regression test for villager-stuck-walking-in-place & villager-idle-at-building: node test/villager-stuck-test.mjs
import { Game } from '../src/sim/game.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); return !!c; };
const DT = 1 / 30;
const run = (g, sec) => { for (let t = 0; t < sec * 30; t++) g.update(DT); };

function clearArea(g, x0, z0, x1, z1) {
  const N = g.map.size;
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const k = z * N + x;
    if (g.resAt[k]) { const r = g.entities.get(g.resAt[k]); if (r) g._kill(r); }
    g.map.tiles[k] = 0; g.map.blocked[k] = 0;
  }
  g._blkMark(x0, z0, x1 - x0 + 1, z1 - z0 + 1);
}

function makeGame() {
  const g = new Game({ mapSize: 160, enemies: 1, difficulty: 'easy', seed: 17, startRes: 'high', mapType: 'continent' });
  g.ais.length = 0;
  for (const u of [...g.units]) if (u.owner === 1) g._kill(u);
  return g;
}

// 1. Villager standing right outside an unobstructed 4x4 TC / 9x9 pasture corner (edge ~1.2 > 1.0, L >= 3.5)
{
  const g = makeGame();
  clearArea(g, 50, 50, 110, 110);
  const tc = g._addBuilding('towncenter', 0, 70, 70, true); tc.hp = tc.maxHp - 200; // completed solid 4x4 TC needing repair
  const v = g._addUnit('villager', 0, 74.85, 74.85); // tile (74,74): isGoal=true, edge=1.20 > 1.0, L=4.03 >= 3.5
  g.cmdBuild([v.id], tc.id);
  run(g, 8);
  ok(tc.hp > tc.maxHp - 200, `villager outside solid 4x4 TC corner steps in and repairs (hp=${tc.hp}/${tc.maxHp}, state=${v.state})`);

  const pas = g._addBuilding('pasture', 0, 82, 70, false); // 9x9: tiles 82..90, center (86.5, 74.5), half 4.5
  const v2 = g._addUnit('villager', 0, 91.85, 79.85); // tile (91,79): |91.5-86.5|=5.0 <= 5.25 (isGoal!), edge=1.20 > 1.0, L=7.57 >= 3.5
  g.cmdBuild([v2.id], pas.id);
  run(g, 8);
  ok(pas.progress > 0.05 || pas.done, `villager outside 9x9 pasture corner steps in and builds (progress=${pas.progress.toFixed(2)}, state=${v2.state})`);
}

// 2. Two villagers boxed inside a closed 1x2 pocket trying to gather a tree < 3.5 tiles away (vertical separation oscillation)
{
  const g = makeGame();
  clearArea(g, 50, 50, 110, 110);
  // Pocket at (75,74) and (75,75), ringed by enemy walls (not own walls, which pocket rescue now escapes); tree at (75,77) (L ~ 2.0 < 3.5)
  for (let z = 73; z <= 76; z++) {
    g._complete(g._addBuilding('wall', 1, 74, z, true));
    g._complete(g._addBuilding('wall', 1, 76, z, true));
  }
  g._complete(g._addBuilding('wall', 1, 75, 73, true));
  g._complete(g._addBuilding('wall', 1, 75, 76, true));
  const tree = g._addRes('tree', 75, 77, 500);
  const v1 = g._addUnit('villager', 0, 75.5, 75.8);
  const v2 = g._addUnit('villager', 0, 75.5, 75.6);
  g.cmdGather([v1.id, v2.id], tree.id);
  run(g, 12);
  ok(v1.state === 'idle' && v2.state === 'idle' && !v1.order && !v2.order,
    `boxed-in villagers give up instead of walking in place forever (v1=${v1.state}, v2=${v2.state})`);
}

// 3. Late-game A* budget starvation: earlier units exhaust _pn > 5000 every tick, late villager still paths around a building
{
  const g = makeGame();
  clearArea(g, 40, 40, 120, 120);
  // Wall off an enemy target so 25 early units exhaust _pn on staggered ticks
  for (let z = 48; z <= 52; z++) for (let x = 48; x <= 52; x++) {
    if (x === 50 && z === 50) continue;
    if (x === 48 || x === 52 || z === 48 || z === 52) g._complete(g._addBuilding('wall', 1, x, z, true));
  }
  const target = g._addBuilding('house', 1, 49, 49, true); // unreachable behind walls
  const early = [];
  for (let i = 0; i < 25; i++) {
    const u = g._addUnit('spearman', 0, 44 + (i % 5) * 0.4, 54 + ((i / 5) | 0) * 0.4);
    early.push(u);
  }
  // Place a building obstacle between our late-game villager and a tree
  for (let z = 80; z <= 88; z++) g._complete(g._addBuilding('wall', 0, 85, z, true));
  const tree = g._addRes('tree', 88, 84, 500);
  const lateV = g._addUnit('villager', 0, 82.5, 84.5);
  // Stagger early units to burn _pn every tick
  for (let i = 0; i < early.length; i++) {
    g.cmdAttack([early[i].id], target.id);
    early[i].rpT = i * 0.04;
  }
  // Simulate constant _pn saturation by pre-charging _pn before lateV updates
  const origReq = g._reqPath.bind(g);
  let blockedTicks = 0;
  g._reqPath = function (u, gx, gz, half, force) {
    if (u === lateV && !force) { this._pn = 6000; blockedTicks++; }
    return origReq(u, gx, gz, half, force);
  };
  g.cmdGather([lateV.id], tree.id);
  run(g, 12);
  ok(lateV.state === 'gather' || (lateV.carry && lateV.carry.amount > 0),
    `starved late-game villager routes around wall and gathers (state=${lateV.state}, pos=${lateV.x.toFixed(1)},${lateV.z.toFixed(1)}, blockedTicks=${blockedTicks})`);
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
