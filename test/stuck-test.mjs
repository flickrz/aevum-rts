// Regression test for stuck units around buildings, walls, mines and trees: node test/stuck-test.mjs
// Covers: flow-field formation spots blocked by obstacles from the group seed, land A* node-cap BFS fallback,
// mid-march flow-field depth expansion, pocket-avoiding _pushOut/spawn/ungarrison, blocked-tile escape, and determinism.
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

function makeGame(seed = 11, mapSize = 224, mapType = 'continent') {
  const g = new Game({ mapSize, enemies: 1, difficulty: 'easy', seed, startRes: 'high', mapType });
  g.ais.length = 0;
  for (const u of [...g.units]) if (u.owner === 1) g._kill(u);
  return g;
}

// 1. Real map dense base: buildings, walls + gate, natural mines and trees
function runDenseBase() {
  const g = makeGame(11, 224, 'continent');
  const p = g.players[0], cx = p.startX | 0, cz = p.startZ | 0;
  const layout = [
    ['house', -6, -4], ['house', -6, -1], ['house', -6, 2], ['house', -6, 5],
    ['barracks', 6, -5], ['archery', 6, 0], ['stable', 6, 5],
    ['storage', -1, -7], ['house', 3, -7], ['house', 11, -3], ['house', 11, 1],
    ['barracks', 11, 5], ['tower', 15, -2], ['tower', 15, 4],
  ];
  for (const [type, dx, dz] of layout) {
    if (g.canPlace(type, cx + dx, cz + dz, 0)) g._complete(g._addBuilding(type, 0, cx + dx, cz + dz, true));
  }
  const walls = [];
  for (let dz = -14; dz <= 14; dz++) {
    if (g.canPlace('wall', cx + 18, cz + dz, 0)) {
      const b = g._addBuilding('wall', 0, cx + 18, cz + dz, true); g._complete(b); walls.push(b);
    }
  }
  if (walls.length >= 5) g.cmdOpenGate(walls[walls.length >> 1].id);
  const us = [];
  for (let i = 0; i < 16; i++) {
    const f = g._freeNear(cx - 2 + (i % 4), cz + 4 + ((i / 4) | 0), 0);
    us.push(g._addUnit(i < 8 ? 'villager' : 'spearman', 0, f.x, f.z));
  }
  const dests = [[cx + 10, cz - 1], [cx + 22, cz], [cx + 13, cz + 3], [cx - 8, cz + 1], [cx + 25, cz + 14], [cx + 2, cz - 9]];
  let miss = 0, total = 0, worst = 0, onBlk = 0;
  for (const [tx, tz] of dests) {
    const target = g._freeNear(tx, tz, 0);
    g.cmdMove(us.map(u => u.id), target.x, target.z);
    const spots = us.map(u => ({ x: u.order.x, z: u.order.z }));
    run(g, 35);
    for (let i = 0; i < us.length; i++) {
      const u = us[i], err = Math.hypot(u.x - spots[i].x, u.z - spots[i].z);
      if (err > worst) worst = err;
      if (u.order || err > 3.0) miss++;
      if (!g._pass(u.x | 0, u.z | 0, 0)) onBlk++;
      total++;
    }
  }
  return { miss, total, worst, onBlk, hash: g.hash() };
}
{
  const r1 = runDenseBase();
  ok(r1.miss === 0 && r1.onBlk === 0, `dense base group moves: ${r1.miss}/${r1.total} missed (worst ${r1.worst.toFixed(2)}), ${r1.onBlk} on blocked`);
  const r2 = runDenseBase();
  ok(r1.hash === r2.hash, `dense base deterministic (hash ${r1.hash})`);
}

