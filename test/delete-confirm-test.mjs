// Delete confirmation dialog (owner approved 2026-11-29): node test/delete-confirm-test.mjs
import { readFileSync } from 'node:fs';
import { ask, askOpen, deleteConfirmText } from '../src/ui/ask.js';
import { Game } from '../src/sim/game.js';

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); console.log((c ? '  ok   ' : '  FAIL ') + m); };

// 1) Pure deleteConfirmText rules
ok(deleteConfirmText([]) === null, 'empty selection -> no confirm');
ok(deleteConfirmText([{ id: 1, kind: 'unit', type: 'villager', done: true }]) === null, 'single unit deletes at once');
ok(deleteConfirmText([{ id: 2, kind: 'building', type: 'house', done: true }]) === null, 'single house deletes at once');
ok(deleteConfirmText([{ id: 3, kind: 'building', type: 'castle', done: true }]) === null, 'single non-TC building deletes at once');
ok(deleteConfirmText([{ id: 4, kind: 'building', type: 'towncenter', done: false }]) === null, 'single unfinished TC foundation deletes at once');
ok(deleteConfirmText([{ id: 5, kind: 'building', type: 'towncenter', done: true }]) === 'Şehir Merkezi silinsin mi?', 'single finished Town Center asks');
ok(deleteConfirmText([{ id: 1, kind: 'unit', type: 'villager' }, { id: 2, kind: 'unit', type: 'spearman' }]) === '2 seçili birim ve bina silinsin mi?', '2 units ask with exact message');
ok(deleteConfirmText([
  { id: 1, kind: 'unit', type: 'villager' },
  { id: 2, kind: 'building', type: 'house', done: true },
  { id: 3, kind: 'building', type: 'barracks', done: true },
]) === '3 seçili birim ve bina silinsin mi?', 'mixed 3 entities ask with exact count');

