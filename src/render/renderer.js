// Aevum - world renderer: terrain, water, trees, decor, sky, lights, fog of war, camera
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fx } from './fx.js';
import { EntityView } from './entities.js';
import { Floaters } from './floaters.js';
import { OrderLines } from './orderlines.js';
import { PLAYER_COLORS, BUILDINGS } from '../data.js';
import { loadTrees, treeVersion, treeGeo, glbWarm } from './glb-models.js';

const HORIZON = 0xc4dcee;
const ZENITH = 0x3a7bd0;
const FOG_DENSITY = 0.0034;
// Climates (view only: the simulation never sees them). cfg.climate picks one; 'random' / missing is resolved
// from the map seed, so every client of a match sees the same. Colours are hex; atmo tints the age skies.
export const CLIMATES = {
  // (owner 2026-12-11, style trial after his reference picture) warm painterly look: olive greens broken by big
  // ochre-orange patches, warm pines, a low warm sun with cool teal shadows and a minty haze
  temperate: { name: 'Ilıman', grass: 0x5f9a45, forest: 0x4f7536, grass2: 0x86ab4c, grass3: 0x4f8a42, dry: 0xc98544, dryAt: 0.46, dryK: 5, dryEdge: 0.3, sand: 0xe0c48a,
    leaf: [0x6aa83c, 0x8fb447, 0x5a9236, 0xb0b84a], pine: [0x2f6b3a, 0x3a7a44, 0x285c38, 0x44804a], blade: [0x7fbf45, 0x9ccc50, 0x66a83c, 0xb5c95a],
    flowers: [0xffffff, 0xffd84a, 0xff7a8a, 0xb48cff, 0xff9a3a], flowerMul: 1, hill: [0x6da23d, 0x8fb84c, 0x4f8434], atmo: { h: 0xc8e2d0, z: 0x5fb3c6, s: 0xfff4e6, mix: 0.75 }, fog: 1.15, hemi: [0x8fd0d0, 0x6a4a3a], hemiI: 0.78, sunK: 1.3,
    deep: 0x14507a, shallow: 0x4fc0c8, mm: [[79, 125, 58], [47, 90, 44]] },
  spring: { name: 'İlkbahar', grass: 0x6fb83e, forest: 0x4a8a34, grass2: 0x8fd052, grass3: 0x58a63a, dry: 0x9fbf55, sand: 0xdccb92,
    leaf: [0x7cc04a, 0xf2a6c6, 0x98d058, 0xf7d0e0], pine: [0x2f6b3a, 0x3a7a44, 0x2d6a3e, 0x44804a], blade: [0x86c84a, 0xa4d658, 0x6cb440, 0xbcd862],
    flowers: [0xffffff, 0xffe066, 0xff8aa8, 0xc49cff, 0xff6fa8, 0xfff2a0], flowerMul: 2.2, hill: [0x72b043, 0x96c955, 0x57903a], atmo: { h: 0xd4e8f4, mix: 0.35 }, fog: 0.9,
    deep: 0x16587e, shallow: 0x58c8cc, mm: [[86, 140, 62], [54, 104, 48]] },
  autumn: { name: 'Sonbahar', grass: 0x8f9a3e, forest: 0x6a6a32, grass2: 0xb0a24c, grass3: 0x76843a, dry: 0xc0a050, sand: 0xd8c288,
    leaf: [0xd4762c, 0xc4482a, 0xe2a83a, 0xb86a2a], pine: [0x34613a, 0x3d6a40, 0x2c5636, 0x4a7446], blade: [0xa8a048, 0xc0a850, 0x8c9440, 0xd0b058],
    flowers: [0xffb040, 0xe8702a, 0xf0d060], flowerMul: 0.6, hill: [0x93963f, 0xb3a24c, 0x6f7a36], atmo: { h: 0xe8d2b4, z: 0x5a86b8, s: 0xffd6a2, mix: 0.55 }, fog: 1.1,
    deep: 0x1d4c6a, shallow: 0x5aa6aa, mm: [[128, 128, 60], [96, 92, 48]] },
  winter: { name: 'Kış', grass: 0xe6edf1, forest: 0xc9d5d8, grass2: 0xf5f9fc, grass3: 0xd2dde2, dry: 0xb8c4bc, sand: 0xd8dcd6, snowy: true,
    leaf: [0xc8d2cf, 0xa9b5ad, 0xdbe3e0, 0x8f9a8c], pine: [0x2f5844, 0x3a6650, 0x2a4e3e, 0x46705a], blade: [0xb9c6c2, 0xcfd9d6, 0xa4b2aa, 0xe2e9e8],
    flowers: [0xffffff], flowerMul: 0, hill: [0xe1e9ee, 0xf3f7fa, 0xc5d1d6], atmo: { h: 0xe2eaf0, z: 0x6f93bd, s: 0xeef4ff, mix: 0.7 }, fog: 1.35,
    deep: 0x2a5874, shallow: 0x8cc2cc, mm: [[214, 222, 228], [178, 192, 196]] },
  arid: { name: 'Kurak', sandy: true, dryAt: -9, grass: 0xc7ad6a, forest: 0x9a8c4e, grass2: 0xd8c17e, grass3: 0xa89a58, dry: 0xd2b066, sand: 0xe4cc8e,
    leaf: [0x8a9a4a, 0x9fa856, 0x76863e, 0xb0aa5c], pine: [0x5c6e3a, 0x667840, 0x52643a, 0x748048], blade: [0xc4b468, 0xd6c278, 0xa89c56, 0xe0cc84],
    flowers: [0xffd84a, 0xff9a3a], flowerMul: 0.25, hill: [0xc6aa68, 0xd8bf7c, 0xa48f56], atmo: { h: 0xeadab4, z: 0x5f8fc6, s: 0xffe4b8, mix: 0.6 }, fog: 1.15,
    deep: 0x1a5470, shallow: 0x5cc0bc, mm: [[190, 168, 104], [150, 136, 82]] },
  // (owner 2026-12-11: every map should feel like a real place) region themes
  mediterranean: { name: 'Akdeniz', grass: 0x9aa65a, forest: 0x6b7a3e, grass2: 0xb3b468, grass3: 0x7f9048, dry: 0xc8b27a, sand: 0xeadcae,
    leaf: [0x6f8a4a, 0x8a9c5a, 0x5c7840, 0x9aa868], pine: [0x34552e, 0x3e6236, 0x2e4c2a, 0x4a6a3c], blade: [0xb0ac66, 0xc4bc72, 0x98985a, 0xd2c47e],
    flowers: [0xffffff, 0xe8b0ff, 0xffd84a, 0xff7a5a], flowerMul: 0.8, hill: [0xa8a868, 0xc2b87a, 0x8a8f54], atmo: { h: 0xf2e6c8, z: 0x4f8fd0, s: 0xfff0c8, mix: 0.55 }, fog: 0.8,
    deep: 0x0f5a8c, shallow: 0x3fd0d0, mm: [[160, 162, 94], [118, 126, 70]] },
  nordic: { name: 'Kuzey', grass: 0x5f8a4a, forest: 0x3a5c3a, grass2: 0x76985a, grass3: 0x4c7642, dry: 0x8f9466, sand: 0xbab4a0,
    leaf: [0x4a7a46, 0x5c8a50, 0x3e6a3e, 0x6e9458], pine: [0x24473a, 0x2c5242, 0x1f3e34, 0x36584a], blade: [0x6c9454, 0x82a462, 0x5a8448, 0x96ac70],
    flowers: [0xffffff, 0xb0b8ff, 0xffe08a], flowerMul: 0.5, hill: [0x5e844c, 0x77955c, 0x4a6c40], atmo: { h: 0xd6e0e6, z: 0x5f86ad, s: 0xffe6c8, mix: 0.6 }, fog: 1.25,
    deep: 0x12384e, shallow: 0x4a8a94, mm: [[86, 120, 70], [56, 86, 58]] },
  nile: { name: 'Nil', noSnow: true, grass: 0x6f9a3c, forest: 0x4f7a2e, grass2: 0x86a848, grass3: 0x5e8a34, dry: 0xe8c88a, sand: 0xf0e0b0, dirt: 0xf4e0aa,
    leaf: [0x5f8a34, 0x76a03e, 0x4c7a2c, 0x8aa848], pine: [0x3c6a2c, 0x467432, 0x345e28, 0x527e38], blade: [0x86a848, 0x9ab454, 0x72963e, 0xc8b878],
    flowers: [0xffffff, 0xffd84a], flowerMul: 0.3, hill: [0xdcc08a, 0xe8d09c, 0xc4a874], atmo: { h: 0xf4e4c0, z: 0x5a96d6, s: 0xfff0c8, mix: 0.5 }, fog: 0.85,
    deep: 0x1a6080, shallow: 0x4cc0b8, mm: [[200, 180, 120], [110, 150, 60]] },
  steppe: { name: 'Bozkır', grass: 0xb0a45e, forest: 0x7c7c44, grass2: 0xc4b46a, grass3: 0x969350, dry: 0xd0b46e, sand: 0xdccaa0,
    leaf: [0x8c9a4c, 0xa0a456, 0x7a8a44, 0xb4aa5e], pine: [0x4c6438, 0x566e3e, 0x445a34, 0x627844], blade: [0xc8b468, 0xd8c276, 0xb0a05a, 0xe2cc84],
    flowers: [0xffd84a, 0xff9a3a, 0xffffff], flowerMul: 0.5, hill: [0xb4a462, 0xc8b674, 0x988e52], atmo: { h: 0xeee0c0, z: 0x6a9ad0, s: 0xffe8c0, mix: 0.5 }, fog: 0.9,
    deep: 0x1a5a78, shallow: 0x5cb8b8, mm: [[176, 164, 98], [134, 128, 74]] },
};
export const CLIMATE_KEYS = Object.keys(CLIMATES);
export function climateOf(cfg) {
  const want = cfg && cfg.climate;
  if (want && CLIMATES[want]) return want;
  let h = ((cfg && cfg.seed) | 0) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16;
  return CLIMATE_KEYS[(h >>> 0) % CLIMATE_KEYS.length];
}

// per-age atmosphere for player 0 (horizon/fog, zenith, sun colour, fog density) - subtle, blended smoothly
const AGE_ATMO = [
  { h: 0xe6d3b6, z: 0x4f84c4, s: 0xffdcae, d: 0.0037 }, // Tas Devri: warm dawn
  { h: 0xc4dcee, z: 0x3a7bd0, s: 0xffedcf, d: 0.0034 }, // Tunc Devri: clear day
  { h: 0xbad6f2, z: 0x3170d2, s: 0xfff3e0, d: 0.0032 }, // Orta Cag: crisp blue
  { h: 0xd2d4d6, z: 0x4577bc, s: 0xffe6c4, d: 0.0038 }, // Barut Cagi: powder haze
  { h: 0xe8dcc6, z: 0x4f86c8, s: 0xfff0d6, d: 0.0036 }, // Sanayi Cagi: bright day, light warm industrial haze
];
const SUN_BASE = 3.0;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TREE_CHUNK = 24;   // tiles per side of one tree draw chunk (see _buildTrees)
const WORLD_MACRO = 96;  // tiles per side of a spatial group of tree / decor chunks (frustum + shadow culled)
// The ground of a map bigger than TERRAIN_WHOLE tiles is drawn in chunks of TERRAIN_CHUNK x TERRAIN_CHUNK tiles
// that share the one set of vertices (position, normal, uv, colour) and only split the triangle list, so the
// camera skips what it does not see; the same vertices and triangles, so the same picture and no seams.
// (TERRAIN_WHOLE = Infinity: one never-culled mesh of the whole map, as before)
const TERRAIN_CHUNK = 64, TERRAIN_WHOLE = 128;

function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeDetailTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(222,222,222)';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 0; i++) {   // (owner 2026-12-11: the dots on the grass looked unnatural; off)
    const x = Math.random() * S, y = Math.random() * S;
    const v = Math.random() < 0.5 ? 255 : 120;
    g.fillStyle = `rgba(${v},${v},${v},${0.05 + Math.random() * 0.12})`;
    const r = 0.6 + Math.random() * 2.2;
    g.fillRect(x, y, r, r);
  }
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    const v = Math.random() < 0.5 ? 255 : 90;
    g.strokeStyle = `rgba(${v},${v},${v},${0.06 + Math.random() * 0.1})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 5, y - 2 - Math.random() * 5);
    g.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * S, y = Math.random() * S, r = 8 + Math.random() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const v = Math.random() < 0.5 ? 255 : 100;
    gr.addColorStop(0, `rgba(${v},${v},${v},0.10)`);
    gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// (owner 2026-12-11 style trial: "turuncu toprak dokusunu texture ile çözelim") a tileable painted soil: ochre ground,
// big soft light/dark clouds, brush dabs, clumps of darker earth, pebbles and a few dry grass strands
// (owner 2026-12-11: broadleaf trees as detailed as the pine, made in code) a painted leaf-cluster texture: many small
// leaves in light greys on transparent (the climate's leaf colour tints it), drawn on crossed cards
function makeLeafTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = Math.random;
  for (let i = 0; i < 520; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * S * 0.42, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d * 0.9;
    const v = 150 + (R() * 105 | 0) - (d / (S * 0.42)) * 50 + (y < S / 2 ? 25 : -10);
    g.save(); g.translate(x, y); g.rotate(R() * Math.PI * 2);
    g.fillStyle = 'rgb(' + Math.min(255, v) + ',' + Math.min(255, v) + ',' + Math.min(255, v) + ')';
    g.beginPath(); g.ellipse(0, 0, 9 + R() * 5, 4 + R() * 2.5, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-8, 0); g.lineTo(8, 0); g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// crown of leaf cards: per cluster [x, y, z, r] two crossed upright cards and one flat card (seen from the RTS camera)
function leafCards(clusters) {
  const gs = [];
  clusters.forEach(([x, y, z, r], i) => {
    const a = i * 1.7;
    gs.push(new THREE.PlaneGeometry(r * 2, r * 2).rotateY(a).translate(x, y, z));
    gs.push(new THREE.PlaneGeometry(r * 2, r * 2).rotateY(a + Math.PI / 2).translate(x, y, z));
    gs.push(new THREE.PlaneGeometry(r * 2.1, r * 2.1).rotateX(-Math.PI / 2).rotateY(a).translate(x, y + r * 0.15, z));
  });
  return gs;
}

function makeDryTexture() {
  // (owner 2026-12-11, third reference) a calm terracotta: almost flat, faint soft horizontal streaks and a fine grain
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = Math.random;
  g.fillStyle = '#a2582f'; g.fillRect(0, 0, S, S);   // (darker than the target: the sun lifts it to the reference's terracotta)
  const wrap = (fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); fn(); g.restore(); } };
  g.filter = 'blur(6px)';
  for (let k = 0; k < 60; k++) { const x = R() * S, y = R() * S, w = 80 + R() * 220, h = 4 + R() * 12, lt = R() < 0.5;
    wrap(() => { g.fillStyle = lt ? 'rgba(190,118,72,0.13)' : 'rgba(136,72,40,0.11)'; g.beginPath(); g.ellipse(x, y, w, h, (R() - 0.5) * 0.12, 0, Math.PI * 2); g.fill(); }); }
  g.filter = 'none';
  const im = g.getImageData(0, 0, S, S), p = im.data;
  for (let i = 0; i < p.length; i += 4) { const v = (R() - 0.5) * 10; p[i] += v; p[i + 1] += v; p[i + 2] += v; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const SKY_VERT = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = `
uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunDir; uniform float uSkyDim;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
  float s = max(dot(d, uSunDir), 0.0);
  col += vec3(1.0, 0.85, 0.6) * (pow(s, 350.0) * 2.0 + pow(s, 12.0) * 0.18);
  gl_FragColor = vec4(col * uSkyDim, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const WATER_VERT = `
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const WATER_FRAG = `
uniform float uTime; uniform float uMapSize; uniform float uFogDensity;
uniform sampler2D uFow; uniform sampler2D uDepth; uniform float uEdge;
uniform vec3 uSunDir; uniform vec3 uFogColor; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky;
varying vec3 vWorld;
void main(){
  vec2 p = vWorld.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += vec2(1.0, 0.6) * cos(dot(p, vec2(1.0, 0.6)) * 0.9 + t * 1.1) * 0.10;
  g += vec2(-0.7, 1.0) * cos(dot(p, vec2(-0.7, 1.0)) * 1.7 + t * 1.6) * 0.07;
  g += vec2(0.3, -1.0) * cos(dot(p, vec2(0.3, -1.0)) * 3.1 + t * 2.3) * 0.045;
  g += vec2(1.0, 1.0) * cos(dot(p, vec2(1.0, 1.0)) * 5.3 - t * 2.9) * 0.03;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec2 uv = p / uMapSize;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float depth = mix(1.0, texture2D(uDepth, (p + 0.5) / (uMapSize + 1.0)).r, inside);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.75, depth));
  col = mix(col, uSky, clamp(fres * 0.65, 0.0, 1.0));
  vec3 hv = normalize(uSunDir + v);
  col += vec3(1.0, 0.95, 0.8) * pow(max(dot(n, hv), 0.0), 140.0) * 1.3;
  float foam = smoothstep(0.17, 0.0, depth) * (0.55 + 0.45 * sin(depth * 55.0 - t * 2.2 + p.x * 0.9 + p.y * 0.7));
  foam = clamp(foam, 0.0, 1.0);
  col = mix(col, vec3(1.0), foam * 0.75);
  float alpha = mix(0.5, 0.93, smoothstep(0.0, 0.55, depth));
  alpha = clamp(max(alpha, foam * 0.85) + fres * 0.2, 0.0, 1.0);
  vec2 fo = max(-uv, uv - 1.0);
  vec2 fq = uv * uMapSize; vec2 fwp = (uv + vec2(sin(fq.y * 0.9 + sin(fq.x * 0.37) * 2.0), sin(fq.x * 0.8 + sin(fq.y * 0.41) * 2.0)) * 0.0 / uMapSize); float fws = 0.0; for (int k = -2; k <= 2; k++) for (int q = -2; q <= 2; q++) { float wk = (k == 0 ? 6.0 : (k == 1 || k == -1) ? 4.0 : 1.0) * (q == 0 ? 6.0 : (q == 1 || q == -1) ? 4.0 : 1.0); fws += wk * texture2D(uFow, clamp(fwp + vec2(float(k), float(q)) * 0.8 / uMapSize, 0.0, 1.0)).r; } fws /= 256.0; fws = fws * fws * (3.0 - 2.0 * fws) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;
  float fw = fws;
  if (uEdge > 0.5 && max(fo.x, fo.y) > 0.0) { float sp = (2.0 + max(fo.x, fo.y) * uMapSize) / uMapSize; float a = 0.0; for (int k = -4; k <= 4; k++) for (int q = -4; q <= 4; q++) a += texture2D(uFow, clamp(uv + vec2(float(k), float(q)) * sp * 0.25, 0.0, 1.0)).r; fw = a / 81.0 * (1.0 - smoothstep(0.0, 3.0, max(fo.x, fo.y) * uMapSize)); }   // outside the map: daylight within a few tiles, like the border hills
  fw = mix(fw, 1.0, (1.0 - uEdge) * smoothstep(0.5, 7.0, (length(max(fo * uMapSize + 24.0, 0.0)) - 24.0)));
  col *= mix(0.05, 1.0, fw);
  float d = distance(cameraPosition, vWorld);
  float ff = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  col = mix(col, uFogColor, ff);
  col *= mix(1.0, 1.0 - 0.96 * smoothstep(-3.0, 10.0, (length(max(fo * uMapSize + 24.0, 0.0)) - 24.0)), uEdge);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// (owner 2026-12-11: "adaların etrafı kötü duruyor") the coast is cut from tiles, so it ran as square steps and
