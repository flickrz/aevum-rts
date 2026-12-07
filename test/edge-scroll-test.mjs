// Edge scroll unit test (windowed, Opera GX inset viewport, Mac fullscreen top margin, leave stop):
// node test/edge-scroll-test.mjs
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); else console.log('  ok', m); };

// Minimal DOM harness for Input
const makeTarget = () => {
  const map = new Map();
  return {
    style: {},
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    addEventListener(type, fn) { if (!map.has(type)) map.set(type, []); map.get(type).push(fn); },
    dispatch(type, ev = {}) { for (const fn of map.get(type) || []) fn(ev); },
    appendChild() {},
    getBoundingClientRect() { return rect; },
  };
};
let rect = { left: 48, top: 0, width: 1200, height: 800 };
const win = makeTarget(), doc = makeTarget(), canvas = makeTarget();
let focused = true;
doc.hasFocus = () => focused;
doc.hidden = false;
doc.documentElement = { clientWidth: 1248, clientHeight: 800, classList: { contains: () => false, add() {}, remove() {} } };
doc.body = makeTarget();
doc.createElement = () => makeTarget();
doc.getElementById = () => canvas;
doc.querySelector = () => null;
win.innerWidth = 1280; win.innerHeight = 820;
globalThis.window = win;
globalThis.document = doc;

const { Input } = await import('../src/input.js');
const pans = [];
const app = {
  game: { map: { size: 128 }, me: 0, getEntity: () => null },
  demo: false,
  paused: false,
  selection: [],
  ui: { settings: { edgePan: true } },
  renderer: { canvas, cam: { tx: 64, tz: 64, dist: 30, yaw: 0, pitch: 0.87 } },
};
const inp = new Input(app);
inp.pan = (dx, dz, s) => pans.push({ dx, dz, s });

const probe = (x, y) => {
  pans.length = 0;
  win.dispatch('mousemove', { clientX: x, clientY: y, shiftKey: false, target: canvas });
  inp.update(0.1);
  return pans[0] || null;
};

// 1) All 4 sides work relative to canvas rect (e.g., Opera GX left sidebar offset left=48, width=1200, height=800)
const left = probe(48 + 10, 400);
ok(left && left.dx < 0 && left.dz === 0, 'left edge scrolls left inside inset canvas');
const right = probe(48 + 1200 - 10, 400);
ok(right && right.dx > 0 && right.dz === 0, 'right edge scrolls right even when innerWidth > canvas width');
const top = probe(600, 24);
ok(top && top.dz > 0 && top.dx === 0, 'top edge scrolls up early enough for Mac fullscreen (y=24)');
const bottom = probe(600, 800 - 10);
ok(bottom && bottom.dz < 0 && bottom.dx === 0, 'bottom edge scrolls down even when innerHeight > canvas height');
const mid = probe(600, 400);
ok(!mid, 'center does not scroll');

// 2) Leaving the window stops scrolling immediately (mouseout with null relatedTarget, mouseleave, blur)
probe(600, 5);
win.dispatch('mouseout', { relatedTarget: null });
pans.length = 0; inp.update(0.1);
ok(pans.length === 0, 'mouseout to outside window stops edge scroll');

probe(600, 5);
doc.dispatch('mouseleave', {});
pans.length = 0; inp.update(0.1);
ok(pans.length === 0, 'mouseleave stops edge scroll');

probe(600, 5);
win.dispatch('blur', {});
pans.length = 0; inp.update(0.1);
ok(pans.length === 0, 'blur stops edge scroll');

// 3) Moving outside canvas rect (e.g. into Opera GX sidebar x=10 < rect.left=48) stops scrolling
const sidebar = probe(10, 400);
ok(!sidebar, 'mouse in browser sidebar outside canvas does not scroll');

// 4) Right-drag formation arrow clears on blur, reset, and mousemove when right button is no longer held
inp.fdrag = { x0: 100, y0: 100, x: 10, z: 10, units: [1], active: true };
inp.fline.style.display = 'block';
win.dispatch('blur', {});
ok(!inp.fdrag && inp.fline.style.display === 'none', 'formation drag arrow clears on blur');

