// Aevum - sounds are not all loaded at boot any more (src/audio.js): at boot only the menu's own few, the rest in the
// background after the menu had a head start, at once when a match starts, and a sound asked for before its file is
// there starts that download and is skipped that one time (never an error).
// Run: node test/audio-lazy-test.mjs
let bad = 0;
const ok = (c, t) => { if (!c) bad++; console.log((c ? '  ok   ' : '  FAIL ') + t); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a fake browser: fetch (slow enough to count what runs at a time), AudioContext, timers we can fire by hand
const fetched = [];
let inFlight = 0, maxFlight = 0, failAll = false;
globalThis.fetch = async (url) => {
  const fx = !String(url).includes('/vo/');   // (effect files are counted at a time; voice lines load 4 at a time after them)
  fetched.push(String(url)); if (fx) { inFlight++; maxFlight = Math.max(maxFlight, inFlight); }
  await sleep(2); if (fx) inFlight--;
  if (failAll) throw new Error('offline');
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
};
const node = () => ({ connect() {}, disconnect() {}, gain: { value: 0, setTargetAtTime() {}, cancelScheduledValues() {} }, pan: { value: 0 }, playbackRate: { value: 1 }, start() { started++; }, stop() {}, threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} });
let started = 0;
class FakeAC {
  constructor() { this.state = 'running'; this.currentTime = 100; this.destination = {}; }
  createGain() { return node(); } createDynamicsCompressor() { return node(); } createBufferSource() { return node(); } createStereoPanner() { return node(); }
  decodeAudioData(arr, done) { done({ duration: 1 }); }
  resume() { return Promise.resolve(); }
}
globalThis.window = { AudioContext: FakeAC };
const timers = [];
const realSetTimeout = globalThis.setTimeout;
const { AudioManager } = await import('../src/audio.js');
const sfx = (list) => list.filter((u) => !u.includes('/vo/')).map((u) => /sfx\/(.+)\.mp3$/.exec(u)[1]);

// (the manager's own timers are caught, the test's sleeps are not)
function make() {
  const a = new AudioManager();
  globalThis.setTimeout = (fn, ms) => (ms >= 1000 ? (timers.push(fn), 0) : realSetTimeout(fn, ms));
  const p = a.init();
  globalThis.setTimeout = realSetTimeout;
  return { a, p };
}

console.log('boot');
let { a, p } = make();
await p;
const boot = sfx(fetched).sort();
ok(boot.join(' ') === 'bells click_a click_b dclick7 k_hud k_tick mclick', 'boot loads only the menu\'s sounds: ' + boot.join(' '));
ok(!a._ready && timers.length === 1, 'the rest waits for its timer');
ok(a.play('ui_click') === true && a.play('ui_error') === true && a.play('invite') === true, 'the menu\'s sounds play');

console.log('a sound before its file is there');
let n0 = fetched.length;
ok(a.play('researched') === false && fetched.length > n0, 'not loaded: skipped once, its file is requested');
await sleep(20);
ok(a.play('researched') === true, 'the next time it plays');
n0 = fetched.length;
a.lastPlay = {};
ok(a.play('swordClash', { x: 0, z: 0 }) === false && fetched.length === n0 + 6, 'a sound with variants: all its files requested');
await sleep(20);
n0 = fetched.length; a.lastPlay = {};
ok(a.play('swordClash', { x: 0, z: 0 }) === true && fetched.length === n0, 'then it plays and nothing is requested again');

