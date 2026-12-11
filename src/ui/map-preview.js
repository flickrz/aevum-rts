// Aevum - small pictures of the map types for the "Yeni Oyun" screen. Each one is a real map from the game's own
// generator (a small 112-tile map with a fixed seed: the same picture every time), drawn from above: land and
// water in the chosen climate's colours, light from the north-west on the hills, forests, gold and stone, and the
// players' start spots. Built one per frame and cached, so the screen opens at once.
import { Game } from '../sim/game.js';
import { PLAYER_COLORS } from '../data.js';
import { CLIMATES } from '../render/renderer.js';
import { LATEST } from '../changelog.js';

const SIZE = 192, SEED = 424242;   // (owner 2026-12-11: at 112 tiles the map scripts drew other shapes than in the game)
const cache = new Map();   // type|enemies|climate -> canvas
// (owner 2026-12-11: "minimaplar niye çok yavaş yükleniyor") each picture is a whole map script run (~0.5 s), so a painted
// picture is also kept in localStorage: the setup screen shows it at once on every later visit. The key carries the
// game version, so a new map generator paints fresh ones.
const VER = LATEST || 'v';
const LS = 'aevMapPrev3|' + VER + '|';
function stored(key, cb) {
  let url = null; try { url = localStorage.getItem(LS + key); } catch (e) { /* ignore */ }
  if (!url) return false;
  const im = new Image();
  im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); cache.set(key, c); cb(c); };
  im.onerror = () => { try { localStorage.removeItem(LS + key); } catch (e) { /* ignore */ } };
  im.src = url;
  return true;
}
function store(key, c) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('aevMapPrev') && !k.startsWith(LS)) localStorage.removeItem(k); }   // (old versions)
    localStorage.setItem(LS + key, c.toDataURL('image/webp', 0.85));
  } catch (e) { /* full or blocked: memory cache only */ }
}
const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// map data for a type: from the worker (off the main thread) when it can start, else built here
function data(type, enemies) {
  return new Promise((resolve) => {
    const w = worker();
    if (!w) { resolve(build(type, enemies)); return; }
    const id = ++wid; wjobs.set(id, (m) => resolve(m.ok ? m : build(type, enemies)));
    w.postMessage({ id, type, enemies, size: SIZE, seed: SEED });
  });
}
let W = null, wid = 0, wdead = false;
const wjobs = new Map();
function worker() {
  if (W || wdead) return W;
  try {
    // a blob module that imports the real one: works when the code comes from the CDN (another origin) too
    const url = new URL('./map-preview-worker.js', import.meta.url).href;
    const blob = URL.createObjectURL(new Blob(['import ' + JSON.stringify(url) + ';'], { type: 'text/javascript' }));
    W = new Worker(blob, { type: 'module' });
    W.onmessage = (ev) => { const m = ev.data, cb = wjobs.get(m.id); if (cb) { wjobs.delete(m.id); cb(m); } };
    W.onerror = () => { wdead = true; W = null; const l = [...wjobs.values()]; wjobs.clear(); for (const cb of l) cb({ ok: false }); };
  } catch (e) { wdead = true; W = null; }
  return W;
}
function build(type, enemies) {
  const g = new Game({ mapSize: SIZE, enemies, difficulty: 'easy', startRes: 'normal', startAge: 0, sandbox: true, seed: SEED, mapType: type });
  const res = [];
  for (const e of g.entities.values()) {
    if (e.kind !== 'resource' || e.dead) continue;
    const k = e.type === 'tree' ? 1 : e.type === 'gold' ? 2 : e.type === 'stone' ? 3 : 0;
    if (k) res.push(e.x, e.z, k, e.id);
  }
  return { ok: true, N: g.map.size, tiles: g.map.tiles, heights: g.map.heights, res, spots: g.players.map((p) => [p.startX || 0, p.startZ || 0]) };
}