// little cliffs. View only: a copy of the heights is blurred in a narrow band around the waterline, so the shore
// becomes a soft slope and the waterline (where it crosses 0) a rounded curve. Inland and open sea are untouched.
function coastSmooth(map) {
  const N = map.size, W = N + 1, H0 = map.heights, T = map.tiles, H = Float32Array.from(H0);
  const wet = (tx, tz) => { if (tx < 0 || tz < 0 || tx >= N || tz >= N) return false; const t = T[tz * N + tx]; return t === 3 || t === 4; };
  const band = new Uint8Array(W * W);
  for (let vz = 0; vz < W; vz++) for (let vx = 0; vx < W; vx++) {
    let w = 0, l = 0;
    for (let dz = -3; dz <= 2; dz++) for (let dx = -3; dx <= 2; dx++) { const tx = vx + dx, tz = vz + dz; if (tx < 0 || tz < 0 || tx >= N || tz >= N) continue; if (wet(tx, tz)) w++; else l++; }
    if (w && l) band[vz * W + vx] = 1;
  }
  const tmp = new Float32Array(W * W);
  for (let pass = 0; pass < 4; pass++) {
    tmp.set(H);
    for (let vz = 1; vz < W - 1; vz++) for (let vx = 1; vx < W - 1; vx++) {
      const i = vz * W + vx; if (!band[i]) continue;
      tmp[i] = (H[i] * 4 + H[i - 1] + H[i + 1] + H[i - W] + H[i + W]) / 8;
    }
    H.set(tmp);
  }
  return H;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.quality = 'high';
    this.time = 0;
    this.game = null;
    this.entityView = null;
    this.N = 96;

    let r;
    try {
      r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    } catch (err) {
      try {
        r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false }));
      } catch (err2) {
        const e = new Error('WebGL context could not be created');
        e.code = 'WEBGL_UNAVAILABLE';
        e.cause = err2;
        throw e;
      }
    }
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.localClippingEnabled = true; // construction sites reveal buildings course by course
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // a lost WebGL context (driver reset, GPU memory) shows a black canvas: let the browser restore it
    canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); console.warn('[Renderer] WebGL context lost'); this._ctxLost = true; }, false);
    canvas.addEventListener('webglcontextrestored', () => { console.warn('[Renderer] WebGL context restored'); this._ctxLost = false; this._arAvg = null; }, false);

    this.scene = new THREE.Scene();
    // (Three.js Object3D.updateMatrix() sets matrixWorldNeedsUpdate = true, which forces every child in the scene
    //  to recompute its matrix even when child.matrixWorldAutoUpdate = false. The scene itself never moves.)
    this.scene.matrixAutoUpdate = false;
    this.scene.updateMatrix();
    this.scene.matrixWorld.copy(this.scene.matrix);
    this.scene.matrixWorldNeedsUpdate = false;
    this.scene.fog = new THREE.FogExp2(HORIZON, FOG_DENSITY);
    // depth precision (z-fighting): near follows the zoom (_updateCamera, 1 close up .. 4 zoomed out); far just past
    // the sky dome (radius 1200, centred on the camera)
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 1300);
    this.cam = { tx: 48, tz: 48, dist: 26, yaw: 0, pitch: 0.87 };
    this._c = { tx: 48, tz: 48, dist: 26, yaw: 0, pitch: 0.87 };

    // shared uniforms (fog of war, time)
    this._blankFow = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this._blankFow.needsUpdate = true;
    this.shared = { uFow: { value: this._blankFow }, uMapSize: { value: 96 }, uTime: { value: 0 }, uEdge: { value: 0 } };
    this.sunDir = new THREE.Vector3(0.7, 0.44, 0.3).normalize();   // (style trial: a lower sun, longer shadows)

    // lights
    this.hemi = new THREE.HemisphereLight(0xd6eaff, 0x7a6845, 1.15);
    this.scene.add(this.hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xffedcf, 3.0));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.06;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 300;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this._shadowHalf = 0;

    // sky dome
    this.skyU = {
      uHorizon: { value: new THREE.Color(HORIZON) },
      uZenith: { value: new THREE.Color(ZENITH) },
      uSkyDim: { value: 1 },   // (script maps: the sky dims with the world past the edge - no bright band above the dark)
      uSunDir: { value: this.sunDir },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1200, 24, 12),
      new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    this.fx = new Fx(this.scene);
    this._atmoAge = -1; this._atmoT = { h: new THREE.Color(HORIZON), z: new THREE.Color(ZENITH), s: new THREE.Color(0xffedcf), d: FOG_DENSITY };
    this._fogD = FOG_DENSITY; this._sunBoost = 0; this._celebrate = [];
    this.world = null;
    this._subs = [];
    this._markers = [];
    this._flashes = [];
    this._markerGeo = new THREE.RingGeometry(0.72, 0.9, 40).rotateX(-Math.PI / 2);
    this._ray = new THREE.Raycaster();
    this._v = new THREE.Vector3();
    this.floaters = new Floaters(this.camera); this._fv = new THREE.Vector3();
    this.orderLines = new OrderLines(this.scene); this._olH = (x, z) => this.groundY(x, z); this._olC = (pid) => PLAYER_COLORS[pid] ?? 0xffffff;
    this._v2 = new THREE.Vector2();
    this._dummy = new THREE.Object3D();
    this._dummy.rotation.order = 'YXZ';
    this._camFr = new THREE.Frustum();
    this._frM = new THREE.Matrix4();
    this._wPt = new THREE.Vector3();
    this._worldMacro = null;
    this._warned = false;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  // ---------------------------------------------------------------- helpers
  heightAt(x, z) {
    const N = this.N, H = this._heights;
    if (!H) return 0;
    x = clamp(x, 0, N - 0.0001); z = clamp(z, 0, N - 0.0001);
    const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, W = N + 1;
    const a = H[zi * W + xi], b = H[zi * W + xi + 1], c = H[(zi + 1) * W + xi], d = H[(zi + 1) * W + xi + 1];
    // match _buildTerrain() quad split along the b-c diagonal (fx + fz = 1)
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
  // lowest terrain height across a small footprint radius r so rocks, bushes, grass and trees stay seated on slopes
  slopeGroundY(x, z, r = 0) {
    let y = this.heightAt(x, z);
    if (!(r > 0)) return y;
    const y1 = this.heightAt(x - r, z), y2 = this.heightAt(x + r, z), y3 = this.heightAt(x, z - r), y4 = this.heightAt(x, z + r);
    if (y1 < y) y = y1; if (y2 < y) y = y2; if (y3 < y) y = y3; if (y4 < y) y = y4;
    return y;
  }
  groundY(x, z) { return Math.max(this.heightAt(x, z), 0); }

  _fogAt(x, z) {
    const g = this.game;
    if (!g || !g.fog) return 2;
    const N = this.N, tx = clamp(x | 0, 0, N - 1), tz = clamp(z | 0, 0, N - 1);
    return g.fog[tz * N + tx];
  }

  /** Patch a built-in material: fog-of-war darkening (+ optional wind sway / hide when unexplored). Usable by other views too. */
  patchMaterial(mat, opt = {}) {
    const u = this.shared;
    const sway = opt.sway || 0, hide = !!opt.hide;
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey && mat.customProgramCacheKey.call(mat);   // keep a material's own patch (the mine glint)
    mat.onBeforeCompile = (sh, rr) => {
      if (prev) prev.call(mat, sh, rr);
      sh.uniforms.uFow = u.uFow; sh.uniforms.uMapSize = u.uMapSize; sh.uniforms.uTime = u.uTime; sh.uniforms.uEdge = u.uEdge;
      let bv = '#include <begin_vertex>\n';
      if (sway > 0) {
        bv += `#ifdef USE_INSTANCING
        float swP = instanceMatrix[3].x * 0.71 + instanceMatrix[3].z * 0.93;
        transformed.x += sin(uTime * 1.7 + swP) * ${sway.toFixed(4)} * position.y;
        transformed.z += cos(uTime * 1.3 + swP * 1.3) * ${(sway * 0.7).toFixed(4)} * position.y;
        #endif\n`;
      }
      if (hide) {
        bv += `#ifdef USE_INSTANCING
        transformed *= smoothstep(0.02, 0.3, texture2D(uFow, instanceMatrix[3].xz / uMapSize).r);
        #endif\n`;
      }
      sh.vertexShader = 'uniform sampler2D uFow;\nuniform float uMapSize;\nuniform float uTime;\nvarying vec2 vFowUv;\n' +
        sh.vertexShader
          .replace('#include <begin_vertex>', bv)
          .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fowWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        fowWp = instanceMatrix * fowWp;
        #endif
        fowWp = modelMatrix * fowWp;
        vFowUv = fowWp.xz / uMapSize;`);
      // outside the map (opt.outside: the scenery around it): at the edge exactly the map's own fog shade (no seam),
      // then within a few tiles the full daylight of the map (owner 2026-11-14: the land goes on, no dark band), and
      // far out a soft haze of the sky's fog colour
      const fowLine = opt.outside
        ? 'vec2 fo = max(-vFowUv, vFowUv - 1.0); float fd = (length(max(fo * uMapSize + 24.0, 0.0)) - 24.0);\n' +
          'vec2 fwc = clamp(vFowUv, 0.0, 1.0); float fwo = 0.0; for (int k = -2; k <= 2; k++) for (int q = -2; q <= 2; q++) { float wk = (k == 0 ? 6.0 : (k == 1 || k == -1) ? 4.0 : 1.0) * (q == 0 ? 6.0 : (q == 1 || q == -1) ? 4.0 : 1.0); fwo += wk * texture2D(uFow, clamp(fwc + vec2(float(k), float(q)) * 0.8 / uMapSize, 0.0, 1.0)).r; } fwo /= 256.0; fwo = fwo * fwo * (3.0 - 2.0 * fwo);\n' +   // (owner 2026-12-11: same soft sample as the map itself, so no bright seam line at the edge)
          'if (uEdge > 0.5 && fd > 0.0) { float sp = (2.0 + fd) / uMapSize; float a = 0.0; for (int k = -4; k <= 4; k++) for (int q = -4; q <= 4; q++) a += texture2D(uFow, clamp(vFowUv + vec2(float(k), float(q)) * sp * 0.25, 0.0, 1.0)).r; fwo = mix(fwo, a / 81.0, smoothstep(0.0, 2.0, fd)) * (1.0 - smoothstep(0.0, 3.0, fd)); }\n' +
          'gl_FragColor.rgb *= mix(mix(0.05, 1.0, fwo), 1.0, (1.0 - uEdge) * smoothstep(0.5, 7.0, fd));\n' +
          '#ifdef USE_FOG\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, (1.0 - uEdge) * 0.3 * smoothstep(6.0, 90.0, fd));\n#endif\n' +
          // (owner 2026-12-11, as 0 A.D. does it: on script maps the world past the edge sinks into darkness within ~10 tiles)
          'gl_FragColor.rgb *= mix(1.0, 1.0 - 0.96 * smoothstep(-3.0, 10.0, fd), uEdge);\n'   // (owner 2026-12-11: dark, but the land out there still shows)
        : 'vec2 fq = vFowUv * uMapSize; vec2 fwp = (vFowUv + vec2(sin(fq.y * 0.9 + sin(fq.x * 0.37) * 2.0), sin(fq.x * 0.8 + sin(fq.y * 0.41) * 2.0)) * 0.0 / uMapSize); float fws = 0.0; for (int k = -2; k <= 2; k++) for (int q = -2; q <= 2; q++) { float wk = (k == 0 ? 6.0 : (k == 1 || k == -1) ? 4.0 : 1.0) * (q == 0 ? 6.0 : (q == 1 || q == -1) ? 4.0 : 1.0); fws += wk * texture2D(uFow, clamp(fwp + vec2(float(k), float(q)) * 0.8 / uMapSize, 0.0, 1.0)).r; } fws /= 256.0; fws = fws * fws * (3.0 - 2.0 * fws) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;\n' +
          'gl_FragColor.rgb *= mix(0.05, 1.0, fws);\n';   // (owner 2026-12-11: sight edges soft and natural, no tile steps)
      sh.fragmentShader = 'uniform sampler2D uFow;\nuniform float uMapSize;\nuniform float uEdge;\nvarying vec2 vFowUv;\n' +
        sh.fragmentShader.replace('#include <dithering_fragment>', fowLine + '#include <dithering_fragment>');
    };
    mat.customProgramCacheKey = () => 'aevum_' + sway.toFixed(4) + '_' + (hide ? 1 : 0) + (opt.outside ? '_out' : '') + (prevKey ? '_' + prevKey : '');
    return mat;
  }

  // ---------------------------------------------------------------- world build
  setGame(game) {
    this._disposeWorld();
    this.game = game;
    this._ghostSpec = null;
    this._routePreview = null;
    this._warnedEV = false; this._warnedOL = false;
    if (this.orderLines) this.orderLines.clear();
    this._atmoAge = -1; this._sunBoost = 0; this._celebrate = [];
    if (!game) return;
    const map = game.map, N = (this.N = map.size);
    this._heights = coastSmooth(map);   // (view only: the sim keeps map.heights)
    this.climateKey = climateOf(game.cfg); this.climate = CLIMATES[this.climateKey];
    this.hemi.groundColor.setHex(this.climate.snowy ? 0xb4c2c8 : this.climateKey === 'arid' ? 0x9a8458 : 0x7a6845);   // (light bounced off the ground)
    this.hemi.color.setHex(this.climate.hemi ? this.climate.hemi[0] : 0xd6eaff); this.hemi.intensity = this.climate.hemiI || 1.15; if (this.climate.hemi) this.hemi.groundColor.setHex(this.climate.hemi[1]);
    this.shared.uMapSize.value = N;
    this.world = new THREE.Group();
    this._worldMacro = new Map();
    this.scene.add(this.world);

    this._buildFow();
    this._buildTerrain();
    this._buildWater();
    this._buildTrees();
    this._buildDecor();
    this.world.updateMatrixWorld(true);
    this.world.matrixAutoUpdate = false;
    this.world.matrixWorldAutoUpdate = false;

    const me0 = game.me ?? 0;
    const p0 = game.players && (game.players[me0] || game.players[0]);
    if (p0 && p0.startX != null) { this.cam.tx = p0.startX; this.cam.tz = p0.startZ; }
    else { this.cam.tx = N / 2; this.cam.tz = N / 2; }
    this.cam.dist = 26; this.cam.yaw = 0; this.cam.pitch = 0.87;
    Object.assign(this._c, this.cam);

    try {
      this.entityView = new EntityView(this.scene, game, { renderer: this, fx: this.fx });
    } catch (err) {
      console.error('[Renderer] EntityView failed', err);
      this.entityView = null;
    }
    this._subscribe();
  }

  _disposeWorld() {
    const ev = this.game && this.game.events;
    if (ev && ev.off) for (const [n, f] of this._subs) { try { ev.off(n, f); } catch (e) { /* ignore */ } }
    this._subs = [];
    if (this.entityView) { try { this.entityView.dispose(); } catch (e) { console.warn(e); } this.entityView = null; }
    if (this.world) {
      const keepGeo = new Set(), keepMap = new Set();
      if (this._emptyGeo) keepGeo.add(this._emptyGeo);
      for (const k of [0, 1]) {
        const gg = treeGeo(k);
        if (!gg) continue;
        if (gg.whole) keepGeo.add(gg.whole);
        if (gg.trunk) keepGeo.add(gg.trunk);
        if (gg.leaf) keepGeo.add(gg.leaf);
        if (gg.map) keepMap.add(gg.map);
      }
      this.world.traverse((o) => {
        if (o.geometry && !keepGeo.has(o.geometry)) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) { if (m.map && !keepMap.has(m.map)) m.map.dispose(); m.dispose(); }
        }
      });
      this.scene.remove(this.world);
      this.world = null;
    }
    this._treeTexMat = null;
    for (const m of this._markers) { this.scene.remove(m.mesh); m.mesh.material.dispose(); }
    this._markers = [];
    for (const f of this._flashes) { this.scene.remove(f.mesh); f.mesh.material.dispose(); }
    this._flashes = [];
    if (this.floaters) this.floaters.clear();
    if (this.fowTex) { this.fowTex.dispose(); this.fowTex = null; }
    this._fowPrev = null; this._fowPrev32 = null; this._fowAct = null; this._fowInAct = null; this._fowActN = 0; this._fowFogRef = null; this._fowFog32 = null;
    if (this.depthTex) { this.depthTex.dispose(); this.depthTex = null; }
    this.shared.uFow.value = this._blankFow;
    this.trees = new Map(); this._treeIdx = new Map();
    this._falling = [];
    this.treeMeshes = null;
    this._worldMacro = null;
    this.decor = null; this._decorIdx = null; this._decorMeshes = null; this._decorMeta = null;
    this.terrain = null; this._terrChunks = null; this._terrNC = 0; this._seat = null;
    this.water = null;
  }

  _buildFow() {
    const N = this.N, n = N * N;
    this._fowData = new Uint8Array(n);
    this._fowCur = new Float32Array(n);
    this._fowPrev = new Uint8Array(n).fill(255);
    this._fowPrev32 = (n & 3) === 0 ? new Uint32Array(this._fowPrev.buffer) : null;
    this._fowAct = new Int32Array(n);
    this._fowInAct = new Uint8Array(n);
    this._fowActN = 0;
    this._fowFogRef = null; this._fowFog32 = null;
    const t = (this.fowTex = new THREE.DataTexture(this._fowData, N, N, THREE.RedFormat, THREE.UnsignedByteType));
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    this.shared.uFow.value = t;
    this._fowVer = -1; this._fowFirst = true;
  }

  // (owner 2026-12-11: no need to draw every pine at whole detail) a tree chunk with no tile in sight right now sits in
  // the dark fog: its pines are drawn as a picture of the pine on two crossed cards (4 triangles instead of ~2000).
  // Chunks in sight keep the full model. Rechecked whenever the fog changes.
  _pineImpostor(gg) {
    if (this._pImp && this._pImp.gg === gg) return this._pImp;
    const bb = (gg.whole.boundingBox || (gg.whole.computeBoundingBox(), gg.whole.boundingBox));
    const w = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z), h = bb.max.y - bb.min.y;
    const rt = new THREE.WebGLRenderTarget(128, Math.round(128 * h / w), { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-w / 2, w / 2, bb.max.y, bb.min.y, -50, 50);
    sc.add(new THREE.AmbientLight(0xffffff, 2.2), new THREE.Mesh(gg.whole, new THREE.MeshBasicMaterial({ map: gg.map })));
    const r = this.renderer, prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha();
    r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(sc, cam); r.setRenderTarget(prevT); r.setClearColor(prevC, prevA);
    const p1 = new THREE.PlaneGeometry(w, h).translate(0, (bb.max.y + bb.min.y) / 2, 0);
    const geo = mergeGeometries([p1, p1.clone().rotateY(Math.PI / 2)]);
    const mat = this.patchMaterial(new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.5, side: THREE.DoubleSide }), { sway: 0.03, hide: true });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: rt.texture, alphaTest: 0.5, side: THREE.DoubleSide });
    return (this._pImp = { gg, geo, mat, depth });
  }

  _treeFogCull() {
    const g = this.game, fog = g && g.fog;
    if (!fog || !this.treeMeshes || this._tfcVer === g.fogVersion) return;
    this._tfcVer = g.fogVersion;
    const W = g.cfg.mapSize;
    for (const tm of this.treeMeshes.values()) {
      if (tm.kind !== 1 || !tm.look || !tm.look.whole) continue;
      const x0 = Math.max(0, tm.ci * TREE_CHUNK), z0 = Math.max(0, tm.cj * TREE_CHUNK), x1 = Math.min(W, x0 + TREE_CHUNK), z1 = Math.min(W, z0 + TREE_CHUNK);
      let lit = false;
      for (let z = z0; z < z1 && !lit; z++) for (let x = x0; x < x1; x++) if (fog[z * W + x] === 2) { lit = true; break; }
      if (tm.low === !lit) continue;
      tm.low = !lit;
      if (tm.low) { const im = this._pineImpostor(tm.look); tm.fullMat = tm.fullMat || tm.leaf.material; tm.leaf.geometry = im.geo; tm.leaf.material = im.mat; tm.leaf.customDepthMaterial = im.depth; }
      else { tm.leaf.geometry = tm.look.whole; tm.leaf.material = tm.fullMat || tm.leaf.material; tm.leaf.customDepthMaterial = undefined; }
    }
  }

  _updateFow(dt) {
    const g = this.game;
    if (!g || !this.fowTex) return;
    const fog = g.fog, cur = this._fowCur, out = this._fowData, prev = this._fowPrev, n = out.length;
    const act = this._fowAct, inAct = this._fowInAct;
    if (this._fowFirst) {
      this._fowFirst = false;
      this._fowVer = g.fogVersion;
      for (let i = 0; i < n; i++) {
        const f = fog ? fog[i] : 2;
        const target = f === 2 ? 255 : f === 1 ? 38 : 0;   // (owner 2026-12-11: explored-but-unseen ground darker, 112 felt like an open map)
        cur[i] = target; out[i] = target; prev[i] = f; inAct[i] = 0;
      }
      this._fowActN = 0;
      this.fowTex.needsUpdate = true;
      return;
    }
    let actN = this._fowActN;
    if (g.fogVersion !== this._fowVer) {
      this._fowVer = g.fogVersion;
      if (fog !== this._fowFogRef) {
        this._fowFogRef = fog;
        this._fowFog32 = (fog && this._fowPrev32 && (fog.byteOffset & 3) === 0 && fog.length === n) ? new Uint32Array(fog.buffer, fog.byteOffset, n >> 2) : null;
      }
      const f32 = this._fowFog32, p32 = this._fowPrev32;
      if (f32 && p32) {
        for (let w = 0, wn = f32.length; w < wn; w++) {
          if (f32[w] === p32[w]) continue;
          const base = w << 2;
          for (let j = 0; j < 4; j++) {
            const i = base + j, f = fog[i];
            if (f !== prev[i]) {
              prev[i] = f;
              if (!inAct[i]) { inAct[i] = 1; act[actN++] = i; }
            }
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          const f = fog ? fog[i] : 2;
          if (f !== prev[i]) {
            prev[i] = f;
            if (!inAct[i]) { inAct[i] = 1; act[actN++] = i; }
          }
        }
      }
    }
    if (actN === 0) { this._fowActN = 0; return; }
    const step = dt * 520;
    let changed = false;
    for (let k = actN - 1; k >= 0; k--) {
      const i = act[k];
      const f = prev[i];
      const target = f === 2 ? 255 : f === 1 ? 38 : 0;   // (owner 2026-12-11: explored-but-unseen ground darker, 112 felt like an open map)
      let c = cur[i];
      if (c !== target) {
        const d = target - c;
        c += d > step ? step : d < -step ? -step : d;
        cur[i] = c;
        const old = out[i];
        out[i] = c;
        if (out[i] !== old) changed = true;
      }
      if (c === target) { inAct[i] = 0; act[k] = act[--actN]; }
    }
    this._fowActN = actN;
    if (changed) this.fowTex.needsUpdate = true;
  }

  _buildTerrain() {
    const map = this.game.map, N = this.N, W = N + 1, H = this._heights || map.heights, T = map.tiles;
    const pos = new Float32Array(W * W * 3), uv = new Float32Array(W * W * 2), col = new Float32Array(W * W * 3);
    for (let vz = 0; vz < W; vz++) for (let vx = 0; vx < W; vx++) {
      const i = vz * W + vx;
      pos[i * 3] = vx; pos[i * 3 + 1] = H[i]; pos[i * 3 + 2] = vz;
      uv[i * 2] = vx / 5; uv[i * 2 + 1] = vz / 5;
    }
    const idx = new Uint32Array(N * N * 6);
    let k = 0;
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const a = z * W + x, b = a + 1, c = a + W, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal.array;

    const C = (h) => new THREE.Color(h);
    const K = this.climate || CLIMATES.temperate;
    const pal = [C(K.grass), C(K.dirt || (K.snowy ? 0x8a8278 : 0x66492a)), C(K.sand), C(0xbfb27e), C(0x5f6f62), C(0x8d8780), C(K.forest)];
    const grass2 = C(K.grass2), grass3 = C(K.grass3), rock = C(0x8a847c), snow = C(0xf5f8fc), dry = C(K.dry);
    const snowH = this.game && this.game.map && this.game.map.outer ? 7.5 : 5.2;   // (script maps: the land itself rolls high, snow only on real peaks)
    const tmp = new THREE.Color();
    // (owner 2026-12-11) a lush, darker green band along every shore: tiles within 4 of water, fading out
    const wetD = new Uint8Array(N * N).fill(9);
    for (let k = 0; k < N * N; k++) if (T[k] === 3 || T[k] === 4) wetD[k] = 0;
    for (let pass = 1; pass <= 4; pass++) for (let tz = 0; tz < N; tz++) for (let tx = 0; tx < N; tx++) { const k = tz * N + tx; if (wetD[k] < 9) continue; if ((tx > 0 && wetD[k - 1] === pass - 1) || (tx < N - 1 && wetD[k + 1] === pass - 1) || (tz > 0 && wetD[k - N] === pass - 1) || (tz < N - 1 && wetD[k + N] === pass - 1)) wetD[k] = pass; }
    const lush = C(K.forest).lerp(C(K.grass3), 0.35);
    const dryA = new Float32Array(W * W);
    for (let vz = 0; vz < W; vz++) for (let vx = 0; vx < W; vx++) {
      const i = vz * W + vx;
      let r = 0, g = 0, b = 0, n = 0, wl = 0, dsum = 0;
      for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= 0; dx++) {
        const tx = vx + dx, tz = vz + dz;
        if (tx < 0 || tz < 0 || tx >= N || tz >= N) continue;
        const t = T[tz * N + tx];
        tmp.copy(pal[t] || pal[0]);
        if (t === 0) {
          const nz = vnoise(tx * 0.13 + 7, tz * 0.13 + 3);
          const nz2 = vnoise(tx * 0.045 + 31, tz * 0.045 + 17);
          if (nz > 0.5) tmp.lerp(grass2, (nz - 0.5) * 1.5); else tmp.lerp(grass3, (0.5 - nz) * 1.2);
          const DT = !K.snowy, dE = K.dryEdge || (DT ? 0.3 : 0), da = K.dryAt != null ? K.dryAt : (DT ? 0.46 : 0.62), dn = nz2 + (dE ? (nz - 0.5) * dE : 0); if (dn > da) { const dw = Math.min(dE ? 0.9 : 1, (dn - da) * (K.dryK || (DT ? 5 : 1.6))); if (DT) dsum += dw; else tmp.lerp(dry, dw); }   // (dryEdge: the finer noise breaks the patch edges)
          const wd = wetD[tz * N + tx]; if (wd >= 1 && wd <= 4 && !K.snowy) { const w = (5 - wd) / 4 * (0.75 + vnoise(tx * 0.3 + 2, tz * 0.3 + 8) * 0.25); tmp.lerp(lush, w * 0.7); wl = Math.max(wl, w); }
        } else if (t === 3 && !K.snowy && !K.dirt && H[i] > -0.35) { tmp.copy(lush).lerp(grass3, vnoise(tx * 0.3 + 2, tz * 0.3 + 8) * 0.3); wl = 1;   // (the wet rim above the waterline: lush green, not a sand ring)
        } if (t === 1 && K.dirt) { const nz = vnoise(tx * 0.08 + 5, tz * 0.08 + 9); tmp.lerp(dry, nz * 0.7); }
        if (!K.snowy && (t === 2 || (K.sandy && t === 1))) dsum += 1;   // (owner 2026-12-11: sand takes the soil texture, no old yellow desert)
        r += tmp.r; g += tmp.g; b += tmp.b; n++;
      }
      if (n) { r /= n; g /= n; b /= n; dryA[i] = dsum / n; }
      tmp.setRGB(r, g, b);
      const h = H[i], ny = nrm[i * 3 + 1];
      if (h > 0.15 && ny < 0.86) tmp.lerp(rock, clamp((0.86 - ny) * 4.5, 0, 0.85) * (1 - wl * 0.8));   // (green banks stay green)
      if (h > snowH && !K.noSnow) tmp.lerp(snow, clamp((h - snowH) / 1.1, 0, 1) * clamp(ny * 1.3 - 0.2, 0, 1));
      if (h < 0) tmp.multiplyScalar(clamp(1 + h * 0.25, 0.45, 1));
      const j = 0.9 + vnoise(vx * 0.9, vz * 0.9) * 0.14 + (hash2(vx, vz) - 0.5) * 0.06;
      col[i * 3] = tmp.r * j; col[i * 3 + 1] = tmp.g * j; col[i * 3 + 2] = tmp.b * j;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aDry', new THREE.BufferAttribute(dryA, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: makeDetailTexture(), roughness: 0.95, metalness: 0 });
    if (!K.snowy) {
      // the ochre patches take the painted soil texture, laid in world space (one tile of it every 14 tiles)
      const dryTex = (this._dryTex = this._dryTex || makeDryTexture());
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uDryTex = { value: dryTex };
        sh.vertexShader = 'attribute float aDry;\nvarying float vDry;\nvarying vec2 vDXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDry = aDry; vDXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
        sh.fragmentShader = 'uniform sampler2D uDryTex;\nvarying float vDry;\nvarying vec2 vDXZ;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  if (vDry > 0.001) { vec2 q2 = mat2(0.8, -0.6, 0.6, 0.8) * vDXZ; float m = smoothstep(0.25, 0.75, 0.5 + 0.25 * (sin(vDXZ.x * 0.043 + sin(vDXZ.y * 0.031) * 2.0) + sin(vDXZ.y * 0.037 + sin(vDXZ.x * 0.027) * 2.0))); vec3 dT = mix(texture2D(uDryTex, vDXZ / 23.0).rgb, texture2D(uDryTex, q2 / 37.0 + 0.5).rgb, m); diffuseColor.rgb = mix(diffuseColor.rgb, dT, smoothstep(0.0, 0.6, vDry)); }').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec2 p = vDXZ; float gx = 0.0, gz = 0.0; gx += 0.20 * cos(p.x * 0.11 + p.y * 0.05) * 0.11; gz += 0.20 * cos(p.x * 0.11 + p.y * 0.05) * 0.05; gx += 0.18 * cos(p.y * 0.13 - p.x * 0.04 + 1.3) * -0.04; gz += 0.18 * cos(p.y * 0.13 - p.x * 0.04 + 1.3) * 0.13; gx += 0.07 * cos(p.x * 0.37 + p.y * 0.21 + 2.1) * 0.37; gz += 0.07 * cos(p.x * 0.37 + p.y * 0.21 + 2.1) * 0.21; gx += 0.06 * cos(p.y * 0.41 - p.x * 0.29 + 0.4) * -0.29; gz += 0.06 * cos(p.y * 0.41 - p.x * 0.29 + 0.4) * 0.41; vec3 tW = vec3(-gx, 0.0, -gz) * 13.0; normal = normalize(normal + (viewMatrix * vec4(tW, 0.0)).xyz); }');   // (owner 2026-12-11: the sun must light the ground unevenly: gentle render-only undulations tilt the normal, so the real sun brightens the faces turned to it and dims the others)
      };
      mat.customProgramCacheKey = () => 'drytex';
    }
    this.patchMaterial(mat);
    this._seat = new Uint8Array(N * N);   // per tile: decor (1) / trees (2) to seat again on the next terrain patch there
    this._terrChunks = null;
    if (N <= TERRAIN_WHOLE) {
      const mesh = (this.terrain = new THREE.Mesh(geo, mat));
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.world.add(mesh);
    } else {
      // (the whole-map geometry stays as the holder of the shared attributes: _patchTerrain and the border hills read it)
      this.terrain = { geometry: geo };
      const TC = TERRAIN_CHUNK, nC = Math.ceil(N / TC), chunks = [];
      for (let cz = 0; cz < nC; cz++) for (let cx = 0; cx < nC; cx++) {
        const x0 = cx * TC, z0 = cz * TC, x1 = Math.min(N, x0 + TC), z1 = Math.min(N, z0 + TC);
        const ci = new Uint32Array((x1 - x0) * (z1 - z0) * 6);
        let q = 0;
        for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
          const a = z * W + x, b = a + 1, c = a + W, d = c + 1;
          ci[q++] = a; ci[q++] = c; ci[q++] = b; ci[q++] = b; ci[q++] = c; ci[q++] = d;
        }
        const g = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv', 'color', 'aDry']) if (geo.attributes[name]) g.setAttribute(name, geo.attributes[name]);
        g.setIndex(new THREE.BufferAttribute(ci, 1));
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true; m.frustumCulled = true;
        m.userData.tb = [x0, z0, x1, z1];
        m.boundingSphere = g.boundingSphere = new THREE.Sphere();
        this._terrBound(m);
        // (straight under the world group, not in a tree / decor macro group: their group spheres stay as tight as they are)
        m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.updateMatrix(); m.matrixWorld.copy(m.matrix); m.matrixWorldNeedsUpdate = false;
        this.world.add(m);
        chunks.push(m);
      }
      geo.setIndex(null);   // (the chunks hold the triangles)
      this._terrChunks = chunks; this._terrNC = nC;
    }

    // dark skirt under the map so edges do not show sky
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(N + 600, N + 600).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1b3a4a }));
    skirt.position.set(N / 2, -3.2, N / 2);
    this.world.add(skirt);
    try { this._buildBorderHills(); } catch (err) { console.warn('[Renderer] border hills', err); }
  }

  // Natural hills around the map (view only; the simulation never sees them): a ring of rolling, rocky,
  // partly snowy hills that rises from the map's edge, with pines on the lower slopes, so the world does not
  // end in a cut-off edge. Fog of war darkens them like the map edge next to them.
  // (owner 2026-12-11: no frame round the map) a map script built the world far past the edge (map.outer): show it
  // as it is - same ground types, heights, water and woods - so the land just runs on; past it, it fades into haze
  _buildOuter(O) {
    const N = this.N, B = O.B, M = O.M, MV = M + 1, hv = O.hv, T = O.t, K = this.climate || CLIMATES.temperate;
    this.shared.uEdge.value = 1; this.skyU.uSkyDim.value = 0.04;
    const hAt = (x, z) => {
      const X = clamp(x + B, 0, M - 0.001), Z = clamp(z + B, 0, M - 0.001), x0 = X | 0, z0 = Z | 0, fx = X - x0, fz = Z - z0, i = z0 * MV + x0;
      const ho = (hv[i] + (hv[i + 1] - hv[i]) * fx) * (1 - fz) + (hv[i + MV] + (hv[i + MV + 1] - hv[i + MV]) * fx) * fz;
      // at the edge the ground is exactly the map's own (whatever the game did to it since), easing to the world's in 6 tiles
      const ex = clamp(x, 0, N), ez = clamp(z, 0, N), dd = Math.max(Math.abs(x - ex), Math.abs(z - ez)); if (dd >= 6) return ho;
      const W1 = N + 1, gx = Math.min(N - 1, ex | 0), gz = Math.min(N - 1, ez | 0), u = ex - gx, w = ez - gz, j = gz * W1 + gx, MH = this._heights;
      const hm = (MH[j] + (MH[j + 1] - MH[j]) * u) * (1 - w) + (MH[j + W1] + (MH[j + W1 + 1] - MH[j + W1]) * u) * w;
      let t = dd / 6; t = t * t * (3 - 2 * t); return hm + (ho - hm) * t;
    };
    const tAt = (x, z) => T[clamp(Math.floor(z + B), 0, M - 1) * M + clamp(Math.floor(x + B), 0, M - 1)];
    const pal = [K.grass, K.dirt || K.grass2, K.sand, K.sand, K.sand, 0xa8957a, K.forest].map((c) => new THREE.Color(c));
    const dry = new THREE.Color(K.dry), g2 = new THREE.Color(K.grass2), rock = new THREE.Color(0x8f8272), c = new THREE.Color();
    const inside = (x, z) => x > 0.5 && z > 0.5 && x < N - 0.5 && z < N - 0.5;
    const tcol = this.terrain && this.terrain.geometry.attributes.color ? this.terrain.geometry.attributes.color.array : null;
    const dOut = (x, z) => Math.max(x < 0 ? -x : x > N ? x - N : 0, z < 0 ? -z : z > N ? z - N : 0);
    const R = B + 260;
    const build = (S, keep) => {
      const G = Math.round((N + 2 * R) / S) + 1, verts = [], idx = [], id = new Int32Array(G * G).fill(-1);
      const cellOk = (i, j) => { if (i < 0 || j < 0 || i >= G - 1 || j >= G - 1) return false; const x = -R + (i + 0.5) * S, z = -R + (j + 0.5) * S; return keep(x, z); };
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        if (!cellOk(i, j) && !cellOk(i - 1, j) && !cellOk(i, j - 1) && !cellOk(i - 1, j - 1)) continue;
        const x = -R + i * S, z = -R + j * S;
        id[j * G + i] = verts.length / 3; verts.push(x, hAt(x, z) - (inside(x, z) ? 0.6 : 0), z);
      }
      for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) if (cellOk(i, j)) { const a = id[j * G + i], b = id[j * G + i + 1], cc = id[(j + 1) * G + i], d = id[(j + 1) * G + i + 1]; idx.push(a, cc, b, b, cc, d); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      const nv = verts.length / 3, uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
      for (let v = 0; v < nv; v++) { uv[v * 2] = verts[v * 3] / 5; uv[v * 2 + 1] = verts[v * 3 + 2] / 5; }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      const nrm = geo.attributes.normal.array;
      for (let v = 0; v < nv; v++) {
        const x = verts[v * 3], z = verts[v * 3 + 2], t = tAt(x, z), n = vnoise(x * 0.09 + 7, z * 0.09 + 3);
        c.copy(pal[t] || pal[1]);
        if (t === 1) c.lerp(dry, n * 0.7); else if (t === 0 || t === 6) c.lerp(g2, n * 0.5);
        if (nrm[v * 3 + 1] < 0.8) c.lerp(rock, clamp((0.8 - nrm[v * 3 + 1]) * 3, 0, 0.8));
        const j = 0.92 + vnoise(x * 0.7, z * 0.7) * 0.12; col[v * 3] = c.r * j; col[v * 3 + 1] = c.g * j; col[v * 3 + 2] = c.b * j;
        // near the edge the colour runs on from the map's own ground and hands over within a wandering 6-14 tiles
        const dd = dOut(x, z);
        if (tcol && dd < 16) {
          const k = (clamp(Math.round(z), 0, N) * (N + 1) + clamp(Math.round(x), 0, N)) * 3;
          let t = 1 - clamp(dd / (6 + vnoise(x * 0.07 + 9, z * 0.07 + 4) * 8), 0, 1); t = t * t * (3 - 2 * t);
          col[v * 3] += (tcol[k] - col[v * 3]) * t; col[v * 3 + 1] += (tcol[k + 1] - col[v * 3 + 1]) * t; col[v * 3 + 2] += (tcol[k + 2] - col[v * 3 + 2]) * t;
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(geo, this.patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, map: makeDetailTexture(), roughness: 0.95, metalness: 0 }), { outside: true }));
      mesh.receiveShadow = true; mesh.frustumCulled = false; this.world.add(mesh);
    };
    build(1, (x, z) => !(x > 2 && z > 2 && x < N - 2 && z < N - 2) && dOut(x, z) < B - 2);
    build(6, (x, z) => dOut(x, z) >= B - 8);
    // grass tufts and a few flowers beyond the edge, as thick as on the map near it, thinning out into the dark
    {
      const tufts = [];
      for (let z = -16; z < N + 16; z += 0.9) for (let x = -16; x < N + 16; x += 0.9) {
        const dd = dOut(x, z); if (dd <= 0) continue;
        const jx = x + (hash2((x * 9) | 0, (z * 7) | 0) - 0.5) * 0.9, jz = z + (hash2((x * 5) | 0, (z * 13) | 0) - 0.5) * 0.9, t = tAt(jx, jz);
        if (t !== 0 && t !== 1 || hash2((jx * 17) | 0, (jz * 19) | 0) < 0.55 + dd / 16 * 0.4) continue;
        tufts.push(jx, hAt(jx, jz), jz);
      }
      const n = tufts.length / 3;
      if (n) {
        const bg = this._foliageGeo([new THREE.ConeGeometry(0.06, 0.42, 3).translate(0.05, 0.21, 0), new THREE.ConeGeometry(0.05, 0.32, 3).rotateZ(0.35).translate(-0.06, 0.15, 0.03)]);
        const im = new THREE.InstancedMesh(bg, this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { outside: true }), n);
        const bc = (K.blade || [K.grass2]).map((cc) => new THREE.Color(cc)), fl = (K.flowers || []).map((cc) => new THREE.Color(cc));
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        for (let k = 0; k < n; k++) {
          const x = tufts[k * 3], z = tufts[k * 3 + 2], r = hash2((x * 31) | 0, (z * 29) | 0);
          q.setFromAxisAngle(up, r * 6.283); const sc = 0.8 + r * 0.6; sv.set(sc, sc, sc); p.set(x, tufts[k * 3 + 1] - 0.02, z);
          m.compose(p, q, sv); im.setMatrixAt(k, m); im.setColorAt(k, bc[k % bc.length]);   // (no flower-coloured tufts)
        }
        im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false; this.world.add(im);
      }
    }
    // woods: one tree per forest tile beyond the edge, round crowns like the map's own
    const spots = [];
    for (let z = -B; z < N + B; z++) for (let x = -B; x < N + B; x++) {
      if (x >= -1 && z >= -1 && x <= N && z <= N) continue;
      if (tAt(x + 0.5, z + 0.5) !== 6) continue;
      const jx = x + 0.5 + (hash2(x * 7, z * 3) - 0.5) * 0.8, jz = z + 0.5 + (hash2(x * 5, z * 11) - 0.5) * 0.8;
      spots.push(jx, hAt(jx, jz), jz);
    }
    const n = spots.length / 3; if (!n) return;
    const tg = this._foliageGeo([new THREE.CylinderGeometry(0.07, 0.11, 0.7, 4).translate(0, 0.35, 0), new THREE.IcosahedronGeometry(0.7, 0).translate(0, 1.15, 0)]);
    const im = new THREE.InstancedMesh(tg, this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { outside: true }), n);
    const lc = K.leaf.map((cc) => new THREE.Color(cc)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < n; k++) {
      const x = spots[k * 3], y = spots[k * 3 + 1], z = spots[k * 3 + 2], r = hash2((x * 31) | 0, (z * 17) | 0);
      q.setFromAxisAngle(up, r * 6.283); const sc = 0.9 + r * 0.6; sv.set(sc, sc, sc); p.set(x, y - 0.05, z);
      m.compose(p, q, sv); im.setMatrixAt(k, m); im.setColorAt(k, lc[k % lc.length]);
    }
    im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false; this.world.add(im);
  }

  _buildBorderHills() {
    this.shared.uEdge.value = 0; this.skyU.uSkyDim.value = 1;
    { const O = this.game && this.game.map && this.game.map.outer; if (O) return this._buildOuter(O); }
    const N = this.N, H = this._heights, W = N + 1, B = 40, S = 1;      // ring width (tiles), grid step
    const edgeH = (x, z) => { const cx = clamp(Math.round(x), 0, N), cz = clamp(Math.round(z), 0, N); return H[cz * W + cx]; };
    // (owner 2026-12-11: no "you are inside the borders" feel) the world runs on past the edge: the ground keeps its
    // own height for a while (how far wanders with noise, so there is no straight line) before it rises into hills,
    // and water at the edge flows on outward, winding a little, so rivers and seas do not stop at a wall
    const side = (x, z) => { const ox = x < 0 ? -x : x > N ? x - N : 0, oz = z < 0 ? -z : z > N ? z - N : 0; return ox >= oz ? 0 : 1; };
    // (owner 2026-12-11: "dış çevre de değişmesi lazım") the land beyond the edge differs per map and per direction:
    // around the map a few seeded control points each pick alpine peaks, low hills, flat lowland, open sea or
    // stepped mesas; they blend smoothly with the angle, so one side may be mountains and another a coast
    let sseed = 0; for (let k = 0; k < 24; k++) sseed = (sseed * 31 + Math.round(H[((k * 7919) % (W * W))] * 1000)) | 0;
    const shh = (k) => { let h = Math.imul(sseed ^ (k * 2654435761), 1274126177); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
    const SO = shh(1) * 500, NC = 5, CTL = [];
    const STY = [[1, 1, 0, 0], [0.35, 0.15, 0, 0], [0.15, 0.05, 0, 0], [0.2, 0, 1, 0], [0.7, 0.35, 0, 1]];   // [top, mountains, sea, mesa]
    for (let k = 0; k < NC; k++) CTL.push(STY[(shh(10 + k) * STY.length) | 0]);
    const styleAt = (x, z) => {
      let a = (Math.atan2(z - N / 2, x - N / 2) / (Math.PI * 2) + 1 + shh(3)) % 1 * NC; const i0 = Math.floor(a) % NC, i1 = (i0 + 1) % NC; let t = a - Math.floor(a); t = t * t * (3 - 2 * t);
      const A = CTL[i0], Bq = CTL[i1]; return [A[0] + (Bq[0] - A[0]) * t, A[1] + (Bq[1] - A[1]) * t, A[2] + (Bq[2] - A[2]) * t, A[3] + (Bq[3] - A[3]) * t];
    };
    const hAt = (x, z) => {
      const ox = x < 0 ? -x : x > N ? x - N : 0, oz = z < 0 ? -z : z > N ? z - N : 0;
      const d = Math.max(ox, oz);
      if (d <= 0) return edgeH(x, z);
      const sd = side(x, z);
      const wob = (vnoise(d * 0.045 + (sd ? 13 : 57), (sd ? x : z) * 0.02 + 3) - 0.5) * Math.min(d, 40) * 0.5;
      const e = sd ? edgeH(x + wob, z) : edgeH(x, z + wob);
      const n1 = vnoise(x * 0.06 + 11 + SO, z * 0.06 + 5), n2 = vnoise(x * 0.17 + 3, z * 0.17 + 29 + SO);
      const s0 = 2 + vnoise(x * 0.035 + 23, z * 0.035 + 61) * 14 + vnoise(x * 0.11 + 7, z * 0.11 + 2) * 6;
      const rise = clamp((d - s0) / 34, 0, 1), foot = rise * rise * (3 - 2 * rise);
      const top = 2.6 + n1 * 6.5 + n2 * 1.6 + Math.min(1, Math.max(0, (d - 20) / 24)) * 2.5;
      const far = Math.min(1, Math.max(0, (d - 22) / 70)), mtn = far * (0.4 + far * 0.6) * (vnoise(x * 0.011 + 71 + SO, z * 0.011 + 13) * 30 + vnoise(x * 0.034 + 5, z * 0.034 + 41 + SO) * 10 + Math.pow(vnoise(x * 0.02 + 9 + SO, z * 0.02 + 3), 3) * 18);
      const roll = (n2 - 0.5) * 0.5 * Math.min(1, d / 6);
      if (e < 0) return e;
      // near water that runs on outward, the land stays low (river banks, a coast), not a wall
      let wd = 12; for (let k = 1; k < 12; k++) { const a = sd ? edgeH(x + wob + k, z) : edgeH(x, z + wob + k), b = sd ? edgeH(x + wob - k, z) : edgeH(x, z + wob - k); if (a < 0 || b < 0) { wd = k; break; } }
      const bank = clamp((wd - 1) / 10, 0, 1), bk = bank * bank * (3 - 2 * bank);
      const base = Math.max(e, 0.05), st = styleAt(x, z);
      let hh = base + roll * (1 - foot) + (foot * top * st[0] + mtn * st[1]) * bk;
      if (st[3] > 0.01) { const q = Math.floor(hh / 2.6) * 2.6, fr = hh - q; hh += ((q + Math.min(1, fr * 4) * 2.6 * 0.15) - hh) * st[3] * foot; }
      hh = Math.max(hh, 0.12);
      if (st[2] > 0.01) { const sea = clamp((d - s0 * 0.6) / 10, 0, 1) * st[2]; hh = hh + (-1.3 - hh) * sea * sea * (3 - 2 * sea); }
      return hh;
    };
    const distOut = (x, z) => Math.max(x < 0 ? -x : x > N ? x - N : 0, z < 0 ? -z : z > N ? z - N : 0);
    // signed: outside the map the distance to it, inside MINUS the distance to the nearest edge. (The grids pick
    // their cells with it; distOut is 0 everywhere inside, so the near grid used to cover the WHOLE map 0.3 under
    // the terrain - wasted triangles, and it showed through wherever a foundation lowered the ground.)
    const sdist = (x, z) => { const o = distOut(x, z); return o > 0 ? o : -Math.min(x, z, N - x, N - z); };
    const KH = (this.climate || CLIMATES.temperate).hill;
    const grass = new THREE.Color(KH[0]), grass2 = new THREE.Color(KH[1]), dark = new THREE.Color(KH[2]), rock = new THREE.Color(0x8a847c), rock2 = new THREE.Color(0x6f6a64), snow = new THREE.Color(0xf2f5fa), sand = new THREE.Color(0xd8c690), c = new THREE.Color();
    const detail = makeDetailTexture();
    // one grid over [-R, N+R] with step S; keep(cellDist) picks the cells; drop lowers it (the far grid sits
    // a little under the near one where they overlap, so no seam shows)
    const tcol = this.terrain && this.terrain.geometry.attributes.color ? this.terrain.geometry.attributes.color.array : null;
    const grid = (R, S, keep, drop, near) => {
      const G = Math.round((N + 2 * R) / S) + 1, verts = [], idx = [], id = new Int32Array(G * G).fill(-1);
      const cellOk = (i, j) => i >= 0 && j >= 0 && i < G - 1 && j < G - 1 && keep(sdist(-R + (i + 0.5) * S, -R + (j + 0.5) * S));
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        if (!cellOk(i, j) && !cellOk(i - 1, j) && !cellOk(i, j - 1) && !cellOk(i - 1, j - 1)) continue;
        const x = -R + i * S, z = -R + j * S;
        id[j * G + i] = verts.length / 3;
        // (near grid: only its part under the map is lowered; at the edge it meets the map's own heights)
        verts.push(x, hAt(x, z) - (near ? (distOut(x, z) > 0 || !(x > 0 && z > 0 && x < N && z < N) ? 0 : drop) : drop), z);
      }
      for (let j = 0; j < G - 1; j++) for (let i = 0; i < G - 1; i++) {
        if (!cellOk(i, j)) continue;
        const a = id[j * G + i], b = id[j * G + i + 1], cc = id[(j + 1) * G + i], d = id[(j + 1) * G + i + 1];
        idx.push(a, cc, b, b, cc, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      const uv = new Float32Array((verts.length / 3) * 2);
      for (let v = 0; v < verts.length / 3; v++) { uv[v * 2] = verts[v * 3] / 5; uv[v * 2 + 1] = verts[v * 3 + 2] / 5; }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const nrm = geo.attributes.normal.array, nv = verts.length / 3, col = new Float32Array(nv * 3);
      if (near) {   // normals from the height field itself (as the map's terrain has them): no shading seam at the edge
        for (let v = 0; v < nv; v++) {
          const x = verts[v * 3], z = verts[v * 3 + 2], gx = (hAt(x + 1, z) - hAt(x - 1, z)) / 2, gz = (hAt(x, z + 1) - hAt(x, z - 1)) / 2, l = Math.hypot(gx, 1, gz);
          nrm[v * 3] = -gx / l; nrm[v * 3 + 1] = 1 / l; nrm[v * 3 + 2] = -gz / l;
        }
      }
      for (let v = 0; v < nv; v++) {
        const x = verts[v * 3], y = verts[v * 3 + 1] + drop, z = verts[v * 3 + 2], ny = nrm[v * 3 + 1];
        const n = vnoise(x * 0.13 + 7, z * 0.13 + 3);
        c.copy(grass); if (n > 0.5) c.lerp(grass2, (n - 0.5) * 1.4); else c.lerp(dark, (0.5 - n) * 1.2);
        if (y < 0.25) c.lerp(sand, clamp((0.25 - y) * 3, 0, 0.9));
        if (ny < 0.88) c.lerp(vnoise(x * 0.3, z * 0.3) > 0.5 ? rock : rock2, clamp((0.88 - ny) * 3.2, 0, 0.9));
        if (y > 7.2) c.lerp(rock2, clamp((y - 7.2) / 6, 0, 0.6));                     // bare rock above the forests
        if (y > 13) c.lerp(snow, clamp((y - 13) / 3, 0, 1) * clamp(ny * 1.4 - 0.2, 0, 1)); // snow caps
        const jj = 0.9 + vnoise(x * 0.9, z * 0.9) * 0.14 + (hash2(x | 0, z | 0) - 0.5) * 0.05;
        let r = c.r * jj, gg = c.g * jj, b = c.b * jj;
        // the first tiles out take the colour of the map's edge, so ground runs on without a line
        const dd = distOut(x, z);
        if (near && tcol && dd < 18) {
          const k = (clamp(Math.round(z), 0, N) * W + clamp(Math.round(x), 0, N)) * 3, t = 1 - clamp(dd / (8 + vnoise(x * 0.05 + 9, z * 0.05 + 4) * 10), 0, 1), tt = t * t * (3 - 2 * t);
          r += (tcol[k] - r) * tt; gg += (tcol[k + 1] - gg) * tt; b += (tcol[k + 2] - b) * tt;
        }
        col[v * 3] = r; col[v * 3 + 1] = gg; col[v * 3 + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = this.patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: near ? 0.95 : 0.96, metalness: 0, flatShading: !near }), { outside: true });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.world.add(mesh);
      return mesh;
    };
    grid(B, 2, (d) => d > -2, 0.6, true);           // near hills: 2-tile cells, reaching 2 tiles under the map's edge (0.6 below it)
    grid(340, 8, (d) => d >= 34, 0.6);              // far mountains to the horizon: 8-tile cells (cheap), under the fog
    // pines on the lower, not too steep slopes
    const spots = [];
    for (let z = -B + 1; z < N + B - 1; z += 2.1) for (let x = -B + 1; x < N + B - 1; x += 2.1) {
      const ox = x < 0 ? -x : x > N ? x - N : 0, oz = z < 0 ? -z : z > N ? z - N : 0, d = Math.max(ox, oz);
      if (d < 3) continue;
      const jx = x + (hash2((x * 7) | 0, (z * 7) | 0) - 0.5) * 1.3, jz = z + (hash2((x * 13) | 0, (z * 3) | 0) - 0.5) * 1.3;
      const y = hAt(jx, jz), slope = Math.abs(hAt(jx + 0.6, jz) - y) + Math.abs(hAt(jx, jz + 0.6) - y);
      if (y < 0.3 || y > 6.4 || slope > 1.1) continue;
      // the woods thicken gradually with distance (where they start wanders), so they do not begin in a line at the edge
      const tStart = 2 + vnoise(jx * 0.05 + 77, jz * 0.05 + 19) * 16, dens = clamp((d - tStart) / 14, 0, 1);
      if (vnoise(jx * 0.09 + 50, jz * 0.09 + 20) < 0.48 || hash2((jx * 5) | 0, (jz * 5) | 0) < 0.25 + (1 - dens) * 0.75) continue;
      spots.push(jx, y, jz);
    }
    const n = spots.length / 3; if (!n) return;
    // (cheap pines: two 6-sided tiers on a short dark base, ~26 triangles, no shadows)
    const pineGeo = this._foliageGeo([new THREE.CylinderGeometry(0.06, 0.1, 0.5, 4).translate(0, 0.25, 0), new THREE.ConeGeometry(0.62, 1.2, 6, 1, true).translate(0, 1.05, 0), new THREE.ConeGeometry(0.44, 1.0, 6, 1, true).translate(0, 1.8, 0)]);
    const leaf = new THREE.InstancedMesh(pineGeo, this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { outside: true }), n);
    const pc = (this.climate || CLIMATES.temperate).pine.map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < n; k++) {
      const x = spots[k * 3], y = spots[k * 3 + 1], z = spots[k * 3 + 2], r = hash2((x * 31) | 0, (z * 17) | 0);
      q.setFromAxisAngle(up, r * 6.283); const sc = 0.9 + r * 0.8; s.set(sc, sc * (0.9 + hash2(k, 3) * 0.4), sc); p.set(x, y - 0.05, z);
      m.compose(p, q, s); leaf.setMatrixAt(k, m); leaf.setColorAt(k, pc[k & 3]);
    }
    leaf.castShadow = false; leaf.receiveShadow = false; leaf.frustumCulled = false; this.world.add(leaf);
  }

  // a ground chunk's bounding sphere from the heights of its own vertices (around its box, a hair wider)
  _terrBound(m) {
    const tb = m.userData.tb, x0 = tb[0], z0 = tb[1], x1 = tb[2], z1 = tb[3], W = this.N + 1, H = this._heights;
    let lo = Infinity, hi = -Infinity;
    for (let z = z0; z <= z1; z++) for (let x = x0, i = z * W + x0; x <= x1; x++, i++) { const h = H[i]; if (h < lo) lo = h; if (h > hi) hi = h; }
    const s = m.geometry.boundingSphere;
    s.center.set((x0 + x1) / 2, (lo + hi) / 2, (z0 + z1) / 2);
    s.radius = Math.hypot((x1 - x0) / 2, (hi - lo) / 2, (z1 - z0) / 2) + 0.05;
  }
  // the sim changed heights in a rectangle of vertices (a levelled foundation): move those terrain vertices and
  // recompute their normals (the heights array is shared with the sim, units and buildings follow by themselves)
  _patchTerrain(r) {
    const t = this.terrain; if (!t || !r || !this._seat) return;
    const N = this.N, W = N + 1, H = this._heights, pos = t.geometry.attributes.position, nrm = t.geometry.attributes.normal;
    const x0 = Math.max(0, r.x0 - 1), z0 = Math.max(0, r.z0 - 1), x1 = Math.min(N, r.x1 + 1), z1 = Math.min(N, r.z1 + 1);
    // (2026-12-11) the view keeps its own coast-smoothed copy of the heights: take the sim's new ground (a building's
    //  level pad) into it first, or the patch redrew the old slope and the pad never showed; the shore keeps its smoothing
    { const S = this.game && this.game.map && this.game.map.heights; if (S && S !== H) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const i = z * W + x; if (S[i] > -0.05) H[i] = S[i]; } }
    const h = (x, z) => H[clamp(z, 0, N) * W + clamp(x, 0, N)];
    // (every building asks for its patch and most find the ground as it already is: what really changed is tracked,
    //  so an unchanged patch uploads nothing and re-seats nothing)
    const P = pos.array, Q = nrm.array, seat = this._seat;
    let pLo = 1e9, pHi = -1, nLo = 1e9, nHi = -1;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * W + x, j = i * 3;
      if (P[j + 1] !== H[i]) {
        P[j + 1] = H[i];
        if (i < pLo) pLo = i; pHi = i;
        // decor and trees sit on the lowest ground within their radius (under a tile): every tile this vertex reaches
        for (let tz = Math.max(0, z - 2), tzE = Math.min(N - 1, z + 1); tz <= tzE; tz++) for (let tx = Math.max(0, x - 2), txE = Math.min(N - 1, x + 1); tx <= txE; tx++) seat[tz * N + tx] = 3;
      }
      const nx = h(x - 1, z) - h(x + 1, z), nz = h(x, z - 1) - h(x, z + 1), l = Math.hypot(nx, 2, nz);
      const a = Q[j], b = Q[j + 1], c = Q[j + 2];
      Q[j] = nx / l; Q[j + 1] = 2 / l; Q[j + 2] = nz / l;
      if (Q[j] !== a || Q[j + 1] !== b || Q[j + 2] !== c) { if (i < nLo) nLo = i; nHi = i; }
    }
    this._terrRange(pos, pLo, pHi); this._terrRange(nrm, nLo, nHi);
    if (pHi >= pLo && this._terrChunks) {   // (heights moved: the chunks that hold these vertices get their bounds again)
      const TC = TERRAIN_CHUNK, nC = this._terrNC;
      for (let cz = Math.max(0, Math.floor((z0 - 1) / TC)), czE = Math.min(nC - 1, Math.floor(z1 / TC)); cz <= czE; cz++)
        for (let cx = Math.max(0, Math.floor((x0 - 1) / TC)), cxE = Math.min(nC - 1, Math.floor(x1 / TC)); cx <= cxE; cx++) this._terrBound(this._terrChunks[cz * nC + cx]);
    }
    // re-seat decor (grass, flowers, rocks) and standing trees inside the levelled area so they never float above a lowered bank
    // (only on tiles whose ground moved since they were last seated: what stands on the others is where it would be put again)
    const idx = this._decorMeshes ? this._decorIdx : null, ms = this._decorMeshes, metas = this._decorMeta, tIdx = this.trees ? this._treeIdx : null;
    const tx1 = Math.min(N - 1, x1), tz1 = Math.min(N - 1, z1);
    for (let tz = z0; tz <= tz1; tz++) for (let tx = x0; tx <= tx1; tx++) {
      const key = tz * N + tx, f = seat[key];
      if (f & 1) {
        seat[key] = f & 2;
        const list = idx && idx.get(key);
        if (list) for (let k = 0; k < list.length; k++) {
          const p = list[k], mi = p >> 16, ii = p & 0xffff, m = ms[mi], arr = m.instanceMatrix.array, off = ii * 16;
          if (arr[off] === 0 && arr[off + 5] === 0 && arr[off + 10] === 0) continue; // hidden under a building
          const x = arr[off + 12], z = arr[off + 14], mt = metas && metas[mi];
          const rad = mt ? mt[ii * 2] : 0, sink = mt ? mt[ii * 2 + 1] : -0.02;
          const old = arr[off + 13];
          arr[off + 13] = this.slopeGroundY(x, z, rad) + sink;
          if (arr[off + 13] !== old) m.instanceMatrix.needsUpdate = true;
        }
      }
      const tl = tIdx && tIdx.get(key);
      if (tl) for (let k = 0; k < tl.length; k++) {
        const rec = tl[k];
        if (rec.fall >= 0 || rec.x < x0 || rec.x > x1 || rec.z < z0 || rec.z > z1) continue;
        const y = f & 2 ? this.slopeGroundY(rec.x, rec.z, 0.2) - 0.04 : rec.y;
        // (the matrix is the one already there unless the ground or the wood left in the tree changed)
        if (y === rec.y && rec.e.amount === rec.amt) continue;
        rec.y = y; rec.amt = rec.e.amount;
        this._setTree(rec, this._amtScale(rec), 0);
      }
      // (a tile on the far edge of the box is only partly inside it: its trees beyond the edge are still to be seated)
      if ((f & 2) && tx + 1 <= x1 && tz + 1 <= z1) seat[key] &= 1;
    }
  }
  // part of a terrain attribute changed (vertices lo..hi): only that span is sent to the GPU, not the whole map's
  // buffer (three r160 update ranges; the spans of one frame are joined; without them everything is sent as before)
  _terrRange(attr, lo, hi) {
    if (hi < lo) return;   // (nothing moved: nothing to send)
    attr.needsUpdate = true;
    const R = attr.updateRanges;
    if (!R || !attr.addUpdateRange) return;
    let s = lo * 3, e = (hi + 1) * 3;
    for (let i = R.length - 1; i >= 0; i--) {
      const r = R[i];
      if (s > r.start + r.count || e < r.start) continue;
      if (r.start < s) s = r.start;
      if (r.start + r.count > e) e = r.start + r.count;
      R.splice(i, 1); i = R.length;   // (the grown span may now touch another one)
    }
    if (R.length >= 8) { for (const r of R) { if (r.start < s) s = r.start; if (r.start + r.count > e) e = r.start + r.count; } R.length = 0; }
    attr.addUpdateRange(s, e - s);
  }
  // standing trees by tile (z * N + x, clamped into the map), so a terrain patch visits only its own box
  _treeIdxAdd(rec) {
    const N = this.N, key = clamp(Math.floor(rec.z), 0, N - 1) * N + clamp(Math.floor(rec.x), 0, N - 1);
    let l = this._treeIdx.get(key);
    if (!l) this._treeIdx.set(key, l = []);
    l.push(rec);
  }
  _treeIdxDel(rec) {
    const N = this.N, key = clamp(Math.floor(rec.z), 0, N - 1) * N + clamp(Math.floor(rec.x), 0, N - 1), l = this._treeIdx && this._treeIdx.get(key);
    if (!l) return;
    const i = l.indexOf(rec);
    if (i >= 0) { l[i] = l[l.length - 1]; l.pop(); }
    if (!l.length) this._treeIdx.delete(key);
  }

  _buildWater() {
    const N = this.N, W = N + 1, H = this._heights || this.game.map.heights;
    const d = new Uint8Array(W * W);
    for (let i = 0; i < d.length; i++) d[i] = clamp(-H[i] / 1.4, 0, 1) * 255;
    const dt = (this.depthTex = new THREE.DataTexture(d, W, W, THREE.RedFormat, THREE.UnsignedByteType));
    dt.magFilter = dt.minFilter = THREE.LinearFilter;
    dt.needsUpdate = true;
    this.waterU = {
      uTime: this.shared.uTime, uMapSize: this.shared.uMapSize, uFow: this.shared.uFow, uEdge: this.shared.uEdge,
      uDepth: { value: dt }, uSunDir: { value: this.sunDir },
      uFogColor: { value: new THREE.Color(HORIZON) }, uFogDensity: { value: FOG_DENSITY },
      uDeep: { value: new THREE.Color((this.climate || CLIMATES.temperate).deep) }, uShallow: { value: new THREE.Color((this.climate || CLIMATES.temperate).shallow) },
      uSky: { value: new THREE.Color(0xa9d2f2) },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.waterU, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false });
    const w = (this.water = new THREE.Mesh(new THREE.PlaneGeometry(N + 600, N + 600).rotateX(-Math.PI / 2), mat));
    w.position.set(N / 2, 0, N / 2);
    w.renderOrder = 1;
    this.world.add(w);
  }

  _foliageGeo(parts) {
    const gs = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    const geo = mergeGeometries(gs);
    geo.computeBoundingBox();
    const p = geo.attributes.position, y0 = geo.boundingBox.min.y, y1 = geo.boundingBox.max.y;
    const c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = 0.62 + 0.5 * ((p.getY(i) - y0) / (y1 - y0));
      c[i * 3] = k; c[i * 3 + 1] = k; c[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return geo;
  }

  _addToWorldChunk(mesh, cx, cz) {
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.updateMatrix();
    mesh.matrixWorld.copy(mesh.matrix);
    mesh.matrixWorldNeedsUpdate = false;
    if (!this._worldMacro) { this.world.add(mesh); return; }
    const key = Math.floor(cx / WORLD_MACRO) + ',' + Math.floor(cz / WORLD_MACRO);
    let wc = this._worldMacro.get(key);
    if (!wc) {
      const group = new THREE.Group();
      group.matrixAutoUpdate = false; group.matrixWorldAutoUpdate = false;
      group.updateMatrix(); group.matrixWorld.copy(group.matrix); group.matrixWorldNeedsUpdate = false;
      this.world.add(group);
      this._worldMacro.set(key, wc = { group, box: new THREE.Box3(), sphere: new THREE.Sphere() });
    }
    wc.group.add(mesh);
    const bs = mesh.boundingSphere;
    if (bs) {
      const r = bs.radius + 2, p = this._wPt;
      wc.box.expandByPoint(p.set(bs.center.x - r, bs.center.y - r, bs.center.z - r));
      wc.box.expandByPoint(p.set(bs.center.x + r, bs.center.y + r, bs.center.z + r));
      wc.box.getBoundingSphere(wc.sphere);
    }
  }

  _buildTrees() {
    this.trees = new Map(); this._treeIdx = new Map();
    this._falling = [];
    const list = [];
    for (const e of this.game.entities.values()) if (e.kind === 'resource' && e.type === 'tree') list.push(e);
    const trunkMat = this.patchMaterial(new THREE.MeshLambertMaterial({ color: 0x7a5533 }), { sway: 0.012, hide: true });
    const leafMat = this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sway: 0.03, hide: true });
    // (owner 2026-12-11: another kind of broadleaf instead of the single round ball) an oak-like tree: a taller trunk
    // with two branch stubs and a wide, lumpy crown of a flattened core and five lobes around and above it
    const leafTex = (this._leafTex = this._leafTex || makeLeafTexture());
    const bLeafMat = this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide }), { sway: 0.03, hide: true });
    const bLeafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide });   // (leaf-shaped shadows, not squares)
    const bTrunk = mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.13, 1.15, 6).translate(0, 0.575, 0),
      new THREE.CylinderGeometry(0.03, 0.05, 0.5, 5).rotateZ(0.9).translate(0.2, 1.05, 0),
      new THREE.CylinderGeometry(0.03, 0.05, 0.45, 5).rotateZ(-0.8).rotateY(2.2).translate(-0.12, 1.0, 0.14),
    ]);
    const bLeaf = this._foliageGeo(leafCards([[0, 1.5, 0, 0.55], [0.42, 1.32, 0.12, 0.42], [-0.4, 1.34, 0.25, 0.4], [-0.1, 1.3, -0.42, 0.4], [0.15, 1.9, 0.05, 0.45], [-0.3, 1.78, -0.12, 0.36], [0.35, 1.7, -0.3, 0.36], [0.05, 1.15, 0.35, 0.34]]));
    // more kinds of broadleaf on low ground, in stands (owner 2026-12-11: "başka ağaç çeşitleri de yap"):
    // 2 = poplar (tall narrow column of soft lobes), 3 = umbrella tree (thin trunk, wide flat crown)
    const qTrunk = new THREE.CylinderGeometry(0.06, 0.11, 1.0, 6).translate(0, 0.5, 0);
    const qLeaf = this._foliageGeo(leafCards([[0, 1.05, 0, 0.36], [0.06, 1.45, 0.04, 0.34], [-0.05, 1.85, -0.02, 0.32], [0.03, 2.25, 0.03, 0.27], [0, 2.6, 0, 0.2], [0.18, 1.25, -0.1, 0.24], [-0.16, 1.65, 0.1, 0.24]]));
    const uTrunk = mergeGeometries([
      new THREE.CylinderGeometry(0.05, 0.1, 1.3, 6).translate(0, 0.65, 0),
      new THREE.CylinderGeometry(0.025, 0.04, 0.55, 5).rotateZ(1.0).translate(0.22, 1.35, 0),
      new THREE.CylinderGeometry(0.025, 0.04, 0.5, 5).rotateZ(-1.0).rotateY(1.9).translate(-0.08, 1.33, 0.2),
    ]);
    const uLeaf = this._foliageGeo(leafCards([[0, 1.62, 0, 0.5], [0.5, 1.55, -0.15, 0.42], [-0.5, 1.52, 0.2, 0.42], [0.1, 1.58, 0.5, 0.4], [-0.1, 1.56, -0.5, 0.4], [0.05, 1.78, 0.02, 0.36]]).map((gq) => gq.scale(1, 0.55, 1).translate(0, 0.7, 0)));
    const pTrunk = new THREE.CylinderGeometry(0.07, 0.12, 0.8, 6).translate(0, 0.4, 0);
    const pLeaf = this._foliageGeo([
      new THREE.ConeGeometry(0.58, 1.15, 7).translate(0, 1.15, 0),
      new THREE.ConeGeometry(0.4, 1.0, 7).translate(0, 1.95, 0),
    ]);
    // Trees are drawn in chunks of TREE_CHUNK x TREE_CHUNK tiles, each its own instanced mesh with a bounding
    // sphere: the camera and the sun's shadow camera skip every chunk they do not see (one mesh for the whole map
    // drew all forests twice a frame, the biggest GPU cost on large maps).
    const kindOf = (e) => this._treeKind(e.x, e.z, this.slopeGroundY(e.x, e.z, 0.2));
    const keyOf = (kind, x, z) => kind + ':' + Math.floor(x / TREE_CHUNK) + ':' + Math.floor(z / TREE_CHUNK);
    const caps = new Map();
    for (const e of list) { const k = keyOf(kindOf(e), e.x, e.z); caps.set(k, (caps.get(k) || 0) + 1); }
    const geos = [[bTrunk, bLeaf], [pTrunk, pLeaf], [qTrunk, qLeaf], [uTrunk, uLeaf]];
    const mk = (geo, mat, n, cx, cz, depth) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      if (depth) m.customDepthMaterial = depth;
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // (fixed sphere around the chunk: trees only ever shrink or fall inside it)
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 3, cz), TREE_CHUNK * 0.75 + 3);
      this._addToWorldChunk(m, cx, cz);
      return m;
    };
    this.treeMeshes = new Map();
    // the chunk of a tree, made when first needed (room for a few trees added later)
    this._treeChunk = (kind, x, z) => {
      const key = keyOf(kind, x, z);
      let tm = this.treeMeshes.get(key);
      if (!tm) {
        const n = (caps.get(key) || 0) + 24, cx = (Math.floor(x / TREE_CHUNK) + 0.5) * TREE_CHUNK, cz = (Math.floor(z / TREE_CHUNK) + 0.5) * TREE_CHUNK;
        tm = { trunk: mk(geos[kind][0], trunkMat, n, cx, cz), leaf: mk(geos[kind][1], kind === 1 ? leafMat : bLeafMat, n, cx, cz, kind === 1 ? null : bLeafDepth), n: 0, cap: n, kind, ci: Math.floor(x / TREE_CHUNK), cj: Math.floor(z / TREE_CHUNK) };
        this._treeLook(tm);   // (a generated tree if its file has loaded already)
        this.treeMeshes.set(key, tm);
      }
      return tm;
    };
    const KT = this.climate || CLIMATES.temperate;
    this._leafCols = [KT.leaf.map((c) => new THREE.Color(c)), KT.pine.map((c) => new THREE.Color(c))]; this._leafCols[2] = this._leafCols[3] = [0xd8d8d8, 0xe6e6e6, 0xf2f2f2, 0xffffff].map((c) => new THREE.Color(c));   // (generated models keep their own painted colours)
    for (const e of list) this._addTree(e);
    for (const tm of this.treeMeshes.values()) {
      tm.trunk.instanceMatrix.needsUpdate = true; tm.leaf.instanceMatrix.needsUpdate = true;
      if (tm.leaf.instanceColor) tm.leaf.instanceColor.needsUpdate = true;
    }
    this._treeScan = 0;
    this._treeV = treeVersion();
    try { loadTrees(); } catch (err) { /* procedural trees */ }
  }

  // a tree chunk in the generated tree look (glb-models.js): a textured tree is drawn whole by the crown mesh with
  // its own material (the climate colour only tints it lightly), the trunk mesh then draws nothing
  _treeLook(tm) {
    const gg = treeGeo(tm.kind);
    if (!gg || tm.look === gg) return;
    tm.look = gg; tm.low = false; tm.fullMat = null; this._tfcVer = -1;   // (re-pick full model / dark-fog card)
    if (gg.whole) {
      this._treeTexMat = this._treeTexMat || [];
      let m = this._treeTexMat[tm.kind];
      if (!m) m = this._treeTexMat[tm.kind] = this.patchMaterial(new THREE.MeshLambertMaterial({ map: gg.map }), { sway: 0.03, hide: true });
      this._emptyGeo = this._emptyGeo || new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      tm.trunk.geometry = this._emptyGeo; tm.trunk.visible = false;   // (nothing to draw: no empty draw call, main pass or shadow)
      tm.leaf.geometry = gg.whole; tm.leaf.material = m;
      // the instance colours were the climate's leaf colours (multiplying a grey crown): now only a light tint
      if (tm.leaf.instanceColor) {
        const a = tm.leaf.instanceColor.array;
        for (let i = 0; i < a.length; i++) a[i] = 0.72 + 0.28 * Math.min(1, a[i] * 2.2);
        tm.leaf.instanceColor.needsUpdate = true;
      }
      tm.tex = true;
    } else {
      if (gg.trunk) tm.trunk.geometry = gg.trunk;
      tm.leaf.geometry = gg.leaf;
    }
  }

  // pine high up; on low ground oak, poplar or umbrella tree in stands of a kind (a slow noise picks the stand)
  _treeKind(x, z, y) {
    return 1;   // (owner 2026-12-11: only pines, everywhere)
    if (y > 3.0) return 1;
    const n = vnoise(x * 0.06 + 13, z * 0.06 + 71);
    return n < 0.36 ? 2 : n > 0.66 ? 3 : 0;
  }

  _addTree(e) {
    if (!this.treeMeshes || this.trees.has(e.id)) return;
    const y = this.slopeGroundY(e.x, e.z, 0.2);
    const kind = this._treeKind(e.x, e.z, y);
    const tm = this._treeChunk(kind, e.x, e.z);
    if (tm.n >= tm.cap) return;
    const v = (e.variant | 0) & 3;
    const h = hash2(e.x * 3.3, e.z * 5.1);
    const rec = {
      e, kind, tm, idx: tm.n++, x: e.x, y: y - 0.04, z: e.z,
      s: (e.scale || 1) * (0.85 + v * 0.09 + h * 0.2), sy: 0.9 + hash2(e.z, e.x) * 0.3,
      rot: h * Math.PI * 2, amt: e.amount, fall: -1,
    };
    this.trees.set(e.id, rec); this._treeIdxAdd(rec);
    tm.trunk.count = tm.leaf.count = tm.n;
    this._setTree(rec, this._amtScale(rec), 0);
    const c = this._leafCols[kind][v].clone().multiplyScalar(0.9 + h * 0.25);
    if (tm.tex) { c.r = 0.72 + 0.28 * Math.min(1, c.r * 2.2); c.g = 0.72 + 0.28 * Math.min(1, c.g * 2.2); c.b = 0.72 + 0.28 * Math.min(1, c.b * 2.2); }
    tm.leaf.setColorAt(rec.idx, c);
    if (tm.leaf.instanceColor) tm.leaf.instanceColor.needsUpdate = true;
  }

  _amtScale(rec) {
    const e = rec.e;
    const m = e.maxAmount || e.amount || 1;
    return 0.72 + 0.28 * clamp((e.amount || 0) / m, 0, 1);
  }

  _setTree(rec, mul, tilt) {
    const d = this._dummy, tm = rec.tm;
    d.position.set(rec.x, rec.y, rec.z);
    d.rotation.set(tilt, rec.rot, 0);
    const s = rec.s * mul;
    d.scale.set(s, s * rec.sy, s);
    d.updateMatrix();
    tm.trunk.setMatrixAt(rec.idx, d.matrix);
    tm.leaf.setMatrixAt(rec.idx, d.matrix);
    tm.trunk.instanceMatrix.needsUpdate = true;
    tm.leaf.instanceMatrix.needsUpdate = true;
  }

  _fellTree(e) {
    const rec = this.trees && this.trees.get(e.id);
    if (!rec || rec.fall >= 0) return;
    rec.fall = 0;
    this._falling.push(rec);
    if (this._fogAt(rec.x, rec.z) === 2) {
      this.fx.burst('leaf', rec.x, rec.y + 1.4, rec.z);
      this.fx.burst('wood', rec.x, rec.y + 0.3, rec.z);
    }
  }

  _updateTrees(dt) {
    if (!this.treeMeshes) return;
    // generated tree models arrived: every chunk swaps its trunk / crown look (instances stay as they are)
    if (this._treeV !== treeVersion()) {
      this._treeV = treeVersion();
      for (const tm of this.treeMeshes.values()) this._treeLook(tm);
    }
    // falling animation
    for (let i = this._falling.length - 1; i >= 0; i--) {
      const rec = this._falling[i];
      rec.fall += dt;
      const t = rec.fall;
      if (t >= 1.5) {
        this._setTree(rec, 0, 0);
        this.trees.delete(rec.e.id); this._treeIdxDel(rec);
        this._falling.splice(i, 1);
        if (this._fogAt(rec.x, rec.z) === 2) this.fx.burst('dust', rec.x, rec.y + 0.1, rec.z);
      } else {
        const k = Math.min(t / 0.9, 1);
        const mul = t > 1.0 ? 1 - (t - 1.0) / 0.5 : 1;
        this._setTree(rec, this._amtScale(rec) * Math.max(mul, 0.001), k * k * 1.45);
      }
    }
    // amount-based shrink (throttled)
    this._treeScan -= dt;
    if (this._treeScan <= 0) {
      this._treeScan = 0.5;
      for (const rec of this.trees.values()) {
        if (rec.fall >= 0) continue;
        if (rec.e.amount !== rec.amt) { rec.amt = rec.e.amount; this._setTree(rec, this._amtScale(rec), 0); }
      }
    }
  }

  _buildDecor() {
    const map = this.game.map, N = this.N, T = map.tiles;
    const rnd = mulberry((this.game.cfg && this.game.cfg.seed) || 1337);
    const d = this._dummy;
    // grass tuft: 3 blades
    const gp = [], gc = [], gn = [];
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2 + 0.4, cx = Math.cos(a), sz = Math.sin(a);
      const px = -sz * 0.035, pz = cx * 0.035, lean = 0.09;
      gp.push(cx * 0.03 - px, 0, sz * 0.03 - pz, cx * 0.03 + px, 0, sz * 0.03 + pz, cx * (0.03 + lean), 0.3, sz * (0.03 + lean));
      gc.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.15, 1.15, 1.15);
      gn.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    gGeo.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3));
    gGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    const gMat = this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { sway: 0.28, hide: true });
    const nGrass = Math.min(9000, Math.floor(N * N * 0.45));
    const fGeo = new THREE.IcosahedronGeometry(0.06, 0).translate(0, 0.06, 0);
    const fMat = this.patchMaterial(new THREE.MeshLambertMaterial({}), { sway: 0.2, hide: true });
    const KD = this.climate || CLIMATES.temperate;
    const nFl = 0;   // (owner 2026-12-11: no flower dots on the grass)
    const rGeo = new THREE.DodecahedronGeometry(0.22, 0);
    const rMat = this.patchMaterial(new THREE.MeshLambertMaterial({ color: 0x9a948c, flatShading: true }), { hide: true });
    const nRock = Math.min(700, Math.floor(N * N * 0.035));
    const gcols = KD.blade.map((c) => new THREE.Color(c));
    const fcols = KD.flowers.map((c) => new THREE.Color(c));
    const CH = 32, cs = Math.ceil(N / CH);
    const gBk = new Map(), fBk = new Map(), rBk = new Map();
    const put = (map, x, y, z, matEl, col, rad, sink) => {
      const ck = Math.floor(z / CH) * cs + Math.floor(x / CH);
      let c = map.get(ck);
      if (!c) map.set(ck, c = { mats: [], cols: col ? [] : null, meta: [], x0: x, x1: x, y0: y, y1: y, z0: z, z1: z });
      else {
        if (x < c.x0) c.x0 = x; else if (x > c.x1) c.x1 = x;
        if (y < c.y0) c.y0 = y; else if (y > c.y1) c.y1 = y;
        if (z < c.z0) c.z0 = z; else if (z > c.z1) c.z1 = z;
      }
      for (let m = 0; m < 16; m++) c.mats.push(matEl[m]);
      c.meta.push(rad, sink);
      if (col) c.cols.push(col);
    };
    // (owner 2026-12-11: "kumda çimen çıkıyor") on the soil / sand: no green grass or flowers, only a few dry straw
    // tufts and more small pebbles
    const DA = this.terrain && this.terrain.geometry.attributes.aDry ? this.terrain.geometry.attributes.aDry.array : null, DW = N + 1;
    const soilAt = (x, z) => DA ? DA[Math.round(z) * DW + Math.round(x)] || 0 : 0;
    const straw = [new THREE.Color(0xc9a25a), new THREE.Color(0xb88a46), new THREE.Color(0xd8b878)];
    let ng = 0, nf = 0, nr = 0;
    const tries = (nGrass + nFl + nRock) * 4;
    for (let i = 0; i < tries && (ng < nGrass || nf < nFl || nr < nRock); i++) {
      const x = rnd() * N, z = rnd() * N;
      const t = T[(z | 0) * N + (x | 0)];
      const y = this.heightAt(x, z);
      if (y < 0.15) continue;
      const pick = rnd();
      d.rotation.set(0, rnd() * 6.28, 0);
      const soil = soilAt(x, z) > 0.35;
      if ((t === 0 || t === 6) && pick < 0.8 && ng < nGrass) {
        if (vnoise(x * 0.2, z * 0.2) < 0.35) continue; // clumps
        if (soil && rnd() < 0.8) continue;   // (sparse dry tufts on the soil)
        const s = (soil ? 0.5 : 0.8) + rnd() * (soil ? 0.5 : 1.0), rad = 0.09 * s, sink = -0.02, gy = this.slopeGroundY(x, z, rad) + sink;
        d.position.set(x, gy, z); d.scale.set(s, s * (0.8 + rnd() * 0.6), s); d.updateMatrix();
        put(gBk, x, gy, z, d.matrix.elements, soil ? straw[(rnd() * 3) | 0] : gcols[(rnd() * gcols.length) | 0], rad, sink);
        ng++;
      } else if (t === 0 && !soil && pick < 0.9 && nf < nFl) {
        if (vnoise(x * 0.11 + 50, z * 0.11) < 0.55) continue;
        const s = 0.8 + rnd() * 0.7, rad = 0.07 * s, sink = -0.01, gy = this.slopeGroundY(x, z, rad) + sink;
        d.position.set(x, gy, z); d.scale.set(s, s, s); d.updateMatrix();
        put(fBk, x, gy, z, d.matrix.elements, fcols[(rnd() * fcols.length) | 0], rad, sink);
        nf++;
      } else if ((t === 0 || t === 2 || t === 5 || t === 6) && (pick >= 0.9 || (soil && pick >= 0.8)) && nr < nRock) {
        if (map.blocked && map.blocked[(z | 0) * N + (x | 0)] && t !== 5) continue;
        const s = (soil && t !== 5 ? 0.3 : 0.5) + rnd() * (t === 5 ? 2.2 : soil ? 0.5 : 1.0), rad = 0.22 * s * 0.85, sink = -0.04 * s, gy = this.slopeGroundY(x, z, rad) + sink;
        d.rotation.set(rnd() * 3, rnd() * 6.28, rnd() * 3);
        d.position.set(x, gy, z); d.scale.set(s, s * 0.7, s * (0.7 + rnd() * 0.6)); d.updateMatrix();
        put(rBk, x, gy, z, d.matrix.elements, null, rad, sink);
        nr++;
      }
    }
    const buildChunks = (bk, geo, mat, cast, recv) => {
      const out = [], metas = [];
      for (const c of bk.values()) {
        const cnt = c.mats.length >> 4;
        const m = new THREE.InstancedMesh(geo, mat, cnt);
        m.instanceMatrix.array.set(c.mats);
        m.instanceMatrix.needsUpdate = true;
        if (c.cols) {
          for (let i = 0; i < cnt; i++) m.setColorAt(i, c.cols[i]);
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
        const mx = (c.x0 + c.x1) * 0.5, my = (c.y0 + c.y1) * 0.5, mz = (c.z0 + c.z1) * 0.5;
        const rx = (c.x1 - c.x0) * 0.5, ry = (c.y1 - c.y0) * 0.5, rz = (c.z1 - c.z0) * 0.5;
        m.boundingSphere = new THREE.Sphere(new THREE.Vector3(mx, my, mz), Math.hypot(rx, ry, rz) + 1.5);
        m.frustumCulled = true;
        m.castShadow = cast; m.receiveShadow = recv;
        this._addToWorldChunk(m, mx, mz);
        out.push(m);
        metas.push(new Float32Array(c.meta));
      }
      if (!out.length) { geo.dispose(); mat.dispose(); }
      return { out, metas };
    };
    const gb = buildChunks(gBk, gGeo, gMat, false, true);
    const fb = buildChunks(fBk, fGeo, fMat, false, false);
    const rb = buildChunks(rBk, rGeo, rMat, true, true);
    // (owner 2026-12-11) shores only: reeds at the waterline, soft bushes and tall wet grass a little further up,
    // a few flowers - a lush rim round lakes and rivers; the open land keeps its sparse look
    const extra = [], extraMeta = [];
    if (!KD.snowy) {
      const near = (x, z, rr, f) => { for (let zz = Math.max(0, (z | 0) - rr); zz <= Math.min(N - 1, (z | 0) + rr); zz++) for (let xx = Math.max(0, (x | 0) - rr); xx <= Math.min(N - 1, (x | 0) + rr); xx++) if (f(T[zz * N + xx])) return true; return false; };
      const isW = (t) => t === 3 || t === 4, cOf = (a) => a.map((c) => new THREE.Color(c)), land = (t) => t === 0 || t === 2 || t === 3;
      const KINDS = [
        { n: Math.min(1800, N * N * 0.03 | 0), cols: cOf(KD.blade).map((c) => c.lerp(new THREE.Color(0x7d8a3a), 0.35)), cast: false, sway: 0.35, s: [1.1, 1.8],
          geo: this._foliageGeo([[0.04, 0.8, 0.03, 0], [0.035, 0.65, -0.04, 0.03], [0.03, 0.9, 0.0, -0.05], [0.035, 0.7, 0.05, 0.05]].map(([w, h, ox, oz]) => new THREE.ConeGeometry(w, h, 3).translate(ox, h / 2, oz))),
          ok: (t, x, z) => land(t) && near(x, z, 1, isW) && vnoise(x * 0.14 + 31, z * 0.14 + 7) > 0.5 },   // (reed beds in patches, open shore between)
        { n: Math.min(450, N * N * 0.008 | 0), cols: cOf(KD.leaf).map((c) => c.multiplyScalar(0.85)), cast: true, sway: 0.12, s: [0.9, 1.6],
          geo: this._foliageGeo([new THREE.IcosahedronGeometry(0.26, 0).translate(0, 0.2, 0), new THREE.IcosahedronGeometry(0.2, 0).translate(0.22, 0.14, 0.05), new THREE.IcosahedronGeometry(0.18, 0).translate(-0.15, 0.13, 0.17)]),
          ok: (t, x, z) => land(t) && !near(x, z, 1, isW) && near(x, z, 3, isW) && vnoise(x * 0.2 + 3, z * 0.2 + 51) > 0.62 },   // (a few bushes, clumped)
        { n: Math.min(1800, N * N * 0.028 | 0), cols: cOf(KD.blade).map((c) => c.multiplyScalar(0.8)), cast: false, sway: 0.25, s: [1.0, 1.6],
          geo: this._foliageGeo([0, 1, 2, 3, 4].map((i) => new THREE.ConeGeometry(0.045, 0.45, 3).rotateX(Math.PI / 2 - 0.4).translate(0, 0.12, 0.16).rotateY(i * 1.2566))),
          ok: (t, x, z) => land(t) && near(x, z, 1 + ((vnoise(x * 0.08 + 9, z * 0.08 + 4) * 4) | 0), isW) && rnd() < 0.6 },   // (wet grass thins out at an uneven distance)
      ];
      for (const K of KINDS) {
        const bk = new Map(); let c = 0;
        for (let i = 0; i < K.n * 25 && c < K.n; i++) {
          const x = rnd() * N, z = rnd() * N, t = T[(z | 0) * N + (x | 0)];
          if (!K.ok(t, x, z) || (map.blocked && map.blocked[(z | 0) * N + (x | 0)])) continue;
          const y = this.heightAt(x, z); if (y < -0.12) continue;
          const sc = K.s[0] + rnd() * (K.s[1] - K.s[0]), rad = 0.2 * sc, sink = -0.03, gy = this.slopeGroundY(x, z, rad) + sink;
          d.rotation.set(0, rnd() * 6.28, 0); d.position.set(x, gy, z); d.scale.set(sc, sc * (0.8 + rnd() * 0.4), sc); d.updateMatrix();
          put(bk, x, gy, z, d.matrix.elements, K.cols[(rnd() * K.cols.length) | 0], rad, sink); c++;
        }
        const mat = this.patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sway: K.sway, hide: true });
        const b = buildChunks(bk, K.geo, mat, K.cast, true); extra.push(...b.out); extraMeta.push(...b.metas);
      }
    }
    const grass = gb.out, flowers = fb.out.concat(extra), rocks = rb.out;
    fb.metas.push(...extraMeta);
    this.decor = { grass, flowers, rocks };
    d.rotation.set(0, 0, 0);
    // tile -> decor instances (packed meshIndex * 2^16 + instance), so buildings / rails can hide what they cover
    const idx = new Map(), meshes = grass.concat(flowers, rocks);
    this._decorMeta = gb.metas.concat(fb.metas, rb.metas);
    for (let k = 0; k < meshes.length; k++) {
      const m = meshes[k], arr = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        const tx = Math.floor(arr[i * 16 + 12]), tz = Math.floor(arr[i * 16 + 14]);
        if (tx < 0 || tz < 0 || tx >= N || tz >= N) continue;
        const key = tz * N + tx; let a = idx.get(key); if (!a) idx.set(key, a = []); a.push(k * 65536 + i);
      }
    }
    this._decorIdx = idx; this._decorMeshes = meshes;
    const bs = this.game && this.game.buildings; if (bs) for (const b of bs) if (b && !b.dead) this._hideDecor(b);
  }
  // scale to zero the decor instances (grass / flowers / rocks) on a building's footprint tiles
  _hideDecor(b) {
    const idx = this._decorIdx, ms = this._decorMeshes; if (!idx || !ms || !b) return;
    const N = this.N, s = b.size || 1, tx0 = b.tx != null ? b.tx : Math.floor(b.x - s / 2), tz0 = b.tz != null ? b.tz : Math.floor(b.z - s / 2);
    const Z = this._zeroM || (this._zeroM = new THREE.Matrix4().makeScale(0, 0, 0));
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const a = idx.get((tz0 + j) * N + tx0 + i); if (!a) continue;
      for (const p of a) { const m = ms[(p / 65536) | 0]; if (!m) continue; m.setMatrixAt(p & 65535, Z); m.instanceMatrix.needsUpdate = true; }
      idx.delete((tz0 + j) * N + tx0 + i);
    }
  }

  // ---------------------------------------------------------------- events -> particles
  _subscribe() {
    const g = this.game, ev = g.events;
    if (!ev || !ev.on) return;
    const on = (n, f) => {
      const w = (p) => { try { f(p || {}); } catch (err) { if (!this._warned) { this._warned = true; console.warn('[Renderer] fx handler', n, err); } } };
      ev.on(n, w); this._subs.push([n, w]);
    };
    const vis = (x, z) => this._fogAt(x, z) === 2;
    on('hit', ({ target, x, y, z, proj }) => {
      const px = x != null ? x : target && target.x, pz = z != null ? z : target && target.z;
      if (px == null || !vis(px, pz)) return;
      const py = y != null ? y : this.groundY(px, pz) + 0.8;
      if (proj === 'cannonball') { this.fx.burst('explosion', px, py, pz); this.fx.burst('flash', px, py, pz); this.fx.burst('debris', px, py - 0.4, pz); this.fx.burst('dust', px, py - 0.5, pz); return; }
      if (proj === 'stone') { this.fx.burst('dust', px, py, pz); this.fx.burst('debris', px, py - 0.4, pz); this.fx.burst('stone', px, py, pz); }
      if (target && target.kind === 'building') this.fx.burst(proj ? 'dust' : 'spark', px, py, pz);
      else if (target && target.kind === 'unit') {
        const siege = target.type === 'ram' || target.type === 'catapult' || target.type === 'cannon' || target.type === 'artillery';
        this.fx.burst(siege ? 'spark' : 'blood', px, py, pz);
      } else this.fx.burst('hit', px, py, pz);
    });
    // a healer's pulse (Game._healTick): soft green motes on the friends she healed that this viewer can see
    on('heal', ({ targets }) => {
      if (!targets || !targets.length || !this.fx.burst) return;
      let n = 0;
      for (const t of targets) {
        if (n >= 6) break;
        if (!t || t.dead || t.aboard || t.garrisoned || !g.isEntityVisible(t)) continue;
        this.fx.burst('heal', t.x, this.groundY(t.x, t.z) + 0.56, t.z); n++;
      }
    });
    on('death', ({ e }) => {
      if (!e || !vis(e.x, e.z)) return;
      const y = this.groundY(e.x, e.z);
      if (e.kind === 'building') {
        const s = (e.size || 2) * 0.35;
        for (let i = 0; i < 4; i++) {
          const ox = (Math.random() - 0.5) * 2 * s, oz = (Math.random() - 0.5) * 2 * s;
          this.fx.burst(i === 0 ? 'explosion' : 'dust', e.x + ox, y + 0.6 + Math.random(), e.z + oz);
        }
        this.fx.burst('smoke', e.x, y + 1.2, e.z);
        const n = Math.min(9, 2 + Math.round((e.size || 2) * 1.5)), r = (e.size || 2) * 0.5;
        for (let i = 0; i < n; i++) {
          const ox = (Math.random() - 0.5) * 2 * r, oz = (Math.random() - 0.5) * 2 * r;
          this.fx.burst(i % 3 === 0 ? 'build' : 'debris', e.x + ox, y + 0.3 + Math.random() * 1.2, e.z + oz);
          if (i % 2 === 0) this.fx.burst('dust', e.x + ox, y + 0.2, e.z + oz);
        }
      } else if (e.kind === 'unit') {
        this.fx.burst('dust', e.x, y + 0.2, e.z);
      }
    });
    on('buildComplete', ({ e }) => {
      if (!e || !vis(e.x, e.z)) return;
      this.fx.burst('build', e.x, this.groundY(e.x, e.z) + 0.6, e.z);
    });
    // "+13" over the drop-off building: the local player's own deposits only, where they can see it
    on('deposit', ({ unit, owner, res, amount }) => {
      if (!unit || owner !== (g.me ?? 0) || !(amount > 0)) return;
      const o = unit.order, ge = (id) => (id != null && g.getEntity ? g.getEntity(id) : null);
      let b = o ? ge(o.dropId) : null;
      if (!b && o) { const t = ge(o.targetId); if (t && t.kind === 'building') b = t; }
      const at = b && !b.dead ? b : unit;
      if (!vis(at.x, at.z)) return;
      const y = this.groundY(at.x, at.z) + (at === b ? Math.min(4.2, 1.3 + (b.size || 1) * 0.36) : 2.2);
      this.floaters.add(at.x, y, at.z, res, amount, at.id, this._fv);
    });
    on('gatherTick', ({ unit, res }) => {
      if (!unit || !vis(unit.x, unit.z)) return;
      if (unit.type === 'fishboat') {
        let x = unit.x, z = unit.z;
        const t = unit.targetId != null && g.getEntity ? g.getEntity(unit.targetId) : null;
        if (t) { x = x + (t.x - x) * 0.55; z = z + (t.z - z) * 0.55; }
        this.fx.burst('splash', x, 0.08, z);
        return;
      }
      const k = res === 'wood' ? 'wood' : res === 'stone' ? 'stone' : res === 'gold' ? 'gold' : null;
      if (!k) return;
      let x = unit.x, z = unit.z;
      const t = unit.targetId != null && g.getEntity ? g.getEntity(unit.targetId) : null;
      if (t) { x = x + (t.x - x) * 0.75; z = z + (t.z - z) * 0.75; }
      this.fx.burst(k, x, this.groundY(x, z) + 0.75, z);
      if (k === 'wood' && Math.random() < 0.35) this.fx.burst('leaf', x, this.groundY(x, z) + 1.6, z);
    });
    on('ageUp', ({ owner }) => {
      let x, z;
      const tc = g.buildingsOf ? g.buildingsOf(owner).find((b) => b.type === 'towncenter') : null;
      if (tc) { x = tc.x; z = tc.z; } else { const p = g.players[owner]; if (!p) return; x = p.startX; z = p.startZ; }
      const me = g.me ?? 0;
      if (owner !== me && !vis(x, z)) return;
      const y = this.groundY(x, z);
      this.fx.burst('ageup', x, y + 1.5, z);
      this.fx.burst('ageup', x, y + 3.2, z);
      if (owner !== me) return;
      // celebration: golden bursts ripple outward over every own building + warm light boost
      this._sunBoost = 1;
      const bs = (g.buildingsOf ? g.buildingsOf(me) : []).filter((b) => b && !b.dead)
        .map((b) => ({ b, d: Math.hypot(b.x - x, b.z - z) })).sort((a, b) => a.d - b.d).slice(0, 40);
      this._celebrate = bs.map(({ b, d }) => ({ x: b.x, z: b.z, h: 0.8 + (b.size || 2) * 0.45, t: 0.25 + Math.min(2.6, d * 0.06) }));
    });
    on('treeFelled', ({ e }) => { if (e) this._fellTree(e); });
    on('remove', ({ e }) => {
      if (!e || e.type !== 'tree') return;
      const rec = this.trees.get(e.id);
      if (!rec) return;
      if (rec.fall < 0) { this._fellTree(e); }
    });
    on('spawn', ({ e }) => { if (e && e.kind === 'resource' && e.type === 'tree') this._addTree(e); else if (e && e.kind === 'building') this._hideDecor(e); });
    on('buildStart', ({ e }) => {
      if (!e || e.kind !== 'building') return;
      this._hideDecor(e);
      // a cloud of dust where the foundation is laid (the ground under it was just levelled)
      if (this._fogAt(e.x, e.z) === 2) { const s = e.size || 1; for (let k = 0; k < Math.min(6, 1 + (s >> 1)); k++) this.fx.burst('dust', e.x + (Math.random() - .5) * s * .7, this.groundY(e.x, e.z) + .1, e.z + (Math.random() - .5) * s * .7); }
    });
    on('buildingMoved', ({ e }) => { if (e && e.kind === 'building') this._hideDecor(e); });   // (grass and flowers out of the new footprint)
    on('terrain', (r) => this._patchTerrain(r));
  }

  // ---------------------------------------------------------------- public API
  resize() {
    const c = this.canvas;
    const w = Math.max(1, c.clientWidth || window.innerWidth), h = Math.max(1, c.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._w = w; this._h = h;
  }

  setQuality(q) {
    this.quality = q === 'low' ? 'low' : 'high';
    const low = this.quality === 'low';
    // (low quality also drops the HUD's frosted-glass blur: it costs GPU time every frame over the map; theme3.css .gfx-low)
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('gfx-low', low);
    this.renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    if (this.decor) {
      for (const m of this.decor.grass) m.visible = !low;
      for (const m of this.decor.flowers) m.visible = !low;
    }
    this.scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
    this.resize();
  }

  _ndc(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    return this._v2.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  }

  screenToGround(clientX, clientY) {
    if (!this.game) return null;
    this._ray.setFromCamera(this._ndc(clientX, clientY), this.camera);
    const o = this._ray.ray.origin, d = this._ray.ray.direction;
    if (d.y >= -0.0001) return null;
    const N = this.N;
    let t = Math.max(0, (o.y - 9) / -d.y), prev = t;
    const tMax = t + 700;
    for (; t < tMax; t += 0.4) {
      const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
      if (y <= this.groundY(x, z)) {
        let a = prev, b = t;
        for (let i = 0; i < 7; i++) {
          const m = (a + b) / 2;
          const mx = o.x + d.x * m, mz = o.z + d.z * m;
          if (o.y + d.y * m <= this.groundY(mx, mz)) b = m; else a = m;
        }
        return { x: clamp(o.x + d.x * b, 0.01, N - 0.01), z: clamp(o.z + d.z * b, 0.01, N - 0.01) };
      }
      prev = t;
    }
    return null;
  }

  pick(clientX, clientY, opts = null) {
    if (!this.game) return null;
    this._ray.setFromCamera(this._ndc(clientX, clientY), this.camera);
    if (this.entityView && this.entityView.pick) {
      try {
        const preferBehind = !opts || opts.preferBehind !== false;
        let evOpts = null;
        if (!preferBehind) evOpts = { preferBehind: false };
        else if (this.canvas && this._v && this.groundY) {
          const rect = this.canvas.getBoundingClientRect();
          evOpts = {
            preferBehind: true,
            nearScreen: (e) => {
              const v = this._v.set(e.x, this.groundY(e.x, e.z) + 0.5, e.z).project(this.camera);
              if (!(v.z > -1 && v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1)) return false;
              const sx = (v.x * 0.5 + 0.5) * rect.width + rect.left, sy = (-v.y * 0.5 + 0.5) * rect.height + rect.top;
              const dx = sx - clientX, dy = sy - clientY;
              return dx * dx + dy * dy <= 14 * 14;
            },
          };
        }
        const id = this.entityView.pick(this._ray, evOpts);
        if (id != null) return id;
      } catch (err) { /* ignore */ }
    }
    const p = this.screenToGround(clientX, clientY);
    if (p) {
      if (this.game.deer) {
        let best = null, bd = 1.4 * 1.4;
        for (const a of this.game.deer) {
          if (a.dead || !this.game.isEntityVisible(a)) continue;
          const d = (a.x - p.x) * (a.x - p.x) + (a.z - p.z) * (a.z - p.z);
          if (d <= bd) { bd = d; best = a; }
        }
        if (best) return best.id;
      }
      if (this.game.resourceNear) {
        const r = this.game.resourceNear(p.x, p.z, 1.4);
        if (r && !r.dead && this._fogAt(r.x, r.z) > 0) {
          if (r.type === 'tree') return r.id;
          if (r.type !== 'fish' && (r.x - p.x) * (r.x - p.x) + (r.z - p.z) * (r.z - p.z) <= 1.2 * 1.2) return r.id;
        }
      }
    }
    // Screen-space fallback for small / thin unit proxies in the open (~14 px around cursor), after resource checks.
    // opts.fallback: 'select' (default, any visible unit), 'command' (enemy/neutral only, never own/allied), or false (skip).
    const fb = opts && opts.fallback !== undefined ? opts.fallback : 'select';
    if (fb !== false && this.game.units && this.canvas && this._v && this.groundY) {
      const rect = this.canvas.getBoundingClientRect();
      const me = this.game.me ?? 0, R2 = 14 * 14;
      let bestId = null, bestD2 = R2, bestEnemy = false;
      for (const u of this.game.units) {
        if (u.dead || u.aboard || u.garrisoned || !this.game.isEntityVisible(u)) continue;
        const enemy = !!(this.game.isEnemy && this.game.isEnemy(me, u.owner));
        if (fb === 'command' && (u.owner === me || (this.game.isAlly && this.game.isAlly(u.owner, me)))) continue;
        const v = this._v.set(u.x, this.groundY(u.x, u.z) + 0.5, u.z).project(this.camera);
        if (!(v.z > -1 && v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1)) continue;
        const sx = (v.x * 0.5 + 0.5) * rect.width + rect.left, sy = (-v.y * 0.5 + 0.5) * rect.height + rect.top;
        const dx = sx - clientX, dy = sy - clientY, d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        if (bestId == null || (enemy && !bestEnemy) || (enemy === bestEnemy && d2 < bestD2)) {
          bestId = u.id; bestD2 = d2; bestEnemy = enemy;
        }
      }
      if (bestId != null) {
        if (opts && opts.meta) opts.meta.fallback = true;
        return bestId;
      }
    }
    return null;
  }

  worldToScreen(x, y, z) {
    const v = this._v.set(x, y, z).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    const sx = (v.x * 0.5 + 0.5) * r.width + r.left, sy = (-v.y * 0.5 + 0.5) * r.height + r.top;
    return { x: sx, y: sy, visible: v.z > -1 && v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1 };
  }

  unitsInRect(x0, y0, x1, y1) {
    const out = [];
    if (!this.game) return out;
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const me = this.game.me ?? 0;
    for (const e of this.game.entities.values()) {
      if (e.kind !== 'unit' || e.owner !== me || e.dead || e.aboard || e.garrisoned) continue;
      const s = this.worldToScreen(e.x, this.groundY(e.x, e.z) + 0.5, e.z);
      if (s.visible && s.x >= ax && s.x <= bx && s.y >= ay && s.y <= by) out.push(e.id);
    }
    return out;
  }

  buildingsInRect(x0, y0, x1, y1, foundationsOnly = false) {
    const out = [];
    if (!this.game) return out;
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const me = this.game.me ?? 0;
    for (const e of this.game.buildings || []) {
      if (!e || e.owner !== me || e.dead) continue;
      if (foundationsOnly && e.done) continue;
      const s = this.worldToScreen(e.x, this.groundY(e.x, e.z) + 0.3, e.z);
      if (s.visible && s.x >= ax && s.x <= bx && s.y >= ay && s.y <= by) out.push(e.id);
    }
    return out;
  }

  setSelection(ids) {
    if (this.entityView && this.entityView.setSelection) { try { this.entityView.setSelection(ids || []); } catch (e) { /* ignore */ } }
  }

  setGhost(spec) {
    // placement calls this every frame: the order lines skip their refresh throttle only when the ghost's type
    // changes, or a tower-like ghost (range ring) moves to another tile
    const s = (!spec || Array.isArray(spec)) ? null : spec, o = this._ghostSpec;
    this._ghostSpec = s;
    const ringy = (t) => { const d = t && BUILDINGS[t]; return !!(d && d.atk > 0 && t !== 'towncenter'); };
    const st = s && s.type, ot = o && o.type;
    const mh = s && s.moveHome, omh = o && o.moveHome;
    const mhDiff = (!!mh !== !!omh) || (mh && omh && (mh[0] !== omh[0] || mh[1] !== omh[1]));
    if (this.orderLines && (st !== ot || mhDiff || (ringy(st) && (o.tx !== s.tx || o.tz !== s.tz || o.size !== s.size)))) this.orderLines._t = 0;
    if (this.entityView && this.entityView.setGhost) { try { this.entityView.setGhost(spec); } catch (e) { /* ignore */ } }
  }

  setRoutePreview(pts) {
    const next = Array.isArray(pts) && pts.length >= 4 ? pts : null;
    if (this._routePreview === next) return;
    this._routePreview = next;
    if (this.orderLines) this.orderLines._t = 0;
  }

  // placement ghost turn in quarter turns (0..3), kept until changed; a spec's own .rot wins over it
  setGhostRot(rot) {
    if (this.entityView && this.entityView.setGhostRot) { try { this.entityView.setGhostRot(rot); } catch (e) { /* ignore */ } }
  }

  // the entity an order went to (a tree, mine, bush, fish, animal, farm, foundation...): a ring round it pulses for
  // about a second so the player sees which one the workers took; follows a moving target. Returns false if unknown.
  flashTarget(id, colorHex = 0xffd84a) {
    const g = this.game, e = g && g.entities && g.entities.get(id);
    if (!e || e.dead) return false;
    const r = e.kind === 'building' ? Math.max(1, (e.size || 1) * .71) : e.kind === 'unit' ? .7 : e.type === 'tree' ? .62 * (e.scale || 1) : e.type === 'fish' ? .9 : .75;
    for (let i = this._flashes.length - 1; i >= 0; i--) {   // (a second order on the same target restarts its flash)
      const f = this._flashes[i];
      if (f.id === id) { this.scene.remove(f.mesh); f.mesh.material.dispose(); this._flashes.splice(i, 1); }
    }
    if (!this._markerGeoB) this._markerGeoB = new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2);
    if (!this._flashGeoS) this._flashGeoS = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const mesh = new THREE.Mesh(r > 1.5 ? this._markerGeoB : this._flashGeoS, mat);
    mesh.renderOrder = 30;
    this.scene.add(mesh);
    this._flashes.push({ id, e, mesh, t: 0, r });
    if (this._flashes.length > 8) { const f = this._flashes.shift(); this.scene.remove(f.mesh); f.mesh.material.dispose(); }
    this._updateFlashes(0);
    return true;
  }

  _updateFlashes(dt) {
    const FT = 1.1;
    for (let i = this._flashes.length - 1; i >= 0; i--) {
      const f = this._flashes[i], e = f.e;
      f.t += dt;
      if (f.t >= FT || !e || e.dead) { this.scene.remove(f.mesh); f.mesh.material.dispose(); this._flashes.splice(i, 1); continue; }
      // three beats: the ring breathes out and back while its brightness blinks, fading out on the last one
      const k = f.t / FT, beat = .5 + .5 * Math.cos(f.t * Math.PI * 2 * 2.7), s = f.r * (1 + .14 * beat);
      f.mesh.position.set(e.x, this.groundY(e.x, e.z) + 0.13, e.z);
      f.mesh.scale.set(s, 1, s);
      f.mesh.material.opacity = (.35 + .65 * beat) * (k < .75 ? 1 : (1 - k) / .25);
    }
  }

  // radius > 0: the ring closes onto a footprint of that radius and stays around it (a building as the target),
  // drawn with a thinner ring of radius 1 so a big ring is not a thick band
  addMarker(x, z, colorHex = 0x7dff7a, radius = 0) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false });
    if (radius > 0 && !this._markerGeoB) this._markerGeoB = new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(radius > 0 ? this._markerGeoB : this._markerGeo, mat);
    mesh.position.set(x, this.groundY(x, z) + 0.12, z);
    mesh.renderOrder = 30;
    this.scene.add(mesh);
    this._markers.push({ mesh, t: 0, r: radius });
    if (this._markers.length > 24) { const m = this._markers.shift(); this.scene.remove(m.mesh); m.mesh.material.dispose(); }
  }

  _updateMarkers(dt) {
    for (let i = this._markers.length - 1; i >= 0; i--) {
      const m = this._markers[i];
      m.t += dt;
      const k = m.t / 0.65;
      if (k >= 1) { this.scene.remove(m.mesh); m.mesh.material.dispose(); this._markers.splice(i, 1); continue; }
      const e = 1 - (1 - k) * (1 - k), s = m.r > 0 ? m.r * (1.35 - 0.35 * e) : 1.5 - 1.2 * e;
      m.mesh.scale.set(s, 1, s);
      m.mesh.material.opacity = 1 - k * k;
    }
  }

  _updateCamera(dt) {
    const cam = this.cam, c = this._c, N = this.N;
    if (!isFinite(cam.tx)) cam.tx = N / 2;
    if (!isFinite(cam.tz)) cam.tz = N / 2;
    if (!isFinite(cam.dist)) cam.dist = 26;
    if (!isFinite(cam.yaw)) cam.yaw = 0;
    if (!isFinite(cam.pitch)) cam.pitch = 0.87;
    cam.tx = clamp(cam.tx, 0, N); cam.tz = clamp(cam.tz, 0, N);
    cam.dist = clamp(cam.dist, 8, 90);
    cam.pitch = clamp(cam.pitch, 0.42, 1.4);
    const k = 1 - Math.exp(-dt * 12);
    c.tx += (cam.tx - c.tx) * k; c.tz += (cam.tz - c.tz) * k;
    c.dist += (cam.dist - c.dist) * k; c.yaw += (cam.yaw - c.yaw) * k; c.pitch += (cam.pitch - c.pitch) * k;
    const ty = this.groundY(c.tx, c.tz);
    const hd = c.dist * Math.cos(c.pitch);
    const px = c.tx + Math.sin(c.yaw) * hd, pz = c.tz + Math.cos(c.yaw) * hd;
    let py = ty + c.dist * Math.sin(c.pitch);
    py = Math.max(py, this.groundY(px, pz) + 1.5);
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(c.tx, ty, c.tz);
    const nr = clamp(c.dist * 0.05, 1, 4);   // (the camera stays >= ~0.4 x dist above the ground it looks at)
    if (Math.abs(this.camera.near - nr) > 0.02) { this.camera.near = nr; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();
    this.sky.position.copy(this.camera.position);

    // sun: slow drift, shadow frustum follows camera target
    const az = 0.85, el = 0.92;   // (owner 2026-12-11: the slow sun drift turned the shadow map a hair every frame - shadows flickered; the sun now stands still)
    this.sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    const half = Math.ceil(clamp(c.dist * 1.05, 16, 80) / 8) * 8;   // (in steps: a frustum that resizes every zoom frame made shadows shimmer)
    const sc = this.sun.shadow.camera;
    if (Math.abs(half - this._shadowHalf) > 0.5) {
      this._shadowHalf = half;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
      sc.updateProjectionMatrix();
    }
    // focus slightly ahead of the target (toward the far side of the view), snapped to shadow-map texel increments
    // in light space so shadow edges stay stable instead of shimmering while the camera pans
    const sh = this._shadowHalf || half;
    const fx = c.tx - Math.sin(c.yaw) * sh * 0.25, fz = c.tz - Math.cos(c.yaw) * sh * 0.25;
    const zx = this.sunDir.x, zy = this.sunDir.y, zz = this.sunDir.z;
    const rl = Math.hypot(zz, zx) || 1, rx = zz / rl, rz = -zx / rl;
    const ux = zy * rz, uy = zz * rx - zx * rz, uz = -zy * rx;
    const texel = (2 * sh) / ((this.sun.shadow.mapSize && this.sun.shadow.mapSize.x) || 2048);
    const sr = Math.round((fx * rx + fz * rz) / texel) * texel;
    const su = Math.round((fx * ux + ty * uy + fz * uz) / texel) * texel;
    const sw = fx * zx + ty * zy + fz * zz;
    const sx = sr * rx + su * ux + sw * zx;
    const sy = su * uy + sw * zy;
    const sz = sr * rz + su * uz + sw * zz;
    this.sun.target.position.set(sx, sy, sz);
    this.sun.position.set(sx + zx * 140, sy + zy * 140, sz + zz * 140);
    this.sun.target.updateMatrixWorld();
  }

  /** Per-age sky/fog/sun tint (local player game.me) + age-up celebration bursts and light boost. */
  _updateAtmosphere(dt) {
    const p = this.game && this.game.players ? this.game.players[this.game.me ?? 0] : null;
    const age = clamp(p && p.age != null ? p.age | 0 : 1, 0, AGE_ATMO.length - 1);
    const T = this._atmoT;
    if (age !== this._atmoAge) {
      const first = this._atmoAge < 0;
      this._atmoAge = age;
      const a = AGE_ATMO[age], ca = this.climate && this.climate.atmo;
      T.h.setHex(a.h); T.z.setHex(a.z); T.s.setHex(a.s); T.d = a.d * ((this.climate && this.climate.fog) || 1);
      if (ca) { const t = new THREE.Color(); if (ca.h) T.h.lerp(t.setHex(ca.h), ca.mix); if (ca.z) T.z.lerp(t.setHex(ca.z), ca.mix); if (ca.s) T.s.lerp(t.setHex(ca.s), ca.mix); }
      if (first) { this.scene.fog.color.copy(T.h); this.skyU.uHorizon.value.copy(T.h); this.skyU.uZenith.value.copy(T.z); this.sun.color.copy(T.s); this._fogD = T.d; }
    }
    const k = 1 - Math.exp(-dt * 0.9);
    this.scene.fog.color.lerp(T.h, k);
    this.skyU.uHorizon.value.lerp(T.h, k);
    this.skyU.uZenith.value.lerp(T.z, k);
    this.sun.color.lerp(T.s, k);
    this._fogD += (T.d - this._fogD) * k;
    this.scene.fog.density = this._fogD;
    if (this.waterU) {
      if (this.waterU.uFogColor) this.waterU.uFogColor.value.copy(this.scene.fog.color);
      if (this.waterU.uFogDensity) this.waterU.uFogDensity.value = this._fogD;
    }
    if (this._sunBoost > 0) this._sunBoost = Math.max(0, this._sunBoost - dt / 2);
    const e = this._sunBoost;
    this.sun.intensity = SUN_BASE * ((this.climate && this.climate.sunK) || 1) * (1 + 0.25 * e * e * (3 - 2 * e));
    const c = this._celebrate;
    if (c.length) {
      for (let i = c.length - 1; i >= 0; i--) {
        const q = c[i]; q.t -= dt;
        if (q.t > 0) continue;
        c.splice(i, 1);
        const y = this.groundY(q.x, q.z);
        this.fx.burst('gold', q.x, y + q.h, q.z);
        this.fx.burst('spark', q.x, y + q.h + 0.4, q.z);
        this.fx.burst('gold', q.x, y + q.h + 0.9, q.z);
      }
    }
  }

  render(dt) {
    const gl = this.renderer.getContext();
    if (this._ctxLost || gl.isContextLost()) return;
    dt = clamp(dt || 0, 0, 0.1);
    this.time += dt;
    this.shared.uTime.value = this.time;
    this._updateCamera(dt);
    const camFr = this._camFr.setFromProjectionMatrix(this._frM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    let shFr = null;
    if (this.renderer.shadowMap.enabled && this.sun.castShadow) {
      this.sun.updateMatrixWorld();
      this.sun.shadow.updateMatrices(this.sun);
      shFr = this.sun.shadow.getFrustum();
    }
    if (this._worldMacro) {
      for (const wc of this._worldMacro.values()) {
        wc.group.visible = wc.sphere.radius > 0 && (camFr.intersectsSphere(wc.sphere) || (shFr ? shFr.intersectsSphere(wc.sphere) : false));
      }
    }
    if (this.game) {
      this._updateFow(dt);
      this._treeFogCull();
      this._updateTrees(dt);
      if (this.entityView) {
        try { this.entityView.update(dt, this.time, camFr, shFr); }
        catch (err) { if (!this._warnedEV) { this._warnedEV = true; console.error('[Renderer] entityView.update', err); } }
      }
      // rally flag line / shift waypoint line / range outline of the selection or placement ghost (view only)
      try { this.orderLines.update(dt, this.game, this.entityView && this.entityView.selected, this._olH, this._olC, this._ghostSpec, this._routePreview); }
      catch (err) { if (!this._warnedOL) { this._warnedOL = true; console.error('[Renderer] orderLines', err); } }
    }
    this._updateMarkers(dt);
    this._updateFlashes(dt);
    this._updateAtmosphere(dt);
    this.fx.scale = (this._h * this.renderer.getPixelRatio() * 0.5) / Math.tan((this.camera.fov * Math.PI) / 360);
    this.fx.update(dt);
    this.floaters.update(dt, this._fv);
    // (a resolution change clears the canvas: it happens right before drawing, so no frame is left black)
    this._adaptResolution();
    try { glbWarm(this.renderer); } catch (err) { /* warming is only a head start */ }
    try {
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      // Loss can occur inside the draw, before webglcontextlost is dispatched.
      // Three r160 passes a null createShader result straight to shaderSource.
      if (!gl.isContextLost()) throw err;
    }
  }

  // a screenshot for a @claude feedback line (2026-11-25): draws the scene again and copies the canvas in the same
  // task (the WebGL buffer is still intact then, no preserveDrawingBuffer needed), downscaled to maxW, as a JPEG
  // data URL; null when it fails. The HUD (HTML) is not in it.
  snapshot(maxW = 960, q = 0.6) {
    try {
      if (this._ctxLost || this.renderer.getContext().isContextLost()) return null;
      const src = this.renderer.domElement;
      this.renderer.render(this.scene, this.camera);
      const k = Math.min(1, maxW / Math.max(1, src.width)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      let url = c.toDataURL('image/jpeg', q);
      if (url.length > 200000) url = c.toDataURL('image/jpeg', 0.4);
      return /^data:image\/jpeg;base64,/.test(url) && url.length <= 300000 ? url : null;
    } catch { return null; }
  }

  // Dynamic resolution: when frames stay slow (under ~45 fps for 2 s) the render resolution steps down a little,
  // and it steps back up once frames are fast again for a while. Smoothness first; the HUD is not affected.
  _adaptResolution() {
    const now = performance.now(), last = this._arLast || now;
    this._arLast = now;
    const ft = now - last;
    if (ft <= 0 || ft > 250) return;                       // (first frame, tab switch, a stall: not a measure)
    this._arAvg = this._arAvg == null ? ft : this._arAvg * 0.95 + ft * 0.05;
    // (judged on a steady average over 4 s, so a single hitch never changes it; going back up waits 30 s
    //  after the last step down, so it does not flip back and forth)
    if (now - (this._arT || 0) < 4000) return;
    const maxPr = this.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 2), minPr = Math.min(maxPr, 0.75);
    const pr = this.renderer.getPixelRatio();
    // stepping all the way down did not make frames any faster (the browser holds the frame rate itself, e.g.
    // Chrome's Energy Saver caps every page at 30 fps): go back to the resolution the steps started from, and do not
    // step down again while frames stay about that slow
    const st = this._arStep;
    if (st) {
      if (this._arAvg < st.avg * 0.9) this._arStep = null;   // (a gain: keep the lower resolution)
      else if (pr <= minPr + 0.01) {
        this._arStep = null; this._arT = now; this._arCapAvg = this._arAvg;
        this.renderer.setPixelRatio(st.pr); this.resize();
        return;
      }
    }
    if (this._arCapAvg != null && this._arAvg < this._arCapAvg * 0.6) this._arCapAvg = null;   // (the cap is gone)
    if (this._arAvg > 24 && pr > minPr + 0.01 && !(this._arCapAvg != null && this._arAvg < this._arCapAvg * 1.15)) {
      this._arT = now; this._arSlowAt = now; if (!this._arStep) this._arStep = { pr, avg: this._arAvg };
      this.renderer.setPixelRatio(Math.max(minPr, pr - 0.25)); this.resize();
    } else if (this._arAvg < 17.5 && pr < maxPr - 0.01 && now - (this._arSlowAt || 0) > 30000) {
      this._arT = now;
      this.renderer.setPixelRatio(Math.min(maxPr, pr + 0.25)); this.resize();
    }
  }
}
