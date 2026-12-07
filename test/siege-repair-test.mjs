// Villager repair of damaged siege units (feedback fe04aa686cd6dceff): node test/siege-repair-test.mjs
import { readFileSync } from 'node:fs';
import { Game, CMD_METHODS } from '../src/sim/game.js';
import { METHODS } from '../src/net/session.js';
import { pickCursor } from '../src/cursor.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); return !!c; };

function mk() {
  const g = new Game({ mapSize: 160, mapType: 'plains', seed: 7, enemies: 1, difficulty: 'easy', startRes: 'high', startAge: 2 });
  g.ais.length = 0;
  for (const u of [...g.units]) if (u.owner === 1) g._kill(u);
  const N = g.map.size;
  for (let z = 65; z <= 95; z++) for (let x = 65; x <= 95; x++) {
    const i = z * N + x; g.map.tiles[i] = 0; g.map.blocked[i] = 0;
    const rid = g.resAt[i]; if (rid) { const r = g.entities.get(rid); if (r) g._kill(r); }
  }
  g._blkMark(65, 65, 31, 31);
  return g;
}

ok(CMD_METHODS.includes('cmdRepair') && METHODS.includes('cmdRepair'), 'cmdRepair in CMD_METHODS and session METHODS');
{
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const m = src.match(/const NET_METHODS = \[([^\]]*)\]/);
  ok(!!m && /'cmdRepair'/.test(m[1]), 'main.js NET_METHODS includes cmdRepair');
}

// 1) Villager repairs damaged catapult, consumes wood/stone, stops at full HP
{
  const g = mk();
  const v = g._addUnit('villager', 0, 75, 80);
  const cat = g._addUnit('catapult', 0, 80, 80);
  cat.hp = Math.round(cat.maxHp * 0.5);
  const w0 = g.players[0].res.wood, s0 = g.players[0].res.stone;
  ok(g.execCommand(0, 'cmdRepair', [[v.id], cat.id, false]), 'execCommand cmdRepair accepted for own damaged catapult');
  for (let i = 0; i < 60 * 30; i++) g.update(1 / 30);
  ok(cat.hp === cat.maxHp, `catapult repaired to full HP (${cat.hp}/${cat.maxHp})`);
  ok(!v.order, 'villager stops after catapult reaches full HP');
  ok(g.players[0].res.wood < w0 && g.players[0].res.stone < s0, `repair consumed wood/stone (wood -${w0 - g.players[0].res.wood}, stone -${s0 - g.players[0].res.stone})`);
}

// 2) Stops when siege unit is hit
{
  const g = mk();
  const v = g._addUnit('villager', 0, 79, 80);
  const ram = g._addUnit('ram', 0, 80, 80);
  const foe = g._addUnit('swordsman', 1, 86, 80);
  ram.hp = 100;
  g.cmdRepair([v.id], ram.id);
  for (let i = 0; i < 30; i++) g.update(1 / 30);
  ok(v.order && v.order.type === 'repair', 'villager is actively repairing ram');
  g._applyDamage(ram, 5, foe);
  g.update(1 / 30);
  ok(!v.order, 'villager stops repairing when siege unit is hit');
}

// 3) Stops when siege unit moves away
{
  const g = mk();
  const v = g._addUnit('villager', 0, 79, 80);
  const ram = g._addUnit('ram', 0, 80, 80);
  ram.hp = 100;
  g.cmdRepair([v.id], ram.id);
  for (let i = 0; i < 30; i++) g.update(1 / 30);
  ok(v.order && v.order.type === 'repair', 'villager repairing before move');
  g.cmdMove([ram.id], 88, 80);
  for (let i = 0; i < 30; i++) g.update(1 / 30);
  ok(!v.order, 'villager stops repairing when siege unit moves away');
}

// 4) Refuses non-siege, full-HP siege, enemy siege; cursor returns hammer for damaged own siege
{
  const g = mk();
  const v = g._addUnit('villager', 0, 78, 80);
  const sw = g._addUnit('swordsman', 0, 80, 80); sw.hp = 20;
  const fullRam = g._addUnit('ram', 0, 82, 80);
  const enemyRam = g._addUnit('ram', 1, 84, 80); enemyRam.hp = 50;
  ok(!g.cmdRepair([v.id], sw.id), 'refuses non-siege unit');
  ok(!g.cmdRepair([v.id], fullRam.id), 'refuses full-HP siege unit');
  ok(!g.cmdRepair([v.id], enemyRam.id), 'refuses enemy siege unit');
  const dmgRam = g._addUnit('ram', 0, 80, 82); dmgRam.hp = 80;
  ok(pickCursor({ villagers: true, military: false }, dmgRam, 0, o => o !== 0) === 'hammer', 'cursor is hammer for own damaged siege with villager selected');
  ok(pickCursor({ villagers: true, military: false }, fullRam, 0, o => o !== 0) === '', 'cursor is default for full-HP siege');
  ok(pickCursor({ villagers: false, military: true }, dmgRam, 0, o => o !== 0) === '', 'cursor is default without villagers');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
