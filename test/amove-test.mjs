// Attack-move and patrol, and the plain move that ignores enemies: node test/amove-test.mjs
// (adapted from webalet's PR 3 on the public mirror; players 2026-11-21: a plain move by a human no longer turns to
// fight enemies it meets on the way, attack-move is the order that does)
import { Game, CMD_METHODS } from '../src/sim/game.js';
import { METHODS } from '../src/net/session.js';
const fails = []; const ok = (c, m) => { if (!c) fails.push(m); else console.log('ok  ', m); };
// (no wild predators: since they came (2026-11-23) a bear of seed 11 roams by this field, and idle soldiers of these
// checks charge it instead of doing what is measured)
const mk = () => { const g = new Game({ mapSize: 256, enemies: 1, difficulty: 'easy', startRes: 'normal', startAge: 0, sandbox: false, seed: 11 }); g.ais.length = 0; for (const d of g.deer.filter(e => e.live)) g._kill(d, null); return g; };
const step = (g, s) => { for (let i = 0; i < s * 30; i++) g.update(1 / 30); };
// open field east of player 0's start on seed 11 (same as formation-test); the route runs +z along x 88
const A = { x: 88, z: 64 }, B = { x: 88, z: 88 };
const house = (g) => { const h = g._addBuilding('house', 1, 90, 74, true); if (h) h.hp = 20; return h; };
const unit = (g, type, x, z, owner = 0) => { const f = g._freeNear(x, z, owner); return g._addUnit(type, owner, f.x, f.z); };
const near = (u, p, r) => Math.hypot(u.x - p.x, u.z - p.z) < r;
// a patrol's turns: the leg's goal changes while the order stays the same patrol
const turns = (g, us, s) => { const n = us.map(() => []), last = us.map(u => u.order && u.order.z); for (let i = 0; i < s * 30; i++) { g.update(1 / 30); us.forEach((u, k) => { const o = u.order; if (o && o.pat && o.z !== last[k]) { if (last[k] != null) n[k].push({ x: u.x, z: u.z }); last[k] = o.z; } }); } return n; };
const fought = (g, u, id, s) => { let hit = false; for (let i = 0; i < s * 30; i++) { g.update(1 / 30); if (u.order && u.order.type === 'attack' && u.order.targetId === id) hit = true; } return hit; };

