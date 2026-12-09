// Aevum - "Genel Sohbet": one chat room for everyone signed in, shown on the right of the main menu and on the
// multiplayer screen (owner 2026-11-26). Lines come from the game server (server.js /mp/gchat): the history when a panel
// opens, then each new line through the inbox long-poll the game already keeps (main.js -> gchatIn), so it costs no
// extra connection. Community rules are shown once before the first line. A name opens a small profile card with
// "Arkadaş Ekle" and "Davet Et". Every name and line goes in via textContent.
import { avatarEl, rankBadge, placementBadge } from './cloud-ui.js';
import { levelOf } from '../rank.js';
import { logChat, clipChat, FB_MAX, chatMax } from '../chatlog.js';
import { withMention, hasClaude } from './mention.js';
import { tr, pn } from '../i18n.js';
import { withBusy } from './busy.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; };
const safe = (fn, fb) => { try { return fn(); } catch (e) { console.warn(e); return fb; } };
const errText = (e) => (e && e.message) || String(e || tr('Hata'));
const RULES_KEY = 'aevum.gchatRules';
const MAX = 80;

// the lines seen so far (kept while the page is open, shared by every panel) and the open panels' redraw functions
const lines = [];
let lastId = 0;
let fetched = false;   // the history has come back at least once (before that an empty list means "on its way", not "no lines")
const views = new Set();

function add(arr) {
  let n = 0;
  for (const m of arr || []) {
    if (!m || typeof m.id !== 'number' || m.id <= lastId) continue;
    lines.push(m); lastId = m.id; n++;
  }
  if (lines.length > MAX) lines.splice(0, lines.length - MAX);
  if (n) for (const v of views) safe(() => v());
}
// a line pushed by the server through the inbox (main.js)
export function gchatIn(m) { add([m]); }
// (server.js gchatMaskOut) an account was banned: its lines already on screen get every letter as '*'
export function gchatMask(fb) {
  let n = 0;
  for (const m of lines) if (m.fb === fb && /[^\s*]/.test(m.text || '')) { m.text = String(m.text).replace(/\S/g, '*'); n++; }
  if (n) for (const v of views) safe(() => v());
}

const rulesOk = () => { try { return localStorage.getItem(RULES_KEY) === '1'; } catch (e) { return false; } };
const RULES = [
  'Herkese saygılı ol: hakaret, küfür, aşağılama ve kişisel saldırı yok.',
  'Irk, din, cinsiyet ya da kimlik üzerinden nefret söylemi yasak.',
  'Spam, flood ve reklam yapma; aynı şeyi tekrar tekrar yazma.',
  'Kendinin ya da başkasının kişisel bilgilerini (telefon, adres, şifre) paylaşma.',
  'Maç içi atışma oyunun tadı kadar; gerçek hayata ve kişiye taşıma.',
  'Kuralları çiğneyen hesaplar uyarısız olarak oyundan uzaklaştırılabilir.',
];

// a small overlay with a panel on the menu
// where a window goes: the menu layer, or #ui while a game hides the menu (a profile opened from the messages window in a game)
export function layerOf(ui) {
  const m = ui && ui.menuEl;
  if (m && m.getClientRects().length) return m;
  return document.getElementById('ui') || m || document.body;
}
let ovClose = null;   // the open overlay's close (a new one replaces it)
function overlay(ui, cls) {
  if (ovClose) safe(() => ovClose());
  document.querySelectorAll('.gc-ov').forEach((o) => o.remove());
  const ov = h('div', 'gc-ov');
  const p = h('div', 'gc-modal panel ' + (cls || ''));
  const x = h('button', 'news-x', '✕'); x.type = 'button'; x.title = tr('Kapat');
  const close = () => { ov.remove(); removeEventListener('keydown', key, true); removeEventListener('pointerdown', barDown, true); if (ovClose === close) ovClose = null; };
  const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
  // (review 2026-12-04) the menu's top bar stays usable over a window; pressing it closes the window first
  const barDown = (ev) => { if (ev.target && ev.target.closest && ev.target.closest('.m3-topbar')) close(); };
  addEventListener('pointerdown', barDown, true);
  ovClose = close;
  x.onclick = close;
  ov.onclick = (ev) => { if (ev.target === ov) close(); };
  addEventListener('keydown', key, true);
  p.append(x); ov.append(p); layerOf(ui).append(ov);
  return { p, close };
}

