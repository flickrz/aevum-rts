// The victory rule (owner 2026-11-20, restored 2026-11-29): a player is out when every building that trains units is
// gone; leftover units, villagers included, do not keep them in. node test/win-rule-test.mjs
import { Game, LEFT_DEFEAT_S } from '../src/sim/game.js';
const fails = []; const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };
const step = (g, s) => { for (let i = 0; i < Math.round(s * 30); i++) g.update(1 / 30); };
const mk = () => { const g = new Game({ mapSize: 256, mapType: 'plains', enemies: 1, difficulty: 'easy', startAge: 0, sandbox: false, seed: 11 }); g.ais.length = 0; return g; };

// 1) the rival loses every building but keeps its villagers: it is out and the human wins
{
  const g = mk(), p1 = g.players[1];
  for (const b of g.buildings) if (b.owner === 1 && !b.dead) g._kill(b);
  const vill = g.units.filter(u => u.owner === 1 && !u.dead && u.type === 'villager').length;
  step(g, 3);
  ok(vill > 0, 'the rival still has villagers (' + vill + ')');
  ok(p1.defeated, 'a rival with villagers but no unit-producing building is defeated');
  ok(!!g.over && g.over.won === true, 'the match ends with a win for the human');
}
// 2) the rival keeps a town center: not out
{
  const g = mk(), p1 = g.players[1];
  for (const b of g.buildings) if (b.owner === 1 && !b.dead && b.type !== 'towncenter') g._kill(b);
  for (const u of g.units) if (u.owner === 1 && !u.dead) g._kill(u);
  step(g, 3);
  ok(!p1.defeated && !g.over, 'a rival with only a town center left is still in');
}
// 3) the human loses every building but keeps villagers: the match is lost
{
  const g = mk(), p0 = g.players[0];
  for (const b of g.buildings) if (b.owner === 0 && !b.dead) g._kill(b);
  step(g, 3);
  ok(p0.defeated && !!g.over && g.over.won === false, 'the human with villagers but no building loses');
}
// 4) watching map after single-player loss still tracks remaining AI defeats without overwriting g.over
{
  const g = new Game({
    mapSize: 256, mapType: 'plains', enemies: 2, difficulty: 'easy', startAge: 0, sandbox: false, seed: 11, spFfa: true,
    players: [
      { kind: 'human', team: 1, name: 'Human' },
      { kind: 'ai', team: 2, difficulty: 'easy' },
      { kind: 'ai', team: 3, difficulty: 'easy' },
    ],
  });
  g.ais.length = 0;
  let overEvents = 0; const defs = [];
  g.events.on('gameOver', () => overEvents++);
  g.events.on('playerDefeated', (e) => defs.push(e.id));
  for (const b of [...g.buildings]) if (b.owner === 0 && !b.dead) g._kill(b);
  step(g, 3);
  ok(!!g.over && g.over.won === false && overEvents === 1, 'human loss ends match once (won=false)');
  // player clicks Watch Map (spectate=true) and AI 1 is destroyed while spectating
  g.spectate = true;
  for (const b of [...g.buildings]) if (b.owner === 1 && !b.dead) g._kill(b);
  step(g, 3);
  ok(g.players[1].defeated && defs.includes(1), 'remaining AI defeat is still tracked after game.over');
  ok(g.over.won === false && overEvents === 1, 'game.over result is not overwritten and gameOver does not re-fire');
}
// 5) MP opponent leaves: grace period allows reconnect, after LEFT_DEFEAT_S leaver is defeated and remaining human wins
{
  const mkMp = () => new Game({
    mapSize: 256, mapType: 'plains', startAge: 0, sandbox: false, seed: 11, mp: true, me: 0,
    players: [
      { kind: 'human', team: 1, name: 'Stayer' },
      { kind: 'human', team: 2, name: 'Leaver' },
    ],
  });
  const g = mkMp();
  let defId = -1, overEv = null;
  g.events.on('playerDefeated', (e) => { defId = e.id; });
  g.events.on('gameOver', (e) => { overEv = e; });
  step(g, 2);
  ok(g.markLeft(1) === true && g.players[1].left === true, 'markLeft marks disconnected human');
  step(g, LEFT_DEFEAT_S - 5);
  ok(!g.players[1].defeated && !g.over, 'leaver is not defeated before grace period expires');
  step(g, 8);
  ok(g.players[1].defeated && defId === 1, 'leaver is marked defeated after grace period');
  ok(!!g.over && g.over.won === true && g.over.winnerTeam === 1 && overEv && overEv.won === true, 'remaining human wins with winnerTeam set');
  // reconnect during grace period (applyResume) cancels defeat
  const g2 = mkMp();
  step(g2, 2);
  g2.markLeft(1);
  step(g2, 10);
  g2.applyResume({ humans: [0, 1] });
  step(g2, LEFT_DEFEAT_S + 5);
  ok(!g2.players[1].left && !g2.players[1].defeated && !g2.over, 'reconnected human via applyResume is not defeated');
  // F12: idle absent humans on saved MP continue stay idle (not forfeited), and old saves with left=true and no leftT do not forfeit
  const g3 = mkMp();
  g3.applyResume({ humans: [0], idle: [1] });
  step(g3, LEFT_DEFEAT_S + 10);
  ok(g3.players[1].left && g3.players[1].idle && !g3.players[1].defeated && !g3.over, 'applyResume idle absent human is not forfeited after grace period');
  const g4 = mkMp();
  g4.players[1].left = true; delete g4.players[1].leftT;
  step(g4, 5);
  ok(!g4.players[1].defeated && !g4.over, 'legacy save with left=true and no leftT is not immediately forfeited');
}
if (fails.length) { console.log('\nWIN RULE FAIL: ' + fails.length); process.exit(1); }
console.log('\nWIN RULE OK');