// 2. Formation spots behind a wall + mines + trees (no straight LOS from group seed, but reachable around the end)
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 55, 55, 115, 115);
  const cx = 80, cz = 80;
  for (let dz = -8; dz <= 5; dz++) g._complete(g._addBuilding('wall', 0, cx + 10, cz + dz, true));
  for (let dz = -4; dz <= 4; dz += 2) { g._addRes('stone', cx + 13, cz + dz, 500); g._addRes('tree', cx + 15, cz + dz, 800); }
  const us = [];
  for (let i = 0; i < 20; i++) us.push(g._addUnit('spearman', 0, cx - 10 + (i % 5), cz - 2 + ((i / 5) | 0)));
  g.cmdMove(us.map(u => u.id), cx + 9.5, cz + 0.5);
  const spots = us.map(u => ({ x: u.order.x, z: u.order.z }));
  run(g, 40);
  const miss = us.filter((u, i) => Math.hypot(u.x - spots[i].x, u.z - spots[i].z) > 2.5).length;
  const worst = Math.max(...us.map((u, i) => Math.hypot(u.x - spots[i].x, u.z - spots[i].z)));
  ok(miss === 0, `formation across wall/mines/trees: ${miss}/20 missed (worst ${worst.toFixed(2)})`);
}

// 3. Single unit escaping a deep 100-tile C-wall (exceeds A* node cap -> land BFS fallback)
{
  const g = makeGame(11, 256, 'continent');
  clearArea(g, 30, 30, 220, 220);
  for (let z = 75; z <= 175; z++) g._complete(g._addBuilding('wall', 0, 130, z, true));
  for (let x = 95; x <= 130; x++) {
    g._complete(g._addBuilding('wall', 0, x, 75, true));
    g._complete(g._addBuilding('wall', 0, x, 175, true));
  }
  const u = g._addUnit('spearman', 0, 125.5, 125.5);
  g.cmdMove([u.id], 138.5, 125.5);
  run(g, 90);
  const dist = Math.hypot(u.x - 138.5, u.z - 125.5);
  ok(dist < 1.5 && !u.order, `single unit around 100-tile C-wall reached goal (dist ${dist.toFixed(2)})`);
}

// 4. Wall built mid-march expanding detour beyond initial flow-field depth (grp.fd)
{
  const g = makeGame(11, 224, 'continent');
  clearArea(g, 40, 40, 160, 160);
  const us = [];
  for (let i = 0; i < 10; i++) us.push(g._addUnit('spearman', 0, 70, 95 + i));
  g.cmdMove(us.map(u => u.id), 95.5, 100.5);
  run(g, 0.5);
  for (let z = 65; z <= 135; z++) g._complete(g._addBuilding('wall', 0, 82, z, true));
  run(g, 50);
  const far = us.filter(u => Math.hypot(u.x - 95.5, u.z - 100.5) > 8).length;
  ok(far === 0, `wall built mid-march: ${10 - far}/10 rerouted around new wall`);
}

