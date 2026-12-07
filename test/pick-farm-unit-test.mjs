// Picking units standing on farms/pastures prefers the unit over the farm proxy: node test/pick-farm-unit-test.mjs
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/render/entities.js', import.meta.url), 'utf8');
const start = src.indexOf('  pick(raycaster');
const end = src.indexOf('\n  setSelection(', start);
if (start < 0 || end < 0) throw new Error('could not locate pick(raycaster) in src/render/entities.js');

const fnSrc = src.slice(start, end);
const pick = new Function('_hits', 'return ({' + fnSrc + '}).pick;')([]);

const mkProxy = (id, kind, type, vis = true, dead = false, culled = false, owner = undefined) => ({
  userData: { view: { id, kind, vis, culled, e: { id, kind, type, dead, owner }, root: null } },
});

const runPick = (hits, game = null, opts = null) => {
  const ctx = { proxies: hits.map((h) => h.object), game };
  const raycaster = {
    intersectObjects(_objs, _rec, out) {
      for (const h of hits) out.push(h);
      return out;
    },
  };
  return pick.call(ctx, raycaster, opts);
};

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };

const farm = mkProxy(10, 'building', 'farm');
const pasture = mkProxy(11, 'building', 'pasture');
const house = mkProxy(12, 'building', 'house');
const tree = mkProxy(13, 'resource', 'tree');
const vill = mkProxy(20, 'unit', 'villager');
const deadVill = mkProxy(21, 'unit', 'villager', true, true);

// 1) Villager standing inside a farm proxy: farm hit is closer (d=22) than villager (d=24.5) -> villager wins
ok(runPick([{ object: farm, distance: 22 }, { object: vill, distance: 24.5 }]) === 20, 'villager on farm beats closer farm proxy');

// 2) Villager herding inside a pasture proxy: pasture hit is closer than villager -> villager wins
ok(runPick([{ object: pasture, distance: 20 }, { object: vill, distance: 23 }]) === 20, 'villager on pasture beats closer pasture proxy');

// 3) Clicking empty part of farm (no unit hit) -> farm wins
ok(runPick([{ object: farm, distance: 22 }]) === 10, 'empty farm still picked normally');

// 4) Farm in front of a tree behind it (no unit) -> closer farm wins
ok(runPick([{ object: farm, distance: 22 }, { object: tree, distance: 30 }]) === 10, 'farm beats solid resource behind it');

// 5) Solid building (house) in front of a unit behind it -> house wins (no click-through solid buildings)
ok(runPick([{ object: house, distance: 18 }, { object: vill, distance: 25 }]) === 12, 'solid house still occludes unit behind it');

// 6) Unit in front of house -> unit wins
ok(runPick([{ object: vill, distance: 18 }, { object: house, distance: 25 }]) === 20, 'unit in front of house wins');

// 7) Dead villager on farm is ignored -> farm wins
ok(runPick([{ object: farm, distance: 22 }, { object: deadVill, distance: 24 }]) === 10, 'dead unit on farm is skipped, farm picked');

// 8) Farm -> villager -> tree behind -> villager wins
ok(runPick([{ object: farm, distance: 22 }, { object: vill, distance: 24.5 }, { object: tree, distance: 30 }]) === 20, 'villager on farm beats both farm and tree behind');

// 9) Enemy unit behind own/allied building is preferred over the building
{
  const g = { me: 0, isEnemy: (a, b) => a !== b && b === 1, isAlly: (a, b) => a === b || (a === 2 && b === 0) };
  const ownHouse = mkProxy(30, 'building', 'house', true, false, false, 0);
  const allyTower = mkProxy(31, 'building', 'tower', true, false, false, 2);
  const enemyHouse = mkProxy(32, 'building', 'house', true, false, false, 1);
  const ownWall = mkProxy(33, 'building', 'wall', true, false, false, 0);
  const enemyUnit = mkProxy(40, 'unit', 'swordsman', true, false, false, 1);
  const ownUnit = mkProxy(41, 'unit', 'archer', true, false, false, 0);
  ok(runPick([{ object: ownHouse, distance: 18 }, { object: enemyUnit, distance: 25 }], g) === 40, 'enemy unit behind own house is picked over own house');
  ok(runPick([{ object: allyTower, distance: 18 }, { object: enemyUnit, distance: 25 }], g) === 40, 'enemy unit behind allied tower is picked over allied tower');
  ok(runPick([{ object: ownWall, distance: 18 }, { object: ownUnit, distance: 25 }], g) === 41, 'own unit behind own wall is picked over wall');
  ok(runPick([{ object: enemyHouse, distance: 18 }, { object: enemyUnit, distance: 25 }], g) === 32, 'enemy building in front of enemy unit still picked when clicking building');
  // F16: preferBehind: false (right-click command pick) keeps own building clickable for repair/drop-off
  ok(runPick([{ object: ownHouse, distance: 18 }, { object: enemyUnit, distance: 25 }], g, { preferBehind: false }) === 30, 'preferBehind:false returns own building instead of enemy behind it');
  ok(runPick([{ object: ownWall, distance: 18 }, { object: ownUnit, distance: 25 }], g, { preferBehind: false }) === 33, 'preferBehind:false returns own wall instead of own unit behind it');
  // F16: screen-distance gate rejects occluded unit when cursor is not near its screen projection
  ok(runPick([{ object: ownHouse, distance: 18 }, { object: enemyUnit, distance: 25 }], g, { preferBehind: true, nearScreen: () => false }) === 30, 'behind-building override skipped when occluded unit is far from cursor on screen');
  ok(runPick([{ object: ownWall, distance: 18 }, { object: ownUnit, distance: 25 }], g, { preferBehind: true, nearScreen: () => false }) === 33, 'behind-wall override skipped when own unit is far from cursor on screen');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