// the community rules; onOk: shown with "Kabul ediyorum" before the first line
export function showRules(ui, onOk) {
  const { p, close } = overlay(ui, 'gc-rules');
  p.append(h('h2', '', tr('Topluluk Kuralları')));
  const ul = h('ul', 'gc-rlist'); for (const r of RULES) ul.append(h('li', '', tr(r))); p.append(ul);
  p.append(h('p', 'gc-rnote', tr('Sohbet herkese açıktır ve kayıt altındadır. Uygunsuz bir şey görürsen @claude ile bildirebilirsin.')));
  if (onOk) {
    const b = h('button', 'mbtn primary', tr('Kabul ediyorum')); b.type = 'button';
    b.onclick = () => { try { localStorage.setItem(RULES_KEY, '1'); } catch (e) { /* ignore */ } close(); onOk(); };
    p.append(b);
  }
}

// a player's card: avatar, name, level, online state, games; "Mesaj Gönder", "Arkadaş Ekle" and "Davet Et"
// (owner 2026-12-04: "adamın üzerine tıkladığımda profil olsa, oradan özel mesaj gönderebilsem")
const PSTATE = { menu: 'Menüde', sp: 'Tek oyunculu maçta', mp: 'Çok oyunculu maçta' };
const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_R = 46;
const RING_C = Math.round(2 * Math.PI * RING_R * 100) / 100;
function levelRingEl() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pf-ring');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const bg = document.createElementNS(SVG_NS, 'circle');
  bg.setAttribute('class', 'pf-ring-bg');
  bg.setAttribute('cx', '50'); bg.setAttribute('cy', '50'); bg.setAttribute('r', String(RING_R));
  const fg = document.createElementNS(SVG_NS, 'circle');
  fg.setAttribute('class', 'pf-ring-fg');
  fg.setAttribute('cx', '50'); fg.setAttribute('cy', '50'); fg.setAttribute('r', String(RING_R));
  fg.setAttribute('stroke-dasharray', String(RING_C));
  fg.setAttribute('stroke-dashoffset', String(RING_C));
  svg.append(bg, fg);
  return { svg, fg };
}
export async function showPlayer(ui, m) {
  m = Object.assign({}, m);
  safe(() => ui._click());
  const cloud = ui.app.cloud;
  // (2026-12-04) full profile window: hero header (avatar with level ring, name, rank, level, actions) + public body
  const { p, close } = overlay(ui, 'gc-prof gc-pfull');
  const top = h('div', 'gc-ptop');
  const avBox = h('span', 'gc-pav pf-avring');
  const ring = levelRingEl();
  const avInner = h('span', 'pf-avinner');
  const lvPill = h('span', 'pf-lvpill');
  const drawAv = () => { avInner.textContent = ''; avInner.append(avatarEl(m.av, m.uid, 'av-lg')); };
  drawAv();
  avBox.append(ring.svg, avInner, lvPill);
  top.append(avBox);

  const nm = h('div', 'gc-pname');
  const nmTop = h('div', 'gc-pnamerow');
  const nmB = h('b', '', pn(m.name) || tr('Oyuncu'));
  const lvRow = h('div', 'pf-lvrow');
  const lvEl = h('span', 'pf-lvtitle');
  const lvNext = h('span', 'pf-lvnext');
  lvRow.append(lvEl, lvNext);
  const live = h('div', 'gc-plive hidden');
  const drawHead = () => {
    nmTop.textContent = '';
    nmB.textContent = pn(m.name) || tr('Oyuncu');
    nmTop.append(nmB);
    if (m.rt) { const tb = rankBadge(m.rt, 'gc-tier'); if (tb) nmTop.append(tb); }
    else if (m.mpNeed) nmTop.append(placementBadge(m.mp, m.mpNeed, 'gc-tier'));   // (no tier yet: the placement progress)
    if (m.own) nmTop.append(h('span', 'gc-own', tr('Geliştirici')));
    const lv = levelOf(m.tp | 0);
    // (review 2026-12-04) no TP known yet (an offline player opened from a list): no "Seviye 1", the ring stays empty
    const known = (m.tp | 0) > 0;
    lvRow.classList.toggle('hidden', !known); lvPill.classList.toggle('hidden', !known);
    lvPill.textContent = String(lv.level);
    lvEl.textContent = tr('Seviye {0} · {1}', lv.level, lv.rank);
    const rem = Math.max(0, lv.next - lv.tp);
    lvNext.textContent = tr('sonraki seviyeye {0} TP', rem);
    lvNext.title = tr('{0} TP', lv.tp);
  };
  const drawLv = () => {
    const lv = levelOf(m.tp | 0);
    const frac = Math.max(0, Math.min(1, lv.frac || 0));
    ring.fg.setAttribute('stroke-dashoffset', String(Math.round(RING_C * (1 - frac) * 100) / 100));
  };
  drawHead();
  drawLv();
  nm.append(nmTop, lvRow, live);
  top.append(nm);
  const acts = h('div', 'gc-pacts');
  top.append(acts);
  p.append(top);

  const msg = h('div', 'mperr hidden'); p.append(msg);
  const say = (t, good) => { msg.textContent = t; msg.className = 'mperr' + (good ? ' prof-ok' : ''); };
  const body = h('div', 'prof-body gc-pbody'); p.append(body);
  const wait = h('div', 'gc-wait'); wait.append(h('i'), h('i'), h('i')); body.append(wait);

  const me = cloud && cloud.user && cloud.user.uid;
  const isMe = !!(me && m.fb === me);
  let profDone = false, pubData = null, infoData = null, puMod = null, cardData = null;
  const drawBody = () => {
    if (!p.isConnected || !profDone) return;
    const render = (pu) => { if (p.isConnected) pu.renderPublic(body, pubData, { info: infoData, own: isMe, card: cardData }); };
    if (puMod) { render(puMod); return; }
    import('./profile-ui.js').then((pu) => { puMod = pu; render(pu); }).catch((e) => {
      if (p.isConnected) { body.textContent = ''; body.append(h('div', 'prof-empty', errText(e))); }
    });
  };

  if (cloud && cloud.loggedIn && typeof cloud.playerProfile === 'function' && m.fb) {
    safe(() => cloud.playerProfile(m.fb).then((c) => {
      if (!p.isConnected) return;
      if (c && c.avatar && !m.av) { m.av = c.avatar; drawAv(); }
      if (c && c.name && !m.name) { m.name = c.name; drawHead(); }
      cardData = c || null;
      const finish = (lp) => { if (!p.isConnected) return; pubData = lp || (c ? c.pub : null); profDone = true; drawBody(); };
      // own page: this browser's full history (fresher than the published copy)
      if (isMe) import('./profile-ui.js').then((pu) => { puMod = pu; return pu.ownPublic(ui.app); }).then(finish, () => finish(null));
      else finish(null);
    }).catch((e) => {
      if (!p.isConnected) return;
      // (review 2026-12-04) one's own page needs no cloud read: offline it still shows this browser's history
      const showErr = () => { if (p.isConnected) { body.textContent = ''; body.append(h('div', 'prof-empty', errText(e))); } };
      if (!isMe) { showErr(); return; }
      import('./profile-ui.js').then((pu) => { puMod = pu; return pu.ownPublic(ui.app); })
        .then((lp) => { if (!p.isConnected) return; pubData = lp || null; profDone = true; drawBody(); }, showErr);
    }));
  } else { body.textContent = ''; body.append(h('div', 'prof-empty', cloud && cloud.loggedIn ? tr('Profil bulunamadı.') : tr('Profilleri görmek için giriş yap.'))); }

  // online state, rank and TP from the game server (used for both own profile and other players)
  if (cloud && cloud.loggedIn && typeof cloud.playerInfo === 'function' && m.fb) {
    safe(() => cloud.playerInfo(m.fb).then((r) => {
      if (!r || !p.isConnected) return;
      infoData = r;
      if (!isMe) {
        live.textContent = '';
        live.append(h('i', 'gc-pdot' + (r.online ? ' on' : '') + (r.online && r.s && r.s !== 'menu' ? ' busy' : '')), h('span', '', r.online ? tr(PSTATE[r.s] || PSTATE.menu) : tr('Çevrimdışı')));
        live.classList.remove('hidden');
      }
      let redo = false, avRedo = false;
      if (r.rt && (r.rt !== m.rt || (r.rr != null && r.rr !== m.rr))) { m.rt = r.rt; m.rr = r.rr; redo = true; }   // (the server's current tier wins over the one a chat line carried)
      if (!r.rt && !m.rt && (r.mpNeed | 0) > 0 && m.mpNeed == null) { m.mp = r.mp | 0; m.mpNeed = r.mpNeed | 0; redo = true; }
      if (Number.isFinite(Number(r.rr)) && m.rr == null) { m.rr = r.rr; redo = true; }
      if ((r.tp | 0) > (m.tp | 0)) { m.tp = r.tp; redo = true; }
      if (r.own && !m.own) { m.own = 1; redo = true; }
      if (!m.uid && r.uid) { m.uid = r.uid; avRedo = true; }
      if (!m.av && r.av) { m.av = r.av; avRedo = true; }
      if (redo) { drawHead(); drawLv(); }
      if (avRedo) drawAv();
      if (profDone) drawBody();
    }).catch(() => {}));
  }

  if (isMe) {
    const edit = h('button', 'mbtn small', tr('Profili Düzenle')); edit.type = 'button';
    edit.onclick = () => { safe(() => ui._click()); close(); import('./profile-ui.js').then((pu) => pu.menuProfile(ui)).catch((e) => console.warn('[profile]', e)); };
    acts.append(edit, h('div', 'prof-dim pf-ownnote', tr('Diğer oyuncular seni böyle görür.')));
    return;
  }
  if (!m.fb || !cloud || !cloud.loggedIn) return;
  const card = { fb: m.fb, name: m.name, get avatar() { return m.av || null; } };   // (the avatar may arrive with the profile)

  const dm = h('button', 'mbtn small gc-pdm', tr('Mesaj Gönder')); dm.type = 'button';
  dm.onclick = () => {
    safe(() => ui._click());
    close();
    import('./dm-ui.js').then((d) => d.openMessages(ui, { fb: m.fb, name: m.name, av: card.avatar || m.av || null, uid: m.uid || '' })).catch((e) => console.warn('[dm]', e));
  };
  const add = h('button', 'mbtn small', tr('+ Arkadaş Ekle')); add.type = 'button';
  const inv = h('button', 'mbtn small primary', tr('Davet Et')); inv.type = 'button';
  // (review 2026-12-04) not during a single-player game: a lobby would open over the running match
  acts.append(dm, add);
  if (!(ui._isInSinglePlayer && safe(() => ui._isInSinglePlayer()))) acts.append(inv);
  safe(() => cloud.friends().then((l) => { if (l.some((f) => f.fb === m.fb)) { add.disabled = true; add.textContent = tr('✔ Arkadaşın'); } }).catch(() => {}));
  add.onclick = () => {
    safe(() => ui._click());
    withBusy(add, async () => {
      const r = await cloud.addFriend(card);
      if (!r.ok) { say(r.error, false); return; }
      add.textContent = tr('✔ Arkadaşın'); add.disabled = true; say(tr('{0} arkadaş listene eklendi.', pn(m.name)), true);
    });
  };
  inv.onclick = () => {
    safe(() => ui._click()); say(tr('Oda kuruluyor...'), true);
    withBusy(inv, async () => {
      try {
        let s = ui.lobbySession;
        if (!(s && s.state && s.state.code)) { s = await ui._mpSession(); await s.host(); }
        const r = await cloud.invite(m.fb, s.state.code);
        close();
        if (ui.lobbySession !== s) ui.showLobby(s);
        safe(() => ui.toast(r.online ? '✉ ' + tr('{0} davet edildi.', pn(m.name)) : tr('{0} şu an çevrimdışı.', pn(m.name)), r.online ? 'good' : 'warn'));
      } catch (e) { say(tr('Davet edilemedi: {0}', errText(e)), false); }
    });
  };
}

