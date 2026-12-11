// Aevum - map scripts (owner 2026-12-11: "her bölüm güzel bir manzara gibi hissettirsin"). A script builds the whole
// landscape of one map type from scratch, step by step like a random-map script: lay the base ground, run the great
// river, paint its floodplain, raise dune fields and mesas, drop oases and groves, then clear the town grounds. It
// writes tile types and vertex heights; the generator then places towns and resources as on every map.
// Part of the simulation: seeded integer RNG and dmath only (no Math.sin/cos/hypot/pow), same map on every client.
import { dsin, dcos, dhypot } from './dmath.js';

// tile types (as in game.js): 0 grass, 1 dry ground, 2 sand bank, 3 shallow (ford), 4 deep water, 5 rock, 6 forest
const rngOf = (seed) => {
  let st = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) | 0;
  return () => { st = (st + 0x6d2b79f5) | 0; let t = Math.imul(st ^ (st >>> 15), 1 | st); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

// grow a blob of about `size` tiles from (x, z) onto tiles ok() accepts, picking the frontier at random (lumpy, natural)
function grow(N, x, z, size, ok, rnd) {
  const got = [], seen = new Uint8Array(N * N), fr = [];
  const push = (X, Z) => { if (X < 1 || Z < 1 || X >= N - 1 || Z >= N - 1) return; const k = Z * N + X; if (seen[k] || !ok(X, Z)) return; seen[k] = 1; fr.push(k); };
  push(x, z);
  while (fr.length && got.length < size) {
    const j = (rnd() * fr.length) | 0, k = fr[j]; fr[j] = fr[fr.length - 1]; fr.pop();
    got.push(k); const X = k % N, Z = (k / N) | 0;
    push(X + 1, Z); push(X - 1, Z); push(X, Z + 1); push(X, Z - 1);
  }
  return got;
}

// two-pass chamfer distance (in tiles) from every tile where src[k] is set
function distField(N, src) {
  const D = new Float32Array(N * N), R2 = 1.4142;
  for (let k = 0; k < N * N; k++) D[k] = src[k] ? 0 : 1e9;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const k = z * N + x; let d = D[k];
    if (x > 0) d = Math.min(d, D[k - 1] + 1);
    if (z > 0) { d = Math.min(d, D[k - N] + 1); if (x > 0) d = Math.min(d, D[k - N - 1] + R2); if (x < N - 1) d = Math.min(d, D[k - N + 1] + R2); }
    D[k] = d;
  }
  for (let z = N - 1; z >= 0; z--) for (let x = N - 1; x >= 0; x--) {
    const k = z * N + x; let d = D[k];
    if (x < N - 1) d = Math.min(d, D[k + 1] + 1);
    if (z < N - 1) { d = Math.min(d, D[k + N] + 1); if (x < N - 1) d = Math.min(d, D[k + N + 1] + R2); if (x > 0) d = Math.min(d, D[k + N - 1] + R2); }
    D[k] = d;
  }
  return D;
}

// tile heights -> vertex heights (a vertex next to water takes the lowest, so shores stay under the waterline)
function toVertices(N, V, TH, TT, heights) {
  for (let vz = 0; vz < V; vz++) for (let vx = 0; vx < V; vx++) {
    let s = 0, n = 0, lo = 9, wet = false;
    for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= 0; dx++) {
      const x = vx + dx, z = vz + dz; if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const k = z * N + x, h = TH[k]; s += h; n++; if (h < lo) lo = h; if (TT[k] === 3 || TT[k] === 4) wet = true;
    }
    heights[vz * V + vx] = n ? (wet ? lo : s / n) : 0.9;
  }
}

function blur(N, TH, TT, passes) {
  const tmp = new Float32Array(N * N);
  for (let p = 0; p < passes; p++) {
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const k = z * N + x; if (TT[k] === 3 || TT[k] === 4) { tmp[k] = TH[k]; continue; }
      let s = TH[k] * 4, n = 4;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= N || Z >= N) continue; const j = Z * N + X; if (TT[j] === 3 || TT[j] === 4) continue; s += TH[j]; n++; }
      tmp[k] = s / n;
    }
    TH.set(tmp);
  }
}

