// Aevum UI: main menu, HUD, minimap, tooltips, overlays. DOM only, no three.js.
import { TEST_MODE } from '../testmode.js';
import { AGES, UNITS, BUILDINGS, TECHS, PLAYER_COLORS } from '../data.js';
import { BUILD_TIME_MUL, QUEUE_TIME_MUL, TOWER_AGE_ATK, effectiveRange, FORMATIONS, MINE_CAP, SHELTER_CAP, healerStats, healerRate, healerBolt, PROD_B, PASTURE_IDLE_RATE, NO_ROTATE, NO_MOVE, isOpenOrder, unitOrderKey } from '../sim/game.js';
import { firstLaunch, menuProfile } from './profile-ui.js';
import { levelOf } from '../rank.js';
import { menuHud, saveBadge, saveBadgeTitle, confirmDeleteSave, confirmDeleteSaves, loginScreen, avatarEl, tpText } from './cloud-ui.js';
import { logChat, clipChat, FB_MAX, chatMax } from '../chatlog.js';
import { withMention } from './mention.js';
import { menuUpdates, hasUnseen } from './updates-ui.js';
import { newsBox } from './news-ui.js';
import { gchatPanel, lobbyChatPanel } from './gchat-ui.js';
import { mapPreview, previewClimate } from './map-preview.js';
import { TutorialUI } from './tutorial-ui.js';
import { TUT_CFG } from '../sim/tutorial.js';
import { ico, applyIcons, keepIcons, stripIcons, RES_ICONS, CAT_ICONS, NATURE_ICONS } from '../icons.js';
import { ask, askInput, askOpen, deleteConfirmText } from './ask.js';
import { interruptedEntry } from './notice-ui.js';
import { tr, LANG, setLang, loc, pn } from '../i18n.js';
import { graphPanel } from './graphs-ui.js';
import { withBusy, busyOn, showBusy, hideBusy, afterPaint } from './busy.js';
import { playerScore } from '../sim/history.js';
import { LATEST } from '../changelog.js';
// main menu drafts (?menu2 / ?menu3; index.html sets window.AEVUM_MENU): their modules are imported only when the URL
// asks for one, so the normal start never downloads them. main.js waits for menuDraftReady before the first menu.
const MENU_DRAFT = (typeof window !== 'undefined' && window.AEVUM_MENU) || '';
let draftMain = null;
export const menuDraftReady = MENU_DRAFT
  ? import('./theme3.js').then(m => m.loadMenuDraft(MENU_DRAFT)).then(fn => { draftMain = fn; }).catch(err => console.warn('[menu]', err))
  : null;
// a tab on the previous build (the server runs a new one): no rooms until it reloads
const STALE_TEXT = tr('Oyunun yeni sürümü yayında. Sayfayı yenileyip tekrar dene.');

// developer mode (a sandbox game: no TP, no match history): offered on a local dev server, or with ?dev=1 in the URL
function devModeOffered() {
  try {
    const h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost')) return true;
    if (/[?&]dev=1/.test(location.search)) { try { localStorage.setItem('aevum.dev', '1'); } catch { /* no storage */ } return true; }
    if (/[?&]dev=0/.test(location.search)) { try { localStorage.removeItem('aevum.dev'); } catch { /* no storage */ } return false; }
    return localStorage.getItem('aevum.dev') === '1';
  } catch { return false; }
}
applyIcons();
const BELL_ICO = '<svg class="gi" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a2 2 0 0 0-2 2v.3A6 6 0 0 0 6 10v4.3l-1.7 2.2A1 1 0 0 0 5 18h14a1 1 0 0 0 .7-1.5L18 14.3V10a6 6 0 0 0-4-5.7V4a2 2 0 0 0-2-2zm-2 17a2 2 0 0 0 4 0h-4z"/></svg>';

const RES_LIST = ['food', 'wood', 'stone', 'gold'];
const RES_ICON = RES_ICONS;
// the market's buy / sell / barter buttons show painted resource pictures (the top bar and costs keep RES_ICON)
const CARD_RES = { food: ico('c-food'), wood: ico('c-wood'), stone: ico('c-stone') };
const RES_NAME = { food: tr('Yiyecek'), wood: tr('Odun'), stone: tr('Taş'), gold: tr('Altın') };
const BARTER_RES = ['food', 'wood', 'stone'];   // (gold has the Sat / Al buttons)
const STATE_TR = { idle: tr('Boşta'), move: tr('Yürüyor'), gather: tr('Topluyor'), return: tr('Taşıyor'), build: tr('İnşa ediyor'), attack: tr('Saldırıyor'), dead: tr('Öldü') };
// Arayüz Boyutu (UI._applyUiScale): a slider in % of the automatic size (owner 2026-12-04: the 3 small steps did nothing visible)
const UI_SCALE_MIN = 0.7, UI_SCALE_MAX = 1.4;
const uiScaleOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(v * 20) / 20)) : 1);
const CLS_TR = { civil: tr('Sivil'), infantry: tr('Piyade'), ranged: tr('Menzilli'), cavalry: tr('Süvari'), siege: tr('Kuşatma'), ship: tr('Gemi'), train: tr('Tren') };
const NATURE = {
  tree: { name: tr('Ağaç'), icon: NATURE_ICONS.tree, res: 'wood' }, stone: { name: tr('Taş Ocağı'), icon: NATURE_ICONS.stone, res: 'stone' },
  gold: { name: tr('Altın Madeni'), icon: NATURE_ICONS.gold, res: 'gold' }, berries: { name: tr('Böğürtlen Çalısı'), icon: NATURE_ICONS.berries, res: 'food' },
  deer: { name: tr('Geyik'), icon: NATURE_ICONS.deer, res: 'food' },
  wolf: { name: tr('Kurt'), icon: NATURE_ICONS.wolf, res: 'food' }, bear: { name: tr('Ayı'), icon: NATURE_ICONS.bear, res: 'food' },
  fish: { name: tr('Balık Sürüsü'), icon: NATURE_ICONS.fish, res: 'food' },
};
const HOTKEYS = 'QERTYFGHJKZXCVB'; // W/A/S/D are camera-only (never a card slot)
const BUILD_CATS = {
  eco: { name: tr('Ekonomi'), icon: CAT_ICONS.eco, desc: tr('Ekonomi binaları: tarla, depo, pazar...'), list: ['towncenter', 'farm', 'lumbercamp', 'minecamp', 'storage', 'market', 'temple', 'university', 'bank', 'factory', 'dock', 'pasture'] },
  mil: { name: tr('Askeri'), icon: CAT_ICONS.mil, desc: tr('Askeri binalar: kışla, okçuluk, ahır...'), list: ['barracks', 'archery', 'stable', 'blacksmith', 'siege', 'castle', 'academy'] },
  def: { name: tr('Savunma'), icon: CAT_ICONS.def, desc: tr('Savunma yapıları: kule ve sur (kapı: bitmiş suru seç → Kapı Aç).'), list: ['tower', 'wall'] },
};
// (players 2026-11-22: "I can't put a gate in my walls, couldn't find it") the build page's own words for the wall;
// (owner 2026-11-23) no separate gate card: a gate is opened from a selected wall piece only
const BUILD_DESC = {
  wall: tr(BUILDINGS.wall.desc) + tr(' Kapı için: bitmiş bir sur parçasını seç → Kapı Aç (Q).'),
};
const CAT_TR = { eco: tr('Ekonomi'), mil: tr('Askeri'), def: tr('Savunma') };
const CAT_ICON = CAT_ICONS;
const TILE_COL = [[79, 125, 58], [91, 74, 46], [201, 183, 122], [74, 163, 199], [31, 95, 150], [119, 115, 108], [47, 90, 44]];
const MM = 220;
// map climates (view only, src/render/renderer.js CLIMATES); 'random' is picked from the map seed
const CLIMATE_OPTS = [['random', tr('Rastgele')], ['temperate', tr('Ilıman')], ['spring', tr('İlkbahar')], ['autumn', tr('Sonbahar')], ['winter', tr('Kış')], ['arid', tr('Kurak')], ['mediterranean', tr('Akdeniz')], ['nordic', tr('Kuzey')], ['steppe', tr('Bozkır')]];
const SPEED_UI_OPTS = [[0.5, tr('Çok Yavaş')], [0.75, tr('Yavaş')], [1, tr('Normal')], [1.5, tr('Hızlı')], [2, tr('Çok Hızlı')]];   // (owner 2026-11-30) gathering + production for everyone
const PEACE_UI_OPTS = [[0, tr('Yok')], [10, tr('10 dk')], [20, tr('20 dk')], [30, tr('30 dk')], [45, tr('45 dk')]];
const FLARE_MS = 7000;
const CARD_GUARD_MS = 350;   // after the command card switches page, clicks / hover on it wait this long
const HOLD_DELAY_MS = 400;   // market buy/sell hold-to-repeat: wait before first repeat
const HOLD_STEP_MS = 150;    // market buy/sell hold-to-repeat: interval between repeats
const ATTACK_TEXT = 'Saldırı altındasın!';   // the sim's notify text for underAttack (the attack banner shows it instead of a toast)
// food rates the selection panel shows (mirror src/sim/game.js): a farmer's food / s while his plot is ripe (FARM_RATE),
// the ripe share of a plot's 30 s cycle less the walks to the granary (measured 2026-11-22: 8 farmers ~160 food/min),
// and the herders' shares in a pasture (_pasGather)
const FARM_RATE_UI = 16 / 9 * 0.85, FARM_RIPE_SHARE = 0.22, PASTURE_HERD_C = [1, 0.7, 0.5, 0.4, 0.3, 0.25];
const ATTACK_MS = 4000;  // how long the attack banner stays
const DIR_TR = [tr('doğusunda'), tr('güneydoğusunda'), tr('güneyinde'), tr('güneybatısında'), tr('batısında'), tr('kuzeybatısında'), tr('kuzeyinde'), tr('kuzeydoğusunda')];   // how long a map flare stays on the minimap
// map types (must match the generator's cfg.mapType values; 'random' is resolved by the simulation)
const MAP_TYPES = [['random', tr('Rastgele')], ['river', tr('Nehir Vadisi')], ['continent', tr('Kıta')], ['highlands', tr('Yaylalar')], ['plains', tr('Ovalar')], ['inlandsea', tr('İç Deniz')], ['islands', tr('Adalar')], ['nile', tr('Nil Vadisi')], ['valley', tr('Yeşil Vadi')]];
const MAP_TYPE_TR = Object.fromEntries(MAP_TYPES);
// what each map type plays like (the "Yeni Oyun" screen)
const MAP_DESC = {
  random: tr('Her oyunda türlerden biri rastgele seçilir; ne çıkacağını oyun başlayınca görürsün.'),
  river: tr('Haritayı ortadan kıvrılarak ikiye bölen bir nehir; geçitler ve sığ yerler savaşın düğüm noktası olur.'),
  continent: tr('Denizle çevrili tek büyük kara parçası. Herkes karadan ulaşılabilir; kıyılarda balık var.'),
  highlands: tr('Sırt sırt uzanan dağlar ve aralarında dar geçitler. Savunması kolay, saldırması zor bir harita.'),
  plains: tr('Dağsız, açık ve düz araziler. Ordular her yönden gelebilir; hızlı akınlara uygun.'),
  inlandsea: tr('Haritanın ortasında büyük bir iç deniz; yerleşimler kıyı boyunca, deniz yolları da önemli.'),
  islands: tr('Her oyuncu kendi adasında başlar. Rakibe ulaşmak için gemi ve deniz gücü şart.'),
};
const MAP_FACTS = {
  random: tr('Nehir · Kıta · Yaylalar · Ovalar · İç Deniz · Adalar'),
  river: tr('Su: nehir · Dağ: orta · Orman: orta'),
  continent: tr('Su: çevrede deniz · Dağ: orta · Orman: orta'),
  highlands: tr('Su: az · Dağ: çok · Orman: bol'),
  plains: tr('Su: göller · Dağ: yok · Orman: az'),
  inlandsea: tr('Su: ortada deniz · Dağ: orta · Orman: orta'),
  islands: tr('Su: her yerde · Dağ: az · Orman: orta · Gemi gerekir'),
};

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// an escaped chat line with @claude (feedback to the developer) highlighted
const mention = (h) => h.replace(/@claude/gi, '<span class="cmention">@claude</span>');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const safe = (fn, def) => { try { return fn(); } catch (err) { return def; } };
const SEL_TILES = 200;   // tiles shown of a multi-selection
// the inside of a command card button
const cmdHtml = (s) => `<span>${s.icon}</span><span class="hk">${s.hotkey}</span>${s.lbl ? `<span class="lbl">${s.lbl}</span>` : ''}`;
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60); return (m < 10 ? '0' : '') + m + ':' + String(s % 60).padStart(2, '0'); };
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');
const PLAYER_HEX = PLAYER_COLORS.map(hex);
const pHex = (id) => PLAYER_HEX[id] || hex(PLAYER_COLORS[id] ?? 0xffffff);