const fmtTime = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const renderChatText = (s) => {
  const sp = h('span', 'gc-text');
  const parts = String(s || '').split(/(@claude)/gi);
  for (const pt of parts) {
    if (!pt) continue;
    if (/^@claude$/i.test(pt)) sp.append(h('span', 'cmention', pt));
    else sp.append(document.createTextNode(pt));
  }
  return sp;
};

// subtle cozy name colours for menu2 (deterministic per player)
const NAME_COLS = ['#e6c26b', '#d99b66', '#9ec5e6', '#9cd4a4', '#d8a6cf', '#e3a691', '#b7c9e2', '#d2c28b'];
function nameCol(key) {
  let s = String(key || ''), x = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }
  return NAME_COLS[x % NAME_COLS.length];
}

// -> the panel element (it keeps itself up to date while it is on screen)
export function gchatPanel(ui, opts) {
  const cloud = ui.app.cloud;
  const colorNames = !!(opts && opts.colorNames);
  const showWeekly = !!(opts && opts.weekly);
  const wrap = h('aside', 'gchat panel');
  const head = h('div', 'gc-head');
  const title = h('span', 'gc-title', tr('Genel Sohbet'));
  const onBadge = h('span', 'gc-online hidden');
  const onDot = h('i', 'gc-ondot');
  const onNum = h('b', '', '');
  const onTot = h('span', 'gc-ontot', '');   // (owner 2026-12-04) "/ all" quieter than the online count
  onBadge.append(onDot, onNum, onTot);
  head.append(title, onBadge);
  let weeklyBox = null, weeklySec = null, wSub = null, tabWeekly = null, tabRanks = null;
  const rb = h('button', 'gc-rbtn', tr('Kurallar')); rb.type = 'button'; rb.onclick = () => { safe(() => ui._click()); showRules(ui); };
  head.append(rb);
  const list = h('div', 'gc-list');
  list.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
  // (owner 2026-12-02: "ikiye böl, üst genel sohbet, alt haftanın oyuncuları; tıklamak durumunda kalınmasın") the weekly
  // top list sits under the chat, always in view, with tabs for "Haftalık" (default) and "Sıralama" (Elo rating)
  if (showWeekly) {
    wrap.classList.add('gc-split');
    weeklySec = h('section', 'gc-wsec');
    const wh = h('div', 'gc-whead');
    // (owner 2026-12-04: "haftalık ve sıralama aynı kategori değil": the weekly TP list and the rank ladder are two lists of
    // their own, so the card's title is the switch: two peer headings, the shown one bright and underlined in gold)
    const wt = h('span', 'gc-wtitle');
    const wTabs = h('div', 'gc-wtabs');
    wTabs.setAttribute('role', 'tablist');
    tabWeekly = h('button', 'gc-wtab on', tr('Haftanın Oyuncuları'));
    tabWeekly.type = 'button'; tabWeekly.setAttribute('role', 'tab'); tabWeekly.setAttribute('aria-selected', 'true');
    tabRanks = h('button', 'gc-wtab', tr('Rank Sıralaması'));
    tabRanks.type = 'button'; tabRanks.setAttribute('role', 'tab'); tabRanks.setAttribute('aria-selected', 'false');
    wTabs.append(tabWeekly, tabRanks);
    wt.append(wTabs);
    wh.append(wt);
    wSub = h('div', 'gc-wsub', tr('Son 7 günde kazanılan TP'));
    weeklyBox = h('div', 'gc-weekly');
    weeklyBox.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
    weeklySec.append(wh, wSub, weeklyBox);
  }
  const form = h('form', 'gc-form');
  const inp = h('input', 'mpinput gc-inp');
  inp.maxLength = FB_MAX;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = tr('Herkese yaz… (@claude: hata / öneri)');
  inp.setAttribute('aria-label', tr('Genel sohbete yaz'));
  inp.onkeydown = (ev) => ev.stopPropagation();
  inp.onkeyup = (ev) => ev.stopPropagation();
  const go = h('button', 'mbtn small primary gc-go', tr('Gönder')); go.type = 'submit';
  const msg = h('div', 'gc-msg hidden');
  form.append(withMention(inp), go);
  wrap.append(head, list, msg, form);
  if (weeklySec) wrap.append(weeklySec);
  let loadWeekly = null;
  if (showWeekly && weeklyBox) {
    let wSeq = 0, wDone = false, rDone = false, wTab = 'weekly';
    const showWait = () => { weeklyBox.textContent = ''; const w = h('div', 'gc-wait'); w.append(h('i'), h('i'), h('i')); weeklyBox.append(w); };
    const bindRowProfile = (row, p) => {
      row.classList.add('clickable');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.title = tr('Profili gör');
      const open = () => showPlayer(ui, {
        fb: p.fb || '',
        name: p.name,
        av: p.avatar || null,
        rt: p.tier || undefined,
        rr: p.r != null ? p.r : undefined,
      });
      row.onclick = open;
      row.onkeydown = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } };
    };
    const renderWeekly = (rows) => {
      weeklyBox.textContent = '';
      if (!rows.length) { weeklyBox.append(h('div', 'prof-dim gc-empty', tr('Son 7 günde henüz TP kazanan oyuncu yok.'))); return; }
      rows.forEach((p, idx) => {
        const rank = idx + 1;
        const row = h('div', 'gc-wrow' + (rank <= 3 ? ' top' + rank : ''));
        row.append(h('span', 'gc-wrank', '#' + rank));
        row.append(avatarEl(p.avatar, p.name || String(rank), 'av-sm'));
        row.append(h('span', 'gc-wname', pn(p.name) || tr('Oyuncu')));
        row.append(h('span', 'gc-wtp', tr('{0} TP', p.tp | 0)));
        bindRowProfile(row, p);
        weeklyBox.append(row);
      });
    };
    const renderRanks = (rows) => {
      weeklyBox.textContent = '';
      if (!rows.length) { weeklyBox.append(h('div', 'prof-dim gc-empty', tr('Henüz sıralamaya giren oyuncu yok.'))); return; }
      rows.forEach((p, idx) => {
        const rank = idx + 1;
        const row = h('div', 'gc-wrow' + (rank <= 3 ? ' top' + rank : ''));
        row.append(h('span', 'gc-wrank', '#' + rank));
        row.append(avatarEl(p.avatar, p.name || String(rank), 'av-sm'));
        row.append(h('span', 'gc-wname', pn(p.name) || tr('Oyuncu')));
        const tb = rankBadge(p.tier, 'gc-wtier'); if (tb) row.append(tb);
        row.append(h('span', 'gc-wtp', String(p.r | 0)));
        bindRowProfile(row, p);
        weeklyBox.append(row);
      });
    };
    loadWeekly = async () => {
      const seq = ++wSeq;
      if (!wDone) showWait();
      try {
        const data = cloud && cloud.weeklyTop
          ? await cloud.weeklyTop()
          : await fetch('/mp/weekly').then((r) => (r.ok ? r.json() : Promise.reject(new Error(tr('Sıralama alınamadı ({0}).', r.status)))));
        if (seq !== wSeq || wTab !== 'weekly') return;
        wDone = true;
        renderWeekly(Array.isArray(data && data.players) ? data.players : []);
      } catch (e) {
        if (seq !== wSeq || wTab !== 'weekly' || wDone) return;
        weeklyBox.textContent = '';
        weeklyBox.append(h('div', 'prof-dim gc-empty', errText(e)));
      }
    };
    const loadRanks = async () => {
      const seq = ++wSeq;
      if (!rDone) showWait();
      try {
        const data = cloud && cloud.rankTop
          ? await cloud.rankTop()
          : await fetch('/mp/ranks').then((r) => (r.ok ? r.json() : Promise.reject(new Error(tr('Sıralama alınamadı ({0}).', r.status)))));
        if (seq !== wSeq || wTab !== 'ranks') return;
        rDone = true;
        renderRanks(Array.isArray(data && data.players) ? data.players : []);
      } catch (e) {
        if (seq !== wSeq || wTab !== 'ranks' || rDone) return;
        weeklyBox.textContent = '';
        weeklyBox.append(h('div', 'prof-dim gc-empty', errText(e)));
      }
    };
    const setWTab = (next) => {
      if (next === wTab) return;
      safe(() => ui._click());
      wTab = next;
      const isW = wTab === 'weekly';
      if (tabWeekly) { tabWeekly.classList.toggle('on', isW); tabWeekly.setAttribute('aria-selected', String(isW)); }
      if (tabRanks) { tabRanks.classList.toggle('on', !isW); tabRanks.setAttribute('aria-selected', String(!isW)); }
      if (wSub) wSub.textContent = isW ? tr('Son 7 günde kazanılan TP') : tr('İnsan rakiplere karşı Rank puanı');
      if (isW) { wDone = false; loadWeekly(); } else { rDone = false; loadRanks(); }
    };
    if (tabWeekly) tabWeekly.onclick = () => setWTab('weekly');
    if (tabRanks) tabRanks.onclick = () => setWTab('ranks');
    loadWeekly();
    // (the list changes slowly: again every 5 minutes while the menu is open)
    const wt = setInterval(() => {
      if (wrap._shown && !wrap.isConnected) { clearInterval(wt); return; }
      if (!document.hidden && wrap.isConnected) { if (wTab === 'weekly') loadWeekly(); else loadRanks(); }
    }, 300000);
  }
  if (!cloud || !cloud.loggedIn) {
    list.append(h('div', 'prof-dim gc-empty', tr('Sohbet için giriş yap.')));
    form.classList.add('hidden');
    return wrap;
  }
  let msgT = 0;
  const say = (t, ok = false) => {
    clearTimeout(msgT);
    msg.textContent = t || '';
    msg.className = 'gc-msg' + (ok ? ' prof-ok' : '') + (t ? '' : ' hidden');
    if (t && ok) msgT = setTimeout(() => { msg.textContent = ''; msg.className = 'gc-msg hidden'; }, 4000);
  };
  const fmt = fmtTime;
  const renderText = renderChatText;
  let pending = null;   // {text, t, name, fb}: the line being sent
  let loadErr = '';     // the history request failed (shown while there is no line)
  const draw = () => {
    if (!wrap.isConnected) { if (wrap._shown) views.delete(draw); return; }   // (not on the page yet: drawn once it is)
    wrap._shown = true;
    const end = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.textContent = '';
    if (!lines.length && !pending) {
      // (owner 2026-12-01: the menu said "no messages" while the lines were still on their way) three small dots until
      // the first answer; the empty text only for a history that really is empty
      if (loadErr) list.append(h('div', 'prof-dim gc-empty', loadErr));
      else if (fetched) list.append(h('div', 'prof-dim gc-empty', tr('Henüz mesaj yok. İlk merhabayı sen de.')));
      else {
        const w = h('div', 'gc-wait'); w.setAttribute('role', 'status'); w.setAttribute('aria-label', tr('Yükleniyor...'));
        w.append(h('i'), h('i'), h('i'));
        list.append(w);
      }
    }
    for (const m of lines) {
      const r = h('div', 'gc-line' + (m.own ? ' own' : ''));
      r.append(h('span', 'gc-time', fmt(m.t)));
      const n = h('button', 'gc-name', pn(m.name) || tr('Oyuncu')); n.type = 'button';
      if (colorNames) n.style.color = m.own ? '#f0cf7a' : nameCol(m.fb || m.name);
      n.title = tr('Profili gör');
      n.onclick = () => showPlayer(ui, m);
      r.append(n);
      // (owner 2026-12-04: "ranklar levellar genel sohbette gözükmesi lazım, motive etmesi için… sadece isminin sağında ayrı
      // olarak taş ve seviyesi… 2 nokta üst üsteden önce olması lazım") "Name ◆13: text": a small gem in the rank league's colour (grey before placement) and the
      // level, quieter than the name so the two never read as one; the league name is in the tooltip
      const lvN = (m.tp | 0) > 0 ? levelOf(m.tp | 0).level : 0;
      const rkB = m.rt ? rankBadge(m.rt, '') : null;
      if (lvN || rkB) {
        const lb = h('span', 'gc-lv');
        if (rkB) lb.dataset.rk = m.rt;
        lb.append(h('i', 'gc-gem'));
        const tip = [];
        if (lvN) { lb.append(h('b', '', String(lvN))); tip.push(tr('Seviye {0}', lvN)); }
        if (rkB) tip.push(rkB.textContent);
        lb.title = tip.join(' · ');
        // the name's colon moves behind the badge, so the badge belongs to the name and not to the message
        r.classList.add('lv-after');
        const col = h('span', 'gc-colon', ':');
        if (n.style.color) col.style.color = n.style.color;
        r.append(lb, col);
      }
      if (m.own) r.append(h('span', 'gc-own', tr('Geliştirici')));
      r.append(renderText(m.text));
      list.append(r);
    }
    if (pending) {
      // (my line on its way to the server: shown at once, dimmed)
      const r = h('div', 'gc-line gc-pending');
      const n = h('span', 'gc-name', pending.name || tr('Oyuncu'));
      if (colorNames) n.style.color = nameCol(pending.fb || pending.name);
      r.append(h('span', 'gc-time', fmt(pending.t)), n, renderText(pending.text));
      list.append(r);
    }
    if (end) list.scrollTop = list.scrollHeight;
  };
  views.add(draw);
  const loadOnline = () => {
    if (!cloud || typeof cloud.onlinePlayers !== 'function') return;
    cloud.onlinePlayers().then((r) => {
      if (!wrap.isConnected && wrap._shown) return;
      const n = ((r && (r.total ?? (r.players && r.players.length))) | 0) + 1;
      // (owner 2026-12-02) online / every account that ever signed in
      const all = r && r.accounts > 0 ? Math.max(r.accounts | 0, n) : 0;
      onNum.textContent = String(n);
      onTot.textContent = all ? '/ ' + all : '';
      onBadge.title = all ? tr('{0} oyuncu çevrimiçi, toplam {1} oyuncu', n, all) : tr('{0} oyuncu çevrimiçi', n);
      onBadge.classList.remove('hidden');
    }).catch(() => {});
  };
  const load = () => cloud.gchatLines(lastId).then((a) => { fetched = true; loadErr = ''; add(a); if (!lines.length) draw(); }).catch((e) => { loadErr = errText(e); if (!lines.length) draw(); });
  requestAnimationFrame(() => { draw(); list.scrollTop = list.scrollHeight; });
  load();
  loadOnline();
  // (a line the inbox missed, e.g. during a reconnect) a light check every 20 s while the panel is shown
  const timer = setInterval(() => { if (wrap._shown && !wrap.isConnected) { clearInterval(timer); views.delete(draw); return; } if (!document.hidden) { load(); loadOnline(); } }, 20000);
  // (the box is emptied and the line shown at once, dimmed; the server's answer replaces it, an error puts the text back)
  const setInp = (v) => { inp.value = v; safe(() => inp.dispatchEvent(new Event('input'))); };
  const send = () => withBusy(go, async () => {
    const raw = inp.value.replace(/\s+/g, ' ').trim();
    if (!raw) return;
    const lim = chatMax(raw);
    if (raw.length > lim) { say(tr('{0} karakter sınırı aşıldı ({1} fazla)', lim, raw.length - lim)); inp.focus(); return; }
    const text = clipChat(raw);
    const fb = hasClaude(text);
    say('');
    const myName = safe(() => ui.app.getProfile()?.name, '') || '';
    pending = { text, t: Date.now(), name: myName, fb: safe(() => cloud.user.uid, '') };
    setInp(''); draw(); list.scrollTop = list.scrollHeight;
    try {
      const m = await cloud.gchatSend(text);
      pending = null;
      if (m) add([m]);
      draw();
      const name = (m && m.name) || myName || '?';
      safe(() => logChat({ room: 'GENEL', name, text, mine: true }));
      if (fb) say(tr('✔ Geri bildirimin geliştiriciye iletildi, teşekkürler!'), true);
      list.scrollTop = list.scrollHeight;
    } catch (e) { pending = null; draw(); if (!inp.value) setInp(text); say(errText(e)); }
    inp.focus();
  });
  form.onsubmit = (ev) => {
    ev.preventDefault();
    if (!inp.value.trim()) return;
    if (!rulesOk()) { showRules(ui, send); return; }
    send();
  };
  return wrap;
}