function paint(D, climate) {
  const C = CLIMATES[climate] || CLIMATES.temperate;
  const N = D.N, V = N + 1, h = D.heights;
  const col = [C.mm[0], [126, 100, 66], rgb(C.sand || 0xd8c48a), rgb(C.shallow), rgb(C.deep), [128, 124, 118], C.mm[1]];
  const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  const cx = cv.getContext('2d'), img = cx.createImageData(N, N), d = img.data;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = z * N + x, t = D.tiles[i];
    let c = col[t] || col[0];
    const hc = h[z * V + x], dx = h[z * V + x + 1] - hc, dz = h[(z + 1) * V + x] - hc;
    const s = Math.max(-0.35, Math.min(0.35, -(dx + dz) * 0.35));
    if (t === 5) c = mix(c, [236, 234, 228], Math.max(0, Math.min(0.7, (hc - 2) / 6)));
    const k = t === 3 || t === 4 ? 1 : 1 + s;
    d[i * 4] = c[0] * k; d[i * 4 + 1] = c[1] * k; d[i * 4 + 2] = c[2] * k; d[i * 4 + 3] = 255;
  }
  const leaf = (C.leaf || [0x4c8f35]).map(rgb), pine = (C.pine || [0x2f6b3a]).map(rgb);
  for (let j = 0; j < D.res.length; j += 4) {
    const x = D.res[j], z = D.res[j + 1], kind = D.res[j + 2], id = D.res[j + 3];
    if (kind !== 1) continue;
    const i = (Math.min(N - 1, z | 0) * N + Math.min(N - 1, x | 0)) * 4, p = ((id * 2654435761) >>> 0) % 7;
    const c = mix(p < 3 ? pine[p % pine.length] : leaf[p % leaf.length], [20, 30, 15], 0.18);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
  cx.putImageData(img, 0, 0);
  // (owner 2026-12-11: the pictures looked blocky) smooth upscale, then mines and start spots drawn crisp at full size
  const S = 2, out = document.createElement('canvas'); out.width = N * S; out.height = N * S;
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high'; o.drawImage(cv, 0, 0, N * S, N * S);
  for (let j = 0; j < D.res.length; j += 4) {
    const kind = D.res[j + 2]; if (kind === 1) continue;
    o.beginPath(); o.arc(D.res[j] * S, D.res[j + 1] * S, 2.4, 0, Math.PI * 2);
    o.fillStyle = kind === 2 ? '#ecc446' : '#d4d4d8'; o.fill();
  }
  D.spots.forEach(([sx, sz], k) => {
    const c = PLAYER_COLORS[k] ?? 0xffffff;
    o.beginPath(); o.arc(sx * S, sz * S, 9, 0, Math.PI * 2); o.fillStyle = '#' + c.toString(16).padStart(6, '0'); o.fill();
    o.lineWidth = 3; o.strokeStyle = '#fff'; o.stroke();
  });
  return out;
}

// -> a canvas now if it is cached, else null and cb(canvas) when it is ready (maps are built in the worker, one at a time)
const queue = [];
const dataCache = new Map();   // type|enemies -> map data (a climate change repaints without a new map)
let busy = false;
function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const job = queue.shift();
  const dk = job.type + '|' + job.enemies;
  Promise.resolve(dataCache.get(dk) || data(job.type, job.enemies)).then((D) => {
    let c = cache.get(job.key);
    if (!c && D) { dataCache.set(dk, D); try { c = paint(D, job.climate); } catch (e) { console.warn('[map preview]', e); c = null; } if (c) { cache.set(job.key, c); store(job.key, c); } }
    for (const cb of job.cbs) { try { cb(c); } catch (e) { /* ignore */ } }
  }).catch((e) => console.warn('[map preview]', e)).finally(() => { busy = false; setTimeout(pump, 0); });
}
export function mapPreview(type, enemies, climate, cb) {
  const key = type + '|' + enemies + '|' + climate;
  if (cache.has(key)) return cache.get(key);
  if (!queue.find((q) => q.key === key) && stored(key, cb)) return null;
  const j = queue.find((q) => q.key === key);
  if (j) j.cbs.push(cb); else queue.push({ key, type, enemies, climate, cbs: [cb] });
  pump();
  return null;
}
// the climate a 'random' pick shows in the previews
export const previewClimate = (c) => (CLIMATES[c] ? c : 'temperate');