// 5. No trapping in closed pockets between buildings and walls (_pushOut, training spawn, ungarrison)
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 60, 60, 110, 110);
  // 5a: _pushOut skips closed 1-tile pocket (87, 87) next to completing house (88..89, 88..89)
  for (const [wx, wz] of [[86, 87], [87, 86], [88, 87], [87, 88]]) g._complete(g._addBuilding('wall', 0, wx, wz, true));
  const v = g._addUnit('villager', 0, 88.2, 88.2);
  g._complete(g._addBuilding('house', 0, 88, 88, false));
  g.cmdMove([v.id], 95.5, 88.5);
  run(g, 15);
  ok(Math.hypot(v.x - 95.5, v.z - 88.5) < 1.5, `_pushOut avoided wall-house pocket (dist ${Math.hypot(v.x - 95.5, v.z - 88.5).toFixed(2)})`);

  // 5b: Barracks with wall-enclosed pocket on south side spawns trained soldier on open ground
  const bar = g._addBuilding('barracks', 0, 70, 70, true); g._complete(bar);
  for (const [wx, wz] of [[69, 73], [73, 73], [69, 74], [70, 74], [71, 74], [72, 74], [73, 74], [69, 72], [73, 72]]) {
    g._complete(g._addBuilding('wall', 0, wx, wz, true));
  }
  g.train(bar.id, 'spearman');
  run(g, 25);
  const sp = g.unitsOf(0).find(u => u.type === 'spearman' && Math.hypot(u.x - 71.5, u.z - 71.5) < 10);
  ok(!!sp, 'trained spearman from walled-front barracks');
  if (sp) {
    g.cmdMove([sp.id], 71.5, 63.5);
    run(g, 15);
    ok(Math.hypot(sp.x - 71.5, sp.z - 63.5) < 1.5, `trained spearman escaped open side (dist ${Math.hypot(sp.x - 71.5, sp.z - 63.5).toFixed(2)})`);
  }

  // 5c: Ungarrison 20 villagers from tightly walled TC places 0 on blocked tiles
  const tc = g._addBuilding('towncenter', 0, 96, 96, true); g._complete(tc);
  for (let j = -1; j <= 4; j++) for (let i = -1; i <= 4; i++) {
    if (i >= 0 && i < 4 && j >= 0 && j < 4) continue;
    if (i === 1 && j === 4) continue; // single 1-tile door
    g._complete(g._addBuilding('wall', 0, 96 + i, 96 + j, true));
  }
  const vils = [];
  for (let i = 0; i < 20; i++) vils.push(g._addUnit('villager', 0, 97.5, 102 + i * 0.1));
  tc.garrison = vils.map(u => { u.garrisoned = tc.id; return u.id; });
  g._ungarrison(tc, false);
  const onBlk = vils.filter(u => !g._pass(u.x | 0, u.z | 0, 0)).length;
  ok(onBlk === 0, `ungarrison through 1-tile door: ${onBlk}/20 on blocked tiles`);
}

// 6. Unit on an interior blocked tile of a 3x3 building can escape when ordered to move
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 60, 60, 100, 100);
  g._complete(g._addBuilding('barracks', 0, 80, 80, true));
  const u = g._addUnit('spearman', 0, 81.5, 81.5);
  g.cmdMove([u.id], 90.5, 81.5);
  run(g, 15);
  ok(Math.hypot(u.x - 90.5, u.z - 81.5) < 1.5, `unit escaped interior blocked tile (dist ${Math.hypot(u.x - 90.5, u.z - 81.5).toFixed(2)})`);
}

// 7. Unreachable move order drops cleanly without repeating A* retries across ticks
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 60, 60, 100, 100);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    if (!i && !j) continue;
    g._complete(g._addBuilding('wall', 1, 70 + i, 70 + j, true));
  }
  const uBad = g._addUnit('villager', 0, 68.5, 70.5);
  g.cmdMove([uBad.id], 70.5, 70.5);
  let searches = 0;
  const orig = g._findPath.bind(g);
  g._findPath = function (...a) { searches++; return orig(...a); };
  run(g, 2);
  ok(!uBad.order && searches <= 2, `unreachable move stopped cleanly (${searches} searches, order=${!!uBad.order})`);
}

// 8. Removing a blocking wall invalidates a single unit's long detour so it takes the new shortcut
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 50, 50, 120, 120);
  const walls = [];
  for (let z = 60; z <= 105; z++) { const w = g._addBuilding('wall', 0, 82, z, true); g._complete(w); walls.push(w); }
  const u = g._addUnit('spearman', 0, 76.5, 82.5);
  g.cmdMove([u.id], 88.5, 82.5);
  run(g, 1.5);   // unit has started detouring north or south around the 45-tile wall
  const midWalls = walls.filter(w => w.tz >= 80 && w.tz <= 85);
  for (const w of midWalls) g.deleteEntity(w.id);
  run(g, 8);
  const dist = Math.hypot(u.x - 88.5, u.z - 82.5);
  ok(dist < 1.5 && !u.order, `unit dropped long detour and walked through opened wall (dist ${dist.toFixed(2)})`);

  // F6: removing a far-away building does NOT force unrelated walking units to re-run A*
  const uFar = g._addUnit('spearman', 0, 56.5, 56.5);
  const farHouse = g._addBuilding('house', 1, 114, 114, true); g._complete(farHouse);
  g.cmdMove([uFar.id], 70.5, 56.5);
  run(g, 0.2);
  let farRe = 0;
  const origFP = g._findPath.bind(g);
  g._findPath = function (...a) { farRe++; return origFP(...a); };
  g.deleteEntity(farHouse.id);
  run(g, 2);
  g._findPath = origFP;
  ok(farRe === 0, `far-away building removal triggered 0 extra _findPath calls for unrelated mover (${farRe})`);
}

