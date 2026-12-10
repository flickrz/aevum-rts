// Surrender / resign (cmdSurrender): lockstep command, forged owner guard, 1v1 and 2v2 sync.
// Run: node test/surrender-test.mjs
import { readFileSync } from 'node:fs';
import { Game, CMD_METHODS } from '../src/sim/game.js';
import { NetSession, METHODS, STEP } from '../src/net/session.js';

let failed = 0;
const ok = (c, m) => { if (c) console.log('  ok   ' + m); else { failed++; console.log('  FAIL ' + m); } };

ok(CMD_METHODS.includes('cmdSurrender') && METHODS.includes('cmdSurrender'), 'cmdSurrender is in CMD_METHODS and session METHODS');
ok(CMD_METHODS.length === METHODS.length && CMD_METHODS.every(m => METHODS.includes(m)), 'CMD_METHODS and session METHODS match exactly');
{
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  ok(/const\s+NET_METHODS\s*=\s*CMD_METHODS\b/.test(mainSrc), 'main.js NET_METHODS shares Game CMD_METHODS (no missing wrapped commands)');
}

// 1) 1v1 single player surrender
{
  const g = new Game({ mapSize: 192, mapType: 'plains', enemies: 1, difficulty: 'easy', startAge: 0, sandbox: false, seed: 21 });
  g.ais.length = 0;
  const tc = g.buildingsOf(0).find(b => b.type === 'towncenter');
  g.train(tc.id, 'villager');
  const r = g.cmdSurrender(0);
  ok(r === true, 'cmdSurrender succeeds for active player');
  ok(g.players[0].defeated === true, 'player 0 is marked defeated');
  ok(tc.dead === true && g.buildingsOf(0).length === 0 && g.unitsOf(0).length === 0, 'surrendered player buildings and units are removed');
  ok(g.buildingsOf(1).length > 0 && g.unitsOf(1).length > 0, 'opponent buildings and units remain intact');
  ok(!!g.over && g.over.won === false && g.over.winnerTeam === g.teamOf(1), '1v1 match ends with opponent team winning');
  ok(g.reveal === true, 'map revealed for surrendered local player');
  ok(g.cmdSurrender(0) === false, 'surrendering a second time is refused');
}

// 2) 2v2 multiplayer sync + forged owner guard + armed base removed + post-surrender command rejection
{
  const cfg = {
    mapSize: 192, mapType: 'plains', startAge: 1, sandbox: false, seed: 33, mp: true,
    players: [
      { kind: 'human', name: 'A', team: 1 },
      { kind: 'human', name: 'B', team: 1 },
      { kind: 'human', name: 'C', team: 2 },
      { kind: 'human', name: 'D', team: 2 },
    ],
  };
  const a = new Game({ ...cfg, me: 0 }), b = new Game({ ...cfg, me: 2 });
  for (let i = 0; i < 60; i++) { a.update(1 / 30); b.update(1 / 30); }
  // also shelter villagers inside TC before surrender to ensure garrisoned units are cleaned up too
  a.execCommand(0, 'cmdTownBell', []); b.execCommand(0, 'cmdTownBell', []);
  for (let i = 0; i < 120; i++) { a.update(1 / 30); b.update(1 / 30); }
  const v0 = a.unitsOf(0)[0];
  // forged owner: player 0 tries to surrender player 2 -> must surrender player 0 only
  const rA = a.execCommand(0, 'cmdSurrender', [2]);
  const rB = b.execCommand(0, 'cmdSurrender', [2]);
  ok(rA === true && rB === true, 'execCommand cmdSurrender accepted on both peers');
  ok(a.players[0].defeated && !a.players[2].defeated, 'forged owner ignored (player 0 surrendered, not player 2)');
  ok(a.buildingsOf(0).length === 0 && a.unitsOf(0).length === 0 && b.buildingsOf(0).length === 0 && b.unitsOf(0).length === 0, 'all surrendered buildings and units (incl. garrisoned) removed on every peer');
  ok(a.buildingsOf(1).length > 0 && a.unitsOf(1).length > 0, 'teammate base and units remain untouched');
  ok(!a.over && !b.over, '2v2 continues while teammate still stands');
  ok(a.reveal === true && !b.reveal, 'only surrendered peer gets reveal');
  ok(a.execCommand(0, 'cmdMove', [[v0.id], v0.x + 3, v0.z]) === false && a.execCommand(0, 'placeBuilding', [0, 'house', 20, 20, [], false]) === false, 'defeated player cannot issue further commands');
  for (let i = 0; i < 60; i++) { a.update(1 / 30); b.update(1 / 30); }
  ok(a.hash() === b.hash(), 'both peers stay in sync after surrender (' + a.hash() + ')');
  // teammate B surrenders -> team 2 wins
  a.execCommand(1, 'cmdSurrender', []);
  b.execCommand(1, 'cmdSurrender', []);
  ok(a.buildingsOf(1).length === 0 && a.unitsOf(1).length === 0, 'teammate entities also removed on surrender');
  ok(!!a.over && a.over.won === false && !!b.over && b.over.won === true, 'team 2 wins once both team 1 players surrender');
  ok(a.hash() === b.hash(), 'hashes match at match end');
}

