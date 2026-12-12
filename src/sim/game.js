// Aevum — headless simulation core (pure JS, no DOM/three)
import { AGES, RES, UNITS, BUILDINGS, TECHS, PLAYER_COLORS, FARM_SLOTS } from '../data.js';
import { tr } from '../i18n.js';
import { dsin, dcos, datan2, dhypot, sq } from './dmath.js';
import { scriptNile, scriptLand } from './mapscript.js';
// big farm: cells (x, z) of its 3x3 grid, ring order around the granary (1, 1); food / s of a farmer while his plot is ripe
export const FARM_CELLS = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
const FARM_RATE = 16 / 9 * 0.85;
const MOVE_REACH = 2, MOVE_LEASH = 5;   // a moving unit fights foes within its reach + MOVE_REACH, chases them MOVE_LEASH tiles
// (owner 2026-11-20) at most this many villagers of one player work one stone / gold deposit (a cluster of mine tiles)
// at a time, so a growing economy has to go out and take other deposits. Per player: a rival cannot lock you out of
// your own gold by parking villagers on it.
export const MINE_CAP = 8;
const FARM_SPOT_S = 5;   // seconds a farmer hoes on one spot of his plot before moving on along the row
import { AIController } from './ai.js';
import { QuestSystem } from './quests.js';
import { TutorialSystem } from './tutorial.js';
import { histTick } from './history.js';

// the buildings that train units: as long as a player has one, the player is in the game (see _checkWin). The temple
// (it trains only the healer) does not count: the owner's rule is about the worker / soldier buildings.
export const PROD_B = new Set(Object.keys(BUILDINGS).filter((k) => (BUILDINGS[k].trains || []).length && !BUILDINGS[k].legacy && k !== 'temple'));
const DOCK_REPAIR_R = 9;   // tiles from a dock's centre where own ships get repaired
const RES_OF = { tree: 'wood', stone: 'stone', gold: 'gold', berries: 'food', deer: 'food', fish: 'food', wolf: 'food', bear: 'food' };
const RATE = { tree: 0.42, stone: 0.36, gold: 0.36, berries: 0.4, deer: 0.5, wolf: 0.5, bear: 0.5 };
// animals that walk about (kept in this.deer, no tile of their own): deer, and the wild predators (2026-11-23 player
// feedback). A predator is a resource like a deer, but alive (e.live) until units kill it: it wanders, bites units of
// any player that come close (aggro tiles), follows them up to leash tiles from home, then lies as a carcass to hunt.
export const PREY = { deer: 1, wolf: 1, bear: 1 };
export const PRED = {
  wolf: { name: 'Kurt', hp: 40, atk: 3, rof: 1.5, spd: 1.9, aggro: 4.5, leash: 8, food: 160 },
  bear: { name: tr('Ayı'), hp: 150, atk: 8, rof: 2, spd: 1.5, aggro: 4.5, leash: 8, food: 320 },
};
// (owner 2026-11-24 "saldırınca karşılık vermiyor") a hit predator turns on its attacker (foe/foeT, set in
// _applyDamage) for PRED_FOE_T s and chases it up to PRED_FOE_LEASH tiles from home; predators spawn at least
// PRED_START tiles from every start (less on small maps: N * PRED_START_K)
export const PRED_FOE_T = 8, PRED_FOE_LEASH = 16, PRED_START = 36, PRED_START_K = 0.22;
// stand spots per resource tile (deer move: none) and their offsets from the tile centre (sides, then corners)
const SPOTS = { stone: 4, gold: 4, tree: 3, berries: 3 }, SPOT_R = 6, SPOT_BOX = 8, SPOT_O = [0, 1.3, 1.3, 0, 0, -1.3, -1.3, 0, 1.12, 1.12, 1.12, -1.12, -1.12, -1.12, -1.12, 1.12];
// hunting (owner 2026-11-23 "önce öldürsün"): a live animal resource (e.alive) is first brought down with spear
// throws from HUNT_RANGE, one every HUNT_ROF s, ANIMAL_HP throws; only the carcass is gathered
const HUNT_RANGE = 2.6, HUNT_ROF = 1.1, ANIMAL_HP = 2;
const ANIM_OF = { tree: 'chop', stone: 'mine', gold: 'mine', berries: 'forage', deer: 'forage', wolf: 'forage', bear: 'forage' };
const PSPEED = { arrow: 14, bullet: 30, stone: 9, cannonball: 14 };
// lobbed arrows / crossbow bolts: [arc height base, arc height per tile, flight time base s, tiles per s] (see _fire)
// (2026-11-17 playtest, owner: "the arrows don't fly, they drop": about twice as fast and flatter than the old
// [0.8, 0.3, 0.25, 11] / [0.45, 0.17, 0.18, 14]; a shot over a wall still lobs high enough to clear it)
const ARROW_ARC = [0.35, 0.11, 0.1, 22], BOLT_ARC = [0.15, 0.05, 0.06, 30];
const WALL_CLEAR = 3.4, LOB_MAX = 7, LOB_T = 0.42;   // lob over a wall: height to clear above the ground (walls are drawn ~2.7 high), cap, flight time per sqrt(height)
// unit stances (owner 2026-11-15: a catapult behind the wall walked out of the gate and died): aggressive chases as
// before; defensive chases at most DEF_LEASH tiles from where it stood and walks back; hold never moves for an auto
// fight (only what is in weapon reach). A player's own order is always obeyed.
export const STANCES = ['aggressive', 'defensive', 'hold'];
// group formations for a move order (players 2026-11-19: "V and square formations"): kept per soldier in u.form
export const FORMATIONS = ['line', 'box', 'wedge'];
const DEF_LEASH = 5;
// body radius per class for the idle separation (two infantry stay 0.56 apart as before; siege engines need more room)
const SEP_R = { siege: 0.75, cavalry: 0.38, other: 0.28 };
// ship body radii matching the 3x drawn hulls (SEA_K) so ships do not overlap on water
const SHIP_SEP = { fishboat: 1.2, transport: 1.7, galley: 1.8, ironclad: 1.9, galleon: 2.1 };
const WALL_TRY = 4;   // out-of-range targets a shooter tests for a wall in the way per scan (see _acquire)
const CELL = 4;
const FF_GAP = 15;   // ticks between two rebuilds of one group's stale flow field (see _flowField)
const FF_WALK = 1500;   // flow-field route cells walked per tick (300 units starting a long trip spread over a few ticks)
const BG_CELL = 16;   // cell size of the building grid behind _acquire (see _bCand)
const FP_KEEP = 1500;   // _findPath searches above this many nodes are kept for an identical repeat (see _fpc)
const FF_MARGIN = 32;   // a group's field reaches this many steps beyond its furthest unit (see _ffSweep)
const FF_SEG = 64;   // cells of one flow-field route; a unit asks for the next stretch at its end (cheap: the field stays)
const TRADE_VAL = { food: 1, wood: 1, stone: 1.3, gold: 2 };
const BARTER_BONUS = 1.15;   // resource for resource at the market: one step, a bit better than selling then buying
const TRIBUTE_RES = ['food', 'wood', 'stone', 'gold'];
// pacing: construction takes 1.6x and every production/research/age queue 1.5x longer (all players alike);
// since 2026-11-14 (owner meeting) everything is produced 20 % faster: both divided by 1.2
export const BUILD_TIME_MUL = 1.6 / 1.2;
export const QUEUE_TIME_MUL = 1.5 / 1.2;
// players start with this many villagers (owner 2026-11-14: 3 -> 5; AI and multiplayer starts alike)
export const START_VILLAGERS = 20;   // (owner 2026-11-14: a quick start)
// pasture without herders: food / s per sheep (8 sheep 0.32 food/s; a fully worked big farm makes ~3.1 food/s) and the
// seconds one more sheep takes to grow up to PASTURE_SHEEP
export const PASTURE_IDLE_RATE = 0.04, PASTURE_GROW_S = 45, PASTURE_SHEEP = 8;
// Line of sight (owner 2026-11-14: "always see who shoots at you"): soldiers, warships, towers and castles see at
// least 20 % further than the longest weapon range in the game (units with their best range techs, towers in the
// last age with every tower tech), so no shooter stands outside their sight. Villagers and other buildings keep theirs.
export const MAX_WEAPON_RANGE = (() => {
  let m = 0; const tr = {};
  for (const t of Object.values(TECHS)) if (t.fx && t.fx.range) for (const c in t.fx.range) tr[c] = (tr[c] || 0) + t.fx.range[c];
  for (const u of Object.values(UNITS)) if (u.atk > 0 && u.range > 0) m = Math.max(m, u.range + (tr[u.cls] || 0));
  let tw = 0; for (const t of Object.values(TECHS)) if (t.fx && t.fx.towerRange) tw += t.fx.towerRange;
  for (const b of Object.values(BUILDINGS)) if (b.atk > 0 && (b.id === 'tower' || b.id === 'castle')) m = Math.max(m, b.range + tw + 3);   // (tower: +1 per age from Middle Age; castle: always tower + 1)
  return m;
})();
export const COMBAT_LOS = Math.ceil(MAX_WEAPON_RANGE * 1.2 * 10) / 10;
const LOS_U = {}; for (const [k, u] of Object.entries(UNITS)) LOS_U[k] = u.cls !== 'civil' && u.cls !== 'train' && u.atk > 0 ? Math.max(u.los, COMBAT_LOS) : u.los;
// sight radius of a unit type (shared by the fog, the AI's vision and the view); ranged siege sees at least effectiveRange + 1
export const unitLos = (type, p) => {
  const base = LOS_U[type] || 0, d = UNITS[type];
  return d && d.cls === 'siege' && d.range > 0 ? Math.max(base, effectiveRange('unit', type, p) + 1) : base;
};
// sight radius of a finished building from its centre (an unfinished one sees nothing)
export const buildingLos = (b, p) => { const d = BUILDINGS[b.type]; const r = d.los + (p && p.mods ? p.mods.blos : 0) + towerAgeBonus(b.type, p ? p.age : 0) + b.size / 2; return b.type === 'tower' || b.type === 'castle' ? Math.max(r, COMBAT_LOS + b.size / 2) : r; };
// towers hit harder every age (+5 attack per age since playtest 2 (was +3); other attacking buildings +1)
export const TOWER_AGE_ATK = 5;
// (owner 2026-11-25, naval rework) the sea is worth fighting for:
// - fish shoals hold more than a berry bush and refill faster (FISH_AMOUNT, FISH_REGEN /s); fishing boats gather
//   FISH_RATE food/s (a villager on berries 0.4) and carry FISH_CAP
// - coastal defence: towers and castles reach ships TOWER_SEA_REACH tiles farther and hit them x TOWER_SHIP_MUL
export const FISH_AMOUNT = 1500, FISH_REGEN = 0.5, FISH_RATE = 0.8, FISH_CAP = 20, FISH_MAX = 3;   // FISH_MAX: boats that fish one shoal side by side (more crowd the hulls; see _navFish)
export const TOWER_SEA_REACH = 4, TOWER_SHIP_MUL = 2.5;
const SHIP_BONUS = { ship: TOWER_SHIP_MUL };
// the temple heals own units within this many tiles of its centre (the view draws it when a temple is selected)
export const TEMPLE_HEAL_R = 7;
// the healer (Büyücü, owner 2026-11-21): once a second each one heals every wounded friendly living unit within
// HEALER_R tiles (centre distance) by HEALER_HP x (1 + the temple heal techs), in combat too; a unit gets at most one
// healer's heal per second (no stacking). An idle healer walks to a wounded friend she sees and stops HEALER_STOP off.
export const HEALER_R = 8, HEALER_HP = 2, HEALER_STOP = 5;   /* (owner 2026-11-22: 5 was "çok dar") */
// (owner 2026-11-23) the healer grows with her owner's age: in the Stone Age she heals ONE friend (the most hurt within
// r: lowest hp share, then lowest id), from the Bronze Age everyone wounded within r; r and hp/s grow per age (HEALER_R =
// the widest, HEALER_HP = the Stone Age rate). hp is before the temple techs and rounded after them.
export const HEALER_AGE = [{ r: 6, hp: 2, one: true }, { r: 6, hp: 3 }, { r: 7, hp: 4 }, { r: 8, hp: 5 }, { r: 8, hp: 6 }];
export const healerStats = age => HEALER_AGE[Math.max(0, Math.min(HEALER_AGE.length - 1, age | 0))];
export const healerRate = p => { const s = healerStats(p ? p.age : 0); return Math.round(s.hp * (1 + ((p && p.mods && p.mods.heal) || 0))); };
// (owner 2026-11-24) from the Bronze Age the healer also casts a magic bolt (an arrow projectile marked magic) at the
// nearest foe within r every HEALER_BOLT_ROF s: one target in the Bronze Age, from the Middle Ages it splashes spl
// tiles (half damage). Modest damage: she stays a support unit. Index = age; null = no attack.
export const HEALER_BOLT = [null, { atk: 4, r: 6 }, { atk: 5, r: 6, spl: 1.2 }, { atk: 6, r: 6.5, spl: 1.5 }, { atk: 7, r: 7, spl: 1.8 }], HEALER_BOLT_ROF = 2;
export const healerBolt = age => HEALER_BOLT[Math.max(0, Math.min(HEALER_BOLT.length - 1, age | 0))];
const healerStop = r => Math.min(HEALER_STOP, r - 1.5);
// the castle shoots a volley at up to this many targets every 2 s, its attack +4 per age (2026-11-17 playtest)
export const CASTLE_VOLLEY = 3, CASTLE_AGE_ATK = 4;
// from the Gunpowder Age on, towers fire cannonballs (with their splash) instead of arrows
export const TOWER_CANNON_AGE = 3;
// a building queues as many units as the player can pay for (paid when queued); this only stops runaway queues
export const TRAIN_QUEUE_MAX = 100;
// garrison shelter capacity for the Town Bell (villagers hide inside and are safe from attacks)
export const SHELTER_CAP = { towncenter: 20, castle: 15, tower: 5 };
// wood in one tree (owner 2026-12-12: a pine 300, the round tree 200; was 800 for every tree since 2026-11-12)
export const TREE_WOOD = 200, PINE_WOOD = 300;
// pine or round tree for a tree on tile (tx, tz): pines mostly up high, round trees mostly low, a slow seeded noise
// turns whole stands to the other kind (integer hashes only: the same on every client). The renderer draws the kind
// stored in the tree's variant (bit 8 = kind known, bit 4 = pine)
function treeIsPine(map, tx, tz, seed) {
  const N = map.size, W = N + 1, H = map.heights, i = tz * W + tx;
  const y = (H[i] + H[i + 1] + H[i + W] + H[i + W + 1]) / 4;
  const hs = (x, z) => { let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(seed | 0, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const gx = tx / 20, gz = tz / 20, xi = Math.floor(gx), zi = Math.floor(gz); let fx = gx - xi, fz = gz - zi; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hs(xi, zi), b = hs(xi + 1, zi), c = hs(xi, zi + 1), d = hs(xi + 1, zi + 1), n = (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
  return y > 3.0 ? n >= 0.3 : n > 0.62;
}
// towers see and shoot farther every age after the Bronze Age (+1 tile per age: 7 -> 10 in the Industrial Age)
export const TOWER_AGE_RANGE = 1;
export const towerAgeBonus = (type, age) => (type === 'tower' ? Math.max(0, (age | 0) - 1) * TOWER_AGE_RANGE : 0);
// Shared weapon range formula for buildings and units (used by targeting, auto-acquire, attack-move, AI, range rings and UI).
// Castles always reach at least tower + 1; ranged siege (catapult, cannon, artillery; NOT ram) matches the owner's tower
// formula plus siege range techs (siegeeng).
export function effectiveRange(kind, type, p) {
  const m = p && p.mods, age = p ? p.age : 0;
  if (kind === 'building') {
    const d = BUILDINGS[type];
    if (!d || !(d.range > 0)) return 0;
    const base = d.range + ((m && m.towerRange) || 0) + towerAgeBonus(type, age);
    return type === 'castle' ? Math.max(base, effectiveRange('building', 'tower', p)) : base;   // (a castle reaches as far as a tower, so siege at equal techs trades with it and Kuşatma Mühendisliği wins)
  }
  const d = UNITS[type];
  if (!d || !(d.range > 0)) return 0;
  const mod = (m && m.range && m.range[d.cls]) || 0;
  if (d.cls === 'siege') return Math.max(d.range, effectiveRange('building', 'tower', p)) + mod;
  // (owner 2026-12-11: "gemilerin menzilleri kulelerle aynı olmalı") warships reach at least as far as the owner's tower
  if (d.cls === 'ship') return Math.max(d.range, effectiveRange('building', 'tower', p)) + mod;
  return d.range + mod;
}
// commands a client may send over the network (Game.execCommand); the app may wrap these on the instance
export const CMD_METHODS = ['cmdMove', 'cmdAttack', 'cmdGather', 'cmdBuild', 'cmdRepair', 'cmdStop', 'cmdExplore', 'cmdBoard', 'cmdUnload', 'cmdReturn', 'placeBuilding', 'placeLine', 'train', 'research', 'ageUp', 'cancelQueue', 'cmdQueueFront', 'cmdUnitQueue', 'setRally', 'trade', 'deleteEntity', 'cmdOpenGate', 'cmdTribute', 'cmdGroup', 'cmdStance', 'cmdFormation', 'cmdAttackMove', 'cmdPatrol', 'cmdRotateBuilding', 'cmdMoveBuilding', 'cmdTownBell', 'cmdSurrender'];
const CMD_SET = new Set(CMD_METHODS);
// buildings turn in quarter turns (b.rot 0..3, view only: footprints are square), except these
export const NO_ROTATE = new Set(['wall', 'gate', 'farm', 'rail', 'tower', 'dock']);   // (the renderer never turns a tower or a dock)
// buildings that cannot be moved after construction (line / segment pieces and fortifications)
export const NO_MOVE = new Set(['wall', 'gate', 'rail', 'tower', 'castle']);
export const MOVE_RANGE = 36;
export const LEFT_DEFEAT_S = 60;
// open-ended orders never finish on their own, so they stay at the tail of a unit's shift queue
export const isOpenOrder = (q) => !!q && (q.type === 'gather' || q.type === 'trade' || q.type === 'fish' || (q.type === 'move' && !!q.pat));
export const unitOrderKey = (o) => !o ? '' : (o.type || '') + ':' + (o.targetId ?? '') + ':' + (o.x != null ? (o.x | 0) : '') + ',' + (o.z != null ? (o.z | 0) : '');
const MOVE_ENEMY_GAP = 14, MOVE_UNIT_GAP = 10, MOVE_HIT_T = 10;
// peace time choices in minutes (0 = none; owner approved 2026-11-29)
export const PEACE_OPTS = [0, 10, 20, 30, 45];
// (owner 2026-11-30) game speed: gathering and production (training, building, research, age-ups) for every player,
// the AI included; combat and movement are unchanged. 1 = normal (the speed before this option).
export const ECO_SPEEDS = [0.5, 0.75, 1, 1.5, 2];
const rotQ = v => (Number.isInteger(v) ? v & 3 : 0);
const _strH = new Map();
function strHash(s) { let h = _strH.get(s); if (h !== undefined) return h; h = 2166136261; const t = String(s); for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); h >>>= 0; _strH.set(s, h); return h; }
// run-length code for small-valued grids (team vision): flat [value, count, value, count, ...]
function rleEncode(g) { const out = []; let i = 0; while (i < g.length) { const v = g[i]; let n = 1; while (i + n < g.length && g[i + n] === v) n++; out.push(v, n); i += n; } return out; }
// compact save helpers (2026-11-13, maps up to 512: a save was ~14 MB): heights as base64 Int16 (x1000),
// plain trees as short arrays IN PLACE in the entity list (the entity order is part of the simulation)
const TREE_KEYS = 'id,kind,type,owner,x,z,rot,hp,maxHp,dead,amount,maxAmount,variant,scale';
function b64FromBytes(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function bytesFromB64(b) { const s = atob(b), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
function packHeights(h) { const a = new Int16Array(h.length); for (let i = 0; i < h.length; i++) a[i] = Math.max(-32768, Math.min(32767, Math.round(h[i] * 1000))); return b64FromBytes(new Uint8Array(a.buffer)); }
function unpackHeights(b, len) { const u8 = bytesFromB64(b), a = new Int16Array(u8.buffer, u8.byteOffset, Math.min(len, u8.length >> 1)), out = new Float32Array(len); for (let i = 0; i < a.length; i++) out[i] = a[i] / 1000; return out; }
const isPlainTree = (e) => e.kind === 'resource' && e.type === 'tree' && Object.keys(e).join(',') === TREE_KEYS;
// the same test on a live entity, ignoring its '_rm' key (what serialize leaves out), without building strings
const TREE_KEY_ARR = TREE_KEYS.split(',');
function plainTreeKeys(e) { let i = 0; for (const k in e) { if (k === '_rm') continue; if (k !== TREE_KEY_ARR[i++]) return false; } return i === TREE_KEY_ARR.length; }
// a value as JSON.stringify + JSON.parse would give it back inside an array (NaN / Infinity / undefined -> null, -0 -> 0)
const jsonVal = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? (v === 0 ? 0 : v) : null) : v === undefined || typeof v === 'function' || typeof v === 'symbol' ? null : v);
const packTree = (e) => [e.id, e.x, e.z, e.rot, e.hp, e.maxHp, e.dead ? 1 : 0, e.amount, e.maxAmount, e.variant, e.scale];
const unpackTree = (a) => ({ id: a[0], kind: 'resource', type: 'tree', owner: -1, x: a[1], z: a[2], rot: a[3], hp: a[4], maxHp: a[5], dead: !!a[6], amount: a[7], maxAmount: a[8], variant: a[9], scale: a[10] });
// serializeText: the JSON text of a resource entity, kept per entity and reused while every key and value is the
// same (a 256 map has ~7000 trees; writing their numbers was most of a save). Plain trees: the packed array.
// -> the text, or null when the entity has a non-primitive value (the caller writes it the normal way)
const _resTxt = new WeakMap(), _warmIt = new WeakMap();
function resText(e) {
  const c = _resTxt.get(e);
  if (c) { const K = c.k, V = c.v; let i = 0, same = true; for (const k in e) { if (k === '_rm') continue; if (K[i] !== k || V[i] !== e[k]) { same = false; break; } i++; } if (same && i === K.length) return c.s; }
  const K = [], V = [];
  for (const k in e) { if (k === '_rm') continue; const v = e[k]; if (v !== null && (typeof v === 'object' || typeof v === 'function')) return null; K.push(k); V.push(v); }
  let s;
  if (e.type === 'tree' && plainTreeKeys(e)) s = JSON.stringify(packTree(e));
  else { const o = {}; for (let i = 0; i < K.length; i++) o[K[i]] = V[i]; s = JSON.stringify(o); }
  _resTxt.set(e, { k: K, v: V, s });
  return s;
}
// calls f(start, end) for every row span (flat indices, end exclusive) of the tiles whose centres lie within r of (x, z)
export function forDisc(N, x, z, r, f) {
  const r2 = r * r, z0 = Math.max(0, Math.ceil(z - 0.5 - r)), z1 = Math.min(N - 1, Math.floor(z - 0.5 + r));
  for (let tz = z0; tz <= z1; tz++) {
    const dz = tz + 0.5 - z, h2 = r2 - dz * dz; if (h2 < 0) continue;
    const h = Math.sqrt(h2), a = Math.max(0, Math.ceil(x - 0.5 - h)), b = Math.min(N - 1, Math.floor(x - 0.5 + h));
    if (a <= b) f(tz * N + a, tz * N + b + 1);
  }
}
function rleDecode(a, len) { const g = new Uint8Array(len); if (!Array.isArray(a)) return g; let i = 0; for (let k = 0; k + 1 < a.length && i < len; k += 2) { const v = a[k] | 0, n = a[k + 1] | 0; g.fill(v, i, Math.min(len, i + n)); i += n; } return g; }
// start spots (fractions of N) for cfg.players games: a ring, so consecutive players (sorted by team) sit side by side
const RING4 = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
const RING8 = [[0.2, 0.8], [0.14, 0.5], [0.2, 0.2], [0.5, 0.14], [0.8, 0.2], [0.86, 0.5], [0.8, 0.8], [0.5, 0.86]];
// map types (cfg.mapType; 'random' resolves from the seed in _generate)
export const MAP_TYPES = ['river', 'continent', 'highlands', 'plains', 'inlandsea', 'islands'];
// per-type terrain: base/amp hills, mountains (mt threshold, mg gain, mc cap), lakes (lt threshold, lg gain), river,
// start plateau (pi inner radius, po blend radius), forest share of open land (fs), grass variant threshold (vt), shape mask, sea border
const MAP_P = {
  river: { base: 0.45, amp: 2.2, mt: 0.63, mg: 45, mc: 5, lt: 0.33, lg: 30, river: true, pi: 9, po: 16, fs: 0.2, vt: 0.6 },
  continent: { base: 0.5, amp: 2.0, mt: 0.66, mg: 40, mc: 5, lt: 0.28, lg: 30, pi: 12, po: 20, fs: 0.2, vt: 0.6, shape: 'continent', border: true },
  highlands: { base: 0.8, amp: 2.0, mt: 0.66, mg: 45, mc: 5, lt: 0.2, lg: 30, ridge: true, pi: 9, po: 16, fs: 0.24, vt: 0.6 },
  // (owner 2026-12-11: map scripts, one landscape each) nile: a green river valley through open desert with mesas
  valley: { base: 1, amp: 0, mt: 9, mg: 0, mc: 0, lt: 0, lg: 0, pi: 9, po: 16, fs: 0, vt: 9 },
  nile: { base: 0.8, amp: 0, mt: 9, mg: 0, mc: 0, lt: 0, lg: 0, pi: 9, po: 16, fs: 0.1, vt: 9 },
  plains: { base: 0.75, amp: 1.0, mt: 9, mg: 0, mc: 0, lt: 0.31, lg: 25, pi: 9, po: 16, fs: 0.14, vt: 0.58 },
  inlandsea: { base: 0.5, amp: 2.0, mt: 0.67, mg: 40, mc: 5, lt: 0.25, lg: 30, pi: 12, po: 20, fs: 0.2, vt: 0.6, shape: 'inlandsea' },
  islands: { base: 0.55, amp: 1.6, mt: 0.7, mg: 40, mc: 4, lt: 0.2, lg: 30, pi: 12, po: 20, fs: 0.18, vt: 0.6, shape: 'islands', border: true },
};

class Events {
  constructor() { this.m = new Map(); }
  on(n, f) { if (!this.m.has(n)) this.m.set(n, []); this.m.get(n).push(f); return f; }
  off(n, f) { const a = this.m.get(n); if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } }
  emit(n, p) { const a = this.m.get(n); if (!a) return; for (const f of a.slice()) { try { f(p); } catch (err) { console.error('[event ' + n + ']', err); } } }
}

function makeMap(size, heights, tiles, blocked) {
  const N = size, V = N + 1;
  return {
    size: N, heights, tiles, blocked,
    heightAt(x, z) {
      x = Math.min(Math.max(x, 0), N - 0.0001); z = Math.min(Math.max(z, 0), N - 0.0001);
      const x0 = x | 0, z0 = z | 0, fx = x - x0, fz = z - z0, i = z0 * V + x0;
      const a = heights[i], b = heights[i + 1], c = heights[i + V], d = heights[i + V + 1];
      return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
    },
    isWalkable(tx, tz) {
      if (tx < 0 || tz < 0 || tx >= N || tz >= N) return false;
      const i = tz * N + tx, t = tiles[i];
      if (t === 4 || t === 5) return false;
      const b = blocked[i];
      return b === 0 || b === 2 || b === 3;
    },
  };
}

export class Game {
  constructor(cfg = {}, saved = null) {
    this.cfg = Object.assign({ mapSize: 128, enemies: 1, difficulty: 'normal', startRes: 'normal', startAge: 0, sandbox: false, seed: 12345, mapType: 'river', peaceTime: 0 }, cfg);
    const savedSize = saved && saved.map && Number.isInteger(saved.map.size) && saved.map.size > 0 ? saved.map.size : 0;
    this.cfg.mapSize = Number(this.cfg.mapSize);
    if (savedSize) this.cfg.mapSize = savedSize;
    else if (![96, 128, 160, 192, 256, 320, 384, 448, 512].includes(this.cfg.mapSize)) this.cfg.mapSize = 128;
    if (!MAP_P[this.cfg.mapType] && this.cfg.mapType !== 'random') this.cfg.mapType = 'river';
    const pt = Number(this.cfg.peaceTime);
    this.cfg.peaceTime = !this.cfg.tutorial && Number.isFinite(pt) && pt > 0 ? Math.min(180, pt) : 0;
    this.cfg.ecoSpeed = !this.cfg.tutorial && ECO_SPEEDS.includes(Number(this.cfg.ecoSpeed)) ? Number(this.cfg.ecoSpeed) : 1;
    // multiplayer: cfg.players [{kind, team, difficulty?, name?}] (index = player id), cfg.me = local human (view only)
    this.mp = !!this.cfg.mp;
    if (this.mp) this.cfg.sandbox = false;
    if (this.mp && 'tutorial' in this.cfg) delete this.cfg.tutorial;   // (the tutorial is single player only: see sim/tutorial.js)
    this.me = Math.max(0, this.cfg.me | 0);
    this.tick = 0;
    this.events = new Events();
    this.time = 0; this.nextId = 1; this.over = null;
    this.rs = (this.cfg.seed | 0) || 1;
    this.entities = new Map(); this.units = []; this.buildings = []; this.deer = []; this._angry = [];
    this.projectiles = []; this.players = [];
    this.fogVersion = 0; this._fogT = 0; this._winT = 2; this._uaT = 0; this._uaLast = -1e9; this._uaX = null; this._uaZ = 0; this._popWarnT = 0;
    const N = this.cfg.mapSize;
    this.fog = new Uint8Array(N * N);
    if (this.cfg.fog === 'explored') this.fog.fill(1);   // (explored map, owner 2026-11-15: the land is known from the start)
    this.resAt = new Int32Array(N * N);
    this._bAt = new Array(N * N).fill(null);
    this._bFogVer = 1;
    this._g = new Float32Array(N * N); this._st = new Int32Array(N * N); this._par = new Int32Array(N * N); this._stamp = 0;
    this._hn = []; this._hf = [];
    const hc = Math.ceil(N / CELL); this._hc = hc; this._cells = []; for (let i = 0; i < hc * hc; i++) this._cells.push([]);
    this._dirtyCells = [];
    if (saved) this._restore(saved); else this._generate();
    this._initTeams();
    this.ais = [];
    for (const p of this.players) if (p.isAI && !this.cfg.tutorial) { try { this.ais.push(new AIController(this, p.id, p.difficulty || this.cfg.difficulty)); } catch (err) { console.error('AI init', err); } }
    const noQuests = { list: [], update() {}, serialize() { return null; }, load() {} };
    // (owner 2026-11-20: the quests are gone - the story tutorial teaches the game now; no hidden rewards either)
    if (this.mp || !this.cfg.tutorial) this.quests = noQuests;
    else try { this.quests = new TutorialSystem(this); if (!saved) this.quests.setup(); } catch (err) {
      // a broken tutorial falls back to a normal game (win check and AI back on) instead of one that can never end
      console.error('Tutorial init', err); this.quests = noQuests; delete this.cfg.tutorial;
      for (const p of this.players) if (p.isAI) { try { this.ais.push(new AIController(this, p.id, p.difficulty || this.cfg.difficulty)); } catch (e2) { console.error('AI init', e2); } }
    }
    void QuestSystem;
    if (saved) {
      try { if (saved.quests) this.quests.load(saved.quests); } catch (err) { console.error(err); }
      (saved.ais || []).forEach((o, i) => { try { if (o && this.ais[i]) this.ais[i].load(o); } catch (err) { console.error(err); } });
    }
    if (this._tvRestored) {
      // exact team grids came with the save: only build the local view copy, the sim keeps its own cadence
      this._tvRestored = false;
      const N = this.map.size;
      for (const p of this.players) if (!p.spectator && !this._tv.has(p.team)) this._tv.set(p.team, new Uint8Array(N * N));
      if (this.players[this.me] && this.players[this.me].spectator) this.fog.fill(2);
      else { const mine = this._tv.get(this.teamOf(this.me)); if (mine) this.fog.set(mine); }
      this.fogVersion++;
    } else this._updateFog();
  }

  rand() { let t = (this.rs += 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

  // ---------- players / teams ----------
  _cfgPlayers() { const cp = this.cfg.players; return Array.isArray(cp) && cp.length ? cp.slice(0, 8) : null; }
  // fills team/kind/name for every player (legacy cfg and old saves: player 0 human on team 1, every AI on team 2)
  _initTeams() {
    const cp = this._cfgPlayers();
    for (const p of this.players) {
      const c = cp && cp[p.id];
      if (p.spectator || (c && c.spectator && !p.isAI)) { p.spectator = true; p.team = 0; }
      if (p.team == null) p.team = c && c.team != null ? Math.max(0, Math.min(15, c.team | 0)) : (p.isAI ? 2 : 1);
      if (!p.kind) p.kind = p.isAI ? 'ai' : 'human';
      if (p.name == null) p.name = (c && c.name) ? String(c.name).slice(0, 24) : (p.isAI ? 'Bilgisayar ' + p.id : 'Oyuncu ' + (p.id + 1));
      if (p.difficulty == null && c && c.difficulty) p.difficulty = c.difficulty;
    }
    this._tm = new Int16Array(Math.max(8, this.players.length)).fill(-1);
    for (const p of this.players) this._tm[p.id] = p.spectator ? -1 : p.team;
    if (this.me >= this.players.length) this.me = 0;
  }
  teamOf(pid) { return pid >= 0 && pid < this._tm.length ? this._tm[pid] : -1; }
  isAlly(a, b) { if (a === b) return a >= 0; if (!(a >= 0) || !(b >= 0)) return false; const ta = this.teamOf(a); return ta >= 0 && ta === this.teamOf(b); }
  // u's owner may fight e: a rival, or a live wild predator (any player)
  _foe(owner, e) { return this.isEnemy(owner, e.owner) || (!!e.live && owner >= 0); }
  isEnemy(a, b) { if (a === b || !(a >= 0) || !(b >= 0)) return false; const ta = this.teamOf(a), tb = this.teamOf(b); return ta >= 0 && tb >= 0 && ta !== tb; }
  // peace time (cfg.peaceTime in minutes): no team can attack or damage another team until time reaches peaceTime * 60
  peaceRemaining() { const pt = this.cfg.peaceTime || 0; return pt > 0 ? Math.max(0, pt * 60 - this.time) : 0; }
  // the game speed multiplier (cfg.ecoSpeed, see ECO_SPEEDS); old saves have none: normal
  eco() { const e = this.cfg.ecoSpeed; return e > 0 ? e : 1; }
  isPeace() { const pt = this.cfg.peaceTime || 0; return pt > 0 && this.time < pt * 60; }
  _mpStarts(cp, N) {
    const np = cp.length, ring = np <= 4 ? RING4 : RING8, R = ring.length;
    const order = cp.map((c, i) => ({ i, t: (c && c.team) | 0 })).sort((a, b) => a.t - b.t || a.i - b.i);
    const starts = new Array(np);
    order.forEach((o, k) => { const f = ring[Math.round(k * R / np) % R]; starts[o.i] = [Math.round(f[0] * N), Math.round(f[1] * N)]; });
    return starts;
  }
  // unsigned 32-bit FNV-style hash over simulation state only (no fog, no cfg.me, no view data)
  hash() {
    let h = 2166136261;
    const mix = v => { h = Math.imul(h ^ (v | 0), 16777619); };
    mix(this.tick); mix(this.rs); mix(this.nextId); mix(this.units.length); mix(this.buildings.length); mix(this.projectiles.length);
    for (const e of this.entities.values()) {
      mix(e.id); mix(strHash(e.type)); mix(e.owner); mix(Math.round(e.x * 100)); mix(Math.round(e.z * 100)); mix(Math.round((e.hp || 0) * 10));
      if (e.kind === 'resource') mix(Math.round((e.amount || 0) * 10)); else if (e.dead) mix(7);
      if (e.garrisoned) mix(e.garrisoned);
    }
    for (const p of this.players) { mix(p.age); mix(p.pop); mix(p.defeated ? 1 : 0); mix(p.left ? 1 : 0); for (const k of ['food', 'wood', 'stone', 'gold']) mix(Math.round((p.res[k] || 0) * 10)); }
    for (const a of this.ais) mix(a.rs);
    return h >>> 0;
  }
  // run fn with the plain prototype command methods (the app may have wrapped them on the instance to route
  // the local player's input through the network; the simulation itself and the AIs must never hit those wrappers)
  _sim(fn) {
    if (this._inSim) return fn();
    let saved = null;
    for (const m of CMD_METHODS) if (Object.prototype.hasOwnProperty.call(this, m)) { try { const f = this[m]; if (delete this[m]) (saved || (saved = {}))[m] = f; } catch (err) { /* non-configurable: leave it */ } }
    this._inSim = true;
    try { return fn(); } finally { this._inSim = false; if (saved) for (const m in saved) this[m] = saved[m]; }
  }
  // one whitelisted command on behalf of player pid; ids not owned by pid are dropped, owner args forced to pid
  execCommand(pid, method, args) {
    pid = pid | 0;
    if (!CMD_SET.has(method) || !this.players[pid] || this.players[pid].left || this.players[pid].spectator || this.players[pid].defeated) return false;
    const a = Array.isArray(args) ? args.slice() : [];
    const own = id => { const e = this.entities.get(id); return !!e && e.owner === pid && !e.dead; };
    // (each id once: a repeated id queued the same order once per copy; the raw list is capped first, pop is 1000)
    const ids = v => Array.isArray(v) ? [...new Set(v.slice(0, 5000))].filter(own) : [];
    const fin = v => typeof v === 'number' && Number.isFinite(v);
    // a type name must be the table's own key: 'constructor' / '__proto__' made NaN buildings out of Object.prototype
    const key = (tbl, v) => typeof v === 'string' && Object.hasOwn(tbl, v);
    switch (method) {
      case 'cmdMove': case 'cmdAttackMove': case 'cmdPatrol':   // (cmdMove's 5th argument, the mode, stays internal)
        a[0] = ids(a[0]); if (!a[0].length || !fin(a[1]) || !fin(a[2])) return false;
        // 6th: the facing a right-drag set ([dx, dz], cmdMove only); the mode (5th) stays internal
        if (method === 'cmdMove' && Array.isArray(a[5]) && fin(a[5][0]) && fin(a[5][1])) { a[4] = null; a[5] = [a[5][0], a[5][1]]; a.length = 6; } else if (a.length > 4) a.length = 4; break;
      case 'cmdStance': a[0] = ids(a[0]); if (!a[0].length || !STANCES.includes(a[1])) return false; break;
      case 'cmdFormation': a[0] = ids(a[0]); if (!a[0].length || !FORMATIONS.includes(a[1])) return false; break;
      case 'cmdAttack': case 'cmdGather': case 'cmdBuild': case 'cmdRepair': case 'cmdStop': case 'cmdExplore': case 'cmdBoard': case 'cmdReturn':
        a[0] = ids(a[0]); if (!a[0].length) return false; break;
      case 'cmdUnload': if (!own(a[0]) || !fin(a[1]) || !fin(a[2])) return false; break;
      case 'train': if (!own(a[0]) || !key(UNITS, a[1])) return false; break;
      case 'research': if (!own(a[0]) || !key(TECHS, a[1])) return false; break;
      case 'cancelQueue': if (!own(a[0]) || !Number.isInteger(a[1]) || a[1] < 0) return false; break;
      case 'cmdQueueFront': if (!own(a[0]) || !Number.isInteger(a[1]) || a[1] < 1) return false; break;
      case 'cmdUnitQueue': if (!own(a[0]) || (a[1] !== 'cancel' && a[1] !== 'front') || !Number.isInteger(a[2]) || a[2] < 0) return false; if (typeof a[3] === 'string' && a[3].length <= 64) a.length = 4; else a.length = 3; break;
      case 'ageUp': case 'deleteEntity': case 'cmdOpenGate': if (!own(a[0])) return false; break;
      case 'setRally': if (!own(a[0]) || !fin(a[1]) || !fin(a[2])) return false; break;
      case 'placeBuilding': a[0] = pid; if (!key(BUILDINGS, a[1])) return false; a[4] = ids(a[4] || []); a[5] = typeof a[5] === 'number' ? rotQ(a[5]) : !!a[5]; a[6] = rotQ(a[6]); a.length = 7; break;
      case 'placeLine': a[0] = pid; if (!key(BUILDINGS, a[1]) || !Array.isArray(a[2])) return false; a[2] = a[2].slice(0, 200); a[3] = ids(a[3] || []); break;
      case 'trade': a[0] = pid; if (!key(TRADE_VAL, a[1]) || !key(TRADE_VAL, a[2])) return false; break;
      case 'cmdTribute': case 'cmdGroup': a[0] = pid; break;
      case 'cmdRotateBuilding': a[0] = pid; if (!own(a[1])) return false; a.length = 2; break;
      case 'cmdMoveBuilding': a[0] = pid; if (!own(a[1]) || !fin(a[2]) || !fin(a[3])) return false; a[2] = a[2] | 0; a[3] = a[3] | 0; a[4] = a[4] == null ? null : rotQ(a[4]); a.length = 5; break;
      case 'cmdTownBell': a[0] = pid; a.length = 1; break;
      case 'cmdSurrender': a[0] = pid; a.length = 1; break;
    }
    try { return this._sim(() => Game.prototype[method].apply(this, a)); } catch (err) { console.error('[execCommand ' + method + ']', err); return false; }
  }
  // mark a disconnected human as gone (agreed turn, same on every client): defeated after LEFT_DEFEAT_S so they do not block victory
  markLeft(pid) { const p = this.players[pid]; if (!p || p.left) return false; p.left = true; delete p.idle; p.leftT = this.time; return true; }
  // an AI takes over a human's civilization (continuing a saved match without that player); same on every client
  convertToAI(pid, difficulty = 'normal') {
    const p = this.players[pid];
    if (!p || p.isAI || p.spectator) return false;
    const d = ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal';
    p.isAI = true; p.kind = 'ai'; p.left = false; delete p.leftT; delete p.idle; p.difficulty = d;
    const cp = this._cfgPlayers();
    if (cp && cp[pid]) { this.cfg.players = this.cfg.players.slice(); this.cfg.players[pid] = Object.assign({}, cp[pid], { kind: 'ai', difficulty: d }); }
    try { this.ais.push(new AIController(this, pid, d)); } catch (err) { console.error('AI init', err); return false; }
    this.ais.sort((a, b) => a.pid - b.pid);   // same order as a fresh load (players order), so saves map back
    return true;
  }
  // continue a saved multiplayer match: r = {humans:[pid], idle:[pid], ai:[[pid, difficulty]]}
  // humans who came back play on, absent humans stay idle (marked left + idle, no forfeit timer) or are taken over by an AI
  applyResume(r) {
    if (!r) return;
    for (const i of r.humans || []) { const p = this.players[i]; if (p && !p.isAI) { p.left = false; delete p.leftT; delete p.idle; } }
    for (const i of r.idle || []) { const p = this.players[i]; if (p && !p.isAI) { p.left = true; p.idle = true; delete p.leftT; } }
    for (const e of r.ai || []) if (Array.isArray(e)) this.convertToAI(e[0] | 0, e[1]);
  }

  // ---------- generation ----------
  _generate() {
    const cfg = this.cfg, N = cfg.mapSize, V = N + 1, seed = cfg.seed | 0;
    const heights = new Float32Array(V * V), tiles = new Uint8Array(N * N), blocked = new Uint8Array(N * N);
    this.map = makeMap(N, heights, tiles, blocked);
    const hsh = (x, y, s) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const vn = (x, y, s) => { const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = hsh(xi, yi, s), b = hsh(xi + 1, yi, s), c = hsh(xi, yi + 1, s), d = hsh(xi + 1, yi + 1, s); return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; };
    const fbm = (x, y, s) => vn(x, y, s) * 0.5 + vn(x * 2, y * 2, s + 7) * 0.27 + vn(x * 4, y * 4, s + 13) * 0.15 + vn(x * 8, y * 8, s + 19) * 0.08;
    const cp = this._cfgPlayers();
    const np = cp ? cp.length : 1 + Math.max(0, Math.min(3, cfg.enemies | 0));
    const fr = [[0.2, 0.2], [0.8, 0.8], [0.8, 0.2], [0.2, 0.8]];
    let starts = []; for (let i = 0; i < 4; i++) starts.push([Math.round(fr[i][0] * N), Math.round(fr[i][1] * N)]);
    const startByPid = new Array(np);
    if (cp && !cfg.spFfa) {
      const activeIdx = [], activeCp = [];
      for (let i = 0; i < np; i++) if (!(cp[i] && cp[i].spectator && cp[i].kind !== 'ai')) { activeIdx.push(i); activeCp.push(cp[i]); }
      starts = activeCp.length ? this._mpStarts(activeCp, N) : [];
      activeIdx.forEach((pid, k) => { startByPid[pid] = starts[k]; });
    } else for (let i = 0; i < np; i++) startByPid[i] = starts[i];
    const na = cp && !cfg.spFfa ? starts.length : np;
    const ph = (seed % 7);
    const rx = z => N / 2 + dsin(z * 0.07 + ph) * N * 0.07 + dsin(z * 0.023 + ph * 2) * N * 0.04;
    const sDist = (x, z) => { let m = 1e9; for (const s of starts) { const d = dhypot(x - s[0], z - s[1]); if (d < m) m = d; } return m; };
    // map type: 'random' picks from the seed only (same on every client), written back so saves / UI see the real type
    let mt = cfg.mapType;
    if (mt === 'random') mt = MAP_TYPES[Math.min(MAP_TYPES.length - 1, (hsh(seed, 7331, 911) * MAP_TYPES.length) | 0)];
    if (!MAP_P[mt]) mt = 'river';
    cfg.mapType = mt;
    if (mt === 'nile' && (!cfg.climate || cfg.climate === 'random')) cfg.climate = 'nile';
    // (owner 2026-12-11: towns must not always sit in the same corners) script maps place single-player towns as
    // 0 A.D. does (playerPlacementCircle): on a circle round the centre, turned by a seeded angle, its radius and
    // each town's spot nudged a little - opponents still face each other across the map
    const useScript = !cfg.tutorial;   // every map type is built by the new map scripts (src/sim/mapscript.js)
    if (useScript && !(cp && !cfg.spFfa)) {
      const a0 = hsh(seed, 3101, 7) * 6.2832, rr = N * (0.29 + hsh(seed, 3103, 7) * 0.08), order = [0, 2, 1, 3];
      for (let i = 0; i < 4; i++) {
        const an = a0 + order[i] * 1.5708 + (hsh(seed, 3110 + i, 7) - 0.5) * 0.5, r = rr * (0.9 + hsh(seed, 3120 + i, 7) * 0.2);
        starts[i] = [Math.max(24, Math.min(N - 24, Math.round(N / 2 + dcos(an) * r))), Math.max(24, Math.min(N - 24, Math.round(N / 2 + dsin(an) * r)))];
      }
      // (owner 2026-12-12) the main menu's village sits a seeded few tiles off the middle, so the map's edge never
      // shows behind it (same small map, nothing more to load); its rival keeps its far spot
      if (cfg.demo) { const a = hsh(seed, 3130, 7) * 6.2832, d = N * (0.03 + hsh(seed, 3131, 7) * 0.05); starts[0] = [Math.round(N / 2 + dcos(a) * d), Math.round(N / 2 + dsin(a) * d)]; }
      for (let i = 0; i < np; i++) startByPid[i] = starts[i];
    }
    const P = MAP_P[mt], riv = mt === 'river', SEA = -1.3, H = N / 2;
    const sstep = (a, b, x) => { let t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    // non-river plateaus: per start, the inner radius stays clear of the map border (sea border must not cut it)
    // (the flat settling ground around a start: 1.7x since 2026-11-13, sized for the bigger buildings and a town around them)
    const plat = starts.map(s => { const bd = Math.min(s[0], s[1], N - s[0], N - s[1]); const pi = Math.max(6, Math.min(Math.round(P.pi * 1.7), bd - 4)); return [s[0], s[1], pi, pi + (P.shape ? 6 : Math.round((P.po - P.pi) * 1.7))]; });   // (sea maps: a short blend, the sea comes close)
    // shape mask: 0 = keep terrain, 1 = open sea
    const shape = !P.shape ? null : P.shape === 'continent' ? (vx, vz) => {
      const dx = Math.abs(vx - H) / H, dz = Math.abs(vz - H) / H, r = Math.max(dx, dz) * 0.55 + dhypot(dx, dz) * 0.45;
      return sstep(0.52, 0.68, r + (fbm(vx / N * 5 + 400, vz / N * 5 + 400, seed + 5) - 0.5) * 0.5);
    } : P.shape === 'inlandsea' ? (vx, vz) => {
      const r = dhypot(vx - H, vz - H) / H;
      return 1 - sstep(0.68, 0.8, r + (fbm(vx / N * 5 + 400, vz / N * 5 + 400, seed + 5) - 0.5) * 0.45);
    } : (() => { // islands: low-frequency fbm with edge falloff, thresholded at a fixed quantile (stable land share)
      const iq = new Float32Array(V * V);
      for (let vz = 0; vz < V; vz++) for (let vx = 0; vx < V; vx++) iq[vz * V + vx] = fbm(vx / N * 4 + 600, vz / N * 4 + 600, seed + 6) - (1 - sstep(0, 0.14, Math.min(vx, vz, N - vx, N - vz) / N)) * 0.3;
      // ~36 % land overall (2026-11-25: was 44 %, the sea looked token): the start plateaus count first, the threshold is the quantile of the rest
      const out = []; for (let vz = 0; vz < V; vz++) for (let vx = 0; vx < V; vx++) if (!plat.some(s => dhypot(vx - s[0], vz - s[1]) < (s[2] + s[3]) / 2)) out.push(iq[vz * V + vx]);
      out.sort((a, b) => b - a); const thr = out[Math.max(0, Math.min(out.length - 1, Math.round(V * V * 0.36) - (V * V - out.length)))] ?? 9;
      return (vx, vz) => 1 - sstep(thr - 0.03, thr + 0.03, iq[vz * V + vx]);
    })();
    // (owner 2026-12-11: "çık şu eski harita mantığından") every game draws its own mix of landforms from the seed:
    // rivers crossing at any angle and winding, mountain ranges with passes, lakes. The start grounds are flattened
    // afterwards as before and _mapConnect still links every start, so no one is boxed in.
    const FX = [];
    if (!useScript && mt !== 'islands' && !cfg.tutorial) {   // (the tutorial keeps its fixed map)
      const fr = (k) => hsh(seed, 2100 + k, 97);
      const nRiv = (riv ? 0 : (fr(1) < 0.55 ? 1 : 0)) + (fr(2) < 0.3 ? 1 : 0);
      for (let k = 0; k < nRiv; k++) { const ang = fr(10 + k) * Math.PI, off = (fr(20 + k) - 0.5) * N * 0.5; FX.push({ t: 'r', cx: dcos(ang), cz: dsin(ang), off, amp: N * (0.04 + fr(30 + k) * 0.08), fq: 0.02 + fr(40 + k) * 0.04, ph: fr(50 + k) * 6.28, w: 1.8 + fr(60 + k) * 1.6 }); }
      const nRange = fr(3) < 0.65 ? 1 + (fr(4) < 0.35 ? 1 : 0) : 0;
      for (let k = 0; k < nRange; k++) { const ang = fr(70 + k) * Math.PI, off = (fr(80 + k) - 0.5) * N * 0.6; FX.push({ t: 'm', cx: dcos(ang), cz: dsin(ang), off, amp: N * (0.03 + fr(90 + k) * 0.06), fq: 0.015 + fr(100 + k) * 0.03, ph: fr(110 + k) * 6.28, w: 5 + fr(120 + k) * 6, ht: 3.5 + fr(130 + k) * 2.5 }); }
      const nLake = (fr(5) * 4) | 0;
      for (let k = 0; k < nLake; k++) FX.push({ t: 'l', x: N * (0.15 + fr(140 + k) * 0.7), z: N * (0.15 + fr(150 + k) * 0.7), r: 4 + fr(160 + k) * 9 });
    }
    // signed distance across a winding line (u: along it, v: across it)
    // nile script: one great river (roughly across the map, seeded angle and bends), its floodplain, then desert
    const NL = mt === 'nile' ? { cx: 0, cz: 0, off: (hsh(seed, 2301, 5) - 0.5) * N * 0.12, amp: N * (0.05 + hsh(seed, 2302, 5) * 0.05), fq: 0.025 + hsh(seed, 2303, 5) * 0.02, ph: hsh(seed, 2304, 5) * 6.28 } : null;
    if (NL) { const a = Math.PI / 2 + (hsh(seed, 2305, 5) - 0.5) * 0.6; NL.cx = dcos(a); NL.cz = dsin(a); }
    const nileD = NL ? new Float32Array(V * V) : null;
    const dr0 = (dv, w) => (dv - w) / 2.5;
    const fxLine = (F, vx, vz) => { const px = vx - H, pz = vz - H, u = px * F.cx + pz * F.cz, v = -px * F.cz + pz * F.cx - F.off; return [u, v - dsin(u * F.fq + F.ph) * F.amp - dsin(u * F.fq * 2.3 + F.ph * 1.7) * F.amp * 0.35]; };
    // map scripts build the whole landscape themselves (src/sim/mapscript.js); the old noise terrain is skipped
    const SCR = !useScript ? null : mt === 'nile' ? scriptNile : (o) => scriptLand(mt, o);
    if (!SCR) for (let vz = 0; vz < V; vz++) for (let vx = 0; vx < V; vx++) {
      let h = P.base + fbm(vx / N * 5, vz / N * 5, seed) * P.amp;
      const m = fbm(vx / N * 3 + 50, vz / N * 3 + 50, seed + 1);
      if (m > P.mt) h += Math.min(P.mc, (m - P.mt) * P.mg);
      const l = fbm(vx / N * 4 + 100, vz / N * 4 + 100, seed + 2);
      if (l < P.lt) h -= (P.lt - l) * P.lg;
      if (P.ridge) { // winding ridges along a noise contour, broken by passes
        const rr = 1 - Math.abs(fbm(vx / N * 3.5 + 700, vz / N * 3.5 + 700, seed + 7) - 0.5) * 2;
        // (2026-11-13: lower, softer ridges with more and wider passes - they stood like walls and boxed starts in)
        if (rr > 0.9) h += Math.min(3.6, (rr - 0.9) * 45) * sstep(0.42, 0.58, vn(vx / N * 8 + 800, vz / N * 8 + 800, seed + 8));
      }
      if (NL) {
        const [u, v] = fxLine(NL, vx, vz), dv = Math.abs(v), band = 9 + vn(u * 0.04 + 40, 3, seed + 51) * 9, w = 2.8;
        nileD[vz * V + vx] = dv - band;
        if (dv < w + 2.5) { const ford = ((u + 4000) % 30) < 6; const dep = ford ? -0.15 : -0.9; const t = Math.max(0, (dr0(dv, w))); h = dep + (0.55 - dep) * t; }
        else {
          const plain = 0.55 + Math.min(1, (dv - w) / band) * 0.3 + (vn(vx / N * 20, vz / N * 20, seed + 52) - 0.5) * 0.1;
          const du = vn(u * 0.02 + 70, v * 0.16, seed + 53), dune = (1 - Math.abs(du * 2 - 1)) * (1 - Math.abs(du * 2 - 1)) * 1.7;
          const m = fbm(vx / N * 6 + 1500, vz / N * 6 + 1500, seed + 54), mesa = m > 0.6 ? Math.min(3.6, (m - 0.6) * 45) : 0;
          const t = sstep(band, band + 8, dv); h = plain + (0.85 + dune + mesa - plain) * t;
        }
      }
      for (const F of FX) {
        if (F.t === 'm') { const [u, v] = fxLine(F, vx, vz), dv = Math.abs(v); if (dv < F.w) { const pass = sstep(0.38, 0.55, vn(u * 0.03 + 900, F.ph * 10, seed + 31)); const k = 1 - dv / F.w; h += F.ht * k * k * (3 - 2 * k) * pass * (0.7 + vn(vx / N * 14 + 950, vz / N * 14, seed + 33) * 0.6); } }
        else if (F.t === 'l') { const d = dhypot(vx - F.x, vz - F.z) / F.r + (fbm(vx / N * 9 + 970, vz / N * 9, seed + 35) - 0.5) * 0.6; if (d < 1.4) h = Math.min(h, -0.9 + (h + 0.9) * sstep(0.75, 1.4, d)); }
        else if (F.t === 'r') { const [u, v] = fxLine(F, vx, vz), dr = Math.abs(v); if (dr < F.w + 2.5) { const ford = ((u + 4000) % 26) < 6; const dep = ford ? -0.15 : -0.9; const t = Math.max(0, (dr - F.w) / 2.5); h = dep + (Math.min(h, 1.2) - dep) * t; } }
      }
      if (P.river) {
        const dr = Math.abs(vx - rx(vz)), w = 2.2;
        if (dr < w + 2.5) { const ford = (vz % 26) < 6; const dep = ford ? -0.15 : -0.9; const t = Math.max(0, (dr - w) / 2.5); h = dep + (Math.min(h, 1.2) - dep) * t; }
      }
      if (shape) h += (SEA - h) * shape(vx, vz);
      if (riv) {
        const ds = sDist(vx, vz);
        // (river start ground widened 1.7x with the bigger buildings, 2026-11-13: 9..16 -> 15..27)
        if (ds < 27) { let t = Math.max(0, Math.min(1, (ds - 15) / 12)); t = t * t * (3 - 2 * t); h = 1.0 + (h - 1.0) * t; }
      } else {
        let t = 1; const pn = P.shape ? 1 + (fbm(vx / N * 9 + 900, vz / N * 9 + 900, seed + 9) - 0.5) * 0.7 : 1; for (const s of plat) { const d = dhypot(vx - s[0], vz - s[1]) * pn; if (d < s[3]) t = Math.min(t, sstep(s[2], s[3], d)); }
        if (t < 1) h = 1.0 + (h - 1.0) * t;
      }
      if (P.border) { const bd = Math.min(vx, vz, N - vx, N - vz); if (bd < 3) h += (SEA - h) * (bd < 2 ? 1 : 0.6); }
      if (h < -1.5) h = -1.5; if (h > 7) h = 7;
      if (h >= -0.02 && h < 0.2) h = 0.2;
      heights[vz * V + vx] = h;
    }
    // (islands, owner 2026-11-25: no land link between players at all - war there is by ship only)
    if (SCR) this.map.outer = SCR({ N, V, seed, starts: starts.slice(0, na), heights, tiles, vn, fbm, sstep });   // (outer: the world beyond the edge, view only, not saved)
    else if (mt === 'islands') { this._mapSeparate(heights, N, starts.slice(0, na), SEA); this._mapBalanceIslands(heights, N, starts.slice(0, na), SEA, seed, fbm); }
    else this._mapConnect(heights, N, starts.slice(0, na), seed, hsh);
    // Forests take a fixed share (P.fs) of the open land on every seed: the fbm threshold is the matching quantile,
    // so one seed cannot bury the map in trees. Forest is held back from the starts (none within FC0 tiles, thinning
    // in up to FC1) so every player has room to build a town; the start's own wood cluster sits inside that ring.
    // (only the starts in use: single-player keeps 4 corner spots even with fewer players)
    const live = starts.slice(0, na), aDist = (x, z) => { let m = 1e9; for (const s of live) { const d = dhypot(x - s[0], z - s[1]); if (d < m) m = d; } return m; };
    const FC0 = 18, FC1 = 28, fv = new Float64Array(N * N).fill(-9), cand = [], grassV = new Uint8Array(N * N);
    if (!SCR) for (let tz = 0; tz < N; tz++) for (let tx = 0; tx < N; tx++) {
      const i = tz * V + tx, ha = (heights[i] + heights[i + 1] + heights[i + V] + heights[i + V + 1]) / 4;
      let t = 0;
      if (ha < -0.4) t = 4; else if (ha < 0.05) t = 3; else if (ha < 0.38) t = 2; else if (ha > 3.3) t = 5;
      else {
        const sd = aDist(tx + 0.5, tz + 0.5);
        const ndz = nileD ? (nileD[i] + nileD[i + 1] + nileD[i + V] + nileD[i + V + 1]) / 4 : -1;
        if (sDist(tx + 0.5, tz + 0.5) >= (riv ? 8 : 13) && ndz < 0) {   // (inside that radius: open ground round the start)
          const v = fbm(tx / N * 7 + 200, tz / N * 7 + 200, seed + 3) - (sd < FC0 ? 9 : sd < FC1 ? (FC1 - sd) / (FC1 - FC0) * 0.18 : 0);
          fv[tz * N + tx] = v; cand.push(v);
        }
        if (fbm(tx / N * 6 + 300, tz / N * 6 + 300, seed + 4) > P.vt || ndz > 0) t = 1;
      }
      tiles[tz * N + tx] = t;
    }
    if (cand.length && P.fs > 0) {
      cand.sort((a, b) => a - b);
      // (solid groves since 2026-11-14: the grass lanes below cut ~1/5 of it, so the tree count stays about as before)
      const thr = cand[Math.min(cand.length - 1, Math.floor(cand.length * (1 - P.fs)))];
      for (let k = 0; k < N * N; k++) if (fv[k] > -5 && fv[k] >= thr) { grassV[k] = tiles[k]; tiles[k] = 6; }
    }
    // groves, not one mass (owner 2026-11-14: nearly all the wood stood as one solid block by his base): the forest
    // is cut along the edges of jittered Voronoi cells (GC tiles apart) by grass lanes about GW tiles wide, so every
    // wood is a copse of at most ~GC*GC tiles with open land between them (seeded hash only, no rand())
    if (!SCR) {
      const GC = 18, GW = 1.6, CN = Math.ceil(N / GC) + 1, sx = new Float64Array(CN * CN), sz = new Float64Array(CN * CN);
      for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) { sx[j * CN + i] = (i + 0.15 + hsh(i, j, seed + 41) * 0.7) * GC; sz[j * CN + i] = (j + 0.15 + hsh(i, j, seed + 43) * 0.7) * GC; }
      for (let tz = 0; tz < N; tz++) for (let tx = 0; tx < N; tx++) {
        const k = tz * N + tx; if (tiles[k] !== 6) continue;
        const x = tx + 0.5, z = tz + 0.5, ci = Math.floor(x / GC), cj = Math.floor(z / GC);
        let d1 = 1e9, d2 = 1e9;
        for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
          if (i < 0 || j < 0 || i >= CN || j >= CN) continue;
          const d = dhypot(x - sx[j * CN + i], z - sz[j * CN + i]); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        if (d2 - d1 < GW * 2) tiles[k] = grassV[k];   // (|d2 - d1| / 2 is about the distance to the cell edge)
      }
    }
    // fairness: every start needs FQ forest tiles within FR; one short of that gets up to two groves just outside
    // the town ring, in the direction where the forest noise is highest (so they join the map's own woods when they can)
    const GR = 5, GD = FC0 + GR + 0.5, FR = FC1 + 12, FQ = 120;
    const woodNear = st => { let n = 0; for (let tz = Math.max(0, st[1] - FR | 0); tz < Math.min(N, st[1] + FR); tz++) for (let tx = Math.max(0, st[0] - FR | 0); tx < Math.min(N, st[0] + FR); tx++) if (tiles[tz * N + tx] === 6 && dhypot(tx + .5 - st[0], tz + .5 - st[1]) < FR) n++; return n; };
    for (const st of live) for (let gi = 0; gi < 2; gi++) {
      if (woodNear(st) >= FQ) break;
      let bx = -1, bz = -1, bv = -1e9;
      for (let k = 0; k < 72; k++) {   // (24 directions at three distances: small islands may only have room further out)
        const an = (k % 24) / 24 * 6.283, gd = GD + ((k / 24) | 0) * 4, cx = st[0] + dcos(an) * gd, cz = st[1] + dsin(an) * gd;
        let n = 0, sv = 0;
        for (let dz = -GR; dz <= GR; dz++) for (let dx = -GR; dx <= GR; dx++) { const tx = Math.round(cx + dx), tz = Math.round(cz + dz); if (tx < 2 || tz < 2 || tx >= N - 2 || tz >= N - 2 || dhypot(dx, dz) > GR) continue; const t = tiles[tz * N + tx]; if ((t === 0 || t === 1) && aDist(tx + .5, tz + .5) >= FC0) { n++; sv += fbm(tx / N * 7 + 200, tz / N * 7 + 200, seed + 3); } }
        if (n < 24) continue;   // mostly water / rock / another town's ring
        const v = sv / n + n * 0.002 - ((k / 24) | 0) * 0.05; if (v > bv) { bv = v; bx = cx; bz = cz; }
      }
      if (bx < 0) continue;
      for (let dz = -GR; dz <= GR; dz++) for (let dx = -GR; dx <= GR; dx++) { const tx = Math.round(bx + dx), tz = Math.round(bz + dz); if (tx < 2 || tz < 2 || tx >= N - 2 || tz >= N - 2 || dhypot(dx, dz) > GR) continue; const t = tiles[tz * N + tx]; if ((t === 0 || t === 1) && aDist(tx + .5, tz + .5) >= FC0) { grassV[tz * N + tx] = t; tiles[tz * N + tx] = 6; } }
    }
    // forests come in groups (owner 2026-11-14: lone trees scattered round his base kept a 12x12 farm out): a forest
    // bit of fewer than FMIN touching tiles goes back to grass; the forest tiles left are solid wood (see below)
    {
      const FMIN = 8, lab = new Uint8Array(N * N), q = new Int32Array(N * N);
      for (let k0 = 0; k0 < N * N; k0++) {
        if (tiles[k0] !== 6 || lab[k0]) continue;
        let h = 0, t = 0; q[t++] = k0; lab[k0] = 1;
        while (h < t) { const c = q[h++], x = c % N, z = (c / N) | 0; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= N || Z >= N) continue; const j = Z * N + X; if (tiles[j] === 6 && !lab[j]) { lab[j] = 1; q[t++] = j; } } }
        if (t < FMIN) for (let k = 0; k < t; k++) tiles[q[k]] = grassV[q[k]];
      }
    }
    // (owner 2026-12-11: "dümdüz bir şey istemiyorum") rolling land: after the tiles are set, open land gets hills and
    // dips (broad swells plus smaller knolls), never on water, coast or rock and fading out around the town grounds, so
    // the tile layout and every start stay as they were; only the ground itself is no longer a table
    if (!cfg.tutorial && !SCR) {
      const RA = { plains: 1.6, river: 1.4, highlands: 1.2, continent: 1.5, inlandsea: 1.4, islands: 1.1 }[mt] || 1.3, RV = 0.55 + hsh(seed, 1401, 77) * 1.0, RF = 2.0 + hsh(seed, 1403, 79) * 3.0, KF = 7 + hsh(seed, 1405, 81) * 8;   // (every seed its own land: height, size and count of the swells)
      const land = (tx, tz) => { if (tx < 0 || tz < 0 || tx >= N || tz >= N) return false; const t = tiles[tz * N + tx]; return t !== 3 && t !== 4 && t !== 5; };
      for (let vz = 1; vz < N; vz++) for (let vx = 1; vx < N; vx++) {
        let ok = true; for (let dz = -3; dz <= 2 && ok; dz++) for (let dx = -3; dx <= 2 && ok; dx++) ok = land(vx + dx, vz + dz);
        if (!ok) continue;
        let cw = 1; for (const sp of live) { const d = dhypot(vx - sp[0], vz - sp[1]); if (d < 30) cw = Math.min(cw, sstep(16, 30, d)); }
        if (cw <= 0) continue;
        const broad = fbm(vx / N * RF + 1200, vz / N * RF + 1200, seed + 21), knoll = fbm(vx / N * KF + 1300, vz / N * KF + 1300, seed + 22);
        const r = Math.max(0, broad - 0.4) * 5.5 * RA * RV + Math.max(0, knoll - 0.55) * 2.6;
        const i = vz * V + vx; heights[i] = Math.min(5.2, heights[i] + r * cw);
      }
    }
    // players
    const sr = cfg.sandbox ? { food: 99999, wood: 99999, stone: 99999, gold: 99999 } : cfg.startRes === 'low' ? { food: 200, wood: 200, stone: 100, gold: 0 } : cfg.startRes === 'high' ? { food: 900, wood: 900, stone: 450, gold: 300 } : { food: 300, wood: 300, stone: 150, gold: 100 };
    for (let i = 0; i < np; i++) {
      const isSpec = !!(cp && cp[i] && cp[i].spectator && cp[i].kind !== 'ai');
      const stPos = isSpec ? [Math.round(N / 2), Math.round(N / 2)] : startByPid[i];
      const p = { id: i, isAI: !isSpec && (cp ? (cp[i] && cp[i].kind) === 'ai' : i > 0), color: PLAYER_COLORS[i], res: isSpec ? { food: 0, wood: 0, stone: 0, gold: 0 } : (cfg.sandbox && i > 0) ? { food: 300, wood: 300, stone: 150, gold: 100 } : { ...sr }, age: Math.max(0, Math.min(4, cfg.startAge | 0)), pop: 0, popCap: 0, techs: new Set(), pending: [], defeated: false, startX: stPos[0], startZ: stPos[1], ageProgress: 0, ageAt: 0,
        stats: { gathered: { food: 0, wood: 0, stone: 0, gold: 0 }, unitsTrained: 0, unitsLost: 0, kills: 0, buildingsBuilt: 0, buildingsLost: 0, razed: 0, techs: 0 } };
      if (isSpec) { p.spectator = true; p.team = 0; }
      this._mods(p); this.players.push(p);
    }
    // (owner 2026-12-12: "tüm dünyanın oksijenini biz sağlıyoruz") forest covers at most 12% of the land: past that,
    // whole woods go back to grass, picked by a slow seeded noise (lowest first) so no holes are punched in a wood
    {
      let landN = 0; const fo = [];
      for (let i = 0; i < N * N; i++) { const t = tiles[i]; if (t !== 3 && t !== 4) landN++; if (t === 6) fo.push(i); }
      const cap = Math.floor(landN * 0.12);
      if (fo.length > cap) {
        const nz = fo.map((i) => vn((i % N) / 14, ((i / N) | 0) / 14, seed + 4401));
        const ord = fo.map((_, k) => k).sort((a, b) => nz[a] - nz[b] || fo[a] - fo[b]);
        for (let k = 0; k < fo.length - cap; k++) tiles[fo[ord[k]]] = 0;
      }
    }
    // resources
    const land = (tx, tz) => { if (tx < 1 || tz < 1 || tx >= N - 1 || tz >= N - 1) return false; const t = tiles[tz * N + tx]; return (t === 0 || t === 1 || t === 6 || t === 2) && blocked[tz * N + tx] === 0 && !this.resAt[tz * N + tx]; };
    for (let tz = 1; tz < N - 1; tz++) for (let tx = 1; tx < N - 1; tx++) {
      const t = tiles[tz * N + tx]; const r = this.rand();
      if (sDist(tx + 0.5, tz + 0.5) < 10) continue;
      // (solid groves; no lone trees on open grass anywhere since 2026-11-14 - r is still drawn, one per tile as before)
      if (t === 6 && r >= 0) this._addRes('tree', tx, tz, 80);
    }
    // (start resources keep clear of the town centre and leave room to build camps next to them: none within TCR of
    // its middle - 3.5 tiles past its half, the clearance the 6x6 one had - so nothing lands in or hugs the 9x9 one)
    const TCH = BUILDINGS.towncenter.size / 2, TCR = TCH + 3.5, tcAt = s => [Math.round(s[0] - TCH) + TCH, Math.round(s[1] - TCH) + TCH];   // (the town centre's middle, see 'starting bases')
    const tcs = starts.map(tcAt), tDist = (x, z) => { let m = 1e9; for (const s of tcs) { const d = dhypot(x - s[0], z - s[1]); if (d < m) m = d; } return m; };
    const cluster = (type, cx, cz, n, rad, amount) => {
      if (type !== 'deer') return clump(type, cx, cz, n, rad, amount);
      let placed = 0; for (let k = 0; k < n * 8 && placed < n; k++) { const tx = Math.round(cx + (this.rand() * 2 - 1) * rad), tz = Math.round(cz + (this.rand() * 2 - 1) * rad); if (land(tx, tz) && tDist(tx + 0.5, tz + 0.5) > TCR) { this._addRes(type, tx, tz, amount); placed++; } } return placed;
    };
    // One compact clump (owner 2026-11-14: mines looked like scattered pebbles): it starts on the free tile nearest
    // (cx, cz) within rad and grows one tile at a time onto the free side neighbour that touches the most tiles of
    // the clump (seeded rand breaks ties), so the tiles touch each other with no gaps and read as one deposit / grove.
    const clump = (type, cx, cz, n, rad, amount) => {
      const ok = (x, z) => land(x, z) && tDist(x + 0.5, z + 0.5) > TCR;
      let sx = -1, sz = -1, sd = 1e9;
      for (let z = Math.floor(cz - rad - 1); z <= Math.ceil(cz + rad + 1); z++) for (let x = Math.floor(cx - rad - 1); x <= Math.ceil(cx + rad + 1); x++) { const d = dhypot(x + 0.5 - cx, z + 0.5 - cz); if (d <= rad + 1 && d < sd && ok(x, z)) { sd = d; sx = x; sz = z; } }
      if (sx < 0) return 0;
      const inC = new Set(), pts = [];
      const add = (x, z) => { this._addRes(type, x, z, amount); inC.add(z * N + x); pts.push(x, z); };
      add(sx, sz);
      const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      while (pts.length / 2 < n) {
        let bx = -1, bz = -1, bs = -1e9;
        for (let i = 0; i < pts.length; i += 2) for (const [dx, dz] of D4) {
          const x = pts[i] + dx, z = pts[i + 1] + dz; if (inC.has(z * N + x) || !ok(x, z)) continue;
          let nb = 0; for (const [ex, ez] of D4) if (inC.has((z + ez) * N + x + ex)) nb++;
          const sc = nb * 2 - dhypot(x + 0.5 - sx - 0.5, z + 0.5 - sz - 0.5) * 0.35 + this.rand() * 0.9;
          if (sc > bs) { bs = sc; bx = x; bz = z; }
        }
        if (bx < 0) break;
        add(bx, bz);
      }
      return pts.length / 2;
    };
    // (measured from the town centre's middle; 1.5 tiles further out than with the 6x6 one, whose half was 1.5 smaller)
    const RD = TCH - 3;
    for (let i = 0; i < starts.length; i++) {
      const s = tcs[i], a0 = this.rand() * 6.283;
      const at = (a, d) => [s[0] + dcos(a0 + a) * d, s[1] + dsin(a0 + a) * d];
      // other types: a cluster that mostly fell into water / rock is topped up at turned angles, a bit closer in
      const put = (type, a, d, n, rad, amount) => { d += RD; let q = at(a, d), got = cluster(type, q[0], q[1], n, rad, amount); for (let k = 1; k < 8 && got < (n + 1 >> 1); k++) { q = at(a + k * 0.8, Math.max(8.5 + RD, d - k * 0.6)); got += cluster(type, q[0], q[1], n - got, rad, amount); } };
      put('stone', 0, 11, 4, 1.6, 350);
      put('gold', 1.6, 12, 4, 1.6, 350);
      put('berries', 3.1, 9, 3, 1.5, 800);   // (owner 2026-11-15: 800 food a bush, three bushes)
      put('tree', 4.4, 10.5, 14, 3, 80);
      put('deer', 5.4, 11, 4, 2.5, 110);
    }
    const extra = Math.round(N / 9);
    for (let k = 0; k < extra * 4; k++) {
      let cx = 4 + this.rand() * (N - 8), cz = 4 + this.rand() * (N - 8);
      // wet maps: retry the centre a few times until it is on land (river keeps its old rand() sequence)
      if (!riv) for (let a = 0; a < 6 && !land(cx | 0, cz | 0); a++) { cx = 4 + this.rand() * (N - 8); cz = 4 + this.rand() * (N - 8); }
      if (sDist(cx, cz) < 18) continue;
      const m = k % 4;
      if (m === 0) cluster('stone', cx, cz, 3 + (this.rand() * 3 | 0), 1.8, 400);
      else if (m === 1) cluster('gold', cx, cz, 3 + (this.rand() * 3 | 0), 1.8, 400);
      else if (m === 2) cluster('berries', cx, cz, 3, 1.5, 800);
      else cluster('deer', cx, cz, 3, 3, 110);
    }
    // wild predators (2026-11-23): wolf packs of 2-3 and lone bears, few, on land near trees and far from every start
    {
      const nearTree = (x, z) => { for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const X = x + i, Z = z + j; if (X < 0 || Z < 0 || X >= N || Z >= N) continue; const id = this.resAt[Z * N + X]; if (id) { const r = this.entities.get(id); if (r && r.type === 'tree') return true; } } return false; };
      let packs = this.cfg.tutorial ? 0 : Math.max(1, Math.round(N / 64)), bears = this.cfg.tutorial ? 0 : Math.max(1, Math.round(N / 96));
      const pMin = Math.min(PRED_START, Math.max(18, N * PRED_START_K));
      for (let k = 0, tries = (packs + bears) * 12; k < tries && packs + bears > 0; k++) {
        const cx = (4 + this.rand() * (N - 8)) | 0, cz = (4 + this.rand() * (N - 8)) | 0;
        if (!land(cx, cz) || sDist(cx + 0.5, cz + 0.5) < pMin || !nearTree(cx, cz)) continue;
        if (packs > 0 && (bears <= 0 || k % 2 === 0)) { const n = 2 + (this.rand() * 2 | 0); for (let a = 0, put = 0; a < n * 6 && put < n; a++) { const x = cx + (this.rand() * 3 | 0) - 1, z = cz + (this.rand() * 3 | 0) - 1; if (land(x, z)) { this._addRes('wolf', x, z, PRED.wolf.food); put++; } } packs--; }
        else { this._addRes('bear', cx, cz, PRED.bear.food); bears--; }
      }
    }
    try { this._navGenFish(); } catch (err) { console.error('fish gen', err); }
    if (this.cfg.mapType !== 'islands') {
      this._ensureWalkable(live);
      if (this.cfg.mapType === 'highlands' || this.cfg.mapType === 'river') this._ensureOpenExits(live);
    }
    // no stray trees: a tree with fewer than two others touching it (left by a pass cut through a grove, or a start
    // clump squeezed by water) goes (2026-11-14, owner: no lone trees on open grass)
    for (const e of [...this.entities.values()]) {
      if (e.kind !== 'resource' || e.type !== 'tree') continue;
      const x = e.x | 0, z = e.z | 0; let nb = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dz) continue; const id = this.resAt[(z + dz) * N + x + dx], o = id && this.entities.get(id); if (o && o.type === 'tree') nb++; }
      if (nb < 2) { this.entities.delete(e.id); this.resAt[z * N + x] = 0; blocked[z * N + x] = 0; }
    }
    // starting bases
    for (const p of this.players) {
      if (p.spectator) continue;
      const ts = BUILDINGS.towncenter.size, h = ts / 2;   // (centred on the start)
      const b = this._addBuilding('towncenter', p.id, Math.round(p.startX - h), Math.round(p.startZ - h), true);
      // (owner 2026-11-20, like the capitol in Empire Earth: every side knows from the first second where each
      // starting town center stands. What goes on there stays in the fog until someone goes to look: units are
      // never shown in the fog and the view keeps the look it had when last in sight - src/render/entities.js)
      b.known = 1;
      for (let k = 0; k < START_VILLAGERS; k++) { const col = k % 5, row = (k / 5) | 0; const f = this._freeNear(b.x + (col - 2) * 1.3, b.z + h + 1.5 + row * 1.2, p.id); this._addUnit('villager', p.id, f.x, f.z); }   // (rows of 5 in front of the town centre)
      const f = this._freeNear(b.x + h + 1.5, b.z, p.id); this._addUnit('spearman', p.id, f.x, f.z);
      this._popCap(p);
    }
  }
  // land connectivity: every start must reach start 0 over tiles that are not deep water / mountain (the AI cannot ferry
  // armies). Unreached starts (ascending) get a ~3-tile wobbling corridor to the nearest reached start: water raised to a
  // shallow ford, mountains cut down to a pass. No-op on an already connected map; no rand() (seeded hash only).
  // After the resources are placed: every start must reach every other one ON FOOT - _mapConnect only looks at
  // the terrain, but a forest (trees block their tile) or the impassable outer tile ring can still close the only
  // way out, and a player boxed in by ridges and woods cannot leave his valley. A start that cannot walk to the
  // others gets a 3-tile-wide pass along the cheapest line: trees and rocks on it are removed, mountains cut down,
  // deep water made a ford. No rand() (deterministic); a no-op on maps that are already open.
  _ensureWalkable(starts) {
    const m = this.map, N = m.size, V = N + 1, T = m.tiles, H = m.heights, B = m.blocked;
    if (!starts || starts.length < 2) return 0;
    const ring = (x, z) => x < 1 || z < 1 || x >= N - 1 || z >= N - 1;
    const walk = (i) => { const t = T[i]; return t !== 4 && t !== 5 && B[i] === 0; };
    const tileOf = (s) => Math.max(1, Math.min(N - 2, s[1] | 0)) * N + Math.max(1, Math.min(N - 2, s[0] | 0));
    const seen = new Uint8Array(N * N), q = new Int32Array(N * N);
    const flood = (from) => {
      seen.fill(0); let h = 0, t = 0; seen[from] = 1; q[t++] = from;
      while (h < t) {
        const c = q[h++], x = c % N, z = (c / N) | 0;
        for (const d of [-1, 1, -N, N]) {
          const j = c + d, X = j % N, Z = (j / N) | 0;
          if (j < 0 || j >= N * N || Math.abs(X - x) + Math.abs(Z - z) !== 1 || ring(X, Z) || seen[j] || !walk(j)) continue;
          seen[j] = 1; q[t++] = j;
        }
      }
    };
    // (stone, gold and berries are never cut away: the pass goes around them; only trees and the land give way)
    const mine = (i) => {
      const e = this.resAt[i] && this.entities.get(this.resAt[i]);
      if (!e) return false;
      if (e.type === 'stone' || e.type === 'gold' || e.type === 'berries') return true;
      if (e.type === 'tree') {
        const x = (i % N) + 0.5, z = ((i / N) | 0) + 0.5;
        for (const s of starts) if (dhypot(x - s[0], z - s[1]) < 16) return true;   // protect each start's own wood cluster
      }
      return false;
    };
    const removeRes = (i) => {
      const id = this.resAt[i]; if (!id) return;
      const e = this.entities.get(id); if (e && e.type !== 'fish' && !mine(i)) { this.entities.delete(id); this.resAt[i] = 0; B[i] = 0; }
    };
    let carved = 0;
    for (let it = 0; it < starts.length * 2; it++) {
      const s0 = tileOf(starts[0]);   // (the start tiles themselves are kept clear by the generator)
      flood(s0);
      const ui = starts.findIndex((s) => !seen[tileOf(s)]);
      if (ui < 0) return carved;
      // cheapest way from the cut-off start to the open part: open ground 1, trees / rocks 4, mountain / deep water 9
      const cost = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), done = new Uint8Array(N * N);
      const a = tileOf(starts[ui]); cost[a] = 0;
      const heap = [[0, a]];
      const push = (c, i) => { heap.push([c, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let mn = k; if (l < heap.length && heap[l][0] < heap[mn][0]) mn = l; if (r < heap.length && heap[r][0] < heap[mn][0]) mn = r; if (mn === k) break; [heap[mn], heap[k]] = [heap[k], heap[mn]]; k = mn; } } return top; };
      let goal = -1;
      while (heap.length) {
        const [c, i] = pop(); if (done[i]) continue; done[i] = 1;
        if (seen[i]) { goal = i; break; }
        const x = i % N, z = (i / N) | 0;
        for (const d of [-1, 1, -N, N]) {
          const j = i + d, X = j % N, Z = (j / N) | 0;
          if (j < 0 || j >= N * N || Math.abs(X - x) + Math.abs(Z - z) !== 1 || ring(X, Z) || done[j]) continue;
          const t = T[j], w = t === 4 || t === 5 ? 9 : B[j] ? (mine(j) ? 400 : 4) : 1, nc = c + w;
          if (nc < cost[j]) { cost[j] = nc; from[j] = i; push(nc, j); }
        }
      }
      if (goal < 0) return carved;
      // carve a 3-wide pass along it
      for (let i = goal; i >= 0; i = from[i]) {
        const x = i % N, z = (i / N) | 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Z = z + dz; if (ring(X, Z)) continue;
          const j = Z * N + X;
          if (B[j] === 1) removeRes(j);
          if (T[j] === 5 || T[j] === 4) {
            const wasMtn = T[j] === 5; T[j] = wasMtn ? 0 : 3;
            for (const v of [Z * V + X, Z * V + X + 1, (Z + 1) * V + X, (Z + 1) * V + X + 1]) H[v] = wasMtn ? Math.min(H[v], 2.2) : Math.max(H[v], -0.3);
          }
          carved++;
        }
        if (i === a) break;
      }
    }
    return carved;
  }
  // prevent boxed-in starts (mountains/ridges/woods leaving only one narrow choke a few wall tiles close):
  // for each start, check walkable exits at radius R=32 that reach the rest of the map; if total exit width < 12
  // (or a single exit < 16 tiles), carve a 5-wide pass along a separate cheapest line. Deterministic, no-op on open starts.
  _ensureOpenExits(starts) {
    const m = this.map, N = m.size, V = N + 1, T = m.tiles, H = m.heights, B = m.blocked;
    if (!starts || starts.length < 2) return 0;
    const isRiver = this.cfg.mapType === 'river';
    const R = 32;
    const ring = (x, z) => x < 1 || z < 1 || x >= N - 1 || z >= N - 1;
    const walk = (i) => { const t = T[i]; return t !== 4 && t !== 5 && B[i] === 0; };
    const tileOf = (s) => Math.max(1, Math.min(N - 2, s[1] | 0)) * N + Math.max(1, Math.min(N - 2, s[0] | 0));
    const mine = (i) => {
      const e = this.resAt[i] && this.entities.get(this.resAt[i]);
      if (!e) return false;
      if (e.type === 'stone' || e.type === 'gold' || e.type === 'berries') return true;
      if (e.type === 'tree') {
        const x = (i % N) + 0.5, z = ((i / N) | 0) + 0.5;
        for (const s of starts) if (dhypot(x - s[0], z - s[1]) < 16) return true;   // protect each start's own wood cluster
      }
      return false;
    };
    const removeRes = (i) => {
      const id = this.resAt[i]; if (!id) return;
      const e = this.entities.get(id); if (e && e.type !== 'fish' && !mine(i)) { this.entities.delete(id); this.resAt[i] = 0; B[i] = 0; }
    };
    const out = new Uint8Array(N * N), seen = new Uint8Array(N * N), q = new Int32Array(N * N);
    let carved = 0;
    for (let si = 0; si < starts.length; si++) {
      const sx = Math.max(1, Math.min(N - 2, starts[si][0] | 0)), sz = Math.max(1, Math.min(N - 2, starts[si][1] | 0));
      const a = sz * N + sx;
      for (let pass = 0; pass < 2; pass++) {
        // flood from all other starts, staying outside radius R of start si
        out.fill(0); let oh = 0, ot = 0;
        for (let oi = 0; oi < starts.length; oi++) {
          if (oi === si) continue;
          const k = tileOf(starts[oi]);
          if (!out[k]) { out[k] = 1; q[ot++] = k; }
        }
        while (oh < ot) {
          const c = q[oh++], x = c % N, z = (c / N) | 0;
          if (Math.max(Math.abs(x - sx), Math.abs(z - sz)) < R) continue;
          for (const d of [-1, 1, -N, N]) {
            const j = c + d, X = j % N, Z = (j / N) | 0;
            if (j < 0 || j >= N * N || Math.abs(X - x) + Math.abs(Z - z) !== 1 || ring(X, Z) || out[j] || !walk(j)) continue;
            out[j] = 1; q[ot++] = j;
          }
        }
        // flood from start si up to radius R and collect boundary exits reaching `out`
        seen.fill(0); let sh = 0, st = 0;
        seen[a] = 1; q[st++] = a;
        const exits = [];
        while (sh < st) {
          const c = q[sh++], x = c % N, z = (c / N) | 0;
          if (Math.max(Math.abs(x - sx), Math.abs(z - sz)) >= R) {
            if (out[c]) exits.push(c);
            continue;
          }
          for (const d of [-1, 1, -N, N]) {
            const j = c + d, X = j % N, Z = (j / N) | 0;
            if (j < 0 || j >= N * N || Math.abs(X - x) + Math.abs(Z - z) !== 1 || ring(X, Z) || seen[j] || !walk(j)) continue;
            seen[j] = 1; q[st++] = j;
          }
        }
        const es = new Set(exits), vis = new Set(), comps = [];
        for (const k of es) {
          if (vis.has(k)) continue;
          const cq = [k]; vis.add(k);
          for (let h = 0; h < cq.length; h++) {
            const c = cq[h], x = c % N, z = (c / N) | 0;
            for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
              const nk = (z + dz) * N + (x + dx);
              if (es.has(nk) && !vis.has(nk)) { vis.add(nk); cq.push(nk); }
            }
          }
          comps.push(cq.length);
        }
        if (exits.length >= 12 && (comps.length >= 2 || exits.length >= 16)) break;
        // boxed in: carve a 5-wide pass from start si to `out`, penalizing proximity to existing narrow exits
        const cost = new Float32Array(N * N).fill(1e9), from = new Int32Array(N * N).fill(-1), done = new Uint8Array(N * N);
        const nearOld = new Uint8Array(N * N);
        for (const k of exits) {
          const ex = k % N, ez = (k / N) | 0;
          for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
            const nx = ex + dx, nz = ez + dz;
            if (nx >= 0 && nz >= 0 && nx < N && nz < N) nearOld[nz * N + nx] = 1;
          }
        }
        cost[a] = 0;
        const heap = [[0, a]];
        const push = (c, i) => { heap.push([c, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let mn = k; if (l < heap.length && heap[l][0] < heap[mn][0]) mn = l; if (r < heap.length && heap[r][0] < heap[mn][0]) mn = r; if (mn === k) break; [heap[mn], heap[k]] = [heap[k], heap[mn]]; k = mn; } } return top; };
        let goal = -1;
        while (heap.length) {
          const [c, i] = pop(); if (done[i]) continue; done[i] = 1;
          if (out[i] && !nearOld[i]) { goal = i; break; }
          const x = i % N, z = (i / N) | 0;
          for (const d of [-1, 1, -N, N]) {
            const j = i + d, X = j % N, Z = (j / N) | 0;
            if (j < 0 || j >= N * N || Math.abs(X - x) + Math.abs(Z - z) !== 1 || ring(X, Z) || done[j]) continue;
            const t = T[j];
            let w = t === 4 ? (isRiver ? 200 : 9) : t === 5 ? 9 : B[j] ? (mine(j) ? 400 : 4) : 1;
            if (nearOld[j]) w += 25;
            const nc = c + w;
            if (nc < cost[j]) { cost[j] = nc; from[j] = i; push(nc, j); }
          }
        }
        if (goal < 0) break;
        for (let i = goal; i >= 0; i = from[i]) {
          const x = i % N, z = (i / N) | 0;
          for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
            const X = x + dx, Z = z + dz; if (ring(X, Z)) continue;
            const j = Z * N + X;
            if (B[j] === 1) removeRes(j);
            if (T[j] === 5 || (!isRiver && T[j] === 4)) {
              const wasMtn = T[j] === 5; T[j] = wasMtn ? 0 : 3;
              if (!wasMtn) {
                const fid = this.resAt[j];
                if (fid) { const fe = this.entities.get(fid); if (fe && fe.type === 'fish') { this.entities.delete(fid); this.resAt[j] = 0; this._navFishC = null; } }
              }
              for (const v of [Z * V + X, Z * V + X + 1, (Z + 1) * V + X, (Z + 1) * V + X + 1]) H[v] = wasMtn ? Math.min(H[v], 2.2) : Math.max(H[v], -0.3);
            }
            carved++;
          }
          if (i === a) break;
        }
      }
    }
    return carved;
  }
  // islands: every start gets its own landmass. Land (walkable: not deep water, not mountain) is split between the
  // starts by a multi-source flood; where two starts' floods touch, the ground is sunk to deep water (radius 3), never
  // within 13 tiles of a start. Repeats until no flood reaches a tile next to another's. No rand().
  _mapSeparate(heights, N, starts, SEA) {
    if (!starts || starts.length < 2) return 0;
    const V = N + 1, lab = new Int8Array(N * N), q = new Int32Array(N * N);
    const tileOf = s => Math.max(0, Math.min(N - 1, s[1] | 0)) * N + Math.max(0, Math.min(N - 1, s[0] | 0));
    const walk = (tx, tz) => { const i = tz * V + tx, ha = (heights[i] + heights[i + 1] + heights[i + V] + heights[i + V + 1]) / 4; return ha >= -0.4 && ha <= 3.3; };
    for (let it = 0; it < 12; it++) {
      lab.fill(-1); let qh = 0, qt = 0;
      starts.forEach((s, k) => { const i = tileOf(s); if (lab[i] < 0) { lab[i] = k; q[qt++] = i; } });
      const cut = [];
      while (qh < qt) {
        const c = q[qh++], cx = c % N, cz = (c / N) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
          const j = nz * N + nx;
          if (lab[j] >= 0) { if (lab[j] !== lab[c]) cut.push(c); continue; }
          if (!walk(nx, nz)) continue;
          lab[j] = lab[c]; q[qt++] = j;
        }
      }
      if (!cut.length) return it;
      const R = 3;
      for (const c of cut) {
        const px = c % N + 0.5, pz = ((c / N) | 0) + 0.5;
        for (let vz = Math.max(0, Math.ceil(pz - R)); vz <= Math.min(N, Math.floor(pz + R)); vz++) for (let vx = Math.max(0, Math.ceil(px - R)); vx <= Math.min(N, Math.floor(px + R)); vx++) {
          if (dhypot(vx - px, vz - pz) > R) continue;
          let near = false; for (const s of starts) if (dhypot(vx - s[0], vz - s[1]) < 13) { near = true; break; }
          if (!near) heights[vz * V + vx] = SEA;
        }
      }
    }
    return -1;
  }
  // islands: equalize start island land area so no player is stuck on a tiny plateau while another gets a continent.
  // Grows small islands organically from their shore (keeping a sea channel from other islands/starts) and trims
  // oversized islands from their farthest tips until sizes are within ~20%. Deterministic, no rand().
  _mapBalanceIslands(heights, N, starts, SEA, seed, fbm) {
    if (!starts || starts.length < 2) return;
    const V = N + 1, lab = new Int8Array(N * N), q = new Int32Array(N * N);
    const tileOf = s => Math.max(0, Math.min(N - 1, s[1] | 0)) * N + Math.max(0, Math.min(N - 1, s[0] | 0));
    const walk = (tx, tz) => { const i = tz * V + tx, ha = (heights[i] + heights[i + 1] + heights[i + V] + heights[i + V + 1]) / 4; return ha >= -0.4 && ha <= 3.3; };
    const flood = () => {
      lab.fill(-1);
      const lists = starts.map(() => []);
      let qh = 0, qt = 0;
      starts.forEach((s, k) => { const i = tileOf(s); if (lab[i] < 0) { lab[i] = k; q[qt++] = i; lists[k].push(i); } });
      while (qh < qt) {
        const c = q[qh++], cx = c % N, cz = (c / N) | 0, k = lab[c];
        for (let d = 0; d < 4; d++) {
          const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
          const j = nz * N + nx;
          if (lab[j] >= 0 || !walk(nx, nz)) continue;
          lab[j] = k; q[qt++] = j; lists[k].push(j);
        }
      }
      return lists;
    };
    const wob = (tx, tz) => 1 + (fbm(tx / N * 10 + 910, tz / N * 10 + 910, seed + 17) - 0.5) * 0.35;
    const neutral = new Uint8Array(N * N);
    const markNeutral = () => {
      for (let tz = 0; tz < N; tz++) for (let tx = 0; tx < N; tx++) {
        const i = tz * N + tx;
        neutral[i] = lab[i] < 0 && walk(tx, tz) ? 1 : 0;
      }
    };
    // keep a sea channel from every other player's land, from neutral islands (so growing never swallows and then sinks them),
    // and >= 14 tiles from every other start
    const canRaise = (tx, tz, k) => {
      if (tx < 4 || tz < 4 || tx >= N - 4 || tz >= N - 4) return false;
      for (let j = 0; j < starts.length; j++) if (j !== k && dhypot(tx + 0.5 - starts[j][0], tz + 0.5 - starts[j][1]) < 14) return false;
      const x0 = Math.max(0, tx - 4), x1 = Math.min(N - 1, tx + 4), z0 = Math.max(0, tz - 4), z1 = Math.min(N - 1, tz + 4);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const idx = z * N + x, lk = lab[idx];
        if ((lk >= 0 && lk !== k) || neutral[idx]) return false;
      }
      return true;
    };
    let target = 0;
    for (let pass = 0; pass < 4; pass++) {
      const lists = flood();
      let minC = 1e9, maxC = 0, sum = 0;
      for (const L of lists) { const n = L.length; sum += n; if (n < minC) minC = n; if (n > maxC) maxC = n; }
      if (!minC || maxC <= minC * 1.18) break;
      if (pass === 0) target = Math.round(sum / starts.length);
      let changed = false;
      // 1) trim oversized islands first so they open sea room for small neighbours to grow into;
      //    only fall back to curMin*1.18 on later passes if a small island ran out of space to reach target
      const hiCap = pass < 2 ? Math.round(target * 1.05) : Math.min(Math.round(target * 1.05), Math.round(minC * 1.18));
      for (let k = 0; k < starts.length; k++) {
        let cur = lists[k].length;
        if (cur <= hiCap) continue;
        const sx = starts[k][0], sz = starts[k][1];
        const scored = [];
        for (const c of lists[k]) {
          const tx = c % N, tz = (c / N) | 0;
          const d = dhypot(tx + 0.5 - sx, tz + 0.5 - sz);
          if (d < 16) continue;
          scored.push([d * wob(tx, tz), c]);
        }
        scored.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
        for (let i = 0; i < scored.length && cur > hiCap; i++) {
          const c = scored[i][1], tx = c % N, tz = (c / N) | 0, v0 = tz * V + tx;
          for (const v of [v0, v0 + 1, v0 + V, v0 + V + 1]) {
            const vx = v % V, vz = (v / V) | 0;
            if (dhypot(vx - sx, vz - sz) >= 15) heights[v] = SEA;
          }
          cur--; changed = true;
        }
      }
      // 2) grow small islands outward from their shore into open sea
      const lists2 = changed ? flood() : lists;
      markNeutral();
      for (let k = 0; k < starts.length; k++) {
        let cur = lists2[k].length;
        if (cur >= target * 0.94) continue;
        const sx = starts[k][0], sz = starts[k][1];
        const seen = new Uint8Array(N * N);
        const heap = [];
        const push = (sc, idx) => {
          heap.push([sc, idx]);
          let i = heap.length - 1;
          while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] < heap[i][0] || (heap[p][0] === heap[i][0] && heap[p][1] < heap[i][1])) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; }
        };
        const pop = () => {
          const top = heap[0], last = heap.pop();
          if (heap.length) {
            heap[0] = last; let i = 0;
            for (;;) {
              const l = i * 2 + 1, r = l + 1; let mn = i;
              if (l < heap.length && (heap[l][0] < heap[mn][0] || (heap[l][0] === heap[mn][0] && heap[l][1] < heap[mn][1]))) mn = l;
              if (r < heap.length && (heap[r][0] < heap[mn][0] || (heap[r][0] === heap[mn][0] && heap[r][1] < heap[mn][1]))) mn = r;
              if (mn === i) break;
              const t = heap[mn]; heap[mn] = heap[i]; heap[i] = t; i = mn;
            }
          }
          return top;
        };
        for (const c of lists2[k]) {
          const cx = c % N, cz = (c / N) | 0;
          for (let d = 0; d < 4; d++) {
            const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
            if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
            const j = nz * N + nx;
            if (seen[j] || lab[j] >= 0) continue;
            seen[j] = 1;
            if (canRaise(nx, nz, k)) push(dhypot(nx + 0.5 - sx, nz + 0.5 - sz) * wob(nx, nz), j);
          }
        }
        while (heap.length && cur < target) {
          const [, j] = pop();
          const tx = j % N, tz = (j / N) | 0;
          if (!canRaise(tx, tz, k)) continue;
          const v0 = tz * V + tx;
          for (const v of [v0, v0 + 1, v0 + V, v0 + V + 1]) if (heights[v] < 0.85) heights[v] = 0.85;
          lab[j] = k; cur++; changed = true;
          for (let d = 0; d < 4; d++) {
            const nx = tx + (d === 0 ? 1 : d === 1 ? -1 : 0), nz = tz + (d === 2 ? 1 : d === 3 ? -1 : 0);
            if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
            const nj = nz * N + nx;
            if (seen[nj] || lab[nj] >= 0) continue;
            seen[nj] = 1;
            if (canRaise(nx, nz, k)) push(dhypot(nx + 0.5 - sx, nz + 0.5 - sz) * wob(nx, nz), nj);
          }
        }
      }
      if (!changed) break;
      this._mapSeparate(heights, N, starts, SEA);
    }
  }
  _mapConnect(heights, N, starts, seed, hsh) {
    const V = N + 1, cls = new Uint8Array(N * N), seen = new Uint8Array(N * N), q = new Int32Array(N * N);
    const tileOf = s => Math.max(0, Math.min(N - 1, s[1] | 0)) * N + Math.max(0, Math.min(N - 1, s[0] | 0));
    for (let it = 0; it < starts.length * 3 + 2; it++) {
      for (let tz = 0; tz < N; tz++) for (let tx = 0; tx < N; tx++) {
        const i = tz * V + tx, ha = (heights[i] + heights[i + 1] + heights[i + V] + heights[i + V + 1]) / 4;
        cls[tz * N + tx] = ha < -0.4 || ha > 3.3 ? 1 : 0;
      }
      seen.fill(0); let qh = 0, qt = 0; const s0 = tileOf(starts[0]); seen[s0] = 1; q[qt++] = s0;
      while (qh < qt) {
        const c = q[qh++], cx = c % N, cz = (c / N) | 0;
        if (cx > 0 && !seen[c - 1] && !cls[c - 1]) { seen[c - 1] = 1; q[qt++] = c - 1; }
        if (cx < N - 1 && !seen[c + 1] && !cls[c + 1]) { seen[c + 1] = 1; q[qt++] = c + 1; }
        if (cz > 0 && !seen[c - N] && !cls[c - N]) { seen[c - N] = 1; q[qt++] = c - N; }
        if (cz < N - 1 && !seen[c + N] && !cls[c + N]) { seen[c + N] = 1; q[qt++] = c + N; }
      }
      const ui = starts.findIndex(s => !seen[tileOf(s)]);
      if (ui < 0) return it;
      const a = starts[ui]; let b = null, bd = 1e9;
      for (const s of starts) if (seen[tileOf(s)]) { const d = dhypot(s[0] - a[0], s[1] - a[1]); if (d < bd) { bd = d; b = s; } }
      const len = Math.max(1, bd), nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      const ph = hsh(a[0] * 31 + b[0], a[1] * 31 + b[1], seed + 9) * 6.283, amp = Math.min(4, len * 0.07), R = 2.2;
      for (let k = 0, n = Math.ceil(len * 2); k <= n; k++) {
        const t = k / n, off = dsin(t * 6.283 + ph) * amp * dsin(t * 3.1416);
        const px = a[0] + (b[0] - a[0]) * t + nx * off, pz = a[1] + (b[1] - a[1]) * t + nz * off;
        for (let vz = Math.max(0, Math.ceil(pz - R)); vz <= Math.min(N, Math.floor(pz + R)); vz++) for (let vx = Math.max(0, Math.ceil(px - R)); vx <= Math.min(N, Math.floor(px + R)); vx++) {
          if (dhypot(vx - px, vz - pz) > R) continue;
          const i = vz * V + vx;
          if (heights[i] < -0.12) heights[i] = -0.12; else if (heights[i] > 2.6) heights[i] = 2.6;
        }
      }
    }
    return -1;
  }

  // ---------- entity creation ----------
  _mods(p) {
    const m = { gather: { food: 1, wood: 1, stone: 1, gold: 1 }, carry: 0, farm: 0, vspeed: 0, atk: {}, armor: {}, range: {}, speed: {}, atkMul: {}, bhp: 0, wallhp: 0, towerAtk: 0, towerRange: 0, vhp: 0, hp: {}, heal: 0, blos: 0, train: 0, factory: 0, trade: 0, cart: 0, bank: 0, pasture: 0, rail: 0 };
    for (const id of p.techs) { const fx = TECHS[id] && TECHS[id].fx; if (!fx) continue;
      for (const k in fx) { const v = fx[k]; if (typeof v === 'number') m[k] = (m[k] || 0) + v; else for (const c in v) (m[k] || (m[k] = {}))[c] = (m[k][c] || (k === 'gather' ? 1 : 0)) + v[c]; } }
    p.mods = m;
  }
  _bMaxHp(type, owner) { const d = BUILDINGS[type], p = this.players[owner]; let h = d.hp * (1 + 0.15 * p.age) * (1 + p.mods.bhp); if (type === 'wall' || type === 'gate') h *= 1 + p.mods.wallhp; return Math.round(h); }
  _rescaleBuildings(p) { for (const b of this.buildings) if (b.owner === p.id) { const n = this._bMaxHp(b.type, p.id); b.hp = n > b.maxHp ? Math.min(n, b.hp + (n - b.maxHp)) : Math.max(1, Math.round(b.hp * n / b.maxHp)); b.maxHp = n; b.ageLook = p.age; } }
  _uMaxHp(type, owner) { const d = UNITS[type], m = this.players[owner].mods; return Math.round(d.hp * (1 + (m.hp[d.cls] || 0) + (type === 'villager' ? m.vhp : 0))); }
  _rescaleUnits(p) { for (const u of this.units) if (u.owner === p.id && !u.dead) { const n = this._uMaxHp(u.type, p.id); if (n !== u.maxHp) { u.hp = n > u.maxHp ? u.hp + (n - u.maxHp) : Math.max(1, Math.min(n, u.hp)); u.maxHp = n; } } }
  // a final-form tech (TECHS[].upgrade): every living unit of the old line becomes the new type, keeping its health share
  _upgradeLine(p, up) {
    const n = this._uMaxHp(up.to, p.id);
    for (const u of this.units) if (u.owner === p.id && !u.dead && u.type === up.from) { u.hp = Math.max(1, Math.round(u.hp * n / u.maxHp)); u.maxHp = n; u.type = up.to; }
  }
  _addUnit(type, owner, x, z) {
    const d = UNITS[type], uh = this._uMaxHp(type, owner);
    const u = { id: this.nextId++, kind: 'unit', type, owner, x, z, rot: this.rand() * 6.283, hp: uh, maxHp: uh, dead: false, state: 'idle', anim: 'idle', carry: null, targetId: null, deathTime: 0, attackT: -99, order: null, queue: [], path: null, pi: 0, pk: null, rpT: 0, cd: 0, scanT: this.rand() * 0.5 };
    this.entities.set(u.id, u); this.units.push(u); this.players[owner].pop += d.pop;
    if (type === 'tradecart') u.order = { type: 'trade', phase: 0 };
    if (d.naval) u.naval = true;
    this.events.emit('spawn', { e: u }); return u;
  }
  _addBuilding(type, owner, tx, tz, done) {
    const d = BUILDINGS[type], mh = this._bMaxHp(type, owner);
    const b = { id: this.nextId++, kind: 'building', type, owner, x: tx + d.size / 2, z: tz + d.size / 2, rot: 0, hp: done ? mh : Math.max(1, Math.round(mh * 0.05)), maxHp: mh, dead: false, tx, tz, size: d.size, progress: done ? 1 : 0, done: !!done, queue: [], rally: null, ageLook: this.players[owner].age, cd: 0, nb: 0, nw: 0 };
    // (a big farm has 8 plots around its granary, each growing on its own; a farm of an older save keeps one field)
    if (type === 'farm') b.farm = b.size >= 9 ? { stage: 0, growth: 0, plots: Array.from({ length: FARM_SLOTS }, () => ({ g: 0, s: 0 })), w: new Array(FARM_SLOTS).fill(0) } : { stage: 0, growth: 0 };
    if (type === 'pasture') b.pasture = { sheep: 3, g: 0 };
    // map.blocked: 1 solid, 3 open (farm, pasture, rail), 10 + owner a gate, 2 an unfinished foundation (owner meeting
    // 2026-11-14: foundations block nobody until they are finished; placement still refuses every non-zero tile)
    const bv = done ? this._solidV(b) : (this._solidV(b) === 3 ? 3 : 2);
    if (type === 'dock') this._navBlockDock(b, bv, bv === 2); else this._block(b, bv, bv === 2);   // (2 on free ground changes nobody's way: no flow-field rebuild)
    if (type !== 'dock' && type !== 'wall' && type !== 'gate' && type !== 'rail') this._flatten(b);   // a level foundation
    this.entities.set(b.id, b); this.buildings.push(b); this._bAtSet(b, b);
    if (b.done) this._bFogVer++;
    this.events.emit('spawn', { e: b }); return b;
  }
  _bAtSet(b, val) {
    const N = this.map.size, g = this._bAt;
    if (!g) return;
    for (let j = 0; j < b.size; j++) {
      const tz = b.tz + j; if (tz < 0 || tz >= N) continue;
      const row = tz * N;
      for (let i = 0; i < b.size; i++) {
        const tx = b.tx + i; if (tx < 0 || tx >= N) continue;
        if (val) g[row + tx] = val;
        else if (g[row + tx] === b) g[row + tx] = null;
      }
    }
  }
  // A foundation levels the ground under it (owner 2026-11-13): the footprint's corners take their average
  // height and a one-vertex ring around eases into the land. Part of the simulation (map.heights is saved and the
  // same on every client); the view redraws that patch on the 'terrain' event.
  _flatten(b) {
    const m = this.map, N = m.size, V = N + 1, H = m.heights, s = b.size || 1;
    const x0 = b.tx, z0 = b.tz, x1 = b.tx + s, z1 = b.tz + s;
    let sum = 0, n = 0;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (x >= 0 && z >= 0 && x <= N && z <= N) { sum += H[z * V + x]; n++; }
    if (!n) return;
    const avg = Math.max(0.05, sum / n);
    // a wide, smooth bank around the level pad (a 1-vertex ring cut the slope into a wall and the building looked
    // sunk in): R vertices out, eased; ground under other buildings, trees / rocks and the shore is left alone
    const R = s >= 9 ? 6 : s >= 5 ? 5 : 3, tileFree = (tx, tz) => tx < 0 || tz < 0 || tx >= N || tz >= N || (B[tz * N + tx] === 0 && !this.resAt[tz * N + tx]) || (tx >= x0 && tx < x1 && tz >= z0 && tz < z1);
    const B = m.blocked;
    for (let z = z0 - R; z <= z1 + R; z++) for (let x = x0 - R; x <= x1 + R; x++) {
      if (x < 0 || z < 0 || x > N || z > N) continue;
      const i = z * V + x, dout = Math.max(x0 - x, x - x1, z0 - z, z - z1, 0);
      if (dout === 0) { H[i] = avg; continue; }   // (the pad)
      if (H[i] <= -0.05) continue;                                        // (the shore stays as it is)
      if (!tileFree(x - 1, z - 1) || !tileFree(x, z - 1) || !tileFree(x - 1, z) || !tileFree(x, z)) continue;
      // (the first vertex out is level with the pad too: no foundation side shows; then the bank eases out)
      const t = dout <= 1 ? 1 : 1 - (dout - 1) / (R + 1), w = t * t * (3 - 2 * t);
      H[i] += (avg - H[i]) * w;
    }
    this.events.emit('terrain', { x0: x0 - R, z0: z0 - R, x1: x1 + R, z1: z1 + R });
  }
  // what a finished building writes into map.blocked
  _solidV(b) { const t = b.type; return t === 'farm' || t === 'pasture' || t === 'rail' ? 3 : t === 'gate' ? (b.locked ? 1 : 10 + b.owner) : 1; }
  _block(b, v, quiet) {
    const N = this.map.size;
    for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) this.map.blocked[(b.tz + j) * N + b.tx + i] = v;
    if (!quiet) {
      this._blkMark(b.tx, b.tz, b.size, b.size);
      if (v === 0) {
        const rv = (this._bRemV || 0) + 1; this._bRemV = rv;
        const log = this._bRemLog || (this._bRemLog = []);
        log.push({ v: rv, x0: b.tx, z0: b.tz, x1: b.tx + b.size, z1: b.tz + b.size });
        if (log.length > 16) log.shift();
      }
    }
  }
  // true when a building removed since u.pbv overlaps the padded bounding box of u's remaining path + goal
  _pathRemHit(u, gx, gz) {
    const bv = this._bRemV || 0;
    if (!u.path || !u.path.length || u.pbv === bv) return false;
    const log = this._bRemLog;
    const pad = 4;
    let x0 = Math.min(u.x, gx), x1 = Math.max(u.x, gx), z0 = Math.min(u.z, gz), z1 = Math.max(u.z, gz);
    for (let i = u.pi || 0; i < u.path.length; i += 2) {
      const px = u.path[i], pz = u.path[i + 1];
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    x0 -= pad; z0 -= pad; x1 += pad; z1 += pad;
    const pv = u.pbv || 0;
    if (!log || !log.length || log[0].v > pv + 1) {
      let rem = 0, ax = u.x, az = u.z;
      for (let i = u.pi || 0; i < u.path.length; i += 2) { rem += dhypot(u.path[i] - ax, u.path[i + 1] - az); ax = u.path[i]; az = u.path[i + 1]; }
      if (rem > dhypot(gx - u.x, gz - u.z) * 1.25 + 1) return true;
      u.pbv = bv; return false;
    }
    for (let i = 0; i < log.length; i++) {
      const r = log[i];
      if (r.v <= pv) continue;
      if (r.x1 >= x0 && r.x0 <= x1 && r.z1 >= z0 && r.z0 <= z1) return true;
    }
    u.pbv = bv;
    return false;
  }
  _addRes(type, tx, tz, amount) {
    const N = this.map.size, pine = type === 'tree' && treeIsPine(this.map, tx, tz, this.cfg.seed);
    if (type === 'tree') amount = pine ? PINE_WOOD : TREE_WOOD;   // (by kind, whatever the map generator asked for)
    const e = { id: this.nextId++, kind: 'resource', type, owner: -1, x: tx + 0.5, z: tz + 0.5, rot: this.rand() * 6.283, hp: 1, maxHp: 1, dead: false, amount, maxAmount: amount, variant: (this.rand() * 4) | 0, scale: 0.8 + this.rand() * 0.5 };
    if (type === 'tree') e.variant |= 8 | (pine ? 4 : 0);
    this.entities.set(e.id, e);
    if (PREY[type]) { e.wt = this.rand() * 5; e.wx = e.x; e.wz = e.z; e.hunted = false; if (type === 'deer') { e.alive = true; e.hp = e.maxHp = ANIMAL_HP; } this.deer.push(e); const q = PRED[type]; if (q) { e.live = true; e.hp = e.maxHp = q.hp; e.hx = e.x; e.hz = e.z; e.cd = 0; e.tid = 0; e.st = 0; } }
    else { this.resAt[tz * N + tx] = e.id; if (type !== 'fish') { this.map.blocked[tz * N + tx] = 1; this._blkMark(tx, tz, 1, 1); } else this._navFishC = null; }
    return e;
  }
  // (the outer ring of tiles is impassable for land units: nothing can be built there, so a wall that reaches the
  //  map edge must close the way; otherwise armies walked around its end along the border)
  _pass(tx, tz, owner) { if (this._navMode) return this._navPass(tx, tz); const m = this.map, N = m.size; if (tx < 1 || tz < 1 || tx >= N - 1 || tz >= N - 1) return false; const i = tz * N + tx, t = m.tiles[i]; if (t === 4 || t === 5) return false; const b = m.blocked[i]; return b === 0 || b === 2 || b === 3 || b === 10 + owner || (b >= 10 && owner >= 0 && this._tm !== undefined && this._tm[owner] >= 0 && this._tm[b - 10] === this._tm[owner]); }
  _freeNear(x, z, owner) {
    const cx = Math.floor(x), cz = Math.floor(z);
    if (this._pass(cx, cz, owner)) return { x, z };
    for (let r = 1; r < 16; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; if (this._pass(cx + i, cz + j, owner)) return { x: cx + i + 0.5, z: cz + j + 0.5 }; }
    return { x, z };
  }
  // true when (tx, tz) is passable and connects to open space (>= 16 tiles), avoiding closed pockets between buildings/walls
  _isOpen(tx, tz, owner) {
    if (!this._pass(tx, tz, owner)) return false;
    const R = 5, W = R * 2 + 1, vis = this._openVis || (this._openVis = new Uint8Array(W * W)), q = this._openQ || (this._openQ = new Int16Array(W * W));
    vis.fill(0);
    const ox = tx - R, oz = tz - R, s0 = R * W + R;
    vis[s0] = 1; q[0] = s0;
    let h = 0, t = 1;
    while (h < t) {
      const c = q[h++], cx = c % W, cz = (c / W) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= W) return true;
        const ni = nz * W + nx; if (vis[ni]) continue;
        const wx = ox + nx, wz = oz + nz;
        if (!this._pass(wx, wz, owner)) continue;
        if (dx && dz && (!this._pass(ox + cx + dx, oz + cz, owner) || !this._pass(ox + cx, oz + cz + dz, owner))) continue;
        vis[ni] = 1; q[t++] = ni;
        if (t >= 16) return true;
      }
    }
    return false;
  }
  // Spawn point for a trained land unit: faces the rally point when set (on the building side closest to it),
  // otherwise keeps the +z edge so buildings without a rally point behave identically.
  _landSpawn(b) {
    const r = this.rand(), half = b.size / 2 + 0.6;
    if (b.rally) {
      const dx = b.rally.x - b.x, dz = b.rally.z - b.z, m = Math.max(Math.abs(dx), Math.abs(dz));
      if (m > 0.5) {
        const j = (r - 0.5) * Math.min(2, b.size * 0.4), lim = b.size / 2;
        if (Math.abs(dx) >= Math.abs(dz)) {
          const sx = b.x + (dx > 0 ? half : -half);
          const sz = b.z + Math.max(-lim, Math.min(lim, (dz / m) * lim + j));
          return this._freeOpenNear(sx, sz, b.owner);
        }
        const sz = b.z + (dz > 0 ? half : -half);
        const sx = b.x + Math.max(-lim, Math.min(lim, (dx / m) * lim + j));
        return this._freeOpenNear(sx, sz, b.owner);
      }
    }
    return this._freeOpenNear(b.x + (r - 0.5) * b.size, b.z + half, b.owner);
  }
  _freeOpenNear(x, z, owner) {
    const cx = Math.floor(x), cz = Math.floor(z);
    if (this._isOpen(cx, cz, owner)) return { x, z };
    for (let r = 1; r < 16; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      if (this._isOpen(cx + i, cz + j, owner)) return { x: cx + i + 0.5, z: cz + j + 0.5 };
    }
    return this._freeNear(x, z, owner);
  }
  // true when (tx, tz) is passable for owner, sits in a tiny (< 12 tile) enclosed pocket with no route out,
  // and is not enclosed by enemy walls/buildings
  _pocketTrapped(tx, tz, owner) {
    if (!this._pass(tx, tz, owner)) return false;
    const R = 5, W = R * 2 + 1, vis = this._openVis || (this._openVis = new Uint8Array(W * W)), q = this._openQ || (this._openQ = new Int16Array(W * W));
    vis.fill(0);
    const ox = tx - R, oz = tz - R, s0 = R * W + R;
    vis[s0] = 1; q[0] = s0;
    let h = 0, t = 1, enemyBlk = false;
    while (h < t) {
      const c = q[h++], cx = c % W, cz = (c / W) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= W) return false;
        const ni = nz * W + nx; if (vis[ni]) continue;
        const wx = ox + nx, wz = oz + nz;
        if (!this._pass(wx, wz, owner)) {
          const b = this.buildingAt(wx, wz); if (b && this.isEnemy(owner, b.owner)) enemyBlk = true;
          continue;
        }
        if (dx && dz && (!this._pass(ox + cx + dx, oz + cz, owner) || !this._pass(ox + cx, oz + cz + dz, owner))) continue;
        vis[ni] = 1; q[t++] = ni;
        if (t >= 12) return false;
      }
    }
    return !enemyBlk;
  }
  _rescuePocket(u) {
    if (!u || u.dead || u.naval || u.aboard || u.garrisoned || u.train) return false;
    const ux = u.x | 0, uz = u.z | 0;
    if (!this._pocketTrapped(ux, uz, u.owner)) return false;
    // BFS outward through passable tiles and own/allied buildings only; enemy buildings, resources, and impassable terrain are hard walls
    const N = this.map.size, R = 15, W = R * 2 + 1;
    const vis = this._rpVis || (this._rpVis = new Uint8Array(W * W)), q = this._rpQ || (this._rpQ = new Int16Array(W * W));
    vis.fill(0);
    const ox = ux - R, oz = uz - R, s0 = R * W + R;
    vis[s0] = 1; q[0] = s0;
    let h = 0, t = 1;
    const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (h < t) {
      const c = q[h++], cx = c % W, cz = (c / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = cx + D4[k][0], nz = cz + D4[k][1];
        if (nx < 0 || nz < 0 || nx >= W || nz >= W) continue;
        const ni = nz * W + nx; if (vis[ni]) continue;
        const wx = ox + nx, wz = oz + nz;
        if (wx < 1 || wz < 1 || wx >= N - 1 || wz >= N - 1) continue;
        const mt = this.map.tiles[wz * N + wx];
        if (mt === 4 || mt === 5) continue;
        const pass = this._pass(wx, wz, u.owner);
        if (!pass) {
          const b = this.buildingAt(wx, wz);
          if (!b || (b.owner !== u.owner && !this.isAlly(u.owner, b.owner))) continue;
        }
        vis[ni] = 1;
        if (pass && this._isOpen(wx, wz, u.owner)) {
          u.x = wx + 0.5; u.z = wz + 0.5; u.path = null; u.pk = null;
          return true;
        }
        q[t++] = ni;
      }
    }
    return false;
  }
  _popCap(p) { let c = 0; for (const b of this.buildings) if (b.owner === p.id && b.done) c += BUILDINGS[b.type].popCap; p.popCap = 1000; } // owner request: fixed 1000 cap, houses not needed

  // ---------- public queries ----------
  getEntity(id) { return this.entities.get(id) || null; }
  canAfford(owner, cost) { const p = this.players[owner]; if (!p) return false; for (const k in cost) if ((p.res[k] || 0) < cost[k]) return false; return true; }
  _pay(owner, cost) { const p = this.players[owner]; for (const k in cost) p.res[k] -= cost[k]; }
  _refund(owner, cost) { const p = this.players[owner]; for (const k in cost) p.res[k] += cost[k]; }
  isUnlocked(owner, kind, id) {
    const p = this.players[owner]; if (!p) return false;
    const d = kind === 'unit' ? UNITS[id] : kind === 'building' ? BUILDINGS[id] : TECHS[id];
    if (!d || d.age > p.age || d.legacy) return false;   // (legacy: the mill, kept for old saves only)
    if (kind === 'tech' && p.techs.has(id)) return false;
    if (kind === 'unit' && ((d.reqTech && !p.techs.has(d.reqTech)) || (d.upgradedBy && p.techs.has(d.upgradedBy)))) return false;   // (final-form lines, owner 2026-11-24)
    return true;
  }
  unitsOf(owner) { return this.units.filter(u => u.owner === owner && !u.dead); }
  buildingsOf(owner) { return this.buildings.filter(b => b.owner === owner && !b.dead); }
  isEntityVisible(e) {
    if (!e) return false; if (this.reveal || (this.players[this.me] && this.players[this.me].spectator)) return true; if (e.owner === this.me || this.isAlly(e.owner, this.me)) return true;
    if (e.revT !== undefined && this.time - e.revT < 4 && !e.dead && (e.revO === this.me || this.isAlly(e.revO, this.me))) return true;
    // (owner 2026-11-20) a rival's building plan - a foundation nobody has started on - is shown only to its own side
    if (e.kind === 'building' && !e.done && !(e.progress > 0)) return false;
    if (e.known && e.kind === 'building') return true;   // a starting town center: its place is known to all
    const N = this.map.size, tx = Math.min(N - 1, Math.max(0, e.x | 0)), tz = Math.min(N - 1, Math.max(0, e.z | 0)), f = this.fog[tz * N + tx];
    if (e.kind === 'unit') return f === 2;
    if (e.kind === 'building' && this.cfg.fog === 'explored') return f === 2 || (f >= 1 && !!((e.sv | 0) & (1 << (this.teamOf(this.me) & 31))));   // (explored map: only buildings the team has seen)
    return f >= 1;
  }
  resourceNear(x, z, r = 1.5, type = null) {
    const N = this.map.size; let best = null, bd = r * r;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(N - 1, Math.floor(x + r)), z0 = Math.max(0, Math.floor(z - r)), z1 = Math.min(N - 1, Math.floor(z + r));
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) { const id = this.resAt[tz * N + tx]; if (!id) continue; const e = this.entities.get(id); if (!e || e.dead || (type && e.type !== type)) continue; const d = sq(e.x - x) + sq(e.z - z); if (d <= bd) { bd = d; best = e; } }
    if (!type || PREY[type]) for (const e of this.deer) { if (e.dead || e.live || (type && e.type !== type)) continue; const d = sq(e.x - x) + sq(e.z - z); if (d <= bd) { bd = d; best = e; } }
    return best;
  }
  tradeRate(sell, buy, owner = 0) {
    if (!TRADE_VAL[sell] || !TRADE_VAL[buy] || sell === buy) return 0; const p = this.players[owner], k = 0.7 * (1 + (p ? p.mods.trade : 0));
    // barter (neither side gold, owner playtest 2026-11-14): priced like selling for gold and buying back, as one
    // step 15 % better (100 wood -> 56 food; was 70, cheaper than going through gold)
    if (sell !== 'gold' && buy !== 'gold') return Math.round(100 * TRADE_VAL[sell] / TRADE_VAL[buy] * k * k * BARTER_BONUS);
    return Math.round(100 * TRADE_VAL[sell] / TRADE_VAL[buy] * k);
  }
  trade(owner, sell, buy) {
    const p = this.players[owner]; if (!p) return false;
    if (!this.buildings.some(b => b.owner === owner && b.type === 'market' && b.done)) return false;
    const amt = this.tradeRate(sell, buy, owner); if (!amt || p.res[sell] < 100) return false;
    p.res[sell] -= 100; p.res[buy] += amt; return true;
  }
  // ---- tribute (owner playtest 2026-11-14: his ally ran out of wood): send resources to an ally, no fee.
  // amount is capped at what the sender has; refused for enemies, oneself, defeated / gone players.
  canTribute(from, to, res, amount) {
    const a = this.players[from], b = this.players[to];
    if (!a || !b || from === to || !this.isAlly(from, to)) return { ok: false, reason: 'Yalnızca müttefike gönderilebilir' };
    if (a.defeated || b.defeated || b.left) return { ok: false, reason: 'Bu oyuncu oyunda değil' };
    if (!TRIBUTE_RES.includes(res) || !(typeof amount === 'number' && amount >= 1 && Number.isFinite(amount))) return { ok: false, reason: 'Geçersiz miktar' };
    if (Math.floor(a.res[res] || 0) < 1) return { ok: false, reason: 'Yetersiz kaynak' };
    return { ok: true, amount: Math.min(Math.floor(amount), Math.floor(a.res[res] || 0)) };
  }
  cmdTribute(from, to, res, amount) {
    to = to | 0; const c = this.canTribute(from, to, res, amount); if (!c.ok) return false;
    const a = this.players[from], b = this.players[to];
    a.res[res] -= c.amount; b.res[res] = (b.res[res] || 0) + c.amount;
    const st = a.stats || (a.stats = {}); st.tribute = (st.tribute || 0) + c.amount;
    this.events.emit('tribute', { from, to, res, amount: c.amount });
    return true;
  }
  // ---- control groups 1-9 (Ctrl+number): kept per player in the save (p.cg) so a loaded game has them back.
  // Not part of any decision or the hash; the local UI keeps its own copy and sends changes through the lockstep
  // like any command, so every client's save (and a continued multiplayer match) carries every player's groups.
  cmdGroup(owner, n, ids) {
    const p = this.players[owner]; n = n | 0; if (!p || n < 1 || n > 9) return false;
    const list = (Array.isArray(ids) ? ids : []).filter(id => { const e = this.entities.get(id); return !!e && !e.dead && e.owner === owner && (e.kind === 'unit' || e.kind === 'building'); }).slice(0, 1000);
    const cg = p.cg && typeof p.cg === 'object' ? p.cg : (p.cg = {});
    if (list.length) cg[n] = list; else delete cg[n];
    return true;
  }
  // a player's saved control groups with the dead / lost entities dropped: {n: [ids]}
  controlGroups(owner) {
    const p = this.players[owner], out = {}; if (!p || !p.cg) return out;
    for (const k in p.cg) { const n = k | 0; if (n < 1 || n > 9 || !Array.isArray(p.cg[k])) continue; const ids = p.cg[k].filter(id => { const e = this.entities.get(id); return !!e && !e.dead && e.owner === owner; }); if (ids.length) out[n] = ids; }
    return out;
  }

  // ---------- building commands ----------
  canPlace(type, tx, tz, owner, ignore = null) {
    const d = BUILDINGS[type]; if (!d) return false; const m = this.map, N = m.size;
    tx |= 0; tz |= 0;
    const size = (ignore && ignore.size) || d.size;
    // walls, gates and towers may stand on the outer tile ring too (it is impassable: a wall can run right to
    // the map's edge); everything else keeps one tile off it
    const edge = type === 'wall' || type === 'gate' || type === 'tower' ? 0 : 1;
    if (tx < edge || tz < edge || tx + size > N - edge || tz + size > N - edge) return false;
    if (type === 'dock') return this._navCanPlaceDock(tx, tz, ignore) && !this.buildings.some(b => !b.dead && b !== ignore && b.type === 'dock' && tx < b.tx + b.size && tx + size > b.tx && tz < b.tz + b.size && tz + size > b.tz);
    // a gate may replace a finished own wall segment
    if (type === 'gate' && owner != null && !ignore && this._wallToGate(tx, tz, owner)) return true;
    // walls, gates and towers may also stand in shallow water (owner 2026-11-15: land units wade the shallows, so a
    // wall line that met a ford or a shore left a way round its end that could not be closed); deep water never
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const cx = tx + i, cz = tz + j, k = cz * N + cx, t = m.tiles[k];
      if ((t === 3 && edge) || t === 4 || t === 5) return false;
      const own = !!ignore && cx >= ignore.tx && cx < ignore.tx + ignore.size && cz >= ignore.tz && cz < ignore.tz + ignore.size;
      if (own ? !!this.resAt[k] : (m.blocked[k] !== 0 || (this._bAt && this._bAt[k] && this._bAt[k] !== ignore))) return false;
    }
    return true;
  }
  // building whose footprint covers tile (tx,tz), or null
  buildingAt(tx, tz) {
    const N = this.map.size, fx = Math.floor(tx), fz = Math.floor(tz);
    if (!(fx >= 0 && fx < N && fz >= 0 && fz < N)) return null;
    const b = this._bAt[fz * N + fx];
    return b && !b.dead ? b : null;
  }
  // ---- gates are opened in a wall (Empire Earth style): select a finished wall piece, "Kapı aç" turns it and its two
  // neighbours on a straight run into a 3-tile gate at once (no construction), for the gate's cost.
  gatePlan(wallId) {
    const w = this.entities.get(wallId);
    if (!w || w.dead || w.kind !== 'building' || w.type !== 'wall') return { ok: false, reason: 'Sur seç' };
    if (!w.done) return { ok: false, reason: 'Sur henüz bitmedi' };
    const own = (x, z) => { const b = this.buildingAt(x, z); return b && b.type === 'wall' && b.owner === w.owner && b.done && !b.dead ? b : null; };
    // along the run: prefer the longer contiguous wall axis (handles double/triple walls too)
    const span = (dx, dz) => {
      let n = 1;
      for (const s of [-1, 1]) for (let k = 1; k <= 8; k++) { if (own(w.tx + dx * s * k, w.tz + dz * s * k)) n++; else break; }
      return n;
    };
    const sx = span(1, 0), sz = span(0, 1);
    const dirs = sz > sx ? [[0, 1], [1, 0]] : [[1, 0], [0, 1]];
    for (const [dx, dz] of dirs) for (const c of [0, -1, 1]) {   // the clicked piece in the middle first, else shifted one
      const cx = w.tx + dx * c, cz = w.tz + dz * c, pcs = [-1, 0, 1].map(k => own(cx + dx * k, cz + dz * k));
      if (pcs.every(Boolean)) return { ok: true, pieces: pcs, dx, dz };
    }
    return { ok: false, reason: 'Kapı için düz bir hatta yan yana 3 sur parçası gerekli' };
  }
  canOpenGate(owner, wallId) {
    const pl = this.gatePlan(wallId); if (!pl.ok) return pl;
    if (!this.canAfford(owner, BUILDINGS.gate.cost)) return { ok: false, reason: 'Yetersiz kaynak' };
    return pl;
  }
  _gateGroup(g) {
    if (!g || g.dead || g.kind !== 'building' || g.type !== 'gate') return [];
    const seen = new Set([g.id]), out = [g];
    const dirs = g.rot === 2 ? [[0, 1], [0, -1]] : g.rot === 1 ? [[1, 0], [-1, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < out.length; i++) {
      const c = out[i];
      for (const [dx, dz] of dirs) {
        const nb = this.buildingAt(c.tx + dx, c.tz + dz);
        if (!nb || nb.dead || nb.type !== 'gate' || nb.owner !== g.owner || seen.has(nb.id)) continue;
        if (g.rot && nb.rot && nb.rot !== g.rot) continue;
        seen.add(nb.id); out.push(nb);
      }
    }
    return out;
  }
  cmdOpenGate(wallId) {
    const w = this.entities.get(wallId); if (!w || w.dead || w.kind !== 'building') return false;
    if (w.type === 'gate' && w.done) {
      const grp = this._gateGroup(w), nextLocked = !w.locked;
      for (const b of grp) {
        b.locked = nextLocked;
        this._block(b, this._solidV(b));
        this._repathAround(b);
        if (nextLocked) this._pushOut(b);
      }
      return true;
    }
    const owner = w.owner, pl = this.canOpenGate(owner, wallId); if (!pl.ok) return false;
    this._pay(owner, BUILDINGS.gate.cost);
    let mid = null;
    const gRot = pl.dz ? 2 : 1;   // 1 = along X, 2 = along Z (keeps gate oriented & visible even next to parallel walls)
    pl.pieces.forEach((old, k) => {
      const hp = old.hp / old.maxHp, tx = old.tx, tz = old.tz;
      this._dropBuilding(old);
      const b = this._addBuilding('gate', owner, tx, tz, true);
      b.rot = gRot;
      b.hp = Math.max(1, Math.round(b.maxHp * hp)); b.progress = 1; b.done = true; this._bFogVer++;   // (_addBuilding already announced it)
      if (k === 1) mid = b;
    });
    this.events.emit('buildComplete', { e: mid });
    return true;
  }
  _wallToGate(tx, tz, owner) { const b = this.buildingAt(tx, tz); return b && b.type === 'wall' && b.owner === owner && b.done ? b : null; }
  // silently remove a building (no stats, no death event): used when a gate replaces a wall
  _dropBuilding(b) {
    this._block(b, 0); b.dead = true; this._bAtSet(b, null); this._bFogVer++;
    const i = this.buildings.indexOf(b); if (i >= 0) this.buildings.splice(i, 1);
    this.entities.delete(b.id); this.events.emit('remove', { e: b });
  }
  // land units standing on a tile of b's footprint that they can no longer walk (a building just finished: any size;
  // a gate pushes out only the units it now shuts out) step to the nearest free tile (by tile: one standing exactly
  // on its edge, x = tx, counts as inside)
  _pushOut(b) {
    const s = b.size;
    for (const u of this.units) {
      if (u.dead || u.naval || u.aboard || u.garrisoned || u.train) continue;
      const ux = u.x | 0, uz = u.z | 0;
      if (ux >= b.tx && ux < b.tx + s && uz >= b.tz && uz < b.tz + s && !this._pass(ux, uz, u.owner)) {
        const f = this._freeOpenNear(u.x, u.z, u.owner); u.x = f.x; u.z = f.z; u.path = null; u.pk = null;
      } else if (u.owner === b.owner && ux >= b.tx - 6 && ux < b.tx + s + 6 && uz >= b.tz - 6 && uz < b.tz + s + 6) {
        this._rescuePocket(u);
      }
    }
    // animals too: since hunting (a carcass never moves) a deer / wolf / bear left inside a finished footprint could
    // never be reached again, and gatherers sent to it stood idle forever (sim-smoke 2026-11-23)
    for (const a of this.deer) {
      if (a.dead) continue;
      const ax = a.x | 0, az = a.z | 0;
      if (ax < b.tx || ax >= b.tx + s || az < b.tz || az >= b.tz + s || this._pass(ax, az, -1)) continue;
      const f = this._freeOpenNear(a.x, a.z, -1); a.x = a.wx = f.x; a.z = a.wz = f.z; if (a.hx !== undefined) { a.hx = f.x; a.hz = f.z; }
    }
  }
  // Place a line of 1-tile segments (walls). Pays per segment, stops when resources run out.
  // Builders get the whole line as their job; several builders are spread along it.
  placeLine(owner, type, tiles, builderIds = [], queue = false) {
    const d = BUILDINGS[type]; if (!d || !this.players[owner] || !tiles || !tiles.length) return [];
    if (!this.isUnlocked(owner, 'building', type)) return [];
    const line = (this._lineId = (this._lineId || 0) + 1);
    const ids = [];
    for (const t of tiles) {
      const tx = t[0] | 0, tz = t[1] | 0;
      if (!this.canPlace(type, tx, tz, owner)) continue;
      if (!this.canAfford(owner, d.cost)) break;
      const old = type === 'gate' ? this._wallToGate(tx, tz, owner) : null;
      if (old) this._dropBuilding(old);
      this._pay(owner, d.cost);
      const b = this._addBuilding(type, owner, tx, tz, false);
      b.line = line;   // (a foundation blocks nobody: repath / push-out happen when it is finished, _complete)
      this.events.emit('buildStart', { e: b });
      ids.push(b.id);
    }
    if (!ids.length) return ids;
    let us = this._live(builderIds).filter(u => u.type === 'villager' && u.owner === owner);
    if (!us.length) {
      // no builder given: nearest idle villager, else nearest villager
      const b0 = this.entities.get(ids[0]); let best = null, bd = 1e9, bi = false;
      for (const u of this.units) { if (u.dead || u.owner !== owner || u.type !== 'villager') continue; const idle = !u.order, dd = sq(u.x - b0.x) + sq(u.z - b0.z); if ((idle && !bi) || (idle === bi && dd < bd)) { best = u; bd = dd; bi = idle; } }
      if (best) us = [best];
    }
    const n = ids.length, k = us.length;
    us.forEach((u, i) => {
      const s = Math.floor(i * n / k);
      // start at own segment, continue forward, then wrap to the rest (already-done ones are skipped)
      const order = ids.slice(s).concat(ids.slice(0, s));
      const resume = this._buildResume(u, queue);
      const mk = id => { const ord = { type: 'build', targetId: id, line }; if (resume) ord.resume = this._cloneOrder(resume); return ord; };
      this._setOrder(u, mk(order[0]), queue); // queue: whole line is appended after current jobs
      for (let j = 1; j < order.length; j++) u.queue.push(mk(order[j]));
    });
    return ids;
  }
  // after a build job: next queued order, else the nearest unfinished own foundation (<=14 tiles), else resume previous gather task, else idle
  _nextBuild(u, o) {
    const res = o && o.resume ? o.resume : null;
    // a wall / gate line is one job (owner 2026-11-15: a builder on a wall left it for a Shift-queued tower): while
    // pieces of the same line are unfinished, the builder goes on with them before the queued orders
    if (u.queue.length && o && o.line && !u.queue.some(q => q.type === 'build' && q.line === o.line)) {
      let lb = null, ld = 1e9;
      for (const b of this.buildings) { if (b.dead || b.done || b.owner !== u.owner || b.line !== o.line) continue; const dd = this._edge(u, b); if (dd < ld) { ld = dd; lb = b; } }
      if (lb && ld <= 40) { const ord = { type: 'build', targetId: lb.id, line: o.line }; if (res) ord.resume = res; u.order = ord; u.targetId = lb.id; u.path = null; u.pk = null; u.rpT = 0; return; }
    }
    if (u.queue.length) return this._next(u);
    const line = o && o.line, cnt = new Map();
    for (const w of this.units) { if (w.dead || w === u || w.owner !== u.owner || !w.order || w.order.type !== 'build') continue; cnt.set(w.order.targetId, (cnt.get(w.order.targetId) || 0) + 1); }
    let best = null, bs = 1e9;
    for (const b of this.buildings) {
      if (b.dead || b.done || b.owner !== u.owner) continue;
      const dd = this._edge(u, b); if (dd > 14) continue;
      const s = dd + (cnt.get(b.id) || 0) * 4 - (line && b.line === line ? 20 : 0);
      if (s < bs) { bs = s; best = b; }
    }
    if (!best) {
      if (res) { u.order = this._cloneOrder(res); u.targetId = u.order.targetId || null; u.path = null; u.pk = null; u.rpT = 0; return; }
      return this._next(u);
    }
    const ord = { type: 'build', targetId: best.id, line: best.line || null };
    if (res) ord.resume = res;
    u.order = ord; u.targetId = best.id; u.path = null; u.pk = null; u.rpT = 0;
  }
  // rot: quarter turns (0..3); a number given as the 6th argument (where the Shift queue flag goes) is taken as rot
  placeBuilding(owner, type, tx, tz, builderIds = [], queue = false, rot = 0) {
    const d = BUILDINGS[type]; if (!d || !this.players[owner]) return null;
    if (typeof queue === 'number') { rot = queue; queue = false; }
    tx |= 0; tz |= 0;
    if (!this.isUnlocked(owner, 'building', type) || !this.canPlace(type, tx, tz, owner) || !this.canAfford(owner, d.cost)) return null;
    const old = type === 'gate' ? this._wallToGate(tx, tz, owner) : null;
    if (old) this._dropBuilding(old);
    this._pay(owner, d.cost);
    const b = this._addBuilding(type, owner, tx, tz, false);
    if (!NO_ROTATE.has(type)) b.rot = rotQ(rot);
    // (the foundation blocks nobody yet: units walk through it; _complete pushes them out and re-plans routes across it)
    this.events.emit('buildStart', { e: b });
    if (builderIds && builderIds.length) this.cmdBuild(builderIds, b.id, queue);
    else {
      // no builder given: nearest idle villager, else nearest villager
      let best = null, bd = 1e9, bi = false;
      for (const u of this.units) { if (u.dead || u.owner !== owner || u.type !== 'villager') continue; const idle = !u.order, dd = sq(u.x - b.x) + sq(u.z - b.z); if ((idle && !bi) || (idle === bi && dd < bd)) { best = u; bd = dd; bi = idle; } }
      if (best) this.cmdBuild([best.id], b.id);
    }
    return b.id;
  }
  // ---- turning a building (players asked for it). Turning is view only (b.rot, quarter turns).
  canRotate(owner, id) {
    const b = this.entities.get(id);
    return !!b && b.kind === 'building' && !b.dead && b.owner === owner && !NO_ROTATE.has(b.type);
  }
  cmdRotateBuilding(owner, id) {
    if (!this.canRotate(owner, id)) return false;
    const b = this.entities.get(id); b.rot = ((b.rot | 0) + 1) & 3;
    this.events.emit('buildingRot', { e: b });
    return true;
  }
  // ---- moving a finished building (owner approved 2026-11-29: instant, no cost, keeps hp/queue/garrison/rally)
  canMoveBuilding(owner, id) {
    const b = this.entities.get(id);
    return !!b && b.kind === 'building' && !b.dead && !!b.done && b.owner === owner && !NO_MOVE.has(b.type) && !(b.garrison && b.garrison.length);   // (a full building would carry its garrison across the map)
  }
  canMoveBuildingTo(owner, id, tx, tz) {
    if (!this.canMoveBuilding(owner, id) || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
    const b = this.entities.get(id);
    return this._moveSpotOk(owner, b, tx | 0, tz | 0) && this.canPlace(b.type, tx | 0, tz | 0, owner, b);
  }
  moveInRange(b, tx, tz) {
    if (!b || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
    const hx = b.homeTx != null ? (b.homeTx | 0) : (b.tx | 0);
    const hz = b.homeTz != null ? (b.homeTz | 0) : (b.tz | 0);
    const dx = (tx | 0) - hx, dz = (tz | 0) - hz;
    return dx * dx + dz * dz <= MOVE_RANGE * MOVE_RANGE;
  }
  // a move is for tidying a town, not for dropping a tower into an enemy base: the new spot must be within MOVE_RANGE
  // tiles of the building's original home tile, explored, at least MOVE_ENEMY_GAP tiles from any enemy building, and the
  // building must not have been hit in the last MOVE_HIT_T seconds
  _moveSpotOk(owner, b, tx, tz) {
    if (this.time - (b.hitT == null ? -1e9 : b.hitT) < MOVE_HIT_T) return false;
    if (!this.moveInRange(b, tx, tz)) return false;
    const cx = tx + b.size / 2, cz = tz + b.size / 2;
    if (!this._isExplored(owner, cx, cz)) return false;
    const hb = b.size / 2;
    for (const o of this.buildings) { if (o.dead || !this.isEnemy(owner, o.owner)) continue; if (Math.abs(o.x - cx) < MOVE_ENEMY_GAP + o.size / 2 + hb && Math.abs(o.z - cz) < MOVE_ENEMY_GAP + o.size / 2 + hb) return false; }
    for (const u of this.units) { if (u.dead || u.aboard || u.garrisoned || !this.isEnemy(owner, u.owner)) continue; if (Math.abs(u.x - cx) < MOVE_UNIT_GAP + hb && Math.abs(u.z - cz) < MOVE_UNIT_GAP + hb) return false; }
    return true;
  }
  cmdMoveBuilding(owner, id, tx, tz, rot = null) {
    if (!this.canMoveBuilding(owner, id) || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
    tx |= 0; tz |= 0;
    const b = this.entities.get(id);
    if (!this._moveSpotOk(owner, b, tx, tz) || !this.canPlace(b.type, tx, tz, owner, b)) return false;
    const newRot = rot != null && !NO_ROTATE.has(b.type) ? rotQ(rot) : (b.rot | 0);
    if (tx === b.tx && tz === b.tz) {
      if (newRot !== (b.rot | 0)) { b.rot = newRot; this.events.emit('buildingRot', { e: b }); }
      return true;
    }
    if (b.homeTx == null) { b.homeTx = b.tx; b.homeTz = b.tz; }
    const oldX = b.x, oldZ = b.z;
    if (b.type === 'dock') this._navBlockDock(b, 0); else this._block(b, 0);
    this._bAtSet(b, null);
    b.tx = tx; b.tz = tz;
    b.x = tx + b.size / 2; b.z = tz + b.size / 2; this._bMv = (this._bMv || 0) + 1;
    b.rot = newRot;
    const v = this._solidV(b);
    if (b.type === 'dock') this._navBlockDock(b, v); else this._block(b, v);
    this._bAtSet(b, b);
    if (b.type !== 'dock' && b.type !== 'wall' && b.type !== 'gate' && b.type !== 'rail') this._flatten(b);
    if (b.garrison && b.garrison.length) {
      for (const uid of b.garrison) { const u = this.entities.get(uid); if (u && !u.dead) { u.x = b.x; u.z = b.z; } }
    }
    if (v !== 3) { this._repathAround(b); this._pushOut(b); }
    for (const u of this.units) if (!u.dead && u.targetId === b.id) { u.path = null; u.pk = null; }
    b.sv = 0; b.known = 0;   // (other teams have not seen it at its new place: it must not show through their fog)
    this._bFogVer++;
    if (b.type === 'station') this._railDirty = true;
    this.events.emit('buildingMoved', { e: b, oldX, oldZ });
    return true;
  }
  _live(ids) { const out = []; for (const id of ids || []) { const u = this.entities.get(id); if (u && u.kind === 'unit' && !u.dead && !u.aboard && !u.garrisoned && !u.train) out.push(u); } return out; }
  // Explore: units wander toward unexplored tiles until they get any other order.
  cmdExplore(ids) { let n = 0; for (const u of this._live(ids)) { if (this._exploreStep(u)) n++; } return n > 0; }
  _exploreStep(u) {
    const m = this.map, N = m.size; let bx = -1, bz = -1, bs = -1e9;
    for (let k = 0; k < 40; k++) {
      const tx = 2 + (this.rand() * (N - 4) | 0), tz = 2 + (this.rand() * (N - 4) | 0);
      if (!m.isWalkable(tx, tz)) continue;
      const d = dhypot(tx - u.x, tz - u.z);
      // humans prefer tiles their team has not explored yet (sim-side team grid, never the local view fog)
      const ep = this.players[u.owner], eg = ep && !ep.isAI && this._tv ? this._tv.get(ep.team) : null;
      const fresh = eg ? (eg[tz * N + tx] === 0 ? 60 : eg[tz * N + tx] === 1 ? 10 : 0) : 30;
      const s = fresh - Math.abs(d - 22) * 0.8 + this.rand() * 15;
      if (s > bs) { bs = s; bx = tx; bz = tz; }
    }
    if (bx < 0) return false;
    this.cmdMove([u.id], bx + 0.5, bz + 0.5, false);
    u.explore = true; u.exploreT = this.time + 1.5;
    return true;
  }
  // Shift-queue (playtest 2026-11-14): an open-ended order (gathering: trees, farms, endless mines...; trade runs;
  // fishing; patrols) never finishes on its own, so nothing queued behind it would ever run. Queuing behind one ends it now
  // (queued open-ended orders are dropped the same way); a villager walking to drop off a load delivers it first.
  _setOrder(u, o, queue) {
    u.explore = false; if (u.hsId) u.hsId = 0; if (u.sheltered && !(o && o.bell)) { u.sheltered = 0; delete u.bellTask; }
    if (queue && o && o.type === 'move' && o.pat) {
      let po = null;
      for (let i = u.queue.length - 1; i >= 0; i--) { const q = u.queue[i]; if (q && q.type === 'move' && q.pat) { po = q; break; } }
      if (!po && u.order && u.order.type === 'move' && u.order.pat) po = u.order;
      if (po) {
        if (!po.wp) {
          if (po === u.order) {
            if (po.px == null) { po.px = u.x; po.pz = u.z; }
            if (po.fl) { po.wp = [[po.x, po.z], [po.px, po.pz]]; po.wi = 0; }
            else { po.wp = [[po.px, po.pz], [po.x, po.z]]; po.wi = 1; }
          } else {
            po.wp = po.px != null ? [[po.px, po.pz], [po.x, po.z]] : [[po.x, po.z]];
            po.wi = po.px != null ? 1 : 0;
          }
        }
        const last = po.wp[po.wp.length - 1];
        if (po.wp.length < 32 && (!last || sq(last[0] - o.x) + sq(last[1] - o.z) > 0.25)) po.wp.push([o.x, o.z]);
        return;
      }
    }
    if (queue && u.order && !u.order.auto) { for (let i = u.queue.length - 1; i >= 0; i--) if (isOpenOrder(u.queue[i])) u.queue.splice(i, 1); u.queue.push(o); if (isOpenOrder(u.order)) this._next(u); else if (u.order.type === 'return') u.order.resume = null; return; }
    if (u.order && u.order.type === 'gather') this._unhunt(u.order);
    u.queue.length = 0; u.order = o; u.targetId = o.targetId || null; u.path = null; u.pk = null; u.rpT = 0;
  }
  _unhunt(o) { const t = this.entities.get(o.targetId); if (t && PREY[t.type] && !t.live && t.anim !== 'die') t.hunted = false; }
  // mode 'am' (attack-move) / 'pat' (patrol): only units that can fight get the marks (see the move case); villagers,
  // carts, healers and unarmed ships of the selection walk there as on a plain move, in the same formation
  // face ([dx, dz], a right-drag: BFME-style): the formation faces that way instead of the direction of travel
  cmdMove(ids, x, z, queue = false, mode = null, face = null) {
    const us = this._live(ids); if (!us.length) return false;
    const N = this.map.size; x = Math.min(N - 1.01, Math.max(1, x)); z = Math.min(N - 1.01, Math.max(1, z));
    const land = us.filter(u => !u.naval), sea = us.filter(u => u.naval);
    // mixed land army: move together at the slowest military unit's speed (owner 2026-12-02)
    // (only for players' own selections: AI pushes and hunts keep each unit's own speed, the AI groups its army itself)
    let vmax = 0;
    if (land.length > 1 && !(this.players[land[0].owner] && this.players[land[0].owner].isAI)) {
      let lo = Infinity, hi = 0;
      for (const u of land) {
        const d = UNITS[u.type];
        if (!(d.atk > 0) || d.cls === 'civil') continue;
        const s = this._baseSpeed(u);
        if (s < lo) lo = s;
        if (s > hi) hi = s;
      }
      if (lo < Infinity && hi > lo + 1e-9) vmax = lo;
    }
    const amFighters = mode === 'am' ? land.filter(u => { const d = UNITS[u.type]; return d.cls !== 'civil' && d.atk > 0; }).map(u => u.id) : null;
    let faceRot = null;
    if (face && Array.isArray(face) && dhypot(face[0], face[1]) > 0.01) {
      const fl = dhypot(face[0], face[1]);
      faceRot = datan2(face[0] / fl, face[1] / fl);
    }
    const mv = (u, o, cap) => {
      const d = UNITS[u.type];
      if ((mode === 'am' || mode === 'pat') && d.cls !== 'civil' && d.atk > 0) { o.am = 1; if (mode === 'pat') o.pat = 1; }
      else if (u.type === 'healer' && amFighters && amFighters.length) { o.follow = amFighters.slice(); }
      if (cap) o.vmax = cap;
      if (faceRot != null) o.fr = faceRot;
      return o;
    };
    // a flow field pays off for a crowd, or a few units on a long trip; a lone unit (scouts, explorers: often sent
    // at unreachable tiles, where a field costs two whole-map sweeps) and a few units going a short way keep plain A*
    let mx = 0, mz = 0; for (const u of land) { mx += u.x; mz += u.z; }
    const far = land.length && dhypot(mx / land.length - x, mz / land.length - z) > 40;
    const grp = land.length >= 6 || (far && land.length >= 2) ? { path: null, tx: x, tz: z } : null;
    if (!grp && land.length) {
      if (land.length === 1 && !face) { const f = this._freeNear(x, z, land[0].owner); this._setOrder(land[0], mv(land[0], { type: 'move', x: f.x, z: f.z }, vmax), queue); }
      else for (const s of this._formation(land, x, z, face)) { const f = this._freeNear(s.x, s.z, s.u.owner); this._setOrder(s.u, mv(s.u, { type: 'move', x: f.x, z: f.z }, vmax), queue); }
    }
    if (grp) {
      const owner = land[0].owner, d = this._flowField(grp, owner, land[0], land), used = new Set();
      // every unit's spot on a cell the group can actually walk to (not inside a closed forest pocket), one unit per cell
      const spot = (sx, sz) => {
        const N = this.map.size, cx = Math.min(N - 2, Math.max(1, sx | 0)), cz = Math.min(N - 2, Math.max(1, sz | 0));
        for (let r = 0; r <= 10; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const nx = cx + i, nz = cz + j; if (nx < 1 || nz < 1 || nx >= N - 1 || nz >= N - 1) continue;
          const k = nz * N + nx; if (d[k] < 0 || used.has(k)) continue;
          used.add(k); return r === 0 ? { x: Math.min(N - 0.5, Math.max(0.5, sx)), z: Math.min(N - 0.5, Math.max(0.5, sz)) } : { x: nx + 0.5, z: nz + 0.5 };
        }
        return { x: grp.sx + 0.5, z: grp.sz + 0.5 };
      };
      for (const s of this._formation(land, grp.sx + 0.5, grp.sz + 0.5, face)) { const p = spot(s.x, s.z); this._setOrder(s.u, mv(s.u, { type: 'move', x: p.x, z: p.z, grp }, vmax), queue); }
    }
    if (sea.length) {
      this._navMode = true;
      try {
        const D = this._navCoastDist();
        const needFF = sea.length >= 4 || sea.some(u => dhypot(u.x - x, u.z - z) > 20 && !this._los(u.x, u.z, x, z, u.owner));
        const sgrp = needFF ? { path: null, tx: x, tz: z, nav: 1 } : null;
        const sd = sgrp ? this._flowField(sgrp, sea[0].owner, sea[0], sea) : null;
        const cols = Math.ceil(Math.sqrt(sea.length));
        const used = sd ? new Set() : null;
        const sspot = (sx, sz) => {
          const cx = Math.min(N - 1, Math.max(0, sx | 0)), cz = Math.min(N - 1, Math.max(0, sz | 0));
          for (const minD of [2, 0]) for (let r = 0; r <= 12; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
            const nx = cx + i, nz = cz + j; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
            const k = nz * N + nx; if (sd[k] < 0 || D[k] < minD || used.has(k)) continue;
            used.add(k); return r === 0 ? { x: sx, z: sz } : { x: nx + 0.5, z: nz + 0.5 };
          }
          return { x: sgrp.sx + 0.5, z: sgrp.sz + 0.5 };
        };
        const bx = sgrp ? sgrp.sx + 0.5 : x, bz = sgrp ? sgrp.sz + 0.5 : z;
        sea.forEach((u, i) => {
          const ox = ((i % cols) - (cols - 1) / 2) * 3.8, oz = (Math.floor(i / cols) - (Math.ceil(sea.length / cols) - 1) / 2) * 3.8;
          const f = sd ? sspot(bx + ox, bz + oz) : this._navOpenNear(x + ox, z + oz);
          this._setOrder(u, mv(u, sgrp ? { type: 'move', x: f.x, z: f.z, grp: sgrp } : { type: 'move', x: f.x, z: f.z }), queue);
        });
      } finally { this._navMode = false; }
    }
    return true;
  }
  // walk there and fight what comes into sight on the way (buildings too), then go on; patrol: back and forth between
  // where each unit starts the order and its spot at (x, z), attack-moving both ways, until another order
  cmdAttackMove(ids, x, z, queue = false) { return this.cmdMove(ids, x, z, queue, 'am'); }
  cmdPatrol(ids, x, z, queue = false) { return this.cmdMove(ids, x, z, queue, 'pat'); }
  // Line formation facing the direction of travel: melee in the front ranks, ranged behind them,
  // siege and civilians at the back. Each rank is wide and shallow ("like a rope"), and units are
  // matched to slots left-to-right by their current lateral position so paths do not cross.
  _formation(us, x, z, face = null) {
    let cx = 0, cz = 0; for (const u of us) { cx += u.x; cz += u.z; } cx /= us.length; cz /= us.length;
    let fx = x - cx, fz = z - cz; if (face && dhypot(face[0], face[1]) > 0.01) { fx = face[0]; fz = face[1]; } const fl = dhypot(fx, fz);
    if (fl < 0.5) { fx = 0; fz = 1; } else { fx /= fl; fz /= fl; }
    const rx = fz, rz = -fx; // right-hand vector
    const rank = u => { const d = UNITS[u.type]; return d.cls === 'siege' ? 3 : d.cls === 'civil' || !(d.atk > 0) ? 4 : d.range > 0 ? 2 : 1; };
    const groups = [1, 2, 3, 4].map(r => us.filter(u => rank(u) === r)).filter(g => g.length);
    // the formation most of the soldiers are set to (cmdFormation); line by default
    const fc = { box: 0, wedge: 0 }; let nf = 0;
    for (const u of us) { if (rank(u) === 4) continue; nf++; if (u.form === 'box' || u.form === 'wedge') fc[u.form]++; }
    const form = fc.box * 2 > nf ? 'box' : fc.wedge * 2 > nf ? 'wedge' : 'line';
    const total = us.length, width = form === 'box' ? Math.max(2, Math.ceil(Math.sqrt(total)) * 1.15) : Math.max(4, Math.min(16, Math.ceil(Math.sqrt(total) * 2.2)));
    const out = []; let back = 0, first = true;
    if (form === 'wedge') {
      // a V pointing the way: the first unit at the tip, then one on each side per step back (melee first)
      const order = groups.flat(), sp = 1.25;
      order.forEach((u, i) => {
        const r = Math.ceil(i / 2), side = i === 0 ? 0 : i % 2 ? -1 : 1;
        out.push({ u, x: x + rx * side * r * sp, z: z + rz * side * r * sp, b: r * sp * 0.95 });
      });
      // within each step the unit further left takes the left slot (paths do not cross)
      for (let i = 1; i + 1 < out.length; i += 2) {
        const a = out[i], b = out[i + 1], la = (a.u.x - cx) * rx + (a.u.z - cz) * rz, lb = (b.u.x - cx) * rx + (b.u.z - cz) * rz;
        if ((la > lb) !== (a.x * rx + a.z * rz > b.x * rx + b.z * rz)) { const t = a.u; a.u = b.u; b.u = t; }
      }
      for (const o of out) { o.x -= fx * o.b; o.z -= fz * o.b; back = Math.max(back, o.b); delete o.b; }
      groups.length = 0;
    }
    for (const g of groups) {
      const sp = rank(g[0]) === 3 ? 2.0 : 1.15, cols = Math.min(g.length, Math.max(1, Math.round(width * 1.15 / sp)));
      const rows = Math.ceil(g.length / cols);
      if (!first) back += sp * 0.5 + 0.6; first = false;
      for (let r = 0; r < rows; r++) {
        const row = g.slice(r * cols, (r + 1) * cols);
        // order this row's units by lateral position so the leftmost unit takes the leftmost slot
        const row2 = row.map(u => ({ u, l: (u.x - cx) * rx + (u.z - cz) * rz, id: u.id })).sort((p, q) => p.l - q.l || p.id - q.id);
        row2.forEach((p, i) => { const lo = (i - (row2.length - 1) / 2) * sp; out.push({ u: p.u, x: x + rx * lo - fx * back, z: z + rz * lo - fz * back }); });
        back += sp;
      }
      back -= sp;
    }
    // centre the block on the clicked point
    const sh = back / 2; const N = this.map.size;
    for (const o of out) { o.x = Math.min(N - 1.01, Math.max(1, o.x + fx * sh)); o.z = Math.min(N - 1.01, Math.max(1, o.z + fz * sh)); }
    return out;
  }
  cmdAttack(ids, targetId, queue = false) {
    const t = this.entities.get(targetId); if (!t || t.dead || t.aboard || t.garrisoned || (t.kind === 'resource' && !t.live)) return false;
    const us = this._live(ids);
    if (this.isPeace() && t.owner >= 0 && us.some(u => this.isEnemy(u.owner, t.owner))) {
      if (us.some(u => u.owner === this.me)) this.events.emit('notify', { text: tr('🕊 Barış süresi devam ediyor — düşmana saldırılamaz.'), type: 'warn' });
      return false;
    }
    let ok = false; const hl = [], fighters = [];
    for (const u of us) { if (u.type === 'healer') { if (this.isEnemy(u.owner, t.owner)) hl.push(u); continue; }
      if (!this._foe(u.owner, t) || UNITS[u.type].atk <= 0) continue; if (u.type === 'ram' && t.kind !== 'building') continue; if (t.naval && !(UNITS[u.type].range > 0)) continue; this._setOrder(u, { type: 'attack', targetId }, queue); fighters.push(u.id); ok = true; }
    if (hl.length) {
      if (fighters.length) {
        for (const h of hl) this._setOrder(h, { type: 'escort', follow: fighters.slice(), targetId, et: 0 }, queue);
        ok = true;
      } else if (this.cmdMove(hl.map(h => h.id), t.x, t.z, queue)) ok = true;
    }
    return ok;
  }
  cmdGather(ids, targetId, queue = false) {
    const t = this.entities.get(targetId); if (!t || t.dead) return false;
    if (t.type === 'fish') return this._navCmdFish(ids, t);
    const us = this._live(ids).filter(u => u.type === 'villager'); if (!us.length) return false;
    if (t.kind === 'building') {
      if (t.type === 'pasture') return this._pasCmd(us, t, queue);
      if (t.type !== 'farm') return false;
      for (const u of us) { if (u.owner !== t.owner) continue; this._setOrder(u, t.done ? { type: 'gather', targetId, res: 'food', rt: 'farm', x: t.x, z: t.z, acc: 0, tick: 0, dep: 0 } : { type: 'build', targetId }, queue); }
      if (!queue && t.done && t.owner === this.me && this._resWorkers(t.id, t.owner) > FARM_SLOTS) this._warnFarmFull(t.owner, t);
      return true;
    }
    if (t.kind !== 'resource') return false;
    if (t.live) return this.cmdAttack(us.map(u => u.id), targetId, queue);   // (a live predator is fought first, then hunted)
    for (const u of us) this._setOrder(u, { type: 'gather', targetId, res: RES_OF[t.type], rt: t.type, x: t.x, z: t.z, acc: 0, tick: 0 }, queue);
    return true;
  }
  // remember a villager's active gather task so finishing a construction job resumes it
  _buildResume(u, queue) {
    if (queue || !u.order) return null;
    let r = null;
    if (u.order.type === 'gather') r = this._cloneOrder(u.order);
    else if ((u.order.type === 'return' || u.order.type === 'build') && u.order.resume && u.order.resume.type === 'gather') r = this._cloneOrder(u.order.resume);
    if (r && r.haul) r.haul = false;
    return r;
  }
  cmdBuild(ids, buildingId, queue = false) {
    const b = this.entities.get(buildingId); if (!b || b.dead || b.kind !== 'building') return false;
    const us = this._live(ids).filter(u => u.type === 'villager' && u.owner === b.owner); if (!us.length) return false;
    for (const u of us) {
      const resume = this._buildResume(u, queue);
      const ord = { type: 'build', targetId: buildingId, line: b.line || null };
      if (resume) ord.resume = resume;
      this._setOrder(u, ord, queue);   // (a wall piece: the builder knows its line)
    }
    return true;
  }
  cmdRepair(ids, targetId, queue = false) {
    const t = this.entities.get(targetId);
    if (!t || t.dead || t.kind !== 'unit' || t.naval || t.aboard || t.garrisoned || t.hp >= t.maxHp) return false;
    const d = UNITS[t.type]; if (!d || d.cls !== 'siege') return false;
    const us = this._live(ids).filter(u => u.type === 'villager' && u.owner === t.owner);
    if (!us.length) return false;
    for (const u of us) this._setOrder(u, { type: 'repair', targetId, hitT: t.hitT || 0, cw: 0, cs: 0 }, queue);
    return true;
  }
  cmdUnitQueue(unitId, action, index, key) {
    const u = this.entities.get(unitId);
    if (!u || u.dead || u.kind !== 'unit' || u.aboard || u.garrisoned || !Array.isArray(u.queue)) return false;
    if (!Number.isInteger(index) || index < 0) return false;
    if (typeof key === 'string' && key.length) {
      if (!u.queue[index] || unitOrderKey(u.queue[index]) !== key) {
        const start = action === 'front' ? 1 : 0;
        index = -1;
        for (let j = start; j < u.queue.length; j++) if (unitOrderKey(u.queue[j]) === key) { index = j; break; }
      }
    }
    if (index < 0 || index >= u.queue.length) return false;
    if (action === 'cancel') { u.queue.splice(index, 1); return true; }
    if (action === 'front') {
      if (index === 0 || isOpenOrder(u.queue[index])) return false;
      const [it] = u.queue.splice(index, 1);
      u.queue.unshift(it);
      return true;
    }
    return false;
  }
  cmdFormation(ids, form) {
    if (!FORMATIONS.includes(form)) return false;
    let n = 0; for (const u of this._live(ids)) { const d = UNITS[u.type]; if (d.cls === 'civil' || !(d.atk > 0) || u.naval) continue; u.form = form === 'line' ? undefined : form; n++; }
    return n > 0;
  }
  cmdStance(ids, stance) {
    if (!STANCES.includes(stance)) return false;
    let n = 0; for (const u of this._live(ids)) { const d = UNITS[u.type]; if (d.cls === 'civil' || !(d.atk > 0)) continue; u.stance = stance === 'aggressive' ? undefined : stance; n++; }
    return n > 0;
  }
  cmdStop(ids) { for (const u of this._live(ids)) { if (u.order && u.order.type === 'gather') this._unhunt(u.order); if (u.sheltered) { u.sheltered = 0; delete u.bellTask; } u.order = null; u.queue.length = 0; u.path = null; u.pk = null; u.targetId = null; u.state = 'idle'; u.anim = 'idle'; } return true; }
  _cloneOrder(o) {
    if (!o || typeof o !== 'object') return null;
    const c = {};
    for (const k in o) {
      if (k === 'grp' || k === 'path') continue;
      c[k] = k === 'resume' ? this._cloneOrder(o[k]) : o[k];
    }
    c.fail = 0; c.sp = 0; c.so = 0; c.dadm = 0;
    return c;
  }
  // Nearest own finished shelter building (Town Center, Castle, Tower) for a villager; ties broken by id.
  _nearestShelter(u, roomOnly = false, planned = null) {
    let best = null, bd = 1e18;
    for (const b of this.buildings) {
      const cap = SHELTER_CAP[b.type];
      if (!cap || b.owner !== u.owner || b.dead || !b.done) continue;
      if (roomOnly) {
        const used = planned ? (planned.get(b.id) || 0) : (b.garrison ? b.garrison.length : 0);
        if (used >= cap) continue;
      }
      const d = sq(b.x - u.x) + sq(b.z - u.z);
      if (d < bd || (d === bd && best && b.id < best.id)) { bd = d; best = b; }
    }
    return best;
  }
  // Walkable exit tiles around a shelter building (front/door side first, deterministic; prefers open non-pocket tiles).
  _exitSpots(b, owner) {
    const N = this.map.size, open = [], all = [];
    const fx = b.x, fz = b.z + b.size / 2 + 0.8;
    const x0 = Math.max(1, b.tx - 2), x1 = Math.min(N - 2, b.tx + b.size + 1);
    const z0 = Math.max(1, b.tz - 2), z1 = Math.min(N - 2, b.tz + b.size + 1);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      if (!b.dead && tx >= b.tx && tx < b.tx + b.size && tz >= b.tz && tz < b.tz + b.size) continue;
      if (!this._pass(tx, tz, owner)) continue;
      const sx = tx + 0.5, sz = tz + 0.5;
      const spot = { x: sx, z: sz, d: sq(sx - fx) + sq(sz - fz), tx, tz };
      all.push(spot);
      if (this._isOpen(tx, tz, owner)) open.push(spot);
    }
    const spots = open.length ? open : all;
    spots.sort((a, c) => a.d - c.d || a.tz - c.tz || a.tx - c.tx);
    return spots;
  }
  _resumeBellTask(u) {
    const task = u.bellTask;
    u.sheltered = 0; delete u.bellTask;
    if (task && task.order) {
      u.order = task.order; u.queue = Array.isArray(task.queue) ? task.queue : [];
      u.targetId = u.order.targetId || null; u.path = null; u.pk = null; u.rpT = 0;
    } else {
      u.order = null; u.queue.length = 0; u.targetId = null; u.path = null; u.pk = null; u.state = 'idle'; u.anim = 'idle';
    }
  }
  // Eject all villagers garrisoned inside building b, placing them next to b and resuming their saved task.
  _ungarrison(b, resumeTask = true) {
    if (!b || !b.garrison || !b.garrison.length) return [];
    const ids = b.garrison.slice();
    b.garrison = [];
    const spots = this._exitSpots(b, b.owner);
    const out = [];
    let k = 0;
    for (const id of ids) {
      const u = this.entities.get(id);
      if (!u || u.dead) continue;
      u.garrisoned = 0; delete u.garrisoned;
      if (spots.length) {
        const s = spots[k % spots.length], ring = Math.floor(k / spots.length) * 0.25;
        const nx = s.x + (ring ? dcos(k * 2.4) * ring : 0);
        const nz = s.z + (ring ? dsin(k * 2.4) * ring : 0);
        if (this._pass(nx | 0, nz | 0, u.owner)) { u.x = nx; u.z = nz; } else { u.x = s.x; u.z = s.z; }
      } else {
        const f = this._freeOpenNear(b.x, b.z + b.size / 2 + 0.8, u.owner);
        u.x = f.x; u.z = f.z;
      }
      k++;
      if (resumeTask) this._resumeBellTask(u);
      else {
        u.sheltered = 0; delete u.bellTask;
        u.order = null; u.queue.length = 0; u.targetId = null; u.path = null; u.pk = null; u.state = 'idle'; u.anim = 'idle';
      }
      out.push(u);
    }
    if (out.length) this.events.emit('ungarrison', { building: b, units: out });
    return out;
  }
  _uGarrison(u, o, dt) {
    let b = o.targetId ? this.entities.get(o.targetId) : null;
    const okShelter = s => !!s && !s.dead && s.done && s.owner === u.owner && SHELTER_CAP[s.type] > 0;
    const hasRoom = s => okShelter(s) && (s.garrison ? s.garrison.length : 0) < SHELTER_CAP[s.type];
    if (!okShelter(b)) {
      b = this._nearestShelter(u, true) || this._nearestShelter(u, false);
      if (!b) { this._resumeBellTask(u); return; }
      o.targetId = b.id; u.targetId = b.id; u.sheltered = b.id; u.path = null; u.pk = null; o.fail = 0; o.wait = 0;
    }
    if (o.wait) {
      u.state = 'idle'; u.anim = 'idle';
      o.wt = (o.wt || 0) + dt;
      if (o.wt < 1) return;
      o.wt = 0;
      const alt = this._nearestShelter(u, true);
      if (alt) { o.targetId = alt.id; u.targetId = alt.id; u.sheltered = alt.id; u.path = null; u.pk = null; o.fail = 0; o.wait = 0; }
      return;
    }
    if (!this._approach(u, b, dt, 1.4)) {
      if ((o.fail || 0) >= 4) {
        o.fail = 0;
        const alt = this._nearestShelter(u, true);
        if (alt && alt.id !== b.id) { o.targetId = alt.id; u.targetId = alt.id; u.sheltered = alt.id; u.path = null; u.pk = null; }
        else { o.wait = 1; o.wt = 0; u.state = 'idle'; u.anim = 'idle'; }
      }
      return;
    }
    if (hasRoom(b)) {
      if (!b.garrison) b.garrison = [];
      b.garrison.push(u.id);
      u.garrisoned = b.id;
      u.sheltered = b.id;
      u.x = b.x; u.z = b.z;
      u.order = null; u.queue.length = 0; u.path = null; u.pk = null; u.targetId = null; u.state = 'idle'; u.anim = 'idle';
      this.events.emit('garrison', { unit: u, building: b });
      return;
    }
    const alt = this._nearestShelter(u, true);
    if (alt) { o.targetId = alt.id; u.targetId = alt.id; u.sheltered = alt.id; u.path = null; u.pk = null; o.fail = 0; return; }
    o.wait = 1; o.wt = 0; u.state = 'idle'; u.anim = 'idle';
  }
  // Town bell (2026-11-26; garrison inside 2026-11-27): first press sends all villagers to garrison inside the nearest
  // own shelter building (Town Center, Castle, Tower) and saves their tasks; second press ungarrisons everyone next to
  // their shelter and returns them to their previous task. MP-safe (owner forced in execCommand).
  cmdTownBell(owner) {
    const p = this.players[owner]; if (!p || p.defeated) return false;
    if (!p.bell) {
      const shelters = this.buildings.filter(b => b.owner === owner && !b.dead && b.done && SHELTER_CAP[b.type] > 0);
      if (!shelters.length) return false;
      p.bell = true;
      const planned = new Map();
      for (const b of shelters) planned.set(b.id, b.garrison ? b.garrison.length : 0);
      for (const u of this.units) {
        if (u.dead || u.aboard || u.garrisoned || u.owner !== owner || u.type !== 'villager') continue;
        const prev = u.order && !u.order.bell ? { order: this._cloneOrder(u.order), queue: (u.queue || []).map(q => this._cloneOrder(q)).filter(Boolean) } : null;
        const b = this._nearestShelter(u, true, planned) || this._nearestShelter(u, false);
        if (!b) continue;
        planned.set(b.id, (planned.get(b.id) || 0) + 1);
        this._setOrder(u, { type: 'garrison', targetId: b.id, bell: 1 }, false);
        u.sheltered = b.id;
        if (prev) u.bellTask = prev; else delete u.bellTask;
      }
      this.events.emit('townBell', { owner, active: true });
      return true;
    }
    p.bell = false;
    for (const b of this.buildings) {
      if (b.owner === owner && !b.dead && b.garrison && b.garrison.length) this._ungarrison(b, true);
    }
    for (const u of this.units) {
      if (u.dead || u.aboard || u.garrisoned || u.owner !== owner || u.type !== 'villager' || !u.sheltered) continue;
      const still = !u.order || !!u.order.bell;
      if (still) this._resumeBellTask(u);
      else { u.sheltered = 0; delete u.bellTask; }
    }
    this.events.emit('townBell', { owner, active: false });
    return true;
  }
  // Surrender / resign: marks the player defeated, removes their buildings and units deterministically on every peer,
  // reveals the map for them, and checks victory right away. MP-safe (owner forced in execCommand).
  cmdSurrender(owner) {
    const p = this.players[owner];
    if (!p || p.defeated || p.spectator || this.over || this.cfg.tutorial || this.cfg.sandbox) return false;
    if (this.players.filter(x => !x.spectator).length < 2) return false;
    p.defeated = true;
    for (const e of [...this.buildings, ...this.units]) if (e.owner === owner && !e.dead) this._kill(e, null);
    const meSpec = !!(this.players[this.me] && this.players[this.me].spectator);
    if (p.id !== this.me) {
      this.events.emit('notify',
        meSpec ? { text: tr('{0} teslim oldu!', p.name), type: 'info' }
        : this.isAlly(p.id, this.me) ? { text: tr('{0} teslim oldu!', p.name), type: 'warn' }
        : { text: tr('{0} teslim oldu!', p.name), type: 'good' });
    } else {
      this.reveal = true;
    }
    // Update fog on every peer so per-team vision grids (this._tv) stay identical across all clients
    this._updateFog();
    this.events.emit('playerDefeated', { id: p.id, team: p.team, surrendered: true });
    this._checkWin();
    if (p.id === this.me && !this.over) this.events.emit('notify', { text: tr('Teslim oldun — izleme modundasın.'), type: 'info' });
    return true;
  }

  train(buildingId, unitType) {
    const b = this.entities.get(buildingId), d = UNITS[unitType];
    if (!b || b.dead || b.kind !== 'building' || !b.done || !d) return false;
    if (!BUILDINGS[b.type].trains.includes(unitType) || !this.isUnlocked(b.owner, 'unit', unitType) || b.queue.length >= TRAIN_QUEUE_MAX || !this.canAfford(b.owner, d.cost)) return false;
    this._pay(b.owner, d.cost); b.queue.push({ kind: 'unit', id: unitType, t: 0, total: d.time }); return true;
  }
  research(buildingId, techId) {
    let b = this.entities.get(buildingId); const d = TECHS[techId];
    if (!b || b.dead || b.kind !== 'building' || !b.done || !d) return false;
    const p = this.players[b.owner];
    if (!BUILDINGS[b.type].researches.includes(techId) || !this.isUnlocked(b.owner, 'tech', techId) || p.pending.includes(techId) || !this.canAfford(b.owner, d.cost)) return false;
    // several buildings of this type: a busy one hands the research to the idle / least busy one (lowest id on a tie),
    // so techs run in parallel (2026-11-24 player report: "3 banks, all upgrades queue on one bank")
    if (b.queue.length) {
      const b0 = b;
      for (const o of this.buildings) if (o.owner === b0.owner && o.type === b0.type && o.done && !o.dead && (o.queue.length < b.queue.length || (o.queue.length === b.queue.length && o.id < b.id))) b = o;
    }
    this._pay(b.owner, d.cost); p.pending.push(techId); b.queue.push({ kind: 'tech', id: techId, t: 0, total: d.time }); return true;
  }
  // permanent terrain reachability mask (0/1 per tile) from player `owner`'s start over land/shallows (tiles !== 4 && !== 5)
  _landReach(owner) {
    const m = this.map, N = m.size, T = m.tiles;
    if (!this._landReachC || this._landReachC.map !== m) this._landReachC = { map: m, by: new Map() };
    const cached = this._landReachC.by.get(owner);
    if (cached) return cached;
    const p = this.players[owner];
    const reach = new Uint8Array(N * N);
    let rx0 = N, rx1 = -1, rz0 = N, rz1 = -1;
    if (!p || p.spectator) { const res = { reach, rx0, rx1, rz0, rz1 }; this._landReachC.by.set(owner, res); return res; }
    let sx = Math.max(1, Math.min(N - 2, p.startX | 0));
    let sz = Math.max(1, Math.min(N - 2, p.startZ | 0));
    if (T[sz * N + sx] === 4 || T[sz * N + sx] === 5) {
      const anchor = this.buildings.find(b => !b.dead && b.owner === owner) || this.units.find(u => !u.dead && !u.naval && u.owner === owner);
      if (anchor) { sx = Math.max(1, Math.min(N - 2, anchor.x | 0)); sz = Math.max(1, Math.min(N - 2, anchor.z | 0)); }
    }
    const q = new Int32Array(N * N);
    let qh = 0, qt = 0;
    const startIdx = sz * N + sx;
    if (T[startIdx] !== 4 && T[startIdx] !== 5) {
      reach[startIdx] = 1; q[qt++] = startIdx;
      rx0 = rx1 = sx; rz0 = rz1 = sz;
    }
    while (qh < qt) {
      const c = q[qh++], cx = c % N, cz = (c / N) | 0;
      if (cx < rx0) rx0 = cx; if (cx > rx1) rx1 = cx;
      if (cz < rz0) rz0 = cz; if (cz > rz1) rz1 = cz;
      if (cx > 1) { const k = c - 1; if (!reach[k] && T[k] !== 4 && T[k] !== 5) { reach[k] = 1; q[qt++] = k; } }
      if (cx < N - 2) { const k = c + 1; if (!reach[k] && T[k] !== 4 && T[k] !== 5) { reach[k] = 1; q[qt++] = k; } }
      if (cz > 1) { const k = c - N; if (!reach[k] && T[k] !== 4 && T[k] !== 5) { reach[k] = 1; q[qt++] = k; } }
      if (cz < N - 2) { const k = c + N; if (!reach[k] && T[k] !== 4 && T[k] !== 5) { reach[k] = 1; q[qt++] = k; } }
    }
    const res = { reach, rx0, rx1, rz0, rz1 };
    this._landReachC.by.set(owner, res);
    return res;
  }
  // true when `owner` (or any active player when omitted) can place a dock reachable on land from their start (or already owns one)
  hasDockWater(owner = null) {
    const m = this.map, N = m.size, T = m.tiles;
    const blkV = this._blkV || 0, bLen = this.buildings.length, bVer = this._bFogVer || 0;
    if (!this._hasDockWater) { this._landReachC = null; this._navSailM = null; this._dockWaterStatic = null; }
    if (!this._hasDockWater || this._hasDockWater.map !== m || this._hasDockWater.blkV !== blkV || this._hasDockWater.bLen !== bLen || this._hasDockWater.bVer !== bVer) {
      this._hasDockWater = { map: m, blkV, bLen, bVer, by: new Map() };
    }
    const cache = this._hasDockWater;
    const key = owner == null ? -1 : owner;
    if (cache.by.has(key)) return cache.by.get(key);
    if (owner == null) {
      const active = this.players.filter(p => p && !p.spectator && !p.defeated);
      if (active.length) {
        let any = false;
        for (const p of active) if (this.hasDockWater(p.id)) { any = true; break; }
        cache.by.set(key, any);
        return any;
      }
    } else {
      if (this.buildings.some(b => !b.dead && b.owner === owner && b.type === 'dock')) { cache.by.set(key, true); return true; }
      const p = this.players[owner];
      if (!p || p.spectator) { cache.by.set(key, false); return false; }
    }
    const sz = BUILDINGS.dock.size;
    const minW = Math.max(2, sz - 1), minL = Math.max(3, sz), maxW = sz * sz - minL;
    // tiles never change after map gen: cache the sail bounding box and water prefix sum once per map
    let ps = this._dockWaterStatic;
    if (!ps || ps.map !== m) {
      const sail = this._navSailMask();
      let sx0 = N, sx1 = -1, sz0 = N, sz1 = -1;
      const W = N + 1;
      const wSum = new Int32Array(W * W);
      for (let z = 0; z < N; z++) {
        const row = z * N, pRow = (z + 1) * W, prevRow = z * W;
        let rw = 0;
        for (let x = 0; x < N; x++) {
          const i = row + x;
          if (sail[i]) { if (x < sx0) sx0 = x; if (x > sx1) sx1 = x; if (z < sz0) sz0 = z; if (z > sz1) sz1 = z; }
          const t = T[i];
          if (t === 3 || t === 4) rw++;
          wSum[pRow + x + 1] = wSum[prevRow + x + 1] + rw;
        }
      }
      ps = this._dockWaterStatic = { map: m, sx0, sx1, sz0, sz1, wSum, W };
    }
    if (ps.sx0 > ps.sx1) { cache.by.set(key, false); return false; }
    let txMin = Math.max(1, ps.sx0 - sz - 1), txMax = Math.min(N - 1 - sz, ps.sx1 + 2);
    let tzMin = Math.max(1, ps.sz0 - sz - 1), tzMax = Math.min(N - 1 - sz, ps.sz1 + 2);
    let reach = null;
    if (owner != null) {
      const lr = this._landReach(owner);
      if (lr.rx0 > lr.rx1) { cache.by.set(key, false); return false; }
      reach = lr.reach;
      txMin = Math.max(txMin, lr.rx0 - sz); txMax = Math.min(txMax, lr.rx1 + 1);
      tzMin = Math.max(tzMin, lr.rz0 - sz); tzMax = Math.min(tzMax, lr.rz1 + 1);
    }
    let found = false;
    const { wSum, W } = ps;
    outer: for (let tz = tzMin; tz <= tzMax; tz++) {
      const r0 = tz * W, r1 = (tz + sz) * W;
      for (let tx = txMin; tx <= txMax; tx++) {
        const w = wSum[r1 + tx + sz] - wSum[r0 + tx + sz] - wSum[r1 + tx] + wSum[r0 + tx];
        if (w < minW || w > maxW) continue;
        if (!this.canPlace('dock', tx, tz, owner)) continue;
        if (!reach) { found = true; break outer; }
        for (let j = -1; j <= sz; j++) {
          const z = tz + j; if (z < 1 || z >= N - 1) continue;
          const zOff = z * N;
          for (let i = -1; i <= sz; i++) {
            const x = tx + i; if (x < 1 || x >= N - 1) continue;
            const k = zOff + x;
            if (reach[k] && T[k] !== 3 && T[k] !== 4) { found = true; break outer; }
          }
        }
      }
    }
    cache.by.set(key, found);
    return found;
  }
  // the named buildings the next age still needs (finished ones count)
  ageMissingTypes(owner) {
    const p = this.players[owner], a = p && AGES[p.age + 1]; if (!a || !a.reqTypes) return [];
    return a.reqTypes.filter(t => {
      if (t === 'dock' && !this.hasDockWater(owner)) return false;
      return !this.buildings.some(b => b.owner === owner && b.type === t && b.done && !b.dead);
    });
  }
  // seconds left before the next age-up may start (the minimum stay in the current age)
  ageWait(owner) {
    const p = this.players[owner], a = p && AGES[p.age + 1]; if (!a || !a.minStay || this.cfg.tutorial) return 0;   // (tutorial: no minimum stay)
    return Math.max(0, (p.ageAt || 0) + a.minStay - this.time);
  }
  _typesOwned(owner) { const s = new Set(); for (const b of this.buildings) if (b.owner === owner && b.done && !['house', 'wall', 'gate', 'towncenter'].includes(b.type)) s.add(b.type); return s.size; }
  canAgeUp(owner) {
    const p = this.players[owner]; if (!p) return { ok: false, reason: 'Oyuncu yok' };
    if (p.age >= 4) return { ok: false, reason: 'Zaten son çağdasın' };
    if (this.buildings.some(b => b.owner === owner && b.queue.some(q => q.kind === 'age'))) return { ok: false, reason: 'Çağ atlama sürüyor' };
    const a = AGES[p.age + 1];
    const excl = { house: 1, wall: 1, gate: 1, towncenter: 1, dock: 1 };
    let avail = 0;
    for (const [id, b] of Object.entries(BUILDINGS)) {
      if (excl[id] || b.legacy || (b.age | 0) > (p.age | 0)) continue;
      avail++;
    }
    const reqB = Math.min(a.reqBuildings, avail);
    if (this._typesOwned(owner) < reqB) return { ok: false, reason: tr('En az {0} farklı bina türü gerekli (ev ve sur hariç)', reqB) };
    const miss = this.ageMissingTypes(owner);
    if (miss.length) return { ok: false, reason: tr('{0} gerekli', miss.map(t => tr(BUILDINGS[t].name)).join(', ')) };
    const wait = this.ageWait(owner);
    if (wait > 0) return { ok: false, reason: tr('Bu çağda biraz daha kalmalısın ({0} dk)', Math.ceil(wait / 60)) };
    if (!this.canAfford(owner, a.cost)) return { ok: false, reason: 'Yetersiz kaynak' };
    return { ok: true, reason: '' };
  }
  // developer mode: jump straight to any age (also back), as if aged up there; cancels a running age-up
  devSetAge(age) {
    if (!this.cfg.dev) return false;
    const p = this.players[this.me]; if (!p) return false;
    age = Math.max(0, Math.min(AGES.length - 1, age | 0)); if (age === p.age) return false;
    for (const b of this.buildings) if (b.owner === p.id) for (let i = b.queue.length - 1; i >= 0; i--) if (b.queue[i].kind === 'age') b.queue.splice(i, 1);
    p.age = age; p.ageProgress = 0; p.ageAt = this.time; this._rescaleBuildings(p); this._bFogVer++;
    this.events.emit('ageUp', { owner: p.id, age, dev: true });
    this.events.emit('notify', { text: tr('{0} (geliştirici modu)', tr(AGES[age].name)), type: 'good' });
    return true;
  }
  ageUp(buildingId) {
    const b = this.entities.get(buildingId); if (!b || b.dead || b.type !== 'towncenter' || !b.done) return false;
    if (!this.canAgeUp(b.owner).ok) return false;
    const p = this.players[b.owner], a = AGES[p.age + 1];
    // (owner 2026-11-14: the age-up goes to the FRONT of the queue; a unit in training keeps its progress and goes on afterwards)
    this._pay(b.owner, a.cost); b.queue.unshift({ kind: 'age', id: a.id, t: 0, total: a.time }); p.ageProgress = 0;
    this.events.emit('ageUpStart', { owner: b.owner }); return true;
  }
  // id (optional): the entry the player clicked; if the queue moved before the command ran (multiplayer delay: the
  // front one finished, an age-up went in front), the last entry with that id is cancelled instead
  cancelQueue(buildingId, index, id) {
    const b = this.entities.get(buildingId); if (!b || b.kind !== 'building') return false;
    if ((typeof id === 'string' || typeof id === 'number') && (!b.queue[index] || b.queue[index].id !== id)) { index = -1; for (let j = b.queue.length - 1; j >= 0; j--) if (b.queue[j].id === id) { index = j; break; } }
    const q = b.queue[index]; if (!q) return false;
    b.queue.splice(index, 1); this._refundQ(b.owner, q); return true;
  }
  cmdQueueFront(buildingId, index, id) {
    const b = this.entities.get(buildingId); if (!b || b.dead || b.kind !== 'building') return false;
    const headAge = !!(b.queue[0] && b.queue[0].kind === 'age');
    const minIdx = headAge ? 2 : 1;
    if ((typeof id === 'string' || typeof id === 'number') && (!b.queue[index] || b.queue[index].id !== id)) {
      index = -1;
      for (let j = minIdx; j < b.queue.length; j++) if (b.queue[j].id === id) { index = j; break; }
    }
    if (!Number.isInteger(index) || index < minIdx || index >= b.queue.length) return false;
    const [q] = b.queue.splice(index, 1);
    b.queue.splice(headAge ? 1 : 0, 0, q);
    return true;
  }
  _refundQ(owner, q) {
    const p = this.players[owner];
    if (q.kind === 'unit') this._refund(owner, UNITS[q.id].cost);
    else if (q.kind === 'tech') { this._refund(owner, TECHS[q.id].cost); const i = p.pending.indexOf(q.id); if (i >= 0) p.pending.splice(i, 1); }
    else if (q.kind === 'age') { this._refund(owner, AGES[q.id].cost); p.ageProgress = 0; }
  }
  setRally(buildingId, x, z, targetId = null) { const b = this.entities.get(buildingId); if (!b || b.kind !== 'building' || !(BUILDINGS[b.type] && (BUILDINGS[b.type].trains || []).length)) return false; /* (only buildings that train units take a flag, owner 2026-11-15) */ const t = targetId != null ? this.entities.get(targetId) : null; b.rally = { x, z, tid: t ? t.id : null, rtype: t && t.kind === 'resource' ? t.type : null }; return true; }
  // live villagers of owner currently assigned to gather entity id (working, walking, or carrying back)
  _resWorkers(id, owner) {
    let n = 0;
    for (const u of this.units) {
      if (u.dead || u.owner !== owner || u.type !== 'villager') continue;
      let o = u.order; if (o && o.type === 'return') o = o.resume;
      if (o && o.type === 'gather' && o.targetId === id) n++;
    }
    return n;
  }
  // true when a resource tile (or its mine deposit) has no free work slots left for owner
  _resFull(e, owner, mineFull) {
    if (!e || e.dead || !(e.amount > 0)) return true;
    if (e.type === 'stone' || e.type === 'gold') {
      const dep = this._depOf(e);
      if (mineFull && mineFull.has(dep)) return mineFull.get(dep);
      let n = 0;
      for (const u of this.units) {
        if (u.dead || u.owner !== owner || u.type !== 'villager') continue;
        let o = u.order; if (o && o.type === 'return') o = o.resume;
        if (!o || o.type !== 'gather') continue;
        if (o.dadm === dep) { n++; continue; }
        if (!o.dadm && (o.rt === 'stone' || o.rt === 'gold')) {
          const te = this.entities.get(o.targetId);
          if (te && !te.dead && this._depOf(te) === dep) n++;
        }
      }
      const full = n >= MINE_CAP;
      if (mineFull) mineFull.set(dep, full);
      return full;
    }
    const K = SPOTS[e.type];
    if (K) {
      const cap = Math.min(K, this._spotCands(e, owner).length >> 1);
      if (cap <= 0) return true;
      return this._resWorkers(e.id, owner) >= cap;
    }
    return false;
  }
  // true when tile (x, z) has been explored by owner's team (sim-side team grid, deterministic, never view fog)
  _isExplored(owner, x, z) {
    if (this.cfg.fog === 'explored') return true;
    const g = this._tv && this._tv.get(this.teamOf(owner));
    if (!g) return false;
    const N = this.map.size, tx = Math.min(N - 1, Math.max(0, x | 0)), tz = Math.min(N - 1, Math.max(0, z | 0));
    return g[tz * N + tx] > 0;
  }
  // Where a freshly trained villager (or fishboat) should work when the rally flag sits on a resource / farm / pasture.
  // If that target's slots are full, redirects only to an explored same-type resource with room within REDIRECT_R tiles;
  // otherwise returns null so the villager walks to the rally point and waits near the target.
  _rallyWork(b) {
    const REDIRECT_R = 16;
    const ra = b.rally; if (!ra) return null;
    const t = ra.tid != null ? this.entities.get(ra.tid) : null;
    if (t && !t.dead && t.kind === 'building') {
      if (t.type === 'farm' || t.type === 'pasture') {
        const cap = t.type === 'farm' ? FARM_SLOTS : 6;
        if (this._resWorkers(t.id, b.owner) < cap) return t;
        let best = null, bd = REDIRECT_R;
        for (const o of this.buildings) {
          if (o === t || o.dead || !o.done || o.owner !== b.owner || o.type !== t.type) continue;
          if (this._resWorkers(o.id, b.owner) >= cap) continue;
          const d = dhypot(o.x - t.x, o.z - t.z); if (d <= bd) { bd = d; best = o; }
        }
        return best;
      }
      // flag on a drop-off camp (lumber camp, mining camp, mill): work the nearest matching free explored resource around it
      const bd0 = BUILDINGS[t.type], drop = bd0 && t.owner === b.owner && !(bd0.trains || []).length ? bd0.dropoff : null; if (!drop) return null;
      const mf = new Map();
      let best = null, bd = REDIRECT_R;
      for (const e of this.entities.values()) {
        if (e.kind !== 'resource' || e.dead || !(e.amount > 0) || e.type === 'fish' || !drop.includes(RES_OF[e.type])) continue;
        if (!this._isExplored(b.owner, e.x, e.z)) continue;
        const d = dhypot(e.x - t.x, e.z - t.z);
        if (d >= bd) continue;
        if (this._resFull(e, b.owner, mf)) continue;
        bd = d; best = e;
      }
      return best;
    }
    const aliveRes = t && !t.dead && t.kind === 'resource' && t.amount > 0;
    if (aliveRes && (t.type === 'fish' || !this._resFull(t, b.owner))) return t;
    const want = aliveRes ? t.type : ra.rtype; if (!want) return null; // flag on plain ground: villager just walks there
    const mf = new Map();
    let best = null, bd = 1e9;
    const maxD = want === 'fish' ? 20 : REDIRECT_R;
    for (const e of this.entities.values()) {
      if (e.kind !== 'resource' || e.dead || !(e.amount > 0) || e.type !== want) continue;
      if (want !== 'fish' && !this._isExplored(b.owner, e.x, e.z)) continue;
      const d = dhypot(e.x - ra.x, e.z - ra.z);
      if (d > maxD || d >= bd) continue;
      if (want !== 'fish' && this._resFull(e, b.owner, mf)) continue;
      bd = d; best = e;
    }
    if (best && !aliveRes) ra.tid = best.id;
    return best;
  }
  isLastTownCenter(e) {
    if (!e || e.dead || e.kind !== 'building' || e.type !== 'towncenter') return false;
    let tcs = 0;
    for (const b of this.buildings) if (!b.dead && b.owner === e.owner && b.type === 'towncenter') tcs++;
    return tcs <= 1;
  }
  deleteEntity(id) {
    const e = this.entities.get(id);
    if (!e || e.dead || e.owner < 0 || this.isLastTownCenter(e)) return false;
    if (e.kind === 'building') {
      for (const q of e.queue.slice()) this._refundQ(e.owner, q);
      if (!e.done) {
        const d = BUILDINGS[e.type];
        if (d && d.cost) {
          const frac = !(e.progress > 0) ? 1 : Math.max(0, 1 - e.progress);
          const ref = {};
          for (const k in d.cost) { const a = Math.round(d.cost[k] * frac); if (a > 0) ref[k] = a; }
          this._refund(e.owner, ref);
        }
      }
    }
    this._kill(e, null);
    return true;
  }

  // ---------- pathfinding ----------
  _findPath(sx, sz, gx, gz, half, owner) {
    const N = this.map.size, g = this._g, st = this._st, par = this._par, hn = this._hn, hf = this._hf;
    const stamp = ++this._stamp; hn.length = 0; hf.length = 0;
    let s0x = Math.min(N - 1, Math.max(0, sx | 0)), s0z = Math.min(N - 1, Math.max(0, sz | 0));
    let escPt = null;
    if (!this._pass(s0x, s0z, owner)) {
      // unit standing inside a blocked tile (e.g. corner clip or building interior): step to the nearest open passable tile first
      const esc = this._freeOpenNear(sx, sz, owner);
      const ex = Math.min(N - 1, Math.max(0, esc.x | 0)), ez = Math.min(N - 1, Math.max(0, esc.z | 0));
      if ((ex !== s0x || ez !== s0z) && this._pass(ex, ez, owner)) { s0x = ex; s0z = ez; escPt = [ex + 0.5, ez + 0.5]; }
    }
    // Route cache (2026-12-01, lag with walls): a unit that cannot reach its target (a town centre inside a closed
    // wall ring) asks again every 0.6 s from the same tile and each ask ran a capped A* plus a whole-map sweep (20-50 ms).
    // The route is a pure function of the walkable map (unchanged while _blkV is), owner, start tile and goal, so a
    // repeated big search returns a copy of the stored route and charges the same node count to the tick budget (_pn):
    // the sim does exactly what it did before. Not saved; a fresh cache recomputes the same routes. Land routes only.
    let ck = null;
    if (!this._navMode) {
      const V = this._blkV || 0, pc = this._fpc || (this._fpc = new Map());
      if (this._fpcV !== V || pc.size > 512) { this._fpcV = V; pc.clear(); }
      ck = owner + ',' + s0x + ',' + s0z + ',' + (escPt ? 1 : 0) + ',' + gx + ',' + gz + ',' + half;
      const hit = pc.get(ck);
      if (hit) { this._pn = (this._pn || 0) + hit.n; return hit.p.slice(); }
    } else {
      const V = this._navBlkV || 0, pc = this._nfpc || (this._nfpc = new Map());
      if (this._nfpcV !== V || pc.size > 512) { this._nfpcV = V; pc.clear(); }
      ck = 'n,' + s0x + ',' + s0z + ',' + (escPt ? 1 : 0) + ',' + gx + ',' + gz + ',' + half;
      const hit = pc.get(ck);
      if (hit) { this._pn = (this._pn || 0) + hit.n; return hit.p.slice(); }
    }
    const keep = (path, n) => { if (ck !== null && n > FP_KEEP) (this._navMode ? this._nfpc : this._fpc).set(ck, { p: path.slice(), n }); return path; };
    const gtx = gx | 0, gtz = gz | 0, reach = half + 0.75;
    const isGoal = half < 0 ? ((x, z) => x === gtx && z === gtz) : ((x, z) => Math.abs(x + 0.5 - gx) <= reach && Math.abs(z + 0.5 - gz) <= reach);
    const hh = (x, z) => { const dx = Math.abs(x + 0.5 - gx), dz = Math.abs(z + 0.5 - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const push = (n, f) => { let i = hn.length; hn.push(n); hf.push(f); while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hn[i] = hn[p]; hf[i] = hf[p]; i = p; } hn[i] = n; hf[i] = f; };
    const pop = () => { const top = hn[0], n = hn.pop(), f = hf.pop(), len = hn.length; if (len > 0) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= len) break; if (c + 1 < len && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hn[i] = hn[c]; hf[i] = hf[c]; i = c; } hn[i] = n; hf[i] = f; } return top; };
    const start = s0z * N + s0x; g[start] = 0; st[start] = stamp; par[start] = -1; push(start, hh(s0x, s0z));
    const navD = this._navMode ? this._navCoastDist() : null;
    let best = start, bestH = hh(s0x, s0z), found = -1, count = 0;
    while (hn.length) {
      const cur = pop(), cx = cur % N, cz = (cur / N) | 0;
      if (isGoal(cx, cz)) { found = cur; break; }
      if (++count > (N * N > 28000 ? N * N >> 2 : 7000)) break;   // (bigger maps: a quarter of the tiles)
      const cg = g[cur];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
        if (!this._pass(nx, nz, owner)) continue;
        if (dx && dz && (!this._pass(cx + dx, cz, owner) || !this._pass(cx, cz + dz, owner))) continue;
        const ni = nz * N + nx;
        const pen = navD ? (navD[ni] >= 4 ? 0 : navD[ni] === 3 ? 0.8 : navD[ni] === 2 ? 2.5 : 6.0) : 0;
        const ng = cg + (dx && dz ? 1.414 : 1) + pen;
        if (st[ni] === stamp && g[ni] <= ng) continue;
        st[ni] = stamp; g[ni] = ng; par[ni] = cur; const h = hh(nx, nz);
        if (h < bestH) { bestH = h; best = ni; }
        push(ni, ng + h);
      }
    }
    if (found < 0 && hn.length > 0) {
      // A* hit its node cap around a large wall / building line / forest / island: fall back to BFS so units never stall on the near side
      const P = this._passMap(owner);
      const gk = half < 0 && gtx >= 0 && gtz >= 0 && gtx < N && gtz < N && P[gtz * N + gtx] ? [gtz * N + gtx] : null;
      const d = this._ffSweep(s0x, s0z, owner, null, Infinity, gk);
      let goalK = -1, goalD = 1e9, nearK = -1, nearH = 1e9, nearD = 1e9;
      if (gk && d[gk[0]] >= 0) { goalK = gk[0]; goalD = d[goalK]; }
      else for (let k = 0; k < N * N; k++) {
        const dk = d[k]; if (dk < 0) continue;
        const x = k % N, z = (k / N) | 0;
        if (isGoal(x, z)) { if (dk < goalD) { goalD = dk; goalK = k; } }
        else if (goalK < 0) { const h = hh(x, z); if (h < nearH || (h === nearH && dk < nearD)) { nearH = h; nearD = dk; nearK = k; } }
      }
      const endK = goalK >= 0 ? goalK : nearK;
      if (endK >= 0 && endK !== start) {
        const rev = []; let c = endK;
        while (c !== start && d[c] > 0) {
          const cx = c % N, cz = (c / N) | 0;
          rev.push(cz + 0.5, cx + 0.5);
          let next = -1, bestD = d[c];
          for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
            if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
            const ni = nz * N + nx; if (d[ni] < 0 || d[ni] >= bestD) continue;
            if (dx && dz && (!P[cz * N + nx] || !P[nz * N + cx])) continue;
            bestD = d[ni]; next = ni;
          }
          if (next < 0) break;
          c = next;
        }
        rev.reverse();
        const path = escPt ? [escPt[0], escPt[1]] : [];
        for (let i = 0; i < rev.length; i += 2) path.push(rev[i], rev[i + 1]);
        if (goalK >= 0 && half < 0) { if (path.length >= 2) { path[path.length - 2] = gx; path[path.length - 1] = gz; } else path.push(gx, gz); }
        this._pn = (this._pn || 0) + count;
        return keep(path, count);
      }
    }
    let n = found >= 0 ? found : best; const out = [];
    while (n !== start && n >= 0) { out.push((n / N | 0) + 0.5, (n % N) + 0.5); n = par[n]; }
    out.reverse(); // now [x,z,...] reversed pairs -> fix order
    const path = escPt ? [escPt[0], escPt[1]] : [];
    for (let i = 0; i < out.length; i += 2) path.push(out[i], out[i + 1]);
    if (found >= 0 && half < 0) { if (path.length >= 2) { path[path.length - 2] = gx; path[path.length - 1] = gz; } else path.push(gx, gz); }
    this._pn = (this._pn || 0) + count;
    return keep(path, count);
  }
  // straight-line walkability (centre + two side samples so corners are not clipped; ships keep wider clearance matching 3x hulls)
  _los(x0, z0, x1, z1, owner) {
    const dx = x1 - x0, dz = z1 - z0, L = dhypot(dx, dz); if (L < 0.01) return true;
    const nav = !!this._navMode;
    const n = Math.ceil(L / 0.25);
    if (!nav) {
      const ox = -dz / L * 0.3, oz = dx / L * 0.3;
      for (let i = 0; i <= n; i++) {
        const x = x0 + dx * i / n, z = z0 + dz * i / n;
        if (!this._pass(x | 0, z | 0, owner) || !this._pass((x + ox) | 0, (z + oz) | 0, owner) || !this._pass((x - ox) | 0, (z - oz) | 0, owner)) return false;
      }
      return true;
    }
    const N = this.map.size, D = this._navCoastDist();
    const cl = v => Math.min(N - 1, Math.max(0, v | 0));
    const minD = Math.min(3, D[cl(z0) * N + cl(x0)], D[cl(z1) * N + cl(x1)]);
    const w = minD >= 2 ? 1.5 : 0.3, ox = -dz / L * w, oz = dx / L * w;
    for (let i = 0; i <= n; i++) {
      const x = x0 + dx * i / n, z = z0 + dz * i / n;
      const tx = x | 0, tz = z | 0;
      if (!this._pass(tx, tz, owner)) return false;
      if (minD >= 2 && D[tz * N + tx] < minD) return false;
      if (!this._pass((x + ox) | 0, (z + oz) | 0, owner) || !this._pass((x - ox) | 0, (z - oz) | 0, owner)) return false;
    }
    return true;
  }
  // string-pull: drop waypoints that can be skipped in a straight walkable line
  _smooth(p, sx, sz, owner) {
    if (!p || p.length < 4) return p;
    const out = []; let ax = sx, az = sz;
    for (let i = 0; i < p.length - 2; i += 2) {
      const nx = p[i + 2], nz = p[i + 3];
      if (Math.abs(nx - ax) + Math.abs(nz - az) < 24 && this._los(ax, az, nx, nz, owner)) continue;
      out.push(p[i], p[i + 1]); ax = p[i]; az = p[i + 1];
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    return out;
  }
  // budgeted path request: null when this tick's A* budget is spent (caller steers straight and retries);
  // force grants a starved waiter at most one turn per tick so late-game units never walk in place forever
  _reqPath(u, gx, gz, half, force = false) {
    if (this._navMode && half >= 0 && Math.abs(gx - u.x) + Math.abs(gz - u.z) < 24) {
      const N = this.map.size, cl = v => Math.min(N - 1, Math.max(0, v | 0));
      const ux = cl(u.x), uz = cl(u.z), tx = cl(gx), tz = cl(gz);
      const D = this._navCoastDist();
      if (D[uz * N + ux] >= 2 && D[tz * N + tx] >= 2 && this._pass(ux, uz, u.owner) && this._los(u.x, u.z, gx, gz, u.owner)) return [gx, gz];
    }
    if ((this._pn || 0) > 5000) {
      if (!force || (this._pnS || 0) >= 1) return null;
      this._pnS = (this._pnS || 0) + 1;
    }
    return this._smooth(this._findPath(u.x, u.z, gx, gz, half, u.owner), u.x, u.z, u.owner);
  }
  // view-only route preview (zero sim state mutation: uses its own scratch buffers, never touches _pn/_stamp/_fpc)
  previewPath(unitId, gx, gz) {
    const u = this.entities.get(unitId);
    if (!u || u.dead || u.kind !== 'unit' || u.aboard || u.garrisoned || u.train) return null;
    const N = this.map.size, cl = v => Math.min(N - 1, Math.max(0, v | 0));
    let sx = u.x, sz = u.z;
    const last = (u.queue && u.queue.length) ? u.queue[u.queue.length - 1] : u.order;
    if (last && last.x != null && last.z != null) { sx = last.x; sz = last.z; }
    else if (last && last.targetId != null) { const t = this.entities.get(last.targetId); if (t && !t.dead) { sx = t.x; sz = t.z; } }
    const nm = this._navMode;
    this._navMode = !!u.naval;
    try {
      const gtx = cl(gx), gtz = cl(gz), s0x = cl(sx), s0z = cl(sz);
      if (dhypot(gx - sx, gz - sz) < 0.8) return null;
      if (this._los(sx, sz, gx, gz, u.owner)) return [sx, sz, gx, gz];
      const sz2 = N * N;
      if (!this._pvg || this._pvg.length !== sz2) { this._pvg = new Float32Array(sz2); this._pvst = new Uint32Array(sz2); this._pvpar = new Int32Array(sz2); this._pvstamp = 0; this._pvhn = []; this._pvhf = []; }
      const g = this._pvg, st = this._pvst, par = this._pvpar, hn = this._pvhn, hf = this._pvhf;
      const stamp = ++this._pvstamp; hn.length = 0; hf.length = 0;
      const hh = (x, z) => { const dx = Math.abs(x + 0.5 - gx), dz = Math.abs(z + 0.5 - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
      const push = (n, f) => { let i = hn.length; hn.push(n); hf.push(f); while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hn[i] = hn[p]; hf[i] = hf[p]; i = p; } hn[i] = n; hf[i] = f; };
      const pop = () => { const top = hn[0], n = hn.pop(), f = hf.pop(), len = hn.length; if (len > 0) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= len) break; if (c + 1 < len && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hn[i] = hn[c]; hf[i] = hf[c]; i = c; } hn[i] = n; hf[i] = f; } return top; };
      const start = s0z * N + s0x; g[start] = 0; st[start] = stamp; par[start] = -1; push(start, hh(s0x, s0z));
      let best = start, bestH = hh(s0x, s0z), found = -1, count = 0;
      while (hn.length) {
        const cur = pop(), cx = cur % N, cz = (cur / N) | 0;
        if (cx === gtx && cz === gtz) { found = cur; break; }
        if (++count > 2500) break;
        const cg = g[cur];
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
          if (!this._pass(nx, nz, u.owner)) continue;
          if (dx && dz && (!this._pass(cx + dx, cz, u.owner) || !this._pass(cx, cz + dz, u.owner))) continue;
          const ni = nz * N + nx, ng = cg + (dx && dz ? 1.414 : 1);
          if (st[ni] === stamp && g[ni] <= ng) continue;
          st[ni] = stamp; g[ni] = ng; par[ni] = cur; const h = hh(nx, nz);
          if (h < bestH) { bestH = h; best = ni; }
          push(ni, ng + h);
        }
      }
      const end = found >= 0 ? found : best;
      if (end === start) return [sx, sz, gx, gz];
      const rev = [];
      for (let c = end; c >= 0 && c !== start; c = par[c]) rev.push((c % N) + 0.5, ((c / N) | 0) + 0.5);
      const p = [];
      for (let i = rev.length - 2; i >= 0; i -= 2) p.push(rev[i], rev[i + 1]);
      if (found >= 0) { p[p.length - 2] = gx; p[p.length - 1] = gz; }
      const sm = this._smooth(p, sx, sz, u.owner);
      return [sx, sz, ...sm];
    } finally { this._navMode = nm; }
  }
  // ---- flow field for move orders (2026-11-14: 300 soldiers stalled mid-route). A* stops after a node cap and then
  // returns a part route to the point nearest the goal, often a dead end in a forest, where units dropped their order.
  // One breadth-first sweep from the goal over the whole map gives every cell its step count to the goal; each unit of
  // the group then walks downhill on it: complete routes of any length, one search per order instead of one per unit.
  // Kept on the order's group object, not saved (non-enumerable). Lockstep + save/load: the field must be a function
  // of saved state only, so it is valid only while the map's blocking version (blkV, saved) still equals the one it was
  // built at (grp.fv, saved). A loaded game rebuilds it from the same map; a stale field is rebuilt at most every
  // FF_GAP ticks (grp.fb = build tick, saved); in between the unit waits (null = wait). The sweep stops FF_MARGIN
  // steps past the group's furthest unit (grp.fd = that depth, saved, -1 = whole map): a short move costs a small patch.
  _flowField(grp, owner, from, units) {
    const nm = this._navMode, nav = !!(grp.nav || nm);
    const V = nav ? (this._navBlkV || 0) : (this._blkV || 0);
    if (grp.ff && grp.fv === V && !(grp.fd >= 0 && from)) return grp.ff;
    this._navMode = nav;
    try {
      const N = this.map.size, cl = v => Math.min(N - (nav ? 1 : 2), Math.max(nav ? 0 : 1, v | 0));
      // (a cached depth-capped field must widen for a unit beyond its depth exactly as a field rebuilt after a load
      // would: the cache is not saved, so its use must never change what the sim does)
      if (grp.ff && grp.fv === V) { const fc = cl(from.z) * N + cl(from.x); if (!(grp.ff[fc] < 0 && this._passMap(owner)[fc])) return grp.ff; }
      if (grp.sx !== undefined && grp.fv !== V && this.tick - (grp.fb | 0) < FF_GAP) return null;
      if (grp.fv !== V) grp.fb = this.tick;
      grp.fv = V;
      const navCache = nav ? (this._navFFCache && this._navFFCacheV === V && this._navFFCacheM === this.map ? this._navFFCache : (this._navFFCacheV = V, this._navFFCacheM = this.map, this._navFFCache = new Map())) : null;
      const navPut = (sx, sz, fd, d) => {
        if (!navCache) return;
        const k = sx + ',' + sz + ':' + fd;
        if (navCache.has(k)) navCache.delete(k);
        else if (navCache.size >= 16) navCache.delete(navCache.keys().next().value);
        navCache.set(k, d);
      };
      if (grp.sx === undefined) {   // first build: seed at the click, or, if no unit can get there, at the nearest point the leader can reach
        const gx = grp.tx !== undefined ? grp.tx : from.x, gz = grp.tz !== undefined ? grp.tz : from.z, f = nav ? this._navOpenNear(gx, gz) : this._freeNear(gx, gz, owner);
        grp.sx = cl(f.x); grp.sz = cl(f.z);
        grp.fd = -1;
        if (from) {
          const P = this._passMap(owner), want = [];
          for (const u of units && units.length ? units : [from]) { const k = cl(u.z) * N + cl(u.x); if (P[k]) want.push(k); }
          let d0 = this._ffSweep(grp.sx, grp.sz, owner, null, Infinity, want);
          const fc = cl(from.z) * N + cl(from.x);
          const reached = want.length ? want.some(k => d0[k] >= 0) : d0[fc] >= 0;
          if (!reached) {   // the click is out of reach: sweep from the first passable unit, take its reachable cell closest to the click
            const lead = (units && units.length ? units.find(u => P[cl(u.z) * N + cl(u.x)]) : null) || from;
            const dl = this._ffSweep(cl(lead.x), cl(lead.z), owner, null); let bk = -1, bd = 1e18;
            for (let k = 0; k < N * N; k++) { if (dl[k] < 0) continue; const ddx = (k % N) + 0.5 - gx, ddz = ((k / N) | 0) + 0.5 - gz, dd = ddx * ddx + ddz * ddz; if (dd < bd) { bd = dd; bk = k; } }
            if (bk >= 0) { grp.sx = bk % N; grp.sz = (bk / N) | 0; d0 = this._ffSweep(grp.sx, grp.sz, owner, d0, Infinity, want); }
          }
          if (this._ffLim !== Infinity) grp.fd = this._ffLim;
          if (nav) navPut(grp.sx, grp.sz, grp.fd, d0);
          return this._ffKeep(grp, d0);
        }
      }
      const nKey = nav ? grp.sx + ',' + grp.sz + ':' + (grp.fd >= 0 ? grp.fd : -1) : null;
      let d = navCache ? navCache.get(nKey) : null;
      if (!d) {
        const reuse = !nav && grp.ff && grp.ff.length === N * N ? grp.ff : null;
        d = this._ffSweep(grp.sx, grp.sz, owner, reuse, grp.fd >= 0 ? grp.fd : Infinity);
        if (nav) navPut(grp.sx, grp.sz, grp.fd >= 0 ? grp.fd : -1, d);
      }
      if (grp.fd >= 0 && from) {
        const fc = cl(from.z) * N + cl(from.x);
        if (d[fc] < 0 && this._passMap(owner)[fc]) {
          grp.fd = -1;
          const fk = nav ? grp.sx + ',' + grp.sz + ':-1' : null;
          d = (navCache && navCache.get(fk)) || this._ffSweep(grp.sx, grp.sz, owner, nav ? null : d, Infinity);
          if (nav) navPut(grp.sx, grp.sz, -1, d);
        }
      }
      return this._ffKeep(grp, d);
    } finally { this._navMode = nm; }
  }
  _ffKeep(grp, d) {
    Object.defineProperty(grp, 'ff', { value: d, writable: true, enumerable: false, configurable: true });
    return d;
  }
  // where owner can walk (or sail when _navMode is true), one byte per cell; kept up to date cell by cell (_blkMark)
  _passMap(owner) {
    const nav = !!this._navMode, mapKey = nav ? -2 : owner;
    const N = this.map.size, c = this._pmc || (this._pmc = new Map()), key = nav ? 'nav' : (this._tm ? this._tm.join(',') : '');
    const e = c.get(mapKey);
    if (e && e.k === key && e.P.length === N * N) return e.P;
    const P = e && e.P.length === N * N ? e.P : new Uint8Array(N * N);
    for (let z = 0, k = 0; z < N; z++) for (let x = 0; x < N; x++, k++) P[k] = this._pass(x, z, owner) ? 1 : 0;
    c.set(mapKey, { k: key, P }); return P;
  }
  // something blocking changed in a w x h box: bump the version (flow fields go stale) and refresh the cached pass maps
  _blkMark(x0, z0, w, h) {
    this._blkV = (this._blkV || 0) + 1;
    const N = this.map.size, T = this.map.tiles;
    let navHit = false;
    for (let j = 0; j < h && !navHit; j++) for (let i = 0; i < w; i++) {
      const x = x0 + i, z = z0 + j; if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const t = T[z * N + x]; if (t === 3 || t === 4) { navHit = true; break; }
    }
    if (navHit) this._navBlkV = (this._navBlkV || 0) + 1;
    if (!this._pmc || !this._pmc.size) return;
    const nm = this._navMode;
    for (const [owner, e] of this._pmc) {
      if (owner === -2 && !navHit) continue;
      this._navMode = owner === -2;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = x0 + i, z = z0 + j; if (x < 0 || z < 0 || x >= N || z >= N) continue;
        e.P[z * N + x] = this._pass(x, z, owner) ? 1 : 0;
      }
    }
    this._navMode = nm;
  }
  // breadth-first step counts from (sx, sz) over the cells owner can walk (8 directions, no corner cutting), -1 beyond
  // depth maxD; with want (cells), the sweep ends FF_MARGIN steps after the last of them is reached (_ffLim: the depth
  // it stopped at, Infinity when it covered everything it could reach)
  _ffSweep(sx, sz, owner, into, maxD = Infinity, want = null) {
    const N = this.map.size, s0 = sz * N + sx;
    const d = into || new Int32Array(N * N); d.fill(-1);
    const P = this._passMap(owner), ws = want && want.length ? new Set(want) : null;
    let lim = maxD, need = ws ? ws.size : 0;
    if (this._navMode) {
      // naval sweep: bucketed Dijkstra with shore proximity weights so ships keep open-sea clearance (3x drawn hulls)
      const D = this._navCoastDist(), B = 9;
      let bk = this._nbk, bl = this._nbl;
      if (!bk) {
        bk = this._nbk = Array.from({ length: B }, () => new Int32Array(2048));
        bl = this._nbl = new Int32Array(B);
      } else bl.fill(0);
      let curD = 0, rem = 1, cut = false;
      d[s0] = 0; bk[0][0] = s0; bl[0] = 1;
      while (rem > 0) {
        let bidx = curD % B;
        while (!bl[bidx]) { curD++; bidx = curD % B; }
        if (curD >= lim) { cut = true; break; }
        const arr = bk[bidx], len = bl[bidx];
        bl[bidx] = 0;
        for (let bi = 0; bi < len; bi++) {
          const c = arr[bi]; rem--;
          if (d[c] !== curD) continue;
          if (need > 0 && ws.has(c) && --need === 0) lim = Math.min(lim, curD + FF_MARGIN);
          const cx = c % N, cz = (c / N) | 0;
          for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
            if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
            const k = nz * N + nx; if (!P[k]) continue;
            if (dx && dz && (!P[cz * N + nx] || !P[nz * N + cx])) continue;
            const cd = D[k], w = cd >= 4 ? 1 : cd === 3 ? 2 : cd === 2 ? 4 : 8;
            const nd = curD + w;
            if (d[k] >= 0 && d[k] <= nd) continue;
            d[k] = nd;
            const nb = nd % B, nl = bl[nb];
            let dst = bk[nb];
            if (nl >= dst.length) { const g2 = new Int32Array(dst.length * 2); g2.set(dst); dst = bk[nb] = g2; }
            dst[nl] = k; bl[nb] = nl + 1; rem++;
          }
        }
      }
      this._ffLim = cut ? lim : Infinity;
      return d;
    }
    const q = this._ffq && this._ffq.length === N * N ? this._ffq : (this._ffq = new Int32Array(N * N));
    if (ws && ws.has(s0) && --need === 0) lim = Math.min(lim, FF_MARGIN);
    let h = 0, t = 0, cut = false; d[s0] = 0; q[t++] = s0;
    while (h < t) {
      const c = q[h++]; if (d[c] >= lim) { cut = true; break; }   // (breadth-first: every later cell is at least as deep)
      const cx = c % N, cz = (c / N) | 0, nd = d[c] + 1;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const k = nz * N + nx; if (d[k] >= 0 || !P[k]) continue;
        if (dx && dz && (!P[cz * N + nx] || !P[nz * N + cx])) continue;
        d[k] = nd; q[t++] = k;
        if (need > 0 && ws.has(k) && --need === 0) lim = Math.min(lim, nd + FF_MARGIN);
      }
    }
    this._ffLim = cut ? lim : Infinity;
    return d;
  }
  // a unit's route down the flow field (cell centres, then the exact goal), smoothed like an A* route, at most FF_SEG
  // cells at a time (u.fpp marks such a stretch: at its end the unit asks again); null when the unit stands where the
  // goal cannot be reached from (another island, a walled pocket): the caller falls back to A*; false: wait a tick
  _fieldPath(u, o) {
    if ((this._fpn || 0) > FF_WALK) return false;   // this tick's budget is spent: wait (deterministic, like _pn)
    const N = this.map.size, d = this._flowField(o.grp, u.owner, u); if (!d) return false;
    let c = Math.min(N - 1, Math.max(0, u.z | 0)) * N + Math.min(N - 1, Math.max(0, u.x | 0));
    let esc = false;
    if (d[c] < 0) {   // a cell joined to the rest only through a diagonal squeeze or blocked tile: step to an adjacent reachable cell without hopping across walls
      const cx = c % N, cz = (c / N) | 0, blocked = !this._pass(cx, cz, u.owner); let bk = -1;
      for (let j = -1; j <= 1 && bk < 0; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue;
        const nx = cx + i, nz = cz + j; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const k = nz * N + nx; if (d[k] < 0) continue;
        if (!blocked && i && j && !this._pass(cx + i, cz, u.owner) && !this._pass(cx, cz + j, u.owner)) continue;
        bk = k; break;
      }
      if (bk < 0) return null;
      c = bk; esc = true;
    }
    const sx0 = u.x, sz0 = u.z, gx0 = o.x, gz0 = o.z, vx0 = gx0 - sx0, vz0 = gz0 - sz0;
    const p = [sx0, sz0];
    if (esc) p.push((c % N) + 0.5, ((c / N) | 0) + 0.5);
    let part = false;
    for (let guard = 0; d[c] > 0; guard++) {
      if (guard >= FF_SEG) { part = true; break; }
      const cx = c % N, cz = (c / N) | 0; let bn = -1, bd = d[c], bc = 1e18, be = 1e18;
      if (Math.abs(cx + 0.5 - o.x) + Math.abs(cz + 0.5 - o.z) < 12 && this._los(cx + 0.5, cz + 0.5, o.x, o.z, u.owner)) break;   // own spot in sight
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const k = nz * N + nx, dk = d[k]; if (dk < 0 || dk >= d[c] || dk > bd) continue;
        if (dx && dz && (!this._pass(cx + dx, cz, u.owner) || !this._pass(cx, cz + dz, u.owner))) continue;
        const wx = nx + 0.5, wz = nz + 0.5;
        const ct = Math.abs((wx - sx0) * vz0 - (wz - sz0) * vx0);
        const ed = sq(wx - gx0) + sq(wz - gz0);
        if (dk < bd || ct < bc - 1e-6 || (Math.abs(ct - bc) <= 1e-6 && ed < be - 1e-6)) { bd = dk; bc = ct; be = ed; bn = k; }
      }
      if (bn < 0) break;
      c = bn; p.push((c % N) + 0.5, ((c / N) | 0) + 0.5);
    }
    this._fpn = (this._fpn || 0) + p.length / 2 + 8;
    // (the unit's own spot is added only via obstacle-free steps: when the click lies behind a closed wall d[oc] < 0
    // so the unit stops outside the wall; when an obstacle like a building, tree or mine merely sits between the
    // group seed and the formation spot, d[oc] >= 0 so we trace downhill from oc back to the seed and reverse it)
    if (part) u.fpp = 1; else {
      if (u.fpp) delete u.fpp;
      const lx = p[p.length - 2], lz = p[p.length - 1];
      if (this._los(lx, lz, o.x, o.z, u.owner)) p.push(o.x, o.z);
      else if (d[c] === 0) {
        const ox = Math.min(N - 1, Math.max(0, o.x | 0)), oz = Math.min(N - 1, Math.max(0, o.z | 0)), oc = oz * N + ox;
        if (d[oc] > 0) {
          const tail = []; let tc = oc;
          const tsx = ox + 0.5, tsz = oz + 0.5, tgx = o.grp.sx + 0.5, tgz = o.grp.sz + 0.5, tvx = tgx - tsx, tvz = tgz - tsz;
          for (let g2 = 0; d[tc] > 0 && g2 < 128; g2++) {
            tail.push((tc % N) + 0.5, ((tc / N) | 0) + 0.5);
            const tcx = tc % N, tcz = (tc / N) | 0; let bn = -1, bd = d[tc], bc = 1e18, be = 1e18;
            for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
              if (!dx && !dz) continue; const nx = tcx + dx, nz = tcz + dz;
              if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
              const k = nz * N + nx, dk = d[k]; if (dk < 0 || dk >= d[tc] || dk > bd) continue;
              if (dx && dz && (!this._pass(tcx + dx, tcz, u.owner) || !this._pass(tcx, tcz + dz, u.owner))) continue;
              const wx = nx + 0.5, wz = nz + 0.5;
              const ct = Math.abs((wx - tsx) * tvz - (wz - tsz) * tvx);
              const ed = sq(wx - tgx) + sq(wz - tgz);
              if (dk < bd || ct < bc - 1e-6 || (Math.abs(ct - bc) <= 1e-6 && ed < be - 1e-6)) { bd = dk; bc = ct; be = ed; bn = k; }
            }
            if (bn < 0) break;
            tc = bn;
          }
          if (d[tc] === 0 && tail.length) {
            for (let i = tail.length - 2; i >= 0; i -= 2) p.push(tail[i], tail[i + 1]);
            const ex = p[p.length - 2], ez = p[p.length - 1];
            if (this._los(ex, ez, o.x, o.z, u.owner) || this._losC(ex, ez, o.x, o.z, u.owner)) p.push(o.x, o.z);
            this._fpn = (this._fpn || 0) + tail.length / 2;
          }
        } else if (d[oc] === 0 && this._losC(lx, lz, o.x, o.z, u.owner)) p.push(o.x, o.z);
      }
    }
    return this._smooth(p, u.x, u.z, u.owner);
  }
  _steer(u, x, z, dt) {
    const dx = x - u.x, dz = z - u.z, L = dhypot(dx, dz); if (L < 0.05) return;
    const s = Math.min(L, this._speed(u) * dt), nx = u.x + dx / L * s, nz = u.z + dz / L * s;
    if (this._canStep(u.x, u.z, nx, nz, u.owner)) { u.x = nx; u.z = nz; u.rot = datan2(dx, dz); }
  }
  // a small free step from (x, z) to (nx, nz): the new tile must be walkable, and a step to a diagonal tile may not
  // slip between two blocked tiles that only touch at a corner (2026-11-24: a crowd pushed rams through the joint of a
  // diagonal wall line)
  _canStep(x, z, nx, nz, owner) {
    const ax = x | 0, az = z | 0, bx = nx | 0, bz = nz | 0;
    if (!this._pass(bx, bz, owner)) return false;
    return ax === bx || az === bz || this._pass(bx, az, owner) || this._pass(ax, bz, owner);
  }
  _baseSpeed(u) { const d = UNITS[u.type], m = this.players[u.owner].mods; let s = d.speed * (1 + (m.speed[d.cls] || 0)); if (u.type === 'villager') s *= 1 + m.vspeed; return s; }
  _speed(u) { let s = this._baseSpeed(u); if (u.order && u.order.type === 'move' && u.order.vmax > 0 && s > u.order.vmax) s = u.order.vmax; const t = this.map.tiles[(u.z | 0) * this.map.size + (u.x | 0)]; if (t === 3 && !u.naval) s *= 0.6; return s; }
  _step(u, dt) {
    if (!u.path || u.pi >= u.path.length) return true;
    const land = !this._navMode && !u.naval && !u.train;
    let d = this._speed(u) * dt;
    while (d > 0 && u.pi < u.path.length) {
      const px = u.path[u.pi], pz = u.path[u.pi + 1], dx = px - u.x, dz = pz - u.z, L = dhypot(dx, dz);
      const reach = L <= d, nx = reach ? px : u.x + dx / L * d, nz = reach ? pz : u.z + dz / L * d;
      if (land && this._pass(u.x | 0, u.z | 0, u.owner) && !this._canStep(u.x, u.z, nx, nz, u.owner)) {
        const ax = u.x | 0, az = u.z | 0, bx = nx | 0, bz = nz | 0;
        const isW = (tx, tz) => { const b = this.buildingAt(tx, tz); return !!(b && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower')); };
        if ((!this._pass(bx, bz, u.owner) && isW(bx, bz)) || (ax !== bx && az !== bz && (isW(bx, az) || isW(ax, bz)))) {
          u.path = null; u.pk = null; return false;
        }
      }
      u.x = nx; u.z = nz;
      if (reach) { d -= L; u.pi += 2; }
      else { u.rot = datan2(dx, dz); d = 0; }
    }
    return u.pi >= u.path.length;
  }
  // a new foundation: land units whose stored route runs across it plan again (they used to walk into it, following
  // the old route, and stand stuck inside)
  _repathAround(b) {
    const x0 = b.tx - 0.35, x1 = b.tx + b.size + 0.35, z0 = b.tz - 0.35, z1 = b.tz + b.size + 0.35;
    const hits = (ax, az, bx, bz) => {   // segment / box (Liang-Barsky)
      let t0 = 0, t1 = 1; const dx = bx - ax, dz = bz - az;
      for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
        if (p === 0) { if (q < 0) return false; continue; }
        const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      }
      return true;
    };
    for (const u of this.units) {
      if (u.dead || u.naval || u.aboard || u.garrisoned || u.train || !u.path || u.pi >= u.path.length) continue;
      let ax = u.x, az = u.z;
      for (let i = u.pi; i < u.path.length; i += 2) { if (hits(ax, az, u.path[i], u.path[i + 1])) { u.path = null; u.pk = null; break; } ax = u.path[i]; az = u.path[i + 1]; }
    }
  }
  _edge(u, t) {
    const half = t.kind === 'building' ? t.size / 2 : (t.kind === 'resource' && !PREY[t.type]) ? 0.5 : 0;
    const dx = Math.max(Math.abs(u.x - t.x) - half, 0), dz = Math.max(Math.abs(u.z - t.z) - half, 0);
    return dhypot(dx, dz);
  }
  // walk toward entity t until within reach; true when in reach
  _approach(u, t, dt, reach) {
    const edge = this._edge(u, t);
    if (edge <= reach) { u.path = null; u.pk = null; if (u.order && u.order.apE != null) delete u.order.apE; return true; }
    // (owner 2026-12-11: a big fleet sent at one target shook in place: the ships at the back kept pushing into the
    // ones in front) a ship that has not got closer for a while waits where it is, like a queue, and tries again later
    if (u.naval && u.order) {
      const o = u.order;
      if (this.time < (o.qw || 0)) { u.state = 'idle'; u.anim = 'idle'; u.path = null; return false; }
      if (o.qe == null || edge < o.qe - 0.4) { o.qe = edge; o.qt = this.time; }
      else if (this.time - o.qt > 1.2) { o.qw = this.time + 1.5; o.qt = o.qw; o.qe = edge; u.state = 'idle'; u.anim = 'idle'; u.path = null; return false; }
    }
    u.state = 'move'; u.anim = 'walk';
    const half = t.kind === 'building' ? t.size / 2 : (t.kind === 'resource' && !PREY[t.type]) ? 0.5 : 0;
    const key = t.id + ':' + (t.x | 0) + ':' + (t.z | 0);
    const bv = this._bRemV || 0;
    const wantRem = u.path && this.time >= (u.pbT || 0) && this._pathRemHit(u, t.x, t.z);
    if (!u.path || wantRem || (u.pk !== key && this.time >= u.rpT)) {
      if (wantRem) u.pbT = this.time + 1;
      const o = u.order;
      // (perf 2026-12-11: 20 ships shelling a coast stalled the game) a ship going for something on land paths to the
      // water tile nearest to it (once per target), not to the land itself: that search found no way and swept the
      // whole sea, again and again. No water within reach of it: the ship cannot hit it, so it gives up at once.
      let gx = t.x, gz = t.z, gh = half;
      if (u.naval && !t.naval && this._navMode) {
        if (!o || o.wgk !== key) {
          const w = this._navNearPass(t.x, t.z, Math.ceil(reach + half));
          if (o) { o.wgk = key; o.wg = w ? [w.x, w.z] : null; }
          if (!w) { this._giveUp(u); return false; }
          gx = w.x; gz = w.z;
        } else if (o.wg) { gx = o.wg[0]; gz = o.wg[1]; }
        else { this._giveUp(u); return false; }
        gh = 0;
      }
      const p = (u.naval && !t.naval && this._navMode && Math.abs(gx - u.x) + Math.abs(gz - u.z) < 24 && this._los(u.x, u.z, gx, gz, u.owner))
        ? [gx, gz]   // open water straight to the spot: no search
        : this._reqPath(u, gx, gz, gh, !!(o && (o.st || 0) >= 0.3));
      if (p) {
        if (!p.length && this._rescuePocket(u)) return false;
        u.path = p; u.pi = 0; u.pk = key; u.pbv = bv; u.rpT = this.time + 0.6; if (o) { if (o.st) o.st = 0; if (p.length && o.apE != null) delete o.apE; }
      }
      else if (!u.path) {
        // no path this tick (search budget spent, or none): steer; give up if unable to get a path for too long
        if (o) { o.st = (o.st || 0) + dt; if (o.st > (o.auto ? 6 : 10)) { this._giveUp(u); return false; } }
        this._steer(u, t.x, t.z, dt); return false;
      }
    }
    if (this._step(u, dt)) {
      // end of path but not in reach: steer directly if close to the edge (works for large buildings too), else fail
      const dx = t.x - u.x, dz = t.z - u.z, L = dhypot(dx, dz), curE = this._edge(u, t);
      if (curE < 3.5 && L > 0.01) {
        const s = this._speed(u) * dt, nx = u.x + dx / L * s, nz = u.z + dz / L * s;
        if (this._canStep(u.x, u.z, nx, nz, u.owner)) {
          u.x = nx; u.z = nz; u.rot = datan2(dx, dz);
          const ne = this._edge(u, t), o = u.order;
          if (!o || ne < (o.apE != null ? o.apE : 1e9) - 0.15) { if (o) { o.apE = ne; o.fail = 0; } u.rpT = this.time + 0.6; return false; }
        }
      }
      if (this.time >= u.rpT) { u.path = null; const o = u.order; if (o) { o.fail = (o.fail || 0) + 1; if (o.fail > 5) this._giveUp(u); } }
    }
    return false;
  }
  _next(u) { if (u.order && u.order.type === 'gather') this._unhunt(u.order); u.order = u.queue.shift() || null; if (u.order) { if (u.order.dadm) u.order.dadm = 0; if (u.order.resume && u.order.resume.dadm) u.order.resume.dadm = 0; } /* (a mine order back from the queue asks for its place again) */ u.path = null; u.pk = null; u.rpT = 0; u.targetId = u.order ? (u.order.targetId || null) : null; if (!u.order) { u.state = 'idle'; u.anim = 'idle'; u.scanT = 0; } }   // (scanT 0: a soldier whose foe just fell looks for the next one at once - 2026-11-17 playtest)

  // ---------- combat ----------
  _dmg(atk, bonus, isSiege, target) {
    let mult, armor = 0;
    if (target.kind === 'building') { mult = (target.type === 'tower' && bonus.tower) || bonus.building || (isSiege ? 1 : 0.4); }
    else if (target.kind === 'resource') mult = 1;
    else { const d = UNITS[target.type]; mult = bonus[d.cls] || 1; armor = d.armor + (this.players[target.owner].mods.armor[d.cls] || 0); }
    return Math.max(1, Math.round(atk * mult - armor));
  }
  // Arrows are lobbed (2026-11-15, owner: "Empire Earth archers shoot up over the wall and the arrows drop on the
  // enemy"): a parabola whose height grows with the distance (ARROW_ARC: base + per tile), crossbow bolts flatter and
  // quicker (bolt flag, also read by the view); a shot from a unit across a wall goes at least high enough to clear it
  // (_lobOver: steep when the foe hugs the wall). Flight time = base + distance / speed, or LOB_T x sqrt(height) for a
  // high lob, whichever is longer. The damage lands when the flight ends.
  _fire(src, target, dmg, proj) {
    const m = this.map, d = dhypot(target.x - src.x, target.z - src.z), sy = m.heightAt(src.x, src.z) + (src.kind === 'building' ? 2.5 : 1.0);
    const bolt = proj === 'arrow' && src.kind === 'unit' && src.type === 'crossbow', A = bolt ? BOLT_ARC : ARROW_ARC, ty = m.heightAt(target.x, target.z) + 0.7;
    let arc = proj === 'bullet' ? 0 : proj === 'arrow' ? A[0] + d * A[1] : d * 0.22, dur = Math.max(0.08, d / PSPEED[proj]);
    if (proj === 'arrow') { if (src.kind === 'unit') arc = Math.max(arc, this._lobOver(src.x, src.z, sy, target.x, target.z, ty)); dur = Math.max(A[2] + d / A[3], arc > A[0] + d * A[1] + 0.01 ? LOB_T * Math.sqrt(arc) : 0); }   // (the slow high lob only over a wall)
    const p = { id: this.nextId++, type: proj, x: src.x, y: sy, z: src.z, sx: src.x, sy, sz: src.z, tx: target.x, ty, tz: target.z, t: 0, dur, targetId: target.id, dmg, owner: src.owner, srcId: src.id, arc };
    if (bolt) p.bolt = 1;
    this.projectiles.push(p);
  }
  _applyDamage(target, dmg, killer, proj) {
    if (!target || target.dead || target.garrisoned) return;
    if (this.isPeace() && killer && killer.owner >= 0 && target.owner >= 0 && this.isEnemy(killer.owner, target.owner)) return;
    target.hp -= dmg; target.hitT = this.time;
    if (target.live && killer && !killer.dead && killer.id && killer.kind === 'unit' && killer.owner >= 0) { target.foe = killer.id; target.foeT = this.time; }   // (predator retaliation, see PRED_FOE_T)
    // view only: the attacker shows through the victim team's fog for a few seconds (read by isEntityVisible, never by the sim)
    if (killer && !killer.dead && killer.id && killer.owner >= 0 && killer.kind !== 'resource') { killer.revT = this.time; killer.revO = target.owner; }
    // call for help: idle soldiers of the victim's side close by come to fight the attacker (at most once a second per victim)
    if (killer && !killer.dead && killer.id && killer.owner >= 0 && target.owner >= 0 && !(this.time < (target.helpT || 0))) { target.helpT = this.time + 1; this._callHelp(target, killer); }
    this.events.emit('hit', { target, x: target.x, y: this.map.heightAt(target.x, target.z) + 0.8, z: target.z, dmg, proj: proj || null });
    // under attack (view only, never read by the sim): once per fight (2026-11-17 playtest: "the constant 'you are under
    // attack' is annoying, once is enough") - again only after 30 s without any hit on us, or for a fight more than
    // 30 tiles from the last alert (at most every 15 s)
    if (target.owner === this.me && dmg > 0 && killer && killer.owner >= 0 && this.isEnemy(target.owner, killer.owner)) {
      const far = this._uaX == null || dhypot(target.x - this._uaX, target.z - this._uaZ) > 30;
      if (this.time - this._uaLast > 30 || (far && this.time > this._uaT)) { this._uaT = this.time + 15; this._uaX = target.x; this._uaZ = target.z; this.events.emit('underAttack', { x: target.x, z: target.z }); this.events.emit('notify', { text: tr('Saldırı altındasın!'), type: 'warn', x: target.x, z: target.z }); }
      this._uaLast = this.time;
    }
    if (target.hp <= 0 && target.live) { target.live = false; target.hp = target.maxHp = 1; target.tid = 0; target.anim = 'die'; target.deathTime = this.time; target.wx = target.x; target.wz = target.z; target.hunted = true; this.events.emit('death', { e: target, killer: killer || null }); return; }
    if (target.hp <= 0) { this._kill(target, killer); return; }
    if (target.kind === 'unit' && target.type === 'villager' && killer && !killer.dead && killer.kind === 'unit' && target.order && (target.order.type === 'gather' || target.order.type === 'return')) {
      // gathering villager under attack with no friendly military nearby: run to the town center, resume afterwards
      let guard = false;
      this._near(target.x, target.z, 7, e => { if (!guard && !e.dead && e.owner === target.owner && !e.naval && UNITS[e.type].cls !== 'civil' && UNITS[e.type].atk > 0) guard = true; });
      const tc = guard ? null : this._nearestB(target, b => b.type === 'towncenter');
      if (tc && dhypot(tc.x - target.x, tc.z - target.z) > tc.size / 2 + 2) { const old = target.order; this.cmdMove([target.id], tc.x, tc.z + tc.size / 2 + 1); if (target.order && target.order.type === 'move') { old.fail = 0; target.queue.push(old); } }
      return;
    }
    if (target.kind === 'unit' && killer && !killer.dead && (!target.order || target.order.auto)) {
      const d = UNITS[target.type];
      if (d.cls === 'civil') { if (!target.order && !target.naval && !target.sheltered) { const tc = this._nearestB(target, b => b.type === 'towncenter'); if (tc && dhypot(tc.x - target.x, tc.z - target.z) > tc.size / 2 + 1) this.cmdMove([target.id], tc.x, tc.z + tc.size / 2 + 1); } }
      else if (d.atk > 0 && !(target.type === 'ram' && killer.kind !== 'building') && !(killer.naval && !(d.range > 0))) {
        if (!target.order) this._engage(target, killer);
        else if (target.order.auto && killer.kind === 'unit' && this._canEngage(target, killer)) {
          const cur = target.order.targetId != null ? this.entities.get(target.order.targetId) : null;
          if (!cur || cur.dead || cur.kind !== 'unit') this._engage(target, killer);
        }
      }
    } else if (target.kind === 'unit' && killer && !killer.dead && killer.id && target.order && target.order.type === 'move' && this._movFights(target, target.order) && this._canEngage(target, killer)) this._engage(target, killer);
  }
  // First free spot in a square spiral around (x, z): not taken by a friendly unit standing there or already walking there.
  // Keeps freshly trained units from piling up on the rally point.
  _slotNear(x, z, self) {
    const sp = UNITS[self.type].cls === 'siege' ? 1.8 : 1.1, taken = [];
    for (const v of this.units) {
      if (v === self || v.dead || v.aboard || v.garrisoned || v.owner !== self.owner || v.naval) continue;
      const tx = v.order && v.order.type === 'move' ? v.order.x : v.x, tz = v.order && v.order.type === 'move' ? v.order.z : v.z;
      if (Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12) taken.push(tx, tz);
    }
    const free = (px, pz) => { for (let i = 0; i < taken.length; i += 2) if (Math.abs(taken[i] - px) < sp * 0.6 && Math.abs(taken[i + 1] - pz) < sp * 0.6) return false; return this._isOpen(Math.floor(px), Math.floor(pz), self.owner); };
    for (let r = 0; r < 6; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const px = x + i * sp, pz = z + j * sp; if (free(px, pz)) return { x: px, z: pz };
    }
    return this._freeOpenNear(x, z, self.owner);
  }
  // At most HELP_N of the nearest idle / auto-attacking-building soldiers answer; a foe marked out of reach (_giveUp) is skipped.
  _callHelp(victim, foe) {
    const HELP_R = 16, HELP_N = 20, cand = [];
    this._near(victim.x, victim.z, HELP_R, v => {
      if (v.dead || v.kind !== 'unit' || v.aboard || v.garrisoned || (v.owner !== victim.owner && !this.isAlly(v.owner, victim.owner))) return;
      if (v.order) {
        const o = v.order;
        let okAutoB = false;
        if (o.auto && o.type === 'attack' && foe.kind === 'unit') {
          const cur = o.targetId != null ? this.entities.get(o.targetId) : null;
          if (!cur || cur.dead || cur.kind !== 'unit') okAutoB = true;
        }
        if (!okAutoB) return;
      }
      if (!this._canEngage(v, foe) || this.time < (foe['nh' + v.owner] || 0)) return;
      const d = dhypot(v.x - victim.x, v.z - victim.z); if (d <= HELP_R) cand.push([d, v.id, v]);
    });
    cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let i = 0, n = 0; i < cand.length && n < HELP_N; i++) {
      const v = cand[i][2], fd = dhypot(v.x - foe.x, v.z - foe.z);
      if (UNITS[v.type].range > 0 && fd > this._wRange(v) && this._walled(v.x, v.z, foe.x, foe.z, foe.kind === 'building' ? foe : null)) continue;   // a shooter behind its wall stays there
      this._engage(v, foe, fd + 4); n++;   // (the leash reaches the attacker)
    }
  }
  // an auto attack that cannot get to its target gives up and marks it out of reach for its side for 12 s, so idle
  // scans and calls for help do not send units at it again and again (a foe behind walls, offshore, across water)
  _giveUp(u) { const o = u.order; if (o && o.auto && o.type === 'attack') { const t = this.entities.get(o.targetId); if (t && !t.dead) t['nh' + u.owner] = this.time + 12; } this._next(u); }
  _canEngage(u, t) { const d = UNITS[u.type]; return d.cls !== 'civil' && d.atk > 0 && u.type !== 'ram' && !u.naval && !(t.naval && !(d.range > 0)); }
  // a plain move by a human player ignores enemies until it arrives (players 2026-11-21: "the soldiers turn to the
  // enemy they see instead of going where I clicked"; attack-move is the order that fights on the way). The AIs'
  // moves keep fighting what is right on their way, and so does an attack-move / patrol (o.am) and the sim's own walk
  // back of a defensive / holding unit after an auto fight (o.ret, see _autoEnd).
  _movFights(u, o) { return !!o.am || !!o.ret || !!(this.players[u.owner] && this.players[u.owner].isAI); }
  // Auto attack that leaves any move order waiting at the front of the queue, so the unit resumes its trip after the fight.
  // The leash reaches past the attacker's own range so long-range shooters can be chased down.
  _engage(u, t, reach) {
    if (u.stance === 'hold' && this._edge(u, t) > (UNITS[u.type].range > 0 ? this._wRange(u) : 1.0)) return;
    if (u.stance === 'defensive' && dhypot(u.x - t.x, u.z - t.z) > Math.max(DEF_LEASH + 3, UNITS[u.type].range > 0 ? this._wRange(u) : 0)) return;
    const o = u.order;
    if (o && o.type === 'move') { const m = o.grp ? { type: 'move', x: o.x, z: o.z, grp: o.grp } : { type: 'move', x: o.x, z: o.z }; if (o.am) { m.am = 1; if (o.pat) { m.pat = 1; m.px = o.px; m.pz = o.pz; if (o.fl) m.fl = o.fl; if (o.wp) { m.wp = o.wp.map(p => [p[0], p[1]]); m.wi = o.wi | 0; } } } if (o.ret) m.ret = 1; if (o.vmax) m.vmax = o.vmax; if (o.fr != null) m.fr = o.fr; u.queue.unshift(m); }   // (an attack-move / patrol / walk back goes on as one)
    const tr = (t.kind === 'unit' || t.kind === 'building') ? effectiveRange(t.kind, t.type, this.players[t.owner]) : 0;
    u.order = { type: 'attack', targetId: t.id, auto: true, ox: u.x, oz: u.z, lr: Math.max(this._uLos(u), tr + 4, reach || 0) }; u.targetId = t.id; u.path = null; u.pk = null;
  }
  // tutorial setup only: takes a unit off the map at once, like the corpse removal in update() but without a death,
  // stats or a corpse (the rival tribe's villagers, before the view is attached)
  _tutRemove(e) {
    if (!this.cfg.tutorial || !e || e.kind !== 'unit' || !this.entities.has(e.id)) return false;
    this.entities.delete(e.id);
    const i = this.units.indexOf(e); if (i >= 0) this.units.splice(i, 1);
    const p = this.players[e.owner]; if (p) p.pop -= UNITS[e.type].pop;
    e.dead = true; e._rm = true; e.order = null; e.queue.length = 0; e.path = null;
    this.events.emit('remove', { e });
    return true;
  }
  _kill(e, killer) {
    if (e.dead) return; e.dead = true; e.hp = 0;
    const p = this.players[e.owner], kp = killer && killer.owner >= 0 && killer.owner !== e.owner ? this.players[killer.owner] : null;
    if (e.kind === 'unit') {
      if (e.order && e.order.type === 'gather') this._unhunt(e.order);
      if (e.garrisoned) { const sb = this.entities.get(e.garrisoned); if (sb && sb.garrison) { const gi = sb.garrison.indexOf(e.id); if (gi >= 0) sb.garrison.splice(gi, 1); } e.garrisoned = 0; delete e.garrisoned; }
      e.state = 'dead'; e.anim = 'die'; e.deathTime = this.time; e.order = null; e.queue.length = 0; e.path = null;
      if (e.cargo && e.cargo.length) this._navSinkCargo(e, killer);
      p.pop -= UNITS[e.type].pop; p.stats.unitsLost++; if (kp) kp.stats.kills++;
      this.events.emit('death', { e, killer: killer || null });
    } else if (e.kind === 'building') {
      this._block(e, 0); this._bAtSet(e, null); this._bFogVer++;
      if (e.garrison && e.garrison.length) this._ungarrison(e, true);
      if (p && p.bell && !this.units.some(u => !u.dead && u.owner === e.owner && (u.garrisoned || u.sheltered))) { p.bell = false; this.events.emit('townBell', { owner: e.owner, active: false }); }
      const i = this.buildings.indexOf(e); if (i >= 0) this.buildings.splice(i, 1);
      for (const q of e.queue) if (q.kind === 'tech') { const k = p.pending.indexOf(q.id); if (k >= 0) p.pending.splice(k, 1); }
      p.stats.buildingsLost++; if (kp) kp.stats.razed++;
      this.events.emit('death', { e, killer: killer || null });
      this.entities.delete(e.id); this.events.emit('remove', { e }); this._popCap(p); if (e.type === 'rail' || e.type === 'station') this._railDirty = true;
    } else {
      const N = this.map.size;
      if (PREY[e.type]) { const i = this.deer.indexOf(e); if (i >= 0) this.deer.splice(i, 1); }
      else { const k = (e.z | 0) * N + (e.x | 0); this.resAt[k] = 0; this.map.blocked[k] = 0; this._blkMark(e.x | 0, e.z | 0, 1, 1); }
      if (e.type === 'tree') this.events.emit('treeFelled', { e });
      this.entities.delete(e.id); this.events.emit('remove', { e });
    }
  }
  // a live predator: true while it hunts a unit (the deer wander is skipped then)
  _predTick(d, dt) {
    const q = PRED[d.type]; if (d.cd > 0) d.cd -= dt;
    const mad = d.foe && this.time - d.foeT < PRED_FOE_T;
    if (mad && d.tid !== d.foe) { const f = this.entities.get(d.foe); if (f && !f.dead && !f.aboard && !f.garrisoned && f.kind === 'unit') d.tid = d.foe; }
    let t = d.tid ? this.entities.get(d.tid) : null;
    if (t && (t.dead || t.aboard || t.garrisoned || dhypot(t.x - d.hx, t.z - d.hz) > (mad && t.id === d.foe ? PRED_FOE_LEASH : q.leash))) { t = null; d.tid = 0; d.wx = d.hx; d.wz = d.hz; d.wt = this.time + 4; }
    d.st -= dt;
    if (!t && d.st <= 0) {
      d.st = 0.5; const r = this.time - (d.hitT == null ? -9 : d.hitT) < 3 ? 7 : q.aggro; let bd = r * r;
      this._near(d.x, d.z, r, e => { if (e.dead || !(e.owner >= 0) || e.kind !== 'unit' || e.aboard || e.garrisoned || e.naval) return; const k = sq(e.x - d.x) + sq(e.z - d.z); if (k < bd || (k === bd && t && e.id < t.id)) { bd = k; t = e; } });
      if (t && dhypot(t.x - d.hx, t.z - d.hz) > q.leash) t = null;
      if (t) d.tid = t.id;
    }
    if (!t) return false;
    this._angry.push(d);
    const dx = t.x - d.x, dz = t.z - d.z, L = dhypot(dx, dz); d.rot = datan2(dx, dz);
    if (L > 0.85) { const s = Math.min(L - 0.8, q.spd * dt), nx = d.x + dx / L * s, nz = d.z + dz / L * s; if (this.map.isWalkable(nx | 0, nz | 0)) { d.x = nx; d.z = nz; } }
    else if (d.cd <= 0) { d.cd = q.rof; d.attackT = this.time; this._applyDamage(t, q.atk, d, null); }
    d.wx = d.x; d.wz = d.z;
    return true;
  }
  _nearestB(u, pred) { let best = null, bd = 1e9; for (const b of this.buildings) { if (b.owner !== u.owner || !b.done || b.dead || !pred(b)) continue; const d = sq(b.x - u.x) + sq(b.z - u.z); if (d < bd) { bd = d; best = b; } } return best; }
  _near(x, z, r, fn) {
    const hc = this._hc, c0 = Math.max(0, ((x - r) / CELL) | 0), c1 = Math.min(hc - 1, ((x + r) / CELL) | 0), r0 = Math.max(0, ((z - r) / CELL) | 0), r1 = Math.min(hc - 1, ((z + r) / CELL) | 0);
    for (let j = r0; j <= r1; j++) for (let i = c0; i <= c1; i++) { const c = this._cells[j * hc + i]; for (let k = 0; k < c.length; k++) fn(c[k]); }
  }
  // Ranged land units (archers behind their wall, 2026-11-15): a foe already within weapon range comes first (even one
  // marked out of reach: they shoot from where they stand); one out of range across a wall / gate / tower is skipped,
  // so idle shooters do not walk out through a gate or round the wall to get at it (only the nearest WALL_TRY are tried).
  // Targets of an attacking building (tower / castle): up to n enemy units within R measured from the building's edge
  // (2026-11-17 playtest: "the archer hits the tower, the tower can't hit the archer" - the old centre distance cost a
  // diagonal attacker ~0.6 tiles), nearest first (ties by id, deterministic).
  _bTargets(b, R, n, sea = 0) {
    if (this.isPeace()) return [];
    const h = b.size / 2, out = [], RS = R + sea;
    this._near(b.x, b.z, RS + h + 1, e => {
      if (e.dead || e.kind !== 'unit' || e.aboard || e.garrisoned || !this.isEnemy(b.owner, e.owner)) return;
      const dx = Math.max(Math.abs(e.x - b.x) - h, 0), dz = Math.max(Math.abs(e.z - b.z) - h, 0), d = dx * dx + dz * dz;
      if (d <= (e.naval ? RS * RS : R * R)) out.push([d, e.id, e]);
    });
    out.sort((a, c) => a[0] - c[0] || a[1] - c[1]);
    return out.slice(0, n).map(x => x[2]);
  }
  _acquire(src, r, unitsOnly, noUnits) {
    let best = null, bd = r * r, civBest = null, civBd = r * r;
    const melee = src.kind === 'unit' && !(UNITS[src.type].range > 0);
    const nk = src.kind === 'unit' ? 'nh' + src.owner : null;
    const wr = src.kind === 'unit' && !melee && !src.naval ? this._wRange(src) : 0, wr2 = wr * wr, far = wr ? [] : null;
    let near = null, nd = wr2, nearCiv = null, ncd = wr2;
    const peace = this.isPeace();
    const isMilU = (e) => { const ud = UNITS[e.type]; return !!(ud && ud.atk > 0 && ud.cls !== 'civil'); };
    if (!noUnits && !peace) this._near(src.x, src.z, r, e => {
      if (e.dead || !this.isEnemy(src.owner, e.owner) || (melee && e.naval)) return;
      const d = sq(e.x - src.x) + sq(e.z - src.z), mil = isMilU(e);
      if (wr && d <= wr2) {
        if (mil) { if (d < nd || (d === nd && near && e.id < near.id) || !near) { nd = d; near = e; } }
        else { if (d < ncd || (d === ncd && nearCiv && e.id < nearCiv.id) || !nearCiv) { ncd = d; nearCiv = e; } }
        return;
      }
      if (nk && this.time < (e[nk] || 0)) return;
      if (melee && d < 9 && d < (mil ? bd : civBd) && this._walled(src.x, src.z, e.x, e.z, null)) return;   // (just across a wall / gate: no blow lands there, owner 2026-11-15)
      if (far) { if (d < r * r) far.push([mil ? 0 : 1, d, e]); }
      else if (mil) { if (d < bd || (d === bd && best && e.id < best.id)) { bd = d; best = e; } }
      else { if (d < civBd || (d === civBd && civBest && e.id < civBest.id)) { civBd = d; civBest = e; } }
    });
    if (!noUnits && src.owner >= 0) for (const e of this._angry) { if (!e.live) continue; const d = sq(e.x - src.x) + sq(e.z - src.z); if (d >= bd && !(wr && d <= wr2)) continue; if (wr && d <= wr2) { if (!near || d < nd) { nd = d; near = e; } } else if (far) far.push([0, d, e]); else { bd = d; best = e; } }
    if (near) return near;
    if (far && far.length) {
      far.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].id - b[2].id);
      for (let i = 0; i < far.length && i < WALL_TRY; i++) if (!this._walled(src.x, src.z, far[i][2].x, far[i][2].z, null)) {
        if (far[i][0] === 0) best = far[i][2]; else if (!civBest) civBest = far[i][2];
        if (best) break;
      }
    }
    if (best) return best;
    const civPick = nearCiv || civBest;
    if (unitsOnly || peace) return civPick;
    let defBest = null, defBe = r + 1e-6, be = r + 1e-6, wallBest = null, wallBe = r + 1e-6;
    const uDef = src.kind === 'unit' ? UNITS[src.type] : null;
    const isSiege = !!(uDef && uDef.cls === 'siege');
    const skipWalls = !!(uDef && uDef.range > 0 && !isSiege && !(src.naval && uDef.proj === 'cannonball'));
    // (2026-12-01, lag with many buildings: every idle soldier scanned every building of the map twice a second. Only
    // the buildings of the grid cells around it are visited now, in this.buildings order like before, with the same tests:
    // one outside these cells could not pass the distance test, so the chosen target and its tie-breaking are unchanged.)
    const bs = this.buildings, cand = this._bCand(src.x, src.z, r + 2);
    for (let k = 0; k < cand.length; k++) {
      const b = bs[cand[k]];
      if (!this.isEnemy(src.owner, b.owner) || b.dead) continue;
      const bh = b.size / 2;
      if (Math.abs(b.x - src.x) > r + bh + 1 || Math.abs(b.z - src.z) > r + bh + 1) continue;
      const isWall = b.type === 'wall' || b.type === 'gate' || b.type === 'rail';
      if (isWall && skipWalls) continue;
      const d = this._edge(src, b);
      if (nk && this.time < (b[nk] || 0) && !(wr && d <= wr)) continue;
      const isDef = !isSiege && b.done && b.type !== 'towncenter' && BUILDINGS[b.type] && BUILDINGS[b.type].atk > 0;
      if (isDef) {
        if ((d < defBe || (d === defBe && defBest && b.id < defBest.id)) && (!wr || d <= wr || !this._walled(src.x, src.z, b.x, b.z, b))) { defBe = d; defBest = b; }
      } else if (isWall && !isSiege) {
        if ((d < wallBe || (d === wallBe && wallBest && b.id < wallBest.id)) && (!wr || d <= wr || !this._walled(src.x, src.z, b.x, b.z, b))) { wallBe = d; wallBest = b; }
      } else if ((d < be || (d === be && best && b.id < best.id)) && (!wr || d <= wr || !this._walled(src.x, src.z, b.x, b.z, b))) { be = d; best = b; }
    }
    return civPick || defBest || best || wallBest;
  }
  // indices into this.buildings (ascending, each once) of every building whose footprint may reach the square of
  // half-width r around (x, z): a BG_CELL grid of the buildings by footprint, rebuilt when the array changes (a building
  // added or removed: length or last element) or a building moved (_bMv). Not saved: a pure function of the buildings.
  _bCand(x, z, r) {
    const bs = this.buildings, n = bs.length, last = n ? bs[n - 1] : null, mv = this._bMv || 0;
    let G = this._bg;
    const W = Math.ceil(this.map.size / BG_CELL) + 1, cl = v => Math.min(W - 1, Math.max(0, Math.floor(v / BG_CELL)));
    if (!G || G.W !== W || G.n !== n || G.last !== last || G.mv !== mv) {
      if (!G || G.W !== W) G = this._bg = { W, cells: Array.from({ length: W * W }, () => []), n: 0, last: null, mv: 0, out: [] };
      else for (const c of G.cells) c.length = 0;
      for (let i = 0; i < n; i++) {
        const b = bs[i], bh = b.size / 2, x0 = cl(b.x - bh), x1 = cl(b.x + bh), z0 = cl(b.z - bh), z1 = cl(b.z + bh);
        if (!(x0 >= 0 && x1 >= 0 && z0 >= 0 && z1 >= 0)) continue;   // (no position: it never passes a distance test)
        for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) G.cells[cz * W + cx].push(i);
      }
      G.n = n; G.last = last; G.mv = mv;
    }
    const out = G.out; out.length = 0;
    const x0 = cl(x - r), x1 = cl(x + r), z0 = cl(z - r), z1 = cl(z + r);
    if (!(x0 >= 0 && x1 >= 0 && z0 >= 0 && z1 >= 0)) return out;
    let many = 0;
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) { const c = G.cells[cz * W + cx]; if (c.length) { many++; for (let k = 0; k < c.length; k++) out.push(c[k]); } }
    if (many > 1) { out.sort((a, b) => a - b); let j = 0; for (let k = 0; k < out.length; k++) if (!k || out[k] !== out[k - 1]) out[j++] = out[k]; out.length = j; }
    return out;
  }
  // the arc height a lob from (x0, sy, z0) to (x1, ty, z1) needs to pass WALL_CLEAR over every wall / gate tile on the
  // way (0 when none; at most LOB_MAX)
  _lobOver(x0, z0, sy, x1, z1, ty) {
    const dx = x1 - x0, dz = z1 - z0, n = Math.ceil(dhypot(dx, dz) / 0.25), N = this.map.size, bl = this.map.blocked;
    let last = -1, lw = false, need = 0;
    for (let i = 1; i < n; i++) {
      const x = (x0 + dx * i / n) | 0, z = (z0 + dz * i / n) | 0; if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const k = z * N + x;   // (every sample inside a wall tile counts: past the apex its far side is the lowest point)
      if (k !== last) { last = k; const v = bl[k], w = (v === 1 || v >= 10) && !this.resAt[k] ? this.buildingAt(x, z) : null; lw = !!w && (w.type === 'wall' || w.type === 'gate'); }
      if (!lw) continue;
      const f = Math.min(0.88, Math.max(0.12, i / n)), h = (this.map.heightAt(x + 0.5, z + 0.5) + WALL_CLEAR - (sy + (ty - sy) * f)) / (4 * f * (1 - f));
      if (h > need) need = h;
    }
    return Math.min(LOB_MAX, need);
  }
  _wRange(u) { return effectiveRange('unit', u.type, this.players[u.owner]); }
  _uLos(u) { const d = UNITS[u.type]; return d.cls === 'siege' && d.range > 0 ? Math.max(d.los, this._wRange(u) + 1) : d.los; }
  // a finished wall, gate or tower (other than ign; if owner is given, only enemy ones) on the straight line between two points: shooters stand behind it
  _walled(x0, z0, x1, z1, ign, owner = null) {
    const dx = x1 - x0, dz = z1 - z0, n = Math.ceil(dhypot(dx, dz) / 0.25), N = this.map.size, bl = this.map.blocked;
    let last = -1;
    for (let i = 1; i < n; i++) {
      const x = (x0 + dx * i / n) | 0, z = (z0 + dz * i / n) | 0; if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const k = z * N + x; if (k === last) continue; last = k;
      const v = bl[k]; if (!(v === 1 || v >= 10) || this.resAt[k]) continue;
      const b = this.buildingAt(x, z); if (b && b !== ign && b.done && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower') && (owner == null || this.isEnemy(owner, b.owner))) return true;
    }
    return false;
  }

  // ---------- unit update ----------
  _updateUnit(u, dt) {
    if (u.cd > 0) u.cd -= dt;
    // rescue any land unit stranded in deep water or mountain (tile 4 or 5) onto nearest open passable land
    if (!u.naval && !u.train) {
      const N = this.map.size, ux = Math.min(N - 1, Math.max(0, u.x | 0)), uz = Math.min(N - 1, Math.max(0, u.z | 0));
      const mt = this.map.tiles[uz * N + ux];
      if (mt === 4 || mt === 5) {
        let f = this._freeOpenNear(u.x, u.z, u.owner);
        if (!this._pass(f.x | 0, f.z | 0, u.owner)) {
          outer: for (let r = 16; r < 40; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
            if (this._pass(ux + i, uz + j, u.owner)) { f = { x: ux + i + 0.5, z: uz + j + 0.5 }; break outer; }
          }
        }
        if (this._pass(f.x | 0, f.z | 0, u.owner)) { u.x = f.x; u.z = f.z; u.path = null; u.pk = null; }
      }
    }
    const o = u.order;
    if (!o) {
      u.state = 'idle'; u.anim = 'idle';
      const d = UNITS[u.type];
      if (d.cls !== 'civil' && d.atk > 0) { u.scanT -= dt; if (u.scanT <= 0) { u.scanT = 0.5; const t = this._acquire(u, u.stance === 'hold' ? (d.range > 0 ? this._wRange(u) : 1.6) : this._uLos(u), false, u.type === 'ram'); if (t) { u.order = { type: 'attack', targetId: t.id, auto: true, ox: u.x, oz: u.z }; u.targetId = t.id; } } }
      else if (u.type === 'healer') { u.scanT -= dt; if (u.scanT <= 0) { u.scanT = 1; this._healerSeek(u); } }
      return;
    }
    switch (o.type) {
      case 'move': {
        if (u.type === 'healer' && o.follow && this._uHealerHold(u, o, dt)) break;
        u.state = 'move'; u.anim = 'walk';
        if (o.am) {
          // attack-move / patrol: the idle soldier's scan (buildings too, rams and warships as well), fought through
          // _engage so the stance limits apply and the walk resumes afterwards; a patrol's far end is where it starts.
          // A building given up as out of reach (_giveUp) is passed by: _acquire would offer it again at every scan.
          if (o.pat && o.px == null) { o.px = u.x; o.pz = u.z; if (o.wp) { o.wp.unshift([u.x, u.z]); o.wi = 1; } }
          const d = UNITS[u.type]; u.scanT -= dt;
          if (u.scanT <= 0) { u.scanT = 0.5; const t = this._acquire(u, u.stance === 'hold' ? (d.range > 0 ? this._wRange(u) : 1.6) : this._uLos(u), false, u.type === 'ram'); if (t && !(t.kind === 'building' && this.time < (t['nh' + u.owner] || 0))) { this._engage(u, t); if (u.order !== o) break; } }
        } else if (!u.naval && UNITS[u.type].atk > 0 && UNITS[u.type].cls !== 'civil' && u.type !== 'ram' && this._movFights(u, o)) {
          u.scanT -= dt;
          // (players 2026-11-19: "the scout I pull away keeps turning to attack": on the move a unit only fights what is
          // right on its way - within its reach plus a little - and goes on once that foe is MOVE_LEASH tiles behind)
          if (u.scanT <= 0) { u.scanT = 0.5; const t = this._acquire(u, Math.min(this._uLos(u), (UNITS[u.type].range > 0 ? this._wRange(u) : 1) + MOVE_REACH), true); if (t && this._canEngage(u, t)) { this._engage(u, t); if (u.order && u.order.auto) u.order.mv = true; break; } }
        }
        const bv = this._bRemV || 0;
        if (u.path && !o.grp && this.time >= (u.pbT || 0) && this._pathRemHit(u, o.x, o.z)) {
          u.pbT = this.time + 1;
          const np = this._reqPath(u, o.x, o.z, -1, false);
          if (np) { u.path = np; u.pi = 0; u.pbv = bv; }
        }
        if (!u.path) {
          let p = o.grp ? this._fieldPath(u, o) : null;
          if (p === false) break;   // the group's field is being rebuilt (see _flowField): wait a moment
          if (!p) p = this._reqPath(u, o.x, o.z, -1, (o.st || 0) >= 0.3);
          // no path this tick (search budget spent): wait, unless the way ahead is clear (walking straight into trees wedges units)
          if (!p) { o.st = (o.st || 0) + dt; if (o.st > 10) { this._next(u); break; } if (this._los(u.x, u.z, o.x, o.z, u.owner)) this._steer(u, o.x, o.z, dt); break; }
          if (o.st) o.st = 0;
          if (!p.length && dhypot(u.x - o.x, u.z - o.z) > 1.6 && this._rescuePocket(u)) break;
          u.path = p; u.pi = 0; u.pbv = bv;
        }
        if (this._step(u, dt)) {
          if (u.fpp) { delete u.fpp; u.path = null; break; }   // end of a flow-field stretch: next one
          // a route that ends short of the goal (a partial search, or something built across it): plan again from here
          // (skip retrying when the search already returned an empty path, i.e. no reachable step gets closer, to avoid burning A* budget)
          if (u.path && u.path.length > 0 && dhypot(u.x - o.x, u.z - o.z) > 1.6 && (o.rp = (o.rp || 0) + 1) <= 3) { u.path = null; break; }
          // patrol: advance to next waypoint (multi-waypoint loop or 2-point back-and-forth)
          if (o.pat) {
            if (o.wp && o.wp.length >= 2) {
              const n = o.wp.length; let ni = ((o.wi | 0) + 1) % n, pick = null;
              for (let k = 0; k < n; k++) {
                const pt = o.wp[ni];
                if (sq(pt[0] - o.x) + sq(pt[1] - o.z) > 1.6 * 1.6) { pick = pt; break; }
                ni = (ni + 1) % n;
              }
              if (pick) { o.wi = ni; o.x = pick[0]; o.z = pick[1]; o.rp = 0; delete o.grp; u.path = null; u.pk = null; break; }
            } else if (sq(o.px - o.x) + sq(o.pz - o.z) > 1.6 * 1.6) {
              const x = o.x, z = o.z; o.x = o.px; o.z = o.pz; o.px = x; o.pz = z; o.fl = o.fl ? 0 : 1; o.rp = 0; delete o.grp; u.path = null; u.pk = null; break;
            }
          }
          if (o.fr != null) u.rot = o.fr;
          this._next(u);
        }
        break;
      }
      case 'attack': this._uAttack(u, o, dt); break;
      case 'escort': this._uEscort(u, o, dt); break;
      case 'gather': this._uGather(u, o, dt); break;
      case 'return': this._uReturn(u, o, dt); break;
      case 'build': this._uBuild(u, o, dt); break;
      case 'repair': this._uRepair(u, o, dt); break;
      case 'trade': this._uTrade(u, o, dt); break;
      case 'garrison': this._uGarrison(u, o, dt); break;
      default: this._next(u);
    }
  }
  // a wounded friendly living unit a healer may heal (not herself, no siege / ships / trains / buildings)
  _healable(h, e) {
    if (e === h || e.dead || e.kind !== 'unit' || e.type === 'tradecart' || e.aboard || e.garrisoned || e.train || e.naval || !(e.hp < e.maxHp) || !this.isAlly(h.owner, e.owner)) return false;
    const c = UNITS[e.type].cls; return c !== 'siege' && c !== 'ship' && c !== 'train';
  }
  // once a second for every healer in entity order: each wounded friend within HEALER_R gets the first healer's heal only
  _healTick() {
    let done = null;
    for (const h of this.units) {
      if (h.type !== 'healer' || h.dead || h.aboard || h.garrisoned) continue;
      const p = this.players[h.owner], st = healerStats(p ? p.age : 0), n = healerRate(p), R2 = st.r * st.r;
      this._healerBolt(h, p);
      let got = [];
      this._near(h.x, h.z, st.r, e => { if ((done && done.has(e.id)) || !this._healable(h, e)) return; const dx = e.x - h.x, dz = e.z - h.z; if (dx * dx + dz * dz <= R2) got.push(e); });
      if (!got.length) continue;
      if (st.one) { let b = got[0]; for (const e of got) { const a = e.hp * b.maxHp, c = b.hp * e.maxHp; if (a < c || (a === c && e.id < b.id)) b = e; } got = [b]; }   // (integer cross-multiply: no float ties)
      if (!done) done = new Set();
      for (const e of got) { done.add(e.id); e.hp = Math.min(e.maxHp, e.hp + n); }
      this.events.emit('heal', { e: h, targets: got });   // (view only)
    }
  }
  // the healer's magic bolt (see HEALER_BOLT): nearest enemy unit (or angry predator) within r, ties by id
  _healerBolt(h, p) {
    const b = healerBolt(p ? p.age : 0); if (!b || this.time < (h.boltT || 0)) return;
    let t = null, bd = b.r * b.r;
    const look = e => { if (e.dead || e.aboard || e.garrisoned || e.kind !== 'unit' || !this.isEnemy(h.owner, e.owner)) return; const k = sq(e.x - h.x) + sq(e.z - h.z); if (k < bd || (k === bd && t && e.id < t.id)) { bd = k; t = e; } };
    if (!this.isPeace()) this._near(h.x, h.z, b.r, look);
    for (const e of this._angry) { if (!e.live) continue; const k = sq(e.x - h.x) + sq(e.z - h.z); if (k < bd || (k === bd && t && e.id < t.id)) { bd = k; t = e; } }
    if (!t) return;
    h.boltT = this.time + HEALER_BOLT_ROF - 0.01; h.attackT = this.time; h.rot = datan2(t.x - h.x, t.z - h.z);
    const before = this.projectiles.length; this._fire(h, t, this._dmg(b.atk, {}, false, t), 'arrow');
    const pj = this.projectiles[before]; if (pj) { pj.magic = 1; if (b.spl) pj.spl = b.spl; }
  }
  // an idle healer with nobody to heal within HEALER_R walks toward the nearest wounded friend within her sight. Her
  // walk is marked (order.hs, hsId = its target; any other order clears hsId, see _setOrder): when it ends with that
  // friend still out of reach (unreachable, or he walked off), she gives seeking up for 10 s (hsT) instead of
  // retrying every second.
  _healerSeek(u) {
    if (u.hsT > this.time) return;
    const p = this.players[u.owner], R = healerStats(p ? p.age : 0).r, R2 = R * R, los = unitLos(u.type); let best = null, bd = los * los, busy = false;
    if (u.hsId) {
      const t = this.entities.get(u.hsId); u.hsId = 0;
      if (t && this._healable(u, t)) { const dx = t.x - u.x, dz = t.z - u.z; if (dx * dx + dz * dz > R2) { u.hsT = this.time + 10; return; } }
    }
    this._near(u.x, u.z, los, e => {
      if (busy || !this._healable(u, e)) return;
      const dx = e.x - u.x, dz = e.z - u.z, d = dx * dx + dz * dz;
      if (d <= R2) { busy = true; return; }
      if (d < bd || (d === bd && best && e.id < best.id)) { bd = d; best = e; }
    });
    if (busy || !best) return;
    const L = Math.sqrt(bd), k = (L - healerStop(R)) / L;   /* (L > R > the stop distance) */
    if (!this.cmdMove([u.id], u.x + (best.x - u.x) * k, u.z + (best.z - u.z) * k)) return;
    if (u.order && u.order.type === 'move') { u.order.hs = 1; u.hsId = best.id; }
  }
  _healerLiveFollow(u, o) {
    const out = [], keep = [];
    if (Array.isArray(o.follow)) for (let i = 0; i < o.follow.length; i++) {
      const f = this.entities.get(o.follow[i]);
      if (f && !f.dead && !f.aboard && !f.garrisoned && this.isAlly(u.owner, f.owner)) { out.push(f); keep.push(f.id); }
    }
    o.follow = keep;
    return out;
  }
  _healerRearSpot(u, live, tx, tz, tHalf) {
    let fx = 0, fz = 0;
    for (let i = 0; i < live.length; i++) { fx += live[i].x; fz += live[i].z; }
    fx /= live.length; fz /= live.length;
    let dx = tx != null ? tx - fx : fx - u.x, dz = tz != null ? tz - fz : fz - u.z;
    const L = dhypot(dx, dz);
    if (L > 0.1) { dx /= L; dz /= L; } else { dx = 0; dz = 1; }
    const p = this.players[u.owner], R = healerStats(p ? p.age : 0).r;
    const BACK = 3.5;
    // when an escorted fighter is wounded and would fall outside heal range from the army centroid,
    // anchor behind the most-wounded fighter so front-line melee units stay within R - 1 during the fight
    let hurt = null;
    for (let i = 0; i < live.length; i++) {
      const f = live[i];
      if (!this._healable(u, f)) continue;
      if (!hurt || f.hp * hurt.maxHp < hurt.hp * f.maxHp || (f.hp * hurt.maxHp === hurt.hp * f.maxHp && f.id < hurt.id)) hurt = f;
    }
    let rx = fx - dx * BACK, rz = fz - dz * BACK;
    const useHurt = !!(hurt && dhypot(rx - hurt.x, rz - hurt.z) > R - 1.0);
    if (useHurt) {
      const hBack = Math.min(BACK, Math.max(2.0, R - 1.5));
      rx = hurt.x - dx * hBack; rz = hurt.z - dz * hBack;
    }
    if (tx != null && tz != null) {
      const minD = useHurt && !(tHalf > 0) ? 2.8 : Math.max(4.5, (tHalf || 0) + 4.5);
      const ax = useHurt ? hurt.x : fx, az = useHurt ? hurt.z : fz;
      const td = dhypot(rx - tx, rz - tz);
      if (td < minD) {
        const push = Math.min(minD - td, Math.max(0, R - 1.0 - dhypot(rx - ax, rz - az)));
        rx -= dx * push; rz -= dz * push;
      }
      // Only hold position instead of stepping back to the rear spot when already behind/even with the
      // anchor, within heal range R of it, and at a safe distance (>= minD) from the target.
      const toRear = (rx - u.x) * dx + (rz - u.z) * dz;
      const ahead = (u.x - ax) * dx + (u.z - az) * dz;
      if (toRear < 0 && ahead <= 0 && dhypot(u.x - ax, u.z - az) <= R - 0.3 && dhypot(u.x - tx, u.z - tz) >= minD) {
        rx -= dx * toRear; rz -= dz * toRear;
      }
    }
    const N = this.map.size;
    rx = Math.min(N - 1.01, Math.max(1, rx)); rz = Math.min(N - 1.01, Math.max(1, rz));
    const sp = this._freeNear(rx, rz, u.owner);
    return { x: sp.x, z: sp.z, fx, fz, dx, dz };
  }
  _healerStepTo(u, o, rx, rz, dt) {
    if (dhypot(u.x - rx, u.z - rz) <= 1.6) {
      u.state = 'idle'; u.anim = 'idle'; u.path = null; u.pk = null;
      return;
    }
    u.state = 'move'; u.anim = 'walk';
    const moved = dhypot((o.px || 0) - rx, (o.pz || 0) - rz) > 2.0;
    if (!u.path || moved) {
      // (a rear spot she cannot reach: repath at most every 0.6 s, like _approach, not on every tick)
      if (!moved && this.time < (u.rpT || 0)) { u.state = 'idle'; u.anim = 'idle'; return; }
      const p = this._reqPath(u, rx, rz, -1);
      if (p) { u.path = p; u.pi = 0; o.px = rx; o.pz = rz; u.rpT = this.time + 0.6; }
      else if (this._los(u.x, u.z, rx, rz, u.owner)) { this._steer(u, rx, rz, dt); return; }
      else return;
    }
    if (this._step(u, dt)) { u.path = null; u.pk = null; }
  }
  _uEscort(u, o, dt) {
    const live = this._healerLiveFollow(u, o);
    if (!live.length) return this._next(u);
    const t = o.targetId != null ? this.entities.get(o.targetId) : null;
    const tLive = !!(t && !t.dead && !t.aboard && !t.garrisoned);
    let active = false, ft = null;
    for (let i = 0; i < live.length; i++) {
      const fo = live[i].order;
      if (fo && (fo.type === 'attack' || fo.type === 'move')) {
        active = true;
        if (!ft && fo.type === 'attack') { const e = this.entities.get(fo.targetId); if (e && !e.dead) ft = e; }
      }
    }
    if (!tLive && !active) return this._next(u);
    o.et = (o.et || 0) - dt;
    if (o.et <= 0 || o.rx == null) {
      const th = tLive ? t : ft;
      const tx = th ? th.x : null, tz = th ? th.z : null, half = th && th.kind === 'building' ? th.size / 2 : 0;
      const sp = this._healerRearSpot(u, live, tx, tz, half);
      o.rx = sp.x; o.rz = sp.z; o.et = 0.4;
    }
    this._healerStepTo(u, o, o.rx, o.rz, dt);
  }
  _uHealerHold(u, o, dt) {
    const live = this._healerLiveFollow(u, o);
    if (!live.length) { this._next(u); return true; }
    let fx = 0, fz = 0, ft = null;
    for (let i = 0; i < live.length; i++) {
      const f = live[i]; fx += f.x; fz += f.z;
      if (!ft && f.order && f.order.type === 'attack') { const e = this.entities.get(f.order.targetId); if (e && !e.dead) ft = e; }
    }
    if (!ft && !live.some(f => f.order && (f.order.type === 'move' || f.order.type === 'attack'))) {
      delete o.follow; delete o.held; u.path = null; u.pk = null;
      return false;
    }
    fx /= live.length; fz /= live.length;
    const tx = ft ? ft.x : o.x, tz = ft ? ft.z : o.z, half = ft && ft.kind === 'building' ? ft.size / 2 : 0;
    let dx = tx - fx, dz = tz - fz;
    const L = dhypot(dx, dz);
    if (L > 0.1) { dx /= L; dz /= L; } else { dx = 0; dz = 1; }
    const ahead = (u.x - fx) * dx + (u.z - fz) * dz;
    if (!ft && ahead <= -1.5) {
      if (o.held) { delete o.held; u.path = null; u.pk = null; }
      return false;
    }
    o.held = 1;
    o.et = (o.et || 0) - dt;
    if (o.et <= 0 || o.rx == null) {
      const sp = this._healerRearSpot(u, live, tx, tz, half);
      o.rx = sp.x; o.rz = sp.z; o.et = 0.4;
    }
    this._healerStepTo(u, o, o.rx, o.rz, dt);
    return true;
  }
  _uAttack(u, o, dt) {
    const t = this.entities.get(o.targetId), d = UNITS[u.type];
    if (!t || t.dead || t.aboard || t.garrisoned || !this._foe(u.owner, t) || (t.kind === 'resource' && !t.live) || (this.isPeace() && t.owner >= 0 && this.isEnemy(u.owner, t.owner))) {
      // an ordered attack (and its follow-up chain) continues to the nearest visible enemy unit/building within the
      // soldier's sight (unitLos), stopping when nothing is in sight; hold-stance units and villagers keep their old behaviour
      if ((!o.auto || o.chain) && !u.queue.length && d.cls !== 'civil' && d.atk > 0 && u.stance !== 'hold' && !this.isPeace()) {
        const sight = unitLos(u.type, this.players[u.owner]);
        const next = this._acquire(u, sight, false, u.type === 'ram');
        if (next) { u.order = { type: 'attack', targetId: next.id, auto: true, chain: 1, ox: u.x, oz: u.z, lr: sight }; u.targetId = next.id; u.path = null; u.pk = null; u.rpT = 0; return; }
      }
      return this._autoEnd(u, o);
    }
    const m = this.players[u.owner].mods;
    const leash = o.mv ? MOVE_LEASH : o.auto && u.stance === 'defensive' && !o.chain ? DEF_LEASH : (o.lr || this._uLos(u)) + 5;
    if (o.auto && dhypot(u.x - o.ox, u.z - o.oz) > leash) return this._autoEnd(u, o);
    const range = d.range > 0 ? this._wRange(u) : 1.0;
    if (o.auto && u.stance === 'hold' && this._edge(u, t) > range + 0.05) return this._autoEnd(u, o);   // (holds its ground)
    // a shooter on an auto attack does not leave its wall: a target out of range on the far side is dropped (checked
    // twice a second; an attack the player ordered still walks round)
    if (o.auto && d.range > 0 && !u.naval && this.time >= (o.wt || 0) && this._edge(u, t) > range) { o.wt = this.time + 0.5; if (this._walled(u.x, u.z, t.x, t.z, t.kind === 'building' ? t : null)) return this._next(u); }
    // melee does not reach across a wall, gate or tower (owner 2026-11-15: both sides hit each other through a closed
    // gate): an auto target there is dropped, an ordered one is walked round to (the reach shrinks to touching)
    let reach = range;
    if (!(d.range > 0) && !u.naval && this._edge(u, t) <= range + 0.6 && this._walled(u.x, u.z, t.x, t.z, t.kind === 'building' ? t : null)) {
      if (o.auto) return this._next(u);
      reach = 0.05;
    }
    if (this._approach(u, t, dt, reach)) {
      u.state = 'attack'; u.anim = 'attack'; u.rot = datan2(t.x - u.x, t.z - u.z);
      if (u.cd <= 0) {
        u.cd = d.rof; u.attackT = this.time;
        const atk = (d.atk + (m.atk[d.cls] || 0)) * (1 + (m.atkMul[d.cls] || 0));
        const dmg = this._dmg(atk, d.bonus, d.cls === 'siege', t);
        this.events.emit('attack', { attacker: u, target: t, ranged: !!d.proj });
        if (d.proj) this._fire(u, t, dmg, d.proj); else this._applyDamage(t, dmg, u, null);
      }
    }
  }
  // an auto fight is over: a defensive or holding unit walks back to where it stood (if it moved and nothing is queued)
  _autoEnd(u, o) {
    if (o && o.auto && !o.chain && (u.stance === 'defensive' || u.stance === 'hold') && !u.queue.length && o.ox != null && dhypot(u.x - o.ox, u.z - o.oz) > 0.8) {
      u.order = { type: 'move', x: o.ox, z: o.oz, ret: 1 }; u.targetId = null; u.path = null; u.pk = null; u.rpT = 0; return;
    }
    this._next(u);
  }
  _credit(p, res, n) { p.res[res] += n; p.stats.gathered[res] += n; }
  _uGather(u, o, dt) {
    const p = this.players[u.owner], cap = 10 + p.mods.carry;
    let t = this.entities.get(o.targetId);
    if ((o.rt === 'stone' || o.rt === 'gold') && t && !t.dead && t.kind === 'resource') { const dep = this._depOf(t); if (o.dadm !== dep && !this._admitMine(u, o, t, dep)) return; }
    if (o.rt === 'pasture') return this._pasGather(u, o, dt, t, p);
    if (o.rt === 'farm' && t && !t.dead && t.done && t.farm && Array.isArray(t.farm.plots)) return this._plotFarm(u, o, dt, t, p, cap);
    if (o.rt === 'farm') {
      if (!t || t.dead) return this._next(u);
      if (!t.done) { u.order = { type: 'build', targetId: t.id }; return; }
      if (!this._approach(u, t, dt, 1.0)) return;
      // up to 8 farmers work INSIDE the plot, each on its own spot (diminishing returns)
      t.nw++; if (t.nw > FARM_SLOTS) { this._warnFarmFull(u.owner, t); return this._next(u); }
      const si = t.nw - 1, FO = [-0.9, -0.9, 0.9, 0.9, 0.9, -0.9, -0.9, 0.9, 0, -0.9, 0, 0.9, -0.9, 0, 0.9, 0];
      const k = Math.max(1, t.size / 4);   // (herder spots spread with the pasture: 6x6 since 2026-11-17)
    const sx = t.x + FO[si * 2] * k + dsin(this.time * 0.12 + si * 2.1) * 0.3, sz = t.z + FO[si * 2 + 1] * k + dcos(this.time * 0.1 + si * 1.7) * 0.3;
      const fdx = sx - u.x, fdz = sz - u.z, fd = dhypot(fdx, fdz);
      u.state = 'gather';
      if (fd > 0.25) { const st = Math.min(fd, 1.6 * dt); u.x += fdx / fd * st; u.z += fdz / fd * st; u.rot = datan2(fdx, fdz); u.anim = 'walk'; return; }
      if (fd > 0.01) { const st = Math.min(fd, 0.3 * dt); u.x += fdx / fd * st; u.z += fdz / fd * st; }
      u.anim = 'farm'; u.rot = si * 1.3 + dsin(this.time * 0.2 + si) * 0.6;
      const c = [1, 0.7, 0.5, 0.4, 0.3, 0.25, 0.2, 0.15][si];
      const f = t.farm, prev = f.stage; f.growth += dt / 30 * c;
      if (f.growth >= 1) f.growth -= 1;
      const g = f.growth; f.stage = g < 0.15 ? 1 : g < 0.3 ? 2 : g < 0.6 ? 3 : g < 0.7 ? 4 : 5;
      if (f.stage !== prev) this.events.emit('farmStage', { e: t });
      if (f.stage === 5) {
        o.acc += dt * c * 16 * (1 + p.mods.farm) / 9 * this.eco();
        if (o.acc >= 1) { const n = o.acc | 0; o.acc -= n; this._credit(p, 'food', n); o.dep = (o.dep || 0) + n; if (o.dep >= 5) { this.events.emit('deposit', { unit: u, owner: u.owner, res: 'food', amount: o.dep }); o.dep = 0; } }
      }
      o.tick += dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('gatherTick', { unit: u, res: 'food' }); }
      return;
    }
    if (u.carry && u.carry.type !== o.res) u.carry = null;
    if (u.carry && u.carry.amount >= cap) { u.order = { type: 'return', res: o.res, resume: o }; u.path = null; u.pk = null; return; }
    if (!t || t.dead || t.amount <= 0) {
      const n = this.resourceNear(o.x, o.z, 10, o.rt);
      if (n) { o.targetId = n.id; u.targetId = n.id; o.x = n.x; o.z = n.z; o.fail = 0; u.path = null; u.pk = null; return; }
      if (u.carry && u.carry.amount > 0) { u.order = { type: 'return', res: o.res, resume: null }; u.path = null; u.pk = null; return; }
      return this._next(u);
    }
    if (t.alive) { // a live animal: hunt it first (it flees as before), gather the carcass once it is down
      if (!this._approach(u, t, dt, HUNT_RANGE)) return;
      u.state = 'attack'; u.anim = 'attack'; u.rot = datan2(t.x - u.x, t.z - u.z);
      if (!(u.cd > 0)) {
        u.cd = HUNT_ROF; u.attackT = this.time;
        this.events.emit('attack', { attacker: u, target: t, ranged: false });
        if (--t.hp <= 0) { t.hp = 0; t.alive = false; t.hunted = true; t.fleeT = 0; t.wx = t.x; t.wz = t.z; this.events.emit('animalKilled', { e: t, by: u }); }
      }
      return;
    }
    if (SPOTS[t.type]) {
      // stationary resource: every worker stands on its own spot around the tile instead of all stacking on one point
      if (o.sp === t.id && !this._pass(o.sx | 0, o.sz | 0, u.owner)) o.sp = 0;
      if (o.sp === t.id) {
        const d = dhypot(o.sx - u.x, o.sz - u.z);
        if (d > (o.so ? 0.45 : 0.05)) { // a shared spot: close is enough (the others standing there keep pushing walkers off it)
          // coming back from the drop-off: path straight to the spot (back to the plain tile approach if that keeps failing)
          if (d > 2.5 && !this._approach(u, { id: 'sp', kind: 'pt', x: o.sx, z: o.sz }, dt, 2.5)) { if (o.fail >= 3) { o.sp = 0; o.fail = 0; } return; }
          // someone already stands there (or a lower id is walking to the same point): choose again
          if (!o.so) { let hit = false; this._near(o.sx, o.sz, 1.2, e => { if (hit || e === u || e.dead) return; const q = e.order; if (!q || q.type !== 'gather' || !q.sp || dhypot(q.sx - o.sx, q.sz - o.sz) >= 0.5) return; if (e.id < u.id || dhypot(e.x - q.sx, e.z - q.sz) < 0.1) hit = true; }); if (hit) { o.sp = 0; u.path = null; u.pk = null; return; } }
          if (!u.path || u.pk !== 'sp') { const pa = this._losC(u.x, u.z, o.sx, o.sz, u.owner) ? [o.sx, o.sz] : this._spotPath(u, t, o.sx, o.sz); if (!pa) { o.sp = 0; return; } u.path = pa; u.pi = 0; u.pk = 'sp'; }
          u.state = 'move'; u.anim = 'walk';
          if (!this._step(u, dt)) return;
          u.path = null; u.pk = null;
        }
      }
      if (o.sp !== t.id) {
        if (this._edge(u, t) > 2.5 || this.time < (o.np || 0)) { if (!this._approach(u, t, dt, 1.0)) return; }
        else {
          this._pickSpot(u, o, t); // a few steps before arriving, so the walk bends straight to the spot
          if (o.targetId !== t.id || o.sp === t.id) return; // walking to the new tile / spot from the next tick
          o.np = this.time + 1; // no reachable stand spot: work from the tile edge (old behaviour), look again in a second
          if (!this._approach(u, t, dt, 1.0)) return;
        }
      }
    } else if (!this._approach(u, t, dt, 1.0)) return;
    if (PREY[t.type]) t.hunted = true;
    u.state = 'gather'; u.anim = ANIM_OF[t.type]; u.rot = datan2(t.x - u.x, t.z - u.z);
    o.acc += RATE[t.type] * p.mods.gather[o.res] * dt * this.eco();
    while (o.acc >= 1 && t.amount > 0) { o.acc -= 1; if (t.type !== 'stone' && t.type !== 'gold') t.amount--; /* mines never run out */ if (!u.carry) u.carry = { type: o.res, amount: 0 }; u.carry.amount++; }
    o.tick += dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('gatherTick', { unit: u, res: o.res }); }
    if (t.amount <= 0) this._kill(t, u);
  }
  // center-line walkability between two close points (local moves to a stand spot)
  _losC(x0, z0, x1, z1, owner) { const L = dhypot(x1 - x0, z1 - z0), n = Math.ceil(L / 0.2); for (let i = 1; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; if (!this._pass(x | 0, z | 0, owner)) return false; } return true; }
  // stand spots around a resource tile: 4 sides then 4 corners, only on tiles this owner can walk
  _spotCands(t, owner) { const out = []; for (let i = 0; i < 16; i += 2) { const x = t.x + SPOT_O[i], z = t.z + SPOT_O[i + 1]; if (this._pass(x | 0, z | 0, owner)) out.push(x, z); } return out; }
  // spots claimed by other gatherers near (x, z): derived from their orders every time, nothing stored besides the order itself
  _spotClaims(u, x, z) { const cl = []; this._near(x, z, 2.6, e => { if (e === u || e.dead) return; const q = e.order; if (q && q.type === 'gather' && q.sp && Math.abs(q.sx - x) < 2.6 && Math.abs(q.sz - z) < 2.6) cl.push(q.sx, q.sz, q.sp); }); return cl; }
  _spotFree(cl, x, z) { for (let k = 0; k < cl.length; k += 3) if (dhypot(cl[k] - x, cl[k + 1] - z) < 0.55) return false; return true; }
  // local BFS (8-way, no corner cutting, like _findPath) from the unit's tile in a box around t: steps per tile, -1 = not reached
  _spotBfs(u, t) {
    const B = SPOT_BOX, W = B * 2 + 1, ox = (t.x | 0) - B, oz = (t.z | 0) - B, dist = new Int16Array(W * W).fill(-1), q = [];
    const sx = (u.x | 0) - ox, sz = (u.z | 0) - oz; if (sx < 0 || sz < 0 || sx >= W || sz >= W) return { dist, ox, oz, W, par: null };
    const par = new Int16Array(W * W).fill(-1), ok = (x, z) => x >= 0 && z >= 0 && x < W && z < W && this._pass(x + ox, z + oz, u.owner);
    dist[sz * W + sx] = 0; q.push(sz * W + sx);
    for (let h = 0; h < q.length; h++) {
      const c = q[h], cx = c % W, cz = (c / W) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const nx = cx + dx, nz = cz + dz, ni = nz * W + nx;
        if (!ok(nx, nz) || dist[ni] >= 0 || (dx && dz && (!ok(cx + dx, cz) || !ok(cx, cz + dz)))) continue;
        dist[ni] = dist[c] + 1; par[ni] = c; q.push(ni);
      }
    }
    return { dist, ox, oz, W, par };
  }
  _bfsAt(bf, x, z) { const i = (x | 0) - bf.ox, j = (z | 0) - bf.oz; return i < 0 || j < 0 || i >= bf.W || j >= bf.W ? -1 : bf.dist[j * bf.W + i]; }
  // waypoints (tile centres, then the spot itself) for a short walk around the resource to a stand spot
  _spotPath(u, t, x, z) {
    const bf = this._spotBfs(u, t); if (this._bfsAt(bf, x, z) < 0) return null;
    const out = []; let c = ((z | 0) - bf.oz) * bf.W + ((x | 0) - bf.ox); c = bf.par[c];
    while (c >= 0 && bf.dist[c] > 0) { out.push(c % bf.W + bf.ox + 0.5, ((c / bf.W) | 0) + bf.oz + 0.5); c = bf.par[c]; }
    const p = []; for (let i = out.length - 2; i >= 0; i -= 2) p.push(out[i], out[i + 1]); p.push(x, z); return p;
  }
  // ---------- mine deposits (owner 2026-11-20: at most MINE_CAP workers on one) ----------
  // a deposit is a cluster of stone or gold tiles of one kind, each within 3 tiles of another; its id is the id of
  // its first tile (entity order: the same on every peer). Mines never run out, so this is worked out once (old
  // saves: on first use).
  _markDeps() {
    const ms = [];
    for (const e of this.entities.values()) if (e.kind === 'resource' && (e.type === 'stone' || e.type === 'gold')) { e.dep = 0; ms.push(e); }
    for (const s of ms) {
      if (s.dep) continue;
      s.dep = s.id; const st = [s];
      while (st.length) { const a = st.pop(); for (const b of ms) if (!b.dep && b.type === a.type && sq(b.x - a.x) + sq(b.z - a.z) <= 9) { b.dep = s.id; st.push(b); } }
    }
  }
  _depOf(t) { if (!t.dep) this._markDeps(); return t.dep || t.id; }
  // owner's villagers holding a place at deposit dep (working, walking to it, or carrying its stone / gold home)
  mineLoad(dep, owner) {
    let n = 0;
    for (const u of this.units) {
      if (u.dead || u.owner !== owner || u.type !== 'villager') continue;
      let o = u.order; if (o && o.type === 'return') o = o.resume;
      if (o && o.type === 'gather' && o.dadm === dep) n++;
    }
    return n;
  }
  // a villager starting on a mine takes a place at its deposit; when it is full he goes to the nearest other explored
  // deposit of that kind with room within 16 tiles, else he stops and his owner is told
  _admitMine(u, o, t, dep) {
    if (this.mineLoad(dep, u.owner) < MINE_CAP) { o.dadm = dep; return true; }
    const R = 16;
    let best = null, bd = R * R;
    const full = new Map();
    for (const e of this.entities.values()) {
      if (e.kind !== 'resource' || e.type !== t.type || e.dead) continue;
      const d = sq(e.x - t.x) + sq(e.z - t.z); if (d > bd) continue;
      if (!this._isExplored(u.owner, e.x, e.z)) continue;
      const k = this._depOf(e); if (k === dep) continue;
      let f = full.get(k); if (f === undefined) { f = this.mineLoad(k, u.owner) - (o.dadm === k ? 1 : 0) >= MINE_CAP; full.set(k, f); }
      if (!f) { bd = d; best = e; }
    }
    const mine = u.owner === this.me && this.time - (this._mineMsgT || -99) > 6;
    if (best) {
      o.targetId = best.id; u.targetId = best.id; o.x = best.x; o.z = best.z; o.sp = 0; o.fail = 0; o.dadm = this._depOf(best); u.path = null; u.pk = null;
      if (mine) { this._mineMsgT = this.time; this.events.emit('notify', { text: tr('Bu maden dolu (en fazla {0} işçi): köylüler yakındaki başka bir madene gidiyor.', MINE_CAP), type: 'info', x: best.x, z: best.z }); }
      return false;
    }
    if (mine) { this._mineMsgT = this.time; this.events.emit('notify', { text: tr('Bu maden dolu: bir madende en fazla {0} işçi çalışabilir. Yeni bir maden bul.', MINE_CAP), type: 'warn', x: t.x, z: t.z }); }
    if (u.carry && u.carry.amount > 0) { u.order = { type: 'return', res: o.res, resume: null }; u.path = null; u.pk = null; return false; }
    this._next(u);
    return false;
  }
  _pickSpot(u, o, t) {
    const K = SPOTS[t.type], c = this._spotCands(t, u.owner), cl = this._spotClaims(u, t.x, t.z), bf = this._spotBfs(u, t);
    o.sp = 0; o.so = 0;
    let on = 0; for (let k = 2; k < cl.length; k += 3) if (cl[k] === t.id) on++;
    if (on < K) {
      // the free reachable spot with the shortest walk (straight distance breaks ties, then candidate order)
      let bi = -1, bd = 1e9;
      for (let i = 0; i < c.length; i += 2) { const s = this._bfsAt(bf, c[i], c[i + 1]); if (s < 0 || !this._spotFree(cl, c[i], c[i + 1])) continue; const d = s * 2 + dhypot(c[i] - u.x, c[i + 1] - u.z); if (d < bd - 1e-9) { bd = d; bi = i; } }
      if (bi >= 0) { o.sp = t.id; o.sx = c[bi]; o.sz = c[bi + 1]; return; }
    }
    // full: another tile of the same type (same deposit / forest) with a free reachable spot, the shortest walk from here
    // (then straight distance from t, then id)
    const N = this.map.size, R = SPOT_R, tx = t.x | 0, tz = t.z | 0, alt = [];
    for (let z = Math.max(0, tz - R); z <= Math.min(N - 1, tz + R); z++) for (let x = Math.max(0, tx - R); x <= Math.min(N - 1, tx + R); x++) {
      const id = this.resAt[z * N + x]; if (!id || id === t.id) continue; const e = this.entities.get(id);
      if (!e || e.dead || e.type !== t.type || !(e.amount > 0)) continue; const d = dhypot(e.x - t.x, e.z - t.z); if (d > R) continue;
      if ((e.type === 'stone' || e.type === 'gold') && this._depOf(e) !== this._depOf(t)) continue;   // (stay on this deposit: its places are counted)
      alt.push([d, e.id, e]);
    }
    let be = null, bs = 1e9, bd = 1e9;
    for (const [d, id, e] of alt) {
      const ec = this._spotCands(e, u.owner); if (!ec.length) continue;
      const ecl = this._spotClaims(u, e.x, e.z); let n = 0; for (let k = 2; k < ecl.length; k += 3) if (ecl[k] === e.id) n++;
      if (n >= K) continue;
      for (let i = 0; i < ec.length; i += 2) { const st = this._bfsAt(bf, ec[i], ec[i + 1]); if (st < 0 || !this._spotFree(ecl, ec[i], ec[i + 1])) continue; if (st < bs || (st === bs && (d < bd || (d === bd && id < be.id)))) { bs = st; bd = d; be = e; } }
    }
    if (be) { o.targetId = be.id; u.targetId = be.id; o.x = be.x; o.z = be.z; o.fail = 0; u.path = null; u.pk = null; return; }
    // nothing free nearby: share the least crowded reachable spot (no freezing)
    let bi = -1, bn = 1e9;
    for (let i = 0; i < c.length; i += 2) { if (this._bfsAt(bf, c[i], c[i + 1]) < 0) continue; let n = 0; for (let k = 0; k < cl.length; k += 3) if (dhypot(cl[k] - c[i], cl[k + 1] - c[i + 1]) < 0.55) n++; if (n < bn) { bn = n; bi = i; } }
    if (bi >= 0) { o.sp = t.id; o.sx = c[bi]; o.sz = c[bi + 1]; o.so = 1; }
  }
  _uReturn(u, o, dt) {
    if (!u.carry || u.carry.amount <= 0) { u.carry = null; if (o.resume) { u.order = o.resume; u.targetId = o.resume.targetId; u.path = null; u.pk = null; } else this._next(u); return; }
    let b = this.entities.get(o.dropId);
    if (!b || b.dead || !b.done) { b = this._nearestB(u, x => { const d = BUILDINGS[x.type].dropoff; return d && d.includes(u.carry.type); }); if (!b) { u.state = 'idle'; u.anim = 'idle'; return; } o.dropId = b.id; }
    if (this._approach(u, b, dt, 1.0)) {
      const p = this.players[u.owner]; this._credit(p, u.carry.type, u.carry.amount);
      this.events.emit('deposit', { unit: u, owner: u.owner, res: u.carry.type, amount: u.carry.amount });
      u.carry = null;
      if (o.resume) { u.order = o.resume; u.order.fail = 0; if (u.order.so) u.order.sp = u.order.so = 0; /* shared spot: look for a free one again */ u.targetId = o.resume.targetId; u.path = null; u.pk = null; } else this._next(u);
    }
  }
  _uBuild(u, o, dt) {
    const b = this.entities.get(o.targetId);
    if (!b || b.dead) return this._nextBuild(u, o);
    if (b.done && b.hp >= b.maxHp) {
      // (a finished farm / pasture keeps its builder working it, unless more orders are queued: playtest 2)
      if (b.type === 'farm' && !u.queue.length) { u.order = { type: 'gather', targetId: b.id, res: 'food', rt: 'farm', x: b.x, z: b.z, acc: 0, tick: 0, dep: 0 }; return; }
      if (b.type === 'pasture' && !u.queue.length) { u.order = { type: 'gather', targetId: b.id, res: 'food', rt: 'pasture', x: b.x, z: b.z, acc: 0, tick: 0, dep: 0 }; return; }
      // builder of a lumber camp / mine camp starts working the nearest matching resource next to it
      if ((b.type === 'lumbercamp' || b.type === 'minecamp') && !u.queue.length && u.type === 'villager') {
        let best = null, bd = 1e9;
        for (const r of this.entities.values()) {
          if (r.kind !== 'resource' || r.dead || !(r.amount > 0)) continue;
          if (b.type === 'lumbercamp' ? r.type !== 'tree' : (r.type !== 'stone' && r.type !== 'gold')) continue;
          const d = dhypot(r.x - b.x, r.z - b.z); if (!(d < 10 && d < bd)) continue;
          if (b.type === 'minecamp' && this.mineLoad(this._depOf(r), u.owner) >= MINE_CAP) continue;   // (a full deposit)
          bd = d; best = r;
        }
        if (best) { Game.prototype.cmdGather.call(this, [u.id], best.id); return; }
      }
      return this._nextBuild(u, o);
    }
    if (!this._approach(u, b, dt, 1.0)) return;
    u.state = 'build'; u.anim = 'build'; u.rot = datan2(b.x - u.x, b.z - u.z);
    b.nb++; const c = 1 / b.nb, d = BUILDINGS[b.type];
    o.tick = (o.tick || 0) + dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('buildTick', { unit: u, building: b }); } // view only (hammer sound)
    if (!b.done) {
      if (!b.started && (b.type === 'wall' || b.type === 'tower' || b.type === 'gate')) { b.started = true; this._block(b, this._solidV(b)); this._repathAround(b); this._pushOut(b); }   // (work begun: solid, see _addBuilding)
      const dp = dt / (d.time * BUILD_TIME_MUL) * c * (this.cfg.sandbox && b.owner === 0 ? 2 : 1) * this.eco(); b.progress += dp; b.hp = Math.min(b.maxHp, b.hp + b.maxHp * dp);
      if (b.progress >= 1) this._complete(b);
    } else b.hp = Math.min(b.maxHp, b.hp + b.maxHp * dt / d.time * 0.6 * c);
  }
  _uRepair(u, o, dt) {
    const t = this.entities.get(o.targetId);
    if (!t || t.dead || t.aboard || t.garrisoned || t.owner !== u.owner || t.hp >= t.maxHp) return this._next(u);
    if (t.hitT != null && t.hitT > (o.hitT || 0)) return this._next(u);
    if (o.rep && sq(t.x - o.rx) + sq(t.z - o.rz) > 0.35 * 0.35) return this._next(u);
    if (!this._approach(u, t, dt, 1.5)) return;
    if (!o.rep) { o.rep = 1; o.rx = t.x; o.rz = t.z; }
    const d = UNITS[t.type], p = this.players[u.owner];
    if (!d || !p) return this._next(u);
    const dh = Math.min(t.maxHp - t.hp, t.maxHp * dt / Math.max(10, d.time || 35) * 0.6);
    const frac = dh / Math.max(1, t.maxHp);
    const nw = (o.cw || 0) + (d.cost.wood || 0) * 0.25 * frac;
    const ns = (o.cs || 0) + (d.cost.stone || 0) * 0.25 * frac;
    const pw = Math.floor(nw), ps = Math.floor(ns);
    if ((pw > 0 && (p.res.wood || 0) < pw) || (ps > 0 && (p.res.stone || 0) < ps)) return this._next(u);
    if (pw > 0) p.res.wood -= pw;
    if (ps > 0) p.res.stone -= ps;
    o.cw = nw - pw; o.cs = ns - ps;
    u.state = 'build'; u.anim = 'build'; u.rot = datan2(t.x - u.x, t.z - u.z);
    o.tick = (o.tick || 0) + dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('buildTick', { unit: u, building: t }); }
    t.hp = Math.min(t.maxHp, t.hp + dh);
    if (t.hp >= t.maxHp) this._next(u);
  }
  _complete(b) {
    b.progress = 1; b.done = true; this._bFogVer++; const p = this.players[b.owner];
    // the foundation becomes solid now (flow fields go stale through _blkMark); units inside step out, routes across it are planned again
    const v = this._solidV(b);
    if (v !== 3) { if (b.type === 'dock') this._navBlockDock(b, v); else this._block(b, v); this._repathAround(b); this._pushOut(b); }
    p.stats.buildingsBuilt++; this._popCap(p);
    if (b.type === 'rail' || b.type === 'station') this._railDirty = true;
    this.events.emit('buildComplete', { e: b });
    if (b.owner === this.me) this.events.emit('notify', { text: tr('{0} tamamlandı', tr(BUILDINGS[b.type].name)), type: 'good', x: b.x, z: b.z });
  }
  _uTrade(u, o, dt) {
    let m = this.entities.get(o.m), tc = this.entities.get(o.tc);
    if (!m || m.dead) { m = this._nearestB(u, b => b.type === 'market'); o.m = m ? m.id : 0; }
    if (!tc || tc.dead) { tc = this._nearestB(u, b => b.type === 'towncenter'); o.tc = tc ? tc.id : 0; }
    if (!m || !tc) { u.state = 'idle'; u.anim = 'idle'; return; }
    const t = o.phase ? tc : m;
    if (this._approach(u, t, dt, 1.2)) {
      // a leg takes at least 5 s: with a market right next to a town center the cart used to flip every
      // frame and credit gold ~15x per second (an unlimited-gold exploit for any player)
      if (this.time - (o.lt != null ? o.lt : -99) < 5) { u.state = 'idle'; u.anim = 'idle'; return; }
      o.lt = this.time;
      if (o.phase) { const g = Math.round((8 + dhypot(m.x - tc.x, m.z - tc.z) * 0.6) * (1 + this.players[u.owner].mods.cart) * this.eco()); this._credit(this.players[u.owner], 'gold', g); this.events.emit('deposit', { unit: u, owner: u.owner, res: 'gold', amount: g }); }
      o.phase = o.phase ? 0 : 1; o.fail = 0;
    }
  }

  // ---------- building update ----------
  _updateBuilding(b, dt) {
    // (player report 2026-11-23: villagers sent to a pasture / farm and called back on the way still showed as its
    // workers) b.wk = the workers really there this tick (counted by _plotFarm / _pasGather / the old farm once they
    // arrive; units update before buildings), for the selection panel. A farm plot whose farmer got another order,
    // stopped or died is freed at once instead of when the next farmer looks for a plot.
    b.wk = b.nw; b.nb = 0; b.nw = 0;
    if (!b.done) return;
    if (b.type === 'farm' && b.farm && Array.isArray(b.farm.w)) {
      const w = b.farm.w;
      for (let i = 0; i < w.length; i++) { if (!w[i]) continue; const h = this.entities.get(w[i]); if (!h || h.dead || !h.order || h.order.type !== 'gather' || h.order.targetId !== b.id || h.order.rt !== 'farm') w[i] = 0; }
    }
    const d = BUILDINGS[b.type], p = this.players[b.owner];
    if (d.atk > 0) {
      if (b.cd > 0) b.cd -= dt;
      else {
        // (castle, 2026-11-17 playtest "the castle has no real power, you can't even tell it shoots"): a volley of
        // CASTLE_VOLLEY arrows at as many targets, and its attack grows every age like a tower's
        b.cd = 0.4; const castle = b.type === 'castle';
        const ts = this._bTargets(b, effectiveRange('building', b.type, p), castle ? CASTLE_VOLLEY : 1, TOWER_SEA_REACH);
        if (ts.length) {
          b.cd = 2; const atk = d.atk + p.mods.towerAtk + p.age * (b.type === 'tower' ? TOWER_AGE_ATK : castle ? CASTLE_AGE_ATK : 1);
          const proj = b.type === 'tower' && p.age >= TOWER_CANNON_AGE ? 'cannonball' : 'arrow';
          this.events.emit('attack', { attacker: b, target: ts[0], ranged: true });
          for (const t of ts) this._fire(b, t, this._dmg(atk, SHIP_BONUS, false, t), proj);
        }
      }
    }
    if (b.type === 'pasture') {
      // (2026-11-14) sheep graze and slowly multiply up to PASTURE_SHEEP and give a little food with nobody working
      // there (about 1/10 of a fully worked big farm at 8 sheep); herders still gather much more (_pasGather)
      const ps = b.pasture || (b.pasture = { sheep: 3, g: 0 });
      if (ps.sheep < PASTURE_SHEEP) { ps.g = (ps.g || 0) + dt / PASTURE_GROW_S; if (ps.g >= 1) { ps.g = 0; ps.sheep++; this.events.emit('pastureSheep', { e: b, sheep: ps.sheep }); } }
      // (2026-11-20) the idle flock takes half of the pasture techs (Seçici Islah alone: +25 %, as before), herders all of them
      ps.acc = (ps.acc || 0) + dt * PASTURE_IDLE_RATE * ps.sheep * (1 + (p.mods.pasture || 0) * 0.5) * this.eco();
      if (ps.acc >= 1) { const n = ps.acc | 0; ps.acc -= n; this._credit(p, 'food', n); }
    }
    if (b.type === 'dock' && b.done) {
      // (player request 2026-11-25, owner: automatic) own ships near a dock that have not been hit for 5 s are repaired,
      // 2% of their hp a second (at least 1)
      b.repT = (b.repT || 0) + dt;
      if (b.repT >= 1) { b.repT -= 1;
        this._near(b.x, b.z, DOCK_REPAIR_R, e => { if (e.dead || !e.naval || e.owner !== b.owner || e.hp >= e.maxHp || this.time - (e.hitT || -99) < 5 || dhypot(e.x - b.x, e.z - b.z) > DOCK_REPAIR_R) return; e.repAcc = (e.repAcc || 0) + Math.max(1, e.maxHp * 0.02); const n = e.repAcc | 0; e.repAcc -= n; e.hp = Math.min(e.maxHp, e.hp + n); }); }
    }
    if (b.type === 'temple') {
      // heal own units within 7 tiles that have not been hit for 5 s: 1 hp/s, faster with techs
      b.healT = (b.healT || 0) + dt;
      if (b.healT >= 1) { b.healT -= 1; b.healAcc = (b.healAcc || 0) + 1 + p.mods.heal; const n = b.healAcc | 0; b.healAcc -= n;
        if (n > 0) this._near(b.x, b.z, TEMPLE_HEAL_R, e => { if (e.dead || e.owner !== b.owner || e.hp >= e.maxHp || e.state === 'attack' || this.time - (e.hitT || -99) < 5 || dhypot(e.x - b.x, e.z - b.z) > TEMPLE_HEAL_R) return; e.hp = Math.min(e.maxHp, e.hp + n); }); }
    }
    const q = b.queue[0]; if (!q) return;
    const sp = this.eco() * (this.cfg.sandbox && b.owner === 0 ? 2 : 1) / QUEUE_TIME_MUL * (q.kind === 'unit' ? 1 + p.mods.train + (b.type === 'factory' ? p.mods.factory : 0) : 1) * (this.cfg.tutorial && q.kind === 'age' && b.owner === 0 ? 4 : 1);   // (tutorial: the age-up 4x faster)
    if (q.t < q.total) q.t = Math.min(q.total, q.t + dt * sp);
    if (q.kind === 'age') p.ageProgress = q.t / q.total;
    if (q.t < q.total) return;
    if (q.kind === 'unit') {
      const ud = UNITS[q.id];
      if (p.pop + ud.pop > p.popCap) { if (b.owner === this.me && this.time > this._popWarnT) { this._popWarnT = this.time + 20; this.events.emit('notify', { text: tr('Nüfus sınırı dolu (1000)!'), type: 'warn' }); } return; }
      b.queue.shift();
      this._navMode = !!ud.naval; const f = ud.naval ? this._navSpawn(b) : this._landSpawn(b); this._navMode = false;
      const up = ud.upgradedBy && p.techs.has(ud.upgradedBy) ? TECHS[ud.upgradedBy].upgrade.to : q.id;   // (queued before the line's upgrade)
      const u = this._addUnit(up, b.owner, f.x, f.z); p.stats.unitsTrained++;
      this.events.emit('trained', { e: u, building: b });
      if (ud.naval && b.rally) {
        const r = u.type === 'fishboat' ? this._rallyWork(b) : null;
        if (r && r.type === 'fish') this.cmdGather([u.id], r.id);
        else if (this._navPass(b.rally.x | 0, b.rally.z | 0)) { const w = this._navRallySlot(b.rally.x, b.rally.z, u); this.cmdMove([u.id], w.x, w.z); }
        else { const w = this._navNearPass(b.rally.x, b.rally.z, 8); if (w) this.cmdMove([u.id], w.x, w.z); else if (f.rx !== f.x || f.rz !== f.z) this.cmdMove([u.id], f.rx, f.rz); }
      } else if (ud.naval) {
        if (u.type === 'fishboat') {
          const s = this._navNearestFreeShoal(u.x, u.z, null, u);
          if (s) this.cmdGather([u.id], s.id);
          else if (f.rx !== f.x || f.rz !== f.z) this.cmdMove([u.id], f.rx, f.rz);
        } else if (f.rx !== f.x || f.rz !== f.z) this.cmdMove([u.id], f.rx, f.rz);
      } else if (b.rally) {
        const r = this._rallyWork(b);
        if (r && u.type === 'villager') this.cmdGather([u.id], r.id); else if (u.type !== 'tradecart') { const sl = this._slotNear(b.rally.x, b.rally.z, u); this.cmdMove([u.id], sl.x, sl.z); }
      } else if (u.type !== 'villager' && u.type !== 'tradecart') { const sl = this._slotNear(b.x, b.z + b.size / 2 + 2.2, u); this._setOrder(u, { type: 'move', x: sl.x, z: sl.z }, false); }
    } else if (q.kind === 'tech') {
      b.queue.shift(); p.techs.add(q.id); const i = p.pending.indexOf(q.id); if (i >= 0) p.pending.splice(i, 1);
      p.stats.techs++; this._mods(p); this._rescaleBuildings(p); if (TECHS[q.id].upgrade) this._upgradeLine(p, TECHS[q.id].upgrade); this._rescaleUnits(p);
      this.events.emit('researched', { owner: b.owner, tech: q.id });
      if (b.owner === this.me) this.events.emit('notify', { text: tr('{0} araştırıldı', tr(TECHS[q.id].name)), type: 'good' });
    } else if (q.kind === 'age') {
      b.queue.shift(); p.age = Math.min(4, q.id); p.ageProgress = 0; p.ageAt = this.time; this._rescaleBuildings(p); this._bFogVer++;
      this.events.emit('ageUp', { owner: b.owner, age: p.age });
      if (b.owner === this.me) { const cnt = o => Object.values(o).filter(x => x.age === p.age && x.id !== 'house').length, nb = cnt(BUILDINGS), nu = cnt(UNITS), nt = cnt(TECHS);
        this.events.emit('notify', { text: tr('Yeni çağ: {0} bina, {1} birlik ve {2} teknoloji açıldı. Tüm binaların güçlendi!', nb, nu, nt), type: 'good' }); }
      const mine = b.owner === this.me, ally = !mine && this.isAlly(b.owner, this.me), spec = !!(this.players[this.me] && this.players[this.me].spectator);
      this.events.emit('notify', { text: mine ? tr('{0} başladı!', tr(AGES[p.age].name)) : spec ? tr('{0} {1} seviyesine ulaştı', p.name, tr(AGES[p.age].name)) : tr(ally ? 'Bir müttefik {0} seviyesine ulaştı' : 'Bir rakip {0} seviyesine ulaştı', tr(AGES[p.age].name)), type: mine || ally ? 'good' : spec ? 'info' : 'warn' });
    }
  }

  // ---------- main update ----------
  update(dt) {
    if (this.over && !this.spectate) return; // spectate (single player only): keep simulating after the end so the map can be watched
    if (!(dt > 0)) return; if (dt > 0.1) dt = 0.1;
    if (!this._inSim) return this._sim(() => this.update(dt));
    const pt = this.cfg.peaceTime || 0;
    const wasPeace = pt > 0 && this.time < pt * 60;
    this.tick++;
    this.time += dt; this._pn = 0; this._pnS = 0; this._fpn = 0;
    if (wasPeace && this.time >= pt * 60) {
      this.events.emit('peaceEnded', { time: this.time });
      this.events.emit('notify', { text: tr('⚔ Barış süresi sona erdi! Artık saldırılabilir.'), type: 'warn' });
    }
    // developer mode (single player, the owner's account only; see ui _menuSetup): whole map visible, resources never run out
    if (this.cfg.dev) { this.reveal = true; const p = this.players[this.me]; if (p) for (const k in p.res) if (p.res[k] < 50000) p.res[k] = 99999; }
    if (this.time >= (this._expT || 0)) { this._expT = this.time + 0.7; for (const u of this.units) if (u.explore && !u.dead && !u.order && this.time >= (u.exploreT || 0)) this._exploreStep(u); }
    const hc = this._hc, cells = this._cells, dirty = this._dirtyCells, units = this.units;
    for (let i = 0; i < dirty.length; i++) cells[dirty[i]].length = 0;
    dirty.length = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i]; if (u.dead || u.aboard || u.garrisoned) continue;
      const ci = Math.min(hc - 1, (u.z / CELL) | 0) * hc + Math.min(hc - 1, (u.x / CELL) | 0);
      const cell = cells[ci];
      if (cell.length === 0) dirty.push(ci);
      cell.push(u);
    }
    for (let i = 0; i < units.length; i++) { const u = units[i]; if (u.dead || u.aboard || u.garrisoned) continue; if (u.naval || (u.order && u.order.type === 'board')) this._navUpdateUnit(u, dt); else this._updateUnit(u, dt); }
    // fine separation grid (1x1 cells, counting sort over the occupied cells only): land units, in unit order per cell
    const sepN = this.map.size;
    if (!this._sepS || this._sepS.length !== sepN * sepN) { this._sepS = new Int32Array(sepN * sepN); this._sepE = new Int32Array(sepN * sepN); this._sepC = new Int32Array(sepN * sepN); this._sepD = []; }
    const sepS = this._sepS, sepE = this._sepE, sepC = this._sepC, sepD = this._sepD;
    for (let i = 0; i < sepD.length; i++) { const c = sepD[i]; sepS[c] = 0; sepE[c] = 0; sepC[c] = 0; }
    sepD.length = 0;
    let sepTot = 0;
    for (let i = 0; i < units.length; i++) {
      const e = units[i]; if (e.dead || e.aboard || e.garrisoned || e.naval) continue;
      const c = Math.min(sepN - 1, Math.max(0, e.z | 0)) * sepN + Math.min(sepN - 1, Math.max(0, e.x | 0));
      if (sepC[c]++ === 0) sepD.push(c);
      sepTot++;
    }
    let acc = 0;
    for (let i = 0; i < sepD.length; i++) { const c = sepD[i]; sepS[c] = acc; acc += sepC[c]; sepE[c] = acc; sepC[c] = sepS[c]; }
    if (!this._sepList || this._sepList.length < sepTot) { this._sepList = new Array(sepTot * 2 + 64); this._sepRad = new Float64Array(sepTot * 2 + 64); }
    const sepList = this._sepList, sepRad = this._sepRad;
    for (let i = 0; i < units.length; i++) {
      const e = units[i]; if (e.dead || e.aboard || e.garrisoned || e.naval) continue;
      const k = sepC[Math.min(sepN - 1, Math.max(0, e.z | 0)) * sepN + Math.min(sepN - 1, Math.max(0, e.x | 0))]++;
      sepList[k] = e; sepRad[k] = SEP_R[UNITS[e.type].cls] || SEP_R.other;
    }
    // ship separation: the same coarse cells in the same order, ships only (the land units in them are skipped
    // up front instead of one by one; same result, bit-identical)
    const shN = hc * hc;
    if (!this._shS || this._shS.length !== shN) { this._shS = new Int32Array(shN); this._shE = new Int32Array(shN); this._shList = []; }
    const shS = this._shS, shE = this._shE, shList = this._shList; shList.length = 0;
    for (let c = 0; c < shN; c++) { const cell = cells[c]; shS[c] = shList.length; for (let k = 0; k < cell.length; k++) { const e = cell[k]; if (e.naval) shList.push(e); } shE[c] = shList.length; }
    // separation for idle units. Each unit has a body radius (SEP_R by class): two units are pushed apart when they
    // are closer than the sum, so cannons and catapults no longer sit inside each other (2026-11-17 playtest: "the
    // cannons clump up and lock together"); siege engines are also spread while they fire (they stand still then).
    for (let i = 0; i < units.length; i++) {
      const u = units[i]; if (u.dead || u.train || u.aboard || u.garrisoned) continue;
      if (u.naval) {
        // ship separation on water matching 3x drawn hulls (SEA_K) so ships do not overlap while sailing, fighting, fishing or idle
        const ru = SHIP_SEP[u.type] || 1.7;
        const mv = !!u.order && u.state === 'move', gath = !!u.order && u.state === 'gather';
        const r = ru + 2.1 + 0.2, ux = u.x, uz = u.z;
        let px = 0, pz = 0;
        const c0 = Math.max(0, ((ux - r) / CELL) | 0), c1 = Math.min(hc - 1, ((ux + r) / CELL) | 0);
        const r0 = Math.max(0, ((uz - r) / CELL) | 0), r1 = Math.min(hc - 1, ((uz + r) / CELL) | 0);
        for (let cj = r0; cj <= r1; cj++) {
          const row = cj * hc;
          for (let ci = c0; ci <= c1; ci++) {
            const a1 = shE[row + ci];
            for (let k = shS[row + ci]; k < a1; k++) {
              const e = shList[k];
              if (e === u || e.dead) continue;
              const re = SHIP_SEP[e.type] || 1.7;
              const sr = gath ? Math.min(1.8, (ru + re) * 0.7) : mv ? (ru + re) * 0.75 : (ru + re);
              let dx = ux - e.x, dz = uz - e.z;
              if (dx >= sr || dx <= -sr || dz >= sr || dz <= -sr) continue;
              const d = dhypot(dx, dz);
              if (d < sr) {
                const w = Math.min(1.5, (sr - d) / sr * 2.2 + 0.35);
                if (d < 0.01) { const a = u.id * 2.39996; px += dcos(a) * w; pz += dsin(a) * w; }
                else { px += (dx / d) * w; pz += (dz / d) * w; }
              }
            }
          }
        }
        if (px || pz) {
          const L = dhypot(px, pz), cap = mv ? this._speed(u) * 0.5 : 2.8, sp = Math.min(cap, L * 2.4);
          const N = this.map.size, D = this._navCoastDist();
          const nx = Math.min(N - 0.5, Math.max(0.5, ux + (px / L) * sp * dt)), nz = Math.min(N - 0.5, Math.max(0.5, uz + (pz / L) * sp * dt));
          const cl = v => Math.min(N - 1, Math.max(0, v | 0));
          const oldD = D[cl(uz) * N + cl(ux)], newD = D[cl(nz) * N + cl(nx)];
          this._navMode = true;
          if (newD >= Math.min(2, oldD) && this._canStep(ux, uz, nx, nz, u.owner)) { u.x = nx; u.z = nz; }
          this._navMode = false;
        }
        continue;
      }
      const ru = SEP_R[UNITS[u.type].cls] || SEP_R.other;
      if (u.order && u.state !== 'move' && !(u.state === 'attack' && ru === SEP_R.siege)) continue;
      const mv = !!u.order && u.state === 'move';   // (a walking unit keeps the old small gap: a bigger push stalls slow siege)
      let px = 0, pz = 0;
      const r = mv ? 0.7 : ru + SEP_R.siege + 0.15;
      const ux = u.x, uz = u.z, fixedSr = mv ? (u.order ? 0.42 : 0.55) : 0;
      // (perf 2026-12-11) a fine 1x1 grid of the land units, built once per tick below: a unit only looks at the bodies
      // within reach instead of every unit of the 4x4 cells (4000-unit battles spent half the tick here)
      const fN = sepN, fc0 = Math.max(0, (ux - r) | 0), fc1 = Math.min(fN - 1, (ux + r) | 0);
      const fr0 = Math.max(0, (uz - r) | 0), fr1 = Math.min(fN - 1, (uz + r) | 0);
      for (let cj = fr0; cj <= fr1; cj++) {
        const row = cj * fN;
        for (let ci = fc0; ci <= fc1; ci++) {
          const a0 = sepS[row + ci], a1 = sepE[row + ci];
          for (let k = a0; k < a1; k++) {
            const e = sepList[k];
            if (e === u || e.dead) continue;
            let dx = ux - e.x, dz = uz - e.z;
            const sr = fixedSr || (ru + sepRad[k]);
            if (dx >= sr || dx <= -sr || dz >= sr || dz <= -sr) continue;
            const d = dhypot(dx, dz);
            if (d < sr) { if (d < 0.01) { const a = u.id * 2.39996; dx = dcos(a); dz = dsin(a); px += dx; pz += dz; } else { px += dx / d; pz += dz / d; } }
          }
        }
      }
      // a walking unit is nudged at most at half its own speed, whatever the crowd (2026-11-17: four cannons at a ford
      // pushed each other back as fast as they walk and never got through)
      if (mv && (px || pz)) { const L = dhypot(px, pz), c = Math.min(1.2, this._speed(u) * 0.5) / Math.max(1, L) / 1.2; px *= c; pz *= c; }
      if (px || pz) { const nx = u.x + px * dt * 1.2, nz = u.z + pz * dt * 1.2; if (this._canStep(u.x, u.z, nx, nz, u.owner)) { u.x = nx; u.z = nz; } }
    }
    const bs = this.buildings; for (let i = bs.length - 1; i >= 0; i--) { const b = bs[i]; if (b && !b.dead) this._updateBuilding(b, dt); }
    // healers: one pulse a second for all of them (see _healTick)
    this._healT = (this._healT || 0) + dt; if (this._healT >= 1) { this._healT -= 1; this._healTick(); }
    // projectiles
    const pr = this.projectiles;
    for (let i = pr.length - 1; i >= 0; i--) {
      const p = pr[i]; p.t += dt; const t = this.entities.get(p.targetId);
      if (t && !t.dead && !t.garrisoned && !t.aboard) { p.tx = t.x; p.tz = t.z; }
      const f = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * f; p.z = p.sz + (p.tz - p.sz) * f; p.y = p.sy + (p.ty - p.sy) * f + (p.type === 'arrow' ? 4 * f * (1 - f) : dsin(f * Math.PI)) * p.arc;   // (arrows: a true parabola)
      if (f >= 1) {
        pr.splice(i, 1); const src = this.entities.get(p.srcId) || { owner: p.owner, dead: true, kind: 'unit', id: 0 };
        if (t && !t.dead && !t.garrisoned && !t.aboard) this._applyDamage(t, p.dmg, src, p.type);
        else this.events.emit('hit', { target: null, x: p.tx, y: p.ty, z: p.tz, dmg: 0, proj: p.type });
        if (p.spl) { const R = p.spl, hit = []; this._near(p.tx, p.tz, R, e => { if (!e.dead && e !== t && (this.isEnemy(p.owner, e.owner) || (e.live && e.foe === p.srcId)) && dhypot(e.x - p.tx, e.z - p.tz) < R) hit.push(e); }); for (const e of hit) this._applyDamage(e, Math.max(1, Math.round(p.dmg * 0.5)), src, p.type); }
        if (p.type === 'stone' || p.type === 'cannonball') { const hit = []; this._near(p.tx, p.tz, 1.6, e => { if (!e.dead && this.isEnemy(p.owner, e.owner) && e !== t && dhypot(e.x - p.tx, e.z - p.tz) < 1.6) hit.push(e); }); for (const e of hit) this._applyDamage(e, Math.max(1, Math.round(p.dmg * 0.4)), src, p.type); }
      }
    }
    // deer wander
    this._angry.length = 0;
    for (const d of this.deer) {
      if (d.hunted || d.dead || d.alive === false) continue;   // (a carcass stays put)
      if (d.live && this._predTick(d, dt)) continue;
      // flee briefly from an approaching hunter (once per 9 s so it can still be caught)
      if (!(this.time < d.fleeCd)) {
        let hx = 0, hz = 0, hit = false;
        this._near(d.x, d.z, 3.5, e => { if (hit || e.dead || !e.order || e.order.type !== 'gather' || e.order.targetId !== d.id) return; if (sq(e.x - d.x) + sq(e.z - d.z) < 12.25) { hit = true; hx = e.x; hz = e.z; } });
        if (hit) {
          d.fleeCd = this.time + 9; d.fleeT = this.time + 1.6; d.wt = this.time + 4;
          const ax = d.x - hx, az = d.z - hz, al = dhypot(ax, az) || 1, nx = d.x + ax / al * 4, nz = d.z + az / al * 4;
          if (this.map.isWalkable(nx | 0, nz | 0) && this.map.tiles[(nz | 0) * this.map.size + (nx | 0)] !== 3 && this._los(d.x, d.z, nx, nz, -1)) { d.wx = nx; d.wz = nz; } else d.fleeT = 0;
        }
      }
      if (this.time >= d.wt) { d.wt = this.time + 3 + this.rand() * 6; const nx = d.x + (this.rand() * 2 - 1) * 2.5, nz = d.z + (this.rand() * 2 - 1) * 2.5; if (this.map.isWalkable(nx | 0, nz | 0) && this.map.tiles[(nz | 0) * this.map.size + (nx | 0)] !== 3) { d.wx = nx; d.wz = nz; } }
      const dx = d.wx - d.x, dz = d.wz - d.z, L = dhypot(dx, dz);
      if (L > 0.05) { const s = Math.min(L, (this.time < d.fleeT ? 2.2 : 0.6) * dt); d.x += dx / L * s; d.z += dz / L * s; d.rot = datan2(dx, dz); }
    }
    try { this._navTick(dt); } catch (err) { if (!this._navErr) { this._navErr = true; console.error('naval tick', err); } }
    // remove corpses
    let anyDead = false;
    for (let i = 0; i < units.length; i++) { const u = units[i]; if (u.dead && this.time - u.deathTime > 4) { anyDead = true; this.entities.delete(u.id); u._rm = true; this.events.emit('remove', { e: u }); } }
    if (anyDead) this.units = units.filter(u => !u._rm);
    // banks: +1 gold per 3 s each (max 3 count), boosted by finance techs
    this._bankT = (this._bankT || 0) + dt;
    if (this._bankT >= 3) { this._bankT -= 3; for (const p of this.players) { if (p.defeated) continue; let n = 0; for (const b of this.buildings) if (b.owner === p.id && b.type === 'bank' && b.done) n++; if (!n) continue; p.bankAcc = (p.bankAcc || 0) + Math.min(3, n) * (1 + p.mods.bank) * this.eco(); const gd = p.bankAcc | 0; if (gd > 0) { p.bankAcc -= gd; this._credit(p, 'gold', gd); } } }
    this._fogT -= dt; if (this._fogT <= 0) { this._fogT = 0.25; this._updateFog(); }
    for (const ai of this.ais) { if (this.players[ai.playerId !== undefined ? ai.playerId : -1] && this.players[ai.playerId].defeated) continue; try { ai.update(dt); } catch (err) { if (!this._aiErr) { this._aiErr = true; console.error('AI update', err); } } }
    try { this._railUpdate(dt); } catch (err) { if (!this._railErr) { this._railErr = true; console.error('Rail update', err); } }
    try { this.quests.update(dt); } catch (err) { if (!this._qErr) { this._qErr = true; console.error('Quest update', err); } }
    this._winT -= dt; if (this._winT <= 0) { this._winT = 1; this._checkWin(); histTick(this); }
  }
  // per-team vision grids (0 unexplored, 1 explored, 2 visible) live in the sim (this._tv, fixed cadence);
  // this.fog is only a COPY of the local player's team grid for the view (shared vision with allies)
  // dark map: the ground under each starting town center (its footprint only) starts explored for every team, so
  // the known town center (see _generate: b.known) does not stand on black
  _knownStarts(g) {
    // (round the town centre's middle: an odd-sized one, 9x9 since 2026-11-20, stands half a tile off the start point)
    const N = this.map.size, h = BUILDINGS.towncenter.size / 2, r = h - 0.25, mid = v => Math.round(v - h) + h;
    for (const q of this.players) if (!q.spectator && q.startX != null) forDisc(N, mid(q.startX), mid(q.startZ), r, (a, b) => { for (let i = a; i < b; i++) if (!g[i]) g[i] = 1; });
  }
  _updateFog() {
    const N = this.map.size, NN = N * N, fog = this.fog;
    if (!this._tv) this._tv = new Map();
    const tv = this._tv;
    for (const p of this.players) if (!p.spectator && !tv.has(p.team)) { const g = new Uint8Array(NN); if (this.cfg.fog === 'explored') g.fill(1); else this._knownStarts(g); if (this._fogSeed && p.team === this.teamOf(this.me)) g.set(this._fogSeed); tv.set(p.team, g); this._bFogVer++; }
    this._fogSeed = null;
    for (const g of tv.values()) {
      if ((g.length & 3) === 0 && (g.byteOffset & 3) === 0) {
        const g32 = g._u32 || (g._u32 = new Uint32Array(g.buffer, g.byteOffset, g.length >> 2));
        for (let w = 0, wn = g32.length; w < wn; w++) {
          const v = g32[w];
          if (v & 0x02020202) { const m = (v & 0x02020202) & (~v << 1); if (m) g32[w] = v ^ (m | (m >>> 1)); }
        }
      } else {
        for (let i = 0; i < g.length; i++) if (g[i] === 2) g[i] = 1;
      }
    }
    // units: stamp discs inline (no per-unit closure)
    const units = this.units;
    for (let ui = 0; ui < units.length; ui++) {
      const u = units[ui]; if (u.dead || u.garrisoned || !(u.owner >= 0)) continue;
      const gr = tv.get(this.teamOf(u.owner)); if (!gr) continue;
      const r = unitLos(u.type, this.players[u.owner]), r2 = r * r, ux = u.x, uz = u.z;
      const z0 = Math.max(0, Math.ceil(uz - 0.5 - r)), z1 = Math.min(N - 1, Math.floor(uz - 0.5 + r));
      for (let tz = z0; tz <= z1; tz++) {
        const dz = tz + 0.5 - uz, h2 = r2 - dz * dz; if (h2 < 0) continue;
        const h = Math.sqrt(h2), a = Math.max(0, Math.ceil(ux - 0.5 - h)), b = Math.min(N - 1, Math.floor(ux - 0.5 + h));
        if (a <= b) gr.fill(2, tz * N + a, tz * N + b + 1);
      }
    }
    // finished buildings: cache merged per-team row spans until a building finishes/dies or an age/blos mod changes
    const bs = this.buildings, ps = this.players;
    let bDone = 0;
    for (let i = 0; i < bs.length; i++) if (bs[i].done) bDone++;
    let pSig = '';
    for (let i = 0; i < ps.length; i++) pSig += ps[i].age + ',' + (ps[i].mods ? ps[i].mods.blos : 0) + ';';
    if (!this._tvBld || this._tvBldVer !== this._bFogVer || this._tvBldDone !== bDone || this._tvBldPSig !== pSig) {
      this._tvBldVer = this._bFogVer; this._tvBldDone = bDone; this._tvBldPSig = pSig;
      // (2026-12-01, lag with many buildings: one wall dying rebuilt every team's spans over the whole map. A team whose
      // finished buildings - position and sight, in array order - are what its spans were made from keeps them (they are
      // a function of exactly that list); the scratch grid is kept all-zero between uses so only the rows written are
      // read and cleared. Same spans as before.)
      const tb = this._tvBld || (this._tvBld = new Map()), tk = this._tvBldK || (this._tvBldK = new Map());
      const tmp = this._fogTmp && this._fogTmp.length === NN ? this._fogTmp : (this._fogTmp = new Uint8Array(NN));
      for (const team of tv.keys()) {
        let key = tk.get(team); if (!key) tk.set(team, key = []);
        let n = 0, same = tb.has(team);
        for (let bi = 0; bi < bs.length; bi++) {
          const b = bs[bi]; if (!(b.owner >= 0) || !b.done || this.teamOf(b.owner) !== team) continue;
          const r = buildingLos(b, ps[b.owner]);
          if (key[n] !== b.x || key[n + 1] !== b.z || key[n + 2] !== r) { same = false; key[n] = b.x; key[n + 1] = b.z; key[n + 2] = r; }
          n += 3;
        }
        if (key.length !== n) { same = false; key.length = n; }
        if (same) continue;
        let any = false, lo = NN, hi = 0;
        for (let ki = 0; ki < n; ki += 3) {
          const r = key[ki + 2], r2 = r * r, bx = key[ki], bz = key[ki + 1];
          const z0 = Math.max(0, Math.ceil(bz - 0.5 - r)), z1 = Math.min(N - 1, Math.floor(bz - 0.5 + r));
          for (let tz = z0; tz <= z1; tz++) {
            const dz = tz + 0.5 - bz, h2 = r2 - dz * dz; if (h2 < 0) continue;
            const h = Math.sqrt(h2), a = Math.max(0, Math.ceil(bx - 0.5 - h)), bb = Math.min(N - 1, Math.floor(bx - 0.5 + h));
            if (a <= bb) { const s0 = tz * N + a, s1 = tz * N + bb + 1; tmp.fill(1, s0, s1); any = true; if (s0 < lo) lo = s0; if (s1 > hi) hi = s1; }
          }
        }
        if (!any) { tb.set(team, null); continue; }
        const spans = [];
        let i = lo;
        while (i < hi) {
          if (!tmp[i]) { i++; continue; }
          const s = i;
          while (i < NN && tmp[i]) i++;
          spans.push(s, i);
        }
        tmp.fill(0, lo, hi);
        tb.set(team, Int32Array.from(spans));
      }
    }
    for (const [team, gr] of tv) {
      const sp = this._tvBld.get(team);
      if (sp) for (let i = 0; i < sp.length; i += 2) gr.fill(2, sp[i], sp[i + 1]);
    }
    // explored map: a building is shown to a team only once it has been in that team's sight (bit per team in b.sv)
    if (this.cfg.fog === 'explored') for (const b of bs) {
      if (b.dead) continue; const i = Math.min(N - 1, Math.max(0, b.z | 0)) * N + Math.min(N - 1, Math.max(0, b.x | 0));
      for (const [team, g] of tv) if (g[i] === 2) b.sv = (b.sv | 0) | (1 << (team & 31));
    }
    const meP = this.players[this.me];
    const mine = tv.get(this.teamOf(this.me));
    let f32 = this._fog32;
    if (!f32 || f32.buffer !== fog.buffer || f32.length !== (NN >> 2)) {
      f32 = (fog.byteOffset & 3) === 0 ? new Uint32Array(fog.buffer, fog.byteOffset, NN >> 2) : null;
      this._fog32 = f32;
    }
    let changed = false;
    if (this.reveal || (meP && meP.spectator)) {   // view only: spectators (lobby, defeated or finished) see everything live
      if (f32) {
        for (let w = 0, wn = f32.length; w < wn; w++) if (f32[w] !== 0x02020202) { f32[w] = 0x02020202; changed = true; }
        for (let i = f32.length << 2; i < NN; i++) if (fog[i] !== 2) { fog[i] = 2; changed = true; }
      } else {
        for (let i = 0; i < NN; i++) if (fog[i] !== 2) { fog[i] = 2; changed = true; }
      }
    } else if (mine) {
      let m32 = null;
      if (f32 && (mine.byteOffset & 3) === 0 && mine.length === NN) {
        if (mine !== this._mineRef) { this._mineRef = mine; this._mine32 = new Uint32Array(mine.buffer, mine.byteOffset, NN >> 2); }
        m32 = this._mine32;
      }
      if (m32) {
        for (let w = 0, wn = f32.length; w < wn; w++) { const v = m32[w]; if (f32[w] !== v) { f32[w] = v; changed = true; } }
        for (let i = f32.length << 2; i < NN; i++) { const v = mine[i]; if (fog[i] !== v) { fog[i] = v; changed = true; } }
      } else {
        for (let i = 0; i < NN; i++) { const v = mine[i]; if (fog[i] !== v) { fog[i] = v; changed = true; } }
      }
    }
    if (changed || this.fogVersion === 0) this.fogVersion++;
  }
  // how many of a player's buildings that train units still stand (started foundations count)
  prodLeft(pid) {
    let n = 0;
    for (const b of this.buildings) if (b.owner === pid && !b.dead && PROD_B.has(b.type) && (b.done || b.progress > 0)) n++;
    return n;
  }
  _checkWin() {
    if (this.cfg.sandbox || this.cfg.tutorial) return;   // (the tutorial ends the match itself)
    if (this.players.filter(p => !p.spectator).length < 2) return;
    const myTeam = this.teamOf(this.me), meSpec = !!(this.players[this.me] && this.players[this.me].spectator);
    for (const p of this.players) {
      if (p.defeated || p.spectator) continue;
      // (owner 2026-11-20) a player is out when every building that trains units is gone - town centers, barracks,
      // archery ranges, stables, siege workshops, factories, docks; a foundation counts once work on it has started.
      // Units left over do not keep a player in: a villager or a scout hidden somewhere no longer stops the match.
      const prod = this.prodLeft(p.id);
      if (p.id === this.me && prod === 1 && (p.prodLeft | 0) > 1) this.events.emit('notify', { text: tr('Birim üreten son binan kaldı! O da yıkılırsa yenilirsin.'), type: 'warn' });
      p.prodLeft = prod;
      // (owner 2026-11-29, back to the 2026-11-20 rule) no villager exception: a hidden villager must not stall the match
      // a disconnected human is defeated after LEFT_DEFEAT_S sim seconds so a leaver cannot stall victory or rank credit
      const leftOut = !p.isAI && !!p.left && !p.idle && p.leftT != null && this.time - p.leftT >= LEFT_DEFEAT_S;
      if (!prod || leftOut) {
        p.defeated = true;
        if (p.id !== this.me) {
          if (leftOut && prod) this.events.emit('notify', { text: tr('{0} oyundan ayrıldığı için yenik sayıldı.', p.name), type: meSpec ? 'info' : this.isAlly(p.id, this.me) ? 'warn' : 'good' });
          else this.events.emit('notify', meSpec ? { text: tr('{0} uygarlığı yıkıldı!', p.name), type: 'info' } : this.isAlly(p.id, this.me) ? { text: tr('Bir müttefik uygarlık yıkıldı!'), type: 'warn' } : { text: tr('Bir rakip uygarlık yıkıldı!'), type: 'good' });
        }
        if (p.id === this.me) this.reveal = true;
        this.events.emit('playerDefeated', { id: p.id, team: p.team, left: !!p.left });
      }
    }
    // a team is out when none of its players has a building that trains units; the match ends when one team remains
    if (!this.over) {
      const alive = new Set(); for (const p of this.players) if (!p.defeated && !p.spectator) alive.add(p.team);
      if (alive.size <= 1) { const winnerTeam = alive.size ? [...alive][0] : -1; this.over = { won: myTeam >= 0 && winnerTeam === myTeam, winnerTeam }; }
      else if (!this.mp && this.players.every(p => p.isAI || p.defeated || p.spectator)) this.over = { won: false, winnerTeam: -1 }; // single player: the human lost
    }
    if (this.over && !this._overSent) { this._overSent = true; this.reveal = true; this._updateFog(); this.events.emit('gameOver', { won: this.over.won, winnerTeam: this.over.winnerTeam }); }
  }

  // ---------- pasture (Ağıl) ----------
  _warnPastureFull(owner, t, redirected = null) {
    if (owner !== this.me || this.time - (this._pasMsgT != null ? this._pasMsgT : -99) <= 6) return;
    this._pasMsgT = this.time;
    if (redirected) {
      this.events.emit('notify', { text: tr('Bu ağıl dolu (en fazla {0} işçi): köylüler yakındaki başka bir ağıla gidiyor.', 6), type: 'info', x: redirected.x, z: redirected.z });
    } else {
      this.events.emit('notify', { text: tr('Bu ağıl dolu: bir ağılda en fazla {0} köylü çalışabilir. Yeni bir ağıl kur.', 6), type: 'warn', x: t.x, z: t.z });
    }
  }
  _pasCmd(us, t, queue = false) {
    if (!t.done || queue) {
      for (const u of us) { if (u.owner !== t.owner) continue; this._setOrder(u, t.done ? { type: 'gather', targetId: t.id, res: 'food', rt: 'pasture', x: t.x, z: t.z, acc: 0, tick: 0, dep: 0 } : { type: 'build', targetId: t.id }, queue); }
      return true;
    }
    const ownUs = us.filter(u => u.owner === t.owner);
    if (!ownUs.length) return false;
    const inBatch = new Set(ownUs.map(u => u.id));
    const baseLoad = (bid) => {
      let n = 0;
      for (const w of this.units) if (!w.dead && w.owner === t.owner && !inBatch.has(w.id) && w.order && w.order.type === 'gather' && w.order.targetId === bid) n++;
      return n;
    };
    const counts = new Map([[t.id, baseLoad(t.id)]]);
    const getLoad = (bid) => { let c = counts.get(bid); if (c === undefined) { c = baseLoad(bid); counts.set(bid, c); } return c; };
    const findAlt = () => {
      let best = null, bd = 16;
      for (const o of this.buildings) {
        if (o === t || o.dead || !o.done || o.owner !== t.owner || o.type !== 'pasture') continue;
        if (getLoad(o.id) >= 6) continue;
        const d = dhypot(o.x - t.x, o.z - t.z);
        if (d <= bd) { bd = d; best = o; }
      }
      return best;
    };
    const onT = [], rest = [];
    for (const u of ownUs) (u.order && u.order.type === 'gather' && u.order.targetId === t.id ? onT : rest).push(u);
    let assigned = 0, redir = null, blocked = false;
    for (const u of onT.concat(rest)) {
      let dst = null;
      if (getLoad(t.id) < 6) dst = t;
      else {
        dst = findAlt();
        if (dst && !redir) redir = dst;
      }
      if (!dst) { blocked = true; continue; }
      counts.set(dst.id, getLoad(dst.id) + 1);
      this._setOrder(u, { type: 'gather', targetId: dst.id, res: 'food', rt: 'pasture', x: dst.x, z: dst.z, acc: 0, tick: 0, dep: 0 }, false);
      assigned++;
    }
    if (blocked) this._warnPastureFull(t.owner, t, null);
    else if (redir) this._warnPastureFull(t.owner, t, redir);
    return assigned > 0;
  }
  // up to 6 herders work INSIDE the pen; steady food, diminishing returns, yield scales with sheep (3..8)
  // view-only warning when more than FARM_SLOTS villagers are sent to one farm (like the mine cap warning)
  _warnFarmFull(owner, t) {
    if (owner !== this.me || this.time - (this._farmMsgT != null ? this._farmMsgT : -99) <= 6) return;
    this._farmMsgT = this.time;
    this.events.emit('notify', { text: tr('Bu tarla dolu: bir tarlada en fazla {0} köylü çalışabilir. Yeni bir tarla kur.', FARM_SLOTS), type: 'warn', x: t.x, z: t.z });
  }
  // The big farm: 8 plots around the granary (FARM_CELLS, ring order), one farmer each. A farmer keeps his plot
  // (farm.w[slot] = unit id), tends it while it grows (green -> golden), harvests it when ripe and carries the
  // food to the granary in the middle. Each plot grows on its own.
  _plotFarm(u, o, dt, t, p, cap) {
    const f = t.farm, P = t.size / 3, half = t.size / 2;
    // from outside: the normal pathfinding up to the farm's edge; inside, the farmer walks freely (fields are open)
    if (Math.abs(u.x - t.x) > half + 0.3 || Math.abs(u.z - t.z) > half + 0.3) { if (!this._approach(u, t, dt, 1.0)) return; }
    let si = f.w.indexOf(u.id);
    if (si < 0) {
      for (let i = 0; i < FARM_SLOTS; i++) {
        const h = f.w[i] ? this.entities.get(f.w[i]) : null;
        if (!h || h.dead || !h.order || h.order.targetId !== t.id || h.order.rt !== 'farm') { si = i; break; }
      }
      if (si < 0) { this._warnFarmFull(u.owner, t); return this._next(u); }   // all 8 plots have a farmer
      f.w[si] = u.id;
    }
    t.nw++;
    const cell = FARM_CELLS[si], cx = t.x + (cell[0] - 1) * P, cz = t.z + (cell[1] - 1) * P;
    const walk = (x, z) => {
      const dx = x - u.x, dz = z - u.z, d = dhypot(dx, dz);
      if (d <= 0.25) return true;
      const st = Math.min(d, 1.6 * dt); u.x += dx / d * st; u.z += dz / d * st; u.rot = datan2(dx, dz); u.anim = 'walk'; u.state = 'gather';
      return false;
    };
    // a full load goes to the granary (its door side facing the plot)
    if (o.haul) {
      const ax = cx - t.x, az = cz - t.z, al = dhypot(ax, az) || 1;
      if (!walk(t.x + ax / al * 1.7, t.z + az / al * 1.7)) return;
      const n = u.carry && u.carry.type === 'food' ? Math.floor(u.carry.amount) : 0;
      if (n > 0) { this._credit(p, 'food', n); this.events.emit('deposit', { unit: u, owner: u.owner, res: 'food', amount: n }); }
      u.carry = null; o.haul = false;
      return;
    }
    // tend the own plot: fixed work spots along the furrows (they run along z); he hoes on one spot for a few
    // seconds facing along the row, then walks slowly to the next. (The old drifting target flicked him between
    // the walk and the hoe pose about 3 times a second.)
    const slot = Math.floor((this.time + si * 2.3) / FARM_SPOT_S), k = slot % 6;
    const row = (k % 3) - 1, back = k >= 3 ? 1 : -1;
    const tx = cx + row * P * 0.26, tz = cz + back * P * 0.22;
    const dx = tx - u.x, dz = tz - u.z, d = dhypot(dx, dz);
    if (d > 0.05) {
      const st = Math.min(d, (d > 1.5 ? 1.6 : 0.7) * dt);   // a slow stroll between spots, a normal walk from afar
      u.x += dx / d * st; u.z += dz / d * st; u.rot = datan2(dx, dz); u.anim = 'walk'; u.state = 'gather';
      if (d > 1.5) return;   // (still on his way to the plot: nothing grows yet)
    } else { u.state = 'gather'; u.anim = 'farm'; u.rot = back > 0 ? 0 : Math.PI; }
    // (stepping along the rows is part of the work: the plot grows and is harvested the whole time he is on it)
    const pl = f.plots[si], prev = pl.s;
    pl.g += dt / 30; if (pl.g >= 1) pl.g -= 1;
    const g = pl.g; pl.s = g < 0.15 ? 1 : g < 0.3 ? 2 : g < 0.6 ? 3 : g < 0.7 ? 4 : 5;
    if (pl.s !== prev) this.events.emit('farmStage', { e: t, plot: si });
    if (pl.s === 5) {
      o.acc += dt * FARM_RATE * (1 + p.mods.farm) * this.eco();   // (no mill bonus since 2026-11-14)
      if (o.acc >= 1) {
        const n = o.acc | 0; o.acc -= n;
        if (!u.carry || u.carry.type !== 'food') u.carry = { type: 'food', amount: 0 };
        u.carry.amount += n;
        if (u.carry.amount >= cap) o.haul = true;
      }
    }
    o.tick += dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('gatherTick', { unit: u, res: 'food' }); }
  }
  _pasGather(u, o, dt, t, p) {
    if (!t || t.dead || t.type !== 'pasture') return this._next(u);
    if (!t.done) { u.order = { type: 'build', targetId: t.id }; return; }
    if (!t.pasture) t.pasture = { sheep: 3, g: 0 };
    if (!this._approach(u, t, dt, 1.0)) return;
    t.nw++;
    if (t.nw > 6) {
      let best = null, bd = 16;
      for (const o2 of this.buildings) {
        if (o2 === t || o2.dead || !o2.done || o2.owner !== u.owner || o2.type !== 'pasture') continue;
        if (this._resWorkers(o2.id, u.owner) >= 6) continue;
        const d = dhypot(o2.x - t.x, o2.z - t.z);
        if (d <= bd) { bd = d; best = o2; }
      }
      if (best) {
        o.targetId = best.id; u.targetId = best.id; o.x = best.x; o.z = best.z; u.path = null; u.pk = null;
        this._warnPastureFull(u.owner, t, best);
        return;
      }
      this._warnPastureFull(u.owner, t, null);
      return this._next(u);
    }
    const si = t.nw - 1, FO = [-0.9, -0.9, 0.9, 0.9, 0.9, -0.9, -0.9, 0.9, 0, -0.9, 0, 0.9];
    const k = Math.max(1, (t.size - 3) / 3);   // (the herders spread with the pen: as before in a 6x6 one, 2x in the 9x9 of 2026-11-20)
    const sx = t.x + FO[si * 2] * k + dsin(this.time * 0.12 + si * 2.1) * 0.3, sz = t.z + FO[si * 2 + 1] * k + dcos(this.time * 0.1 + si * 1.7) * 0.3;
    const fdx = sx - u.x, fdz = sz - u.z, fd = dhypot(fdx, fdz);
    u.state = 'gather';
    if (fd > 0.25) { const st = Math.min(fd, 1.6 * dt); u.x += fdx / fd * st; u.z += fdz / fd * st; u.rot = datan2(fdx, fdz); u.anim = 'walk'; return; }
    if (fd > 0.01) { const st = Math.min(fd, 0.3 * dt); u.x += fdx / fd * st; u.z += fdz / fd * st; }
    u.anim = 'farm'; u.rot = si * 1.3 + dsin(this.time * 0.2 + si) * 0.6;
    const ps = t.pasture;
    const c = [1, 0.7, 0.5, 0.4, 0.3, 0.25][si];
    // base 0.5 food/s at 5 sheep: 2 herders ~= a 2-farmer farm on average, but steady. (2026-11-20, owner: the pasture
    // has its own tech line; the farm's techs no longer count here.) All pasture techs of an age >= the old pasture with
    // Seçici Islah + every farm tech of that age: age 1 1.85 (was 1.85), 2 2.10 (2.00), 3 2.35 (2.00), 4 2.60 (2.00).
    o.acc += dt * c * 0.5 * (ps.sheep / 5) * (1 + (p.mods.pasture || 0)) * this.eco();
    if (o.acc >= 1) { const n = o.acc | 0; o.acc -= n; this._credit(p, 'food', n); o.dep = (o.dep || 0) + n; if (o.dep >= 5) { this.events.emit('deposit', { unit: u, owner: u.owner, res: 'food', amount: o.dep }); o.dep = 0; } }
    o.tick += dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('gatherTick', { unit: u, res: 'food' }); }
  }

  // ---------- railway (İstasyon + Ray + Tren) ----------
  // (owner 2026-12-03) railway is out of play for now: no new trains spawn and trains give no gold.
  // Standing stations/rails in old saves stay as plain buildings; any saved trains are removed cleanly.
  railPairs() { return []; }
  _railAdj(s) { const out = []; for (let i = 0; i < s.size; i++) { out.push([s.tx + i, s.tz - 1], [s.tx + i, s.tz + s.size]); out.push([s.tx - 1, s.tz + i], [s.tx + s.size, s.tz + i]); } return out; }
  _railRecalc() {
    this._railDirty = false; const N = this.map.size, pairs = [];
    const owners = new Set(); for (const b of this.buildings) if (b.type === 'station' && b.done && !b.dead) owners.add(b.owner);
    for (const ow of owners) {
      const rails = new Map(); for (const b of this.buildings) if (b.type === 'rail' && b.done && !b.dead && b.owner === ow) rails.set(b.tz * N + b.tx, b);
      const sts = this.buildings.filter(b => b.type === 'station' && b.done && !b.dead && b.owner === ow).sort((x, y) => x.id - y.id);
      const used = new Set();
      for (const s of sts) {
        if (used.has(s.id)) continue;
        // BFS over finished own rail tiles from the tiles adjacent to s
        const par = new Map(), qu = [];
        for (const [x, z] of this._railAdj(s)) { const k = z * N + x; if (rails.has(k) && !par.has(k)) { par.set(k, -1); qu.push(k); } }
        const goal = new Map(); for (const o of sts) if (o !== s && !used.has(o.id)) for (const [x, z] of this._railAdj(o)) goal.set(z * N + x, o);
        let hit = -1, hs = null;
        for (let qi = 0; qi < qu.length; qi++) {
          const k = qu[qi]; if (goal.has(k)) { hit = k; hs = goal.get(k); break; }
          const x = k % N, z = (k / N) | 0;
          for (const nk of [k - 1, k + 1, k - N, k + N]) { if ((nk === k - 1 && x === 0) || (nk === k + 1 && x === N - 1)) continue; if (rails.has(nk) && !par.has(nk)) { par.set(nk, k); qu.push(nk); } }
        }
        if (hit < 0) continue;
        const path = []; for (let k = hit; k !== -1; k = par.get(k)) path.push([k % N, (k / N) | 0]);
        path.reverse(); used.add(s.id); used.add(hs.id);
        pairs.push({ a: s.id, b: hs.id, owner: ow, path });
      }
    }
    const old = this._railP || []; this._railP = pairs;
    // reconcile trains: keep (and re-path) trains of surviving pairs, remove the rest
    const key = (a, b) => a + '-' + b, pk = new Map(pairs.map(q => [key(q.a, q.b), q]));
    for (const q of pairs) { const o = old.find(x => x.a === q.a && x.b === q.b); if (o) { q.deadT = o.deadT; q.trainId = o.trainId; } }
    for (const u of this.units.slice()) {
      if (!u.train || u.dead) continue;
      const q = pk.get(key(u.train.a, u.train.b));
      if (!q) { this._railRemove(u); continue; }
      const tr = u.train, samePath = tr.path.length === q.path.length && tr.path.every((t, i) => t[0] === q.path[i][0] && t[1] === q.path[i][1]);
      if (!samePath) { tr.path = q.path; tr.s = Math.min(Math.max(0, tr.s || 0), q.path.length - 1); tr.i = Math.round(tr.s); }
      q.trainId = u.id;
    }
  }
  _railRemove(u) {
    u.dead = true; u._rm = true; u.state = 'dead';
    this.entities.delete(u.id); this.units = this.units.filter(x => x !== u);
    this.events.emit('remove', { e: u });
  }
  _railSpawn(q) {
    const [tx, tz] = q.path[0], u = this._addUnit('train', q.owner, tx + 0.5, tz + 0.5);
    u.train = { a: q.a, b: q.b, path: q.path, i: 0, dir: 1, s: 0, wait: 2 };
    if (q.path.length > 1) u.rot = datan2(q.path[1][0] - tx, q.path[1][1] - tz);
    q.trainId = u.id; q.deadT = null; return u;
  }
  _railUpdate(dt) {
    // (owner 2026-12-03) railway disabled for now: drop any trains from old saves, spawn none, credit no gold.
    if (!this._railCleaned) {
      this._railCleaned = true;
      this._railP = [];
      this._railDirty = false;
      for (const u of this.units.slice()) if (u.train || u.type === 'train') this._railRemove(u);
    }
    return;
    /* kept so railway can return later:
    this._railT = (this._railT || 0) - dt;
    if (this._railT <= 0) { this._railT = 5; this._railDirty = true; } // periodic safety recheck
    if (this._railDirty !== false || !this._railP) this._railRecalc();
    for (const q of this._railP) {
      let u = q.trainId != null ? this.entities.get(q.trainId) : null;
      if (!u || u.dead || !u.train) {
        if (q.deadT == null) q.deadT = q.trainId != null ? this.time + 30 : this.time; // first spawn now, respawn 30 s after a kill
        if (this.time < q.deadT) continue;
        u = this._railSpawn(q);
      }
      const tr = u.train, P = tr.path, L = P.length - 1;
      if (tr.s == null) tr.s = tr.i || 0;
      if (tr.wait > 0) { tr.wait -= dt; u.state = 'idle'; u.anim = 'idle'; }
      else if (L > 0) {
        tr.s += tr.dir * 4.5 * dt; u.state = 'move'; u.anim = 'walk';
        let arrive = null;
        if (tr.s >= L) { tr.s = L; tr.dir = -1; tr.wait = 2; arrive = tr.b; }
        else if (tr.s <= 0) { tr.s = 0; tr.dir = 1; tr.wait = 2; arrive = tr.a; }
        if (arrive != null) {
          const p = this.players[u.owner], amount = Math.round((25 + P.length * 1.2) * (1 + ((p.mods && p.mods.rail) || 0)) * this.eco());
          this._credit(p, 'gold', amount);
          const st = this.entities.get(arrive);
          this.events.emit('deposit', { unit: u, owner: u.owner, res: 'gold', amount });
          this.events.emit('trainArrive', { e: u, station: st || null, amount });
        }
      } else tr.wait = 2;
      const i0 = Math.max(0, Math.min(L, Math.floor(tr.s))), i1 = Math.min(L, i0 + 1), f = tr.s - i0;
      tr.i = Math.round(tr.s);
      u.x = P[i0][0] + 0.5 + (P[i1][0] - P[i0][0]) * f; u.z = P[i0][1] + 0.5 + (P[i1][1] - P[i0][1]) * f;
      if (L > 0) { const a = Math.min(L - 1, i0), dx = (P[a + 1][0] - P[a][0]) * tr.dir, dz = (P[a + 1][1] - P[a][1]) * tr.dir; if (dx || dz) u.rot = datan2(dx, dz); }
    }
    */
  }

  // ---------- naval (ships live on water tiles 3/4; land units keep using fords) ----------
  _navPass(tx, tz) { const m = this.map, N = m.size; if (tx < 0 || tz < 0 || tx >= N || tz >= N) return false; const i = tz * N + tx; return this._navSailMask()[i] === 1 && m.blocked[i] === 0; }
  // sailable tiles: deep water always; shallow only next to deep water or inside a channel >= 2 wide (>= 5 water neighbours),
  // so ships never sit on 1-tile sandy fringes / narrow fords. Tiles never change after map gen, so this is cached per map.
  _navSailMask() {
    const m = this.map; if (this._navSailM && this._navSailMap === m) return this._navSailM;
    const N = m.size, T = m.tiles, s = new Uint8Array(N * N);
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const t = T[z * N + x]; if (t === 4) { s[z * N + x] = 1; continue; } if (t !== 3) continue;
      let w = 0, deep = false;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (!i && !j) continue; const ax = x + i, az = z + j; if (ax < 0 || az < 0 || ax >= N || az >= N) continue; const a = T[az * N + ax]; if (a === 4) deep = true; if (a === 3 || a === 4) w++; }
      if (deep || w >= 5) s[z * N + x] = 1;
    }
    this._navSailM = s; this._navSailMap = m; return s;
  }
  // cached 8-way distance (in tiles, 0 = land, 1 = shore water, capped at 5) from each tile to the nearest land tile
  _navCoastDist() {
    const m = this.map; if (this._navCoastD && this._navCoastMap === m) return this._navCoastD;
    const N = m.size, T = m.tiles, D = new Uint8Array(N * N).fill(5), q = new Int32Array(N * N);
    let h = 0, t = 0;
    for (let i = 0; i < N * N; i++) if (T[i] !== 3 && T[i] !== 4) { D[i] = 0; q[t++] = i; }
    while (h < t) {
      const c = q[h++], cd = D[c];
      if (cd >= 4) continue;
      const cx = c % N, cz = (c / N) | 0, nd = cd + 1;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const k = nz * N + nx; if (D[k] <= nd) continue;
        D[k] = nd; q[t++] = k;
      }
    }
    this._navCoastD = D; this._navCoastMap = m; return D;
  }
  // nearest sailable water spot to (x, z), preferring offshore tiles (D >= 3, then D >= 2) when (x, z) is on land or right against the beach
  _navOpenNear(x, z) {
    const N = this.map.size, D = this._navCoastDist(), cx = Math.floor(x), cz = Math.floor(z);
    if (this._navPass(cx, cz) && D[cz * N + cx] >= 2) return { x, z };
    for (const minD of [3, 2]) for (let r = 1; r < 16; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const nx = cx + i, nz = cz + j;
      if (this._navPass(nx, nz) && D[nz * N + nx] >= minD) return { x: nx + 0.5, z: nz + 0.5 };
    }
    return this._freeNear(x, z, 0);
  }
  // spawn spot for a ship from dock b: nearest free sailable tile OUTSIDE the footprint (prefers deep / open water),
  // plus a rally point 2-3 tiles further out along the dock -> spawn direction
  _navSpawn(b) {
    const N = this.map.size, T = this.map.tiles, D = this._navCoastDist(), x0 = b.tx, z0 = b.tz, x1 = b.tx + b.size - 1, z1 = b.tz + b.size - 1;
    const open = (tx, tz) => { let n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (this._navPass(tx + i, tz + j)) n++; return n; };
    // (player report 2026-11-25: ships appeared under the dock model, which is drawn ~3x its footprint) spawn clear of the
    // drawn dock, on the side of the rally flag when there is one
    const CLEAR = 5.5, ra = b.rally;
    let best = null, bs = 1e9;
    for (let pass = 0; pass < 2 && !best; pass++) for (let tz = z0 - 8; tz <= z1 + 8; tz++) for (let tx = x0 - 8; tx <= x1 + 8; tx++) {
      if (tx >= x0 && tx <= x1 && tz >= z0 && tz <= z1) continue;
      if (pass === 0 ? !this._navPass(tx, tz) : !(this._navWater(tx, tz) && this.map.blocked[tz * N + tx] === 0)) continue;
      const d = Math.max(x0 - tx, tx - x1, 0) + Math.max(z0 - tz, tz - z1, 0);
      const dc = dhypot(tx + 0.5 - b.x, tz + 0.5 - b.z);
      const cd = D[tz * N + tx];
      const sc = d * 0.6 + (dc < CLEAR ? (CLEAR - dc) * 4 : 0) + (cd < 3 ? (3 - cd) * 1.2 : 0) + (T[tz * N + tx] === 4 ? 0 : 1.5) - open(tx, tz) * 0.15 + (ra ? dhypot(tx + 0.5 - ra.x, tz + 0.5 - ra.z) * 0.25 : 0) + (this.units.some(u => u.naval && !u.dead && (u.x | 0) === tx && (u.z | 0) === tz) ? 1 : 0);
      if (sc < bs) { bs = sc; best = { tx, tz }; }
    }
    if (!best) { const f = this._freeNear(b.x, b.z, b.owner); return { x: f.x, z: f.z, rx: f.x, rz: f.z }; }
    const x = best.tx + 0.5, z = best.tz + 0.5;
    let dx = x - b.x, dz = z - b.z; const L = dhypot(dx, dz) || 1; dx /= L; dz /= L;
    let rx = x, rz = z;
    const clear = (ux, uz, k) => { for (let s = 0.5; s <= k; s += 0.5) if (!this._navPass((x + ux * s) | 0, (z + uz * s) | 0)) return false; return true; };
    let alt = null; // first clear spot; a deep-water one wins
    outer: for (const k of [3, 2]) for (const a of [0, 0.4, -0.4, 0.8, -0.8]) {
      const ux = dx * dcos(a) - dz * dsin(a), uz = dx * dsin(a) + dz * dcos(a); if (!clear(ux, uz, k)) continue;
      const px = (x + ux * k) | 0, pz = (z + uz * k) | 0, c = { x: px + 0.5, z: pz + 0.5 };
      if (T[pz * N + px] === 4) { alt = c; break outer; } if (!alt) alt = c;
    }
    if (alt) { rx = alt.x; rz = alt.z; }
    return { x, z, rx, rz };
  }
  // a free sailable spot round a dock's rally flag, so ships from one dock do not pile up on one point
  _navRallySlot(x, z, self) {
    const taken = (px, pz) => this.units.some(o => o !== self && o.naval && !o.dead && (o.order && o.order.type === 'move' ? dhypot(o.order.x - px, o.order.z - pz) : dhypot(o.x - px, o.z - pz)) < 3.6);
    for (let ring = 0; ring < 5; ring++) {
      const n = ring ? ring * 6 : 1;
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832, px = x + dcos(a) * ring * 4, pz = z + dsin(a) * ring * 4; if (this._navPass(px | 0, pz | 0) && !taken(px, pz)) return { x: px, z: pz }; }
    }
    return { x, z };
  }
  // the sailable tile nearest to (x, z) within r tiles (a rally flag put on the shore)
  _navNearPass(x, z, r) { let best = null, bd = 1e9; const cx = x | 0, cz = z | 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (!this._navPass(cx + i, cz + j)) continue; const d = i * i + j * j; if (d < bd) { bd = d; best = { x: cx + i + 0.5, z: cz + j + 0.5 }; } } return best; }
  _navWater(tx, tz) { const m = this.map, N = m.size; if (tx < 0 || tz < 0 || tx >= N || tz >= N) return false; const t = m.tiles[tz * N + tx]; return t === 3 || t === 4; }
  _navLandPass(tx, tz, owner) { const nm = this._navMode; this._navMode = false; const r = this._pass(tx, tz, owner); this._navMode = nm; return r; }
  // dock: only the land tiles of the footprint get blocked, water stays sailable
  _navBlockDock(b, v, quiet) { const N = this.map.size; for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) { const k = (b.tz + j) * N + b.tx + i, t = this.map.tiles[k]; if (t !== 3 && t !== 4) this.map.blocked[k] = v; } if (!quiet) this._blkMark(b.tx, b.tz, b.size, b.size); }
  _navCanPlaceDock(tx, tz, ignore = null) {
    const m = this.map, N = m.size, size = (ignore && ignore.size) || BUILDINGS.dock.size; let w = 0, l = 0;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const cx = tx + i, cz = tz + j, k = cz * N + cx, t = m.tiles[k];
      if (t === 5) return false;
      const own = !!ignore && cx >= ignore.tx && cx < ignore.tx + ignore.size && cz >= ignore.tz && cz < ignore.tz + ignore.size;
      if ((!own && (m.blocked[k] !== 0 || (this._bAt && this._bAt[k] && this._bAt[k] !== ignore))) || this.resAt[k]) return false;
      if (t === 3 || t === 4) w++; else l++;
    }
    const minW = Math.max(2, size - 1), minL = Math.max(3, size);
    if (w < minW || l < minL) return false;
    // ships need a sailable tile just outside the footprint to spawn on
    for (let j = -2; j <= size + 1; j++) for (let i = -2; i <= size + 1; i++) { if (i >= 0 && i < size && j >= 0 && j < size) continue; if (this._navPass(tx + i, tz + j)) return true; }
    return false;
  }
  _navShoals() { if (!this._navFishC) { this._navFishC = []; for (const e of this.entities.values()) if (e.kind === 'resource' && e.type === 'fish' && !e.dead) this._navFishC.push(e); } return this._navFishC; }
  _navNearestShoal(x, z, not) { let best = null, bd = 1e9; for (const s of this._navShoals()) { if (s === not || s.dead || s.amount < 5) continue; const d = sq(s.x - x) + sq(s.z - z); if (d < bd) { bd = d; best = s; } } return best; }
  _navFishLoad(sid, self) {
    let n = 0;
    for (const u of this.units) if (u !== self && !u.dead && u.type === 'fishboat' && u.order && u.order.type === 'fish' && u.order.targetId === sid) n++;
    return n;
  }
  // boats (any player) fishing at this shoal right now, i.e. in reach and working, not just heading there
  _navFishBusy(sid, self) {
    let n = 0;
    for (const u of this.units) if (u !== self && !u.dead && u.type === 'fishboat' && u.state === 'gather' && u.order && u.order.type === 'fish' && u.order.targetId === sid) n++;
    return n;
  }
  // nearest free fish shoal (prefers shoals with no boat on them, else least crowded nearest)
  _navNearestFreeShoal(x, z, not, self, skip) {
    let bestFree = null, bdFree = 1e9, bestAny = null, bestLoad = 1e9, bdAny = 1e9;
    for (const s of this._navShoals()) {
      if (s === not || s.dead || s.amount < 5) continue;
      if (skip && skip.includes(s.id)) continue;
      const d = sq(s.x - x) + sq(s.z - z), ld = this._navFishLoad(s.id, self);
      if (ld === 0) { if (d < bdFree) { bdFree = d; bestFree = s; } }
      else if (ld < bestLoad || (ld === bestLoad && d < bdAny)) { bestLoad = ld; bdAny = d; bestAny = s; }
    }
    return bestFree || bestAny;
  }
  _navCmdFish(ids, t) {
    const us = this._live(ids).filter(u => u.type === 'fishboat'); if (!us.length) return false;
    for (const u of us) this._setOrder(u, { type: 'fish', targetId: t.id, phase: 'go', acc: 0, tick: 0 });
    return true;
  }
  // nearest land tile (passable for owner) next to sailable water, around (x,z); returns {lx,lz,wx,wz}
  _navShore(x, z, owner, R = 14, fromWater = true) {
    const cx = Math.floor(x), cz = Math.floor(z); let best = null, bd = 1e9;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const tx = cx + i, tz = cz + j;
      if (fromWater ? !this._navPass(tx, tz) : !this._navLandPass(tx, tz, owner)) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue; const ax = tx + dx, az = tz + dz;
        const land = fromWater ? ax : tx, landz = fromWater ? az : tz, wat = fromWater ? tx : ax, watz = fromWater ? tz : az;
        if (!this._navLandPass(land, landz, owner) || this._navWater(land, landz) || !this._navPass(wat, watz)) continue;
        const d = sq(tx + 0.5 - x) + sq(tz + 0.5 - z) + ((dx && dz) ? 0.3 : 0);
        if (d < bd) { bd = d; best = { lx: land + 0.5, lz: landz + 0.5, wx: wat + 0.5, wz: watz + 0.5 }; }
      }
    }
    return best;
  }
  cmdBoard(unitIds, transportId) {
    const t = this.entities.get(transportId); if (!t || t.dead || t.type !== 'transport') return false;
    if (!t.cargo) t.cargo = [];
    const us = this._live(unitIds).filter(u => !u.naval && !u.train && u.owner === t.owner).slice(0, Math.max(0, 10 - t.cargo.length));
    if (!us.length) return false;
    const s = this._navShore(t.x, t.z, t.owner, 14, true); if (!s) return false;
    for (const u of us) this._setOrder(u, { type: 'board', targetId: t.id, x: s.lx, z: s.lz });
    this._setOrder(t, { type: 'move', x: s.wx, z: s.wz });
    return true;
  }
  cmdUnload(transportId, x, z) {
    const t = this.entities.get(transportId); if (!t || t.dead || t.type !== 'transport' || !t.cargo || !t.cargo.length) return false;
    const s = this._navShore(x, z, t.owner, 20, true); if (!s) return false;
    this._setOrder(t, { type: 'unload', wx: s.wx, wz: s.wz, x: s.wx, z: s.wz });
    return true;
  }
  // right-click an own drop-off building:
  // - dock: loaded fishboats deliver there and resume fishing; other ships park next to it
  // - land drop-off (TC, storage, lumbercamp, minecamp, mill): carrying villagers drop off matching resources there
  cmdReturn(ids, dropId, queue = false) {
    const b = this.entities.get(dropId); if (!b || b.dead || b.kind !== 'building') return false;
    if (b.type === 'dock') {
      const us = this._live(ids).filter(u => u.naval && u.owner === b.owner); if (!us.length) return false;
      let park = null;
      for (const u of us) {
        if (u.type === 'fishboat' && b.done && u.carry && u.carry.amount > 0) {
          const o = u.order;
          if (o && o.type === 'fish') { o.phase = 'ret'; o.dropId = b.id; o.fail = 0; u.path = null; u.pk = null; u.queue.length = 0; u.explore = false; }
          else { const s = this._navNearestShoal(u.x, u.z); this._setOrder(u, { type: 'fish', targetId: s ? s.id : null, phase: 'ret', dropId: b.id, acc: 0, tick: 0 }); }
        } else {
          if (!park) { this._navMode = true; try { park = this._navSpawn(b); } finally { this._navMode = false; } }
          this.cmdMove([u.id], park.x, park.z);
        }
      }
      return true;
    }
    const drop = BUILDINGS[b.type] && BUILDINGS[b.type].dropoff;
    if (!b.done || !drop || !drop.length) return false;
    const us = this._live(ids).filter(u => u.type === 'villager' && u.owner === b.owner && u.carry && u.carry.amount > 0 && drop.includes(u.carry.type));
    if (!us.length) return false;
    for (const u of us) {
      let resume = null;
      if (!queue && u.order) {
        if (u.order.type === 'gather') resume = this._cloneOrder(u.order);
        else if (u.order.type === 'return' && u.order.resume) resume = this._cloneOrder(u.order.resume);
        if (resume && resume.haul) resume.haul = false;
      }
      this._setOrder(u, { type: 'return', res: u.carry.type, dropId: b.id, resume }, !!queue);
    }
    return true;
  }
  _navPt(u, x, z, dt, reach) { return this._approach(u, { id: 'pt', kind: 'pt', x, z }, dt, reach); }
  _navUpdateUnit(u, dt) {
    const o = u.order;
    if (!u.naval) { if (o && o.type === 'board') { if (u.cd > 0) u.cd -= dt; this._navBoardStep(u, o, dt); } else this._updateUnit(u, dt); return; }
    this._navMode = true;
    try {
      if (o && o.type === 'fish') { if (u.cd > 0) u.cd -= dt; this._navFish(u, o, dt); }
      else if (o && o.type === 'unload') { if (u.cd > 0) u.cd -= dt; this._navUnloadStep(u, o, dt); }
      else {
        this._updateUnit(u, dt);
        if (u.type === 'fishboat' && !u.dead && !u.order && !u.queue.length) {
          u.idleFishT = (u.idleFishT || 0) + dt;
          if (u.idleFishT >= 1.5) {
            u.idleFishT = 0;
            const s = this._navNearestFreeShoal(u.x, u.z, null, u);
            if (s) this._setOrder(u, { type: 'fish', targetId: s.id, phase: 'go', acc: 0, tick: 0 });
          }
        } else if (u.idleFishT) u.idleFishT = 0;
      }
    } finally { this._navMode = false; }
    if (u.cargo && u.cargo.length) {
      for (let i = u.cargo.length - 1; i >= 0; i--) { const e = this.entities.get(u.cargo[i]); if (!e || e.dead || e.aboard !== u.id) { u.cargo.splice(i, 1); continue; } e.x = u.x; e.z = u.z; }
    }
  }
  _navFish(u, o, dt) {
    const p = this.players[u.owner], cap = FISH_CAP;
    if (o.phase === 'ret') {
      if (!u.carry || u.carry.amount <= 0) { u.carry = null; o.phase = 'go'; return; }
      let b = this.entities.get(o.dropId);
      if (!b || b.dead || !b.done || b.owner !== u.owner) { b = this._nearestB(u, x => x.type === 'dock'); if (!b) { u.state = 'idle'; u.anim = 'idle'; return; } o.dropId = b.id; }
      if (this._approach(u, b, dt, 1.0)) {
        const n = u.carry.amount; this._credit(p, 'food', n);
        this.events.emit('deposit', { unit: u, owner: u.owner, res: 'food', amount: n });
        u.carry = null; o.phase = 'go'; o.fail = 0; u.path = null; u.pk = null;
      }
      return;
    }
    if (u.carry && u.carry.amount >= cap) { o.phase = 'ret'; o.fail = 0; u.path = null; u.pk = null; return; }
    let t = this.entities.get(o.targetId);
    if (!t || t.dead || t.amount < 1) {
      const n = this._navNearestFreeShoal(u.x, u.z, t, u);
      if (n) { o.targetId = n.id; u.targetId = n.id; o.fail = 0; o.bad = 0; u.path = null; u.pk = null; return; }
      if (u.carry && u.carry.amount > 0) { o.phase = 'ret'; return; }
      return this._next(u);
    }
    if ((o.fail || 0) >= 5) { // unreachable shoal (other water body): try the next free one
      if (!o.skip) o.skip = [];
      if (t && !o.skip.includes(t.id)) { o.skip.push(t.id); if (o.skip.length > 6) o.skip.shift(); }
      const n = this._navNearestFreeShoal(u.x, u.z, t, u, o.skip); o.bad = (o.bad || 0) + 1;
      if (n && o.bad < 6) { o.targetId = n.id; u.targetId = n.id; o.fail = 0; u.path = null; u.pk = null; return; }
      u.idleFishT = -10;
      return this._next(u);
    }
    // (player Nomad 2026-11-30: with more than 3 boats on one shoal the extra boats looked stuck and caught nothing:
    // only about 3 hulls fit within reach of the shoal and ship separation kept pushing the rest out) a boat that is
    // not fishing yet and finds FISH_MAX boats already fishing there takes a less crowded shoal nearby, else it fishes
    // from a little further out instead of jostling for a place
    let reach = 0.5;
    if (u.state !== 'gather' && this._navFishBusy(t.id, u) >= FISH_MAX) {
      const n = this._navNearestFreeShoal(u.x, u.z, t, u, o.skip);
      if (n && n !== t && this._navFishLoad(n.id, u) < FISH_MAX && sq(n.x - u.x) + sq(n.z - u.z) < 1600) { o.targetId = n.id; u.targetId = n.id; o.fail = 0; u.path = null; u.pk = null; return; }
      reach = 2.4;
    }
    if (!this._approach(u, t, dt, reach)) return; // edge distance: stop within ~1 tile of the shoal centre
    o.fail = 0; o.bad = 0;
    u.state = 'gather'; u.anim = 'fish'; u.rot = datan2(t.x - u.x, t.z - u.z) + 1.57;
    o.acc += FISH_RATE * (p.mods.gather.fish || 1) * dt * this.eco();
    while (o.acc >= 1 && t.amount >= 1) { o.acc -= 1; t.amount--; if (!u.carry || u.carry.type !== 'food') u.carry = { type: 'food', amount: 0 }; u.carry.amount++; }
    o.tick += dt; if (o.tick >= 1) { o.tick = 0; this.events.emit('gatherTick', { unit: u, res: 'food' }); }
  }
  _navBoardStep(u, o, dt) {
    const t = this.entities.get(o.targetId);
    if (!t || t.dead || t.owner !== u.owner || t.type !== 'transport') return this._next(u);
    if (!t.cargo) t.cargo = [];
    if (t.cargo.length >= 10) return this._next(u);
    const d = dhypot(t.x - u.x, t.z - u.z), ds = dhypot(o.x - u.x, o.z - u.z);
    if (d <= 1.6 || (ds < 1.6 && d <= 2.6)) {
      u.aboard = t.id; t.cargo.push(u.id);
      u.order = null; u.queue.length = 0; u.path = null; u.pk = null; u.targetId = null; u.state = 'idle'; u.anim = 'idle'; u.x = t.x; u.z = t.z;
      this.events.emit('board', { unit: u, transport: t });
      return;
    }
    if (ds > 0.35) { this._navPt(u, o.x, o.z, dt, 0.3); }
    else { u.state = 'idle'; u.anim = 'idle'; }
  }
  _navUnloadStep(u, o, dt) {
    if (!u.cargo || !u.cargo.length) return this._next(u);
    const arrived = this._navPt(u, o.wx, o.wz, dt, 0.5);
    if (!arrived && dhypot(o.wx - u.x, o.wz - u.z) > 2.2) return;
    // free land tiles around the ship, nearest first (never teleport cargo across an enemy coastal wall / tower)
    const cx = Math.floor(u.x), cz = Math.floor(u.z), spots = [];
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const tx = cx + i, tz = cz + j; if (!this._navLandPass(tx, tz, u.owner)) continue; if (this._walled(u.x, u.z, tx + 0.5, tz + 0.5, null, u.owner)) continue; const w = this._navWater(tx, tz); spots.push({ x: tx + 0.5, z: tz + 0.5, d: dhypot(i, j) + (w ? 3 : 0) }); }
    if (!spots.length) { if (arrived) this._next(u); return; }
    spots.sort((a, b) => a.d - b.d);
    const n = Math.min(spots.length, 6), out = [];
    u.cargo.forEach((id, k) => {
      const e = this.entities.get(id); if (!e || e.dead) return;
      const s = spots[k % n], r = Math.min(0.35, Math.floor(k / n) * 0.15);
      const nx = s.x + dcos(k * 2.4) * r, nz = s.z + dsin(k * 2.4) * r;
      const okSpot = this._navLandPass(nx | 0, nz | 0, e.owner);
      e.aboard = null; delete e.aboard; e.x = okSpot ? nx : s.x; e.z = okSpot ? nz : s.z;
      e.order = null; e.queue.length = 0; e.path = null; e.pk = null; e.targetId = null; e.state = 'idle'; e.anim = 'idle';
      out.push(e);
    });
    u.cargo = [];
    this.events.emit('unload', { transport: u, units: out });
    this._next(u);
  }
  _navSinkCargo(e, killer) { const ids = e.cargo.slice(); e.cargo = []; for (const id of ids) { const c = this.entities.get(id); if (c && !c.dead) { c.x = e.x; c.z = e.z; this._kill(c, killer); } } }
  _navTick(dt) {
    this._navT = (this._navT || 0) + dt; if (this._navT < 1) return; const k = this._navT; this._navT = 0;
    for (const s of this._navShoals()) if (!s.dead && s.amount < s.maxAmount) s.amount = Math.min(s.maxAmount, s.amount + FISH_REGEN * k);
  }
  // fish shoals: deep water near shores (6-12 per map) + a couple near each start with water within 25 tiles
  _navGenFish() {
    const m = this.map, N = m.size, T = m.tiles;
    const shoreNear = (tx, tz, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const x = tx + i, z = tz + j; if (x < 0 || z < 0 || x >= N || z >= N) continue; const t = T[z * N + x]; if (t !== 3 && t !== 4) return true; } return false; };
    const free = (tx, tz) => tx >= 3 && tz >= 3 && tx < N - 3 && tz < N - 3 && m.blocked[tz * N + tx] === 0 && !this.resAt[tz * N + tx];
    const deep = [], shallow = [];
    for (let tz = 3; tz < N - 3; tz++) for (let tx = 3; tx < N - 3; tx++) {
      // (owner 2026-11-25: "denizde balık yok"; 2026-11-26: keep a 2-tile water margin off the shore so fish never hug land)
      const t = T[tz * N + tx]; if ((t !== 3 && t !== 4) || !free(tx, tz)) continue;
      if (shoreNear(tx, tz, 2)) continue;
      if (t === 4) deep.push([tx, tz]); else shallow.push([tx, tz]);
    }
    const placed = [];
    const ok = (c, sp) => placed.every(p => dhypot(p[0] - c[0], p[1] - c[1]) >= sp);
    const put = c => { this._addRes('fish', c[0], c[1], FISH_AMOUNT); placed.push(c); };
    const pool = deep.length >= 6 ? deep : deep.concat(shallow);
    for (let i = pool.length - 1; i > 0; i--) { const j = (this.rand() * (i + 1)) | 0; const x = pool[i]; pool[i] = pool[j]; pool[j] = x; }
    // (owner 2026-11-25: more fish) about 1.7x the earlier count, closer together
    const want = Math.max(16, Math.min(110, Math.round(pool.length / 18)));
    for (const c of pool) { if (placed.length >= want) break; if (ok(c, 5)) put(c); }
    for (const p of this.players) {
      if (p.spectator) continue;
      const all = deep.concat(shallow).filter(c => { const d = dhypot(c[0] + 0.5 - p.startX, c[1] + 0.5 - p.startZ); return d >= 7 && d <= 25 && free(c[0], c[1]); });
      if (!all.length) continue;
      all.sort((a, b) => (dhypot(a[0] - p.startX, a[1] - p.startZ) + (T[a[1] * N + a[0]] === 4 ? 0 : 4)) - (dhypot(b[0] - p.startX, b[1] - p.startZ) + (T[b[1] * N + b[0]] === 4 ? 0 : 4)));
      let n = placed.filter(c => dhypot(c[0] - p.startX, c[1] - p.startZ) <= 25).length;
      for (const c of all) { if (n >= 4) break; if (ok(c, 4)) { put(c); n++; } }
    }
    this._navFishC = null;
    return placed.length;
  }

  // ---------- save / load ----------
  serialize() {
    // (speed, 2026-11-15: an autosave froze the game for ~65 ms on a 384 map, mostly ~12k trees copied, packed and
    // sent through the JSON round trip. A plain tree is now packed straight away with JSON's own value rules and kept
    // out of the round trip; the output is byte-for-byte the same.)
    const ents = [], packed = [];
    for (const e of this.entities.values()) {
      if (e.kind === 'resource' && e.type === 'tree' && plainTreeKeys(e)) { packed.push(packTree(e).map(jsonVal)); ents.push(null); continue; }
      const c = {}; for (const k in e) if (k !== '_rm') c[k] = e[k]; ents.push(c); packed.push(null);
    }
    let quests = null; try { quests = this.quests.serialize(); } catch (err) { /* ignore */ }
    const ais = this.ais.map(a => { try { return a.serialize(); } catch (err) { return null; } });
    // A group move order ({path}) is ONE object shared by every unit of the group (one finds the path, the others use
    // it). JSON copies it per unit, so each copy gets the group's number (gid) and _restore joins them again.
    const gids = new Map(), gidOf = g => { if (!g || typeof g !== 'object') return null; if (!gids.has(g)) gids.set(g, gids.size + 1); return gids.get(g); };
    const grpIds = ents.map(e => (e && e.kind === 'unit' ? [gidOf(e.order && e.order.grp), (e.queue || []).map(q => gidOf(q && q.grp))] : null));
    const out = JSON.parse(JSON.stringify(this._saveBody(ents.filter(e => e).map(e => (isPlainTree(e) ? packTree(e) : e)), quests, ais)));
    { const rt = out.entities; let j = 0; out.entities = packed.map(p => p || rt[j++]); }   // (the packed trees back in their places)
    out.entities.forEach((e, i) => {
      const g = grpIds[i]; if (!g) return;
      if (g[0] && e.order && e.order.grp) e.order.grp.gid = g[0];
      if (Array.isArray(e.queue)) e.queue.forEach((q, j) => { if (g[1][j] && q && q.grp) q.grp.gid = g[1][j]; });
    });
    return out;
  }
  // the save object before JSON (entities: the list as it is written; the key order is the save format)
  _saveBody(entities, quests, ais) {
    return {
      v: 1, cfg: this.cfg, time: this.time, tick: this.tick, nextId: this.nextId, rs: this.rs, over: this.over,
      players: this.players.map(p => ({ ...p, techs: [...p.techs], mods: undefined })),
      entities, projectiles: this.projectiles, fogR: rleEncode(this.fog),
      map: { size: this.map.size, h16: packHeights(this.map.heights), tilesR: rleEncode(this.map.tiles), blockedR: rleEncode(this.map.blocked) },
      quests, ais, hist: this.history || [],
      // sim-side timers / state that is not on an entity (needed for an exact multiplayer continue)
      sim: { blkV: this._blkV || 0, bRemV: this._bRemV || 0, bRemLog: this._bRemLog && this._bRemLog.length ? this._bRemLog.map(r => [r.v, r.x0, r.z0, r.x1, r.z1]) : null, navBlkV: this._navBlkV || 0, fogT: this._fogT, winT: this._winT, expT: this._expT, bankT: this._bankT, lineId: this._lineId, railT: this._railT, railDirty: this._railDirty, railP: this._railP || null, navT: this._navT, healT: this._healT },
      tv: this._tv ? [...this._tv].map(([team, g]) => [team, rleEncode(g)]) : null,
    };
  }
  // (speed, 2026-12-01: an autosave froze the game for 65-80 ms on a 256 map; most of it was the JSON round trip of
  // serialize() and the copy IndexedDB makes of the resulting object tree.) The same save as JSON text, written
  // once: serializeText() === JSON.stringify(serialize()), byte for byte (test/save-text-test.mjs), and
  // Game.deserialize takes the text as it takes the object. Reads the state only: nothing on the game changes.
  serializeText() {
    // a shared group move order gets its number on a COPY of the order (serialize sets it on the JSON copy)
    const gids = new Map(), gidOf = g => { if (!g || typeof g !== 'object') return null; if (!gids.has(g)) gids.set(g, gids.size + 1); return gids.get(g); };
    const tag = o => { const id = o ? gidOf(o.grp) : null; return id ? { ...o, grp: { ...o.grp, gid: id } } : o; };
    const parts = [];
    for (const e of this.entities.values()) {
      // (resources are ~90% of a save and almost never change: their text is kept, see resText)
      if (e.kind === 'resource') { const t = resText(e); if (t !== null) { parts.push(t); continue; } }
      const c = {}; for (const k in e) if (k !== '_rm') c[k] = e[k];
      if (c.kind === 'unit') {
        if (c.order && c.order.grp) c.order = tag(c.order);
        const q = c.queue;
        if (Array.isArray(q)) { let nq = null; for (let j = 0; j < q.length; j++) { const t = tag(q[j]); if (t !== q[j]) { if (!nq) nq = q.slice(); nq[j] = t; } } if (nq) c.queue = nq; }
      }
      parts.push(JSON.stringify(c));
    }
    let quests = null; try { quests = this.quests.serialize(); } catch (err) { /* ignore */ }
    const ais = this.ais.map(a => { try { return a.serialize(); } catch (err) { return null; } });
    const body = this._saveBody(null, quests, ais), out = [];
    for (const k in body) {
      const v = k === 'entities' ? '[' + parts.join(',') + ']' : JSON.stringify(body[k]);
      if (v !== undefined) out.push(JSON.stringify(k) + ':' + v);
    }
    return '{' + out.join(',') + '}';
  }
  // autosave: prepare the texts of the resources during the frames before a save, at most `ms` per call, so the
  // save itself only checks them. Reads the state only. -> true when one pass over the entities is complete
  saveWarm(ms = 1) {
    let it = _warmIt.get(this);
    if (!it) { it = this.entities.values(); _warmIt.set(this, it); }
    const end = performance.now() + ms;
    for (;;) {
      for (let i = 0; i < 64; i++) { const n = it.next(); if (n.done) { _warmIt.delete(this); return true; } if (n.value.kind === 'resource') resText(n.value); }
      if (performance.now() >= end) return false;
    }
  }
  _restore(s) {
    const N = s.map.size, V = N + 1;
    // (compact saves since 2026-11-13: h16 / tilesR / blockedR / fogR; older saves have plain arrays)
    const heights = s.map.h16 ? unpackHeights(s.map.h16, V * V) : Float32Array.from(s.map.heights);
    const tiles = s.map.tilesR ? rleDecode(s.map.tilesR, N * N) : Uint8Array.from(s.map.tiles);
    const blocked = s.map.blockedR ? rleDecode(s.map.blockedR, N * N) : Uint8Array.from(s.map.blocked);
    this.map = makeMap(N, heights, tiles, blocked);
    this._bAt = new Array(N * N).fill(null); this._bFogVer++;
    this.time = s.time; this.tick = s.tick | 0; this.nextId = s.nextId; this.rs = s.rs; this.over = s.over || null;
    this.history = Array.isArray(s.hist) ? s.hist : []; this._histEnd = !!this.over;
    this.fog = s.fogR ? rleDecode(s.fogR, N * N) : Uint8Array.from(s.fog); this._fogSeed = this.fog.slice();
    s.entities = s.entities.map(e => (Array.isArray(e) ? unpackTree(e) : e));
    this.players = s.players.map(p => { const q = { ...p, techs: new Set(p.techs), pending: p.pending || [] }; this._mods(q); return q; });
    // group move orders shared by several units are one object again (see serialize: gid)
    const grps = new Map(), join = g => { if (!g || typeof g !== 'object' || !g.gid) return g; const k = g.gid; delete g.gid; if (!grps.has(k)) grps.set(k, g); return grps.get(k); };
    for (const e of s.entities) {
      this.entities.set(e.id, e);
      if (e.kind === 'unit') {
        if (e.order && e.order.grp) e.order.grp = join(e.order.grp);
        if (Array.isArray(e.queue)) for (const q of e.queue) if (q && q.grp) q.grp = join(q.grp);
      }
      if (e.kind === 'unit') { if (!e.queue) e.queue = []; this.units.push(e); }
      else if (e.kind === 'building') { this.buildings.push(e); if (!e.dead) this._bAtSet(e, e); }
      else if (PREY[e.type]) { if (e.type === 'deer' && e.alive === undefined) e.alive = !e.hunted && e.amount >= e.maxAmount; this.deer.push(e); }   // (saves from before hunting: an untouched deer is alive)
      else this.resAt[(e.z | 0) * N + (e.x | 0)] = e.id;
    }
    // saves from before 2026-11-14: an unfinished foundation blocked its tiles like a finished building; now it is
    // passable (2) until it is finished (same on every client loading these bytes; no flow field exists yet)
    for (const b of this.buildings) {
      if (b.done || b.dead || b.type === 'farm' || b.type === 'pasture' || b.type === 'rail') continue;
      for (let j = 0; j < b.size; j++) for (let i = 0; i < b.size; i++) {
        const x = b.tx + i, z = b.tz + j; if (x < 0 || z < 0 || x >= N || z >= N) continue;
        const k = z * N + x, v = blocked[k]; if (v === 1 || v >= 10) blocked[k] = 2;
      }
    }
    this.projectiles = s.projectiles || [];
    const sim = s.sim;
    if (sim && typeof sim === 'object') {
      const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      if (num(sim.fogT) != null) this._fogT = sim.fogT;
      if (num(sim.winT) != null) this._winT = sim.winT;
      this._blkV = num(sim.blkV) || 0; this._bRemV = num(sim.bRemV) || 0; this._bRemLog = Array.isArray(sim.bRemLog) ? sim.bRemLog.map(r => ({ v: r[0] | 0, x0: r[1] | 0, z0: r[2] | 0, x1: r[3] | 0, z1: r[4] | 0 })) : []; this._navBlkV = num(sim.navBlkV) || 0; this._expT = num(sim.expT); this._bankT = num(sim.bankT); this._lineId = num(sim.lineId); this._railT = num(sim.railT); this._navT = num(sim.navT); this._healT = num(sim.healT);
      if (Array.isArray(sim.railP)) { this._railP = sim.railP; this._railDirty = sim.railDirty === false ? false : true; }
    }
    if (Array.isArray(s.tv)) {
      this._tv = new Map();
      for (const e of s.tv) if (Array.isArray(e)) this._tv.set(e[0] | 0, rleDecode(e[1], N * N));
      this._fogSeed = null; this._tvRestored = true;
    }
    try { if (!s.entities.some(e => e.type === 'fish')) this._navGenFish(); } catch (err) { console.error('fish gen', err); }
  }
  // opts.me: local player of THIS client (multiplayer continue: every client loads the same bytes with its own me)
  // opts.mp === false: single-player load (clears any stale mp / demo flags from the saved cfg)
  static deserialize(obj, opts = null) {
    const o = typeof obj === 'string' ? JSON.parse(obj) : obj;
    const cfg = Object.assign({}, o.cfg);
    if (opts && opts.me != null) cfg.me = opts.me | 0;
    if (opts && opts.mp === false) { cfg.mp = false; delete cfg.demo; }
    return new Game(cfg, o);
  }
}