inp.fdrag = { x0: 100, y0: 100, x: 10, z: 10, units: [1], active: true };
inp.fline.style.display = 'block';
win.dispatch('mousemove', { clientX: 200, clientY: 200, buttons: 0, shiftKey: false, target: canvas });
ok(!inp.fdrag && inp.fline.style.display === 'none', 'formation drag arrow clears if right button released off-window');

// 5) Touch mode stays on across synthetic/compat mousemove and HUD touches; only real mouse pointermove exits it
inp.touchMode = true;
inp.mouse.inside = false;
// Simulate touch box-select internal fake() call (not trusted) even >500ms after touchstart
inp._lastTouchT = performance.now() - 1000;
inp.drag = { x0: 100, y0: 100, active: true };
inp.onMove({ clientX: 48 + 5, clientY: 400, shiftKey: false, target: canvas });
ok(inp.touchMode === true && inp.mouse.inside === false, 'synthetic box-select onMove keeps touchMode on and does not arm edge scroll');
pans.length = 0; inp.update(0.1);
ok(pans.length === 0, 'touch device does not edge-scroll after box-select near edge');
inp.endDrag();
// HUD touch on window suppresses trusted compat mousemove within 500ms
win.dispatch('touchstart', {});
inp.mouse.x = 500; inp.mouse.y = 500;
win.dispatch('mousemove', { isTrusted: true, clientX: 55, clientY: 55, shiftKey: false, target: canvas });
ok(inp.touchMode === true && inp.mouse.x === 500, 'trusted compat mousemove after window touchstart is suppressed');
// Internal fake() call within 500ms still updates mouse position (needed for touch box-select)
inp.onMove({ isTrusted: false, clientX: 222, clientY: 333, shiftKey: false, target: canvas });
ok(inp.mouse.x === 222 && inp.mouse.y === 333 && inp.touchMode === true, 'internal fake() onMove still runs within 500ms of touch');
// Real touch/pen pointermove keeps touchMode on; real mouse pointermove exits touchMode
win.dispatch('pointermove', { pointerType: 'touch' });
ok(inp.touchMode === true, 'touch pointermove keeps touchMode on');
win.dispatch('pointermove', { pointerType: 'mouse' });
ok(inp.touchMode === false, 'real mouse pointermove exits touchMode');

// 6) Hovering over HUD elements suppresses edge scroll except at the very outer screen edge (~5px)
const hudBtn = makeTarget();
const probeTarget = (x, y, target) => {
  pans.length = 0;
  win.dispatch('mousemove', { clientX: x, clientY: y, shiftKey: false, target });
  inp.update(0.1);
  return pans[0] || null;
};
ok(!probeTarget(600, 20, hudBtn), 'hovering top HUD bar at y=20 does not trigger upward edge scroll');
ok(!probeTarget(600, 800 - 12, hudBtn), 'hovering bottom HUD panel at 12px from bottom does not edge scroll');
ok(!probeTarget(48 + 12, 400, hudBtn), 'hovering left HUD panel at 12px from left does not edge scroll');
ok(!probeTarget(48 + 1200 - 12, 400, hudBtn), 'hovering right HUD panel at 12px from right does not edge scroll');
const hudTopEdge = probeTarget(600, 3, hudBtn);
ok(hudTopEdge && hudTopEdge.dz > 0, 'extreme top screen edge (y=3) still scrolls even over HUD');
const canvasTop = probeTarget(600, 20, canvas);
ok(canvasTop && canvasTop.dz > 0, 'moving back onto canvas near top (y=20) resumes edge scroll');

// 7) Right-drag pans camera when nothing is selected, stops on right release
pans.length = 0;
canvas.dispatch('mousedown', { button: 2, clientX: 500, clientY: 400, shiftKey: false, preventDefault() {} });
ok(!!(inp.mpan && inp.mpan.right), 'right-down with empty selection starts right-pan');
win.dispatch('mousemove', { clientX: 540, clientY: 420, buttons: 2, shiftKey: false, target: canvas });
ok(pans.length === 1 && pans[0].dx < 0 && pans[0].dz > 0, 'right-drag pans the camera');
win.dispatch('mouseup', { button: 2, clientX: 540, clientY: 420 });
ok(!inp.mpan, 'right-up ends right-pan');

if (fails.length) { console.log('FAIL', fails); process.exit(1); }
console.log('ALL OK');
