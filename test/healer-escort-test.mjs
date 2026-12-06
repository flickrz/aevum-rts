// Healers in attack / attack-move groups stay behind the army: node test/healer-escort-test.mjs
import { Game } from '../src/sim/game.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };
const step = (g, s) => { for (let i = 0; i < Math.round(s * 30); i++) g.update(1 / 30); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const CX = 128, CZ = 128;
const mk = (seed = 17) => {
  const g = new Game({ mapSize: 256, mapType: 'plains', enemies: 1, difficulty: 'easy', startAge: 1, sandbox: false, seed });
  g.ais.length = 0;
  const N = g.map.size;
  for (let z = CZ - 28; z < CZ + 28; z++) for (let x = CX - 28; x < CX + 28; x++) {
    const k = z * N + x; g.map.tiles[k] = 0; g.map.blocked[k] = 0; g.resAt[k] = 0;
  }
  for (const e of [...g.entities.values()]) if (e.kind !== 'unit' && Math.abs(e.x - CX) < 30 && Math.abs(e.z - CZ) < 30) { e.dead = true; g.entities.delete(e.id); }
  g.buildings = g.buildings.filter(b => !b.dead);
  return g;
};

// 1) Mixed group cmdAttack on an enemy tower: healer must NOT walk up to the tower
{
  const g = mk(17);
  const tower = g._addBuilding('tower', 1, CX + 14, CZ - 1, true);
  const soldiers = [];
  for (let i = 0; i < 6; i++) soldiers.push(g._addUnit('swordsman', 0, CX - 4 + (i % 3), CZ - 1 + ((i / 3) | 0)));
  const h = g._addUnit('healer', 0, CX - 6, CZ);
  const ids = soldiers.map(u => u.id).concat([h.id]);
  g.cmdAttack(ids, tower.id);

  let minHealerTowerDist = 999;
  let healerInFront = 0;
  for (let i = 0; i < 30 * 12; i++) {
    g.update(1 / 30);
    if (h.dead || tower.dead) break;
    const hd = dist(h, tower);
    if (hd < minHealerTowerDist) minHealerTowerDist = hd;
    const live = soldiers.filter(u => !u.dead);
    if (live.length) {
      const avgD = live.reduce((s, u) => s + dist(u, tower), 0) / live.length;
      if (hd < avgD - 0.5) healerInFront++;
    }
  }
  ok(!h.dead, 'healer survived tower attack');
  ok(minHealerTowerDist >= 4.5, 'healer stayed away from tower (min dist ' + minHealerTowerDist.toFixed(2) + ')');
  ok(healerInFront === 0, 'healer never walked closer to tower than soldiers (ticks in front: ' + healerInFront + ')');
}

// 2) Mixed group cmdAttackMove past an enemy blocking the way: healer stays behind fighting soldiers
{
  const g = mk(19);
  const soldiers = [];
  for (let i = 0; i < 4; i++) soldiers.push(g._addUnit('swordsman', 0, CX - 10, CZ - 2 + i));
  const h = g._addUnit('healer', 0, CX - 12, CZ);
  const foes = [];
  for (let i = 0; i < 4; i++) { const f = g._addUnit('swordsman', 1, CX + 2, CZ - 2 + i); f.hp = f.maxHp = 180; f.stance = 'hold'; foes.push(f); }
  const ids = soldiers.map(u => u.id).concat([h.id]);
  g.cmdAttackMove(ids, CX + 20, CZ);

  let passedSoldiers = 0;
  for (let i = 0; i < 30 * 10; i++) {
    g.update(1 / 30);
    if (h.dead) break;
    const liveFoes = foes.filter(f => !f.dead);
    const liveS = soldiers.filter(s => !s.dead);
    if (!liveFoes.length || !liveS.length) break;
    const maxSoldierX = Math.max(...liveS.map(s => s.x));
    if (h.x > maxSoldierX + 0.2) passedSoldiers++;
  }
  ok(!h.dead, 'healer survived attack-move battle');
  ok(passedSoldiers === 0, 'healer did not run ahead of fighting soldiers on attack-move (ticks ahead: ' + passedSoldiers + ')');
  ok(h.x < CX + 4, 'healer did not march past the battle to destination (healer x=' + h.x.toFixed(1) + ', battle x~' + (CX + 2) + ')');
}

// 3) Determinism + save/load with escort order
{
  const runEscort = (saveAt) => {
    let g = mk(23);
    const tower = g._addBuilding('tower', 1, CX + 14, CZ - 1, true);
    const soldiers = [];
    for (let i = 0; i < 4; i++) soldiers.push(g._addUnit('swordsman', 0, CX - 4, CZ - 2 + i));
    const h = g._addUnit('healer', 0, CX - 6, CZ);
    g.cmdAttack(soldiers.map(u => u.id).concat([h.id]), tower.id);
    for (let t = 0; t < 10; t += 0.5) {
      if (saveAt != null && Math.abs(t - saveAt) < 1e-9) { g = Game.deserialize(JSON.stringify(g.serialize())); g.ais.length = 0; }
      step(g, 0.5);
    }
    return g.hash();
  };
  const a = runEscort(null), b = runEscort(4.0);
  ok(a === b, 'escort order survives save/load deterministically (' + a + ' === ' + b + ')');
}

// 4) Mixed group cmdAttackMove on open plains: healer finishes move order cleanly once soldiers arrive
{
  const g = mk(29);
  const soldiers = [];
  for (let i = 0; i < 4; i++) soldiers.push(g._addUnit('swordsman', 0, CX - 10, CZ - 2 + i));
  const h = g._addUnit('healer', 0, CX - 12, CZ);
  g.cmdAttackMove(soldiers.map(u => u.id).concat([h.id]), CX + 10, CZ);
  step(g, 30);
  ok(soldiers.every(s => !s.order), 'soldiers finished attack-move on open plains');
  ok(!h.order && h.state === 'idle', 'attack-move healer finished her move order and stopped cleanly (order=' + (h.order ? h.order.type : 'null') + ', state=' + h.state + ')');
}

// 5) Spread army (8 swordsmen + 4 archers behind + 1 healer) attacks an enemy group in Stone and Bronze Age:
//    healer moves up to keep wounded front-line fighters in range and heals > 0 HP during the fight
for (const age of [0, 1]) {
  const g = mk(31 + age);
  g.players[0].age = age; g.players[1].age = age;
  const soldiers = [];
  for (let i = 0; i < 8; i++) soldiers.push(g._addUnit('swordsman', 0, CX - 2 + (i % 2), CZ - 4 + (i >> 1) * 2));
  for (let i = 0; i < 4; i++) soldiers.push(g._addUnit('archer', 0, CX - 10, CZ - 3 + i * 2));
  const h = g._addUnit('healer', 0, CX - 13, CZ);
  const foes = [];
  for (let i = 0; i < 8; i++) { const f = g._addUnit('swordsman', 1, CX + 8 + (i % 2), CZ - 4 + (i >> 1) * 2); f.hp = f.maxHp = 120; foes.push(f); }
  let healTicks = 0, healedTargets = 0;
  g.events.on('heal', (ev) => { if (ev.e === h && ev.targets && ev.targets.length) { healTicks++; healedTargets += ev.targets.length; } });
  g.cmdAttack(soldiers.map(u => u.id).concat([h.id]), foes[0].id);
  step(g, 18);
  ok(!h.dead, `age ${age}: healer survived army fight`);
  ok(healTicks > 0 && healedTargets > 0, `age ${age}: healer actively healed front-line soldiers during fight (ticks=${healTicks}, targets=${healedTargets})`);
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