console.log('background loading');
maxFlight = 0; n0 = fetched.length;
timers.shift()();   // the head start is over
await sleep(5);
ok(fetched.length > n0 && maxFlight <= 3, 'a few files at a time (' + maxFlight + ')');
for (let i = 0; i < 400 && !a._ready; i++) await sleep(5);
ok(a._ready && maxFlight <= 3, 'all effects and beds loaded, never more than 3 at a time');
const all = sfx(fetched);
ok(new Set(all).size === all.length, 'no file fetched twice (' + all.length + ' effect files)');
ok(['amb_water', 'amb_forest', 'amb_village', 'amb_meadow', 'chop1', 'horn_end'].every((f) => a.buffers.has(f)), 'beds and effects are there');
for (let i = 0; i < 600 && fetched.filter((u) => u.includes('/vo/')).length < 100; i++) await sleep(5);
await sleep(50);
const vo = fetched.filter((u) => u.includes('/vo/'));
ok(vo.length > 100 && vo.every((u) => /\/vo\/[a-z0-9]+_tr_/.test(u)) && new Set(vo).size === vo.length, 'then the voice lines of the language, each once (' + vo.length + ')');

console.log('a match starts before the background loading');
fetched.length = 0; timers.length = 0; maxFlight = 0;
({ a, p } = make());
await p;
a.demo = true; a.attach({ events: { on() {}, off() {} }, players: [] });
await sleep(10);
ok(sfx(fetched).length === 7, 'the menu\'s background battle does not start the loading');
a.demo = false; a.attach({ events: { on() {}, off() {} }, players: [] });
await sleep(5);
ok(sfx(fetched).length > 7 && maxFlight > 3 && maxFlight <= 12, 'a match does, many at a time (' + maxFlight + ')');
for (let i = 0; i < 400 && !a._ready; i++) await sleep(5);
ok(a._ready, 'and everything is loaded');
timers.shift()(); await sleep(10);
ok(new Set(sfx(fetched)).size === sfx(fetched).length, 'the late timer fetches nothing twice');

console.log('unit voice volume and mute');
for (let i = 0; i < 600 && !a.buffers.has('vo/vm1_tr_move1'); i++) await sleep(5);
const fakeGame = { me: 0, getEntity(id) { return id === 4 ? { id: 4, kind: 'unit', type: 'villager', owner: 0, dead: false } : null; } };
a.game = fakeGame;
const s0 = started;
a.setVolume('voice', 0);
ok(a.getVolume('voice') === 0, 'voice volume sets to 0');
a.voice([4], 'move');
ok(started === s0, 'muted voice plays nothing');
a.setVolume('sfx', 0);
a.setVolume('voice', 0.7);
ok(a.getVolume('voice') === 0.7 && a.getVolume('sfx') === 0, 'voice and sfx volumes are independent');
a.voice([4], 'move');
ok(started === s0 + 1, 'voice plays when voice > 0 even if sfx === 0');

console.log('web audio music (no HTMLAudioElement / media session)');
const m0 = started;
a.setVolume('music', 0.6);
a.setMenuMusic(true);
await sleep(25);
ok(started === m0 + 1 && a._menuMus && a._menuMus.src && a._menuMus.src.loop === true, 'menu music plays through Web Audio BufferSource without Audio element');
a.setMenuMusic(false);
a.ctx.currentTime += 10;
a._updateMusic();
ok(a._menuMus && !a._menuMus.src, 'menu music stops and releases source after fade out');

console.log('no network, no AudioContext');
fetched.length = 0; timers.length = 0; failAll = true;
({ a, p } = make());
await p;
let threw = false;
try { a.play('ui_click'); a.play('chop', { x: 0, z: 0 }); a.loadRest(true); a.voice([1], 'move'); a.resume(); } catch (e) { threw = true; }
for (let i = 0; i < 400 && !a._ready; i++) await sleep(5);
ok(!threw && a._ready && a.buffers.size === 0, 'offline: nothing throws, nothing plays');
failAll = false;
globalThis.window = {};
const b = new AudioManager();
threw = false;
try { await b.init(); b.loadRest(true); b.play('ui_click'); b.attach({ events: { on() {}, off() {} } }); } catch (e) { threw = true; }
ok(!threw && !b.ctx, 'no AudioContext: silent');

console.log(bad ? 'FAILED ' + bad : 'ALL OK');
process.exit(bad ? 1 : 0);