export class UI {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('ui');
    this.sel = [];
    this.page = 'root';
    this.cardSig = null;
    this.selSig = null;
    this.questSig = null;
    this.buttons = [];
    this.acc = 0; this.mmAcc = 0;
    this.frames = 0; this.fpsT = 0;
    this.lastRes = {};
    this.pings = [];
    this.questDoneAt = new Map();
    this.qdir = new WeakMap();
    this.lastAttackToast = -99;
    this.mode = 'menu';
    this.gameOverShown = false;
    this.settings = this._loadSettings();
    this.uiZ = 1;
    addEventListener('resize', () => this._applyUiZoom());   // (Ctrl +/- fires it too; before the HUD's own resize re-layout)
    // (a touch screen keeps zoom 1: input.js may add html.touch only at the first touch)
    safe(() => new MutationObserver(() => this._applyUiZoom()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }));
    this.setup = { mapSize: 320, mapType: 'random', climate: 'random', enemies: 1, difficulty: 'normal', startRes: 'normal', startAge: 0, fog: 'explored', peaceTime: 0, ecoSpeed: 1 };
    this._build();
    this._applySettings();
  }

  get game() { return this.app.game; }
  _me() { return this.app.game?.me ?? 0; }
  // a rival's entity in the fog: known to stand there, but what goes on there is not shown (owner 2026-11-20)
  _fogged(e) {
    const g = this.app.game, me = this._me();
    if (!g?.map || !g.fog || g.reveal || !(e.owner >= 0) || e.owner === me || this._ally(me, e.owner)) return false;
    const N = g.map.size, tx = Math.min(N - 1, Math.max(0, e.x | 0)), tz = Math.min(N - 1, Math.max(0, e.z | 0));
    return g.fog[tz * N + tx] !== 2;
  }
  _ally(a, b) { const g = this.app.game; if (a == null || b == null || a < 0 || b < 0) return false; const r = safe(() => g?.isAlly?.(a, b), undefined); return r === undefined ? a === b : !!r; }
  _pname(pid) { const g = this.app.game, p = g?.players?.[pid]; if (!p) return tr('Oyuncu ') + pid; if (p.name) return pn(p.name); if (pid === this._me()) return tr('Sen'); return (p.kind === 'human' ? tr('Oyuncu ') : tr('Yapay Zekâ ')) + (pid + 1); }
  _teamOf(pid) { const g = this.app.game; return safe(() => g?.teamOf?.(pid), undefined) ?? g?.players?.[pid]?.team ?? (pid === 0 ? 1 : 2); }

  // ------------------------------------------------------------------ DOM
  _build() {
    this.root.innerHTML = '';
    this.menuEl = el('div', 'menu hidden');
    this.hudEl = el('div', 'hud hidden');
    this.root.append(this.hudEl, this.menuEl);

    // top bar
    // (owner 2026-11-22) one slim row: current age / clock / buttons; the developer age buttons hang under it as a tab.
    // The resources, population, idle villagers and the next age live in the bottom-left block (minimap + panels).
    this.topPanel = el('div', 'topbar panel');
    const top = el('div', 'tbrow');
    this.topPanel.append(top);
    this.ageEl = el('div', 'agebox', '<span class="n"></span><div class="agebar"><i></i></div>');
    this._ageNameEl = this.ageEl.querySelector('.n'); this._ageBarEl = this.ageEl.querySelector('i');
    this.clockEl = el('div', 'clock', '00:00');
    this.peaceEl = el('div', 'peace-badge hidden', '');
    this._tip(this.peaceEl, () => ({ name: tr('Barış Süresi'), desc: tr('Bu süre bitene kadar kimse başka takımlara saldıramaz veya hasar veremez.') }));
    top.append(this.ageEl, el('div', 'sep'), this.clockEl, this.peaceEl, el('div', 'sep'));
    const tb = (icon, name, desc, fn) => {
      const b = el('button', 'tbtn', icon);
      b.onclick = () => { this._click(); fn(); };
      this._tip(b, () => ({ name, desc }));
      top.append(b); return b;
    };
    this.homeBtn = tb(ico('m-home'), tr('Şehir Merkezine Git'), tr('Kamerayı Şehir Merkezine götürür ve açısını, eğimini ve yakınlığını başlangıçtaki haline döndürür; tekrar basınca diğer Şehir Merkezleri arasında geçiş yapar. Kısayol: H / Home'), () => this.app.input?.goHome());
    this.techBtn = tb(ico('x-tech'), tr('Teknoloji'), tr('Teknoloji ağacı: tüm çağların araştırmaları. Uygun olanı tıklayıp araştır.'), () => this.showTech());
    tb(ico('x-stats'), tr('İstatistik'), tr('Oyun istatistikleri ve skor.'), () => this.showStats());
    this.logBtn = tb('<svg class="gi" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a2 2 0 0 0-2 2v.4A6 6 0 0 0 6 10.5v4.1l-1.6 2.1A1 1 0 0 0 5.2 18h13.6a1 1 0 0 0 .8-1.3L18 14.6v-4.1a6 6 0 0 0-4-5.6v-.4a2 2 0 0 0-2-2zm-2 17a2 2 0 0 0 4 0z"/></svg>', tr('Bildirim Geçmişi'), tr('Son bildirimleri gör; konumu olanlara tıklayıp kamerayı oraya götür.'), () => this._toggleToastLog());
    this.flareBtn = tb(ico('x-flare'), tr('İşaret Ver'), tr('Haritaya işaret bırak: takım arkadaşın mini haritada ve oyunda görür. Butona bas, sonra haritaya ya da mini haritaya tıkla. Kısayol: Alt + tık'), () => this.app.input?.armFlare());
    this.tribBtn = tb(ico('x-ally'), tr('Müttefike Kaynak Gönder'), tr('Takım arkadaşına yiyecek, odun, taş ya da altın gönder (kesinti yok).'), () => this.showTribute());
    this.tribBtn.style.display = 'none';
    this.chatBtn = tb(ico('x-chat'), tr('Sohbet'), tr('Takım arkadaşlarına mesaj yaz. Kısayol: Enter'), () => this.openChat());
    // (owner 2026-12-12: "üst menüden açabilsinler") the general chat drawer and the messages window, over the running game
    tb('<svg class="gi" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-3a15.7 15.7 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8zM12 4a14 14 0 0 1 1.9 4h-3.8A14 14 0 0 1 12 4zM4.3 14a8.2 8.2 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4zm.8 2h3a15.7 15.7 0 0 0 1.4 3.6A8 8 0 0 1 5.1 16zm3-8h-3a8 8 0 0 1 4.4-3.6A15.7 15.7 0 0 0 8.1 8zM12 20a14 14 0 0 1-1.9-4h3.8A14 14 0 0 1 12 20zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4zm.2 5.6a15.7 15.7 0 0 0 1.4-3.6h3a8 8 0 0 1-4.4 3.6zM16.3 14a16.5 16.5 0 0 0 0-4h3.4a8.2 8.2 0 0 1 0 4z"/></svg>', tr('Genel Sohbet'), tr('Herkesle sohbet: sağda açılır, oyun durmaz. Tekrar basınca kapanır.'), () => this._hudGchat());
    const mailB = tb('<svg class="gi" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2.4V17h16V7.4l-8 5.3zM5.6 7 12 11.2 18.4 7z"/></svg>', tr('Mesajlar'), tr('Özel mesajlar: arkadaşlarınla yazış, oyun durmaz.'), () => import('./dm-ui.js').then((m) => m.openMessages(this)).catch((e) => console.warn('[dm]', e)));
    // a gold dot while there are unread messages (the same signal as the main menu's envelope)
    { const dot = el('i', 'tb-dot hidden'); mailB.append(dot); mailB.style.position = 'relative';
      window.addEventListener('aevum:dm-unread', (e) => dot.classList.toggle('hidden', !((e && e.detail && e.detail.n) > 0)));
      if (this._signedIn()) import('./dm-ui.js').then((d) => { dot.classList.toggle('hidden', !(d.dmUnread() > 0)); d.refreshDmUnread(this); }).catch(() => {}); }
    this.saveBtn = tb(ico('x-save'), tr('Kaydet'), tr('Oyunu kaydet.'), () => this._save());
    this.pauseBtn = tb(ico('x-pause'), tr('Menü / Duraklat'), tr('Oyun menüsünü aç (Esc). Tek oyunculuda oyun durur; çok oyunculuda menüden herkes için duraklatabilirsin (P).'), () => this.toggleGameMenu(true));
    this._buildFullscreenBtn(top);
    this.hudTop = el('div', 'hudtop'); this.hudTop.append(this.topPanel); this.hudEl.append(this.hudTop);
    // (owner 2026-11-22) the Stone Age objective steps hang under the top bar as an attached tab, not in the age box
    this.stepsEl = el('div', 'tbsteps panel hidden'); this.hudTop.append(this.stepsEl);
    this.hintAt = {}; this.rateSamples = []; this.rateT = -99; this.slowT = -99; this.orphanSince = new Map(); this.objSig = null;

    this.fpsEl = el('div', 'fps', '');
    this.hudEl.append(this.fpsEl);
    this.fpsEl.onclick = () => { this.fpsMore = !this.fpsMore; };

    // bottom-left block (owner 2026-11-22, the layout of the medeniyet-rts fork): the next age box on top, spanning
    // the minimap and the resource panel to its right (the panel is as tall as the minimap)
    this.blEl = el('div', 'hudbl');
    // next age: objective steps (Stone Age only), cost, missing requirements and the age-up button on the right
    this.objEl = el('div', 'agepanel panel hidden', '<div class="ainfo"><div class="osteps"></div><div class="ahead"><span class="ot"></span><span class="acost"></span></div><div class="obar"><i></i></div><span class="om"></span></div>');
    this._objBarEl = this.objEl.querySelector('.obar i');
    this._clearDirty = true; this._chatPosDirty = true; this._mmE = []; this._mmRails = new Map();
    this.ageBtn = el('button', 'agebtn', ico('x-ageup'));
    this.ageBtn.onclick = () => { this._press({ spec: this._ageSpec() }); this.slowT = -99; };
    this._tip(this.ageBtn, () => this._ageSpec());
    this.objEl.append(this.ageBtn);
    this._tip(this.objEl.querySelector('.ahead'), () => {
      const p = this.game?.players?.[this._me()], na = p && AGES[p.age + 1];
      return this.tut || !na ? null : { name: tr('Sonraki çağ: {0}', tr(na.name)), desc: tr('Bedeli (kırmızı: henüz yetmiyor) ve gereken farklı bina türü sayısı (ev, sur ve Şehir Merkezi sayılmaz). Hazır olunca sağdaki düğme çağ atlamayı Şehir Merkezi\'nde başlatır.'), extraHtml: this._ageBldHtml(p, na) };
    });
    const blRow = el('div', 'blrow');
    // minimap
    const mmWrap = el('div', 'minimap panel');
    this.mm = el('canvas');
    this.mm.width = MM; this.mm.height = MM;
    mmWrap.append(this.mm);
    // resources: idle villagers + population on top, then one row per resource (amount, income / min, workers)
    this.resPanel = el('div', 'respanel panel');
    const rtop = el('div', 'rtop');
    this.idleEl = el('button', 'tbtn idlebtn hidden', ico('u-villager') + '<b>0</b>');
    this.idleEl.type = 'button';
    this._idleBEl = this.idleEl.querySelector('b');
    this.idleEl.onclick = (ev) => { this._click(); safe(() => this.app.input?.nextIdleVillager(!!ev?.shiftKey)); this.slowT = -99; };
    this.idleEl.ondblclick = (ev) => { ev?.stopPropagation?.(); this._click(); safe(() => this.app.input?.nextIdleVillager(true)); this.slowT = -99; };
    this._tip(this.idleEl, () => ({ name: tr('Boşta köylüler'), desc: tr('Sıradaki boşta köylüyü seç ve ona git. Kısayol: Tab veya nokta (.). Shift veya çift tık: tüm boştaki köylüleri seç.') }));
    this.bellBtn = el('button', 'tbtn bellbtn', BELL_ICO);
    this.bellBtn.onclick = () => { this._click(); safe(() => this.game?.cmdTownBell?.(this._me())); };
    this._tip(this.bellBtn, () => {
      const on = !!this.game?.players?.[this._me()]?.bell;
      return { name: on ? tr('Şehir Zili (Aktif)') : tr('Şehir Zili'), desc: on ? tr('Tekrar bas: tüm köylüler son kaldıkları işe geri döner.') : tr('Tüm köylüleri en yakın Şehir Merkezi\'ne çağırır. Tekrar basınca herkes son kaldığı işe geri döner.') };
    });
    this.popEl = el('div', 'res pop', `<span class="i">${ico('x-pop')}</span><b>0/0</b>`);
    this._popBEl = this.popEl.querySelector('b');
    this._tip(this.popEl, () => ({ name: tr('Nüfus'), desc: tr('Mevcut / azami nüfus. Sınır sabit: 1000.') }));
    rtop.append(this.idleEl, this.bellBtn, this.popEl);
    this.resPanel.append(rtop);
    this.resEls = {};
    for (const r of RES_LIST) {
      const d = el('div', 'res', `<span class="i">${RES_ICON[r]}</span><b>0</b><small class="rate"></small><small class="wk"></small>`);
      d._b = d.querySelector('b'); d._rate = d.querySelector('.rate'); d._wk = d.querySelector('.wk');
      this._tip(d, () => ({ name: RES_NAME[r], desc: tr('Mevcut ') + RES_NAME[r].toLowerCase() + tr(' stoğu. Yeşil sayı: son 30 saniyeye göre dakikalık gelir. ') + ico('u-villager') + tr(' sayısı: bu kaynağı toplayan işçin.') }));
      this.resEls[r] = d; this.resPanel.append(d);
    }
    blRow.append(mmWrap, this.resPanel);
    this.blEl.append(this.objEl, blRow);
    this.hudEl.append(this.blEl);
    this._bindMinimap();

    // bottom
    const bottom = el('div', 'bottom');
    this.selEl = el('div', 'selpanel panel empty');
    this.cardEl = el('div', 'card panel');
    bottom.append(this.selEl, this.cardEl);
    this.hudEl.append(bottom);
    // shortcut bar: control groups 1-9 (same as Ctrl+1..9 / 1..9)
    this.grpEl = el('div', 'groupbar');
    this.hudEl.append(this.grpEl);
    this._grpBtns = null; this._grpState = [];

    this.placeEl = el('div', 'placehint panel hidden');
    this.toastsEl = el('div', 'toasts');
    this.toastLog = [];
    this.toastLogEl = el('div', 'toastlog panel hidden');
    this.toastLogEl.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
    this.questsEl = el('div', 'quests panel hidden');   // (no quests since 2026-11-20; kept empty so the layout code stays simple)
    this.tipEl = el('div', 'tooltip panel hidden');
    this.pauseEl = el('div', 'overlay hidden');
    this.modalEl = el('div', 'overlay hidden');
    this.hudEl.append(this.placeEl, this.toastsEl, this.toastLogEl, this.questsEl, this.pauseEl, this.modalEl);
    this.root.append(this.tipEl);
    this.modalEl.addEventListener('mousedown', (e) => { if (e.target === this.modalEl && !this.modalLocked) this._closeModal(); });
    this._buildPause();
    this._renderCard();
    this._bindPressSound();
  }

  // the game's own confirmation dialog (instead of window.confirm): ask({title, text, ok, cancel, danger}) -> Promise<boolean>
  ask(opts) { return ask(opts); }
  askOpen() { return askOpen(); }
  confirmDelete(ids) {
    const g = this.game, me = this._me();
    if (!g || g.over || this._delAsk || askOpen()) return false;
    const own = (ids || []).map((id) => safe(() => g.getEntity(id), null)).filter((e) => e && !e.dead && e.owner === me);
    if (!own.length) return false;
    let liveTcs = 0;
    for (const b of safe(() => g.buildingsOf(me), []) || []) if (!b.dead && b.type === 'towncenter') liveTcs++;
    const selTcs = own.filter((e) => e.kind === 'building' && e.type === 'towncenter');
    if (liveTcs > 0 && selTcs.length >= liveTcs) {
      const keep = [...selTcs].reverse().find((e) => e.done) || selTcs[selTcs.length - 1];
      const ki = own.indexOf(keep);
      if (ki >= 0) own.splice(ki, 1);
      this.toast(tr('Son Şehir Merkezi silinemez'), 'warn');
      safe(() => this.app.audio?.sfx?.('error'));
      if (!own.length) return false;
    }
    const runDel = (list) => {
      let tcs = 0;
      for (const b of safe(() => g.buildingsOf(me), []) || []) if (!b.dead && b.type === 'towncenter') tcs++;
      let blockedTc = false;
      for (const id of list) {
        const cur = safe(() => g.getEntity(id), null);
        if (!cur || cur.dead || cur.owner !== me) continue;
        if (cur.kind === 'building' && cur.type === 'towncenter') {
          if (tcs <= 1) { blockedTc = true; continue; }
          tcs--;
        }
        safe(() => g.deleteEntity(id));
      }
      if (blockedTc) {
        this.toast(tr('Son Şehir Merkezi silinemez'), 'warn');
        safe(() => this.app.audio?.sfx?.('error'));
      }
    };
    const text = deleteConfirmText(own);
    const ownIds = own.map((e) => e.id);
    if (!text) {
      runDel(ownIds);
      return true;
    }
    this._delAsk = true;
    ask({ title: tr('Emin misin?'), text, ok: tr('Sil'), cancel: tr('Vazgeç'), danger: true, focusOk: true }).then((yes) => {
      if (!yes || this.game !== g || g.over) return;
      runDel(ownIds);
      this.cardSig = null; this.selSig = null;
      safe(() => { this._refreshSel(); this._refreshCard(); });
    }).finally(() => { this._delAsk = false; });
    return true;
  }
  // the click sound plays on PRESS, not on the 'click' event (which fires on release and felt late, owner 2026-11-23);
  // _click() from an onclick handler is then a no-op for that same press.
  _click() { if (performance.now() - (this._pressT || -1e9) < 600) return; safe(() => this.app.audio?.ui('click')); }
  _clickable(t) {
    for (let el = t, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
      if (el.disabled) return false;
      if (el.tagName === 'BUTTON' || typeof el.onclick === 'function' || el.getAttribute?.('role') === 'button') return true;
    }
    return false;
  }
  _bindPressSound() {
    if (this._pressBound || typeof document === 'undefined') return;
    this._pressBound = true;
    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this._clickable(e.target)) return;
      this._pressT = performance.now();
      safe(() => { this.app.audio?.resume?.(); this.app.audio?.ui('click'); });
    }, true);
  }
  _error() { safe(() => this.app.audio?.ui('error')); }

  // ------------------------------------------------------------------ tooltip
  // (players 2026-11-22: "the card tooltip stays a second and goes, I can't read it") a selection change hid it and a
  // re-render replaced the hovered button (a selected unit dying in a fight does both every few moments). The hovered
  // node is remembered; _tipKeep finds the button now under the mouse and shows its tooltip again.
  _tip(node, specFn) {
    node._tipSpec = specFn;
    node.addEventListener('mouseenter', () => { this._tipNode = node; if (performance.now() < (this._cardGuardT || 0) && this.cardEl.contains(node)) return; this._showTip(node, specFn()); });
    node.addEventListener('mouseleave', () => { if (this._tipNode === node) this._tipNode = null; this.tipEl.classList.add('hidden'); });
  }
  // the age box's cost chips: name, what you have and what the next age needs (a tap shows it on touch screens)
  _chipTip(node, r) {
    this._tip(node, () => {
      const p = this.game?.players?.[this._me()], na = p && AGES[p.age + 1];
      if (!na) return null;
      if (r === 'bld') {
        const n = new Set((safe(() => this.game.buildingsOf(this._me()), []) || []).filter((b) => b.done && !b.dead && !['house', 'wall', 'gate', 'towncenter'].includes(b.type)).map((b) => b.type)).size;
        return { name: ico('x-buildings') + tr(' Farklı bina türü'), desc: tr('{0} / {1} — {2} için bu kadar farklı türde bitmiş bina gerekli (ev, sur, kapı ve Şehir Merkezi sayılmaz).', Math.min(n, na.reqBuildings), na.reqBuildings, tr(na.name)), extraHtml: this._ageBldHtml(p, na) };
      }
      const have = Math.floor(p.res[r] || 0), need = na.cost?.[r] || 0;
      return { name: RES_ICON[r] + ' ' + RES_NAME[r], desc: tr('{0} / {1} — {2} için gereken {3}.', Math.min(have, need), need, tr(na.name), RES_NAME[r].toLowerCase()) + (have < need ? tr(' {0} eksik.', need - have) : tr(' Yeterli.')) };
    });
    node.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') { this._tipNode = node; this._showTip(node, safe(node._tipSpec, null)); } });
  }
  // a tooltip hidden on purpose (a click, a page switch): it comes back only on the next mouseenter
  _hideTip() { this._tipNode = null; this.tipEl.classList.add('hidden'); }
  _tipKeep() {
    const n = this._tipNode, m = this.app.input?.mouse;
    if (!n || !m || (n.isConnected && !this.tipEl.classList.contains('hidden'))) return;
    let c = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(m.x, m.y) : null;
    while (c && !c._tipSpec) c = c.parentElement;
    if (!c) { this._hideTip(); return; }
    this._tipNode = c;
    if (performance.now() < (this._cardGuardT || 0) && this.cardEl.contains(c)) return;
    this._showTip(c, safe(c._tipSpec, null));
  }
  _costHtml(cost) {
    if (!cost) return '';
    const p = this.game?.players?.[this._me()];
    let h = '';
    for (const r of RES_LIST) {
      const v = cost[r]; if (!v) continue;
      const no = p && (p.res[r] || 0) < v;
      h += `<span class="${no ? 'no' : ''}" data-r="${r}">${RES_ICON[r]} ${v}</span>`;
    }
    return h;
  }
  _ageBldHtml(p, na) {
    if (!p || !na || !(na.reqBuildings > 0)) return '';
    const excl = { house: 1, wall: 1, gate: 1, towncenter: 1 };
    const owned = new Set();
    for (const b of safe(() => this.game.buildingsOf(this._me()), []) || []) {
      if (b.done && !b.dead && !excl[b.type]) owned.add(b.type);
    }
    const req = new Set(na.reqTypes || []);
    const hasWater = safe(() => this.game.hasDockWater(p.id), true);
    const items = [];
    for (const [id, b] of Object.entries(BUILDINGS)) {
      if (excl[id] || (b.legacy && !owned.has(id))) continue;
      if (id === 'dock' && !hasWater && !owned.has(id)) continue;
      if ((b.age | 0) > (p.age | 0) && !owned.has(id)) continue;
      items.push({ id, name: tr(b.name), has: owned.has(id), req: req.has(id) });
    }
    items.sort((a, b) => (b.has - a.has) || (b.req - a.req) || a.name.localeCompare(b.name, loc()));
    const n = owned.size, need = Math.min(na.reqBuildings | 0, items.length);
    const rows = items.map((it) => `<span class="${it.has ? 'ok' : 'no'}${it.req ? ' req' : ''}">${it.has ? '✓' : '✕'} ${esc(it.name)}${it.req ? ' *' : ''}</span>`).join('');
    const note = items.some(it => it.req) ? `<div class="tbld-f">${esc(tr('* Bu çağ için zorunlu bina'))}</div>` : '';
    return `<div class="tbld"><div class="tbld-h">${esc(tr('Sayılan binalar'))} (<b class="${n >= need ? 'ok' : 'no'}">${n}/${need}</b>)</div><div class="tbld-g">${rows}</div>${note}</div>`;
  }
  _showTip(node, s) {
    if (!s) return;
    let h = `<div class="tn"><span>${keepIcons(esc(s.name))}</span>${s.hotkey ? `<kbd>${s.hotkey}</kbd>` : ''}</div>`;
    const c = this._costHtml(s.cost);
    if (c || s.time) h += `<div class="tc">${c}${s.time ? `<span>⏱ ${tr('{0}sn', Math.round(s.time))}</span>` : ''}</div>`;
    if (s.desc) h += `<div class="td">${keepIcons(esc(s.desc))}</div>`;
    if (s.extraHtml) h += s.extraHtml;
    const chk = s.check ? safe(s.check, { ok: true }) : null;
    if (chk && !chk.ok && chk.reason) h += `<div class="tr">${esc(tr(chk.reason))}</div>`;
    const t = this.tipEl;
    t.innerHTML = h; t.classList.remove('hidden');
    const r = node.getBoundingClientRect(), trR = t.getBoundingClientRect();
    let x = r.left + r.width / 2 - trR.width / 2, y = r.top - trR.height - 8;
    if (y < 6 && r.bottom + 8 + trR.height <= window.innerHeight - 6) y = r.bottom + 8;
    else y = Math.max(6, Math.min(window.innerHeight - trR.height - 6, y));
    x = Math.max(6, Math.min(window.innerWidth - trR.width - 6, x));
    const z = this.uiZ || 1;   // (the tooltip is zoomed: style.css "one interface size")
    t.style.left = (x / z) + 'px'; t.style.top = (y / z) + 'px';
  }

  // ------------------------------------------------------------------ menu
  showMenu() {
    this._stopHold();
    this._clearNetBanner();
    this._clearPlayerBanner();
    this.mode = 'menu';
    this.menuEl.classList.remove('hidden');
    this.hudEl.classList.add('hidden');
    this._hideTip();
    // Leave fullscreen when returning to the main menu
    safe(() => {
      const d = document, fs = d.fullscreenElement || d.webkitFullscreenElement;
      if (fs) { const ex = d.exitFullscreen || d.webkitExitFullscreen; if (ex) { const p = ex.call(d); if (p && p.catch) p.catch(() => {}); } }
    });
    this._syncInvitePos();
    this._menuMain();
  }
  showHUD() {
    this.mode = 'hud';
    this.menuOpen = false; this._pauseKey = null;
    this.menuEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');
    this.cardSig = null; this.selSig = null; this.questSig = null;
    this._clearDirty = true; this._chatPosDirty = true;
    this._syncInvitePos();
  }
  _isInMultiplayer() { return !!this.app?.net; }
  _isInSinglePlayer() { return !!(this.mode === 'hud' && this.app?.game && !this.app.demo && !this.app.net); }
  _syncInvitePos() {
    const stack = (this.root || document.body)?.querySelector('.invites');
    if (!stack) return;
    if (this._isInMultiplayer()) { stack.remove(); return; }
    stack.classList.toggle('in-game', this._isInSinglePlayer());
  }
  clearInvites() { (this.root || document.body)?.querySelector('.invites')?.remove(); }
  // close any open lobby session when navigating away (unless keeping `keep` for the lobby itself)
  _closeLobby(keep = null) {
    this._setOvClose?.(); document.querySelector('.set-ov')?.remove();   // the lobby settings modal and its Escape listener
    const s = this.lobbySession;
    if (!s || s === keep) return;
    this.lobbySession = null;
    safe(() => s.close?.());
  }
  // cls: a "t3-" hook for the theme stylesheets (src/ui/theme3); no rule uses it without the flag
  _menuBox(html, cls, opts) {
    if (!opts?.keepLobby) this._closeLobby();
    this.menuEl.innerHTML = ''; this.menuEl.classList.remove('with-hud', 'm-left', 'm3-sub');
    const box = el('div', 'menu-box panel' + (cls ? ' ' + cls : ''), html);
    this.menuEl.append(box);
    // (owner 2026-12-04: "çok oyunculuya ya da yeni oyuna girince üst bar kaybolmasın") the new menu's top bar - profile,
    //  logo, the icons - stays over every menu screen: the same element, so its buttons keep working (src/ui/menu3.js)
    // (review 2026-12-04) not over a multiplayer lobby (keepLobby): the bar's buttons open other menu screens, and those
    //  close the room without asking - the lobby keeps its own settings button (openSettingsModal) as before
    if (draftMain && this._m3Top && this._signedIn() && !opts?.keepLobby) {
      const bar = el('div', 'm3-root m3-barroot'); bar.append(this._m3Top);
      this.menuEl.prepend(bar); this.menuEl.classList.add('m3-sub');
      safe(() => this._m3Redraw?.());   // (a new avatar / name chosen on the screen before shows at once)
    }
    return box;
  }
  _mbtn(parent, text, fn, cls = '') {
    const b = el('button', 'mbtn ' + cls, text);
    b.onclick = () => { this._click(); safe(() => this.app.audio?.resume()); busyOn(b, fn()); };   // (a promise from fn: the button shows it is working, src/ui/busy.js)
    parent.append(b); return b;
  }
  // signed in with Google (required to play) and the account's profile is here
  _signedIn() { if (TEST_MODE) return true; return !!safe(() => this.app.cloud && this.app.cloud.loggedIn && this.app.getProfile(), false); }
  _menuMain(note) {
    this._closeLobby();
    if (draftMain) return draftMain(this, note);
    // nothing is playable before signing in with Google (one account = one player)
    if (!this._signedIn()) { loginScreen(this); if (note) this._menuNote(note); return; }
    // (owner 2026-11-20: the layout of the draft he liked - one column on the left over the live demo, the big
    //  "Yeni Oyun" first, the rest as a list, three small buttons in a row, the feedback note bottom left, the
    //  player plate top right - in the game's own look: the same panel and gold buttons as before)
    const box = this._menuBox(tr('<div class="logo">AEVUM</div><div class="tagline">Çağları aş · Uygarlığını kur</div>'));
    box.classList.add('main');
    this.menuEl.classList.add('m-left');
    if (note) this._menuNote(note);
    import('./menu-shared.js').then((m) => m.warmMenuModules(this)).catch(() => {});   // (the old look too: the modules behind the first clicks, in idle time)
    const item = (icon, text, meta, fn, cls = '') => {
      const btn = this._mbtn(box, `<span class="mi">${ico(icon)}</span><span class="mt">${text}</span>${meta != null ? `<span class="mm">${meta}</span>` : ''}`, fn, 'mitem ' + cls);
      return btn;
    };
    item('b-towncenter', tr('Yeni Oyun'), tr('harita ve ayarlar'), () => this._menuSetup(), 'primary');
    if (this.game && !this.game.over && !this.app.demo && !this.app.net) item('x-speed', tr('Oyuna Dön'), tr('kaldığın yer'), () => { this.showHUD(); this.app.setPaused?.(false); });
    const multi = item('x-ally', tr('Çok Oyunculu'), tr('davet et, birlikte oyna'), () => this._menuMulti());
    // a multiplayer match an update cut (within 30 minutes): "Kesilen maça devam et" right under it (src/ui/notice-ui.js)
    safe(() => interruptedEntry(this, box, multi));
    item('u-villager', tr('Arkadaşlar'), null, () => import('./friends-ui.js').then((m) => m.menuFriends(this)));
    item('x-build', tr('Sandbox'), tr('serbest kur'), () => this._menuSetup(true));
    const cont = item('m-continue', tr('Devam Et'), '', () => withBusy(cont, () => Promise.resolve(safe(() => this.app.continueLast(), false)).then((ok) => { if (!ok && this.app.lastLoadError && this.mode === 'menu') this._menuSaves(this.app.lastLoadError); }).catch(() => {}), { paint: true }));
    const saves = item('x-save', tr('Kayıtlı Oyunlar'), '', () => this._menuSaves());
    cont.disabled = true;
    // (this PC's saves at once, the cloud's when they arrive: last = the list is complete)
    const fillSaves = (l, last) => {
      const n = (l && l.length) | 0; cont.disabled = !n;
      const c = cont.querySelector('.mm'); if (c) c.textContent = n ? tr('son kayıttan') : last ? tr('kayıt yok') : '';
      const v = saves.querySelector('.mm'); if (v) v.textContent = n ? n + tr(' kayıt') : '';
    };
    if (this.app.watchSaves) safe(() => this.app.watchSaves(fillSaves));
    else Promise.resolve(safe(() => this.app.listSaves(), [])).then((l) => fillSaves(l, true), () => fillSaves([], true));
    // three small ones in a row
    const row = el('div', 'mrow'); box.append(row);
    const small = (icon, text, fn, badge) => this._mbtn(row, `${badge ? '<span class="up-badge">' + badge + '</span>' : ''}${ico(icon)}<span>${text}</span>`, fn, 'small msq');
    small('x-quests', tr('Nasıl Oynanır'), () => this._menuHowto());
    small('x-tech', tr('Güncellemeler'), () => menuUpdates(this), hasUnseen() ? tr('Yeni') : '');
    small('m-settings', tr('Ayarlar'), () => this._menuSettings());
    // the game's owner: player statistics (the server says who that is)
    Promise.resolve(safe(() => this.app.cloud.isOwner(), false)).then((own) => {
      if (!own || !box.isConnected) return;
      const st = item('x-stats', tr('İstatistikler'), tr('oyuncu sayıları'), () => import('./stats-ui.js').then((m) => m.menuStats(this)));
      box.insertBefore(st, row);   // (a list row: four small buttons did not fit their names)
    }).catch(() => {});
    // feedback: anything written to @claude in the game's chat reaches the developer (tools/read-chatlog.mjs --claude)
    // (player request 2026-11-25) the note opens a box to write a bug report or idea straight from the main menu
    { const fb = el('div', 'menu-fb panel', `<span class="mi">${ico('x-chat')}</span><span>${tr('Hata mı buldun, önerin mi var? <b>Buraya tıkla ve yaz</b>, ya da oyunda <kbd>Enter</kbd> ile sohbeti açıp <b class="cmention">@claude</b> yaz; doğrudan geliştiriciye gider.')}</span>`);
      fb.classList.add('menu-fb-click'); fb.setAttribute('role', 'button'); fb.tabIndex = 0;
      fb.addEventListener('click', () => { safe(() => this._click()); this._fbBox(); });
      this.menuEl.append(fb); }
    safe(() => { if (this._signedIn()) { const gc = gchatPanel(this, { weekly: true }); gc.classList.add('menu-chat'); this.menuEl.append(gc); } });   // "Genel Sohbet" on the right (gchat-ui.js)
    safe(() => { const nb = newsBox(this); if (nb) this.menuEl.append(nb); });   // "Duyurular" under the player plate (news-ui.js; it also lines up the chat)
    safe(() => menuHud(this));   // the player plate (avatar, name, level, TP) and account chips around the menu
    // (owner 2026-11-20, drawn on a screenshot) the account unit (player plate, and the status pill and Profil / Çıkış
    // right under it) at the top left over the menu's column; the menu, and the feedback note right under it
    safe(() => {
      const hud = this.menuEl.querySelector('.menu-hud');
      const plate = hud && hud.querySelector('.mh-plate'), right = hud && hud.querySelector('.mh-right');
      if (!plate) return;
      const acct = el('div', 'mh-acct');
      hud.insertBefore(acct, plate);
      acct.append(plate);
      if (right) acct.append(right);
      // the card's last line: the TP numbers on the left, the sync status small on the right
      const txt = plate.querySelector('.mh-txt'), nums = plate.querySelector('.mh-nums'), pill = right && right.querySelector('.acc-status');
      if (txt) { const meta = el('span', 'mh-meta'); if (nums) meta.append(nums); if (pill) meta.append(pill); txt.append(meta); }
      const fb = this.menuEl.querySelector('.menu-fb'), stack = el('div', 'm-stack');
      this.menuEl.insertBefore(stack, box); stack.append(box); if (fb) stack.append(fb);
    });
    void saves; void firstLaunch;
  }
  // a short message at the top of the current menu box (green)
  _menuNote(text) {
    const box = this.menuEl.querySelector('.menu-box'); if (!box || !text) return;
    const n = el('div', 'mperr prof-ok menu-note'); n.textContent = String(text); n.setAttribute('role', 'status');
    const logo = box.querySelector('.tagline') || box.querySelector('.logo');
    if (logo) logo.after(n); else box.prepend(n);
  }
  _seg(parent, label, key, opts, cls = '') {
    const row = el('div', 'frow', `<label>${label}</label>`);
    const seg = el('div', 'seg' + (cls ? ' ' + cls : ''));
    for (const [val, text] of opts) {
      const b = el('button', this.setup[key] === val ? 'on' : '', text);
      b.onclick = () => { this._click(); this.setup[key] = val; seg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
      seg.append(b);
    }
    row.append(seg); parent.append(row);
  }
  // "Yeni Oyun" (owner 2026-11-20: "buttons jump around while picking a map, and you can't tell what map you get"):
  // the map types as cards with a real picture each (src/ui/map-preview.js), the chosen one large with a line on what
  // it plays like, and every other setting in fixed-width rows on the right, so nothing moves when something is picked
  _menuSetup(sandbox = false) {
    const box = this._menuBox('<h2>' + tr(sandbox ? 'Sandbox' : 'Yeni Oyun') + '</h2>');
    box.classList.add('setup');
    if (sandbox) box.classList.add('sandbox-setup');
    const S = this.setup;
    if (!sandbox && !(S.enemies >= 1)) S.enemies = 1;
    const grid = el('div', 'su-grid'); box.append(grid);
    // ---- left: the map ----
    const left = el('section', 'su-left'); grid.append(left);
    const big = el('div', 'su-big');
    const bigPic = el('div', 'su-bigpic'), bigTxt = el('div', 'su-bigtxt');
    big.append(bigPic, bigTxt); left.append(big);
    left.append(el('div', 'su-h', tr('Harita Türü')));
    const cards = el('div', 'su-types'); left.append(cards);
    const pic = (type, holder, px) => {
      holder.innerHTML = '';
      holder.dataset.t = type;
      if (type === 'random') { holder.append(el('div', 'su-rand', '?')); return; }
      const put = (c) => {
        if (!c || holder.dataset.t !== type) return;
        holder._src = c;   // (the full picture, for the loading card)
        holder.innerHTML = '';
        const k = document.createElement('canvas'); k.width = px; k.height = px;
        const x = k.getContext('2d'); x.imageSmoothingEnabled = true; x.drawImage(c, 0, 0, px, px);
        holder.append(k);
      };
      const c = mapPreview(type, S.enemies | 0, previewClimate(S.climate), put);
      if (c) put(c); else holder.append(el('div', 'su-wait', ''));
    };
    const drawBig = () => {
      const t = S.mapType || 'random';
      pic(t, bigPic, 236);
      bigTxt.innerHTML = '';
      const nm = el('b', 'su-name'); nm.textContent = MAP_TYPE_TR[t] || t;
      const ds = el('p', 'su-desc'); ds.textContent = MAP_DESC[t] || '';
      const fx = el('div', 'su-facts'); fx.textContent = MAP_FACTS[t] || '';
      bigTxt.append(nm, ds, fx);
    };
    const drawCards = () => {
      cards.innerHTML = '';
      for (const [t, name] of MAP_TYPES) {
        const b = el('button', 'su-card' + ((S.mapType || 'random') === t ? ' on' : ''));
        b.type = 'button'; b.title = MAP_DESC[t] || '';
        const ph = el('div', 'su-thumb'); b.append(ph); pic(t, ph, 84);
        const n = el('span', 'su-cname'); n.textContent = name; b.append(n);
        b.onclick = () => { this._click(); S.mapType = t; cards.querySelectorAll('.su-card').forEach((x) => x.classList.toggle('on', x === b)); drawBig(); };
        cards.append(b);
      }
    };
    // ---- right: the other settings ----
    const right = el('section', 'su-right'); grid.append(right);
    const row = (label, key, opts, after) => {
      const r = el('div', 'su-row'); r.append(el('label', '', label));
      const g = el('div', 'su-seg'); g.style.setProperty('--n', String(Math.min(opts.length, 6)));
      for (const [v, t] of opts) {
        const b = el('button', S[key] === v ? 'on' : ''); b.type = 'button'; b.textContent = t;
        b.onclick = () => { this._click(); S[key] = v; g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); if (after) after(); };
        g.append(b);
      }
      r.append(g); right.append(r);
    };
    const redraw = () => { drawBig(); drawCards(); };
    row(tr('Harita Boyutu'), 'mapSize', [[192, tr('Minik')], [256, tr('Küçük')], [320, tr('Orta')], [384, tr('Büyük')], [448, tr('Çok Büyük')], [512, tr('Dev')]]);
    row(tr('İklim'), 'climate', CLIMATE_OPTS, redraw);
    row(tr('Düşman Sayısı'), 'enemies', sandbox ? [[0, '0'], [1, '1'], [2, '2'], [3, '3']] : [[1, '1'], [2, '2'], [3, '3']], redraw);
    row(tr('Zorluk'), 'difficulty', [['easy', tr('Kolay')], ['normal', tr('Normal')], ['hard', tr('Zor')]]);
    row(tr('Başlangıç Kaynakları'), 'startRes', [['low', tr('Düşük')], ['normal', tr('Normal')], ['high', tr('Yüksek')]]);
    row(tr('Başlangıç Çağı'), 'startAge', AGES.map((a, i) => [i, tr(a.name).split(' ')[0]]));
    row(tr('Harita Görünürlüğü'), 'fog', [['explored', tr('Keşfedilmiş')], ['dark', tr('Karanlık')]]);   // (explored: land shaded, nothing seen until scouted)
    row(tr('Barış Süresi'), 'peaceTime', PEACE_UI_OPTS);
    row(tr('Oyun Hızı'), 'ecoSpeed', SPEED_UI_OPTS);
    // developer mode (devModeOffered): a sandbox game (no TP, no match history) with the map open and endless resources
    const dev = el('label', 'frow devrow hidden', tr('<input type="checkbox"> <span>Geliştirici modu</span> <small>tüm harita açık, sınırsız kaynak, çağ değiştirme</small>'));
    const devBox = dev.querySelector('input'); devBox.checked = !!this.devOn;
    devBox.onchange = () => { this._click(); this.devOn = devBox.checked; };
    right.append(dev);
    // (owner 2026-11-20: his developer mode was gone on the live site) also offered to the game's owner, as the server
    // says (the same check as his statistics; no address in the source)
    if (devModeOffered()) dev.classList.remove('hidden');
    else { this.devOn = false; Promise.resolve(safe(() => this.app.cloud.isOwner(), false)).then((own) => { if (own && dev.isConnected) dev.classList.remove('hidden'); }).catch(() => {}); }
    const acts = el('div', 'su-acts'); right.append(acts);
    this._mbtn(acts, tr('Geri'), () => this._menuMain());
    // (building the match freezes the page: the pressed button and its ring are painted first, src/ui/busy.js)
    const startBtn = this._mbtn(acts, tr('Başla'), () => withBusy(startBtn, () => {
      const d = !!this.devOn && !dev.classList.contains('hidden');
      const cfg = { ...this.setup, sandbox: !!sandbox || d, dev: d, seed: (Math.random() * 1e9) | 0 };
      // Multi-enemy single-player starts as free-for-all so AIs fight each other too instead of teaming up against the player
      if ((cfg.enemies | 0) >= 2 && !cfg.players) {
        const pn = safe(() => this.app.getProfile?.()?.name, null) || tr('Oyuncu 1');
        cfg.spFfa = true;
        cfg.players = [{ kind: 'human', team: 1, name: pn }];
        for (let i = 1; i <= (cfg.enemies | 0); i++) cfg.players.push({ kind: 'ai', team: i + 1, difficulty: cfg.difficulty });
      }
      this.app.newGame(cfg);
    }, { paint: true, loading: tr('Dünya kuruluyor'), card: () => { const b = document.querySelector('.su-card.on'), th = b && b.querySelector('.su-thumb'); return { el: th, src: th && th._src, name: b && b.querySelector('.su-cname')?.textContent }; } }), 'primary');
    redraw();
  }
  // (owner 2026-11-20: "oda kur kısmında da harita görselleri olsun") the seven map cards of the Yeni Oyun screen, no big
  // picture (the cards show it); the host picks, the others see the chosen one marked
  _lobbyMap(sets, players, onPick) {
    const cur = sets.mapType || 'random', climate = previewClimate(sets.climate), enemies = Math.max(1, Math.min(7, (players | 0) - 1));
    const pic = (type, holder, px) => {
      holder.innerHTML = ''; holder.dataset.t = type;
      if (type === 'random') { holder.append(el('div', 'su-rand', '?')); return; }
      const put = (c) => {
        if (!c || holder.dataset.t !== type) return;
        holder._src = c;   // (the full picture, for the loading card)
        holder.innerHTML = '';
        const k = document.createElement('canvas'); k.width = px; k.height = px;
        const x = k.getContext('2d'); x.imageSmoothingEnabled = true; x.drawImage(c, 0, 0, px, px);
        holder.append(k);
      };
      const c = mapPreview(type, enemies, climate, put);
      if (c) put(c); else holder.append(el('div', 'su-wait', ''));
    };
    const box = el('div', 'lb-map' + (onPick ? '' : ' ro'));
    box.append(el('div', 'lb-maph', tr('Harita Türü')));
    const cards = el('div', 'su-types lb-types');
    for (const [t, name] of MAP_TYPES) {
      const b = el('button', 'su-card' + (cur === t ? ' on' : ''));
      b.type = 'button'; b.title = (MAP_TYPE_TR[t] || name) + ': ' + (MAP_DESC[t] || '') + (MAP_FACTS[t] ? ' · ' + MAP_FACTS[t] : '');
      const ph = el('div', 'su-thumb'); b.append(ph); pic(t, ph, 72);
      const n = el('span', 'su-cname'); n.textContent = name; b.append(n);
      if (onPick) b.onclick = () => { this._click(); cards.querySelectorAll('.su-card').forEach((x) => x.classList.toggle('on', x === b)); onPick(t); };
      else b.tabIndex = -1;
      cards.append(b);
    }
    box.append(cards);
    return box;
  }
  _menuSaves(errText) {
    const box = this._menuBox(tr('<h2>Kayıtlı Oyunlar</h2><div class="mperr hidden"></div><div class="savelist">Yükleniyor...</div>'), 't3-saves');
    const list = box.querySelector('.savelist'), err = box.querySelector('.mperr');
    const bar = el('div', 'savebar hidden'); list.before(bar);
    const fail = (t) => { err.textContent = t; err.classList.remove('hidden'); };
    if (errText) fail(errText);
    const cloudOn = !!safe(() => this.app.cloud?.loggedIn, false);
    let busy = false;
    Promise.resolve(safe(() => this.app.listSaves({ fresh: true }), [])).then((l) => {
      list.innerHTML = '';
      if (!l || !l.length) { list.innerHTML = tr('<div style="color:var(--dim);text-align:center;padding:20px">Kayıt bulunamadı.</div>'); return; }
      const picked = new Set(), checks = [];
      const selAllBtn = el('button', 'mbtn small', tr('Tümünü Seç')); selAllBtn.type = 'button';
      const delSelBtn = el('button', 'mbtn small danger', tr('Seçilenleri Sil')); delSelBtn.type = 'button'; delSelBtn.disabled = true;
      const syncBar = () => {
        const n = picked.size;
        selAllBtn.textContent = n === l.length ? tr('Seçimi Kaldır') : tr('Tümünü Seç');
        delSelBtn.textContent = n ? tr('Seçilenleri Sil ({0})', n) : tr('Seçilenleri Sil');
        delSelBtn.disabled = !n;
      };
      selAllBtn.onclick = () => {
        this._click();
        const on = picked.size !== l.length;
        picked.clear();
        for (const { s, chk, row } of checks) { chk.checked = on; row.classList.toggle('picked', on); if (on) picked.add(s); }
        syncBar();
      };
      delSelBtn.onclick = async () => {
        if (busy || !picked.size) return;
        const items = [...picked];
        const c = await confirmDeleteSaves(items, false); if (!c || this.mode !== 'menu') return;
        busy = true;
        withBusy(delSelBtn, async () => {
          let errMsg = '';
          for (const s of items) {
            const r = await Promise.resolve(safe(() => this.app.deleteSave(s.key, s.cloud === 'only' ? { cloud: true } : c), null)).catch(() => ({ ok: false, error: tr('Kayıt silinemedi.') }));
            if (r && r.ok === false && !errMsg) errMsg = r.error || tr('Kayıt silinemedi.');
          }
          if (this.mode === 'menu') this._menuSaves(errMsg);
        }).finally(() => { busy = false; });
      };
      const delAllBtn = el('button', 'mbtn small danger', tr('Tümünü Sil')); delAllBtn.type = 'button';
      delAllBtn.onclick = async () => {
        if (busy || !l.length) return;
        const c = await confirmDeleteSaves(l, true); if (!c || this.mode !== 'menu') return;
        busy = true;
        withBusy(delAllBtn, async () => {
          let errMsg = '';
          for (const s of l) {
            const r = await Promise.resolve(safe(() => this.app.deleteSave(s.key, s.cloud === 'only' ? { cloud: true } : c), null)).catch(() => ({ ok: false, error: tr('Kayıt silinemedi.') }));
            if (r && r.ok === false && !errMsg) errMsg = r.error || tr('Kayıt silinemedi.');
          }
          if (this.mode === 'menu') this._menuSaves(errMsg);
        }).finally(() => { busy = false; });
      };
      bar.append(selAllBtn, delSelBtn, delAllBtn);
      bar.classList.remove('hidden');
      for (const s of l) {
        // (cloud: ☁ = only in the cloud / ☁↓ = newer in the cloud; downloaded when opened)
        const d = el('div', 'saveitem', `<span>${esc(saveBadge(s) + (s.name || s.key))}</span><small>${s.time ? new Date(s.time).toLocaleString(loc()) : ''}</small>`);
        const chk = document.createElement('input'); chk.type = 'checkbox'; chk.className = 'savechk'; chk.title = tr('Seç');
        chk.onclick = (ev) => { ev.stopPropagation(); if (chk.checked) picked.add(s); else picked.delete(s); d.classList.toggle('picked', chk.checked); syncBar(); };
        d.prepend(chk);
        checks.push({ s, chk, row: d });
        if (s.cloud) d.title = saveBadgeTitle(s);
        if (s.cloud === 'only' || s.cloud === 'newer') d.classList.add('cloud-only');
        d.onclick = () => {
          if (busy) return; busy = true; this._click();
          err.classList.add('hidden');
          if (s.cloud === 'only' || s.cloud === 'newer') d.querySelector('small').textContent = tr('☁ İndiriliyor...');
          withBusy(d, async () => {
            const ok = await Promise.resolve(safe(() => this.app.loadGame(s.key), false)).catch(() => false);
            if (!ok && this.mode === 'menu') this._menuSaves(this.app.lastLoadError || tr('Kayıt açılamadı.'));
          }, { paint: true }).finally(() => { busy = false; });
        };
        const ren = el('button', 'lb-edit', '✎'); ren.type = 'button'; ren.title = tr('Yeniden adlandır');
        ren.onclick = async (ev) => {
          ev.stopPropagation();
          const nm = await askInput({ title: tr('Kaydı Yeniden Adlandır'), value: s.name || s.key, ok: tr('Kaydet'), maxLength: 60 });
          if (!nm || this.mode !== 'menu') return;
          withBusy(ren, () => Promise.resolve(safe(() => this.app.renameSave(s.key, nm), null)).then((r) => this._menuSaves(r && r.ok === false ? r.error : '')).catch(() => this._menuSaves(tr('Kayıt adı değiştirilemedi.'))));
        };
        d.append(ren);
        if (cloudOn) {
          // (guests keep the old list without a delete button)
          const del = el('button', 'lb-x', '✕'); del.title = tr('Kaydı sil');
          del.onclick = async (ev) => {
            ev.stopPropagation();
            const c = await confirmDeleteSave(s); if (!c || this.mode !== 'menu') return;
            withBusy(del, () => Promise.resolve(safe(() => this.app.deleteSave(s.key, c), null)).then((r) => this._menuSaves(r && r.ok === false ? r.error : '')).catch(() => this._menuSaves(tr('Kayıt silinemedi.'))));
          };
          d.append(del);
        }
        list.append(d);
      }
    }).catch(() => { list.textContent = tr('Kayıtlar okunamadı.'); });
    this._mbtn(box, tr('Geri'), () => this._menuMain());
  }
  _howtoHtml() {
    return `<div class="howto">` + [
      tr('<b>Seçim:</b> Sol tık ile seç, sürükleyerek çoklu seç. <kbd>Ctrl</kbd>+<kbd>A</kbd> tüm birliklerini, seçim boşken <kbd>Q</kbd> tüm askerî birliklerini, <kbd>E</kbd> tüm köylülerini seçer. Çoklu seçimde alt paneldeki tür düğmeleri: tık = yalnızca o türü seç, <kbd>Shift</kbd>+tık = o türü çıkar, <kbd>Ctrl</kbd>+tık = ekrandaki o türün hepsini seç.'),
      tr('<b>Komut:</b> Sağ tık — yürü, topla, saldır, inşa et / onar. <kbd>Shift</kbd> basılıyken verilen emirler sıraya eklenir (köylü önce mevcut işini bitirir). Düz sağ tıkla yürüyen birlikler yoldaki düşmanlara aldırmaz; yolda savaşmaları için <kbd>K</kbd> (Saldırarak Yürü) ya da <kbd>V</kbd> (Devriye) tuşuna basıp yere sol tıkla. Askerî birlikler seçiliyken yere hızlıca iki kez sağ tıklamak da Saldırarak Yürü emri verir. Kendi oduncu ya da maden kampına sağ tık, köylüleri en yakın kaynağa gönderir.'),
      tr('<b>Kamera:</b> <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / ok tuşları, ekran kenarı veya seçim boşken sağ tuşla sürükleyerek kaydır (WASD yalnızca kamerayı oynatır), tekerlek ile yakınlaş, orta tuş ya da <kbd>Boşluk</kbd> basılıyken fareyle döndür, <kbd>Home</kbd> / <kbd>Backspace</kbd> Şehir Merkezine dön. Touchpad ile mi oynuyorsun? Ayarlar → <b>Touchpad modu</b>: iki parmakla kaydır, parmakları açıp kapatarak yakınlaş.'),
      tr('<b>Komut kartı:</b> Sağ alttaki düğmeler; kısayollar {0} ızgara sırasıyla.', '<kbd>Q</kbd><kbd>E</kbd><kbd>R</kbd><kbd>T</kbd><kbd>Y</kbd> / <kbd>F</kbd><kbd>G</kbd><kbd>H</kbd><kbd>J</kbd><kbd>K</kbd> / <kbd>Z</kbd><kbd>X</kbd><kbd>C</kbd><kbd>V</kbd><kbd>B</kbd>'),
      tr('<b>Bina kurma:</b> Bir köylü seç, sağ alttaki komut kartından <b>Ekonomi</b>, <b>Askeri</b> ya da <b>Savunma</b> sekmesine bas, kuracağın binaya tıklayıp haritaya yerleştir.'),
      tr('<b>Binalar:</b> <kbd>Shift</kbd>+tık ile aynı türden birden çok bina seç, çift tık ekrandaki tümünü seçer; üretim her binada aynı anda başlar. <kbd>Shift</kbd>+üret: 5 adet sıraya ekler. <kbd>Shift</kbd> basılıyken bina yerleştirmek araç açık kalır, birden çok temel atarsın. Yerleştirirken <kbd>R</kbd> binayı çevirir. Kendi binanı seçince <b>Döndür</b> düğmesi de çıkar.'),
      tr('<b>Sur kapısı:</b> Bitmiş bir sur parçasını seç, <b>Kapı Aç</b> (<kbd>Q</kbd>) ile 3 kare genişliğinde kapı yap. Kapıdan yalnızca sen ve müttefiklerin geçer.'),
      tr("<b>Ekonomi:</b> Köylülerle yiyecek, odun, taş ve altın topla; Taş Devri'nde ağıl, Tunç Devri'nden itibaren tarla kur (nüfus sınırı sabit 1000, ev gerekmez)."),
      tr("<b>Büyücü:</b> Tapınakta (Taş Devri'nden itibaren) üretilir. Saldırmaz; yaralı dost birlikleri savaş sırasında da iyileştirir. Taş Devri'nde yalnızca en yaralı tek birliği (6 kare), Tunç Devri'nden itibaren çevresindeki herkesi iyileştirir; alanı (6 → 8 kare) ve hızı (2 → 6 can/sn) her çağda artar, tapınak araştırmaları hızı ayrıca artırır. Bir birliği aynı anda yalnızca bir büyücü iyileştirir."),
      tr('<b>Çağ atlama:</b> Şehir Merkezinden yeterli kaynak ve bina ile sonraki çağa geç; yeni birimler ve binalar açılır.'),
      tr('<b>Zafer:</b> Rakiplerin birim üreten bütün binalarını yık: şehir merkezi, kışla, okçuluk alanı, ahır, kuşatma atölyesi, fabrika ve liman (inşaatına başlanmış temeller de sayılır). Geriye kalan askerler ve köylüler oyunu sürdürmez. Daha fazla binası olan bir rakibin elinde bunlardan 1-2 tane kalınca mini haritada yanıp söner.'),
      tr('<b>Diğer:</b> <kbd>Esc</kbd> iptal / duraklat, mini haritaya tıklayarak kamerayı taşı, sağ tıkla birimleri gönder.'),
    ].join('<br>\n') + '</div>';
  }
  _menuHowto() {
    const box = this._menuBox(`<h2>${tr('Nasıl Oynanır')}</h2>${this._howtoHtml()}`, 't3-howto');
    // the tutorial battle (sim/tutorial.js): a story with Bilge Ayaz that teaches the mechanics step by step
    const tutBtn = this._mbtn(box, tr('Öğretici Savaşı Başlat'), () => withBusy(tutBtn, () => { try { this.app.newGame({ ...TUT_CFG }); } catch (err) { console.error(err); } }, { paint: true, loading: tr('Dünya kuruluyor') }), 'primary');
    this._mbtn(box, tr('Geri'), () => this._menuMain());
  }
  // opts.noLang: no language row (the lobby modal: switching the language reloads the page and leaves the room)
  _settingsBody(parent, opts = {}) {
    const vols = [['master', tr('Ana Ses')], ['sfx', tr('Efektler')], ['voice', tr('Birim Sesleri')], ['ambient', tr('Ortam')], ['music', tr('Müzik')], ['ui', tr('Arayüz Sesi')]];
    const icoOn = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';
    const icoOff = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>';
    for (const [cat, label] of vols) {
      const cur = Math.round((this.settings.vol[cat] ?? 0.8) * 100);
      let prev = cur > 0 ? cur : 80;
      const row = el('div', 'frow', `<label>${label}</label><button type="button" class="vol-mute${cur === 0 ? ' muted' : ''}" aria-pressed="${cur === 0 ? 'true' : 'false'}">${cur === 0 ? icoOff : icoOn}</button><input type="range" min="0" max="100" value="${cur}"><span class="val">${cur}</span>`);
      const mbtn = row.querySelector('.vol-mute'), inp = row.querySelector('input'), val = row.querySelector('.val');
      const syncMute = (v) => {
        const muted = v <= 0;
        mbtn.classList.toggle('muted', muted);
        mbtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
        mbtn.title = muted ? tr('Sesi aç') : tr('Sesi kapat');
        mbtn.setAttribute('aria-label', mbtn.title);
        mbtn.innerHTML = muted ? icoOff : icoOn;
      };
      syncMute(cur);
      const applyVol = (v) => {
        const n = Math.max(0, Math.min(100, Math.round(v)));
        if (n > 0) prev = n;
        inp.value = n; val.textContent = n;
        this.settings.vol[cat] = n / 100;
        syncMute(n);
        safe(() => this.app.audio?.setVolume(cat, n / 100)); this._saveSettings();
      };
      inp.oninput = () => applyVol(inp.value);
      inp.onchange = () => { if (cat === 'ui') this._click(); };
      mbtn.onclick = () => { applyVol(+inp.value > 0 ? 0 : prev); if (cat === 'ui' && +inp.value > 0) this._click(); };
      parent.append(row);
    }
    const row = el('div', 'frow', `<label>${tr('Grafik Kalitesi')}</label>`);
    const seg = el('div', 'seg');
    for (const [v, t] of [['low', tr('Düşük')], ['high', tr('Yüksek')]]) {
      const b = el('button', this.settings.quality === v ? 'on' : '', t);
      b.onclick = () => {
        this._click(); this.settings.quality = v; seg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on');
        safe(() => this.app.renderer?.setQuality(v)); this._saveSettings();
      };
      seg.append(b);
    }
    row.append(seg); parent.append(row);
    // (owner 2026-12-04: big screens) the size of every screen, menus and the game's interface
    const zcur = Math.round(uiScaleOf(this.settings.uiScale) * 100);
    const zrow = el('div', 'frow', `<label>${tr('Arayüz Boyutu')}</label><input type="range" min="${UI_SCALE_MIN * 100}" max="${UI_SCALE_MAX * 100}" step="5" value="${zcur}"><span class="val">%${zcur}</span>`);
    const zin = zrow.querySelector('input'), zval = zrow.querySelector('.val');
    // the size applies when the slider is let go (resizing the panel under a dragging mouse would move the slider itself)
    zin.oninput = () => { zval.textContent = '%' + zin.value; };
    zin.onchange = () => { this._click(); this.settings.uiScale = uiScaleOf(zin.value / 100); this._applyUiScale(); this._saveSettings(); };
    zrow.ondblclick = (ev) => { if (ev.target === zval) { zin.value = 100; zin.oninput(); zin.onchange(); } };
    zval.title = tr('Çift tıkla: %100');
    parent.append(zrow);
    // (players 2026-11-22: "make it playable with a touchpad") two-finger scroll pans the camera, a pinch zooms (src/input.js onWheel)
    const trow = el('div', 'frow', `<label>${tr('Touchpad modu')}</label>`);
    const tseg = el('div', 'seg');
    for (const [v, t] of [[false, tr('Kapalı')], [true, tr('Açık')]]) {
      const b = el('button', !!this.settings.touchpad === v ? 'on' : '', t);
      b.title = tr('Açık: iki parmakla kaydırınca kamera kayar, parmakları açıp kapatınca yakınlaşır.');
      b.onclick = () => { this._click(); this.settings.touchpad = v; tseg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); this._saveSettings(); };
      tseg.append(b);
    }
    trow.append(tseg); parent.append(trow);
    // screen-edge scrolling with mouse cursor (src/input.js update)
    const erow = el('div', 'frow', `<label>${tr('Kenar kaydırma')}</label>`);
    const eseg = el('div', 'seg');
    for (const [v, t] of [[false, tr('Kapalı')], [true, tr('Açık')]]) {
      const b = el('button', (this.settings.edgePan !== false) === v ? 'on' : '', t);
      b.title = tr('Açık: fare ekran kenarına gelince kamera kayar.');
      b.onclick = () => { this._click(); this.settings.edgePan = v; eseg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); this._saveSettings(); };
      eseg.append(b);
    }
    erow.append(eseg); parent.append(erow);
    // rotating main-menu background camera (src/main.js frame loop)
    const mrow = el('div', 'frow', `<label>${tr('Menü kamerasını döndür')}</label>`);
    const mseg = el('div', 'seg');
    for (const [v, t] of [[false, tr('Kapalı')], [true, tr('Açık')]]) {
      const b = el('button', (this.settings.menuSpin !== false) === v ? 'on' : '', t);
      b.title = tr('Açık: ana menüdeki arka plan kamerası yavaşça döner.');
      b.onclick = () => { this._click(); this.settings.menuSpin = v; mseg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); this._saveSettings(); };
      mseg.append(b);
    }
    mrow.append(mseg); parent.append(mrow);
    // block incoming game invites silently (friends list keeps working)
    const irow = el('div', 'frow', `<label>${tr('Oyun davetlerini kapat')}</label>`);
    const iseg = el('div', 'seg');
    for (const [v, t] of [[false, tr('Kapalı')], [true, tr('Açık')]]) {
      const b = el('button', !!this.settings.blockInvites === v ? 'on' : '', t);
      b.title = tr('Açık: gelen oyun davetleri gösterilmez; arkadaş listen çalışmaya devam eder.');
      b.onclick = () => {
        this._click(); this.settings.blockInvites = v;
        iseg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on');
        this._saveSettings();
        if (v) document.querySelectorAll('.invite-card').forEach((c) => c.remove());
      };
      iseg.append(b);
    }
    irow.append(iseg); parent.append(irow);
    if (opts.noLang) return;
    const lrow = el('div', 'frow', `<label>${tr('Dil')}</label>`);
    const lseg = el('div', 'seg');
    for (const [v, t] of [['tr', 'Türkçe'], ['en', 'English']]) {
      const b = el('button', LANG === v ? 'on' : '', t);
      b.onclick = () => { this._click(); lseg.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); setLang(v); };
      lseg.append(b);
    }
    lrow.append(lseg); parent.append(lrow);
  }
  _menuSettings() {
    const box = this._menuBox('<h2>' + tr('Ayarlar') + '</h2>', 't3-settings');
    this._settingsBody(box);
    this._mbtn(box, tr('Geri'), () => this._menuMain());
  }
  // opens the settings panel as a modal over the current screen (used in multiplayer lobbies without leaving the room)
  openSettingsModal() {
    if (document.querySelector('.set-ov')) return;
    const root = document.getElementById('ui') || document.body;
    const ov = el('div', 'overlay askov set-ov');
    const m = el('div', 'modal panel t3-settings set-modal', `<h2>${tr('Ayarlar')}</h2>`);
    this._settingsBody(m, { noLang: true });
    const close = () => { ov.remove(); window.removeEventListener('keydown', onKey, true); this._setOvClose = null; };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
    const b = el('button', 'mbtn small', tr('Kapat')); b.type = 'button'; b.onclick = () => { this._click(); close(); };
    m.append(b);
    ov.addEventListener('mousedown', (ev) => { if (ev.target === ov) close(); });
    window.addEventListener('keydown', onKey, true);
    this._setOvClose = close;
    ov.append(m); root.append(ov);
  }
  _lobbySettingsBtn() {
    const b = el('button', 'lb-setbtn', '<svg class="md-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.9 7.9 0 0 0 .1-1 7.9 7.9 0 0 0-.1-1l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.9 7.9 0 0 0-.1 1 7.9 7.9 0 0 0 .1 1l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5a.5.5 0 0 0 .6.2l2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6a.5.5 0 0 0 .5.4h4a.5.5 0 0 0 .5-.4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1a.5.5 0 0 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6zM12 15.4A3.4 3.4 0 1 1 15.4 12 3.4 3.4 0 0 1 12 15.4z"/></svg>');
    b.type = 'button'; b.title = tr('Ayarlar'); b.setAttribute('aria-label', tr('Ayarlar'));
    b.onclick = () => { this._click(); this.openSettingsModal(); };
    return b;
  }
  _loadSettings() {
    const def = { vol: { master: 0.8, sfx: 0.8, voice: 0.8, ambient: 0.5, music: 0.7, ui: 0.6 }, quality: 'high', touchpad: false, edgePan: true, menuSpin: true, blockInvites: false, uiScale: 1 };
    try { const o = JSON.parse(localStorage.getItem('aevum.settings')); if (o && o.vol) return { ...def, ...o, vol: { ...def.vol, ...o.vol } }; } catch (e) { /* ignore */ }
    return def;
  }
  _saveSettings() { try { localStorage.setItem('aevum.settings', JSON.stringify(this.settings)); } catch (e) { /* ignore */ } }
  _applySettings() {
    for (const k in this.settings.vol) safe(() => this.app.audio?.setVolume(k, this.settings.vol[k]));
    safe(() => this.app.renderer?.setQuality(this.settings.quality));
    this._applyUiScale();
  }
  // Arayüz Boyutu: scales every screen (theme3.css --p and the zoom below) on top of the automatic size
  _applyUiScale() {
    const k = uiScaleOf(this.settings.uiScale);
    safe(() => { if (k === 1) document.documentElement.style.removeProperty('--ui-k'); else document.documentElement.style.setProperty('--ui-k', String(k)); });
    this._applyUiZoom();
  }
  // (owner 2026-12-04) the px-drawn screens take the size of the main menu (style.css "one interface size"): uiZ = one --p
  // in CSS px, the same formula as theme3.css (1080p = 1, above it a third of the growth), times Arayüz Boyutu; never below
  // .8 so the HUD's small text stays readable on small laptops. Touch screens keep their own layout (html.touch zooms).
  _applyUiZoom() {
    const k = uiScaleOf(this.settings.uiScale);
    const vs = Math.min(innerHeight || 1080, (innerWidth || 1920) * 0.5625) / 1080;
    const p0 = Math.min(vs, 1 + (vs - 1) * 0.35), p = p0 * k;
    const de = document.documentElement;
    let touch = de.classList.contains('touch');
    try { if (!touch && window.matchMedia && matchMedia('(pointer: coarse)').matches) touch = true; } catch (e) { /* */ }   // (input.js adds the class later)
    const z = touch ? 1 : Math.round(Math.max(0.8, p0) * k * 1000) / 1000;   // (Arayüz Boyutu works above the .8 floor too)
    const pz = Math.round((p / z) * 1000) / 1000;   // (--p inside a zoomed surface: one --p in that surface's own px)
    const lw = (innerWidth || 1920) / z;            // (the HUD's own width: its narrow-window steps, style.css --bl-z)
    const key = z + '|' + pz + '|' + (lw <= 920 ? 2 : lw <= 1140 ? 1 : 0);
    if (key === this._uiZKey) return;
    this._uiZKey = key; this.uiZ = z;
    safe(() => {
      de.style.setProperty('--uiz', String(z)); de.style.setProperty('--pz', String(pz));
      de.classList.toggle('ui-w1140', lw <= 1140); de.classList.toggle('ui-w920', lw <= 920);
    });
    this._clearSig = null; this._clearDirty = true; this._chatPosDirty = true;
  }

  // ------------------------------------------------------------------ game binding
  onNewGame(game) {
    this.sel = []; this.page = 'root'; this.cardSig = null; this.selSig = null; this.questSig = null;
    this._ageCls = null;
    this.lastRes = {}; this.pings = []; this.questDoneAt = new Map(); this.gameOverShown = false;
    this.hintAt = {}; this.rateSamples = []; this.slowT = -99; this.orphanSince = new Map(); this.objSig = null;
    this.mmTerrain = null; this.mmFog = null; this.mmFogVer = -1;
    if (this.idleEl) { this.idleEl.classList.add('hidden'); this.idleEl.classList.remove('has'); }
    this.toastsEl.innerHTML = ''; this._closeModal(true);
    this.toastLog = []; if (this.toastLogEl) this.toastLogEl.classList.add('hidden'); if (this.logBtn) this.logBtn.classList.remove('on');
    this._setOvClose?.(); document.querySelector('.set-ov')?.remove();
    this._applySettings();
    const ev = game?.events; if (!ev) return;
    const on = (n, fn) => safe(() => ev.on(n, (p) => { if (this.app.game === game) safe(() => fn(p || {})); }));
    const railNm = () => BUILDINGS.rail?.name || 'Ray', isRailDone = (t) => t === railNm() + ' tamamlandı' || t === tr('{0} tamamlandı', railNm());
    on('notify', (p) => { if (isRailDone(p.text) || p.text === ATTACK_TEXT || p.text === tr(ATTACK_TEXT)) return; this.toast(p.text, p.type || 'info', p.x, p.z); });
    this._trainsSeen = new Set(); this._unloadT = -99;
    on('trainArrive', (p) => {
      const trn = p.e; if (!trn || trn.owner !== this._me() || this._trainsSeen.has(trn.id)) return;
      this._trainsSeen.add(trn.id); this.toast(ico('u-train') + tr(' Demir yolu bağlandı!'), 'good', trn.x, trn.z); this.cardSig = null; this.selSig = null;
    });
    on('board', (p) => { if (p.transport?.owner === this._me()) { this.cardSig = null; this.selSig = null; } });
    on('garrison', (p) => {
      if (p.unit && Array.isArray(this.app.selection) && this.app.selection.includes(p.unit.id)) this.app.select(this.app.selection.filter(id => id !== p.unit.id));
      if (p.building?.owner === this._me()) { this.cardSig = null; this.selSig = null; }
    });
    on('ungarrison', (p) => { if (p.building?.owner === this._me()) { this.cardSig = null; this.selSig = null; } });
    on('unload', (p) => {
      if (p.transport?.owner === this._me()) { this.cardSig = null; this.selSig = null; }
      const t = p.transport; if (!t || t.owner !== this._me() || game.time - this._unloadT < 3) return;
      this._unloadT = game.time; this.toast(`${ico('x-unload')} ${tr('{0} birim karaya çıktı', (p.units || []).length || '')}`.replace('  ', ' '), 'info', t.x, t.z);
    });
    on('trained', (p) => { if (p.e?.owner === this._me()) this.toast(`${UNITS[p.e.type]?.icon || ''} ${tr('{0} hazır', tr(UNITS[p.e.type]?.name) || p.e.type)}`, 'info', p.e.x, p.e.z); });
    on('researched', (p) => { if (p.owner === this._me()) { const t = typeof p.tech === 'string' ? TECHS[p.tech] : p.tech; this.toast(`${t?.icon || ico('x-tech')} ${tr('Araştırma tamamlandı: {0}', tr(t?.name) || p.tech)}`, 'good'); this.cardSig = null; } });
    on('buildComplete', (p) => { if (p.e?.owner === this._me()) { this.cardSig = null; this.selSig = null; if (p.e.type !== 'rail') this.toast(`${BUILDINGS[p.e.type]?.icon || ico('b-house')} ${tr('{0} tamamlandı', tr(BUILDINGS[p.e.type]?.name) || p.e.type)}`, 'good', p.e.x, p.e.z); } });
    on('questDone', (p) => {
      const q = p.quest || {}; this.questDoneAt.set(q.id, performance.now()); this.questSig = null;
      this.toast(`✔ ${tr('Görev tamamlandı: {0}', tr(q.title || ''))}${q.reward ? ' (' + this._rewardText(q.reward) + ')' : ''}`, 'good');
    });
    on('underAttack', (p) => {
      this.pings.push({ x: p.x, z: p.z, t: performance.now(), big: true });
      if (game.time - this.lastAttackToast > 8) { this.lastAttackToast = game.time; this._attackAlert(p.x, p.z); }
    });
    on('ageUp', (p) => {
      if (p.owner === this._me()) { if (!p.dev) this.showAgeUp(p.age); }   // (developer mode switches skip the cinematic; game.js emits the single notify toast for allies/rivals)
      this.cardSig = null;
    });
    this._leftBannered = new Set();
    on('playerDefeated', (p) => {
      const id = p.id;
      if (id == null) return;
      const nm = this._pname(id);
      const kind = p.surrendered ? 'surrendered' : p.left ? 'left' : 'defeated';
      if (kind === 'left' && this._leftBannered.has(nm)) return;
      this.showPlayerBanner(nm, kind, PLAYER_COLORS[id] ?? null);
    });
    on('gameOver', (p) => this.showGameOver(!!p.won));
    on('tribute', (p) => {
      const me = this._me(), t = `${p.amount} ${RES_ICON[p.res] || ''} ${RES_NAME[p.res] || p.res}`;
      if (p.to === me) this.toast(`${ico('x-ally')} ${tr('{0} sana {1} gönderdi', esc(this._pname(p.from)), t)}`, 'good');
      else if (p.from === me) this.toast(`${ico('x-ally')} ${tr('{0} oyuncusuna {1} gönderildi', esc(this._pname(p.to)), t)}`, 'info');
      if (this._tribOpen && this.modalEl.querySelector('.tribute')) safe(() => this._renderTribute());
    });
    on('townBell', (p) => {
      if (p.owner !== this._me()) return;
      safe(() => this.app.audio?.play?.('questBell'));
      if (this.bellBtn) this.bellBtn.classList.toggle('on', !!p.active);
      this.toast(p.active ? tr('Şehir zili çaldı: köylüler Şehir Merkezi\'ne sığınıyor') : tr('Köylüler işlerine geri dönüyor'), p.active ? 'warn' : 'good');
      this.cardSig = null;
    });
    const isSpec = !!(game.players && game.players[this._me()] && game.players[this._me()].spectator);
    this.hudEl.classList.toggle('spectator-hud', isSpec);
    if (this.homeBtn) this.homeBtn.style.display = isSpec ? 'none' : '';
    if (this.techBtn) this.techBtn.style.display = isSpec ? 'none' : '';
    if (this.flareBtn) this.flareBtn.style.display = isSpec ? 'none' : '';
    if (this.tribBtn) this.tribBtn.style.display = !isSpec && this._allies().length ? '' : 'none';
    const mp = !!this.app.net;
    // (owner 2026-11-30) the menu button stays in multiplayer and spectating too: Esc was the only way to the menu there
    if (this.pauseBtn) this.pauseBtn.style.display = '';
    if (this.saveBtn) { this.saveBtn.style.display = isSpec ? 'none' : ''; this.saveBtn.title = mp ? tr('Maçı kaydet: herkes aynı anda kaydeder (Çok Oyunculu → Kayıtlı Maça Devam Et)') : this.saveBtn.title; }
    if (this.chatBtn) this.chatBtn.style.display = mp ? '' : 'none';
    if (isSpec) this.toast(tr('👁 İzleme modu: tüm harita görünür.'), 'info');
    // tutorial mode: the guide's panel and highlights; no saving there (main.js saveGame)
    if (this.tut) { safe(() => this.tut.destroy()); this.tut = null; }
    if (game.cfg?.tutorial && game.quests?.tutorial) {
      this.tut = safe(() => new TutorialUI(this, game), null);
      if (this.tut && this.saveBtn) this.saveBtn.style.display = 'none';
    }
    this._clearNetBanner();
    this._clearPlayerBanner();
    this.scoreSig = null;
    if (this.mode !== 'hud') this.showHUD();
  }
  // Under attack (owner 2026-11-14: nobody noticed it): red edge flash + a banner that says what and where (click /
  // Space: go there) + a big minimap ping. The sim throttles 'underAttack' to once per 10 s; the alarm is in audio.js.
  _attackAlert(x, z) {
    const g = this.game, me = this._me();
    let what = null, best = 9;
    for (const e of g.entities.values()) {   // (once per 10 s at most)
      if (e.owner !== me || e.dead) continue;
      const d = Math.hypot(e.x - x, e.z - z) - (e.kind === 'building' ? (e.size || 1) / 2 : 0);
      if (d < best) { best = d; what = e; }
    }
    const nm = what ? stripIcons(this._def(what)?.name || '') : '';
    const tc = safe(() => g.buildingsOf(me).find((b) => b.type === 'towncenter' && b.done), null);
    let where = '';
    if (tc && tc !== what) {
      const dx = x - tc.x, dz = z - tc.z, d = Math.hypot(dx, dz);
      where = d < 12 ? tr('Şehir Merkezi yakınında') : tr("Şehir Merkezi'nin {0} ({1} kare)", DIR_TR[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8], Math.round(d));
    }
    if (!this.attackEl) {
      this.attackEl = el('div', 'attackbanner hidden');
      this.attackEl.onclick = () => { const a = this.attackEl._at; if (a) { this._click(); this.app.focus?.(a.x, a.z); } };
      this.flashEl = el('div', 'attackflash');
      this.hudEl.append(this.flashEl, this.attackEl);
    }
    const b = this.attackEl;
    b._at = { x, z };
    b.innerHTML = `<b>${ico('x-atk')} ${tr('Saldırı altındasın!')}</b><span>${esc([nm, where].filter(Boolean).join(' · ') || tr('Mini haritadaki kırmızı işarete bak.'))}</span><small>${tr('Tıkla ya da Boşluk: oraya git')}</small>`;
    b.classList.remove('hidden', 'show'); void b.offsetWidth; b.classList.add('show');
    // (no red screen-edge flash any more, 2026-11-17: "make it plainer" - the banner, the minimap ping and one horn)
    clearTimeout(this._attackT);
    this._attackT = setTimeout(() => { b.classList.remove('show'); b.classList.add('hidden'); this.flashEl.classList.remove('on'); }, ATTACK_MS);
  }

  // Fullscreen (Fullscreen API, with the webkit prefix for Safari)
  _buildFullscreenBtn(top) {
    const d = document, r = d.documentElement;
    const can = !!(d.fullscreenEnabled || d.webkitFullscreenEnabled || r.requestFullscreen || r.webkitRequestFullscreen);
    const fsEl = () => d.fullscreenElement || d.webkitFullscreenElement || null;
    const b = el('button', 'tbtn fsbtn', ico('x-fullscreen'));
    if (!can) b.style.display = 'none';
    const fail = () => this.hint('fs', tr('Tam ekran açılamadı.'), 'warn', 3);
    b.onclick = () => {
      this._click();
      this._hideTip();
      try {
        if (fsEl()) { const ex = d.exitFullscreen || d.webkitExitFullscreen; if (ex) { const p = ex.call(d); if (p && p.catch) p.catch(() => {}); } }
        else if (r.requestFullscreen) { const p = r.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(fail); }
        else if (r.webkitRequestFullscreen) r.webkitRequestFullscreen();
      } catch (err) { fail(); }
    };
    // (owner 2026-11-24) Esc in fullscreen should only deselect in-game: Keyboard Lock (Chromium) keeps Esc for the page;
    // the button, F11 and holding Esc still leave fullscreen. Other browsers: no lock, Esc exits as before.
    const kb = navigator.keyboard;
    const lockEsc = (on) => { try { if (!kb || !kb.lock) return; if (on) { const p = kb.lock(['Escape']); if (p && p.catch) p.catch(() => {}); } else kb.unlock(); } catch (err) { /* unsupported */ } };
    const sync = () => { const on = !!fsEl(); lockEsc(on); b.innerHTML = ico(on ? 'x-fullscreen-exit' : 'x-fullscreen'); b.classList.toggle('on', on); };
    d.addEventListener('fullscreenchange', sync); d.addEventListener('webkitfullscreenchange', sync);
    this._tip(b, () => (fsEl() ? { name: tr('Tam Ekrandan Çık'), desc: tr('Pencere görünümüne dön. Esc tuşunu basılı tutmak da çıkarır.') } : { name: tr('Tam Ekran'), desc: tr('Oyunu tam ekranda oyna. Çıkmak için tekrar tıkla ya da Esc tuşunu basılı tut.') }));
    top.append(b); this.fsBtn = b;
    return b;
  }

  _rewardText(rw) { return RES_LIST.filter((r) => rw[r]).map((r) => `${RES_ICON[r]}+${rw[r]}`).join(' '); }

  // pruned (main.js frame): the selection lost its dead units and nothing else. In a fight with a big army selected
  // that happens several times a second, and each time the whole selection panel (up to 200 tiles) and the 15
  // command buttons were built again: now the dead units' tiles are taken out and the buttons stay (_pruneSel,
  // _cardKeep). What is on screen afterwards is what a rebuild gives (test/sel-prune-test.mjs).
  onSelectionChanged(ids, pruned = false) {
    this.sel = (ids || []).slice();
    this.page = 'root';
    this.cardSig = null; this.selSig = null;
    this.tipEl.classList.add('hidden');
    this._pruned = !!pruned;
    try { if (this.mode === 'hud' && this.game) { this._refreshSel(); this._refreshCard(); } }
    finally { this._pruned = false; }
  }

  setPlacement(type, opts) {
    if (!type) {
      this.placeEl.classList.add('hidden');
      this.cardSig = null;
      if (this.mode === 'hud' && this.game) safe(() => this._refreshCard());
      return;
    }
    const b = BUILDINGS[type]; if (!b) return;
    const turn = !NO_ROTATE.has(type) && !['wall', 'gate', 'rail'].includes(type);   // (R turns it, src/input.js)
    if (opts && opts.move) {
      this.placeEl.innerHTML = `<span>${b.icon || ico('x-fullscreen')} ${tr('<b>{0}</b> taşı', esc(tr(b.name)))}</span><span class="place-desc" style="color:var(--dim)">${type === 'dock' ? tr('Kıyıya taşı: bir kısmı suda olmalı · Sol tık: taşı') : tr('Sol tık: yeni konuma taşı')}${turn ? tr(' · R: döndür') : ''}${tr(' · Sağ tık / Esc: iptal')}</span><button type="button" class="mbtn small place-cancel">${tr('İptal')}</button>`;
    } else {
      this.placeEl.innerHTML = `<span>${b.icon || ico('x-build')} ${tr('<b>{0}</b> yerleştir', esc(tr(b.name)))}</span><span class="tooltip-inline tc" style="display:flex;gap:8px">${this._costHtml(b.cost)}</span><span class="place-desc" style="color:var(--dim)">${type === 'wall' ? tr('Basılı tutup sürükle: sur hattı · Bırak: yerleştir') : type === 'gate' ? tr('Bitmiş bir sur parçasına tıkla: kapı olur') : type === 'dock' ? tr('Kıyıya yerleştir: bir kısmı suda olmalı · Sol tık: yerleştir') : tr('Sol tık: yerleştir · Shift+tık: birden çok, köylüler sırayla yapar')}${turn ? tr(' · R: döndür') : ''}${tr(' · Sağ tık / Esc: iptal')}</span><button type="button" class="mbtn small place-cancel">${tr('İptal')}</button>`;
    }
    const cancelBtn = this.placeEl.querySelector('.place-cancel');
    if (cancelBtn) cancelBtn.onclick = (e) => { e.stopPropagation(); this._click(); this.app.input?.cancelPlacement(); };
    this.placeEl.classList.remove('hidden');
    this.cardSig = null;
    if (this.mode === 'hud' && this.game) safe(() => this._refreshCard());
  }

  // ------------------------------------------------------------------ toasts
  toast(text, type = 'info', x, z) {
    if (!text) return;
    // dedupe: the same message (ignoring leading icons / a trailing reward) within 1.5 s shows once
    const now = performance.now(), key = String(text).replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    this._recentToasts = (this._recentToasts || []).filter((r) => now - r.t < 1500);
    if (this._recentToasts.some((r) => r.key === key)) return;
    this._recentToasts.push({ key, t: now });
    if (this.app.net && /kaydedildi|Senkron bozuldu|ayrıldı|düştü|koptu|saved|out of sync|left the game|host left|dropped|connection lost/i.test(text)) this._chatSys(String(text));   // system line in the chat feed
    this.toastLog.unshift({ text: String(text), type, x, z, at: this.game ? (this.game.time || 0) : 0 });
    if (this.toastLog.length > 40) this.toastLog.length = 40;
    if (this.toastLogEl && !this.toastLogEl.classList.contains('hidden')) this._renderToastLog();
    const t = el('div', 'toast ' + type, keepIcons(esc(text)));
    if (x != null && z != null) t.onclick = () => this.app.focus?.(x, z);
    this.toastsEl.prepend(t);
    while (this.toastsEl.children.length > 6) this.toastsEl.lastChild.remove();
    setTimeout(() => t.classList.add('out'), 8500);
    setTimeout(() => t.remove(), 9000);
  }
  _toggleToastLog(open) {
    if (!this.toastLogEl) return;
    const show = open == null ? this.toastLogEl.classList.contains('hidden') : !!open;
    this.toastLogEl.classList.toggle('hidden', !show);
    if (this.logBtn) this.logBtn.classList.toggle('on', show);
    if (show) this._renderToastLog();
  }
  _renderToastLog() {
    if (!this.toastLogEl) return;
    this.toastLogEl.innerHTML = '';
    const head = el('div', 'tl-head', `<span>${tr('Bildirimler')}</span>`);
    const x = el('button', 'tl-x', '✕'); x.type = 'button'; x.title = tr('Kapat');
    x.onclick = () => { this._click(); this._toggleToastLog(false); };
    head.append(x);
    const list = el('div', 'tl-list');
    if (!this.toastLog.length) {
      list.append(el('div', 'tl-empty', tr('Henüz bildirim yok.')));
    } else {
      for (const it of this.toastLog) {
        const row = el('div', 'tl-row ' + (it.type || 'info') + (it.x != null && it.z != null ? ' jump' : ''), `<small class="tl-t">${fmtTime(it.at)}</small><span>${keepIcons(esc(it.text))}</span>`);
        if (it.x != null && it.z != null) { row.title = tr('Oraya git'); row.onclick = () => { this._click(); this.app.focus?.(it.x, it.z); }; }
        list.append(row);
      }
    }
    this.toastLogEl.append(head, list);
  }

  // Rate limited toast: the same key is shown at most once per `gap` seconds.
  hint(key, text, type = 'warn', gap = 6, x, z) {
    const now = performance.now(), last = this.hintAt[key];
    if (last !== undefined && now - last < gap * 1000) return false;
    this.hintAt[key] = now;
    this.toast(text, type, x, z);
    return true;
  }

  // Income per minute from players[this._me()].stats.gathered over the last 30 s of game time.
  _refreshRates(g, p) {
    const ga = p.stats?.gathered; if (!ga) return;
    const t = g.time || 0, S = this.rateSamples;
    if (S.length && t < S[S.length - 1].t) S.length = 0;
    if (S.length && t - S[S.length - 1].t < 1) return;
    S.push({ t, food: ga.food || 0, wood: ga.wood || 0, stone: ga.stone || 0, gold: ga.gold || 0 });
    while (S.length > 2 && t - S[1].t >= 30) S.shift();
    const a = S[0], span = t - a.t;
    for (const r of RES_LIST) {
      const n = this.resEls[r]._rate || this.resEls[r].querySelector('.rate'); if (!n) continue;
      const v = span >= 3 ? Math.round(((ga[r] || 0) - a[r]) / span * 60) : 0;
      const s = v > 0 ? '+' + v : '';
      if (n.textContent !== s) n.textContent = s;
    }
  }

  // Idle villager button, population / orphan foundation hints, objective line. Runs about once a second.
  _refreshSlow(g, p) {
    const now = performance.now();
    if (now - this.slowT < 900) return;
    this.slowT = now;
    const units = safe(() => g.unitsOf(this._me()), []) || [], blds = safe(() => g.buildingsOf(this._me()), []) || [];
    let idle = 0; const building = new Set();
    for (const u of units) {
      if (u.dead || u.type !== 'villager') continue;
      if (u.state === 'idle' && !u.sheltered && !u.aboard && !u.garrisoned) idle++;
      if (u.order && u.order.type === 'build') building.add(u.order.targetId);
      if (u.state === 'build' && u.order && u.order.targetId != null) building.add(u.order.targetId);
    }
    const ib = this._idleBEl || this.idleEl.querySelector('b'); if (ib.textContent !== String(idle)) ib.textContent = idle;
    // (players 2026-11-22) how many workers gather each resource (villagers and fishing boats; one walking a load home counts too)
    const wk = { food: 0, wood: 0, stone: 0, gold: 0 };
    for (const u of units) {
      if (u.dead || (u.type !== 'villager' && u.type !== 'fishboat')) continue;
      let o = u.order; if (o && o.type === 'return') o = o.resume;
      if (o && (o.type === 'gather' || o.type === 'fish') && wk[o.res] !== undefined) wk[o.res]++;
      else if (u.type === 'fishboat' && o && o.type === 'fish') wk.food++;
    }
    for (const r of RES_LIST) {
      const n = this.resEls[r]._wk || this.resEls[r].querySelector('.wk'); if (!n) continue;
      const h = wk[r] ? ico('u-villager') + wk[r] : '';
      if (n._h !== h) { n._h = h; n.innerHTML = h; }
    }
    this.idleEl.classList.toggle('hidden', idle === 0);
    this.idleEl.classList.toggle('has', idle > 0);
    if (this.bellBtn) this.bellBtn.classList.toggle('on', !!p.bell);
    const demo = !!this.app.demo;
    if (!demo && !g.over) {
      // record rivals as soon as they are actually spotted (not only if visible at the instant Stats is opened)
      const me = this._me(), met = this._met && this._met.g === g ? this._met : (this._met = { g, s: new Set() });
      const need = (g.players || []).some((pl) => pl && !pl.spectator && pl.id !== me && !this._ally(me, pl.id) && !met.s.has(pl.id));
      if (need) {
        for (const pl of g.players || []) if (pl && pl.defeated && pl.id !== me && !pl.spectator) met.s.add(pl.id);
        for (const e of g.entities.values()) {
          if (e.dead || !(e.owner >= 0) || e.owner === me || met.s.has(e.owner) || this._ally(me, e.owner)) continue;
          if (!(e.known && this._fogged(e)) && safe(() => g.isEntityVisible(e), false)) met.s.add(e.owner);
        }
      }
    }
    // hints
    if (!demo && !g.over) {
      if (p.pop >= p.popCap && p.popCap > 0) this.hint('popcap', ico('x-pop') + tr(' Nüfus sınırına ulaştın (1000)'), 'warn', 60);
      const seen = new Set();
      for (const b of blds) {
        if (b.dead || b.done || b.type === 'wall' || b.type === 'gate') continue;
        seen.add(b.id);
        if (building.has(b.id)) { this.orphanSince.delete(b.id); continue; }
        const t0 = this.orphanSince.get(b.id);
        if (t0 === undefined) { this.orphanSince.set(b.id, now); continue; }
        if (now - t0 > 6000) this.hint('orphan', `${ico('x-build')} ${tr('{0} temelinde işçi yok — köylü seçip temele sağ tıkla', tr(BUILDINGS[b.type]?.name) || tr('İnşaat'))}`, 'warn', 30, b.x, b.z);
      }
      for (const id of this.orphanSince.keys()) if (!seen.has(id)) this.orphanSince.delete(id);
    }
    // objective line (tutorial: the chapter's objective)
    if (this.tut && !demo) {
      if (!this.stepsEl.classList.contains('hidden')) { this.stepsEl.classList.add('hidden'); this._clearDirty = true; }
      this.tut.objective(this.objEl); return;
    }
    const next = AGES[p.age + 1];
    if (demo || !next) {
      if (!this.objEl.classList.contains('hidden')) { this.objEl.classList.add('hidden'); this._clearDirty = true; }
      if (!this.stepsEl.classList.contains('hidden')) { this.stepsEl.classList.add('hidden'); this._clearDirty = true; }
      return;
    }
    if (this.objEl.classList.contains('hidden')) { this.objEl.classList.remove('hidden'); this._clearDirty = true; }
    const has = (t) => blds.some((b) => b.type === t && !b.dead);
    const ga = p.stats?.gathered || {};
    // (players 2026-11-22: it asked for a farm in the Stone Age, the farm opens in the Bronze Age) a step that names a
    // building shows only once that building is open in the player's age
    const steps = [
      [tr('Yiyecek ve odun topla'), (ga.food || 0) + (ga.wood || 0) >= 150],
      [tr('Ağıl kur'), has('pasture'), 'pasture'],
      [tr('Kışla kur'), has('barracks'), 'barracks'],
      [tr("{0}'ne geç", tr(next.name)), false],
    ].filter((s) => !s[2] || (BUILDINGS[s[2]]?.age | 0) <= (p.age | 0));
    if (p.age > 0) steps.length = 0;
    let cur = steps.findIndex((s) => !s[1]);
    if (p.age === 0 && cur === steps.length - 1 && (g.time || 0) > 600) steps.length = 0;
    const types = new Set();
    for (const b of blds) if (b.done && !b.dead && !['house', 'wall', 'gate', 'towncenter'].includes(b.type)) types.add(b.type);
    let aging = null;
    for (const b of blds) { const q = b.queue?.[0]; if (q && q.kind === 'age') { aging = q; break; } }
    const parts = [], miss = [];
    for (const r in next.cost) {
      const need = next.cost[r], have = Math.floor(p.res[r] || 0);
      parts.push(Math.min(1, have / need));
      if (have < need) miss.push(`${RES_ICON[r] || r} ${need - have}`);
    }
    if (next.reqBuildings > 0) {
      parts.push(Math.min(1, types.size / next.reqBuildings));
      if (types.size < next.reqBuildings) miss.push(`${ico('x-buildings')} ${tr('{0} farklı bina türü', next.reqBuildings - types.size)}`);
    }
    // named buildings the next age needs, and the minimum stay in this age (game.ageMissingTypes / ageWait)
    const needT = (next.reqTypes || []).filter((t) => !blds.some((b) => b.type === t && b.done && !b.dead));
    if (next.reqTypes) parts.push(1 - needT.length / next.reqTypes.length);
    for (const t of needT) miss.push(`${ico('x-buildings')} ${BUILDINGS[t] ? tr(BUILDINGS[t].name) : t}`);
    const wait = g.ageWait ? g.ageWait(p.id) : 0;
    if (wait > 0) miss.push(`⏳ ${Math.floor(wait / 60)}:${String(Math.floor(wait % 60)).padStart(2, '0')}`);
    const frac = aging ? this._qprog(aging) : (parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 1);
    // the cost as chips (red: not enough yet) and the building types count
    let cost = this._costHtml(next.cost);
    if (next.reqBuildings > 0) cost += `<span class="${types.size < next.reqBuildings ? 'no' : ''}" data-r="bld">${ico('x-buildings')} ${Math.min(types.size, next.reqBuildings)}/${next.reqBuildings}</span>`;
    const hasTc = blds.some((b) => b.type === 'towncenter' && b.done && !b.dead);
    const mtxt = aging ? tr('Çağ atlanıyor…') : miss.length ? tr('Eksik: ') + miss.join(' · ') : !hasTc ? tr('Çağ atlamak için bir Şehir Merkezi gerekli') : tr('Hazır! Sağdaki düğmeyle çağ atla');
    const sig = steps.map((s) => (s[1] ? 1 : 0)).join('') + '|' + p.age + '|' + mtxt + '|' + cost;
    const ob = this._objBarEl || this.objEl.querySelector('.obar i'), ow = (frac * 100).toFixed(1) + '%';
    if (this._objBarW !== ow) { this._objBarW = ow; ob.style.width = ow; }
    if (sig === this.objSig) return;
    this.objSig = sig; this._clearDirty = true;
    this.objEl.querySelector('.osteps').innerHTML = '';
    this.stepsEl.innerHTML = steps.map((s, i) => `<span class="${s[1] ? 'done' : i === cur ? 'cur' : ''}">${s[1] ? '✔ ' : ''}${esc(s[0])}</span>`).join('<em>→</em>');
    this.stepsEl.classList.toggle('hidden', !steps.length);
    this.objEl.querySelector('.ot').textContent = tr(next.name);
    const acost = this.objEl.querySelector('.acost'); acost.innerHTML = cost;
    // (player 2026-11-23: "the materials in the age bar have no names") each chip names itself on hover / tap
    for (const ch of acost.querySelectorAll('[data-r]')) this._chipTip(ch, ch.dataset.r);
    /* (owner 2026-11-22) no 'Eksik: …' line: the cost chips show what is short and the age button's tooltip lists the rest */
    const om = this.objEl.querySelector('.om'); om.innerHTML = ''; om.classList.remove('ready'); void mtxt;
    // what is missing besides resources (building types, named buildings, the minimum stay) for the age button's tooltip
    const resIc = Object.values(RES_ICON);
    this._ageMiss = miss.filter((m) => !resIc.some((ic) => m.startsWith(ic))).map((m) => stripIcons(m).trim()).filter(Boolean).join(' · ');
  }

  // the age-up button of the next age box: the town center's own age-up action (same check / run as the card button)
  _ageSpec() {
    const g = this.game, me = this._me(), p = g?.players?.[me], na = p && AGES[p.age + 1];
    if (!na) return { icon: ico('x-ageup'), name: tr('Son çağdasın'), check: () => ({ ok: false, reason: tr('Zaten son çağdasın') }), run: () => false };
    const tcs = () => (safe(() => g.buildingsOf(me), []) || []).filter((b) => b.type === 'towncenter' && b.done && !b.dead);
    const sb = (g.cfg?.sandbox ? 2 : 1) * (g.eco ? g.eco() : 1);
    return {
      icon: ico('x-ageup'), name: tr('Çağ Atla: ') + tr(na.name), cost: na.cost, time: na.time * QUEUE_TIME_MUL / sb / (g.cfg?.tutorial ? 4 : 1),
      desc: ((na.unlockText || []).map((x) => tr(x)).join(' · ') || tr('Sonraki çağa geç.')) + tr(' (Şehir Merkezi\'nde başlar.)'),
      extraHtml: this._ageBldHtml(p, na),
      check: () => {
        if (!tcs().length) return { ok: false, reason: tr('Şehir Merkezi yok') };
        const r = safe(() => g.canAgeUp(me), { ok: false, reason: '' }) || { ok: false };
        return { ok: !!r.ok, reason: !r.ok && this._ageMiss ? tr('Gerekli: ') + this._ageMiss : r.reason };
      },
      run: () => tcs().some((b) => safe(() => g.ageUp(b.id), false)),
    };
  }
  // ready / aging / not yet: the look of the age-up button (about 8 times a second, so a click shows at once)
  _refreshAgeBtn(g, p) {
    const b = this.ageBtn; if (!b || this.objEl.classList.contains('hidden')) return;
    const aging = (safe(() => g.buildingsOf(this._me()), []) || []).some((x) => x.queue?.[0]?.kind === 'age');
    const ok = !aging && !!AGES[p.age + 1] && !!(safe(() => this._ageSpec().check(), null) || {}).ok;
    b.classList.toggle('ready', ok); b.classList.toggle('aging', aging); b.classList.toggle('off', !ok && !aging);
  }

  // ------------------------------------------------------------------ update loop
  // shortcut bar: 9 slots. Empty slot: click = put the selection there. Filled slot: click = select, double
  // click = select + go there, Ctrl+click = replace with the selection, right click = empty it.
  _refreshGroups() {
    const inp = this.app.input; if (!inp || !this.grpEl) return;
    const sel = this.app.selection || [];
    const slots = [];
    for (let n = 1; n <= 9; n++) {
      const ids = inp.groupIds(n);
      const by = new Map();
      for (const id of ids) { const x = this.game.getEntity(id); if (x) by.set(x.type, (by.get(x.type) || 0) + 1); }
      let top = null, best = 0; for (const [t, c] of by) if (c > best) { best = c; top = t; }
      const active = ids.length > 0 && ids.length === sel.length && ids.every((id) => sel.includes(id));
      slots.push({ n, count: ids.length, top, kinds: by.size, active });
    }
    this._grpState = slots;
    // the 9 buttons are made once (a rebuilt button would lose its double click); only their content changes
    if (!this._grpBtns || !this._grpBtns[0].isConnected) {
      this.grpEl.innerHTML = '';
      this._grpBtns = [];
      for (let i = 0; i < 9; i++) {
        const b = el('button', 'grp');
        const cur = () => this._grpState[i];
        b.onclick = (ev) => {
          const s = cur(); this._click();
          if (!s.count || ev.ctrlKey) { if (!inp.setGroup(s.n)) this.toast(tr('Önce birlik ya da bina seç, sonra buraya tıkla.'), 'info'); }
          else inp.recallGroup(s.n, false);
          this._refreshGroups();
        };
        b.ondblclick = () => { const s = cur(); if (s.count) inp.recallGroup(s.n, true); };
        b.oncontextmenu = (ev) => { ev.preventDefault(); const s = cur(); if (s.count) { this._click(); inp.clearGroup(s.n); this._refreshGroups(); } };
        this._tip(b, () => {
          const s = cur(), d = UNITS[s.top] || BUILDINGS[s.top];
          return s.count
            ? { name: tr('Grup ') + s.n + ' · ' + s.count + ' ' + (s.kinds > 1 ? tr('seçili') : (tr(d?.name) || '')), desc: tr('Tıkla: seç · Çift tıkla: oraya git · Ctrl+tık: seçimle değiştir · Sağ tık: boşalt. Kısayol: ') + s.n + ' (Ctrl+' + s.n + ' kaydeder)' }
            : { name: tr('Boş grup ') + s.n, desc: tr('Birlik ya da bina seç, sonra buraya tıkla (ya da Ctrl+') + s.n + '). Sonra ' + s.n + tr(' tuşu ile hep geri seçersin.') };
        });
        this.grpEl.append(b); this._grpBtns.push(b);
      }
    }
    slots.forEach((s, i) => {
      const b = this._grpBtns[i], d = UNITS[s.top] || BUILDINGS[s.top];
      const html = `<i>${s.n}</i>` + (s.count ? `<span class="gic">${d?.icon || ico('x-unknown')}</span><b>${s.count}</b>` : '<span class="gplus">+</span>');
      if (b._h !== html) { b._h = html; b.innerHTML = html; }
      const cls = 'grp' + (s.count ? ' on' : '') + (s.active ? ' act' : '');
      if (b.className !== cls) b.className = cls;
    });
  }

  // developer mode panel: jump between ages (only in a dev game)
  _devPanel() {
    const g = this.game, on = !!(g && g.cfg && g.cfg.dev && this.mode === 'hud');
    if (!on) { if (this.devEl && !this.devEl.classList.contains('hidden')) { this.devEl.classList.add('hidden'); this._clearDirty = true; } return; }
    if (!this.devEl) {
      this.devEl = el('div', 'devpanel', tr('<b>Geliştirici</b>'));
      for (let i = 0; i < AGES.length; i++) {
        const b = el('button', '', tr(AGES[i].name).split(' ')[0]); b.dataset.age = i;
        b.onclick = () => { this._click(); safe(() => this.game.devSetAge(i)); };
        this.devEl.append(b);
      }
      (this.hudTop || this.hudEl).append(this.devEl);
      this._clearDirty = true;
    }
    if (this.devEl.classList.contains('hidden')) { this.devEl.classList.remove('hidden'); this._clearDirty = true; }
    const age = g.players[this._me()]?.age | 0;
    this.devEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.age === age));
  }
  // the quests / scoreboard (top-left) and the toasts (top-right) start below the top block wherever it reaches over them
  _clearTop() {
    if (!this.hudTop || !this.topPanel) return;
    const tb = this.topPanel.getBoundingClientRect(), all = this.hudTop.getBoundingClientRect(), vw = window.innerWidth || 0;
    if (!tb.width) return;
    const z = this.uiZ || 1;   // (page px -> the zoomed .hud's own px)
    const q = tb.left < 266 * z ? Math.ceil(tb.bottom / z + 8) : 56, t = all.right > vw - 326 * z ? Math.ceil(all.bottom / z + 8) : 60;
    // the chat dock (left edge) ends above the bottom-left block, whose height changes with the next age box
    const bl = this.blEl?.getBoundingClientRect(), vh = window.innerHeight || 0;
    const b = bl && bl.height ? Math.ceil((vh - bl.top) / z + 10) : 262;
    const sig = q + ',' + t + ',' + b;
    if (sig === this._clearSig) return;
    this._clearSig = sig;
    this.hudEl.style.setProperty('--quests-top', q + 'px'); this.hudEl.style.setProperty('--toasts-top', t + 'px'); this.hudEl.style.setProperty('--bl-top', b + 'px');
    this._chatPosDirty = true;
    safe(() => this._chatTick());   // the chat dock starts below the quests: follow them at once
  }
  update(dt) {
    this.frames++; this.fpsT += dt;
    if (dt > (this.worstDt || 0)) this.worstDt = dt;
    if (this.fpsT >= 0.5) {
      this._devPanel();
      if (this._clearDirty) { this._clearDirty = false; this._clearTop(); }
      // multiplayer: the worst peer's round trip next to the FPS (is a hitch the network or the screen?)
      const ni = this.app.net && typeof this.app.net.netInfo === 'function' ? safe(() => this.app.net.netInfo(), null) : null;
      let more = '';
      if (this.fpsMore) {   // clicked: frame cost details (CPU time per frame, render resolution, triangles drawn)
        const R = this.app.renderer, rr = R && R.renderer;
        const cpu = this.app.cpuMs || 0, gpu = this.app.gpuMs;
        if (rr) more = ' · ' + tr('Ekran {0} FPS', Math.round(this.frames / this.fpsT)) + ' · CPU ' + cpu.toFixed(1) + ' ms' + (gpu != null ? ' · GPU ' + gpu.toFixed(1) + ' ms' : '') + ' · ' + rr.getPixelRatio().toFixed(2) + 'x ' +
          Math.round(R._w * rr.getPixelRatio()) + '×' + Math.round(R._h * rr.getPixelRatio()) + ' · ' + Math.round(rr.info.render.triangles / 1000) + tr('k üçgen · {0} çizim', rr.info.render.calls);
      }
      let netTxt = '';
      if (ni) {
        if (ni.ping != null) netTxt += ' · Ping ' + ni.ping + ' ms';
        if (ni.delay != null && this.fpsMore) netTxt += ' · ' + tr('Gecikme {0} ms', ni.delay) + (ni.srvPing != null ? ' (' + tr('Sunucu {0} ms', ni.srvPing) + ')' : '');
        if (ni.kind === 'poll') netTxt += ' · ⚠ HTTP';
        else if (ni.kind && this.fpsMore) netTxt += ' · ' + String(ni.kind).toUpperCase();
      }
      // (owner 2026-12-11: the label shows the game's own frame rate, not the monitor's refresh cap) frames the machine
      // could draw per second from this frame's CPU and GPU time; the shown rate (vsync) is in the detail view
      // (owner 2026-12-12: "oyunlarda nasıl yapıyorlarsa öyle") a plain FPS counter like in games: the frames really
      // drawn in the last half second. The browser always syncs to the screen (vsync), so a 60 Hz screen tops out at 60.
      const shown = this.frames / this.fpsT, worst = (this.worstDt || 0) * 1000;
      this.fpsEl.textContent = Math.round(shown) + ' FPS' + netTxt + more + (this.fpsMore ? ' · ' + tr('en uzun kare {0} ms', Math.round(worst)) : '');
      this.frames = 0; this.fpsT = 0; this.worstDt = 0;
    }
    if (this.mode !== 'hud' || !this.game) return;
    if (this.tut) safe(() => this.tut.frame(dt));
    this.acc += dt; this.mmAcc += dt;
    if (this.acc >= 0.125) {
      this.acc = 0;
      safe(() => this._refreshTop());
      safe(() => this._refreshSel());
      safe(() => this._refreshCard());
      safe(() => this._refreshGroups());
      safe(() => this._tipKeep());
      if (this.tut) safe(() => this.tut.tick());
      if (this.techTiles && (this.techT = (this.techT || 0) + 1) % 2 === 0) safe(() => this._refreshTech());
      const paused = this.gameMenuVisible();
      safe(() => this._refreshScore());
      safe(() => this._chatTick());
      if (paused && this.pauseInfoEl) { const mt = this.game.cfg?.mapType; this.pauseInfoEl.textContent = (mt && MAP_TYPE_TR[mt] ? tr('Harita: ') + MAP_TYPE_TR[mt] : '') + (this.app.renderer?.climate ? tr(' · İklim: ') + tr(this.app.renderer.climate.name) : ''); }
      safe(() => this._syncPauseMenu());
      if (this.game.over && !this.gameOverShown) this.showGameOver(!!this.game.over.won);
    }
    if (this.mmAcc >= 0.1) { this.mmAcc = 0; safe(() => this._drawMinimap()); }
  }

  _qprog(q) {
    if (!q || !q.total) return 0;
    let d = this.qdir.get(q);
    if (!d) { d = { t0: q.t, up: q.t <= q.total / 2 }; this.qdir.set(q, d); }
    else if (q.t > d.t0 + 1e-6) d.up = true; else if (q.t < d.t0 - 1e-6) d.up = false;
    const f = d.up ? q.t / q.total : 1 - q.t / q.total;
    return Math.max(0, Math.min(1, f));
  }

  _refreshPeace(g) {
    if (!this.peaceEl) return;
    const pr = typeof g.peaceRemaining === 'function' ? g.peaceRemaining() : 0;
    if (pr > 0) {
      const pt = tr('Barış ') + fmtTime(Math.ceil(pr));
      if (this._peaceTxt !== pt) { this._peaceTxt = pt; this.peaceEl.textContent = pt; }
      if (this.peaceEl.classList.contains('hidden')) this.peaceEl.classList.remove('hidden');
    } else if (!this.peaceEl.classList.contains('hidden')) {
      this.peaceEl.classList.add('hidden');
      this._peaceTxt = '';
    }
  }

  _refreshTop() {
    const g = this.game, p = g.players[this._me()]; if (!p) return;
    this._refreshPeace(g);
    if (p.spectator) {
      const an = tr('👁 İzleme Modu');
      const n = this._ageNameEl || this.ageEl.querySelector('.n'); if (n.textContent !== an) n.textContent = an;
      if (this._ageBarW !== '0%') { this._ageBarW = '0%'; (this._ageBarEl || this.ageEl.querySelector('i')).style.width = '0%'; }
      const ct = fmtTime(g.time || 0);
      if (this._clockTxt !== ct) { this._clockTxt = ct; this.clockEl.textContent = ct; }
      if (!this.objEl.classList.contains('hidden')) { this.objEl.classList.add('hidden'); this._clearDirty = true; }
      if (!this.stepsEl.classList.contains('hidden')) { this.stepsEl.classList.add('hidden'); this._clearDirty = true; }
      if (this.idleEl && !this.idleEl.classList.contains('hidden')) this.idleEl.classList.add('hidden');
      return;
    }
    for (const r of RES_LIST) {
      const v = Math.floor(p.res[r] || 0), d = this.resEls[r];
      if (this.lastRes[r] !== v) {
        (d._b || d.querySelector('b')).textContent = v;
        /* (owner 2026-11-22: the rows 'göz kırpıyor') no flash when a resource comes in: the number moving is enough */
        this.lastRes[r] = v;
      }
    }
    const ps = `${p.pop | 0}/${p.popCap | 0}`;
    if (this.lastPop !== ps) { this.lastPop = ps; (this._popBEl || this.popEl.querySelector('b')).textContent = ps; this.popEl.classList.toggle('capped', p.pop >= p.popCap); }
    if (this._ageCls !== p.age) {
      const had = this._ageCls != null;
      for (const n of [this.hudEl, this.tipEl]) { for (let i = 0; i < AGES.length; i++) n.classList.remove('age-' + i); n.classList.add('age-' + (p.age | 0)); }
      this._ageCls = p.age;
      if (had) { const tbEl = this.hudEl.querySelector('.topbar'); if (tbEl) { tbEl.classList.remove('ageflash'); void tbEl.offsetWidth; tbEl.classList.add('ageflash'); } }
    }
    const an = tr(AGES[p.age]?.name) || '';
    const n = this._ageNameEl || this.ageEl.querySelector('.n'); if (n.textContent !== an) n.textContent = an;
    let prog = 0;
    for (const b of safe(() => g.buildingsOf(this._me()), [])) { const q = b.queue?.[0]; if (q && q.kind === 'age') { prog = this._qprog(q); break; } }
    const aw = (prog * 100).toFixed(1) + '%';
    if (this._ageBarW !== aw) { this._ageBarW = aw; (this._ageBarEl || this.ageEl.querySelector('i')).style.width = aw; }
    const ct = fmtTime(g.time || 0);
    if (this._clockTxt !== ct) { this._clockTxt = ct; this.clockEl.textContent = ct; }
    safe(() => this._refreshAgeBtn(g, p));
    safe(() => this._refreshRates(g, p));
    safe(() => this._refreshSlow(g, p));
  }

  // ------------------------------------------------------------------ selection panel
  _ents() {
    const g = this.game, out = [];
    for (const id of this.sel) { const e = safe(() => g.getEntity(id), null); if (e && !e.dead) out.push(e); }
    return out;
  }
  _def(e) {
    if (e.kind === 'unit') return UNITS[e.type] || { name: e.type, icon: ico('x-unknown') };
    if (e.kind === 'building') return BUILDINGS[e.type] || { name: e.type, icon: ico('b-house') };
    return NATURE[e.type] || { name: e.type, icon: ico('x-unknown') };
  }
  _refreshSel() {
    const ents = this._ents();
    const qSig = (x) => x.kind === 'unit'
      ? ((x.queue?.map((q) => (q.type || '') + ':' + (q.targetId ?? '') + ':' + (q.x != null ? (q.x | 0) : '') + ',' + (q.z != null ? (q.z | 0) : '')).join(';') ?? '') + (x.cargo?.length ? '|c:' + x.cargo.join(',') : ''))
      : (x.queue?.map((q) => q.kind + q.id).join(';') ?? '') + (x.done ? 'd' : 'u');
    const sig = ents.map((e) => e.id).join(',') + '|' + (ents.length === 1 ? qSig(ents[0]) : ents.map((x) => (x.kind === 'building' ? qSig(x) : '')).join(','));
    if (sig !== this.selSig) { this.selSig = sig; if (!(this._pruned && this._pruneSel(ents))) this._buildSel(ents); }
    if (!ents.length) return;
    if (ents.length === 1) {
      const e = ents[0], fog = e.kind === 'building' && this._fogged(e), f = fog ? 1 : Math.max(0, Math.min(1, e.kind === 'resource' ? (e.amount / (e.maxAmount || 1)) : e.hp / (e.maxHp || 1)));
      const bar = this._selBar;
      if (bar) {
        const w = f * 100 + '%', cls = 'hpbar' + (fog ? ' fog' : e.kind !== 'resource' && f < 0.3 ? ' low' : e.kind !== 'resource' && f < 0.6 ? ' mid' : '');
        if (bar._w !== w) { bar._w = w; bar.firstChild.style.width = w; }
        if (bar.className !== cls) bar.className = cls;
      }
      const ht = this._selHt;
      // stone and gold mines never run out (src/sim/game.js): no misleading "350 / 350"
      const endless = e.kind === 'resource' && (e.type === 'stone' || e.type === 'gold');
      if (ht) {
        const txt = fog ? tr('Sisin içinde') : endless ? `∞ ${tr('Sınırsız {0}', RES_NAME[NATURE[e.type]?.res] || '')}` : e.kind === 'resource' ? `${Math.ceil(e.amount)} / ${Math.ceil(e.maxAmount || e.amount)} ${RES_NAME[NATURE[e.type]?.res] || ''}` : tr('{0} / {1} can', Math.ceil(e.hp), Math.ceil(e.maxHp));
        if (ht.textContent !== txt) ht.textContent = txt;
      }
      const st = this._selStats;
      if (st) { const h = this._statsHtml(e); if (st._h !== h) { st._h = h; st.innerHTML = h; } }
      const qs = this._selQs;
      if (qs) for (let i = 0; i < qs.length; i++) { const bar2 = qs[i], q = e.queue?.[i], w = (i === 0 && q ? this._qprog(q) * 100 : 0) + '%'; if (bar2._w !== w) { bar2._w = w; bar2.style.width = w; } }
    } else {
      const bars = this._selMu;
      if (bars) for (let i = 0; i < bars.length; i++) { const b = bars[i], e = ents[i]; if (!e) continue; const trf = `scaleX(${Math.max(0, e.hp / (e.maxHp || 1))})`; if (b._tr !== trf) { b._tr = trf; b.style.transform = trf; } }
      const qb = this._selQb;
      if (qb) { // multi-building: progress of the nearest completion
        let best = 0; for (const e of ents) { const q = e.queue?.[0]; if (q) best = Math.max(best, this._qprog(q)); }
        const w = (best * 100).toFixed(1) + '%';
        if (qb._w !== w) { qb._w = w; qb.firstChild.style.width = w; }
        const t = this._selQbT, tx = '%' + Math.floor(best * 100);
        if (t && t.textContent !== tx) t.textContent = tx;
      }
    }
  }
  _statsHtml(e) {
    const d = this._def(e), s = [];
    if (e.kind === 'unit') {
      s.push(`<span>${ico('x-atk')} <b>${d.atk ?? 0}</b></span>`, `<span>${ico('x-armor')} <b>${d.armor ?? 0}</b></span>`);
      if (d.range) s.push(`<span>${ico('x-range')} <b>${effectiveRange('unit', e.type, this.game?.players?.[e.owner])}</b></span>`);
      if (e.type === 'healer') { const hp = this.game?.players?.[e.owner], st = healerStats(hp ? hp.age : 0); s.push(`<span>${tr('İyileştirme: <b>{0} can/sn · {1}{2} kare</b>', healerRate(hp), st.one ? tr('tek birlik, ') : '', st.r)}</span>`); const hb = healerBolt(hp ? hp.age : 0); if (hb) s.push(`<span>${hb.spl ? tr('Büyü oku: <b>{0} hasar · {1} kare menzil · {2} kare alan</b>', hb.atk, hb.r, hb.spl) : tr('Büyü oku: <b>{0} hasar · {1} kare menzil</b>', hb.atk, hb.r)}</span>`); }
      s.push(`<span>${ico('x-speed')} <b>${d.speed ?? '-'}</b></span>`);
      if (e.type === 'transport' || Array.isArray(e.cargo)) s.push(`<span>${ico('u-transport')} <b>${(e.cargo || []).length}/10</b></span>`);
      if (e.carry && e.carry.amount > 0) s.push(`<span>${RES_ICON[e.carry.type] || ico('x-cargo')} <b>${Math.floor(e.carry.amount)}</b></span>`);
      s.push(`<span>${tr('Durum')}: <b>${STATE_TR[e.state] || e.state || '-'}</b></span>`);
    } else if (e.kind === 'building' && this._fogged(e)) {
      if (d.popCap) s.push(`<span>${ico('x-pop')} <b>+${d.popCap}</b></span>`);
      s.push(tr('<span style="color:var(--dim)">Ne olup bittiğini görmek için oraya git.</span>'));
    } else if (e.kind === 'building') {
      if (!e.done) s.push(`<span>${tr('İnşaat: <b>%{0}</b>', Math.floor((e.progress || 0) * 100))}</span>`);
      if (d.atk) {
        // what it really hits for (the same formula as Game._updateBuilding: research + age)
        const op = this.game?.players?.[e.owner], m = op?.mods || {};
        const atk = d.atk + (m.towerAtk || 0) + (op?.age | 0) * (e.type === 'tower' ? TOWER_AGE_ATK : 1);
        s.push(`<span>${ico('x-atk')} <b>${atk}</b></span>`, `<span>${ico('x-range')} <b>${effectiveRange('building', e.type, op)}</b></span>`);
      }
      if (d.popCap) s.push(`<span>${ico('x-pop')} <b>+${d.popCap}</b></span>`);
      if (e.done && SHELTER_CAP[e.type]) s.push(`<span>${ico('u-villager')} <b>${(e.garrison || []).length}/${SHELTER_CAP[e.type]}</b></span>`);
      if (e.type === 'farm' && e.farm && Array.isArray(e.farm.plots)) s.push(`<span>Ekili parsel: <b>${e.farm.plots.filter((q) => q.s > 0).length}/8</b></span>`, `<span>Olgun: <b>${e.farm.plots.filter((q) => q.s === 5).length}</b></span>`);
      else if (e.type === 'farm' && e.farm) s.push(`<span>${tr('Tarla:')} <b>${[tr('Boş'), tr('Sürülü'), tr('Ekili'), tr('Büyüyor'), tr('Olgun'), tr('Hasat')][e.farm.stage] || '-'}</b></span>`);
      if (e.done) s.push(...safe(() => this._extraStats(e), []));
      if (e.queue?.length) s.push(`<span>Kuyruk: <b>${e.queue.length}</b></span>`);
    } else if (e.kind === 'resource' && (e.type === 'stone' || e.type === 'gold') && this.game?.mineLoad) {
      // (owner 2026-11-20) at most MINE_CAP villagers on one deposit
      const n = safe(() => this.game.mineLoad(this.game._depOf(e), this._me()), 0);
      s.push(`<span>${ico('u-villager')} ${tr('<b>{0}/{1}</b> işçin bu maden öbeğinde', n, MINE_CAP)}</span>`);
    } else if (e.kind === 'resource' && (e.type === 'deer' || e.type === 'wolf' || e.type === 'bear')) {
      const status = e.live ? tr('Vahşi') : e.alive ? tr('Avlanabilir') : tr('Avlandı');
      s.push(`<span>${RES_ICON.food} <b>${Math.ceil(e.amount)}</b> ${RES_NAME.food}</span>`, `<span>${tr('Durum')}: <b>${status}</b></span>`);
    }
    return s.join('');
  }
  // new-content lines for the selection panel (pasture, farm workers, station, dock)
  _extraStats(e) {
    const g = this.game, out = [];
    if (!g?.entities) return out;
    const units = Array.isArray(g.units) ? g.units : [...g.entities.values()];
    // assigned: villagers whose work order is this building (also the ones still walking there); working: the ones
    // the sim counted on it this tick (Game._updateBuilding, b.wk). Only the working ones make food.
    const assigned = () => {
      let c = 0;
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.kind === 'unit' && !u.dead && u.owner === e.owner && u.order && u.order.type === 'gather' && u.order.targetId === e.id) c++;
      }
      return c;
    };
    const workers = (cap) => { const a = Math.min(cap, assigned()), n = Math.min(a, e.wk | 0); return { n, way: a - n }; };
    const way = (k) => k > 0 ? ` · <b>${k}</b> yolda` : '';
    // (players 2026-11-22: "how much food a minute do the pasture and the farm give") the sim's own rates, see
    // Game._farmGather / _pasGather and the pasture's idle flock in _updateBuilding
    const mods = g.players?.[e.owner]?.mods || {};
    if (e.type === 'farm') {
      const { n, way: k } = workers(8), per = Math.round(FARM_RATE_UI * FARM_RIPE_SHARE * (1 + (mods.farm || 0)) * 60);
      out.push(`<span>${ico('u-villager')} ${tr('<b>{0}/8</b> işçi', n)}${way(k)}</span>`, `<span>${RES_ICON.food} ${tr('<b>~{0}</b>/dk · işçi başına ~{1}/dk', per * n, per)}</span>`);
    }
    if (e.type === 'pasture') {
      const { n, way: k } = workers(6), sh = e.pasture?.sheep ?? 3, pm = mods.pasture || 0;
      const idle = PASTURE_IDLE_RATE * sh * (1 + pm * 0.5) * 60;
      let herd = 0; for (let i = 0; i < n; i++) herd += PASTURE_HERD_C[i] * 0.5 * (sh / 5) * (1 + pm) * 60;
      out.push(`<span>${ico('b-pasture')} ${tr('<b>{0}</b> koyun · <b>{1}/6</b> işçi', sh, n)}${way(k)}</span>`, `<span>${RES_ICON.food} ${tr('<b>~{0}</b>/dk', Math.round(idle + herd))}${n ? tr(' · işçisiz ~{0}/dk', Math.round(idle)) : ''}</span>`);
    }
    if (e.type === 'dock') {
      let fb = 0;
      for (let i = 0; i < units.length; i++) { const u = units[i]; if (u.kind === 'unit' && !u.dead && u.owner === e.owner && u.type === 'fishboat') fb++; }
      out.push(`<span>${ico('u-fishboat')} <b>${fb}</b> ${tr('balıkçı teknesi')}</span>`);
    }
    return out;
  }
  _unitTaskLabel(o) {
    if (!o) return '';
    const t = o.targetId != null ? safe(() => this.game?.getEntity(o.targetId), null) : null;
    if (o.type === 'build') {
      const nm = t && BUILDINGS[t.type] ? tr(BUILDINGS[t.type].name) : tr('Bina');
      return t && t.done ? tr('Onar: {0}', nm) : tr('İnşa et: {0}', nm);
    }
    if (o.type === 'repair') return tr('Onar: {0}', t && UNITS[t.type] ? tr(UNITS[t.type].name) : tr('Kuşatma'));
    if (o.type === 'gather') {
      if (o.res === 'wood') return tr('Odun topla');
      if (o.res === 'stone') return tr('Taş topla');
      if (o.res === 'gold') return tr('Altın topla');
      return tr('Yiyecek topla');
    }
    if (o.type === 'return') return tr('Kaynak teslim et');
    if (o.type === 'move') return tr('Yürü');
    if (o.type === 'attack') return tr('Saldır');
    if (o.type === 'garrison') return tr('Sığın');
    return String(o.type || '');
  }
  _buildSel(ents) {
    const p = this.selEl;
    const prevScroll = p.querySelector('.multi')?.scrollTop || 0;
    const prevGrpScroll = p.querySelector('.mgrp')?.scrollTop || 0;
    p.innerHTML = '';
    this._selBar = this._selHt = this._selStats = this._selQs = this._selMu = this._selQb = this._selQbT = null;
    this._selIds = this._selRow = this._selChips = this._selGrid = this._selTiles = null;
    p.classList.toggle('empty', !ents.length);
    if (!ents.length) return;
    if (ents.length === 1) {
      const e = ents[0], d = this._def(e);
      const owner = e.owner === this._me() ? '' : e.owner >= 0 && this._ally(this._me(), e.owner) ? `<small class="allytag" style="color:${pHex(e.owner)}">${tr('Müttefik: {0}', esc(this._pname(e.owner)))}</small>` : e.owner >= 0 ? `<small style="color:${pHex(e.owner)}">${tr('Düşman')}${this.game?.mp ? ': ' + esc(this._pname(e.owner)) : ''}</small>` : tr('<small>Doğa</small>');
      const sub = e.kind === 'unit' ? CLS_TR[d.cls] || '' : e.kind === 'building' ? tr('Bina') : tr('Kaynak');
      const port = el('div', 'portrait', d.icon || ico('x-unknown'));
      if (d.desc) this._tip(port, () => ({ name: tr(d.name), desc: tr(d.desc) }));
      p.append(port);
      const info = el('div', 'selinfo', `<div class="selname">${esc(tr(d.name))}<small>${sub}</small>${owner}</div><div class="hpbar"><i></i></div><div class="hptxt"></div><div class="stats"></div><div class="seldesc${e.kind === 'building' && tr(d.desc) ? ' bfx' : ''}">${esc(tr(d.desc) || '')}</div>`);
      if (e.kind === 'building' && e.owner === this._me() && e.queue?.length) {
        const q = el('div', 'queue');
        const runs = [];
        for (let i = 0; i < e.queue.length; i++) {
          const it = e.queue[i], prev = runs[runs.length - 1];
          if (prev && prev.kind === it.kind && prev.id === it.id) { prev.count++; prev.lastIdx = i; }
          else runs.push({ kind: it.kind, id: it.id, firstIdx: i, lastIdx: i, count: 1 });
        }
        const minPromote = e.queue[0] && e.queue[0].kind === 'age' ? 2 : 1;
        runs.slice(0, 8).forEach((run) => {
          const canPromote = run.firstIdx >= minPromote;
          const qd = run.kind === 'unit' ? UNITS[run.id] : run.kind === 'tech' ? TECHS[run.id] : { icon: ico('c-ageup'), name: tr('Çağ Atlama') };
          const b = el('div', 'qi', `${qd?.icon || ico('x-unknown')}${run.count > 1 ? `<b class="qcnt">${run.count}</b>` : ''}<i></i>`);
          const label = (run.count > 1 ? `${run.count} × ` : '') + (tr(qd?.name) || run.id);
          const promote = () => {
            if (!canPromote) return;
            const ok = safe(() => this.game.cmdQueueFront(e.id, run.firstIdx, run.id), false);
            if (ok) this._click(); else this._error();
            this.selSig = null; this.cardSig = null; this._hideTip();
          };
          this._tip(b, () => {
            const qDesc = qd?.desc ? tr(qd.desc) + ' — ' : '';
            return {
              name: label,
              desc: qDesc + (canPromote
                ? tr('İptal etmek için tıkla (Shift: 5 iptal). Öne almak için sağ tık / orta tık.')
                : tr('İptal etmek için tıkla (iade edilir). Shift: 5 tanesini iptal et.')),
            };
          });
          b.oncontextmenu = (ev) => { ev.preventDefault(); if (canPromote) promote(); };
          b.onauxclick = (ev) => { if (ev.button === 1) { ev.preventDefault(); if (canPromote) promote(); } };
          b.onclick = (ev) => {
            if ((ev.ctrlKey || ev.metaKey) && canPromote) { promote(); return; }
            // Shift: up to 5 entries of the same kind, from the back of the queue (so the earlier indices stay valid);
            // each one is its own cancelQueue call (a lockstep command in multiplayer)
            let idx = [run.lastIdx];
            if (ev.shiftKey) {
              idx = [];
              for (let j = e.queue.length - 1; j >= 0 && idx.length < 5; j--) { const q2 = e.queue[j]; if (q2 && q2.kind === run.kind && q2.id === run.id) idx.push(j); }
            }
            let ok = false;
            for (const j of idx) if (safe(() => this.game.cancelQueue(e.id, j, run.id), false)) ok = true;
            if (ok) this._click(); else this._error();
            this.selSig = null; this.cardSig = null; this._hideTip();
          };
          q.append(b);
        });
        if (runs.length > 8) q.append(el('div', 'qi qmore', `+${runs.slice(8).reduce((n, r) => n + r.count, 0)}`));   // (the rest of a long queue)
        info.append(q);
      } else if (e.kind === 'unit' && e.type === 'villager' && e.owner === this._me() && e.queue?.length) {
        const list = el('div', 'vq-list');
        e.queue.slice(0, 6).forEach((ord, idx) => {
          const ordKey = unitOrderKey(ord);
          const row = el('div', 'vq-row');
          row.append(el('span', 'vq-txt', `${idx + 1}. ${this._unitTaskLabel(ord)}`));
          if (idx > 0 && !isOpenOrder(ord)) {
            const up = el('button', 'vq-btn', '↑'); up.type = 'button'; up.title = tr('Öne al');
            up.onclick = () => {
              if (safe(() => this.game.cmdUnitQueue(e.id, 'front', idx, ordKey), false)) this._click(); else this._error();
              this.selSig = null;
            };
            row.append(up);
          }
          const del = el('button', 'vq-btn vq-del', '✕'); del.type = 'button'; del.title = tr('Sıradan çıkar');
          del.onclick = () => {
            if (safe(() => this.game.cmdUnitQueue(e.id, 'cancel', idx, ordKey), false)) this._click(); else this._error();
            this.selSig = null;
          };
          row.append(del);
          list.append(row);
        });
        if (e.queue.length > 6) list.append(el('div', 'vq-more', `+${e.queue.length - 6}`));
        info.append(list);
      } else if (e.kind === 'unit' && (e.type === 'transport' || Array.isArray(e.cargo)) && (e.owner === this._me() || this._ally(this._me(), e.owner))) {
        const cargo = (e.cargo || []).map((id) => safe(() => this.game.getEntity(id), null)).filter((u) => u && !u.dead);
        if (cargo.length) {
          const list = el('div', 'cargo-list');
          for (const u of cargo) {
            const ud = this._def(u);
            const frac = Math.max(0, Math.min(1, u.hp / (u.maxHp || 1)));
            const tile = el('div', 'mu cargo-u', `${ud.icon || ico('x-unknown')}<i style="transform:scaleX(${frac.toFixed(3)})"></i>`);
            this._tip(tile, () => ({ name: tr(ud.name), desc: tr('{0} / {1} can · Geminin içinde', Math.ceil(u.hp), Math.ceil(u.maxHp)) }));
            list.append(tile);
          }
          info.append(list);
        }
      }
      p.append(info);
      this._selBar = p.querySelector('.hpbar');
      this._selHt = p.querySelector('.hptxt');
      this._selStats = p.querySelector('.stats');
      this._selQs = p.querySelectorAll('.qi i');
    } else {
      let host = p;
      if (ents.every((x) => x.kind === 'building')) {
        // several buildings: "N × name" (same type) or "N bina seçili" (mixed) + combined queue summary
        const same = ents.every((x) => x.type === ents[0].type), d0 = this._def(ents[0]);
        const cnt = {}; let tot = 0;
        for (const x of ents) for (const q of x.queue || []) { const k = q.kind === 'unit' ? q.id : q.kind === 'tech' ? 't:' + q.id : 'age'; cnt[k] = (cnt[k] || 0) + 1; tot++; }
        const parts = Object.keys(cnt).map((k) => { const qd = k === 'age' ? { icon: ico('c-ageup') } : k.startsWith('t:') ? TECHS[k.slice(2)] : UNITS[k]; return `<span>${qd?.icon || '❔'} <b>${cnt[k]}</b></span>`; });
        host = el('div', 'selinfo', `<div class="selname">${same ? `${ents.length} × ${esc(tr(d0.name))}` : tr('{0} bina seçili', ents.length)}</div>` +
          (same && tot ? `<div class="stats">${tr('Kuyruk:')} ${parts.join(' ')} <span class="mbq">· ${tr('sıradaki:')} <b>%0</b></span></div><div class="hpbar mbqbar"><i></i></div>` : ''));
        p.append(host);
      } else {
        // (players 2026-11-22: "how many archers / spearmen do I have", "select only the riders") one chip per type
        // with its count: click = only that type, Shift+click = drop that type, Ctrl+click = that type on the whole screen
        host = el('div', 'selinfo msel');
        const by = new Map(); for (const x of ents) by.set(x.type, (by.get(x.type) || 0) + 1);
        const row = el('div', 'mgrp', `<b>${ents.length} birim</b>`);
        row.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
        this._selRow = row; this._selChips = [];
        for (const [t, n] of [...by].sort((a, b) => b[1] - a[1])) {
          const d = this._def({ kind: ents.find((x) => x.type === t).kind, type: t });
          const c = el('button', 'mg', `${d.icon || ico('x-unknown')}<b>×${n}</b>`);
          const chip = { t, n, node: c }; this._selChips.push(chip);   // (n changes when units of the type die: _pruneSel)
          this._tip(c, () => ({ name: `${chip.n} × ${tr(d.name)}`, desc: tr('Tıkla: yalnızca bunları seç. Shift + tık: seçimden çıkar. Ctrl + tık: ekrandaki bütün {0} birimlerini seç.', tr(d.name)) }));
          c.onclick = (ev) => {
            this._click(); this._hideTip();
            const cur = this.app.selection || this.sel, typeOf = (id) => safe(() => this.game.getEntity(id)?.type, null);
            if (ev.shiftKey) { this.app.select?.(cur.filter((id) => typeOf(id) !== t)); return; }
            if (ev.ctrlKey || ev.metaKey) {
              const me = this._me(), R = this.app.renderer;
              const on = (safe(() => R.unitsInRect(0, 0, window.innerWidth, window.innerHeight), []) || []).filter((id) => { const u = safe(() => this.game.getEntity(id), null); return u && !u.dead && u.owner === me && u.type === t; });
              if (on.length) { this.app.select?.(on); return; }
            }
            this.app.select?.(cur.filter((id) => typeOf(id) === t));
          };
          row.append(c);
        }
        host.append(row);
        p.append(host);
        if (prevGrpScroll) row.scrollTop = prevGrpScroll;
      }
      const grid = el('div', 'multi');
      grid.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
      const tiles = [];
      ents.slice(0, SEL_TILES).forEach((e) => { const m = this._muTile(e); tiles.push(m); grid.append(m); });   // (a 500-unit box selection would rebuild 500 cards per refresh)
      host.append(grid);
      if (prevScroll) grid.scrollTop = prevScroll;
      this._selMu = p.querySelectorAll('.mu i');
      this._selQb = p.querySelector('.mbqbar');
      this._selQbT = p.querySelector('.mbq b');
      if (this._selRow) { this._selIds = ents.map((e) => e.id); this._selGrid = grid; this._selTiles = tiles; }   // (the layout _pruneSel can update)
    }
  }
  // one unit / building tile of a multi-selection
  _muTile(e) {
    const d = this._def(e);
    const m = el('div', 'mu', `${d.icon || ico('x-unknown')}<i></i>`);
    m._id = e.id; m._type = e.type;
    this._tip(m, () => ({ name: tr(d.name), desc: tr('Tıkla: yalnızca bunu seç. Shift + tık ya da sağ tık: seçimden çıkar.') }));
    const drop = () => { this._click(); this._hideTip(); this.app.select?.((this.app.selection || this.sel).filter((id) => id !== e.id)); };
    m.onclick = (ev) => { if (ev.shiftKey) { drop(); return; } this._click(); this.app.select?.([e.id]); };
    m.oncontextmenu = (ev) => { ev.preventDefault(); drop(); };
    return m;
  }
  // The multi-selection panel after some of its units died: their tiles go, the counts follow, the tiles that did
  // not fit (more than SEL_TILES selected) move up. Exactly what _buildSel(ents) would put there.
  // -> false: not that case (another layout, a changed order or type): the caller builds the panel
  _pruneSel(ents) {
    const old = this._selIds, row = this._selRow, chips = this._selChips, grid = this._selGrid, tiles = this._selTiles;
    if (!old || !row || !chips || !grid || !tiles || !grid.isConnected) return false;
    if (ents.length < 2 || ents.length >= old.length || ents.every((x) => x.kind === 'building')) return false;
    // the new list is the old one without some entries, in the old order
    const gone = new Set();
    { let j = 0; for (let i = 0; i < old.length; i++) { if (j < ents.length && ents[j].id === old[i]) j++; else gone.add(old[i]); } if (j !== ents.length) return false; }
    const keep = tiles.filter((m) => !gone.has(m._id));
    for (let i = 0; i < keep.length; i++) if (keep[i]._id !== ents[i].id || keep[i]._type !== ents[i].type) return false;
    const by = new Map(); for (const x of ents) by.set(x.type, (by.get(x.type) || 0) + 1);
    const chipOf = new Map(); for (const c of chips) chipOf.set(c.t, c);
    const order = [...by].sort((a, b) => b[1] - a[1]);
    for (const [t] of order) if (!chipOf.has(t)) return false;
    // ---- nothing was touched up to here ----
    const head = row.firstChild, txt = `${ents.length} birim`;
    if (head.textContent !== txt) head.textContent = txt;
    const next = order.map(([t, n]) => { const c = chipOf.get(t); if (c.n !== n) { c.n = n; c.node.lastChild.textContent = '×' + n; } return c; });
    for (const c of chips) if (!by.has(c.t)) c.node.remove();
    const left = chips.filter((c) => by.has(c.t));
    if (next.some((c, i) => c !== left[i])) for (const c of next) row.append(c.node);   // (a count overtook another: the order of a rebuild)
    this._selChips = next;
    for (const m of tiles) if (gone.has(m._id)) m.remove();
    for (let i = keep.length; i < ents.length && i < SEL_TILES; i++) { const m = this._muTile(ents[i]); keep.push(m); grid.append(m); }
    this._selTiles = keep; this._selIds = ents.map((e) => e.id);
    this._selMu = grid.querySelectorAll('.mu i');
    return true;
  }

  // ------------------------------------------------------------------ command card
  _refreshCard() {
    const g = this.game, p = g.players[this._me()], ents = this._ents();
    let sig = this.page + '|' + (this.app.input?.placing || '') + '|' + (p?.age ?? 0) + '|' + (p?.techs?.size ?? 0) + '|' + (p?.bell ? 1 : 0) + '|' + ents.length + '|';
    if (ents.length) {
      sig += ents.map((x) => x.id + ':' + x.type + (x.done ? 'd' : 'u') + (x.locked ? 'L' : '') + (x.queue ? x.queue.map((q) => q.kind + q.id).join(';') : '') + (x.form || '')).join(',');
    }
    if (sig !== this.cardSig) { this.cardSig = sig; this._renderCard(ents); if (this.tut) safe(() => this.tut.applyHl()); }
    for (const b of this.buttons) {
      if (!b) continue;
      const c = b.spec.check ? safe(b.spec.check, { ok: true }) : { ok: true };
      b.ok = !!c.ok;
      b.node.classList.toggle('off', !c.ok);
      b.node.classList.toggle('locked', !!c.locked);
      if (b.spec.active) b.node.classList.toggle('active', !!safe(b.spec.active, false));   // (the stance in use, owner 2026-11-15)
    }
  }
  _specs(ents) {
    const g = this.game, slots = new Array(15).fill(null);
    const put = (spec, slot) => { if (slot == null) slot = slots.indexOf(null); if (slot >= 0 && slot < 15) slots[slot] = spec; };
    // not reached yet by age: hidden until the player gets there, but its slot stays reserved (hotkeys do not move)
    const later = (age) => (age | 0) > (g.players[this._me()]?.age | 0);
    if (!g || !ents || !ents.length) return slots;
    const first = ents[0];
    if (first.owner !== this._me()) return slots;
    const p = g.players[this._me()], ids = ents.map((e) => e.id);
    const afford = (cost) => safe(() => g.canAfford(this._me(), cost), true);
    const sb = (g.cfg?.sandbox ? 2 : 1) * (g.eco ? g.eco() : 1); // sandbox: player 0 builds/trains/researches 2x faster (sim)
    const placing = !!this.app.input?.placing;
    const cancelPlace = {
      icon: ico('x-delete'), name: tr('Yerleştirmeyi İptal Et'),
      desc: tr('Bekleyen bina yerleştirmesini iptal eder (Esc / sağ tık).'),
      run: () => { this.app.cancelPlacement?.(); return true; },
    };
    const del = {
      icon: ico('x-delete'), name: tr('Sil'), desc: tr('Seçili birimleri / binayı yok et.'),
      run: () => this.confirmDelete(ids),
    };
    const cancelBuild = {
      icon: ico('x-delete'), name: tr('İnşaatı İptal Et'),
      desc: tr('İnşaatı iptal eder ve kalan kaynakları iade eder.'),
      run: () => this.confirmDelete(ids),
    };
    // buildings are deleted only via the Delete key so players do not click Sil by mistake (owner 2026-12-07)
    const delBld = {
      icon: ico('x-delete'), name: tr('Sil'), desc: tr('Binayı silmek için Delete tuşuna bas.'),
      run: () => {
        if (ents.length === 1 && safe(() => g.isLastTownCenter?.(ents[0]), false)) this.toast(tr('Son Şehir Merkezi silinemez'), 'warn');
        else this.toast(tr('Silmek için Delete tuşuna bas'), 'info');
        return false;
      },
    };
    if (ents.every((e) => e.kind === 'unit')) {
      const hasVil = ents.some((e) => e.type === 'villager');
      if (this.page !== 'root' && hasVil && BUILD_CATS[this.page]) {
        for (const bid of BUILD_CATS[this.page].list) {
          const b = BUILDINGS[bid]; if (!b) continue;
          if (later(b.age)) { put(false); continue; }
          put({
            icon: b.icon || ico('b-house'), name: tr(b.name), cost: b.cost, time: b.time * BUILD_TIME_MUL / sb, desc: BUILD_DESC[bid] || tr(b.desc),
            check: () => {
              if (!safe(() => g.isUnlocked(this._me(), 'building', bid), true)) return { ok: false, locked: true, reason: tr('Gerekli çağ: ') + (tr(AGES[b.age]?.name) || b.age) };
              if (!afford(b.cost)) return { ok: false, reason: tr('Yetersiz kaynak') };
              return { ok: true };
            },
            run: () => { this.app.startPlacement?.(bid); this.page = 'root'; return true; },
          });
        }
        put({ icon: ico('x-back'), name: tr('Geri'), desc: tr('Önceki menüye dön. (Sağ tık ya da Esc de döner.)'), run: () => { this.page = 'root'; return true; } }, 14);
        return slots;
      }
      if (hasVil) {
        for (const k of Object.keys(BUILD_CATS)) {
          const c = BUILD_CATS[k];
          if (!c.list.some((bid) => BUILDINGS[bid])) continue; // page whose buildings are not defined yet
          if (!c.list.some((bid) => BUILDINGS[bid] && !later(BUILDINGS[bid].age))) { put(false); continue; }   // (a later age's page)
          put({ icon: c.icon, name: tr('İnşa: ') + c.name, desc: c.desc, run: () => { this.page = k; return true; } });
        }
      }
      // stances for soldiers (owner 2026-11-15): aggressive / defensive / hold ground; the active one is marked
      const fighters = ents.filter((e) => e.kind === 'unit' && UNITS[e.type] && UNITS[e.type].cls !== 'civil' && UNITS[e.type].atk > 0);
      if (fighters.length) {
        const cur = (st) => fighters.every((e) => (e.stance || 'aggressive') === st);
        const ST = [
          ['aggressive', 'x-stance-aggr', tr('Saldırgan'), tr('Gördüğü düşmanı kovalar (varsayılan).')],
          ['defensive', 'x-stance-def', tr('Savunma'), tr('Yakına gelen düşmanla dövüşür, en fazla birkaç kare kovalar, sonra yerine döner.')],
          ['hold', 'x-stance-hold', tr('Mevzi Koru'), tr('Hiç yerinden ayrılmaz; yalnızca menziline gireni vurur. Duvar arkasındaki okçu ve mancınıklar için.')],
        ];
        ST.forEach(([st, em, nm, ds], i) => put({ icon: ico(em), name: nm, desc: ds + tr(' Seçili mod altın çerçeveyle gösterilir.'), active: () => cur(st), run: () => safe(() => g.cmdStance(fighters.map((e) => e.id), st), false) !== false }, 5 + i));
        // formation of the group on a move (players 2026-11-19): one button cycling line -> box -> V
        const FM = { line: [tr('Hat'), tr('Geniş ve sığ saf: yakın dövüşçüler önde, okçular arkada (varsayılan).')], box: [tr('Kare'), tr('Sıkı bir kare blok: her yöne karşı toplu durur.')], wedge: ['V', tr('Ok ucu gibi V dizilişi: öndeki birim yolu açar, diğerleri iki kanatta ilerler.')] };
        const fNow = () => { const n = { line: 0, box: 0, wedge: 0 }; for (const e of fighters) n[e.form || 'line']++; return Object.keys(n).sort((p, q) => n[q] - n[p])[0]; };
        const fIcon = (f) => ico('f-' + f);   // painted pictures of the three formations (assets/icons/img/f-*.webp)
        const f0 = fNow(), fNext = FORMATIONS[(FORMATIONS.indexOf(f0) + 1) % FORMATIONS.length];
        put({ icon: fIcon(f0), name: tr('Diziliş: ') + FM[f0][0], desc: FM[f0][1] + tr(' Tıklayınca sıradakine geçer (') + FM[fNext][0] + tr('). Bir sonraki hareket emrinde bu dizilişe girerler.'), run: () => safe(() => g.cmdFormation(fighters.map((e) => e.id), fNext), false) !== false }, slots[8] == null ? 8 : 9);
        // attack-move (K) and patrol (V): the order is given by the next left click on the ground
        put({ icon: ico('x-amove'), name: tr('Saldırarak Yürü'), desc: tr('Seçili askerler hedef noktaya yürür, yolda gördüğü düşman birim ve binalarla dövüşür, sonra yoluna devam eder: ardından haritada bir noktaya sol tıkla (Shift: sıraya ekle, Esc: iptal). Normal yürüyüş (sağ tık) düşmana aldırmadan gider.'), run: () => !!safe(() => this.app.input?.startGroundCmd?.('amove'), false) }, 9);
        put({ icon: ico('x-patrol'), name: tr('Devriye'), desc: tr('Seçili askerler bulundukları yerle hedef nokta arasında gidip gelir, yolda gördüğü düşmanla dövüşür. Başka bir emir verene kadar sürer: ardından haritada bir noktaya sol tıkla (Shift: sıraya ekle, Esc: iptal).'), run: () => !!safe(() => this.app.input?.startGroundCmd?.('patrol'), false) }, 13);
      }
      put({ icon: ico('x-stop'), name: tr('Dur'), desc: tr('Seçili birimler mevcut işini bırakır.'), run: () => safe(() => g.cmdStop(ids), false) !== false }, 10);
      put({ icon: ico('x-explore'), name: tr('Keşfet'), desc: tr('Seçili birimler haritada kendi kendine dolaşıp keşfedilmemiş bölgeleri açar. Başka bir emir verene kadar sürer.'), run: () => safe(() => g.cmdExplore(ids), false) !== false }, 11);
      const tp = ents.find((u) => u.type === 'transport');
      if (tp) {
        put({
          icon: ico('x-unload'), name: tr('İndir'), desc: tr('Nakliye gemisindeki birimleri en yakın kıyıya indirir. Başka bir kıyı için: gemi seçiliyken karaya sağ tıkla.'),
          check: () => ((tp.cargo || []).length ? { ok: true } : { ok: false, reason: tr('Gemi boş') }),
          run: () => !!safe(() => g.cmdUnload(tp.id, tp.x, tp.z) || this.app.input?.startUnload?.(tp.id), false),
        }, 12);
      }
      put(placing ? cancelPlace : del, 14);
      return slots;
    }
    if (first.kind !== 'building') return slots;
    // several own buildings: same type -> one shared card (train runs in EACH), mixed types -> no train buttons
    if (ents.length > 1 && !ents.every((x) => x.kind === 'building' && x.owner === this._me() && x.type === first.type)) {
      if (placing) put(cancelPlace, 14);
      else if (ents.every((x) => x.kind === 'building' && x.owner === this._me() && !x.done)) put(cancelBuild, 14);
      else put(delBld, 14);
      return slots;
    }
    const pool = ents.length > 1 ? ents.filter((x) => x.done) : [first];
    const e = pool[0] || first, bd = BUILDINGS[e.type] || {};
    const many = () => (this.app.input?.shift ? 5 : 1); // Shift+click / Shift+hotkey: 5 per building
    // (players 2026-11-22: "let us turn buildings") Döndür on slot 12 of one own building
    const turnBtn = () => {
      if (ents.length !== 1 || e.owner !== this._me()) return;
      if (!NO_ROTATE.has(e.type) && slots[12] == null) put({ icon: ico('c-rotate'), name: tr('Döndür'), desc: tr('Binayı çeyrek tur çevirir. Sadece görünüşü değişir. Yerleştirirken R tuşu da çevirir.'), run: () => safe(() => g.cmdRotateBuilding(this._me(), e.id), false) !== false }, 12);
    };
    if (!e.done) { turnBtn(); put(placing ? cancelPlace : cancelBuild, 14); return slots; }
    if (e.type === 'market' && this.page === 'barter') {
      // one row per resource given: food, wood, stone -> the other two (Shift: 5 times)
      for (const a of BARTER_RES) {
        for (const b of BARTER_RES) {
          if (a === b) continue;
          put({
            icon: `<span class="bart"><span class="b1">${CARD_RES[a]}</span><em>➜</em><span class="b2">${CARD_RES[b]}</span></span>`, lbl: tr('{0} al', RES_NAME[b]),
            name: `${RES_NAME[a]} ver, ${RES_NAME[b]} al`,
            get desc() { return tr('100 {0} karşılığında {1} {2} al. Shift: 5 kez (500).', RES_NAME[a], Math.floor(safe(() => g.tradeRate(a, b, p.id ?? 0), 0)), RES_NAME[b]); },
            check: () => ((p.res[a] || 0) >= 100 ? { ok: true } : { ok: false, reason: tr('Yetersiz ') + RES_NAME[a].toLowerCase() }),
            repeat: a,
            run: () => { let ok = false; for (let i = many(); i > 0; i--) if (safe(() => g.trade(this._me(), a, b), false)) ok = true; return ok; },
          });
        }
        put(false);   // (one row per resource given: two pairs, then gaps)
        put(false);
        put(false);
      }
      put({ icon: ico('x-back'), name: tr('Geri'), desc: tr('Pazar menüsüne dön. (Sağ tık ya da Esc de döner.)'), run: () => { this.page = 'root'; return true; } }, 14);
      return slots;
    }
    if (e.type === 'wall') {
      const gd = BUILDINGS.gate;
      const pick = pool.length === 1 ? e : (pool.find((b) => safe(() => g.canOpenGate(this._me(), b.id)?.ok, false)) || pool[Math.floor(pool.length / 2)] || e);
      put({
        icon: gd.icon || ico('b-gate'), name: tr('Kapı Aç'), cost: gd.cost,
        desc: tr('Bu sur parçasını ve iki yanını 3 kare genişliğinde bir kapıya çevirir, hemen açılır. Kapıdan yalnızca senin ve müttefiklerinin birlikleri geçer.'),
        check: () => { const c = safe(() => g.canOpenGate(this._me(), pick.id), { ok: true }); return c.ok ? { ok: true } : { ok: false, reason: c.reason }; },
        run: () => !!safe(() => g.cmdOpenGate(pick.id), false),
      }, 0);
    }
    if (e.type === 'gate') {
      const locked = !!e.locked;
      put({
        icon: ico('b-gate'), name: locked ? tr('Kapıyı Aç') : tr('Kapıyı Kilitle'),
        desc: locked
          ? tr('Kapı şu an kilitli. Tıklayınca açılır: senin ve müttefiklerinin birlikleri geçebilir, düşman geçemez.')
          : tr('Kapı şu an açık (sen ve müttefiklerin geçebilir). Tıklayınca kilitlenir: kimse geçemez.'),
        active: () => !!e.locked,
        run: () => !!safe(() => g.cmdOpenGate(e.id), false),
      }, 0);
    }
    for (const uid of bd.trains || []) {
      const u = UNITS[uid]; if (!u) continue;
      if (later(u.age)) { put(false); continue; }
      if ((u.reqTech && !p.techs?.has(u.reqTech)) || (u.upgradedBy && p.techs?.has(u.upgradedBy))) { put(false); continue; }   // (final-form lines: the upgraded unit replaces the old one)
      put({
        icon: u.icon || ico('x-unknown'), name: tr(u.name), cost: u.cost, time: u.time * QUEUE_TIME_MUL / (sb * (1 + (p.mods?.train || 0) + (e.type === 'factory' ? (p.mods?.factory || 0) : 0))),
        desc: (tr(u.desc) || '') + ` — ${ico('x-atk')}${u.atk} ${ico('x-armor')}${u.armor} ${ico('x-hp')}${u.hp}${u.range ? ' ' + ico('x-range') + effectiveRange('unit', uid, p) : ''} ${ico('x-pop')}${u.pop ?? 1}` + (pool.length > 1 ? tr(' · {0} binada aynı anda', pool.length) : '') + tr(' · Shift: 5 adet'),
        check: () => {
          if (!safe(() => g.isUnlocked(this._me(), 'unit', uid), true)) return { ok: false, locked: true, reason: tr('Gerekli çağ: ') + (tr(AGES[u.age]?.name) || u.age) };
          if (!afford(u.cost)) return { ok: false, reason: tr('Yetersiz kaynak') };
          if (p.pop + (u.pop ?? 1) > p.popCap) return { ok: false, reason: tr('Nüfus sınırı dolu (1000)') };
          return { ok: true };
        },
        run: () => {
          let ok = false;
          const load = (b) => ((b.queue || []).some((q) => q.kind === 'age') ? 1000 : 0) + (b.queue ? b.queue.length : 0);
          const ord = pool.length > 1 ? pool.slice().sort((a, b) => load(a) - load(b) || a.id - b.id) : pool;
          for (let i = many(); i > 0; i--) for (const b of ord) if (safe(() => g.train(b.id, uid), false)) ok = true;
          return ok;
        },
      });
    }
    const queuedTech = new Set();
    for (const b of safe(() => g.buildingsOf(this._me()), [])) for (const q of b.queue || []) if (q.kind === 'tech') queuedTech.add(q.id);
    const availTechs = [];
    for (const tid of bd.researches || []) {
      const t = TECHS[tid]; if (!t) continue;
      if (!p.techs?.has(tid) && !queuedTech.has(tid) && !later(t.age) && safe(() => g.isUnlocked(this._me(), 'tech', tid), true)) availTechs.push(tid);
    }
    const queueAllTechs = (firstId = null) => {
      const order = firstId ? [firstId, ...availTechs.filter((x) => x !== firstId)] : availTechs.slice();
      const rem = Object.assign({}, p.res || {});
      let any = false;
      for (const id of order) {
        const tc = TECHS[id]?.cost || {};
        let can = true;
        for (const k in tc) if ((rem[k] || 0) < tc[k]) { can = false; break; }
        if (!can) continue;
        if (pool.some((b) => safe(() => g.research(b.id, id), false))) {
          for (const k in tc) rem[k] = (rem[k] || 0) - tc[k];
          any = true;
        }
      }
      return any;
    };
    for (const tid of bd.researches || []) {
      // a researched / queued tech leaves its slot empty, so the others keep their place and hotkey (2026-11-17
      // playtest: "the blacksmith's upgrades shift when one disappears")
      const t = TECHS[tid]; if (!t) continue;
      if (p.techs?.has(tid) || queuedTech.has(tid)) { put(false); continue; }
      if (later(t.age)) { put(false); continue; }
      put({
        icon: t.icon || ico('x-tech'), name: tr(t.name), cost: t.cost, time: t.time * QUEUE_TIME_MUL / sb,
        desc: tr(t.desc) + (availTechs.length >= 2 ? tr(' · Shift: uygun tüm araştırmaları sıraya al') : ''),
        check: () => {
          if (!safe(() => g.isUnlocked(this._me(), 'tech', tid), true)) return { ok: false, locked: true, reason: tr('Gerekli çağ: ') + (tr(AGES[t.age]?.name) || t.age) };
          if (!afford(t.cost)) return { ok: false, reason: tr('Yetersiz kaynak') };
          return { ok: true };
        },
        run: () => (this.app.input?.shift && availTechs.length >= 2 ? queueAllTechs(tid) : pool.some((b) => safe(() => g.research(b.id, tid), false))),
      });
    }
    if (availTechs.length >= 2 && slots[11] === null) {
      put({
        icon: ico('x-tech'), lbl: tr('Tümü'), name: tr('Tümünü Araştır'),
        desc: tr('Bu binadaki kaynağının yettiği tüm araştırmaları sıraya alır ({0} araştırma). Herhangi bir araştırmaya Shift+tık da aynısını yapar.', availTechs.length),
        check: () => (availTechs.some((id) => afford(TECHS[id]?.cost)) ? { ok: true } : { ok: false, reason: tr('Yetersiz kaynak') }),
        run: () => queueAllTechs(null),
      }, 11);
    }
    if (e.type === 'towncenter') {
      if (p.age < AGES.length - 1 && !pool.some((b) => (b.queue || []).some((q) => q.kind === 'age'))) {
        const na = AGES[p.age + 1];
        put({
          icon: ico('c-ageup'), name: tr('Çağ Atla: ') + tr(na.name), cost: na.cost, time: na.time * QUEUE_TIME_MUL / sb / (g.cfg?.tutorial ? 4 : 1),
          desc: (na.unlockText || []).map((x) => tr(x)).join(' · ') || tr('Sonraki çağa geç.'),
          extraHtml: this._ageBldHtml(p, na),
          check: () => { const r = safe(() => g.canAgeUp(this._me()), { ok: false, reason: '' }) || { ok: false }; return { ok: !!r.ok, reason: r.reason }; },
          run: () => pool.some((b) => safe(() => g.ageUp(b.id), false)),
        }, 9);
      }
      put({
        icon: ico('c-bell'), lbl: p.bell ? tr('İşe Dön') : tr('Zil'),
        name: p.bell ? tr('İşçileri Gönder') : tr('Şehir Zili'),
        desc: p.bell ? tr('Tekrar bas: tüm köylüler son kaldıkları işe geri döner.') : tr('Tüm köylüleri en yakın Şehir Merkezi\'ne çağırır. Tekrar basınca herkes son kaldığı işe geri döner.'),
        run: () => safe(() => g.cmdTownBell?.(this._me()), false),
      }, 10);
    }
    if (e.type === 'market') {
      for (const r of ['food', 'wood', 'stone']) {
        put({
          icon: CARD_RES[r], lbl: tr('Sat'), name: `${RES_NAME[r]} Sat`,
          get desc() { return tr('100 {0} karşılığında {1} Altın al. Shift: 5 kez (500).', RES_NAME[r], Math.floor(safe(() => g.tradeRate(r, 'gold', p.id ?? 0), 0))); },
          check: () => ((p.res[r] || 0) >= 100 ? { ok: true } : { ok: false, reason: tr('Yetersiz ') + RES_NAME[r].toLowerCase() }),
          repeat: r,
          run: () => { let ok = false; for (let i = many(); i > 0; i--) if (safe(() => g.trade(this._me(), r, 'gold'), false)) ok = true; return ok; },
        });
      }
      for (const r of ['food', 'wood', 'stone']) {
        put({
          icon: CARD_RES[r], lbl: tr('Al'), name: `${RES_NAME[r]} Al`,
          get desc() { return tr('100 Altın karşılığında {0} {1} al. Shift: 5 kez (500 Altın).', Math.floor(safe(() => g.tradeRate('gold', r, p.id ?? 0), 0)), RES_NAME[r]); },
          check: () => ((p.res.gold || 0) >= 100 ? { ok: true } : { ok: false, reason: tr('Yetersiz altın') }),
          repeat: 'gold',
          run: () => { let ok = false; for (let i = many(); i > 0; i--) if (safe(() => g.trade(this._me(), 'gold', r), false)) ok = true; return ok; },
        });
      }
      // barter (owner playtest 2026-11-14): resource for resource on its own page
      put({
        icon: ico('x-trade'), lbl: tr('Takas'), name: tr('Takas: Kaynak ver, kaynak al'),
        desc: tr('Altına çevirmeden doğrudan takas: örneğin odun verip yiyecek al. Tek adımda, sat-al yapmaktan biraz daha kârlı.'),
        run: () => { this.page = 'barter'; return true; },
      });
    }
    turnBtn();
    if (ents.length === 1 && e.owner === this._me() && e.done && !NO_MOVE.has(e.type) && slots[13] == null) {
      put({
        icon: ico('c-move'), lbl: tr('Taşı'), name: tr('Taşı'),
        desc: tr('Binayı ücretsiz ve anında başka bir yere taşır. Canı, üretim sırası, sığınanları ve toplanma noktası korunur.'),
        run: () => !!safe(() => this.app.startMoveBuilding?.(e.id), false),
      }, 13);
    }
    if (placing) put(cancelPlace, 14);
    else put(delBld, 14);
    return slots;
  }
  // (Geri / a build page swaps the whole card under the cursor: Geri sits in slot 14, where the root card has "Sil".
  // A double click or a second quick press used to hit "Sil" and delete the villagers, and the tooltip jumped to
  // "Sil". After a page switch the card ignores clicks and hover for a moment.)
  _renderCard(ents) {
    const samePage = this._cardPage === this.page;
    if (this._cardPage !== this.page) { if (this._cardPage != null) this._cardGuardT = performance.now() + CARD_GUARD_MS; this._cardPage = this.page; }
    const specs = this._specs(ents);
    specs.forEach((s, i) => { if (s) s.hotkey = HOTKEYS[i]; });
    if ((this._pruned || this._hold) && samePage && this._cardKeep(specs)) return;
    this._stopHold();
    this.cardEl.classList.toggle('empty', !specs.some(Boolean)); // no commands -> hide the whole card
    this.cardEl.innerHTML = '';
    this.buttons = [];
    const usePtr = typeof window !== 'undefined' && 'PointerEvent' in window;
    specs.forEach((s, i) => {
      if (!s) { this.cardEl.append(el('div', 'cmd-empty')); this.buttons.push(null); return; }
      const html = cmdHtml(s);
      const node = el('button', 'cmd', html);
      const b = { node, spec: s, ok: true, html };
      let heldClick = false;
      const startHold = (ev) => {
        if (!b.spec.repeat) return;
        if (ev && ev.pointerType !== 'touch' && ev.button !== 0) return;
        if (performance.now() < (this._cardGuardT || 0)) return;
        if (this.app?.paused || this.app?.net?.paused) return;
        heldClick = true;
        this._startHold(b, i);
      };
      const stopHold = () => { if (this._hold && this._hold.b === b) this._stopHold(); };
      if (usePtr) {
        node.onpointerdown = startHold;
        node.onpointerup = stopHold;
        node.onpointerleave = stopHold;
        node.onpointercancel = stopHold;
      } else {
        node.onmousedown = startHold;
        node.onmouseup = stopHold;
        node.onmouseleave = stopHold;
      }
      node.onclick = () => {
        if (heldClick) { heldClick = false; return; }
        if (performance.now() < (this._cardGuardT || 0)) return;
        this._press(b);
      };
      node.oncontextmenu = (ev) => { ev.preventDefault(); if (this.page !== 'root') this.cardBack(); };   // right click: back to the main card
      this._tip(node, () => b.spec);
      this.cardEl.append(node); this.buttons.push(b);
    });
  }
  _stopHold() {
    const h = this._hold;
    if (!h) return;
    this._hold = null;
    if (h.wait) clearTimeout(h.wait);
    if (h.tick) clearInterval(h.tick);
  }
  _startHold(b, slot) {
    if (this.app?.paused || this.app?.net?.paused) return;
    if (!this._holdBound && typeof window !== 'undefined' && window.addEventListener) {
      this._holdBound = true;
      const stop = () => this._stopHold();
      for (const ev of ['pointerup', 'mouseup', 'pointercancel', 'blur']) window.addEventListener(ev, stop);
    }
    this._stopHold();
    const resKey = typeof b.spec?.repeat === 'string' ? b.spec.repeat : null;
    const readRes = () => (resKey ? (this.game?.players?.[this._me()]?.res?.[resKey] ?? 0) : null);
    const snap0 = readRes();
    if (!this._press(b)) return;
    const h = { slot, b, wait: 0, tick: 0, mp: !!(this.game?.mp || this.app?.net), resKey, snap: snap0 };
    this._hold = h;
    const step = () => {
      if (this._hold !== h || this.mode !== 'hud' || this.app?.paused || this.app?.net?.paused || !b.node?.isConnected || this.buttons[slot] !== b || !b.spec?.repeat) {
        this._stopHold(); return false;
      }
      // In MP, lockstep commands execute after input delay: wait until p.res[sell] reflects the previous issue
      // so at most one step stays in flight and releasing the button cannot overshoot by multiple steps.
      const cur = readRes();
      if (h.mp && h.resKey && cur === h.snap) return true;
      const c = b.spec.check ? safe(b.spec.check, { ok: true }) : { ok: true };
      if (!c.ok) { this._stopHold(); return false; }
      h.snap = cur;
      if (!this._press(b)) { this._stopHold(); return false; }
      return true;
    };
    h.wait = setTimeout(() => {
      h.wait = 0;
      if (!step()) return;
      h.tick = setInterval(step, HOLD_STEP_MS);
    }, HOLD_DELAY_MS);
  }
  // A selected unit died and the card would be built again with the same 15 buttons: they stay, and get the new
  // specs (which act on the units that are left). -> false when any button would look different
  _cardKeep(specs) {
    const bs = this.buttons;
    if (!bs || bs.length !== specs.length || !bs.some(Boolean)) return false;
    for (let i = 0; i < specs.length; i++) { const b = bs[i], s = specs[i]; if (!b !== !s || (b && (!b.node.isConnected || b.html !== cmdHtml(s)))) return false; }
    for (let i = 0; i < specs.length; i++) { const b = bs[i]; if (!b) continue; b.spec = specs[i]; if (!b.spec.active) b.node.classList.remove('active'); }
    return true;
  }
  _press(b) {
    const c = b.spec.check ? safe(b.spec.check, { ok: true }) : { ok: true };
    if (!c.ok) {
      this._error();
      let why = tr(c.reason || '');
      if (why === tr('Yetersiz kaynak') && b.spec.cost) {
        const res = this.game?.players?.[this._me()]?.res || {};
        const miss = RES_LIST.filter((r) => (b.spec.cost[r] || 0) > (res[r] || 0)).map((r) => `${RES_ICON[r]} ${Math.ceil(b.spec.cost[r] - (res[r] || 0))}`);
        if (miss.length) why = tr('Yetersiz kaynak — eksik: ') + miss.join(' · ');
      }
      if (why) this.hint('press:' + (c.reason || ''), '⛔ ' + why, 'warn', 2.5);
      return false;
    }
    const r = safe(() => b.spec.run(), false);
    const ok = !(r === false || r == null);
    if (!ok) this._error(); else this._click();
    if (!b.spec.repeat) this.cardSig = null;
    this.selSig = null;
    this._hideTip();
    safe(() => { this._refreshSel(); this._refreshCard(); });
    return ok;
  }
  // Called by input: triggers the visible command button bound to the key. Returns true if handled.
  hotkey(key) {
    if (this.mode !== 'hud' || !this.game || this.app.paused) return false;
    const i = HOTKEYS.indexOf(String(key || '').toUpperCase());
    if (i < 0) return false;
    const b = this.buttons[i];
    if (!b) return false;
    if (performance.now() < (this._cardGuardT || 0)) return true;   // (B twice: Geri, then not "Sil")
    this._press(b);
    return true;
  }
  // a build page is open: back to the main card (Geri, right click on the card, Esc). Returns true if it went back.
  cardBack() {
    if (this.page === 'root') return false;
    this._stopHold();
    this.page = 'root'; this.cardSig = null;
    this._hideTip();
    safe(() => this._refreshCard());
    return true;
  }

  // ------------------------------------------------------------------ quests
  _refreshQuests() {
    const list = this.game.quests?.list || [], now = performance.now();
    const show = list.filter((q) => !q.done || (this.questDoneAt.has(q.id) && now - this.questDoneAt.get(q.id) < 4500)).slice(0, 4);
    const sig = show.map((q) => q.id + (q.done ? 1 : 0) + (q.progress || '')).join('|');
    if (sig === this.questSig) return;
    this.questSig = sig;
    let h = tr('<h4>Görevler</h4>');
    if (!show.length) h += tr('<div class="quest"><div class="qd">Tüm görevler tamamlandı.</div></div>');
    for (const q of show) {
      h += `<div class="quest${q.done ? ' done' : ''}"><div class="qt">${esc(tr(q.title))}</div><div class="qd">${esc(tr(q.desc || ''))}</div>${q.progress ? `<div class="qp">${esc(tr(q.progress))}</div>` : ''}${q.reward ? `<div class="qr">${tr('Ödül: {0}', this._rewardText(q.reward))}</div>` : ''}</div>`;
    }
    this.questsEl.innerHTML = h;
    this._chatPosDirty = true;
  }

  // ------------------------------------------------------------------ minimap
  _bindMinimap() {
    const pos = (ev) => {
      const r = this.mm.getBoundingClientRect(), N = this.game?.map?.size || 1;
      return { x: Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * N, z: Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)) * N };
    };
    let drag = false;
    this.mm.addEventListener('mousedown', (ev) => {
      if (!this.game) return;
      const p = pos(ev);
      // flare: Alt + click, or the 📍 button armed
      if (ev.button === 0 && (ev.altKey || this.app.input?.flareArmed)) { this.app.input?.disarmFlare(); this.app.flare?.(p.x, p.z); ev.preventDefault(); return; }
      if (ev.button === 0) { drag = true; this.app.focus?.(p.x, p.z); }
      else if (ev.button === 2) this.app.commandGround?.(p.x, p.z);
      ev.preventDefault();
    });
    window.addEventListener('mousemove', (ev) => { if (drag && this.game) { const p = pos(ev); this.app.focus?.(p.x, p.z); } });
    window.addEventListener('mouseup', () => { drag = false; });
    this.mm.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  // (players 2026-11-22) the 4 screen corners cast onto the ground plane at the camera target's height; a corner above
  // the horizon is taken far out along its direction. Only the camera's matrices (no three.js here).
  _camQuad(N) {
    const R = this.app.renderer, c = R?.camera, cam = R?.cam;
    if (!c || !c.matrixWorld || !c.projectionMatrixInverse || !cam) return null;
    const pi = c.projectionMatrixInverse.elements, mw = c.matrixWorld.elements, ox = mw[12], oy = mw[13], oz = mw[14];
    const gy = safe(() => R.groundY(cam.tx, cam.tz), 0) || 0, far = N * 1.5;
    const corner = (nx, ny) => {
      const w = pi[3] * nx + pi[7] * ny + pi[11] * 0.5 + pi[15];
      const vx = (pi[0] * nx + pi[4] * ny + pi[8] * 0.5 + pi[12]) / w, vy = (pi[1] * nx + pi[5] * ny + pi[9] * 0.5 + pi[13]) / w, vz = (pi[2] * nx + pi[6] * ny + pi[10] * 0.5 + pi[14]) / w;
      const dx = mw[0] * vx + mw[4] * vy + mw[8] * vz, dy = mw[1] * vx + mw[5] * vy + mw[9] * vz, dz = mw[2] * vx + mw[6] * vy + mw[10] * vz;
      const hl = Math.hypot(dx, dz) || 1;
      let t = dy < -1e-6 ? (oy - gy) / -dy : Infinity;
      if (!(t * hl <= far)) t = far / hl;
      return [ox + dx * t, oz + dz * t];
    };
    const q = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
    return q.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)) ? q : null;
  }
  _drawMinimap() {
    const g = this.game, map = g.map; if (!map) return;
    const N = map.size, ctx = this.mm.getContext('2d'), k = MM / N;
    const clim = this.app.renderer && this.app.renderer.climate, ckey = (this.app.renderer && this.app.renderer.climateKey) || '';
    if (!this.mmTerrain || this.mmTerrain.width !== N || this._mmClimate !== ckey || this._mmGame !== g) {
      this._mmClimate = ckey; this._mmGame = g;
      const tcol = TILE_COL.slice(); if (clim && clim.mm) { tcol[0] = clim.mm[0]; tcol[6] = clim.mm[1]; }   // (grass and forest floor in the climate's colours)
      const c = document.createElement('canvas'); c.width = N; c.height = N;
      const cx = c.getContext('2d'), img = cx.createImageData(N, N);
      for (let i = 0; i < N * N; i++) {
        const col = tcol[map.tiles[i]] || tcol[0];
        const sh = 0.9 + ((i * 2654435761 >>> 0) % 100) / 500;
        img.data[i * 4] = col[0] * sh; img.data[i * 4 + 1] = col[1] * sh; img.data[i * 4 + 2] = col[2] * sh; img.data[i * 4 + 3] = 255;
      }
      cx.putImageData(img, 0, 0);
      this.mmTerrain = c;
      this.mmFog = document.createElement('canvas'); this.mmFog.width = N; this.mmFog.height = N; this.mmFogVer = -1; this._mmFogImg = null; this._mmFogRef = null; this._mmPrev32 = null;
    }
    if (g.fog && this.mmFogVer !== g.fogVersion) {
      this.mmFogVer = g.fogVersion;
      // (speed 2026-11-15: one pixel buffer kept for the game, only changed cells rewritten; it was a fresh 4*N*N
      //  buffer four times a second)
      const fx = this.mmFog.getContext('2d'), NN = N * N;
      if (!this._mmFogImg || this._mmFogImg.width !== N) {
        this._mmFogImg = fx.createImageData(N, N);
        this._mmFogPrev = new Uint8Array(NN).fill(255);
        this._mmPrev32 = new Uint32Array(this._mmFogPrev.buffer, 0, NN >> 2);
        this._mmFogRef = null;
      }
      const img = this._mmFogImg, d = img.data, prev = this._mmFogPrev, fog = g.fog;
      if (fog !== this._mmFogRef) {
        this._mmFogRef = fog;
        this._mmFog32 = (fog.byteOffset & 3) === 0 && fog.length === NN ? new Uint32Array(fog.buffer, fog.byteOffset, NN >> 2) : null;
      }
      const f32 = this._mmFog32, p32 = this._mmPrev32;
      let dirty = false;
      if (f32 && p32) {
        for (let w = 0, wn = f32.length; w < wn; w++) {
          if (f32[w] === p32[w]) continue;
          const base = w << 2;
          for (let j = 0; j < 4; j++) {
            const i = base + j, f = fog[i];
            if (f !== prev[i]) { prev[i] = f; d[i * 4 + 3] = f === 0 ? 255 : f === 1 ? 120 : 0; dirty = true; }
          }
        }
        for (let i = f32.length << 2; i < NN; i++) {
          const f = fog[i]; if (f !== prev[i]) { prev[i] = f; d[i * 4 + 3] = f === 0 ? 255 : f === 1 ? 120 : 0; dirty = true; }
        }
      } else {
        for (let i = 0; i < NN; i++) { const f = fog[i]; if (f === prev[i]) continue; prev[i] = f; d[i * 4 + 3] = f === 0 ? 255 : f === 1 ? 120 : 0; dirty = true; }
      }
      if (dirty) fx.putImageData(img, 0, 0);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mmTerrain, 0, 0, MM, MM);
    // resources (drawn under fog so unexplored ones stay hidden)
    if (!this._mmRes || this._mmResG !== g) {
      this._mmResG = g; this._mmRes = [];
      for (const e of g.entities.values()) if (e.kind === 'resource' && e.type !== 'tree' && e.type !== 'deer' && e.type !== 'wolf' && e.type !== 'bear') this._mmRes.push(e);
    }
    {
      const res = this._mmRes;
      let w = 0;
      for (let i = 0; i < res.length; i++) {
        const e = res[i];
        if (e.dead || e.kind !== 'resource' || e.type === 'tree' || e.type === 'deer' || e.type === 'wolf' || e.type === 'bear') continue;
        res[w++] = e;
        if (e.type === 'fish') { ctx.fillStyle = '#9fe4ff'; ctx.beginPath(); ctx.arc(e.x * k, e.z * k, 1.6, 0, Math.PI * 2); ctx.fill(); continue; }
        ctx.fillStyle = e.type === 'gold' ? '#ffd84a' : e.type === 'stone' ? '#c9cdd4' : '#d86aa0';
        ctx.fillRect(e.x * k - 1.5, e.z * k - 1.5, 3, 3);
      }
      res.length = w;
    }
    if (g.fog) { ctx.imageSmoothingEnabled = true; ctx.drawImage(this.mmFog, 0, 0, MM, MM); }
    const me = this._me(), hasVis = typeof g.isEntityVisible === 'function';
    // rail: thin dark lines between neighbouring rail tiles
    const rails = this._mmRails || (this._mmRails = new Map()); rails.clear();
    for (let i = 0; i < g.buildings.length; i++) {
      const e = g.buildings[i];
      if (!e.dead && e.kind === 'building' && e.type === 'rail' && (e.owner === me || !hasVis || g.isEntityVisible(e))) rails.set((e.z | 0) * N + (e.x | 0), e);
    }
    if (rails.size) {
      ctx.strokeStyle = 'rgba(30,24,20,.95)'; ctx.lineWidth = 1.2; ctx.beginPath();
      for (const e of rails.values()) {
        const tx = e.x | 0, tz = e.z | 0, cx = (tx + 0.5) * k, cz = (tz + 0.5) * k;
        let lone = true;
        if (tx + 1 < N && rails.has(tz * N + tx + 1)) { ctx.moveTo(cx, cz); ctx.lineTo(cx + k, cz); lone = false; }
        if (tz + 1 < N && rails.has((tz + 1) * N + tx)) { ctx.moveTo(cx, cz); ctx.lineTo(cx, cz + k); lone = false; }
        if (lone && !(tx > 0 && rails.has(tz * N + tx - 1)) && !(tz > 0 && rails.has((tz - 1) * N + tx))) { ctx.moveTo(cx - 0.8, cz); ctx.lineTo(cx + 0.8, cz); }
      }
      ctx.stroke();
    }
    // units and buildings in the same (id) order the entity map gives, without walking the map's trees
    const mmE = this._mmE || (this._mmE = []); mmE.length = 0;
    for (let i = 0; i < g.units.length; i++) mmE.push(g.units[i]);
    for (let i = 0; i < g.buildings.length; i++) mmE.push(g.buildings[i]);
    mmE.sort((x, y) => x.id - y.id);
    // a rival's known town center that fell in the fog stays on the map until someone sees the spot
    const known = this._mmKnown && this._mmKnown.g === g ? this._mmKnown : (this._mmKnown = { g, m: new Map() });
    for (const [id, e] of known.m) {
      if (!e.dead && g.entities.get(id) === e) continue;
      if (!this._fogged(e)) { known.m.delete(id); continue; }
      const s = Math.max(3, (e.size || 1) * k); ctx.fillStyle = pHex(e.owner); ctx.fillRect(e.x * k - s / 2, e.z * k - s / 2, s, s);
    }
    for (let i = 0; i < mmE.length; i++) {
      const e = mmE[i];
      if (e.known && e.owner !== me && !e.dead) known.m.set(e.id, e);
      if (e.dead || e.kind === 'resource' || e.aboard != null || e.garrisoned || (e.kind === 'building' && e.type === 'rail')) continue;
      if (e.owner !== me && hasVis && !g.isEntityVisible(e)) continue;
      ctx.fillStyle = pHex(e.owner);
      if (e.train) { ctx.fillStyle = '#fff6a8'; ctx.beginPath(); ctx.arc(e.x * k, e.z * k, 2.2, 0, Math.PI * 2); ctx.fill(); continue; }
      if (e.naval || UNITS[e.type]?.naval) { const r = 2.4; ctx.beginPath(); ctx.moveTo(e.x * k, e.z * k - r); ctx.lineTo(e.x * k + r, e.z * k); ctx.lineTo(e.x * k, e.z * k + r); ctx.lineTo(e.x * k - r, e.z * k); ctx.closePath(); ctx.fill(); continue; }
      if (e.kind === 'building') { const s = Math.max(3, (e.size || 1) * k); ctx.fillRect(e.x * k - s / 2, e.z * k - s / 2, s, s); if (g.mp && e.owner !== me && this._ally(me, e.owner)) { ctx.strokeStyle = 'rgba(140,200,255,.95)'; ctx.lineWidth = 1; ctx.strokeRect(e.x * k - s / 2 - 0.5, e.z * k - s / 2 - 0.5, s + 1, s + 1); } }
      else ctx.fillRect(e.x * k - 1.25, e.z * k - 1.25, 2.5, 2.5);
    }
    // (owner 2026-11-20) a rival down to its last one or two buildings that train units: they blink on the minimap, also
    // in the fog, so the match does not drag on with a building nobody can find
    {
      const blink = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      if (!this._prodPeak || this._prodPeak.g !== g) this._prodPeak = { g, m: new Map(), low: new Map(), alerted: new Set(), prev: new Map(), lost: new Set() };
      const byOwner = this._mmProd || (this._mmProd = new Map());
      for (const a of byOwner.values()) a.length = 0;
      for (let i = 0; i < g.buildings.length; i++) {
        const b = g.buildings[i];
        if (b.dead || !PROD_B.has(b.type) || !(b.done || b.progress > 0)) continue;
        let a = byOwner.get(b.owner); if (!a) byOwner.set(b.owner, a = []);
        a.push(b);
      }
      const gt = g.time || 0, meSpec = !!(g.players && g.players[me] && g.players[me].spectator);
      const peaceEnd = (g.cfg?.peaceTime || 0) * 60;
      for (const p of g.players || []) {
        if (p.defeated || p.spectator || p.id === me || this._ally(me, p.id)) continue;
        const last = byOwner.get(p.id);
        const cnt = last ? last.length : 0;
        /* (owner 2026-11-22) never reveal a rival's starting town center at match start: trigger when they
           dropped from 3+, lost their TC, lost buildings and are down to 1-2, or stayed at 1-2 late game */
        const peak = Math.max(this._prodPeak.m.get(p.id) || 0, cnt); this._prodPeak.m.set(p.id, peak);
        // a production building lost (count went down): deleted foundations (progress 0) and houses, walls etc. do not count
        const prevCnt = this._prodPeak.prev.get(p.id); this._prodPeak.prev.set(p.id, cnt);
        if (prevCnt !== undefined && cnt < prevCnt) this._prodPeak.lost.add(p.id);
        if (cnt > 0 && cnt <= 2) { if (!this._prodPeak.low.has(p.id)) this._prodPeak.low.set(p.id, gt); }
        else this._prodPeak.low.delete(p.id);
        if (!cnt || cnt > 2 || gt < peaceEnd) continue;
        const hasTC = last.some((b) => b.type === 'towncenter');
        const lostB = this._prodPeak.lost.has(p.id);
        const lowFor = gt - (this._prodPeak.low.get(p.id) ?? gt);
        const show = peak >= 3 || (!hasTC && gt >= 60) || (lostB && gt >= 120) || (gt >= peaceEnd + 480 && lowFor >= 120);
        if (!show) continue;
        if (!meSpec && !g.over && !g.cfg?.tutorial && !g.cfg?.sandbox && !this._prodPeak.alerted.has(p.id)) {
          this._prodPeak.alerted.add(p.id);
          this.toast(tr('{0}: son üretim binaları mini haritada işaretlendi (git: tıkla).', this._statsName(p)), 'info', last[0].x, last[0].z);
        }
        const col = pHex(p.id);
        for (let j = 0; j < cnt; j++) {
          const b = last[j];
          const r = Math.max(5, (b.size || 3) * k * 0.9) + blink * 3;
          ctx.strokeStyle = 'rgba(255,90,70,' + (0.45 + 0.5 * blink).toFixed(2) + ')'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(b.x * k, b.z * k, r, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = col; const s = Math.max(3, (b.size || 1) * k); ctx.fillRect(b.x * k - s / 2, b.z * k - s / 2, s, s);
        }
      }
    }
    // selection highlight
    ctx.fillStyle = '#fff';
    for (let i = 0; i < this.sel.length; i++) {
      const e = g.entities.get(this.sel[i]);
      if (e && !e.dead && e.owner === me && e.kind === 'unit') ctx.fillRect(e.x * k - 1, e.z * k - 1, 2, 2);
    }
    // camera marker: the ground the screen really shows (a trapezoid under the tilted camera), the canvas clips it to the map
    const cam = this.app.renderer?.cam, quad = safe(() => this._camQuad(N), null);
    if (quad) {
      ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.3; ctx.beginPath();
      quad.forEach(([x, z], i) => (i ? ctx.lineTo(x * k, z * k) : ctx.moveTo(x * k, z * k)));
      ctx.closePath(); ctx.stroke();
    } else if (cam) {
      const w = Math.max(6, (cam.dist || 30) * 1.5 * k), h = w * 0.62;
      ctx.save(); ctx.translate(cam.tx * k, cam.tz * k); ctx.rotate(-(cam.yaw || 0));
      ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.3; ctx.strokeRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
    // pings
    const now = performance.now();
    this.pings = this.pings.filter((p) => now - p.t < 5000);
    for (const p of this.pings) {
      const rings = p.big ? 3 : 1, R = p.big ? 30 : 14;
      for (let i = 0; i < rings; i++) {
        const a = Math.max(0, (now - p.t + i * 300) % 900) / 900;
        ctx.strokeStyle = `rgba(255,70,70,${1 - a})`; ctx.lineWidth = p.big ? 2.6 : 2;
        ctx.beginPath(); ctx.arc(p.x * k, p.z * k, 3 + a * R, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = '#ff4646'; ctx.fillRect(p.x * k - 3, p.z * k - 3, 6, 6);
    }
    // map flares (ours and our teammates'): the player's colour, three expanding rings and a pin
    this.flares = (this.flares || []).filter((f) => now - f.t < FLARE_MS);
    for (const f of this.flares) {
      const age = now - f.t, col = f.col;
      for (let i = 0; i < 3; i++) {
        const a = ((age + i * 400) % 1200) / 1200;
        ctx.strokeStyle = col; ctx.globalAlpha = (1 - a) * (age > FLARE_MS - 1000 ? (FLARE_MS - age) / 1000 : 1); ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(f.x * k, f.z * k, 4 + a * 22, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(f.x * k, f.z * k, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(f.x * k, f.z * k, 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  // a map flare {pid, name, x, z, mine}: minimap rings, markers on the ground, a sound and a clickable toast
  showFlare(f) {
    if (!f || !this.game) return;
    const col = hex(PLAYER_COLORS[f.pid] ?? 0xffd84a);
    (this.flares || (this.flares = [])).push({ x: f.x, z: f.z, t: performance.now(), col });
    const r = this.app.renderer, c = PLAYER_COLORS[f.pid] ?? 0xffd84a;
    // a few pulses on the ground where it points
    for (let i = 0; i < 4; i++) setTimeout(() => safe(() => r.addMarker(f.x, f.z, c)), i * 700);
    safe(() => this.app.audio?.ui('chat'));
    if (!f.mine) this.toast(ico('x-flare') + ' ' + (f.name || tr('Takım arkadaşın')) + tr(' haritada işaret verdi (git: tıkla)'), 'info', f.x, f.z);
  }

  // ------------------------------------------------------------------ overlays
  // The in-game menu (Esc / the ⏸ button). Single player: it pauses the game. Multiplayer: the match goes on
  // while it is open; "Oyunu Duraklat" pauses it for everybody (a lockstep command, see NetSession.requestPause).
  _buildPause() {
    this.pauseEl.innerHTML = '';
    const net = this.app.net, mpPaused = !!(net && net.paused), over = !!(this.game && this.game.over);
    const isSpec = !!(this.game && this.game.players && this.game.players[this._me()] && this.game.players[this._me()].spectator);
    const title = over ? tr('Maç Bitti') : !net ? tr('Duraklatıldı') : mpPaused ? tr('Oyun Duraklatıldı') : tr('Menü');
    const m = el('div', 'modal panel t3-pause', `<h2>${title}</h2>`);
    m.style.width = 'min(420px, calc(92vw / var(--zv, 1)))';
    if (over) m.append(el('div', 'pause-info', esc(tr('Maç sona erdi.'))));
    else if (net) m.append(el('div', 'pause-info', esc(mpPaused ? (net.pausedBy || tr('Bir oyuncu')) + tr(' oyunu herkes için duraklattı.') : isSpec ? tr('İzleme modu: maç sürüyor.') : tr('Çok oyunculu maç sürüyor; duraklatırsan herkes için durur.'))));
    this.pauseInfoEl = el('div', 'pause-info'); m.append(this.pauseInfoEl);
    const btn = (t, fn, cls = '') => { const b = el('button', 'mbtn ' + cls, t); b.onclick = () => { this._click(); fn(); }; m.append(b); };
    if (over) {
      btn(tr('Oyuna Dön'), () => { if (net) this.toggleGameMenu(false); else this.app.setPaused?.(false); }, 'primary');
      btn(tr('Sonuç Ekranı'), () => { this.menuOpen = false; this.pauseEl.classList.add('hidden'); this.gameOverShown = false; this.showGameOver(!!this.game.over.won); });
    } else if (!net) btn(tr('Devam Et'), () => this.app.setPaused?.(false), 'primary');
    else if (mpPaused && !isSpec) btn(tr('Oyunu Devam Ettir (herkes için)'), () => { net.requestPause(false); }, 'primary');
    else {
      btn(tr('Oyuna Dön'), () => this.toggleGameMenu(false), 'primary');
      if (!isSpec) btn(tr('Oyunu Duraklat (herkes için)'), () => { net.requestPause(true); });
    }
    if (!isSpec && !over) btn(tr('Kaydet'), () => this._save());
    btn(tr('İstatistik'), () => this.showStats());
    btn(tr('Kontroller'), () => this.showHowto());
    const sbox = el('div', 't3-set'); sbox.style.margin = '14px 0';
    this._settingsBody(sbox); m.append(sbox);
    if (this._canSurrender()) btn(tr('Teslim Ol'), () => { this._askSurrender(); });
    if (over) btn(tr('Ana Menü'), () => {
      this.menuOpen = false;
      if (this.app.net) safe(() => this.app.leaveMultiplayer ? this.app.leaveMultiplayer() : this.app.net.close?.());
      else { safe(() => this.app.toMenu?.()); this.showMenu(); }
    });
    else if (net) btn(tr('Maçtan Ayrıl'), async () => {
      if (!(await ask({ title: tr('Maçtan Ayrıl'), text: tr('Maçtan ayrılmak istediğine emin misin?\nMaç diğerleri için sürer.'), ok: tr('Ayrıl'), danger: true }))) return;
      if (this.app.net !== net) return;   // (the match ended / was left while the dialog was open)
      this.menuOpen = false; safe(() => this.app.leaveMultiplayer?.());
    });
    // (toMenu does not save: only the periodic autosave and Kaydet do, so unsaved progress is lost here)
    else btn(tr('Ana Menü'), async () => {
      const g = this.app.game;
      if (g && !g.over && !(await ask({ title: tr('Ana Menü'), text: tr('Ana menüye dönmek istediğine emin misin?\nKaydetmediğin ilerleme kaybolur.'), ok: tr('Ana Menü'), danger: true }))) return;
      if (this.app.game !== g || this.app.net) return;
      safe(() => this.app.toMenu?.()); this.showMenu();
    });
    this.pauseEl.append(m);
  }
  _canSurrender() {
    const g = this.game, p = g?.players?.[this._me()];
    return !!(g && p && !p.defeated && !p.spectator && !g.over && !g.cfg?.tutorial && !g.cfg?.sandbox && (g.players || []).filter((x) => !x.spectator).length >= 2);
  }
  async _askSurrender() {
    const g = this.app.game;
    if (!this._canSurrender()) return false;
    const ok = await ask({ title: tr('Teslim Ol'), text: tr('Teslim olmak istediğine emin misin?\nBu maçta yenilmiş sayılacaksın.'), ok: tr('Teslim Ol'), danger: true });
    if (!ok || this.app.game !== g || !this._canSurrender()) return false;
    if (!this.app.net) this.app.setPaused?.(false);
    else this.toggleGameMenu(false);
    safe(() => g.cmdSurrender?.(this._me()));
    return true;
  }
  // is the in-game menu showing? (single player: paused; multiplayer: opened, or the match is paused)
  gameMenuVisible() {
    // (after the match: hidden only while the result window is up; "Haritayı İzle" closes it and Esc works again)
    if (this.mode !== 'hud' || !this.game || (this.gameOverShown && !this.modalEl.classList.contains('hidden'))) return false;
    const net = this.app.net;
    return net ? !!(this.menuOpen || net.paused) : !!this.app.paused;
  }
  toggleGameMenu(open) {
    if (this.mode !== 'hud' || !this.game || this.app.demo) return;
    const net = this.app.net;
    if (!net) { this.app.setPaused?.(open == null ? !this.app.paused : !!open); return; }
    this.menuOpen = open == null ? !this.menuOpen : !!open;
    this._pauseKey = null;
    this._syncPauseMenu();
  }
  _syncPauseMenu() {
    const show = this.gameMenuVisible(), net = this.app.net;
    const key = show ? [!!net, !!(net && net.paused), net && net.pausedBy, !!(this.game && this.game.over)].join('|') : null;
    if (show && key !== this._pauseKey) { this._pauseKey = key; this._buildPause(); }
    if (!show) this._pauseKey = null;
    this.pauseEl.classList.toggle('hidden', !show);
  }
  async _save() {
    // multiplayer: a lockstep save request; "Oyun kaydedildi (çok oyunculu)" comes when every client has saved
    if (this.app.game?.mp) { Promise.resolve(safe(() => this.app.saveGame(), false)).then((ok) => { if (!ok) this.toast(tr('Kayıt başarısız'), 'warn'); }).catch(() => this.toast(tr('Kayıt başarısız'), 'warn')); return; }
    const g = this.app.game;
    if (!g || g.cfg?.tutorial) { Promise.resolve(safe(() => this.app.saveGame(), null)).catch(() => this.toast(tr('Kayıt başarısız'), 'warn')); return; }
    const now = new Date();
    const defName = tr('Kayıt — ') + now.toLocaleDateString(loc()) + ' ' + now.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
    const name = await askInput({ title: tr('Oyunu Kaydet'), text: tr('Kayıt adı (boş bırakırsan tarih yazılır):'), value: defName, ok: tr('Kaydet'), maxLength: 60, allowEmpty: true });
    if (name === null || this.app.game !== g) return;
    // (saveGame itself reports "Oyun kaydedildi." / "Oyun kaydedilemedi!" through the game's notify toast: one message)
    Promise.resolve(safe(() => this.app.saveGame(undefined, name), null)).catch(() => this.toast(tr('Kayıt başarısız'), 'warn'));
  }
  _closeModal(force) { if (this.modalLocked && !force) return; this._tribOpen = false; this.modalLocked = false; this.techTiles = null; this.modalEl.classList.add('hidden'); this.modalEl.innerHTML = ''; }
  _score(p) {
    return playerScore(p);
  }
  _statsPlayers(showAll) { const g = this.game, me = this._me(), isSpec = !!g.players?.[me]?.spectator; return g.players.filter((p) => !p.spectator && (showAll || isSpec || p.id === me || this._ally(me, p.id) || g.over || this._enemyKnown(p))); }
  _statsName(p) { return p.id === this._me() ? tr('Sen') : this.game?.mp ? this._pname(p.id) : tr('Rakip ') + p.id; }
  _graphs(m, showAll) { safe(() => m.append(graphPanel(this.game, this._statsPlayers(showAll).map((p) => ({ id: p.id, name: this._statsName(p) })))), null); }
  _statsTable(showAll) {
    const g = this.game, ps = this._statsPlayers(showAll);
    const row = (label, fn) => `<tr><td>${label}</td>${ps.map((p) => `<td>${fn(p)}</td>`).join('')}</tr>`;
    const st = (p) => p.stats || {};
    let h = '<table class="st"><tr><th></th>' + ps.map((p) => `<th><span class="dot" style="background:${hex(PLAYER_COLORS[p.id] ?? 0xffffff)}"></span>${p.id === this._me() ? tr('Sen') : this.game?.mp ? esc(this._pname(p.id)) + ` <small>T${this._teamOf(p.id)}</small>` : tr('Rakip ') + p.id}${p.defeated ? ' ☠' : ''}</th>`).join('') + '</tr>';
    h += row(tr('Skor'), (p) => `<b style="color:var(--gold)">${this._score(p)}</b>`);
    h += row(tr('Çağ'), (p) => tr(AGES[p.age]?.name) || p.age);
    // (players 2026-11-22) what each side has right now: soldiers (ships included) and villagers
    const now = this._armyNow();
    h += row(tr('Ordu (şu an)'), (p) => now.army[p.id] || 0);
    h += row(tr('Köylü (şu an)'), (p) => now.vil[p.id] || 0);
    for (const r of RES_LIST) h += row(`${RES_ICON[r]} ${tr('Toplanan {0}', RES_NAME[r])}`, (p) => Math.floor(st(p).gathered?.[r] || 0));
    h += row(tr('Eğitilen Birim'), (p) => st(p).unitsTrained || 0);
    h += row(tr('Kaybedilen Birim'), (p) => st(p).unitsLost || 0);
    h += row(tr('Öldürülen Düşman'), (p) => st(p).kills || 0);
    h += row(tr('İnşa Edilen Bina'), (p) => st(p).buildingsBuilt || 0);
    h += row(tr('Kaybedilen Bina'), (p) => st(p).buildingsLost || 0);
    h += row(tr('Yıkılan Düşman Binası'), (p) => st(p).razed || 0);
    h += row(tr('Araştırma'), (p) => (typeof st(p).techs === 'number' ? st(p).techs : p.techs?.size || 0));
    return h + '</table>';
  }
  _armyNow() {
    const army = {}, vil = {};
    for (const u of this.game.units || []) {
      if (u.dead || u.train || !(u.owner >= 0)) continue;
      const d = UNITS[u.type]; if (!d) continue;
      if (u.type === 'villager') vil[u.owner] = (vil[u.owner] || 0) + 1;
      else if (d.cls !== 'civil' && d.atk > 0) army[u.owner] = (army[u.owner] || 0) + 1;
    }
    return { army, vil };
  }
  _enemyKnown(p) {
    const g = this.game;
    // (a starting town center known from the start is not "met": only something really seen counts, and once met
    // a rival stays listed)
    const met = this._met && this._met.g === g ? this._met : (this._met = { g, s: new Set() });
    if (met.s.has(p.id)) return true;
    if (p.defeated) { met.s.add(p.id); return true; }
    for (const e of g.entities.values()) if (e.owner === p.id && !e.dead && !(e.known && this._fogged(e)) && safe(() => g.isEntityVisible(e), false)) { met.s.add(p.id); return true; }
    return false;
  }
  // ------------------------------------------------------------------ tribute: send resources to an ally
  _allies() {
    const g = this.game, me = this._me(); if (!g || !g.players) return [];
    return g.players.filter((p) => p.id !== me && this._ally(me, p.id) && !p.defeated && !p.left).map((p) => p.id);
  }
  showTribute() {
    if (!this.game || !this._allies().length) return;
    this.modalLocked = false; this.techTiles = null;
    this._tribOpen = true;
    if (!this._trib || !this._allies().includes(this._trib.to)) this._trib = { to: this._allies()[0], res: (this._trib && this._trib.res) || 'wood' };
    this._renderTribute();
    this.modalEl.classList.remove('hidden');
  }
  _renderTribute() {
    const g = this.game, me = this._me(), p = g?.players?.[me], st = this._trib;
    if (!p || !st || this.modalEl.classList.contains('hidden') && !this._tribOpen) return;
    const allies = this._allies();
    if (!allies.includes(st.to)) st.to = allies[0];
    this.modalEl.innerHTML = '';
    const m = el('div', 'modal panel tribute');
    m.append(el('h2', '', tr('Müttefike Kaynak Gönder')), el('div', 'tsub', tr('Gönderdiğin kaynak kesintisiz takım arkadaşına geçer.')));
    const row = (label) => { const r = el('div', 'trow'); r.append(el('div', 'tlbl', label)); m.append(r); return r; };
    const ar = row(tr('Kime'));
    for (const id of allies) {
      const q = g.players[id];
      const b = el('button', 'tchip' + (id === st.to ? ' on' : ''), `<span class="dot" style="background:${hex(PLAYER_COLORS[id] ?? 0xffffff)}"></span>${esc(this._pname(id))}<small>${RES_LIST.map((r) => `${RES_ICON[r]}${Math.floor(q.res?.[r] || 0)}`).join(' ')}</small>`);
      b.onclick = () => { this._click(); st.to = id; this._renderTribute(); };
      ar.append(b);
    }
    const rr = row(tr('Kaynak'));
    for (const r of RES_LIST) {
      const b = el('button', 'tchip' + (r === st.res ? ' on' : ''), `${RES_ICON[r]} ${RES_NAME[r]} <small>${Math.floor(p.res[r] || 0)}</small>`);
      b.onclick = () => { this._click(); st.res = r; this._renderTribute(); };
      rr.append(b);
    }
    const nr = row(tr('Gönder'));
    const have = Math.floor(p.res[st.res] || 0);
    for (const [label, amt] of [['100', 100], ['500', 500], ['Tümü', have]]) {
      const b = el('button', 'mbtn small' + (label === '500' ? ' primary' : ''), `${label === 'Tümü' ? tr('Tümü ({0})', have) : label} ${RES_ICON[st.res]}`);
      b.disabled = have < 1 || (amt !== have && have < amt);
      b.onclick = () => {
        const c = safe(() => g.canTribute(me, st.to, st.res, amt), { ok: false, reason: '' });
        if (!c.ok) { this._error(); if (c.reason) this.toast('⛔ ' + tr(c.reason), 'warn'); return; }
        this._click();
        safe(() => g.cmdTribute(me, st.to, st.res, amt));   // (multiplayer: through the lockstep; the toast comes when it runs)
        setTimeout(() => { if (this._tribOpen && this.modalEl.querySelector('.tribute')) safe(() => this._renderTribute()); }, 60);
      };
      nr.append(b);
    }
    const close = el('button', 'mbtn small', tr('Kapat')); close.onclick = () => { this._click(); this._tribOpen = false; this._closeModal(); };
    m.append(close);
    this.modalEl.append(m);
  }
  showHowto() {
    this.modalLocked = false; this.techTiles = null;
    this.modalEl.innerHTML = '';
    const m = el('div', 'modal panel t3-howto', `<h2>${tr('Kontroller / Nasıl Oynanır')}</h2>${this._howtoHtml()}`);
    m.style.width = 'min(640px, calc(92vw / var(--zv, 1)))';
    const b = el('button', 'mbtn small', tr('Kapat')); b.onclick = () => { this._click(); this._closeModal(); };
    m.append(b); this.modalEl.append(m); this.modalEl.classList.remove('hidden');
  }
  showStats() {
    if (!this.game) return;
    this.modalLocked = false; this.techTiles = null;
    this.modalEl.innerHTML = '';
    const m = el('div', 'modal panel t3-over', `<h2>${tr('İstatistikler')}</h2><div style="color:var(--dim)">${tr('Süre: {0} · Rakipler yalnızca keşfedildiğinde listelenir', fmtTime(this.game.time || 0))}</div>${this._statsTable(false)}`);
    this._graphs(m, false);
    const b = el('button', 'mbtn small', tr('Kapat')); b.onclick = () => { this._click(); this._closeModal(); };
    m.append(b); this.modalEl.append(m); this.modalEl.classList.remove('hidden');
  }
  showGameOver(won) {
    if (this.gameOverShown || !this.game) return;
    this.gameOverShown = true; this.modalLocked = true; this.techTiles = null;
    this.pauseEl.classList.add('hidden');
    this.modalEl.innerHTML = '';
    if (this.tut && this.game.cfg?.tutorial) { const tm = safe(() => this.tut.gameOver(won), null); if (tm) { this.modalEl.append(tm); this.modalEl.classList.remove('hidden'); return; } }
    if (this.game.mp) won = this._mpWon(won);
    const isSpec = !!(this.game.players && this.game.players[this._me()] && this.game.players[this._me()].spectator);
    const wt = this.game.mp ? this._winTeam() : null, wtxt = wt != null ? tr('Takım {0} kazandı! ', wt) : '';
    const headHtml = isSpec
      ? `<h1 class="win">${tr('MAÇ BİTTİ')}</h1><div style="color:var(--dim)">${wtxt}${tr('Süre: {0}', fmtTime(this.game.time || 0))}</div>`
      : `<h1 class="${won ? 'win' : 'lose'}">${won ? tr('ZAFER') : tr('YENİLGİ')}</h1><div style="color:var(--dim)">${wtxt}${won ? (this.game.mp ? tr('Takımın tüm rakipleri alt etti.') : tr('Tüm rakiplerini alt ettin. Uygarlığın çağlara damga vurdu.')) : tr('Uygarlığın tarihe karıştı.')} · ${tr('Süre: {0}', fmtTime(this.game.time || 0))}</div>`;
    const m = el('div', 'modal panel t3-over', `${headHtml}${this._statsTable(true)}`);
    this._graphs(m, true);
    const btn = (t, fn, cls = '') => { const b = el('button', 'mbtn small ' + cls, t); b.onclick = () => { this._click(); fn(b); }; m.append(b); };
    const cfg = this.game.cfg;
    if (!this.app.net) btn(tr('Yeniden Oyna'), (b) => withBusy(b, () => { this._closeModal(true); this.app.newGame({ ...cfg, seed: (Math.random() * 1e9) | 0 }); }, { paint: true, loading: tr('Dünya kuruluyor') }), 'primary');
    btn(tr('Haritayı İzle'), () => { safe(() => this.app.recordGame?.(this.game, true)); this._closeModal(true); if (!this.app.net) { this.game.spectate = true; safe(() => this.app.setPaused?.(false)); } this.toast?.(tr('👁 Tüm harita açıldı — izleme modu'), 'info'); });
    btn(tr('Ana Menü'), () => { this._closeModal(true); if (this.app.net) safe(() => this.app.leaveMultiplayer ? this.app.leaveMultiplayer() : this.app.net.close?.()); safe(() => this.app.toMenu?.()); this.showMenu(); });
    this.modalEl.append(m); this.modalEl.classList.remove('hidden');
  }
  // ------------------------------------------------------------------ technology tree
  _techBuildings() {
    const m = {};
    for (const bid of Object.keys(BUILDINGS)) for (const tid of BUILDINGS[bid].researches || []) (m[tid] = m[tid] || []).push(bid);
    return m;
  }
  // state of one tech for player 0: done | prog | lockAge | noBld | orphan | ok
  _techState(tid, owners) {
    const g = this.game, p = g.players[this._me()], t = TECHS[tid];
    if (p.techs?.has(tid)) return { k: 'done', txt: tr('✓ Araştırıldı') };
    const mine = safe(() => g.buildingsOf(this._me()), []);
    for (const b of mine) {
      const qi = (b.queue || []).findIndex((q) => q.kind === 'tech' && q.id === tid);
      if (qi === 0) return { k: 'prog', txt: tr('Araştırılıyor %') + Math.floor(this._qprog(b.queue[0]) * 100) };
      if (qi > 0) return { k: 'prog', txt: tr('Sırada') };
    }
    if (!safe(() => g.isUnlocked(this._me(), 'tech', tid), (p.age ?? 0) >= (t.age ?? 0))) return { k: 'lockAge', txt: ico('x-lock') + ' ' + (tr(AGES[t.age]?.name) || tr('Çağ ') + t.age) };
    if (!owners || !owners.length) return { k: 'orphan', txt: '—' };
    if (!mine.some((b) => b.done && owners.includes(b.type))) return { k: 'noBld', txt: ico('x-lock') + ' ' + owners.map((o) => tr(BUILDINGS[o]?.name) || o).join(' / ') + ' gerekli' };
    return { k: 'ok', txt: safe(() => g.canAfford(this._me(), t.cost), true) ? tr('Araştırılabilir') : tr('Yetersiz kaynak') };
  }
  _techClick(tid, owners) {
    const g = this.game, t = TECHS[tid], st = this._techState(tid, owners);
    if (st.k === 'done' || st.k === 'prog') { this._error(); return; }
    if (st.k === 'lockAge') { this._error(); this.toast(tr('⛔ Gerekli çağ: ') + (tr(AGES[t.age]?.name) || t.age), 'warn'); return; }
    if (st.k !== 'ok') { this._error(); this.toast(tr('⛔ Önce inşa et: ') + ((owners || []).map((o) => tr(BUILDINGS[o]?.name) || o).join(' / ') || tr('araştıran bina yok')), 'warn'); return; }
    if (!safe(() => g.canAfford(this._me(), t.cost), true)) { this._error(); this.toast(tr('⛔ Yetersiz kaynak: ') + tr(t.name), 'warn'); return; }
    const cands = safe(() => g.buildingsOf(this._me()), []).filter((b) => b.done && owners.includes(b.type)).sort((a, b) => (a.queue?.length || 0) - (b.queue?.length || 0));
    let ok = false;
    for (const b of cands) { const r = safe(() => g.research(b.id, tid), false); if (r !== false && r != null) { ok = true; break; } }
    if (ok) { this._click(); this.toast(`${t.icon || ico('x-tech')} ${tr('Araştırma başladı: {0}', tr(t.name))}`, 'info'); this.cardSig = null; this.selSig = null; }
    else { this._error(); this.toast(tr('⛔ Araştırma başlatılamadı: ') + tr(t.name), 'warn'); }
    this._refreshTech();
  }
  showTech() {
    if (!this.game || this.modalLocked) return;
    this.modalEl.innerHTML = '';
    const owners = this._techBuildings();
    const m = el('div', 'modal panel techmodal', `<h2>${ico('x-tech')} ${tr('Teknoloji Ağacı')}</h2><div class="techhead"></div>`);
    const ids = Object.keys(TECHS).filter((id) => !TECHS[id].legacy);   // (legacy: old saves only, e.g. Kervan)
    const cats = []; for (const id of ids) { const c = TECHS[id].cat || 'other'; if (!cats.includes(c)) cats.push(c); }
    cats.sort((a, b) => { const o = ['eco', 'mil', 'def']; const ia = o.indexOf(a), ib = o.indexOf(b); return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib); });
    const grid = el('div', 'techgrid');
    grid.style.gridTemplateColumns = `84px repeat(${AGES.length}, minmax(0, 1fr))`;
    grid.append(el('div', 'tgc'));
    this.techAgeEls = AGES.map((a, i) => { const h = el('div', 'tga', `<small>${tr('{0}. Çağ', i + 1)}</small>${esc(tr(a.name))}`); grid.append(h); return h; });
    this.techTiles = [];
    for (const c of cats) {
      grid.append(el('div', 'tgl', `<span>${CAT_ICON[c] || ico('x-tech')}</span>${esc(CAT_TR[c] || (c === 'other' ? tr('Diğer') : c))}`));
      for (let a = 0; a < AGES.length; a++) {
        const cell = el('div', 'tgcell');
        for (const id of ids) {
          const t = TECHS[id]; if ((t.cat || 'other') !== c || Math.max(0, Math.min(AGES.length - 1, t.age ?? 0)) !== a) continue;
          const ow = owners[id] || [];
          const node = el('button', 'tech', `<span class="ti">${t.icon || ico('x-tech')}</span><span class="tb"><span class="tnm">${esc(tr(t.name))}</span><span class="tcs"></span><span class="tst"></span></span>`);
          this._tip(node, () => ({ name: tr(t.name), cost: t.cost, time: t.time * QUEUE_TIME_MUL / ((this.game?.cfg?.sandbox ? 2 : 1) * (this.game?.eco ? this.game.eco() : 1)), desc: (tr(t.desc) || '') + (ow.length ? tr(' — Araştıran: ') + ow.map((o) => (BUILDINGS[o]?.icon || '') + ' ' + (tr(BUILDINGS[o]?.name) || o)).join(', ') : ''), check: () => { const s2 = this._techState(id, ow); return s2.k === 'ok' || s2.k === 'done' || s2.k === 'prog' ? { ok: true } : { ok: false, reason: tr('Gerekli: ') + stripIcons(s2.txt).replace(' gerekli', '') }; } }));
          node.onclick = () => this._techClick(id, ow);
          cell.append(node);
          this.techTiles.push({ id, ow, node, cs: node.querySelector('.tcs'), st: node.querySelector('.tst') });
        }
        grid.append(cell);
      }
    }
    m.append(grid);
    m.append(el('div', 'techlegend', `<span class="lg done">${tr('✓ Araştırıldı')}</span><span class="lg ok">${tr('Araştırılabilir')}</span><span class="lg prog">${tr('Araştırılıyor')}</span><span class="lg lock">${ico('x-lock')} ${tr('Önce binası gerekli')}</span><span class="lg">${tr('Sonraki çağların teknolojileri çağ atlayınca görünür')}</span>`));
    const b = el('button', 'mbtn small', tr('Kapat')); b.onclick = () => { this._click(); this._closeModal(); };
    m.append(b); this.modalEl.append(m); this.modalEl.classList.remove('hidden');
    this.techHeadEl = m.querySelector('.techhead');
    this._refreshTech();
  }
  _refreshTech() {
    const tiles = this.techTiles; if (!tiles || !this.game) return;
    if (!tiles.length || !tiles[0].node.isConnected) { this.techTiles = null; return; }
    const p = this.game.players[this._me()]; let done = 0, prog = 0, shown = 0;
    const age = p.age | 0;
    // techs of later ages are not shown at all: each age up reveals its column
    (this.techAgeEls || []).forEach((h, i) => { const fut = i > age; if (h._fut !== fut) { h._fut = fut; h.innerHTML = fut ? `<small>${tr('{0}. Çağ', i + 1)}</small>${ico('x-lock')} ?` : `<small>${tr('{0}. Çağ', i + 1)}</small>${esc(tr(AGES[i].name))}`; } });
    for (const t of tiles) {
      const later = (TECHS[t.id].age | 0) > age;
      if (t.node.hidden !== later) t.node.hidden = later;
      if (later) continue;
      shown++;
      const s2 = this._techState(t.id, t.ow);
      if (s2.k === 'done') done++; else if (s2.k === 'prog') prog++;
      const cls = 'tech ' + s2.k + (s2.k === 'ok' && s2.txt !== tr('Araştırılabilir') ? ' poor' : '');
      if (t.node.className !== cls) t.node.className = cls;
      if (t.st._txt !== s2.txt) { t.st._txt = s2.txt; t.st.innerHTML = keepIcons(esc(s2.txt)); }
      const ch = s2.k === 'done' ? '' : this._costHtml(TECHS[t.id].cost);
      if (t._ch !== ch) { t._ch = ch; t.cs.innerHTML = ch; }
    }
    const hd = tr('<b>{0} / {1}</b> araştırıldı', done, shown) + (prog ? tr(' · {0} sürüyor', prog) : '') + tr(' · Çağın: <b>{0}</b>', esc(tr(AGES[p.age]?.name) || ''));
    if (this.techHeadEl && this.techHeadEl._h !== hd) { this.techHeadEl._h = hd; this.techHeadEl.innerHTML = hd; }
    (this.techAgeEls || []).forEach((h, i) => { const c = 'tga' + (i === p.age ? ' cur' : i > p.age ? ' fut' : ''); if (h.className !== c) h.className = c; });
  }

  // ------------------------------------------------------------------ age up cinematic
  showAgeUp(age) {
    const a = AGES[age]; if (!a) return;
    this.ageUpEl?.remove();
    const offered = new Set(); for (const k of Object.keys(BUILD_CATS)) for (const id of BUILD_CATS[k].list) offered.add(id);
    const pick = (defs, flt) => Object.keys(defs).filter((id) => !defs[id].legacy && (defs[id].age ?? 0) === age && (!flt || flt(id))).map((id) => defs[id]);
    const rows = [[tr('Yeni Binalar'), pick(BUILDINGS, (id) => offered.has(id))], [tr('Yeni Birlikler'), pick(UNITS)], [tr('Yeni Teknolojiler'), pick(TECHS)]].filter((r) => r[1].length);
    let body = '';
    if (rows.length) {
      body = '<div class="aurows">' + rows.map(([lab, list], ri) => `<div class="aurow" style="animation-delay:${(1.0 + ri * 0.35).toFixed(2)}s"><div class="aul">${lab}</div><div class="aui">${list.slice(0, 14).map((d, di) => `<span class="auit" style="animation-delay:${(1.15 + ri * 0.35 + di * 0.05).toFixed(2)}s"><i>${d.icon || '✦'}</i><em>${esc(tr(d.name))}</em></span>`).join('')}${list.length > 14 ? `<span class="aumore">+${list.length - 14}</span>` : ''}</div></div>`).join('') + '</div>';
    } else {
      body = `<ul>${(a.unlockText || []).map((x) => tr(x)).map((t, i) => `<li style="animation-delay:${1.1 + i * 0.25}s">${esc(t)}</li>`).join('')}</ul>`;
    }
    const o = el('div', 'ageup long age-' + age, `<div class="rays"></div><div class="lab">${tr('Yeni bir çağ başlıyor')}</div><div class="big">${esc(tr(a.name).toLocaleUpperCase(loc()))}</div>${body}<div class="auskip">${tr('Geçmek için tıkla')}</div>`);
    for (let i = 0; i < 36; i++) {
      const s = el('span', 'spark');
      s.style.left = Math.random() * 100 + '%';
      s.style.animationDuration = 2 + Math.random() * 2.5 + 's';
      s.style.animationDelay = Math.random() * 3.5 + 's';
      o.append(s);
    }
    const close = () => { if (o._gone) return; o._gone = true; o.classList.add('out'); setTimeout(() => { o.remove(); if (this.ageUpEl === o) this.ageUpEl = null; }, 320); };
    o.addEventListener('mousedown', (ev) => { ev.stopPropagation(); close(); });
    this.root.append(o); this.ageUpEl = o;
    setTimeout(close, 6400);
  }

  // ------------------------------------------------------------------ multiplayer
  _myTeamPlayers() { const g = this.game, me = this._me(); return (g?.players || []).map((p, i) => (p.id ?? i)).filter((id) => this._ally(me, id)); }
  _winTeam() {
    const g = this.game; if (!g) return null;
    const ov = g.over || {}; const t = ov.winnerTeam ?? ov.winningTeam ?? ov.team;
    if (t != null) return t;
    const alive = new Set((g.players || []).map((p, i) => (p.defeated || p.left || p.spectator ? null : this._teamOf(p.id ?? i))).filter((x) => x != null && x >= 0));
    return alive.size === 1 ? [...alive][0] : null;
  }
  _mpWon(fallback) {
    const wt = this._winTeam();
    if (wt != null) return wt === this._teamOf(this._me());
    return !!fallback;
  }
  // the multiplayer name IS the profile name (src/profile.js keeps 'aevum.mpName' in sync)
  _mpName() { return safe(() => this.app.getProfile()?.name, '') || safe(() => localStorage.getItem('aevum.mpName'), '') || ''; }
  _mpUid() { return safe(() => this.app.getProfile()?.uid, null) || null; }
  // -> the stored name, or null (invalid: toasts why and keeps the old one)
  _setMpName(v) {
    const r = safe(() => this.app.renameProfile(v), null);
    if (r && r.ok) return r.profile.name;
    this.toast((r && r.error) || tr('Ad kaydedilemedi'), 'warn');
    return null;
  }
  // a NetSession under this account's verified identity (the relay checks the Google session: srv/identity.mjs)
  async _mpSession() {
    const cloud = this.app.cloud;
    if (!cloud || !cloud.loggedIn) throw new Error(tr('Çok oyunculu için Google ile giriş gerekli.'));
    let t;
    try { t = await cloud.relayTicket(); } catch (e) { throw new Error(tr('Kimliğin oyun sunucusunda doğrulanamadı: ') + (e?.message || e)); }
    // the build id (src/net/notice.js): a tab on old files must not play with new ones (that desyncs); the host
    // refuses joiners with another one (src/net/session.js)
    const notice = this.app.notice;
    if (notice) await notice.baseVer(3000);
    if (notice && notice.stale()) throw new Error(STALE_TEXT);
    // the poller's last answer (it asks every 20 s) is used as it is; only when that is old (the tab slept, the
    // server did not answer) is it asked again, alongside the session setup and for 3 s at most
    const verP = notice && !(typeof notice.fresh === 'function' && notice.fresh())
      ? Promise.race([Promise.resolve(notice.poll()).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]) : null;
    const baseVer = notice ? notice.base : null;
    if (baseVer && /^\d+\.\d+\.\d+-/.test(baseVer) && !baseVer.startsWith(LATEST + '-')) throw new Error(STALE_TEXT);
    const ver = baseVer || LATEST;
    const { NetSession } = await import('../net/session.js');
    const s = await NetSession.create('auto', { name: t.ident.name, uid: t.ident.uid, ident: t.ident, ver, ticket: (fresh) => cloud.relayTicket(fresh).then((x) => x.ticket) });
    if (verP) { await verP; if (notice.stale()) { safe(() => s.close()); throw new Error(STALE_TEXT); } }
    return s;
  }
  // the multiplayer menu is on screen: get ready in the background (the relay ticket, which transport reaches the
  // relay), so Oda Kur / Katıl do not wait for it after the click
  _mpWarm() {
    const cloud = this.app.cloud;
    if (!cloud || !cloud.loggedIn) return;
    safe(() => { Promise.resolve(cloud.relayTicket()).catch(() => {}); });
    import('../net/session.js').then((m) => m.NetSession.prewarm()).catch(() => {});
  }
  _menuMulti(errText) {
    if (!this._signedIn()) { this._menuMain(); return; }
    this._mpWarm();
    const box = this._menuBox(tr('<h2>Çok Oyunculu</h2><div class="mpnote">Bir oda kur, sağdaki listeden çevrimiçi oyuncuları davet et; daveti kabul eden lobine girer. Aynı takımda ya da karşı takımlarda oynayın, yapay zekâ rakipleri istediğin takıma ekle.</div>'));
    const p = safe(() => this.app.getProfile(), null);
    const who = el('div', 'mp-who');
    who.append(avatarEl(p?.avatar, p?.uid, 'av-sm'));
    const wn = el('span', 'mp-who-name'); wn.textContent = p?.name || ''; who.append(wn);
    const wt = el('span', 'acc-tp'); wt.textContent = tpText(safe(() => this.app.cloud.tp.tp, 0)); who.append(wt);
    const wh = el('small', 'prof-dim'); wh.textContent = tr('Lobide bu adla görünürsün (Profil ekranından değiştirilir).'); who.append(wh);
    box.append(who);
    const err = el('div', 'mperr' + (errText ? '' : ' hidden'), esc(errText || '')); box.append(err);
    const fail = (e) => { err.textContent = tr('Bağlantı hatası: ') + (e?.message || e || 'bilinmiyor'); err.classList.remove('hidden'); busy(false); };
    const btns = [];
    // (btns.cur: the pressed button, it shows the ring instead of fading; btns.joining: its room, the list is redrawn every 4 s)
    const busy = (b) => { btns.on = b; if (!b) btns.cur = btns.joining = null; btns.forEach((x) => { x.disabled = b && x !== btns.cur; if (!b) hideBusy(x); }); };
    const go = async (code, hostOpts) => {
      err.classList.add('hidden'); busy(true);
      this._closeLobby();
      try {
        const s = await this._mpSession();
        if (!box.isConnected) { safe(() => s.close?.()); return; }
        if (code) await s.join(code); else await s.host(hostOpts);
        if (!box.isConnected) { safe(() => s.close?.()); return; }
        this.showLobby(s);
      } catch (e) { if (box.isConnected) fail(e); }
    };
    const hostRow = el('div', 'mp-hostrow');
    const pubBtn = el('button', 'mbtn primary', tr('Oda Kur')); pubBtn.type = 'button';
    pubBtn.onclick = () => { this._click(); btns.cur = pubBtn; showBusy(pubBtn); go(null, { private: false }); };
    const privBtn = el('button', 'mbtn', tr('Özel Oda Kur')); privBtn.type = 'button';
    privBtn.title = tr('Oda listesinde görünmez; yalnızca davet veya oda koduyla katılınabilir.');
    privBtn.onclick = () => { this._click(); btns.cur = privBtn; showBusy(privBtn); go(null, { private: true }); };
    hostRow.append(pubBtn, privBtn);
    box.append(hostRow);
    btns.push(pubBtn, privBtn);
    const codeRow = el('form', 'mp-coderow');
    const codeInp = el('input', 'mpinput mp-codeinp'); codeInp.maxLength = 5; codeInp.autocomplete = 'off'; codeInp.spellcheck = false;
    codeInp.placeholder = tr('Oda kodu ile katıl (5 karakter)');
    codeInp.onkeydown = (ev) => ev.stopPropagation();
    codeInp.oninput = () => { codeInp.value = codeInp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); };
    const codeBtn = el('button', 'mbtn small', tr('Kodla Katıl')); codeBtn.type = 'submit';
    codeRow.onsubmit = (ev) => {
      ev.preventDefault();
      const c = codeInp.value.trim().toUpperCase();
      if (c.length !== 5) { err.textContent = tr('Oda kodu 5 karakter olmalı.'); err.classList.remove('hidden'); codeInp.focus(); return; }
      this._click(); btns.cur = codeBtn; showBusy(codeBtn); go(c);
    };
    codeRow.append(codeInp, codeBtn);
    box.append(codeRow);
    btns.push(codeBtn);
    this._mbtn(box, tr('Arkadaşlar · Davet Et'), () => import('./friends-ui.js').then((m) => m.menuFriends(this)));
    // continue a saved multiplayer match (src/ui/mp-resume.js)
    btns.push(this._mbtn(box, tr('Kayıtlı Maça Devam Et'), () => import('./mp-resume.js').then((m) => m.menuResume(this)).catch((e) => fail(e))));
    this._mpRooms(box, go, btns);
    this._mbtn(box, tr('Geri'), () => this._menuMain());
    this._onlinePanel(box);
  }
  // the open rooms (server.js /mp/rooms: still in their lobby, not full), each with Katıl (the join-by-code flow);
  // refreshed every few seconds while this menu is on screen
  _mpRooms(box, go, btns) {
    const cloud = this.app.cloud;
    if (!cloud?.openRooms) return;
    const wrap = el('div', 'mp-rooms');
    const head = el('div', 'op-head'), count = el('span', 'op-count', '…');
    head.append(el('span', 'op-title', tr('Açık Odalar')), count);
    const list = el('div', 'op-list');
    list.textContent = tr('Yükleniyor...');
    list.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
    wrap.append(head, list); box.append(wrap);
    const SIZE_TR = { 192: tr('Minik'), 256: tr('Küçük'), 320: tr('Orta'), 384: tr('Büyük'), 448: tr('Çok Büyük'), 512: tr('Dev') };
    let rooms = null, seq = 0;
    const dedupe = (arr) => {
      const seenCode = new Set(), seenHost = new Set(), out = [];
      for (const rm of Array.isArray(arr) ? arr : []) {
        if (!rm || !rm.code || seenCode.has(rm.code)) continue;
        if (rm.uid && seenHost.has(rm.uid)) continue;
        seenCode.add(rm.code);
        if (rm.uid) seenHost.add(rm.uid);
        out.push(rm);
      }
      return out;
    };
    const draw = () => {
      count.textContent = String(rooms.length);
      list.textContent = '';
      if (!rooms.length) { list.append(el('div', 'prof-dim op-empty', tr('Şu an açık oda yok. Bir oda kur, burada herkese görünsün.'))); return; }
      for (const rm of rooms) {
        const r = el('div', 'op-row');
        const av = el('span', 'fr-av'); av.append(avatarEl(rm.av, rm.uid, 'av-sm'));
        const t = el('span', 'fr-txt'), nm = el('b', 'fr-name'), sub = el('small', 'fr-sub');
        nm.textContent = rm.host || tr('Oyuncu');
        sub.textContent = (rm.n | 0) + ' oyuncu · ' + (rm.slots | 0) + '/' + (rm.max | 0) + ' yer' + (rm.map ? ' · ' + (MAP_TYPE_TR[rm.map] || rm.map) : '') + (SIZE_TR[rm.size] ? ' · ' + SIZE_TR[rm.size] : '');
        t.append(nm, sub); r.append(av, t);
        const b = el('button', 'mbtn small op-inv', tr('Katıl')); b.type = 'button';
        if (btns.on && btns.joining === rm.code) { btns.cur = b; showBusy(b); } else b.disabled = !!btns.on;
        b.title = tr('Odaya katıl');
        b.onclick = () => { this._click(); btns.cur = b; btns.joining = rm.code; withBusy(b, () => go(rm.code)); };
        btns.push(b); r.append(b); list.append(r);
      }
    };
    const load = async () => {
      const my = ++seq;
      let got;
      try { got = (await cloud.openRooms()).rooms; } catch (e) { if (!rooms && my === seq) { list.textContent = String(e?.message || e); count.textContent = '-'; } return; }
      if (!wrap.isConnected || my !== seq) return;
      for (let i = btns.length - 1; i >= 0; i--) if (!btns[i].isConnected || btns[i].closest('.mp-rooms') === wrap) btns.splice(i, 1);
      rooms = dedupe(got); draw();
    };
    load();
    const timer = setInterval(() => { if (!wrap.isConnected) { clearInterval(timer); return; } load(); }, 4000);
  }
  // the online players list and chat panel next to this menu box while it is shown.
  // In a room (roomChat provided): online players leftmost, tabbed room/general chat to its right, lobby box right.
  _onlinePanel(box, roomChat) {
    // (owner 2026-11-20: one block, not two panels far apart) the box and the list side by side, same height
    import('./online-ui.js').then((m) => {
      if (!box.isConnected || this.menuEl.querySelector('.online-panel')) return;
      const wrap = el('div', 'mp-wrap' + (roomChat ? ' mp-lobby' : ''));
      box.replaceWith(wrap);
      if (roomChat) {
        wrap.append(m.onlinePanel(this));
        safe(() => wrap.append(lobbyChatPanel(this, roomChat)));
        wrap.append(box);
      } else {
        wrap.append(box, m.onlinePanel(this));
        safe(() => wrap.append(gchatPanel(this)));   // (owner 2026-11-26) the general chat here too
      }
    }).catch((e) => console.warn(e));
  }
  showLobby(session) {
    this._closeLobby(session);
    // a continued (saved) match has its own lobby
    if (session?.state?.resume) { this.lobbySession = session; import('./mp-resume.js').then((m) => m.showResumeLobby(this, session)).catch((e) => this._menuMulti(String(e?.message || e))); return; }
    this.mode = 'menu';
    this.menuEl.classList.remove('hidden'); this.hudEl.classList.add('hidden');
    this.lobbySession = session;
    const box = this._menuBox('', null, { keepLobby: true });
    box.classList.add('lobby');
    const myPeer = () => session.transport?.id ?? session.peerId ?? session.id;
    let state = session.state || session.lobby || null, left = false, starting = false;
    const chatLog = [];
    const head = el('div', 'lb-head');
    const body = el('div', 'lb-body');
    const foot = el('div', 'lb-foot');
    // online friends with "Davet Et" (the code below works as before)
    const inv = el('div', 'lb-invite-slot');
    import('./friends-ui.js').then((m) => { if (this.lobbySession === session) inv.append(m.lobbyInvites(this, session)); }).catch(() => {});
    this._lobbyNoteEl = el('div', 'mperr prof-ok hidden');
    const scroll = el('div', 'lb-scroll');
    scroll.append(body, inv);
    box.append(head, this._lobbyNoteEl, scroll, foot);
    const sendChat = (t) => { t = String(t || '').trim(); if (!t) return; safe(() => (session.chat || session.sendChat || session.say)?.call(session, t)); };
    const roomChat = { log: chatLog, send: sendChat, refresh: null };
    const call = (fn, ...a) => { this._click(); safe(() => { const r = session[fn]?.(...a); if (r?.catch) r.catch(() => {}); }); };
    const sel = (opts, val, onch, cls = '') => {
      const s = el('select', 'mpsel ' + cls);
      for (const [v, t] of opts) { const o = el('option', '', esc(t)); o.value = String(v); if (String(v) === String(val)) o.selected = true; s.append(o); }
      s.onchange = () => onch(s.value); s.onkeydown = (ev) => ev.stopPropagation(); return s;
    };
    const TEAMS = [1, 2, 3, 4, 5, 6, 7, 8].map((t) => [t, tr('Takım ') + t]);
    const TEAMS_H = [...TEAMS, [0, tr('İzle')]];
    const DIFF = [['easy', tr('Kolay')], ['normal', tr('Normal')], ['hard', tr('Zor')]];
    const cloud = this.app.cloud, friendFbs = new Set();
    // the host re-broadcasts the lobby every 2 s: only rebuild when it changed, and keep the
    // "add AI" picks and a half-typed name across rebuilds
    let aTeam = 2, aDiff = 'normal', lastKey = null, nameDraft = null;
    if (cloud && cloud.loggedIn) safe(() => cloud.friends().then((l) => { for (const f of l || []) if (f && f.fb) friendFbs.add(f.fb); lastKey = null; render(); }).catch(() => {}));
    const render = () => {
      if (left || this.lobbySession !== session) return;
      const st = state || {}, slots = st.slots || [], me = myPeer();
      let key = null; try { key = JSON.stringify([st, me, session.isHost]); } catch (e) { /* ignore */ }
      if (key != null && key === lastKey) return;
      lastKey = key;
      const nmFocused = !!(document.activeElement && document.activeElement.classList?.contains('lb-myname'));
      const host = session.isHost ?? (st.hostPeer != null && st.hostPeer === me);
      const priv = st.listed === false;
      const roomCode = st.code || session.room || '';
      head.innerHTML = '<div class="lb-head-row"><h2>' + tr('Lobi') + '</h2></div><div class="lb-hint">' + (priv ? tr('Özel oda: listede görünmez, yalnızca davet veya oda koduyla katılınabilir.') : tr('Soldaki listeden çevrimiçi oyuncuları davet et; daveti kabul eden lobine girer.')) + '</div>';
      const hrow = head.querySelector('.lb-head-row');
      if (roomCode) {
        const cb = el('button', 'lb-code' + (priv ? ' priv' : ''), (priv ? '🔒 ' + tr('Özel Oda') + ' · ' : '') + tr('Kod: {0}', roomCode));
        cb.type = 'button'; cb.title = tr('Oda kodunu kopyala');
        cb.onclick = () => {
          this._click();
          try { navigator.clipboard?.writeText(roomCode); } catch (e) { /* ignore */ }
          this._lobbyNote(tr('Oda kodu kopyalandı: {0}', roomCode));
        };
        hrow.append(cb);
      }
      hrow.append(this._lobbySettingsBtn());
      body.innerHTML = '';
      const list = el('div', 'lb-slots');
      slots.forEach((s, i) => {
        const mine = s.kind === 'human' && s.peer != null && s.peer === me;
        const row = el('div', 'lb-slot ' + (s.spectator ? 'spectator' : 'team' + (s.team || 1)) + (mine ? ' mine' : ''));
        row.append(el('span', 'lb-sw', ''));
        row.lastChild.style.background = s.spectator ? '#9ab0c8' : hex(PLAYER_COLORS[i] ?? 0xffffff);
        if (s.kind === 'human') row.append(avatarEl(s.av, s.uid, 'av-sm'));
        row.append(el('span', 'lb-name', esc(pn(s.name) || (s.kind === 'ai' ? tr('Yapay Zekâ') : tr('Oyuncu'))) + (s.peer && s.peer === st.hostPeer ? ' <small>' + ico('x-crown') + '</small>' : '') + (mine ? ' <small>' + tr('(sen)') + '</small>' : '')));
        // (owner 2026-12-04) another player's name opens their card: profile and 'Mesaj Gönder'
        if (s.kind === 'human' && !mine && s.fb && /^[A-Za-z0-9]{1,128}$/.test(s.fb)) import('./friends-ui.js').then((f) => f.openable(this, [row.querySelector('.lb-name')], { fb: s.fb, name: s.name, av: s.av, uid: s.uid, tp: s.tp })).catch(() => {});
        if (s.kind === 'human' && s.tp != null) row.append(el('span', 'lb-tp', tr('Sv ') + levelOf(s.tp).level + ' · ' + esc(tpText(s.tp))));
        row.append(el('span', 'lb-kind ' + s.kind, s.kind === 'ai' ? tr('Yapay Zekâ') : tr('İnsan')));
        const canTeam = mine || (host && s.kind === 'ai');
        if (canTeam) row.append(sel(s.kind === 'human' ? TEAMS_H : TEAMS, s.spectator ? 0 : (s.team || 1), (v) => (mine ? call('setTeam', +v) : call('setSlot', i, { team: +v })), 'lb-team'));
        else row.append(el('span', 'lb-teamtag', s.spectator ? tr('İzle') : tr('Takım ') + esc(s.team || 1)));
        if (s.kind === 'ai') {
          if (host) row.append(sel(DIFF, s.difficulty || 'normal', (v) => call('setSlot', i, { difficulty: v })));
          else row.append(el('span', 'lb-teamtag', (DIFF.find((d) => d[0] === s.difficulty) || DIFF[1])[1]));
          if (host) { const rm = el('button', 'lb-x', '✕'); rm.title = tr('Kaldır'); rm.onclick = () => call('removeSlot', i); row.append(rm); }
        } else {
          const isReady = s.ready || (s.peer && s.peer === st.hostPeer);
          row.append(el('span', 'lb-ready' + (isReady ? ' on' : ''), isReady ? tr('✔ Hazır') : tr('Bekliyor')));
          if (!mine && cloud && cloud.loggedIn && s.fb && s.fb !== cloud.user?.uid) {
            const isFr = friendFbs.has(s.fb);
            const af = el('button', 'mbtn small lb-addf', isFr ? tr('✔ Arkadaşın') : tr('+ Arkadaş Ekle'));
            af.type = 'button'; af.disabled = isFr;
            af.onclick = () => {
              this._click();
              withBusy(af, async () => {
                const r = await cloud.addFriend({ fb: s.fb, name: s.name, avatar: s.av || null });
                if (!r || !r.ok) { this._lobbyNote((r && r.error) || tr('Hata')); return; }
                friendFbs.add(s.fb); af.textContent = tr('✔ Arkadaşın'); af.disabled = true;
                this._lobbyNote(tr('{0} arkadaş listene eklendi.', pn(s.name)));
              });
            };
            row.append(af);
          }
          if (host && !mine) { const rm = el('button', 'lb-x', '✕'); rm.title = tr('Odadan çıkar'); rm.onclick = () => call('removeSlot', i); row.append(rm); }
        }
        list.append(row);
      });
      body.append(list);
      if (host) {
        const add = el('div', 'lb-add');
        add.append(el('span', '', tr('Yapay zekâ ekle:')), sel(TEAMS, aTeam, (v) => { aTeam = +v; }), sel(DIFF, aDiff, (v) => { aDiff = v; }));
        const ab = el('button', 'mbtn small', tr('+ Ekle')); ab.disabled = slots.length >= 8;
        ab.onclick = () => call('addAI', aTeam, aDiff); add.append(ab); body.append(add);
        const sets = st.settings || {}, sg = el('div', 'lb-settings');
        const activeN = slots.filter((s) => !s.spectator).length;
        body.append(this._lobbyMap(sets, activeN, (t) => call('setSettings', { mapType: t })));
        const srow = (lab, node) => { const r = el('div', 'frow', `<label>${lab}</label>`); r.append(node); sg.append(r); };
        srow(tr('Harita Boyutu'), sel([[192, tr('Minik')], [256, tr('Küçük')], [320, tr('Orta')], [384, tr('Büyük')], [448, tr('Çok Büyük')], [512, tr('Dev')]], sets.mapSize ?? 320, (v) => call('setSettings', { mapSize: +v })));
        srow(tr('İklim'), sel(CLIMATE_OPTS, sets.climate ?? 'random', (v) => call('setSettings', { climate: v })));
        srow(tr('Başlangıç Kaynakları'), sel([['low', tr('Düşük')], ['normal', tr('Normal')], ['high', tr('Yüksek')]], sets.startRes ?? 'normal', (v) => call('setSettings', { startRes: v })));
        srow(tr('Başlangıç Çağı'), sel(AGES.map((a, j) => [j, tr(a.name)]), sets.startAge ?? 0, (v) => call('setSettings', { startAge: +v })));
        srow(tr('Harita'), sel([['explored', tr('Keşfedilmiş')], ['dark', tr('Karanlık')]], sets.fog ?? 'explored', (v) => call('setSettings', { fog: v })));
        srow(tr('Barış Süresi'), sel(PEACE_UI_OPTS, sets.peaceTime ?? 0, (v) => call('setSettings', { peaceTime: +v })));
        srow(tr('Oyun Hızı'), sel(SPEED_UI_OPTS, sets.ecoSpeed ?? 1, (v) => call('setSettings', { ecoSpeed: +v })));
        srow(tr('Oda Listesi'), sel([['1', tr('Herkese açık')], ['0', tr('Özel Oda (sadece davet / kodla)')]], st.listed === false ? '0' : '1', (v) => call('setListed', v === '1')));
        body.append(sg);
      } else {
        const sets = st.settings || {}, activeN = slots.filter((s) => !s.spectator).length;
        body.append(this._lobbyMap(sets, activeN, null));
        body.append(el('div', 'lb-hint', `${tr('Harita:')} ${esc(({ 192: tr('Minik'), 256: tr('Küçük'), 320: tr('Orta'), 384: tr('Büyük'), 448: tr('Çok Büyük'), 512: tr('Dev') })[sets.mapSize] || sets.mapSize || '-')} · ${tr('Tür:')} ${MAP_TYPE_TR[sets.mapType || 'river'] || '-'} · ${tr('İklim:')} ${(CLIMATE_OPTS.find((c) => c[0] === (sets.climate || 'random')) || CLIMATE_OPTS[0])[1]} · ${tr('Kaynak:')} ${({ low: tr('Düşük'), normal: tr('Normal'), high: tr('Yüksek') })[sets.startRes] || '-'} · ${tr('Çağ:')} ${tr(AGES[sets.startAge ?? 0]?.name) || '-'} · ${tr('Barış:')} ${(PEACE_UI_OPTS.find((c) => c[0] === (sets.peaceTime || 0)) || PEACE_UI_OPTS[0])[1]} · ${tr('Hız:')} ${(SPEED_UI_OPTS.find((c) => c[0] === (sets.ecoSpeed || 1)) || SPEED_UI_OPTS[2])[1]}`));
      }
      foot.innerHTML = '';
      const mySlot = slots.find((s) => s.kind === 'human' && s.peer === me);
      if (!session.verified) {
        // (only an unverified transport lets the name be typed here; with the relay the account's name is used)
        const nm = el('input', 'mpinput lb-myname'); nm.maxLength = 20; nm.value = mySlot?.name || this._mpName();
        nm.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') nm.blur(); };
        nm.oninput = () => { nameDraft = nm.value; };
        nm.onchange = () => { nameDraft = null; const v = nm.value.trim(); if (!v || v === mySlot?.name) return; const n = this._setMpName(v); if (!n) { nm.value = mySlot?.name || this._mpName(); return; } nm.value = n; call('setName', n); };
        foot.append(nm);
        if (nmFocused) { if (nameDraft != null) nm.value = nameDraft; nm.focus(); }
      }
      if (mySlot && !host) {
        const rd = el('button', 'mbtn small' + (mySlot.ready ? ' on' : ''), mySlot.ready ? tr('✔ Hazırım') : tr('Hazırım'));
        rd.onclick = () => call('setReady', !mySlot.ready); foot.append(rd);
      }
      let whyStart = '';
      if (host) {
        const c = typeof session.canStart === 'function' ? safe(() => session.canStart(), null) : null;
        let okStart;
        if (c) { okStart = !!c.ok; whyStart = c.reason || ''; }
        else {
          const others = slots.filter((s) => s.kind === 'human' && s.peer !== st.hostPeer), activeSlots = slots.filter((s) => !s.spectator), teams = new Set(activeSlots.map((s) => s.team || 1));
          const notReady = others.filter((s) => !s.ready);
          okStart = activeSlots.length >= 2 && teams.size >= 2 && !notReady.length;
          whyStart = activeSlots.length < 2 ? tr('En az 2 oyuncu gerekli.') : teams.size < 2 ? tr('En az iki farklı takım olmalı.') : notReady.length ? tr('Hazır olmayan: {0}', notReady.map((s) => s.name).join(', ')) : '';
        }
        const sb = el('button', 'mbtn small primary', tr('Başlat')); sb.disabled = !okStart;
        sb.title = okStart ? '' : whyStart;
        // (the match is built in the same task as the start: the pressed button and its ring are painted first)
        if (starting) showBusy(sb);
        sb.onclick = () => {
          if (starting) return;
          this._click(); starting = true; showBusy(sb);
          afterPaint().then(() => {
            starting = false;
            if (left || this.lobbySession !== session) return;
            call('start');
            if (this.lobbySession === session && this.mode === 'menu') render();
          });
        };
        foot.append(sb);
        if (okStart) whyStart = '';
      }
      const lv = el('button', 'mbtn small', tr('Ayrıl'));
      lv.onclick = () => { this._click(); left = true; this.lobbySession = null; safe(() => session.close?.()); this._menuMulti(); };
      foot.append(lv);
      if (whyStart) foot.append(el('span', 'lb-why', esc(whyStart)));
    };
    const on = (n, fn) => safe(() => session.on?.(n, (p) => { if (!left) safe(() => fn(p || {})); }));
    on('lobby', (s) => { state = s; if (this.lobbySession === session && this.mode === 'menu') render(); });
    on('chat', (m) => { chatLog.push(Object.assign({ t: Date.now() }, m)); if (this.lobbySession === session && this.mode === 'menu') roomChat.refresh?.(); else if (this.app.net === session) this._chatPush(m); });
    on('start', (p) => { if (this.lobbySession !== session) return; this.lobbySession = null; safe(() => this.app.startMultiplayer?.(session, p.cfg)); });
    // in-game stall / resume / desync / peerLeft banners are routed by app.startMultiplayer (main.js)
    on('closed', (p) => { if (this.lobbySession === session) { this.lobbySession = null; this._menuMulti(p?.reason === 'kicked' ? tr('Oda kurucusu seni odadan çıkardı.') : tr('Bağlantı kapandı.')); } else if (this.app.net === session) this.toast(tr('⚠ Ağ bağlantısı kapandı'), 'warn'); });
    render();
    this._onlinePanel(box, roomChat);
  }
  // a green line at the top of the lobby (e.g. "X davet edildi")
  _lobbyNote(text) { const n = this._lobbyNoteEl; if (!n || !n.isConnected) return; n.textContent = String(text || ''); n.classList.toggle('hidden', !text); }
  // a friend invited us into his room: a card with Katıl / Reddet (src/ui/friends-ui.js)
  showInvite(m) {
    if (this.settings?.blockInvites) return;
    if (this._isInMultiplayer()) return;
    import('./friends-ui.js').then((x) => x.showInvite(this, m)).catch((e) => console.warn(e));
  }
  _clearPlayerBanner() {
    if (this._plBannerT) { clearTimeout(this._plBannerT); this._plBannerT = 0; }
    if (this._plBannerEl) { this._plBannerEl.remove(); this._plBannerEl = null; }
  }
  showPlayerBanner(name, kind = 'defeated', color = null) {
    const host = this.hudEl || this.root;
    if (!host) return;
    const nm = String(name || tr('Bir oyuncu'));
    const text = kind === 'surrendered'
      ? tr('{0} teslim oldu!', nm)
      : kind === 'left'
        ? tr('{0} oyundan ayrıldı!', nm)
        : tr('{0} yenildi!', nm);
    if (this._plBannerT) { clearTimeout(this._plBannerT); this._plBannerT = 0; }
    if (!this._plBannerEl || !this._plBannerEl.isConnected) {
      this._plBannerEl = el('div', 'plbanner panel');
      host.append(this._plBannerEl);
    }
    const b = this._plBannerEl;
    b.className = 'plbanner panel ' + kind;
    const dot = color != null ? `<i class="plb-dot" style="background:${typeof color === 'number' ? hex(color) : esc(String(color))}"></i>` : '';
    b.innerHTML = `${dot}<span class="plb-txt">${esc(text)}</span>`;
    void b.offsetWidth;
    b.classList.add('show');
    this._plBannerT = setTimeout(() => {
      if (this._plBannerEl !== b) return;
      b.classList.remove('show');
      b.classList.add('out');
      this._plBannerT = setTimeout(() => { if (this._plBannerEl === b) this._clearPlayerBanner(); }, 350);
    }, 4500);
  }
  _clearNetBanner() {
    if (this._netTimer) { clearTimeout(this._netTimer); this._netTimer = 0; }
    if (this.netEl) { this.netEl.remove(); this.netEl = null; }
    this._netType = ''; this._netWait = null;
  }
  netStatus(st) {
    st = st || {};
    if (st.type === 'resume') { this._clearNetBanner(); return; }
    if (st.type === 'chat') return;   // chat is toasted by the lobby session's 'chat' handler
    if (st.type === 'peerLeft' || st.type === 'desync') {
      this.toast((st.type === 'desync' ? '⚠ ' : '👋 ') + (st.text || ''), 'warn');
      if (st.type === 'peerLeft') {
        // if we were only waiting on the player who just left, clear the stall banner right away
        if (this.netEl && this._netType === 'stall' && Array.isArray(this._netWait) && this._netWait.length <= 1 && (!this._netWait.length || this._netWait[0] === st.name)) this._clearNetBanner();
        const nm = st.name || tr('Bir oyuncu');
        if (!this._leftBannered) this._leftBannered = new Set();
        this._leftBannered.add(nm);
        const pid = st.pid != null ? st.pid : (this.app?.game?.players || []).findIndex((x) => x && x.name === nm);
        this.showPlayerBanner(nm, 'left', pid >= 0 ? (PLAYER_COLORS[pid] ?? null) : null);
        return;
      }
    }
    if (this._netTimer) { clearTimeout(this._netTimer); this._netTimer = 0; }
    if (!this.netEl) { this.netEl = el('div', 'netbanner panel'); this.root.append(this.netEl); }
    this._netType = st.type || '';
    this._netWait = Array.isArray(st.waitingFor) ? st.waitingFor.slice() : null;
    this.netEl.className = 'netbanner panel ' + this._netType;
    this.netEl.textContent = '';
    this.netEl.append(el('span', 'netbanner-txt', esc(st.text || tr('Bekleniyor…'))));
    if (st.type === 'desync' || st.type === 'closed') {
      const x = el('button', 'netbanner-x', '×');
      x.type = 'button'; x.title = tr('Kapat'); x.setAttribute('aria-label', tr('Kapat'));
      x.onclick = () => this._clearNetBanner();
      this.netEl.append(x);
    }
    if (st.type === 'desync' && st.sticky) this.netEl.classList.add('sticky');
    else if (st.type === 'desync') { const n = this.netEl; this._netTimer = setTimeout(() => { if (this.netEl === n) this._clearNetBanner(); }, 6000); }
  }
  // ------------------------------------------------------------------ in-game chat (multiplayer; single player: @claude feedback only)
  _chatAllowed() { return this.mode === 'hud' && (!!this.app.net || (!!this.game && !this.app.demo)); }
  _chatKey() { return this.app.net || this.game || null; }
  // Docked at the left edge between the scoreboard and the minimap. Closed: the last <=6 lines float
  // there and fade ~12 s after arriving. Open (Enter / 💬): glass panel with the whole match history + input.
  _chatEnsure() {
    if (!this.app.net && !(this.game && !this.app.demo)) return null;
    if (!this.chatDock) {
      const d = el('div', 'chatdock hidden');
      // (owner 2026-11-25: on a small window the dock sat over the bottom-left block) place it at once and on every resize,
      // not only on the next half-second HUD tick
      if (!this._clearRz) { this._clearRz = () => { this._clearSig = null; this._clearDirty = false; this._chatPosDirty = true; safe(() => this._clearTop()); }; window.addEventListener('resize', this._clearRz); }
      requestAnimationFrame(() => this._clearRz());
      const head = el('div', 'chathead');
      const tg = el('button', 'chattoggle', '💬<span class="chatbadge hidden"></span>');
      tg.title = tr('Sohbet (Enter)');
      tg.onmousedown = (ev) => ev.preventDefault();   // keep focus in the input while open
      tg.onclick = () => { this._click(); if (this.chatOpen) this.closeChat(); else this.openChat(); };
      // (no download button any more, 2026-11-17: the logs are read from Firestore, tools/read-chatlog.mjs)
      head.append(tg, el('span', 'chattitle', tr('Sohbet · Enter: gönder · Esc: kapat')));
      // (owner 2026-12-12: "oyundayken de mesajlaşabilsinler, dm ve genel sohbet; açılır kapanır, oyuna etki etmeyecek")
      // signed in: the general chat as a drawer on the right and the messages window, over the game, which keeps running
      if (this._signedIn()) {
        const mk = (txt, title, fn) => { const b = el('button', 'chattoggle chatx', txt); b.type = 'button'; b.title = title; b.onmousedown = (ev) => ev.preventDefault(); b.onclick = () => { this._click(); fn(); }; return b; };
        head.insertBefore(mk('🌐', tr('Genel Sohbet'), () => this._hudGchat()), head.children[1]);
        head.insertBefore(mk('✉', tr('Mesajlar'), () => import('./dm-ui.js').then((m) => m.openMessages(this)).catch((e) => console.warn('[dm]', e))), head.children[2]);
      }
      const feed = el('div', 'chatfeed', '<div class="cspacer"></div>');
      const row = el('div', 'chatin');
      const mode = el('button', 'chatmode hidden', tr('Herkes')); mode.type = 'button';
      mode.title = tr('Sohbet kanalı: Herkes / Takım (Tab ile değiştir, ya da /t mesaj)');
      mode.onmousedown = (ev) => ev.preventDefault();
      mode.onclick = () => { this._click(); this._setChatTeam(!this._chatTeam); i.focus(); };
      const i = el('input', 'mpinput'); i.maxLength = FB_MAX; i.placeholder = tr('Mesaj yaz… (@claude: hata / öneri bildir)'); i.autocomplete = 'off'; i.spellcheck = false;
      // 📷: attach a screenshot of the game to the next @claude line (2026-11-25)
      const cam = el('button', 'chatshot', '📷'); cam.type = 'button'; cam.title = tr('Ekran görüntüsü ekle (yalnız @claude mesajlarına)');
      cam.setAttribute('aria-pressed', 'false');
      cam.onmousedown = (ev) => ev.preventDefault();
      cam.onclick = () => { this._click(); this._chatShot = !this._chatShot; cam.classList.toggle('on', this._chatShot); cam.setAttribute('aria-pressed', String(this._chatShot)); i.focus(); };
      row.append(mode, withMention(i), cam);
      d.append(head, feed, row);
      const stop = (ev) => ev.stopPropagation();
      i.addEventListener('keyup', stop); i.addEventListener('keypress', stop);
      i.onkeydown = (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Tab' && this._canTeamChat()) {
          ev.preventDefault();
          this._setChatTeam(!this._chatTeam);
          return;
        }
        if (ev.key === 'Enter') {
          ev.preventDefault();
          const raw = i.value.trim();
          if (!raw) { this.closeChat(); return; }
          const lim = chatMax(raw);
          if (raw.length > lim) { this.toast(tr('{0} karakter sınırı aşıldı ({1} fazla)', lim, raw.length - lim), 'warn'); return; }
          const t = clipChat(raw);
          if (this._chatSend(t)) { i.value = ''; this.closeChat(); }
        } else if (ev.key === 'Escape') { ev.preventDefault(); this.closeChat(); }
      };
      i.onblur = () => setTimeout(() => { if (this.chatOpen && document.activeElement !== i && !this._chatHover) this.closeChat(); }, 150);
      d.onmouseenter = () => { this._chatHover = true; };
      d.onmouseleave = () => { this._chatHover = false; if (this.chatOpen && document.activeElement !== i) this.closeChat(); };
      d.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
      window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && this.chatOpen && document.activeElement !== i) this.closeChat(); }, true);
      this.hudEl.append(d);
      Object.assign(this, { chatDock: d, chatFeed: feed, chatInput: i, chatModeBtn: mode, chatBadge: tg.querySelector('.chatbadge') });
      this.chatOpen = false; this.chatUnread = 0; this._chatTeam = false;
      this._syncChatMode();
    }
    if (this._chatSess !== this._chatKey()) this._chatReset();
    return this.chatDock;
  }
  // the Genel Sohbet drawer in a match (toggle): the same panel as the main menu's, with a close button
  _hudGchat() {
    const old = this.hudEl.querySelector('.hud-gchat');
    if (old) { old.remove(); return; }
    const w = el('div', 'hud-gchat');
    const x = el('button', 'hud-gchat-x', '✕'); x.type = 'button'; x.title = tr('Kapat'); x.onclick = () => { this._click(); w.remove(); };
    w.append(x);
    safe(() => w.append(gchatPanel(this)));
    w.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
    for (const k of ['keydown', 'keyup', 'keypress']) w.addEventListener(k, (ev) => { if (ev.key !== 'Escape') ev.stopPropagation(); else if (k === 'keydown') w.remove(); });
    w.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.hudEl.append(w);
  }
  _canTeamChat() {
    const s = this.app?.net, g = this.game;
    if (!s || !g || !g.mp) return false;
    const p = g.players?.[this._me()];
    return !!(p && !p.spectator);
  }
  _setChatTeam(on) {
    this._chatTeam = !!on && this._canTeamChat();
    this._syncChatMode();
  }
  _syncChatMode() {
    const can = this._canTeamChat();
    if (!can) this._chatTeam = false;
    const b = this.chatModeBtn, i = this.chatInput;
    if (b) {
      b.classList.toggle('hidden', !can);
      b.classList.toggle('team', !!this._chatTeam);
      b.textContent = this._chatTeam ? tr('Takım') : tr('Herkes');
      b.setAttribute('aria-pressed', String(!!this._chatTeam));
    }
    if (i) {
      i.placeholder = this._chatTeam
        ? tr('Takıma yaz… (Tab: Herkes)')
        : (can ? tr('Mesaj yaz… (Tab: Takım · @claude: hata / öneri)') : tr('Mesaj yaz… (@claude: hata / öneri bildir)'));
    }
  }
  _chatReset() {
    this._chatSess = this._chatKey(); this.chatLog = []; this.chatUnread = 0; this._chatTeam = false;
    if (this.chatFeed) this.chatFeed.innerHTML = '<div class="cspacer"></div>';
    this._chatBadge();
    this._syncChatMode();
    if (this.chatFeed) this._chatPush({ sys: true, text: tr('💬 Hata ya da önerin mi var? Enter ile sohbeti aç, @claude yazıp gönder; geliştiriciye gider.') });
  }
  // a line typed into the chat -> true when it was sent. Multiplayer: to everyone in the room (or teammates only). Single player: only
  // @claude lines go anywhere (the cloud chat log, read with tools/read-chatlog.mjs --claude)
  _chatSend(t) {
    if (/^\/(resign|ff|surrender|teslim)\s*$/i.test(t)) {
      this.closeChat();
      if (!this._canSurrender()) { this.toast(tr('Şu an teslim olunamaz.'), 'warn'); return true; }
      this._askSurrender();
      return true;
    }
    let team = !!this._chatTeam && this._canTeamChat();
    const pm = t.match(/^(?:\/(?:t|takim|takım|team)\s+|\*\s*)(.+)$/i);
    if (pm && this._canTeamChat()) { team = true; t = pm[1].trim(); if (!t) return false; }
    const s = this.app.net, fb = /@claude/i.test(t);
    // the screenshot is taken only when a @claude line is sent with 📷 on; then 📷 turns off again
    const shot = fb && this._chatShot ? safe(() => this.app.renderer?.snapshot?.()) || null : null;
    if (fb && this._chatShot) { this._chatShot = false; const b = this.chatDock?.querySelector('.chatshot'); if (b) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); } }
    const opts = (team || shot) ? Object.assign({}, team ? { team: true } : null, shot ? { shot } : null) : undefined;
    if (s) safe(() => (s.chat || s.sendChat || s.say)?.call(s, t, opts));
    else if (fb) {
      this._chatPush({ mine: true, text: t });
      safe(() => logChat({ room: 'TEK', name: this._mpName() || '?', text: t, mine: true, shot }));
    } else { this._chatPush({ sys: true, text: tr('Tek oyunculu oyunda sohbet geri bildirim içindir: mesajının başına @claude yaz.') }); return false; }
    if (fb) setTimeout(() => this._chatPush({ sys: true, text: shot ? tr('✔ Ekran görüntüsüyle birlikte geliştiriciye iletildi, teşekkürler!') : tr('✔ Geri bildirimin geliştiriciye iletildi, teşekkürler!') }), 300);
    return true;
  }
  // the main menu's feedback box: a bug report / idea sent like a @claude line (cloud chat log, room MENU)
  _fbBox() {
    if (document.querySelector('.fbbox')) return;
    const root = document.getElementById('ui') || document.body;
    const ov = el('div', 'overlay askov'), m = el('div', 'modal panel askbox fbbox');
    m.append(el('h2', '', tr('Hata bildir / öneri yaz')), el('div', 'asktext', tr('Ne oldu, nerede oldu? Kısaca yaz; doğrudan geliştiriciye gider.')));
    const ta = document.createElement('textarea'); ta.className = 'mpinput fbta'; ta.maxLength = FB_MAX; ta.rows = 5; ta.placeholder = tr('Örnek: Tersanede bayrak koysam da gemiler iskelenin dibinde doğuyor.');
    const note = el('div', 'fbnote', '');
    const row = el('div', 'askbtns');
    const no = el('button', 'mbtn small', tr('Vazgeç')), yes = el('button', 'mbtn small primary', tr('Gönder'));
    no.type = yes.type = 'button';
    const close = () => ov.remove();
    no.onclick = close;
    yes.onclick = () => {
      const t = ta.value.trim(); if (!t) { ta.focus(); return; }
      safe(() => logChat({ room: 'MENU', name: this._mpName() || '?', text: '@claude ' + t, mine: true }));
      yes.disabled = true; note.textContent = tr('✔ Geri bildirimin geliştiriciye iletildi, teşekkürler!');
      setTimeout(close, 1400);
    };
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    row.append(no, yes); m.append(ta, note, row); ov.append(m); root.append(ov);
    setTimeout(() => ta.focus(), 30);
  }
  _chatBadge() {
    const b = this.chatBadge; if (!b) return;
    b.textContent = this.chatUnread > 9 ? '9+' : String(this.chatUnread || '');
    b.classList.toggle('hidden', !this.chatUnread);
  }
  // m: { from, name, text } from the session's 'chat' event, or { sys: true, text }
  _chatPush(m) {
    if (!m || !this._chatEnsure()) return;
    const s = this.app.net, g = this.game;
    const mine = !m.sys && (!!m.mine || (m.from != null && m.from === safe(() => s.id)));
    let pid = mine ? this._me() : safe(() => s.pidOf?.get(m.from));
    const p = pid != null ? g?.players?.[pid] : null;
    const line = el('div', 'cl' + (m.sys ? ' sys' : '') + (mine ? ' mine' : '') + (m.team ? ' team' : '') + ' new live');
    line.append(el('span', 'ct'));
    line.firstChild.textContent = fmtTime(g?.time || 0);
    if (!m.sys) {
      if (m.team) line.append(el('span', 'ctag', '[' + tr('Takım') + ']'));
      const watching = !!(p && ((p.defeated && !p.left && p.kind !== 'ai' && !p.isAI) || p.spectator));
      const n = el('b', 'cn'); n.textContent = (mine ? tr('Sen') : (m.name || (pid != null ? this._pname(pid) : '?'))) + (watching ? ' 👁' : '') + ':';
      if (watching) n.title = tr('İzliyor');
      const col = p?.color ?? (pid != null ? PLAYER_COLORS[pid] : null);
      if (col != null) n.style.color = typeof col === 'number' ? hex(col) : String(col);
      line.append(n);
    }
    const tx = el('span', 'cx');
    for (const part of clipChat(m.text).split(/(@claude)/i)) {
      if (/^@claude$/i.test(part)) tx.append(el('span', 'cmention', '@claude')); else if (part) tx.append(document.createTextNode(part));
    }
    line.append(tx);
    const f = this.chatFeed, nearBottom = f.scrollHeight - f.scrollTop - f.clientHeight < 40;
    f.append(line);
    const item = { at: performance.now(), el: line };
    this.chatLog.push(item);
    while (this.chatLog.length > 250) { const o = this.chatLog.shift(); o.el.remove(); }
    setTimeout(() => line.classList.remove('new'), 1400);
    if (!this.chatOpen || nearBottom) f.scrollTop = f.scrollHeight;
    if (!mine && !m.sys) {
      safe(() => this.app.audio?.ui('chat'));
      if (!this.chatOpen) { this.chatUnread++; this._chatBadge(); }
    }
    this._chatTick();
  }
  _chatSys(text) { if (this.app.net && text) safe(() => this._chatPush({ sys: true, text })); }
  _chatTick() {
    const on = this._chatAllowed();
    if (on && !this.chatDock) this._chatEnsure();
    const d = this.chatDock; if (!d) return;
    d.classList.toggle('hidden', !on);
    if (!on) { if (this.chatOpen) this.closeChat(); return; }
    if (this._chatSess !== this._chatKey()) this._chatReset();
    // start right below the multiplayer scoreboard (top-left), never under it
    const sh = !!(this.scoreEl && !this.scoreEl.classList.contains('hidden'));
    const qh = !!(this.questsEl && !this.questsEl.classList.contains('hidden'));
    if (sh !== this._chatScoreVis || qh !== this._chatQuestVis) { this._chatScoreVis = sh; this._chatQuestVis = qh; this._chatPosDirty = true; }
    if (this._chatPosDirty || this._chatTop == null) {
      this._chatPosDirty = false;
      const sb = sh ? this.scoreEl.getBoundingClientRect() : null;
      const qb = qh ? this.questsEl.getBoundingClientRect() : null;
      const z = this.uiZ || 1;   // (the dock is inside the zoomed .hud)
      const top = Math.round(Math.max(sb && sb.height ? sb.bottom / z : 48, qb && qb.height ? qb.bottom / z : 0) + 10);
      if (top !== this._chatTop) { this._chatTop = top; d.style.setProperty('--chat-top', top + 'px'); }
    }
    const now = performance.now(), L = this.chatLog || [];
    let shown = 0;
    for (let k = L.length - 1; k >= 0; k--) {
      const it = L[k], age = now - it.at, vis = shown < 6 && age < 12000;
      if (vis) shown++;
      it.el.classList.toggle('live', vis); it.el.classList.toggle('fading', vis && age > 10800);
      if (age >= 12000) break;   // everything older has already aged out
    }
  }
  openChat() {
    if (!this._chatAllowed() || !this._chatEnsure()) return false;
    const d = this.chatDock;
    d.classList.remove('hidden');
    if (!this.chatOpen) {
      this.chatOpen = true; d.classList.add('open');
      this.chatUnread = 0; this._chatBadge();
      this._syncChatMode();
      this.chatFeed.scrollTop = this.chatFeed.scrollHeight;
    }
    this.chatInput?.focus();   // synchronously: keys typed right after Enter must land in the input, not the game
    this.chatFeed.scrollTop = this.chatFeed.scrollHeight;
    return true;
  }
  closeChat() {
    if (!this.chatDock) return;
    this.chatOpen = false; this.chatDock.classList.remove('open');
    if (document.activeElement === this.chatInput) this.chatInput.blur();
    this._chatTick();
  }
  _jumpToPlayer(pid) {
    const g = this.game, p = g?.players?.[pid];
    if (!g || !p) return;
    const me = this._me(), isSpec = !!g.players?.[me]?.spectator;
    const own = pid === me || this._ally(me, pid) || isSpec || !!g.reveal || !!g.over;
    const seeAll = own || g.cfg?.fog === 'explored';
    const blds = (g.buildings || []).filter((b) => !b.dead && b.owner === pid);
    // a rival's building is a target only when this player may see it (the same rule as the map and minimap: the
    // known starting town center, a building on explored ground, on an explored map only one the team has seen)
    const explored = (b) => {
      if (own) return true;
      if (typeof g.isEntityVisible === 'function') return !!safe(() => g.isEntityVisible(b), false);
      if (!g.fog || !g.map) return false;
      const N = g.map.size, tx = Math.min(N - 1, Math.max(0, b.x | 0)), tz = Math.min(N - 1, Math.max(0, b.z | 0));
      return g.fog[tz * N + tx] > 0;
    };
    const vis = blds.filter(explored);
    const target = vis.find((b) => b.type === 'towncenter') || vis[0];
    if (target) { this._click(); this.app.focus?.(target.x, target.z); return; }
    if (seeAll && p.startX != null && p.startZ != null) { this._click(); this.app.focus?.(p.startX, p.startZ); return; }
    this.toast(tr('{0} henüz keşfedilmedi.', this._pname(pid)), 'info');
  }
  _refreshScore() {
    const g = this.game;
    if (!this.app.net || !g?.mp) { if (this.scoreEl && !this.scoreEl.classList.contains('hidden')) { this.scoreEl.classList.add('hidden'); this._chatPosDirty = true; } return; }
    if (!this.scoreEl) {
      this.scoreEl = el('div', 'scoreboard panel');
      this.scoreEl.onclick = (ev) => {
        const row = ev.target && ev.target.closest ? ev.target.closest('.sbrow[data-pid]') : null;
        if (!row) return;
        const pid = Number(row.getAttribute('data-pid'));
        if (Number.isInteger(pid)) this._jumpToPlayer(pid);
      };
      this.hudEl.append(this.scoreEl);
      this._chatPosDirty = true;
    }
    if (this.scoreEl.classList.contains('hidden')) { this.scoreEl.classList.remove('hidden'); this._chatPosDirty = true; }
    const me = this._me(), isSpec = !!g.players?.[me]?.spectator;
    const rows = (g.players || []).map((p, i) => ({ p, id: p.id ?? i })).filter(({ p }) => !p.spectator).sort((a, b) => this._teamOf(a.id) - this._teamOf(b.id) || a.id - b.id);
    let h = '';
    for (const { p, id } of rows) {
      const ally = this._ally(me, id), you = id === me;
      const res = ((ally && !you) || isSpec) ? `<span class="sbres">${RES_LIST.map((r) => `${RES_ICON[r]}${Math.floor(p.res?.[r] || 0)}`).join(' ')}</span>` : '';
      const watching = !!(p.defeated && !p.left && p.kind !== 'ai' && !p.isAI);
      const specMark = watching ? `<span title="${esc(tr('İzliyor'))}"> 👁</span>` : '';
      h += `<div class="sbrow${you ? ' you' : ally ? ' ally' : ''}${p.defeated || p.left ? ' out' : ''}" data-pid="${id}" title="${esc(watching ? tr('İzliyor') : tr('Köyüne git'))}"><span class="dot" style="background:${pHex(id)}"></span><span class="sbn">${esc(this._pname(id))}${p.kind === 'ai' ? ' 🤖' : ''}${p.defeated ? ' ☠' : p.left ? ' ⏏' : ''}${specMark}</span><span class="sbt team${this._teamOf(id)}">T${this._teamOf(id)}</span><span class="sba">${esc((tr(AGES[p.age]?.name) || '').split(' ')[0])}</span>${res}</div>`;
    }
    if (h !== this.scoreSig) { this.scoreSig = h; this.scoreEl.innerHTML = h; this._chatPosDirty = true; }
  }
}