// 2) DOM dialog behavior: Enter confirms, Esc cancels, click Sil/Vazgeç, focusOk vs default danger
{
  const listeners = new Map();
  let active = null;
  function mkEl(tag) {
    const e = {
      tagName: tag.toUpperCase(), className: '', innerHTML: '', textContent: '', type: '',
      children: [], listeners: new Map(), removed: false,
      setAttribute() {},
      append(...nodes) { for (const n of nodes) { n.parent = e; e.children.push(n); } },
      remove() { e.removed = true; if (e.parent) { const i = e.parent.children.indexOf(e); if (i >= 0) e.parent.children.splice(i, 1); } },
      addEventListener(ev, fn) { if (!e.listeners.has(ev)) e.listeners.set(ev, []); e.listeners.get(ev).push(fn); },
      focus() { active = e; },
    };
    return e;
  }
  const uiRoot = mkEl('div');
  globalThis.document = {
    body: uiRoot,
    get activeElement() { return active; },
    getElementById(id) { return id === 'ui' ? uiRoot : null; },
    createElement: mkEl,
  };
  globalThis.window = {
    addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
    removeEventListener(ev, fn) { const a = listeners.get(ev); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
  };
  const key = (k) => {
    const ev = { key: k, preventDefault() {}, stopImmediatePropagation() {} };
    for (const fn of (listeners.get('keydown') || []).slice()) fn(ev);
  };
  const tick = () => new Promise(r => setTimeout(r, 0));

  // Enter confirms when focusOk: true (even with danger: true)
  const p1 = ask({ title: 'Emin misin?', text: '4 seçili birim ve bina silinsin mi?', ok: 'Sil', cancel: 'Vazgeç', danger: true, focusOk: true });
  await tick();
  ok(askOpen() === true, 'askOpen() is true while dialog is shown');
  const ov1 = uiRoot.children[0], btns1 = ov1.children[0].children[0].children;
  ok(btns1[0].textContent === 'Vazgeç' && btns1[1].textContent === 'Sil', 'dialog has Vazgeç and Sil buttons');
  ok(active === btns1[1], 'focusOk: true focuses Sil button');
  key('Enter');
  ok((await p1) === true, 'Enter confirms delete dialog');
  ok(askOpen() === false && uiRoot.children.length === 0, 'dialog closed cleanly after Enter');

  // Escape cancels
  const p2 = ask({ title: 'Emin misin?', text: 'Şehir Merkezi silinsin mi?', ok: 'Sil', cancel: 'Vazgeç', danger: true, focusOk: true });
  await tick();
  key('Escape');
  ok((await p2) === false, 'Escape cancels delete dialog');
  ok(askOpen() === false, 'askOpen() false after Escape');

  // Default danger: true (without focusOk) still focuses Vazgeç and Enter cancels
  const p3 = ask({ title: 'Test', text: 'Danger default', ok: 'Sil', cancel: 'Vazgeç', danger: true });
  await tick();
  const ov3 = uiRoot.children[0], btns3 = ov3.children[0].children[0].children;
  ok(active === btns3[0], 'default danger dialog still focuses Vazgeç');
  key('Enter');
  ok((await p3) === false, 'default danger dialog Enter still cancels');

  delete globalThis.document;
  delete globalThis.window;
}

// 3) Unit command card "Sil" and Delete key route through confirmDelete; building "Sil" shows toast hint only
{
  const uiSrc = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const inpSrc = readFileSync(new URL('../src/input.js', import.meta.url), 'utf8');
  ok(/run:\s*\(\)\s*=>\s*this\.confirmDelete\(ids\)/.test(uiSrc), 'unit command card Sil button calls ui.confirmDelete(ids)');
  ok(/const delBld = \{[\s\S]{0,400}Silmek için Delete tuşuna bas/.test(uiSrc), 'building command card Sil button shows Delete key toast hint');
  ok(/put\(delBld,\s*14\)/.test(uiSrc), 'building command card uses delBld');
  ok(/if\s*\(k === 'Delete'\)[\s\S]{0,200}confirmDelete\(app\.selection\)/.test(inpSrc), 'Delete key calls app.ui.confirmDelete(app.selection)');
}

// 4) Sim refuses to delete the owner's last town center (incl. under construction), allows second TC and units/other buildings
{
  const g = new Game({ mapSize: 256, mapType: 'plains', enemies: 1, difficulty: 'easy', startRes: 'high', startAge: 1, seed: 29 });
  g.ais.length = 0;
  const tc1 = g.buildingsOf(0).find(b => b.type === 'towncenter');
  ok(!!tc1 && g.isLastTownCenter(tc1), 'single TC is flagged as last town center');
  ok(g.deleteEntity(tc1.id) === false && !tc1.dead, 'deleteEntity refuses to delete last TC');
  ok(g.execCommand(0, 'deleteEntity', [tc1.id]) === false && !tc1.dead, 'execCommand deleteEntity refuses last TC');

  // add a second TC (under construction): now either can be deleted, leaving 1
  const p = g.players[0];
  let spot = null;
  for (let r = 8; r < 30 && !spot; r++) for (let j = -r; j <= r && !spot; j++) for (let i = -r; i <= r && !spot; i++) {
    if (g.canPlace('towncenter', (p.startX | 0) + i, (p.startZ | 0) + j, 0)) spot = [(p.startX | 0) + i, (p.startZ | 0) + j];
  }
  const tc2 = g._addBuilding('towncenter', 0, spot[0], spot[1], false);
  ok(!g.isLastTownCenter(tc1) && !g.isLastTownCenter(tc2), 'with 2 TCs (1 unfinished), neither is last');
  ok(g.deleteEntity(tc1.id) === true && tc1.dead, 'deleting first TC succeeds when a second (unfinished) TC exists');
  ok(g.isLastTownCenter(tc2), 'remaining unfinished TC is now last');
  ok(g.deleteEntity(tc2.id) === false && !tc2.dead, 'refuses deleting last remaining TC even if under construction');

  // units and other buildings stay deletable
  const v = g.unitsOf(0)[0];
  ok(g.deleteEntity(v.id) === true && v.dead, 'units remain deletable');
  const h = g._addBuilding('house', 0, tc1.tx, tc1.tz, true);
  const woodBeforeFinished = p.res.wood;
  ok(g.deleteEntity(h.id) === true && h.dead && p.res.wood === woodBeforeFinished, 'finished non-TC building deletes with no resource refund');

  // 5) Deleting an unbuilt foundation refunds its cost; partially built refunds remaining share
  p.res.stone = 500;
  const wallIds = g.placeLine(0, 'wall', [[tc1.tx, tc1.tz], [tc1.tx + 1, tc1.tz], [tc1.tx + 2, tc1.tz]]);
  ok(wallIds.length === 3 && p.res.stone === 350, 'placing 3 wall foundations costs 150 stone');
  ok(g.deleteEntity(wallIds[0]) === true && p.res.stone === 400, 'deleting unbuilt wall foundation refunds full 50 stone');
  const partial = g.getEntity(wallIds[1]);
  partial.progress = 0.4;
  ok(g.deleteEntity(wallIds[1]) === true && p.res.stone === 430, 'deleting 40% built wall foundation refunds 30 stone');
  const doneWall = g.getEntity(wallIds[2]);
  g._complete(doneWall);
  ok(g.deleteEntity(wallIds[2]) === true && p.res.stone === 430, 'deleting finished wall gives no refund');
}

// 6) Command card bottom-right slot 14: cancels unstarted foundation (full refund) and cancels pending placement for selected villagers
{
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve(specifier, ctx, next) {
      if (specifier.endsWith('/render/renderer.js')) {
        return { url: 'data:text/javascript,export const CLIMATES = { temperate: {} }; export const climateOf = () => "temperate";', shortCircuit: true };
      }
      return next(specifier, ctx);
    },
  });
  const { UI } = await import('../src/ui/ui.js');
  const g = new Game({ mapSize: 192, mapType: 'plains', enemies: 1, difficulty: 'easy', startRes: 'high', startAge: 0, seed: 31 });
  g.ais.length = 0;
  const p = g.players[0];
  let spot = null;
  for (let r = 6; r < 24 && !spot; r++) for (let j = -r; j <= r && !spot; j++) for (let i = -r; i <= r && !spot; i++) {
    if (g.canPlace('house', (p.startX | 0) + i, (p.startZ | 0) + j, 0)) spot = [(p.startX | 0) + i, (p.startZ | 0) + j];
  }
  const wood0 = p.res.wood;
  const hid = g.placeBuilding(0, 'house', spot[0], spot[1], [], false);
  const fnd = g.getEntity(hid);
  ok(!!fnd && !fnd.done && fnd.progress === 0 && p.res.wood < wood0, 'placed unstarted house foundation deducts wood');

  let cancelledPlacement = 0;
  const ui = Object.create(UI.prototype);
  ui.page = 'root';
  ui.app = {
    game: g,
    input: { placing: null, shift: false },
    cancelPlacement() { cancelledPlacement++; this.input.placing = null; },
  };
  ui.toast = () => {};

  // Unstarted foundation -> slot 14 cancels it directly with full refund
  const fSlots = ui._specs([fnd]);
  ok(!!fSlots[14] && fSlots[14].name === 'İnşaatı İptal Et', 'unstarted foundation shows İnşaatı İptal Et in slot 14');
  ok(fSlots[14].run() === true && fnd.dead && p.res.wood === wood0, 'clicking slot 14 cancels unstarted foundation with full refund');

  // Selected villagers with pending build placement -> slot 14 cancels placement instead of deleting villagers
  const vil = g.unitsOf(0).find(u => u.type === 'villager');
  ui.app.input.placing = 'house';
  const vSlots = ui._specs([vil]);
  ok(!!vSlots[14] && vSlots[14].name === 'Yerleştirmeyi İptal Et', 'selected villager in placement mode shows Yerleştirmeyi İptal Et in slot 14');
  ok(vSlots[14].run() === true && cancelledPlacement === 1 && ui.app.input.placing === null && !vil.dead, 'clicking slot 14 cancels pending placement without deleting villager');
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