// 3) refused in sandbox & tutorial
{
  const s = new Game({ mapSize: 192, mapType: 'plains', enemies: 1, sandbox: true, seed: 7 });
  ok(s.cmdSurrender(0) === false, 'surrender refused in sandbox');
  const t = new Game({ mapSize: 192, mapType: 'plains', enemies: 1, tutorial: true, seed: 41017 });
  ok(t.cmdSurrender(0) === false, 'surrender refused in tutorial');
}

// 4) Full lockstep MP surrender through wrapped game.cmdSurrender() (regression for f114d371f desync)
{
  const clock = {
    t: 0, timers: [], id: 1,
    now() { return this.t; },
    setInterval(fn, ms) { const id = this.id++; this.timers.push({ id, fn, ms, at: this.t + ms }); return id; },
    clearInterval(id) { this.timers = this.timers.filter(x => x.id !== id); },
    fire() { for (const x of this.timers.slice()) while (x.at <= this.t && this.timers.includes(x)) { x.at += x.ms; x.fn(); } },
  };
  const rooms = new Map(), queue = [];
  class Mem {
    constructor(id) { this.id = id; this.h = new Map(); this.pf = []; this.room = null; this.closed = false; }
    async connect(room) { this.room = room; let r = rooms.get(room); if (!r) rooms.set(room, r = new Set()); for (const o of r) o._peers({ joined: [this.id], left: [] }); r.add(this); }
    _peers(ch) { ch.peers = [...rooms.get(this.room)].filter(o => o !== this).map(o => o.id); for (const f of this.pf) f(ch); }
    send(topic, data) { if (this.closed || !this.room) return; for (const o of rooms.get(this.room)) if (o !== this) queue.push({ to: o, from: this.id, topic, data: JSON.parse(JSON.stringify(data)) }); }
    on(topic, fn) { if (!this.h.has(topic)) this.h.set(topic, []); this.h.get(topic).push(fn); }
    peers() { return [...rooms.get(this.room)].filter(o => o !== this).map(o => o.id); }
    onPeers(fn) { this.pf.push(fn); }
    close() { if (this.closed) return; this.closed = true; const r = rooms.get(this.room); if (r) { r.delete(this); for (const o of r) o._peers({ joined: [], left: [this.id] }); } }
  }
  const pump = async (ms) => {
    const end = clock.t + ms;
    while (clock.t < end) {
      clock.t += 20;
      for (const m of queue.splice(0)) if (!m.to.closed) for (const f of m.to.h.get(m.topic) || []) f(m.data, m.from);
      clock.fire();
      for (let i = 0; i < 3; i++) await Promise.resolve();
    }
  };
  const s0 = new NetSession(new Mem('p0'), { clock, name: 'Host' });
  const s1 = new NetSession(new Mem('p1'), { clock, name: 'Guest1' });
  const s2 = new NetSession(new Mem('p2'), { clock, name: 'Guest2' });
  const games = new Map();
  let desyncs = 0;
  for (const s of [s0, s1, s2]) {
    s.on('desync', () => desyncs++);
    s.on('start', ({ cfg }) => {
      const g = new Game(Object.assign({ mapSize: 128, startAge: 0, sandbox: false }, cfg, { mp: true }));
      // Same wrapper pattern as main.js wrapNetCommands(game) using CMD_METHODS
      for (const m of CMD_METHODS) {
        const orig = Game.prototype[m];
        if (typeof orig !== 'function') continue;
        g[m] = function (...args) {
          if (g.__inSim) return orig.apply(g, args);
          const mp = g.players && g.players[g.me];
          if (mp && (mp.spectator || mp.defeated)) return false;
          s.issue(m, args);
          return true;
        };
      }
      games.set(s, g);
    });
  }
  await s0.host({ mapSize: 128, mapType: 'plains', startAge: 0 });
  const j1 = s1.join(s0.code), j2 = s2.join(s0.code);
  await pump(600); await Promise.all([j1, j2]);
  s0.setSlot(0, { team: 1 }); s0.setSlot(1, { team: 1 }); s0.setSlot(2, { team: 2 });
  s0.setReady(true); s1.setReady(true); s2.setReady(true);
  await pump(300);
  s0.start();
  await pump(400);
  const g0 = games.get(s0), g1 = games.get(s1), g2 = games.get(s2);
  ok(!!(g0 && g1 && g2), '3-player MP session started');
  const stepAll = async (ticks) => {
    for (let i = 0; i < ticks; i++) {
      clock.t += Math.round(STEP * 1000);
      for (const m of queue.splice(0)) if (!m.to.closed) for (const f of m.to.h.get(m.topic) || []) f(m.data, m.from);
      clock.fire();
      s0.advance(g0, STEP); s1.advance(g1, STEP); s2.advance(g2, STEP);
      for (let k = 0; k < 2; k++) await Promise.resolve();
    }
  };
  await stepAll(30);
  // Player 0 surrenders via wrapped g0.cmdSurrender(0) (just like UI _askSurrender does)
  g0.cmdSurrender(0);
  // Immediately after clicking surrender, local state must NOT have diverged yet (waiting for lockstep turn)
  ok(!g0.players[0].defeated, 'wrapped cmdSurrender does not defeat locally before lockstep turn');
  await stepAll(180); // crosses HASH_EVERY (turn 50 -> tick 150)
  ok(g0.players[0].defeated && g1.players[0].defeated && g2.players[0].defeated, 'all 3 peers defeat player 0 on the same lockstep turn');
  ok(g0.buildingsOf(0).length === 0 && g1.buildingsOf(0).length === 0 && g2.buildingsOf(0).length === 0, 'player 0 buildings cleared on all 3 peers');
  ok(g0.hash() === g1.hash() && g1.hash() === g2.hash(), 'all 3 peers have bit-identical hashes after lockstep surrender');
  ok(desyncs === 0, 'zero desync events fired (' + desyncs + ')');
  // Verify per-team fog grids (_tv) match between surrendered peer and non-surrendered peer
  const tv0 = g0._tv.get(g0.teamOf(0)), tv1 = g1._tv.get(g1.teamOf(0));
  let tvDiff = 0;
  for (let i = 0; i < tv0.length; i++) if (tv0[i] !== tv1[i]) tvDiff++;
  ok(tvDiff === 0, 'team vision grid (_tv) matches across peers after surrender');
  s0.close(); s1.close(); s2.close();
}

console.log(failed ? failed + ' FAILED' : 'ALL OK');
process.exit(failed ? 1 : 0);
