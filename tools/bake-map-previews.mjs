// Aevum - bakes the "Yeni Oyun" map pictures (src/ui/map-preview.js) into assets/map-previews/<type>.json, so the
// setup screen paints them at once instead of running a whole map script per card (owner 2026-12-12: "minik ikon gibi
// bir şey olacak bunlar"). Run again whenever the map generator changes:  node tools/bake-map-previews.mjs
// Per type and enemy count (1..7): one byte per tile, deflated and base64'd, plus the mines and start spots.
//   byte < 128: ground tile (tile << 4) | light (0..15; for rock the snow level instead)
//   byte >= 128: a tree, 128 + its colour pick (0..6)
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { Game } from '../src/sim/game.js';
import { SIZE, SEED, PREVIEW_TYPES, encodeTiles } from '../src/ui/map-preview-data.js';

const out = fileURLToPath(new URL('../assets/map-previews/', import.meta.url));
mkdirSync(out, { recursive: true });
for (const type of PREVIEW_TYPES) {
  const per = {};
  for (let enemies = 1; enemies <= 7; enemies++) {
    const g = new Game({ mapSize: SIZE, enemies, difficulty: 'easy', startRes: 'normal', startAge: 0, sandbox: true, seed: SEED, mapType: type });
    const res = [];
    for (const e of g.entities.values()) {
      if (e.kind !== 'resource' || e.dead) continue;
      const k = e.type === 'tree' ? 1 : e.type === 'gold' ? 2 : e.type === 'stone' ? 3 : 0;
      if (k) res.push(e.x, e.z, k, e.id);
    }
    const { bytes, mines } = encodeTiles({ N: g.map.size, tiles: g.map.tiles, heights: g.map.heights, res });
    per[enemies] = { N: g.map.size, px: deflateRawSync(bytes, { level: 9 }).toString('base64'), mines, spots: g.players.map((p) => [p.startX || 0, p.startZ || 0]) };
    process.stdout.write('.');
  }
  const json = JSON.stringify(per);
  writeFileSync(out + type + '.json', json);
  console.log(' ' + type, (json.length / 1024).toFixed(0) + ' KB');
}
