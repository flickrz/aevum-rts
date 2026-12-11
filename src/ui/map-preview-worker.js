// Aevum - builds the map data of a setup-screen preview off the main thread (each map script run takes ~1 s at the
// preview size; on the page it froze the setup screen). Returns only plain arrays; map-preview.js paints them.
import { Game } from '../sim/game.js';

self.onmessage = (ev) => {
  const { id, type, enemies, size, seed } = ev.data || {};
  try {
    const g = new Game({ mapSize: size, enemies, difficulty: 'easy', startRes: 'normal', startAge: 0, sandbox: true, seed, mapType: type });
    const map = g.map, res = [];
    for (const e of g.entities.values()) {
      if (e.kind !== 'resource' || e.dead) continue;
      const k = e.type === 'tree' ? 1 : e.type === 'gold' ? 2 : e.type === 'stone' ? 3 : 0;
      if (k) res.push(e.x, e.z, k, e.id);
    }
    const tiles = Uint8Array.from(map.tiles), heights = Float32Array.from(map.heights);
    const spots = g.players.map((p) => [p.startX || 0, p.startZ || 0]);
    self.postMessage({ id, ok: true, N: map.size, tiles, heights, res, spots }, [tiles.buffer, heights.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, err: String(err && err.message || err) });
  }
};
