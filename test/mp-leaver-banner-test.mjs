// MP warning banner clearing after a leaver, on dismiss, and on showMenu: node test/mp-leaver-banner-test.mjs
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier.endsWith('/render/renderer.js')) {
      return { url: 'data:text/javascript,export const CLIMATES = { temperate: {} }; export const climateOf = () => "temperate";', shortCircuit: true };
    }
    return next(specifier, ctx);
  },
});

function mkEl(tag) {
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    children: [],
    parent: null,
    style: {},
    textContent: '',
    innerHTML: '',
    classList: {
      add(...a) { for (const c of a) classes.add(c); },
      remove(...a) { for (const c of a) classes.delete(c); },
      toggle(c, on) { const v = on === undefined ? !classes.has(c) : !!on; if (v) classes.add(c); else classes.delete(c); return v; },
      contains(c) { return classes.has(c); },
    },
    set className(s) { classes.clear(); for (const c of String(s || '').split(/\s+/)) if (c) classes.add(c); },
    get className() { return [...classes].join(' '); },
    append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } },
    remove() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } },
    setAttribute() {},
    addEventListener() {},
  };
  return el;
}

globalThis.window = { addEventListener() {}, innerWidth: 1280, innerHeight: 720 };
globalThis.document = { createElement: (t) => mkEl(t), documentElement: mkEl('html'), body: mkEl('body'), getElementById: () => null };

const { NetSession } = await import('../src/net/session.js');
const { UI } = await import('../src/ui/ui.js');

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };

// 1) NetSession._pump() clears stall and emits 'resume' when the only missing player is dropped
{
  const s = Object.create(NetSession.prototype);
  const events = [];
  s.emit = (n, d) => events.push({ n, d });
  s.phase = 'game';
  s.turn = 10;
  s.delay = 2;
  s.me = 0;
  s.humans = [0, 1];
  s.isHost = true;
  s.peerOf = { 0: 'p0', 1: 'p1' };
  s.leftAt = new Map([[1, 10]]);
  s.goneAt = new Map();
  s.silentAcc = new Map();
  s.withheld = new Map();
  s.recv = new Map([[0, new Map([[10, []]])], [1, new Map()]]);
  s.t = { reliable: true, up: true };
  s.lastHeard = new Map();
  s.ownTop = new Map();
  s.turnHeard = new Set();
  s._lastPing = 5000;
  s._lastAnySend = 5000;
  s.clock = { now: () => 5000 };
  s._saveH = new Map();
  s._relayAsk = new Map();
  s._startAcks = new Set(['p0', 'p1']);
  s._send = () => {};
  s._rttOf = () => 50;
  s._noteStall = () => {};
  s.stallSince = 1000;
  s._stallEmitted = true;
  s._stallNoted = true;
  s._stallText = 'Bekleniyor: Leaver';
  s.start0 = { slots: [{ name: 'Me' }, { name: 'Leaver' }] };

  s._pump();
  ok(events.some((e) => e.n === 'resume'), 'NetSession._pump emits resume once missing leaver is dropped');
  ok(!events.some((e) => e.n === 'stallUpdate'), 'NetSession._pump does not emit empty stallUpdate after drop');
  ok(s.stallSince === null && !s._stallEmitted, 'NetSession clears stallSince and _stallEmitted');
}

// 2) UI.netStatus clears stall on peerLeft, allows dismissing sticky desync / closed, and clears on showMenu
{
  const ui = Object.create(UI.prototype);
  ui.root = mkEl('div');
  ui.menuEl = mkEl('div');
  ui.hudEl = mkEl('div');
  ui.toasts = [];
  ui.toast = (msg, type) => ui.toasts.push({ msg, type });
  ui._hideTip = () => {};
  ui._syncInvitePos = () => {};
  ui._menuMain = () => {};

  // Stall waiting for Ali -> Ali leaves -> banner clears immediately
  ui.netStatus({ type: 'stall', text: 'Bekleniyor: Ali', waitingFor: ['Ali'] });
  ok(!!ui.netEl && ui.root.children.includes(ui.netEl), 'stall banner shown');
  ui.netStatus({ type: 'peerLeft', name: 'Ali', text: 'Ali oyundan ayrıldı.' });
  ok(ui.netEl === null && ui.root.children.length === 0, 'peerLeft clears stall banner that only waited for the leaver');
  ok(!!ui._plBannerEl && ui._plBannerEl.innerHTML.includes('Ali oyundan ayrıldı!'), 'peerLeft shows player-left banner in HUD');
  ui.showPlayerBanner('Veli', 'defeated', 0x4aa8ff);
  ok(ui._plBannerEl.classList.contains('defeated') && ui._plBannerEl.innerHTML.includes('Veli yenildi!'), 'showPlayerBanner shows defeat banner');
  ui.showPlayerBanner('Can', 'surrendered', 0xf2c552);
  ok(ui._plBannerEl.classList.contains('surrendered') && ui._plBannerEl.innerHTML.includes('Can teslim oldu!'), 'showPlayerBanner shows surrender banner');

  // Sticky desync has a close button that dismisses it
  ui.netStatus({ type: 'desync', text: 'Senkron ayrıldı', sticky: true });
  ok(!!ui.netEl && ui.netEl.classList.contains('sticky'), 'sticky desync banner shown');
  const closeBtn = ui.netEl.children.find((c) => c.classList.contains('netbanner-x'));
  ok(!!closeBtn, 'sticky desync banner has dismiss button');
  closeBtn.onclick();
  ok(ui.netEl === null && ui.root.children.length === 0, 'clicking dismiss removes sticky desync banner');

  // Closed banner cleared when returning to main menu (showMenu)
  ui.netStatus({ type: 'closed', text: 'Çok oyunculu oturum kapandı.' });
  ok(!!ui.netEl, 'closed banner shown');
  ui.showMenu();
  ok(ui.netEl === null && ui.root.children.length === 0, 'showMenu removes lingering MP banner');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL OK');
process.exit(fails.length ? 1 : 0);