ok(['cmdAttackMove', 'cmdPatrol'].every(m => CMD_METHODS.includes(m) && METHODS.includes(m)), 'both are network commands (Game and lockstep lists)');
// 0) a human's plain move ignores an enemy soldier on the way (and one hitting it); an AI's move still fights it
{
  const g = mk(), me = unit(g, 'swordsman', A.x, A.z), foe = unit(g, 'spearman', A.x, A.z + 10, 1); foe.hp = 5; foe.stance = 'hold';
  g.cmdMove([me.id], B.x, B.z);
  ok(!fought(g, me, foe.id, 25) && !foe.dead, 'plain move walks past the enemy soldier');
  ok(near(me, B, 3), 'plain move reached its goal');
}
{
  const g = mk(), me = unit(g, 'swordsman', A.x, A.z), foe = unit(g, 'archer', A.x + 3, A.z + 10, 1); foe.hp = 5;
  g.cmdMove([me.id], B.x, B.z);
  // (until it arrives: standing idle there, it charges the archer as any idle soldier does)
  let turned = false, hp0 = me.hp; for (let i = 0; i < 30 * 25 && me.order && me.order.type === 'move'; i++) { g.update(1 / 30); if (me.order && me.order.type === 'attack') turned = true; }
  ok(me.hp < hp0, 'the archer shot at the moving soldier');
  ok(!turned && near(me, B, 3), 'plain move does not turn on an archer shooting at it');
}
{
  const g = mk(), ai = unit(g, 'swordsman', A.x, A.z, 1), foe = unit(g, 'spearman', A.x, A.z + 10, 0); foe.hp = 5; foe.stance = 'hold';
  g.cmdMove([ai.id], B.x, B.z);
  ok(fought(g, ai, foe.id, 20) && foe.dead, 'an AI soldier on the move still fights what is on its way');
}
// 1) plain move walks past an enemy building; attack-move fights it, then reaches its goal
{
  const g = mk(), h = house(g), me = unit(g, 'swordsman', A.x, A.z);
  ok(!!h, 'enemy house placed beside the route');
  g.cmdMove([me.id], B.x, B.z);
  ok(!fought(g, me, h.id, 25) && !h.dead && h.hp === 20, 'plain move leaves the house alone');
  ok(near(me, B, 3), 'plain move reached its goal');
}
{
  const g = mk(), h = house(g), me = unit(g, 'swordsman', A.x, A.z);
  ok(g.cmdAttackMove([me.id], B.x, B.z) && me.order.am === 1 && !me.order.pat, 'attack-move order set');
  let hit = false; for (let i = 0; i < 30 * 25; i++) { g.update(1 / 30); if (me.order && me.order.type === 'attack' && me.order.auto && me.order.targetId === h.id) hit = true; }
  ok(hit, 'attack-move engaged the house on its way');
  ok(h.dead, 'house destroyed');
  step(g, 15);
  ok(near(me, B, 3) && !me.order, 'attack-move resumed and reached its goal');
}
{
  const g = mk(), me = unit(g, 'swordsman', A.x, A.z), foe = unit(g, 'spearman', A.x, A.z + 10, 1); foe.hp = 5; foe.stance = 'hold';
  g.cmdAttackMove([me.id], B.x, B.z);
  ok(fought(g, me, foe.id, 20) && foe.dead, 'attack-move fights the enemy soldier on its way');
  step(g, 15);
  ok(near(me, B, 3), 'and goes on to its goal');
}
// 2) a group (flow-field move, shared group order) attack-moves past the house: it is razed, all arrive
{
  const g = mk(), h = house(g), us = []; for (let i = 0; i < 8; i++) us.push(unit(g, i < 4 ? 'spearman' : 'archer', A.x - 2 + (i % 4), A.z - (i >> 2)));
  g.cmdAttackMove(us.map(u => u.id), B.x, B.z);
  ok(us.every(u => u.order.am === 1 && u.order.grp && u.order.grp === us[0].order.grp), 'group attack-move shares one group order');
  step(g, 45);
  ok(h.dead, 'group razed the house');
  ok(us.every(u => near(u, B, 6)), 'group reached its goal (' + us.filter(u => near(u, B, 6)).length + '/8)');
}
// 3) stances: a holding soldier only fights what is in its reach, so it walks past the house
{
  const g = mk(), h = house(g), me = unit(g, 'swordsman', A.x, A.z);
  g.cmdStance([me.id], 'hold'); g.cmdAttackMove([me.id], B.x, B.z); step(g, 25);
  ok(!h.dead && h.hp === 20 && near(me, B, 3), 'hold stance: attack-move walks past a building out of reach');
}
// 4) civilians, healers and unarmed ships just move
{
  const g = mk(), h = house(g), v = unit(g, 'villager', A.x, A.z);
  ok(g.cmdAttackMove([v.id], B.x, B.z) && v.order.type === 'move' && !v.order.am, 'villager gets a plain move');
  step(g, 30);
  ok(near(v, B, 3) && !h.dead && h.hp === 20, 'villager walked to the goal without fighting');
  const c = unit(g, 'villager', A.x, A.z);
  ok(g.cmdPatrol([c.id], B.x, B.z) && !c.order.pat, 'villager given patrol gets a plain move');
  // (marks only: ships are not on water here)
  const ts = ['tradecart', 'healer', 'fishboat', 'transport', 'galley'].map(t => unit(g, t, A.x + 4, A.z));
  g.cmdAttackMove(ts.map(u => u.id), B.x, B.z);
  ok(ts.every(u => u.order && u.order.type === 'move' && !!u.order.am === (u.type === 'galley')), 'cart, healer, fishing boat and transport get a plain move, a warship attack-moves');
  const mix = [unit(g, 'spearman', A.x - 3, A.z), unit(g, 'healer', A.x - 4, A.z), unit(g, 'villager', A.x - 5, A.z)];
  g.cmdAttackMove(mix.map(u => u.id), B.x, B.z);
  ok(mix[0].order.am === 1 && !mix[1].order.am && !mix[2].order.am && mix.every(u => u.order.type === 'move'), 'mixed selection: the soldier attack-moves, healer and villager walk with it');
}
// 4b) a ram attack-moving hits the building on its way (a plain move never does)
{
  const g = mk(), h = house(g), r = unit(g, 'ram', A.x, A.z);
  g.cmdAttackMove([r.id], B.x, B.z);
  ok(fought(g, r, h.id, 30) && h.dead, 'ram attack-move razed the house');
}
// 4c) a building given up as out of reach is passed by instead of being tried again and again
{
  const g = mk(), h = house(g), me = unit(g, 'swordsman', A.x, A.z);
  h.nh0 = 1e9; g.cmdAttackMove([me.id], B.x, B.z); step(g, 25);
  ok(!h.dead && h.hp === 20 && near(me, B, 3), 'attack-move walks past a building marked out of reach');
}
// 5) patrol: turns round at both ends, again and again
{
  const g = mk(), me = unit(g, 'spearman', A.x, A.z), start = { x: me.x, z: me.z };
  ok(g.cmdPatrol([me.id], B.x, B.z) && me.order.pat === 1 && me.order.am === 1, 'patrol order set');
  const t = turns(g, [me], 70)[0];
  ok(t.length >= 3, 'patrol turned ' + t.length + ' times in 70 s');
  ok(t.length >= 2 && near(t[0], B, 2) && near(t[1], start, 2), 'first turn at the target, second where it started');
  ok(me.order && me.order.pat && !me.queue.length, 'still patrolling');
  const z = unit(g, 'spearman', A.x + 6, A.z); g.cmdPatrol([z.id], z.x, z.z); step(g, 1);
  ok(!z.order, 'a patrol to where the unit stands ends at once');
}
// 5b) a fight on the way does not end the patrol
{
  const g = mk(), me = unit(g, 'swordsman', A.x, A.z), foe = unit(g, 'spearman', A.x, A.z + 10, 1); foe.hp = 5;
  g.cmdPatrol([me.id], B.x, B.z);
  ok(fought(g, me, foe.id, 15) && foe.dead, 'patrolling soldier fought the enemy on its route');
  ok(turns(g, [me], 40)[0].length >= 2 && me.order && me.order.pat, 'and went on patrolling');
}
// 6) a patrol is open-ended: a shift-queued order ends it now (like gathering)
{
  const g = mk(), me = unit(g, 'spearman', A.x, A.z);
  g.cmdPatrol([me.id], B.x, B.z); step(g, 2);
  g.cmdMove([me.id], A.x + 6, A.z, true);
  ok(me.order && me.order.type === 'move' && !me.order.pat && me.order.x > A.x + 4 && !me.queue.length, 'shift-queued move replaces the patrol at once');
  const q = unit(g, 'spearman', A.x, A.z + 2);
  g.cmdMove([q.id], B.x, B.z); g.cmdPatrol([q.id], A.x, A.z + 2, true); g.cmdMove([q.id], A.x + 6, A.z, true);
  ok(q.order && !q.order.pat && q.queue.length === 1 && !q.queue[0].pat, 'a queued patrol is dropped when more is queued behind it');
}
// 7) the lockstep path: own units only, checked arguments
{
  const g = mk(), me = unit(g, 'spearman', A.x, A.z);
  ok(!g.execCommand(1, 'cmdPatrol', [[me.id], B.x, B.z, false]) && !me.order, 'another player cannot order my units');
  ok(g.execCommand(0, 'cmdPatrol', [[me.id], B.x, B.z, false]) && me.order.pat === 1, 'cmdPatrol through execCommand');
  ok(!g.execCommand(0, 'cmdAttackMove', [[me.id], 'x', B.z, false]), 'bad coordinates refused');
  ok(!g.execCommand(0, 'cmdAttackMove', [[me.id], NaN, B.z, false]), 'NaN refused');
  const v = unit(g, 'villager', A.x + 2, A.z);
  ok(g.execCommand(0, 'cmdMove', [[me.id, v.id, me.id], B.x, B.z, false, 'pat']) && !me.order.pat && !me.order.am, 'cmdMove over the network: the internal mode argument is dropped');
}
// 8) save / load mid-leg (group patrol: the shared group order is saved and joined again) keeps the patrol going
{
  const g = mk(), us = []; for (let i = 0; i < 6; i++) us.push(unit(g, 'spearman', A.x - 2 + (i % 3), A.z - (i / 3 | 0)));
  g.cmdPatrol(us.map(u => u.id), B.x, B.z); step(g, 4);
  const g2 = Game.deserialize(JSON.parse(JSON.stringify(g.serialize()))); g2.ais.length = 0;
  const vs = us.map(u => g2.getEntity(u.id));
  ok(vs.every(v => v && v.order && v.order.pat === 1 && v.order.px != null), 'patrol orders loaded');
  ok(vs.every(v => v.order.grp && v.order.grp === vs[0].order.grp), 'loaded group order is shared again');
  const t = turns(g2, vs, 70);
  ok(t.every(x => x.length >= 2), 'loaded units turn at both ends (' + t.map(x => x.length).join(',') + ')');
  step(g, 70);
  ok(g.hash() === g2.hash(), 'loaded game runs on exactly like the original');
}
// the sim's own walk back of a defensive unit after an auto fight is not a player's plain move: it still fights on
// the way (o.ret), and a fight on that walk queues the rest of it as a walk back again
{
  const g = mk(), me = unit(g, 'swordsman', A.x, A.z), foe = unit(g, 'spearman', A.x, A.z + 4, 1);
  me.stance = 'defensive';
  const o = { type: 'attack', targetId: foe.id, auto: true, ox: A.x - 6, oz: A.z, lr: 8 };
  me.order = o; g._autoEnd(me, o);
  ok(me.order && me.order.type === 'move' && me.order.ret === 1 && g._movFights(me, me.order), 'defensive walk back after an auto fight is marked ret and fights on the way');
  g._engage(me, foe);
  ok(me.order.type === 'attack' && me.queue[0] && me.queue[0].type === 'move' && me.queue[0].ret === 1, 'a fight on the walk back resumes it as a walk back');
  ok(!g._movFights(me, { type: 'move', x: 1, z: 1 }), 'a human plain move still ignores enemies');
}
// 9) attack-move group hitting a building: enemy archer shoots one soldier -> it and its neighbours switch to the archer
{
  const g = mk();
  const h = g._addBuilding('house', 1, 90, 74, true); h.hp = 600;
  const us = [];
  for (let i = 0; i < 6; i++) us.push(unit(g, 'swordsman', A.x - 1 + (i % 3), A.z + 8 - (i / 3 | 0)));
  g.cmdAttackMove(us.map(u => u.id), B.x, B.z);
  // wait until the group auto-engages the house
  let engagedH = false;
  for (let i = 0; i < 30 * 10; i++) {
    g.update(1 / 30);
    if (us.every(u => u.order && u.order.type === 'attack' && u.order.auto && u.order.targetId === h.id)) { engagedH = true; break; }
  }
  ok(engagedH, 'attack-move group auto-engaged the enemy house');
  // spawn an enemy archer outside their melee reach shooting one of them
  const arch = unit(g, 'archer', 84, 78, 1); arch.hp = 120; arch.stance = 'hold';
  g.cmdAttack([arch.id], us[0].id);
  let switched = new Set();
  for (let i = 0; i < 30 * 8; i++) {
    g.update(1 / 30);
    for (const u of us) if (u.order && u.order.type === 'attack' && u.order.targetId === arch.id) switched.add(u.id);
    if (switched.size === us.length) break;
  }
  ok(switched.has(us[0].id), 'soldier hit while auto-attacking building switches to the enemy archer');
  ok(switched.size >= 4, 'nearby group members also switch to help against the archer (' + switched.size + '/' + us.length + ')');
  ok(us[0].queue.some(q => q && q.type === 'move' && q.am === 1), 'paused attack-move order preserved in queue');
}
// 10) auto-targeting ignores walls for ranged non-siege, prefers real buildings over walls for melee, keeps siege targeting walls
{
  const g = mk();
  const w = g._addBuilding('wall', 1, 88, 70, true);
  const h = g._addBuilding('house', 1, 88, 74, true);
  const sw = unit(g, 'swordsman', 88, 67);
  const ar = unit(g, 'archer', 86, 67);
  const rm = unit(g, 'ram', 90, 67);
  ok(g._acquire(sw, 12) === h, 'melee prefers real building over nearer wall');
  ok(g._acquire(ar, 12) === h, 'archer picks real building over wall');
  ok(g._acquire(rm, 12, false, true) === w, 'ram still picks nearest wall');
  // with only a wall in range: archer ignores it, melee falls back to it, explicit cmdAttack still works
  g._kill(h, null);
  ok(g._acquire(ar, 12) === null, 'ranged non-siege ignores lone enemy wall on auto-acquire');
  ok(g._acquire(sw, 12) === w, 'melee falls back to wall when no other building is in range');
  ok(g.cmdAttack([ar.id], w.id) && ar.order && ar.order.targetId === w.id, 'explicit cmdAttack on wall still works for archer');
}
// 11) shift-queued patrol builds a multi-waypoint loop (P0 -> P1 -> P2 -> P0), survives combat engagement and save/load
{
  const g = mk();
  const u = unit(g, 'knight', 80, 70);
  g.cmdPatrol([u.id], 90, 70, false);
  g.cmdPatrol([u.id], 90, 80, true);
  g.cmdPatrol([u.id], 80, 80, true);
  ok(u.order && u.order.pat && Array.isArray(u.order.wp) && u.order.wp.length === 4, 'shift-queued patrol stored 4 waypoints (' + (u.order && u.order.wp ? u.order.wp.length : 0) + ')');
  const seen = [false, false, false, false];
  const pts = [[80, 70], [90, 70], [90, 80], [80, 80]];
  // put an enemy near P2 so _engage interrupts and resumes the patrol loop
  const foe = unit(g, 'villager', 90, 80, 1); foe.hp = 10;
  for (let i = 0; i < 600; i++) {
    g.update(0.05);
    for (let k = 0; k < 4; k++) if (Math.hypot(u.x - pts[k][0], u.z - pts[k][1]) < 2.2) seen[k] = true;
  }
  ok(foe.dead, 'multi-waypoint patrol killed enemy along the route');
  ok(seen.every(Boolean), 'unit visited all 4 patrol waypoints and looped back (' + seen.join(',') + ')');
  ok(u.order && u.order.pat && u.order.wp && u.order.wp.length === 4, 'patrol waypoints preserved after combat');

  // F7: shift-patrol appended during return leg keeps [origin, far, new] loop order
  const g2 = mk();
  const k = unit(g2, 'knight', 80.5, 70.5);
  g2.cmdPatrol([k.id], 90.5, 70.5, false);
  for (let i = 0; i < 200 && !(k.order && k.order.fl); i++) g2.update(0.05);
  ok(k.order && k.order.fl === 1, 'patrol reached far end and flipped to return leg');
  g2.cmdPatrol([k.id], 90.5, 80.5, true);
  const wp = k.order && k.order.wp;
  ok(wp && wp.length === 3 && Math.abs(wp[0][0] - 80.5) < 0.5 && Math.abs(wp[1][0] - 90.5) < 0.5 && Math.abs(wp[2][1] - 80.5) < 0.5 && k.order.wi === 0,
    'shift-patrol during return leg keeps [A, B, C] order with wi=0 (' + JSON.stringify(wp) + ', wi=' + (k.order && k.order.wi) + ')');
}
// 12) auto-targeting priority: enemy soldiers > villagers > active defensive buildings (tower/castle) > other buildings (incl. TC) > walls
{
  const g = mk();
  const sw = unit(g, 'swordsman', 80, 70);
  const wall = g._addBuilding('wall', 1, 82, 70, true);
  const house = g._addBuilding('house', 1, 84, 70, true);
  const tc = g._addBuilding('towncenter', 1, 84, 74, true);
  const tower = g._addBuilding('tower', 1, 88, 70, true);
  const vil = unit(g, 'villager', 83, 70, 1);
  const foe = unit(g, 'archer', 89, 70, 1);
  g.update(0.05);   // populate spatial grid
  ok(g._acquire(sw, 14) === foe, 'auto-acquire prefers enemy soldier over nearer villager/tower/TC/house/wall');
  g._kill(foe, null); g.update(0.05);
  ok(g._acquire(sw, 14) === vil, 'auto-acquire prefers villager over tower/TC/house/wall');
  g._kill(vil, null); g.update(0.05);
  ok(g._acquire(sw, 14) === tower, 'auto-acquire prefers active defensive tower over nearer TC/house/wall');
  g._kill(tower, null); g.update(0.05);
  ok(g._acquire(sw, 14) === house, 'auto-acquire treats TC as ordinary building and picks nearer house over TC/wall');
  g._kill(house, null); g.update(0.05);
  ok(g._acquire(sw, 14) === tc, 'auto-acquire prefers TC over nearer wall');
  g._kill(tc, null); g.update(0.05);
  ok(g._acquire(sw, 14) === wall, 'auto-acquire falls back to wall only when nothing else is in range');
}
if (fails.length) { console.log('FAIL', fails); process.exit(1); } else console.log('ALL OK');