// Lobby chat panel: replaces general chat while inside a multiplayer room (owner 2026-12-02).
// Shows "Oda Sohbeti" by default with two top tab buttons to switch between room chat and general chat.
export function lobbyChatPanel(ui, room) {
  const wrap = h('aside', 'gchat panel gc-room-panel');
  const tabs = h('div', 'seg gc-tabs');
  tabs.setAttribute('role', 'tablist');
  const tabRoom = h('button', 'gc-tab on', tr('Oda Sohbeti'));
  tabRoom.type = 'button'; tabRoom.setAttribute('role', 'tab'); tabRoom.setAttribute('aria-selected', 'true');
  const dot = h('i', 'gc-tdot hidden');
  tabRoom.append(dot);
  const tabGen = h('button', 'gc-tab', tr('Genel Sohbet'));
  tabGen.type = 'button'; tabGen.setAttribute('role', 'tab'); tabGen.setAttribute('aria-selected', 'false');
  tabs.append(tabRoom, tabGen);

  // room chat pane
  const roomPane = h('div', 'gc-pane gc-pane-room');
  const list = h('div', 'gc-list');
  list.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
  const msg = h('div', 'gc-msg hidden');
  const form = h('form', 'gc-form');
  const inp = h('input', 'mpinput gc-inp');
  inp.maxLength = FB_MAX;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.placeholder = tr('Odaya yaz… (@claude: hata / öneri)');
  inp.setAttribute('aria-label', tr('Oda sohbetine yaz'));
  inp.onkeydown = (ev) => ev.stopPropagation();
  inp.onkeyup = (ev) => ev.stopPropagation();
  const go = h('button', 'mbtn small primary gc-go', tr('Gönder')); go.type = 'submit';
  form.append(withMention(inp), go);
  roomPane.append(list, msg, form);

  let msgT = 0;
  const say = (t, ok = false) => {
    clearTimeout(msgT);
    msg.textContent = t || '';
    msg.className = 'gc-msg' + (ok ? ' prof-ok' : '') + (t ? '' : ' hidden');
    if (t && ok) msgT = setTimeout(() => { msg.textContent = ''; msg.className = 'gc-msg hidden'; }, 4000);
  };

  const drawRoom = () => {
    const end = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.textContent = '';
    const log = (room && room.log) || [];
    if (!log.length) {
      list.append(h('div', 'prof-dim gc-empty', tr('Henüz oda mesajı yok.')));
    } else {
      for (const m of log.slice(-MAX)) {
        const r = h('div', 'gc-line');
        if (m.t) r.append(h('span', 'gc-time', fmtTime(m.t)));
        r.append(h('span', 'gc-name gc-rname', pn(m.name) || '?'), renderChatText(m.text));
        list.append(r);
      }
    }
    if (end) list.scrollTop = list.scrollHeight;
  };

  const setInp = (v) => { inp.value = v; safe(() => inp.dispatchEvent(new Event('input'))); };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const raw = inp.value.replace(/\s+/g, ' ').trim();
    if (!raw) return;
    const lim = chatMax(raw);
    if (raw.length > lim) { say(tr('{0} karakter sınırı aşıldı ({1} fazla)', lim, raw.length - lim)); inp.focus(); return; }
    const text = clipChat(raw);
    setInp('');
    safe(() => room && room.send && room.send(text));
    if (hasClaude(text)) say(tr('✔ Geri bildirimin geliştiriciye iletildi, teşekkürler!'), true);
    else say('');
    list.scrollTop = list.scrollHeight;
    inp.focus();
  };

  // general chat pane (reuses existing gchatPanel)
  const genPane = h('div', 'gc-pane gc-pane-gen hidden');
  const genPanel = gchatPanel(ui);
  genPanel.classList.remove('panel');
  genPanel.classList.add('gc-embed');
  genPane.append(genPanel);

  let curTab = 'room';
  const setTab = (next) => {
    if (next === curTab) return;
    safe(() => ui._click());
    curTab = next;
    const isRoom = curTab === 'room';
    tabRoom.classList.toggle('on', isRoom);
    tabRoom.setAttribute('aria-selected', String(isRoom));
    tabGen.classList.toggle('on', !isRoom);
    tabGen.setAttribute('aria-selected', String(!isRoom));
    roomPane.classList.toggle('hidden', !isRoom);
    genPane.classList.toggle('hidden', isRoom);
    if (isRoom) {
      dot.classList.add('hidden');
      drawRoom();
      requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
    } else {
      const gl = genPanel.querySelector('.gc-list');
      if (gl) requestAnimationFrame(() => { gl.scrollTop = gl.scrollHeight; });
    }
  };
  tabRoom.onclick = () => setTab('room');
  tabGen.onclick = () => setTab('gen');

  if (room) {
    room.refresh = () => {
      if (!wrap.isConnected) return;
      drawRoom();
      if (curTab !== 'room') dot.classList.remove('hidden');
    };
  }

  wrap.append(tabs, roomPane, genPane);
  drawRoom();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { drawRoom(); list.scrollTop = list.scrollHeight; });
  return wrap;
}

export default { gchatPanel, lobbyChatPanel, gchatIn, showRules, showPlayer };