// 9. Own unit trapped in a tiny enclosed pocket is rescued when the closing building completes or on failed path
{
  const g = makeGame(11, 160, 'continent');
  clearArea(g, 60, 60, 100, 100);
  // Build a 2x1 pocket with 3 sides walled, place an own villager inside, then complete the closing wall
  const coords = [[79, 79], [80, 79], [81, 79], [82, 79], [79, 80], [79, 81], [80, 81], [81, 81], [82, 81]];
  for (const [x, z] of coords) g._complete(g._addBuilding('wall', 0, x, z, true));
  const v = g._addUnit('villager', 0, 80.5, 80.5);
  const closer = g._addBuilding('wall', 0, 82, 80, false);
  g._complete(closer);
  ok(g._isOpen(v.x | 0, v.z | 0, 0), `own unit rescued from enclosed pocket on building completion (pos ${v.x.toFixed(1)},${v.z.toFixed(1)})`);

  // Already-trapped own unit (e.g. spawned/saved in pocket) is rescued when ordered to move outside
  const v2 = g._addUnit('villager', 0, 80.5, 80.5);
  g.cmdMove([v2.id], 88.5, 80.5);
  run(g, 6);
  ok(Math.hypot(v2.x - 88.5, v2.z - 80.5) < 1.5, `own unit in pocket rescued on failed path (dist ${Math.hypot(v2.x - 88.5, v2.z - 80.5).toFixed(2)})`);

  // Enemy unit inside player 0's wall box is NOT teleported out
  const en = g._addUnit('spearman', 1, 80.5, 80.5);
  g.cmdMove([en.id], 88.5, 80.5);
  run(g, 3);
  ok(en.x >= 80 && en.x <= 82 && en.z >= 80 && en.z <= 81, `enemy unit stays trapped in opponent wall box (pos ${en.x.toFixed(1)},${en.z.toFixed(1)})`);

  // F5: Pocket rescue cannot teleport own unit through an adjacent enemy wall line
  const g2 = makeGame(11, 160, 'continent');
  clearArea(g2, 60, 60, 110, 110);
  // Enemy (p1) wall line at x=90, z=68..92
  for (let z = 68; z <= 92; z++) g2._complete(g2._addBuilding('wall', 1, 90, z, true));
  // Player 0 builds own pocket walls at x=87..89, z=79..81 around unit at (88,80), leaving (87,80) as closer
  for (const [wx, wz] of [[87, 79], [88, 79], [89, 79], [89, 80], [87, 81], [88, 81], [89, 81]]) {
    g2._complete(g2._addBuilding('wall', 0, wx, wz, true));
  }
  const vExploit = g2._addUnit('villager', 0, 88.5, 80.5);
  g2._complete(g2._addBuilding('wall', 0, 87, 80, false));
  ok(vExploit.x < 90 && g2._isOpen(vExploit.x | 0, vExploit.z | 0, 0), `pocket rescue on wall completion stays on own side of enemy wall (pos ${vExploit.x.toFixed(1)},${vExploit.z.toFixed(1)})`);
  const spExploit = g2._addUnit('spearman', 0, 88.5, 80.5);
  g2.cmdMove([spExploit.id], 70.5, 80.5);
  run(g2, 4);
  ok(spExploit.x < 90, `pocket rescue on failed move stays on own side of enemy wall (pos ${spExploit.x.toFixed(1)},${spExploit.z.toFixed(1)})`);
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