// Nile Valley: one great river winding across open desert, a green floodplain along it with groves, fords for
// crossing, dune seas and flat-topped mesas out in the sand, a few palm oases
export function scriptNile({ N, V, seed, starts, heights, tiles, vn, fbm, sstep }) {
  const rnd = rngOf(seed + 9001), TT = new Uint8Array(N * N).fill(1), TH = new Float32Array(N * N).fill(0.9);
  const sMin = (x, z) => { let m = 1e9; for (const s of starts) { const d = dhypot(x - s[0], z - s[1]); if (d < m) m = d; } return m; };

  // 1. the river: a drifting walk across the map (either axis), the try that keeps farthest from every town
  let best = null, bestD = -1;
  for (let tr = 0; tr < 40 && bestD < 24; tr++) {
    const ax = rnd() < 0.5, pts = []; let c = N * (0.35 + rnd() * 0.3), drift = (rnd() - 0.5) * 0.6, md = 1e9;
    for (let m = -3; m <= N + 3; m++) {
      drift += (rnd() - 0.5) * 0.22; drift *= 0.965; c += drift;
      if (c < N * 0.18) { c = N * 0.18; drift = Math.abs(drift); } if (c > N * 0.82) { c = N * 0.82; drift = -Math.abs(drift); }
      const x = ax ? m : c, z = ax ? c : m; pts.push([x, z]); md = Math.min(md, sMin(x, z));
    }
    if (md > bestD) { bestD = md; best = pts; }
  }
  const riv = new Uint8Array(N * N), along = new Int32Array(N * N).fill(-1), W = 2.6;
  best.forEach(([px, pz], i) => {
    for (let z = Math.floor(pz - W - 1); z <= pz + W + 1; z++) for (let x = Math.floor(px - W - 1); x <= px + W + 1; x++) {
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      if (dhypot(x + 0.5 - px, z + 0.5 - pz) <= W) { const k = z * N + x; riv[k] = 1; if (along[k] < 0) along[k] = i; }
    }
  });
  const D = distField(N, riv);

  // 2. water, banks and the floodplain (its width wanders along the river; ragged where it meets the sand)
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const k = z * N + x, d = D[k], band = 7 + vn(x / N * 4 + 31, z / N * 4 + 17, seed + 61) * 12;
    if (riv[k]) { const ford = (along[k] % 36) < 5; TT[k] = ford ? 3 : 4; TH[k] = ford ? -0.15 : -0.9; }
    else if (d < 1.6) { TT[k] = 2; TH[k] = 0.3; }
    else if (d < band) { TT[k] = 0; TH[k] = 0.5 + d / band * 0.3; }
    else if (d < band + 4 && vn(x * 0.5, z * 0.5, seed + 62) > (d - band) / 4) { TT[k] = 0; TH[k] = 0.85; }
  }
  const green = (k) => TT[k] === 0, inSand = (x, z) => TT[z * N + x] === 1;

  // 3. dune seas: long ridges across the wind, only in some stretches of desert, fading in from the valley edge
  const wa = rnd() * 3.1416, wc = dcos(wa), ws = dsin(wa);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const k = z * N + x; if (TT[k] !== 1) continue;
    const u = x * wc + z * ws, v = -x * ws + z * wc, r = 1 - Math.abs(vn(u * 0.035 + 5, v * 0.13 + 9, seed + 63) * 2 - 1);
    const mask = sstep(0.36, 0.56, fbm(x / N * 3 + 70, z / N * 3 + 70, seed + 64)), edge = sstep(4, 14, D[k]);
    TH[k] += r * r * 2.6 * mask * edge + (fbm(x / N * 9 + 90, z / N * 9, seed + 65) - 0.5) * 0.35;
  }

  // 4. mesas: lumpy flat-topped rocks with a sloping skirt, away from the valley, the towns and each other
  const mesas = [], nM = 4 + ((rnd() * 5) | 0);
  for (let m = 0, tries = 0; m < nM && tries < 400; tries++) {
    const x = 4 + ((rnd() * (N - 8)) | 0), z = 4 + ((rnd() * (N - 8)) | 0);
    if (!inSand(x, z) || D[z * N + x] < 22 || sMin(x, z) < 28 || mesas.some(q => dhypot(q[0] - x, q[1] - z) < 20)) continue;
    const top = 3.8 + rnd() * 0.8, cells = grow(N, x, z, 25 + ((rnd() * 110) | 0), (X, Z) => inSand(X, Z) && D[Z * N + X] > 16 && sMin(X, Z) > 22, rnd);
    for (const k of cells) { TT[k] = 5; TH[k] = top; }
    for (const k of cells) { const X = k % N, Z = (k / N) | 0; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const j = (Z + dz) * N + X + dx; if (TT[j] === 1) TH[j] = Math.max(TH[j], top - 1.2 - (Math.abs(dx) + Math.abs(dz)) * 0.55); } }
    mesas.push([x, z]); m++;
  }

  // 5. oases: a pond with a green ring and palms, deep in the sand
  const nO = 1 + ((rnd() * 3) | 0);
  for (let o = 0, tries = 0; o < nO && tries < 300; tries++) {
    const x = 6 + ((rnd() * (N - 12)) | 0), z = 6 + ((rnd() * (N - 12)) | 0), r = 2.2 + rnd() * 1.8;
    if (!inSand(x, z) || D[z * N + x] < 26 || sMin(x, z) < 24 || mesas.some(q => dhypot(q[0] - x, q[1] - z) < 14)) continue;
    for (let dz = -9; dz <= 9; dz++) for (let dx = -9; dx <= 9; dx++) {
      const X = x + dx, Z = z + dz; if (X < 1 || Z < 1 || X >= N - 1 || Z >= N - 1) continue;
      const k = Z * N + X; if (TT[k] === 5) continue; const d = dhypot(dx, dz) + (vn(X * 0.4, Z * 0.4, seed + 66) - 0.5) * 1.6;
      if (d < r - 0.8) { TT[k] = 4; TH[k] = -0.6; } else if (d < r) { TT[k] = 3; TH[k] = -0.12; }
      else if (d < r + 1.2) { TT[k] = 2; TH[k] = 0.3; } else if (d < r + 5) { TT[k] = vn(X * 0.7, Z * 0.7, seed + 67) > 0.45 ? 6 : 0; TH[k] = 0.6; }
    }
    o++;
  }

  // 6. groves along the floodplain, kept out of the town grounds
  const nG = Math.round(N * N / 2000);
  for (let g = 0, tries = 0; g < nG && tries < nG * 30; tries++) {
    const x = 2 + ((rnd() * (N - 4)) | 0), z = 2 + ((rnd() * (N - 4)) | 0), k = z * N + x;
    if (!green(k) || D[k] < 3 || sMin(x, z) < 20) continue;
    for (const j of grow(N, x, z, 10 + ((rnd() * 30) | 0), (X, Z) => green(Z * N + X) && D[Z * N + X] >= 2.5 && sMin(X, Z) > 18, rnd)) TT[j] = 6;
    g++;
  }

  // 7. town grounds: flat and open (no rock, wood or water) within 14, easing into the land up to 22
  for (const s of starts) for (let z = Math.max(0, s[1] - 23 | 0); z < Math.min(N, s[1] + 23); z++) for (let x = Math.max(0, s[0] - 23 | 0); x < Math.min(N, s[0] + 23); x++) {
    const k = z * N + x, d = dhypot(x + 0.5 - s[0], z + 0.5 - s[1]); if (d > 22) continue;
    if (d < 14 && TT[k] !== 0) TT[k] = 1;
    const t = sstep(13, 22, d); TH[k] = 0.9 + (TH[k] - 0.9) * t;
  }

  blur(N, TH, TT, 2);
  toVertices(N, V, TH, TT, heights);
  tiles.set(TT);
}
