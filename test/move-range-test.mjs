// Building move range limit & home anchor: node test/move-range-test.mjs
import { Game, MOVE_RANGE } from '../src/sim/game.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };

const mk = () => {
  const g = new Game({ mapSize: 256, mapType: 'plains', enemies: 1, difficulty: 'easy', startRes: 'high', startAge: 1, seed: 23 });
  g.ais.length = 0;
  g.cfg.fog = 'explored';
  for (const p of g.players) for (const k in p.res) p.res[k] = 50000;
  return g;
};

// find a wide clear horizontal strip near player 0 so we can place and test exact distances
const HOP = 24;
const findStrip = (g, type) => {
  const p = g.players[0], cx = p.startX | 0, cz = p.startZ | 0;
  for (let dz = -40; dz <= 40; dz += 2) {
    for (let dx = -40; dx <= 40; dx += 2) {
      const x0 = cx + dx, z0 = cz + dz;
      let clear = true;
      for (const off of [0, HOP, MOVE_RANGE, MOVE_RANGE + 1, HOP * 2]) {
        if (!g.canPlace(type, x0 + off, z0, 0)) { clear = false; break; }
      }
      if (clear) return [x0, z0];
    }
  }
  return null;
};

ok(Number.isInteger(MOVE_RANGE) && MOVE_RANGE === 36, 'MOVE_RANGE is exported integer 36 (' + MOVE_RANGE + ')');

// 1) Move within range OK, beyond range rejected
{
  const g = mk();
  const base = findStrip(g, 'house');
  ok(!!base, 'found clear test strip');
  const h = g._addBuilding('house', 0, base[0], base[1], true);
  ok(h.homeTx == null && h.homeTz == null, 'unmoved building has no home anchor yet');

  // beyond range: MOVE_RANGE + 1 tiles away
  const tooFarX = base[0] + MOVE_RANGE + 1, tooFarZ = base[1];
  ok(!g.moveInRange(h, tooFarX, tooFarZ), 'moveInRange returns false beyond MOVE_RANGE');
  ok(!g.canMoveBuildingTo(0, h.id, tooFarX, tooFarZ), 'canMoveBuildingTo rejects beyond MOVE_RANGE');
  ok(g.cmdMoveBuilding(0, h.id, tooFarX, tooFarZ) === false, 'cmdMoveBuilding rejects beyond MOVE_RANGE');
  ok(h.tx === base[0] && h.tz === base[1], 'building stayed at original tile');

  // exact boundary: MOVE_RANGE tiles away
  const edgeX = base[0] + MOVE_RANGE, edgeZ = base[1];
  ok(g.moveInRange(h, edgeX, edgeZ), 'moveInRange allows exact MOVE_RANGE');
  ok(g.canMoveBuildingTo(0, h.id, edgeX, edgeZ), 'canMoveBuildingTo allows exact MOVE_RANGE');
  ok(g.cmdMoveBuilding(0, h.id, edgeX, edgeZ) === true, 'cmdMoveBuilding succeeds at exact MOVE_RANGE');
  ok(h.tx === edgeX && h.tz === edgeZ, 'building moved to exact MOVE_RANGE');
  ok(h.homeTx === base[0] && h.homeTz === base[1], 'home anchor recorded original tile');
}

// 2) Chained moves cannot walk past MOVE_RANGE from the original home anchor
{
  const g = mk();
  const base = findStrip(g, 'house');
  const h = g._addBuilding('house', 0, base[0], base[1], true);

  // step 1: move HOP tiles east (within MOVE_RANGE)
  ok(g.cmdMoveBuilding(0, h.id, base[0] + HOP, base[1]) === true, `first hop (+${HOP}) succeeds`);
  ok(h.homeTx === base[0] && h.homeTz === base[1], 'home anchor stays at original tile');

  // step 2: try to move another HOP tiles east (HOP from current, 2*HOP from home) -> MUST fail
  ok(!g.moveInRange(h, base[0] + HOP * 2, base[1]), `chained hop (+${HOP * 2} from home) out of range`);
  ok(!g.canMoveBuildingTo(0, h.id, base[0] + HOP * 2, base[1]), 'canMoveBuildingTo blocks chained hop past home range');
  ok(g.cmdMoveBuilding(0, h.id, base[0] + HOP * 2, base[1]) === false, 'cmdMoveBuilding blocks chained hop past home range');
  ok(h.tx === base[0] + HOP && h.tz === base[1], 'building did not move past home range');

  // step 3: move to +MOVE_RANGE from home -> succeeds
  ok(g.cmdMoveBuilding(0, h.id, base[0] + MOVE_RANGE, base[1]) === true, `second hop within home range (+${MOVE_RANGE}) succeeds`);
  ok(h.homeTx === base[0] && h.homeTz === base[1], 'home anchor unchanged after second hop');

  // step 4: return to original tile -> succeeds
  ok(g.cmdMoveBuilding(0, h.id, base[0], base[1]) === true, 'can move back to original home tile');
}

// 3) Save/load preserves home anchor (both serialize and serializeText)
{
  const g = mk();
  const base = findStrip(g, 'house');
  const h = g._addBuilding('house', 0, base[0], base[1], true);
  ok(g.cmdMoveBuilding(0, h.id, base[0] + HOP, base[1]) === true, 'initial move before save');

  for (const [label, saved] of [['serialize', JSON.stringify(g.serialize())], ['serializeText', g.serializeText()]]) {
    const L = Game.deserialize(saved);
    L.ais.length = 0;
    const lh = L.getEntity(h.id);
    ok(lh && lh.homeTx === base[0] && lh.homeTz === base[1], label + ': loaded building kept homeTx/homeTz');
    ok(L.cmdMoveBuilding(0, lh.id, base[0] + HOP * 2, base[1]) === false, label + ': chained move beyond original home still rejected after load');
    ok(L.cmdMoveBuilding(0, lh.id, base[0] + MOVE_RANGE, base[1]) === true, label + ': move within original home still allowed after load');
  }
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
