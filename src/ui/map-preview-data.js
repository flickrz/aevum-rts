// Aevum - the baked map pictures' format, shared by tools/bake-map-previews.mjs (node) and map-preview.js (page).
// One byte per tile: < 128 ground, (tile << 4) | light 0..15 (for rock: its snow level); >= 128 a tree, 128 + colour pick.
export const SIZE = 192, SEED = 424242;
export const PREVIEW_TYPES = ['river', 'continent', 'highlands', 'plains', 'inlandsea', 'islands', 'nile', 'valley'];

export function encodeTiles(D) {
  const N = D.N, V = N + 1, h = D.heights, bytes = new Uint8Array(N * N), mines = [];
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = z * N + x, t = D.tiles[i] & 7;
    const hc = h[z * V + x], dx = h[z * V + x + 1] - hc, dz = h[(z + 1) * V + x] - hc;
    const lv = t === 5 ? Math.max(0, Math.min(0.7, (hc - 2) / 6)) / 0.7 : (Math.max(-0.35, Math.min(0.35, -(dx + dz) * 0.35)) + 0.35) / 0.7;
    bytes[i] = (t << 4) | Math.round(lv * 15);
  }
  for (let j = 0; j < D.res.length; j += 4) {
    const x = D.res[j], z = D.res[j + 1], kind = D.res[j + 2], id = D.res[j + 3];
    if (kind === 1) bytes[Math.min(N - 1, z | 0) * N + Math.min(N - 1, x | 0)] = 128 + ((id * 2654435761) >>> 0) % 7;
    else mines.push(Math.round(x * 2), Math.round(z * 2), kind);
  }
  return { bytes, mines };
}
