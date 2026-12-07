// Aevum - the "Profil" screen: the account (avatar, user name, TP, sync, sign out, delete), stats, head-to-head,
// match history, export / import. Signing in with Google is required to play (cloud-ui.js loginScreen), so the
// profile always belongs to an account; the local copy (localStorage + IndexedDB) is its cache.
// Every user-controlled string (own / other players' names, imported files) goes in via textContent only.
import { AGES } from '../data.js';
import * as P from '../profile.js';
import { loginScreen, statusPill, avatarEl, avatarPicker, setPhotoRelayBase, tpText, TP_RULE_TEXT, rankBadge, placementBadge } from './cloud-ui.js';
import { bannerPicker } from './banner.js';
import { avatarOf, defaultAvatar, isPhotoAvatar } from '../avatars.js';
import { levelOf, PLACEMENT_MATCHES, SKILL_TIERS } from '../rank.js';
import { ask } from './ask.js';
import { RES_ICONS, keepIcons, ico } from '../icons.js';
import { achievements, achievementTotals, nextGoal, recentForm } from '../achievements.js';
import { tr, loc, pn } from '../i18n.js';
import { withBusy } from './busy.js';

const MAP_TR = { random: tr('Rastgele'), river: tr('Nehir Vadisi'), continent: tr('Kıta'), highlands: tr('Yaylalar'), plains: tr('Ovalar'), inlandsea: tr('İç Deniz'), islands: tr('Adalar') };
const SIZE_TR = { 96: tr('Eski Küçük'), 128: tr('Eski Orta'), 160: tr('Eski Büyük'), 192: tr('Minik'), 256: tr('Küçük'), 320: tr('Orta'), 384: tr('Büyük'), 448: tr('Çok Büyük'), 512: tr('Dev') };
const DIFF_TR = { easy: tr('Kolay'), normal: tr('Normal'), hard: tr('Zor') };
const RES_TR = { won: tr('Zafer'), lost: tr('Yenilgi'), abandoned: tr('Yarıda') };
const RES_ICON = RES_ICONS;
const RES_NAME = { food: tr('Yiyecek'), wood: tr('Odun'), stone: tr('Taş'), gold: tr('Altın') };
const STAT_TR = [['unitsTrained', tr('Eğitilen Birim')], ['unitsLost', tr('Kaybedilen Birim')], ['kills', tr('Öldürülen Düşman')], ['buildingsBuilt', tr('İnşa Edilen Bina')],
  ['buildingsLost', tr('Kaybedilen Bina')], ['razed', tr('Yıkılan Düşman Binası')], ['techs', tr('Araştırma')]];
const PAGE = 20;
const MAX_FILE = 8 * 1024 * 1024;
const PHOTO_DIM = 128;
const PHOTO_MAX_BYTES = 24 * 1024;
const PHOTO_QUALITIES = [0.8, 0.72, 0.64, 0.55, 0.45, 0.35, 0.25];

function dataUrlBytes(url) {
  const i = url.indexOf(',');
  if (i < 0) return Infinity;
  const b = url.slice(i + 1);
  return Math.floor((b.length * 3) / 4) - (b.endsWith('==') ? 2 : b.endsWith('=') ? 1 : 0);
}
async function prepareProfilePhoto(file) {
  if (!file || file.size > MAX_FILE) throw new Error(tr('Dosya çok büyük.'));
  let src = null, revoke = null;
  try {
    if (typeof createImageBitmap === 'function') {
      src = await createImageBitmap(file);
    } else {
      const url = URL.createObjectURL(file);
      revoke = () => URL.revokeObjectURL(url);
      src = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error(tr('Fotoğraf okunamadı.')));
        im.src = url;
      });
    }
    const sw = src.naturalWidth || src.width || 0, sh = src.naturalHeight || src.height || 0;
    if (!(sw > 0 && sh > 0)) throw new Error(tr('Fotoğraf okunamadı.'));
    const side = Math.min(sw, sh), sx = Math.floor((sw - side) / 2), sy = Math.floor((sh - side) / 2);
    const cv = document.createElement('canvas');
    cv.width = PHOTO_DIM; cv.height = PHOTO_DIM;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error(tr('Fotoğraf işlenemedi.'));
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, PHOTO_DIM, PHOTO_DIM);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, sy, side, side, 0, 0, PHOTO_DIM, PHOTO_DIM);
    for (const q of PHOTO_QUALITIES) {
      const out = cv.toDataURL('image/jpeg', q);
      if (out.startsWith('data:image/jpeg;base64,') && dataUrlBytes(out) <= PHOTO_MAX_BYTES) return out;
    }
    throw new Error(tr('Fotoğraf 24 KB sınırına sığdırılamadı.'));
  } finally {
    if (src && typeof src.close === 'function') try { src.close(); } catch { /* ignore */ }
    if (revoke) revoke();
  }
}

// text-only element (never innerHTML)
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; };
const safe = (fn, fb) => { try { return fn(); } catch (e) { console.warn(e); return fb; } };
const mapName = (m) => (Object.hasOwn(MAP_TR, m) ? MAP_TR[m] : String(m || '-'));
const fmtClock = (s) => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60); return (m < 10 ? '0' : '') + m + ':' + String(s % 60).padStart(2, '0'); };
const fmtDur = (s) => { s = Math.max(0, Math.floor(s || 0)); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? tr('{0} sa {1} dk', hh, mm) : tr('{0} dk {1} sn', mm, s % 60); };
const fmtDate = (t) => safe(() => new Date(t).toLocaleString(loc(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }), '');
const fmtNum = (n) => safe(() => Math.floor(n || 0).toLocaleString(loc()), String(Math.floor(n || 0)));
const pct = (x) => Math.round((x || 0) * 100) + '%';
const ageName = (a) => (AGES[a] && tr(AGES[a].name)) || String(a);

// (kept for old call sites: the first window is the sign-in window now)
export function firstLaunch(ui) { loginScreen(ui); }

// (owner 2026-12-04: "kendi profiline girince de o yeni tasarımı görsün, farklı farklı olmasınlar") the Profile button opens
// the same profile page other players see; name, avatar and account tools moved to menuProfile ("Profil Ayarları")
export function openProfile(ui) {
  const app = ui.app;
  const prof = app.getProfile();
  const cloud = safe(() => app.cloud, null);
  if (!prof || !cloud || !cloud.loggedIn || !cloud.user || !cloud.user.uid) { loginScreen(ui); return; }
  const rk = cloud.rank;
  const m = { fb: cloud.user.uid, name: prof.name, av: prof.avatar, uid: prof.uid, tp: cloud.tp ? cloud.tp.tp : 0 };
  if (rk && rk.placed) { m.rt = rk.tier; m.rr = rk.r; }
  import('./gchat-ui.js').then((g) => g.showPlayer(ui, m)).catch((e) => console.warn('[profile]', e));
}
// own page: built from this browser's full history (fresher than the published copy); null without matches
export function ownPublic(app) {
  return Promise.resolve(safe(() => app.listHistory(), [])).then((l) => (Array.isArray(l) && l.length ? P.readPublic(P.publicSummary(l)) : null)).catch(() => null);
}

// ---------- profile screen ----------
// note: a message shown on top (green; red when bad)
export function menuProfile(ui, note, bad) {
  const app = ui.app;
  const prof = app.getProfile();
  const cloud = safe(() => app.cloud, null);
  if (!prof || !cloud || !cloud.loggedIn) { loginScreen(ui); return; }
  const online = true;   // (an account is required: the profile is always the signed-in account's)
  const box = ui._menuBox('');
  box.classList.add('profile');
  box.append(h('h2', '', tr('Profil Ayarları')));

  // ---- account header: avatar | name, e-mail + status, TP ----
  const head = h('div', 'prof-head');
  const avCol = h('div', 'prof-avcol');
  const av = avatarEl(prof.avatar, prof.uid, 'av-lg');
  const avBtn = h('button', 'mbtn small', tr('Avatarı Değiştir')); avBtn.type = 'button';
  avCol.append(av, avBtn);
  const idCol = h('div', 'prof-idcol');
  const form = h('form', 'prof-nameform');
  const nameLbl = h('label', 'prof-namelbl');
  nameLbl.append(document.createTextNode(tr('Kullanıcı Adı')));
  const tierSlot = h('span', 'prof-tierslot');
  nameLbl.append(tierSlot);
  form.append(nameLbl);
  const nrow = h('div', 'prof-namerow');
  const inp = h('input', 'mpinput prof-name'); inp.maxLength = P.NAME_MAX; inp.value = prof.name; inp.autocomplete = 'nickname';
  inp.setAttribute('aria-label', tr('Kullanıcı adı'));
  const sv = h('button', 'mbtn small', tr('Kaydet')); sv.type = 'submit';
  nrow.append(inp, sv); form.append(nrow);
  const acc = h('div', 'prof-acc');
  acc.append(h('span', 'acc-who', cloud.user.email), statusPill(cloud));
  const t = cloud.tp;
  const tpBox = h('div', 'prof-tp');
  const L = levelOf(t.tp);
  tpBox.append(h('span', 'prof-lv', tr('Seviye {0} · {1} — sonraki seviye {2} TP', L.level, L.rank, L.next)), h('b', '', tpText(t.tp)), h('span', '', t.n ? tr('{0} zafer · {1} yenilgi sayıldı', t.w, t.l) : tr('Henüz puanlı maç yok')));
  const rankBox = h('div', 'prof-rank');
  const drawRank = (rk) => {
    tierSlot.textContent = '';
    rankBox.textContent = '';
    rankBox.append(h('span', 'prof-lv', tr('Rank puanı')));
    if (!rk) {
      rankBox.append(h('span', 'prof-dim', tr('Yükleniyor...')));
      return;
    }
    if (rk.placed) {
      const tb1 = rankBadge(rk.tier, 'prof-tier'); if (tb1) tierSlot.append(tb1);
      rankBox.append(h('b', '', fmtNum(rk.r | 0)));
      const tb2 = rankBadge(rk.tier, 'prof-tier'); if (tb2) rankBox.append(tb2);
      rankBox.append(h('span', '', rk.n ? tr('{0} zafer · {1} yenilgi', rk.w | 0, rk.l | 0) : tr('Henüz dereceli maç yok')));
    } else {
      const mpNeed = (rk.mpNeed | 0) || PLACEMENT_MATCHES;
      const mpCur = Math.min(mpNeed, rk.mp | 0);
      tierSlot.append(placementBadge(mpCur, mpNeed, 'prof-tier'));
      rankBox.append(h('b', 'prof-rwait', mpCur < mpNeed ? tr('Rank için {0} maç', mpNeed - mpCur) : tr('Rank yakında')));
      const detail = tr('{0}/{1} çok oyunculu maç', mpCur, mpNeed) + (rk.ageOk === false ? ' · ' + tr('en az 3 günlük hesap gerekli') + ((rk.daysLeft | 0) > 0 ? ' (' + tr('{0} gün kaldı', rk.daysLeft | 0) + ')' : '') : '');
      rankBox.append(h('span', '', detail));
    }
  };
  drawRank(cloud.rank || null);
  if (typeof cloud.myRank === 'function') {
    safe(() => cloud.myRank().then((rk) => { if (rankBox.isConnected && rk) drawRank(rk); }).catch((e) => {
      // the server could not be asked: say so (a made-up 'placement 0/10' would look as if the rank was reset)
      if (!rankBox.isConnected || cloud.rank) return;
      tierSlot.textContent = '';
      rankBox.textContent = '';
      rankBox.append(h('span', 'prof-lv', tr('Rank puanı')), h('span', 'prof-dim', (e && e.message) || tr('Rank puanı alınamadı.')));
    }));
  }
  idCol.append(form, acc, tpBox, rankBox);
  head.append(avCol, idCol);
  box.append(head);
  // (owner 2026-12-04) the banner of the top-left card: its colour (the ring shows the avatar)
  box.append(h('h3', 'prof-h', tr('Sancağın')));
  box.append(bannerPicker({ uid: prof.uid, avatarEl: () => avatarEl(safe(() => app.getProfile().avatar, prof.avatar), prof.uid, 'bn-av') }));
  box.append(h('div', 'prof-tprule', TP_RULE_TEXT));
  const msg = h('div', 'mperr' + (note ? (bad ? '' : ' prof-ok') : ' hidden'), note || ''); msg.setAttribute('role', 'status'); box.append(msg);
  const say = (tx, good) => { msg.textContent = tx; msg.className = 'mperr' + (good ? ' prof-ok' : ''); };

  if (cloud.relayBase) setPhotoRelayBase(cloud.relayBase);
  // avatar picker (opens under the header)
  const pickWrap = h('div', 'prof-avpick hidden');
  box.append(pickWrap);
  avBtn.onclick = () => {
    safe(() => ui._click());
    if (!pickWrap.classList.contains('hidden')) { pickWrap.classList.add('hidden'); pickWrap.textContent = ''; return; }
    pickWrap.classList.remove('hidden');
    const cur = avatarOf(app.getProfile().avatar, prof.uid);
    const cleanupPhoto = async (photoId) => {
      let r = await cloud.deletePhoto(photoId);
      if (!r.ok) r = await cloud.deletePhoto(photoId);
      return r;
    };
    const pBar = h('div', 'prof-photo-bar');
    const pBtns = h('div', 'prof-photo-btns');
    const pInp = h('input'); pInp.type = 'file'; pInp.accept = 'image/jpeg,image/png,image/webp,image/*'; pInp.style.display = 'none';
    const upBtn = h('button', 'mbtn small', tr('Fotoğraf Yükle')); upBtn.type = 'button';
    upBtn.onclick = () => { safe(() => ui._click()); pInp.value = ''; pInp.click(); };
    pInp.onchange = () => {
      const f = pInp.files && pInp.files[0]; if (!f) return;
      withBusy(upBtn, async () => {
        const prevAv = app.getProfile().avatar;
        say(tr('Fotoğraf hazırlanıyor...'), true);
        let dataUrl;
        try { dataUrl = await prepareProfilePhoto(f); } catch (e) { say((e && e.message) || tr('Fotoğraf okunamadı.'), false); safe(() => ui._error()); return; }
        say(tr('Fotoğraf yükleniyor...'), true);
        const up = await cloud.uploadPhoto(dataUrl);
        if (!up.ok) { say(up.error || tr('Fotoğraf yüklenemedi.'), false); safe(() => ui._error()); return; }
        const sv = await cloud.setAvatar(up.av);
        if (!sv.ok) {
          await cleanupPhoto(up.id);
          say(sv.error || tr('Avatar kaydedilemedi.'), false); safe(() => ui._error()); return;
        }
        if (isPhotoAvatar(prevAv) && prevAv !== up.av) {
          const del = await cleanupPhoto(prevAv);
          if (!del.ok) { menuProfile(ui, tr('Profil fotoğrafı güncellendi; ancak eski fotoğraf sunucudan silinemedi.'), true); return; }
        }
        menuProfile(ui, tr('Profil fotoğrafı güncellendi.'));
      });
    };
    pBtns.append(upBtn, pInp);
    if (isPhotoAvatar(cur)) {
      const rmBtn = h('button', 'mbtn small', tr('Fotoğrafı Kaldır')); rmBtn.type = 'button';
      rmBtn.onclick = () => withBusy(rmBtn, async () => {
        safe(() => ui._click());
        const prevAv = app.getProfile().avatar;
        say(tr('Fotoğraf kaldırılıyor...'), true);
        const sv = await cloud.setAvatar(defaultAvatar(prof.uid));
        if (!sv.ok) { say(sv.error || tr('Avatar kaydedilemedi.'), false); safe(() => ui._error()); return; }
        const del = await cleanupPhoto(prevAv);
        if (!del.ok) { menuProfile(ui, tr('Varsayılan avatara geçildi; ancak eski fotoğraf sunucudan silinemedi.'), true); return; }
        menuProfile(ui, tr('Profil fotoğrafı kaldırıldı.'));
      });
      pBtns.append(rmBtn);
    }
    pBar.append(pBtns, h('div', 'prof-photo-note', tr('Uygunsuz fotoğraf yükleyen hesaplar uyarısız kapatılır.')));
    pickWrap.append(pBar);
    pickWrap.append(avatarPicker(cur, async (id, btn) => {
      safe(() => ui._click());
      for (const x of pickWrap.querySelectorAll('.av-pick')) x.classList.remove('on');
      btn.classList.add('on');
      const prevAv = app.getProfile().avatar;
      say(tr('Avatar kaydediliyor...'), true);
      const r = await cloud.setAvatar(id);
      if (!r.ok) { say(r.error, false); safe(() => ui._error()); return; }
      if (isPhotoAvatar(prevAv)) {
        const del = await cleanupPhoto(prevAv);
        if (!del.ok) { menuProfile(ui, tr('Avatar değiştirildi; ancak eski fotoğraf sunucudan silinemedi.'), true); return; }
      }
      menuProfile(ui, tr('Avatar değiştirildi.'));
    }));
  };

  const rename = () => withBusy(sv, async () => {
    if (P.checkName(inp.value).name === app.getProfile().name) { say(tr('Ad değişmedi.'), true); return; }
    say(tr('Ad kontrol ediliyor...'), true);
    const r = await cloud.rename(inp.value);
    if (!r.ok) { say(r.error, false); safe(() => ui._error()); return; }
    inp.value = r.profile.name; say(tr('Ad kaydedildi: {0}', r.profile.name), true);
  });
  form.onsubmit = (ev) => { ev.preventDefault(); safe(() => ui._click()); rename(); };
  inp.onkeydown = (ev) => ev.stopPropagation();   // the game's hotkeys must not see the typing (Enter submits the form)

  // ---- account actions ----
  const acts = h('div', 'prof-actions');
  if (cloud.status === 'expired') {
    acts.append(h('div', 'prof-dim', tr('Oturumun sona erdi: aynı Google hesabıyla tekrar giriş yap.')));
    import('./cloud-ui.js').then((m) => acts.prepend(m.googleBlock(ui, { small: true, done: (n) => menuProfile(ui, n) })));
  }
  // (sync runs by itself: after every match / save, on start, every few minutes and when the connection comes back)
  if (cloud.loggedIn && cloud.user && cloud.user.uid) {
    const pubBtn = h('button', 'mbtn small primary', tr('Profilimi Gör'));
    pubBtn.type = 'button';
    pubBtn.onclick = () => { safe(() => ui._click()); openProfile(ui); };
    acts.append(pubBtn);
  }
  const out = h('button', 'mbtn small', tr('Çıkış Yap'));
  out.onclick = async () => {
    safe(() => ui._click());
    const pend = cloud.status === 'pending' || cloud.status === 'offline';
    if (!(await ask({ title: tr('Çıkış'), text: tr('Çıkış yapılsın mı?\nProfilin, maç geçmişin ve kayıtların hesabında kalır; tekrar giriş yapınca geri gelir.') +
      (pend ? tr('\n\nUyarı: henüz gönderilemeyen veriler var; tekrar giriş yaptığında gönderilir.') : ''), ok: tr('Çıkış Yap') }))) return;
    if (app.game && !app.demo) safe(() => app.toMenu());
    cloud.logout();
    ui._menuMain(tr('Çıkış yapıldı.'));
  };
  acts.append(out);
  box.append(acts);
  box.append(h('div', 'prof-meta', tr('Oyuncu kimliği: {0}… · Oluşturuldu: {1}', prof.uid.slice(0, 8), fmtDate(prof.created))));


  // export / import
  const tools = h('div', 'prof-tools');
  const file = h('input'); file.type = 'file'; file.accept = 'application/json,.json'; file.style.display = 'none';
  const bExp = h('button', 'mbtn small', tr('Dışa Aktar')), bImp = h('button', 'mbtn small', tr('İçe Aktar'));
  bExp.title = tr('Profilini ve maç geçmişini bir JSON dosyası olarak indir');
  bImp.title = tr('Daha önce dışa aktarılmış bir profil dosyasını yükle');
  tools.append(bExp, bImp, file); box.append(tools);
  ui._mbtn(box, tr('Geri'), () => { ui._menuMain(); openProfile(ui); });

  let history = [];
  bExp.onclick = () => {
    safe(() => ui._click());
    const p = app.getProfile(); if (!p) return;
    try {
      const blob = new Blob([JSON.stringify(P.exportData(p, history), null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      const fname = (p.name.normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'oyuncu');
      a.href = URL.createObjectURL(blob);
      a.download = 'aevum-profil-' + fname + '-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      say(tr('Profil dosyası indirildi ({0} maç).', history.length), true);
    } catch (e) { say(tr('Dışa aktarılamadı: {0}', (e && e.message) || e), false); }
  };
  bImp.onclick = () => { safe(() => ui._click()); file.value = ''; file.click(); };
  file.onchange = async () => {
    const f = file.files && file.files[0]; if (!f) return;
    if (f.size > MAX_FILE) { say(tr('Dosya çok büyük.'), false); return; }
    let text;
    try { text = await f.text(); } catch (e) { say(tr('Dosya okunamadı.'), false); return; }
    const v = P.validateImport(text);
    if (!v.ok) { say(tr('İçe aktarılamadı: {0}', v.error), false); return; }
    const mine = app.getProfile();
    let replaced = false;
    // the identity belongs to the account; an import only adds history
    if (mine && v.profile.uid !== mine.uid && !online) {
      // (cancel / Esc = the old confirm's Cancel: keep my profile, merge only the history)
      replaced = await ask({ title: tr('Farklı Profil'), text: tr('Dosyadaki profil ("{0}") senin profilinden farklı.\nDeğiştirirsen dosyadaki kimlik ve ad kullanılır; değiştirmezsen yalnızca maç geçmişi birleştirilir.', v.profile.name), ok: tr('Profilimi değiştir'), cancel: tr('Profilim kalsın') });
      if (replaced) app.replaceProfile(v.profile);
    }
    // only the records of the profile I keep: another player's view of the same match would count it twice
    const owner = replaced || !mine ? v.profile.uid : mine.uid;
    const { keep, skipped } = P.ownRecords(v.history, owner);
    const before = await app.listHistory();
    const ids = new Set(before.map((r) => r.id));
    const merged = P.mergeHistory(before, keep);
    const fresh = keep.filter((r) => !ids.has(r.id)).length;
    const ok = await app.putHistory(merged);
    if (!ok) { say(tr('Maç geçmişi kaydedilemedi.'), false); return; }
    menuProfile(ui, (replaced ? tr('Profil değiştirildi. ') : '') + tr('{0} maç okundu, {1} yeni maç eklendi.', v.history.length, fresh) +
      (skipped ? tr(' Başka bir oyuncuya ait {0} maç atlandı (aynı maç iki kez sayılmasın diye).', skipped) : ''));
  };


  const load = () => Promise.resolve(safe(() => app.listHistory(), [])).then((l) => { history = Array.isArray(l) ? l : []; }).catch(() => {});
  load();
  // logged in: fetch the matches played on other PCs (incremental; 'lazy': not again when this browser pulled in the last 20 minutes)
  if (online) cloud.flush({ pull: 'lazy' }).then((r) => { if (r && r.added) load(); }).catch(() => {});
}

function section(parent, title) { parent.append(h('h3', 'prof-h', title)); }

// (the label may hold sprite icons: text is escaped, only our icon markup stays markup)
function statRow(label, value) { const d = h('div', 'prof-stat'), l = h('span', ''); l.innerHTML = keepIcons(String(label).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))); d.append(l, h('b', '', value)); return d; }

// meLabel: the mark after this player's own line in the expanded match (another player's profile: none)
function matchItem(r, meLabel = tr(' (sen)')) {
  const ps = Array.isArray(r.players) ? r.players : [];
  const mine = ps[r.me | 0] || {};
  const opp = ps.filter((p, i) => i !== (r.me | 0) && p.team !== mine.team);
  const ally = ps.filter((p, i) => i !== (r.me | 0) && p.team === mine.team);
  const who = (p) => (p.ai ? '🤖 ' + (pn(p.name) || tr('Yapay Zekâ')) + (p.difficulty ? ' (' + (DIFF_TR[p.difficulty] || p.difficulty) + ')' : '') : '👤 ' + (pn(p.name) || tr('Oyuncu')));
  const d = h('div', 'saveitem prof-item res-' + r.result);
  const top = h('div', 'prof-row');
  const left = h('span', 'prof-main');
  left.append(h('b', 'prof-res', RES_TR[r.result] || r.result), h('span', '', ' · ' + mapName(r.mapType) + ' (' + (SIZE_TR[r.mapSize] || r.mapSize) + ') · ' + (r.mode === 'mp' ? tr('Çok oyunculu') : tr('Tek oyunculu') + (r.difficulty ? ', ' + (DIFF_TR[r.difficulty] || r.difficulty) : ''))));
  left.append(h('br'), h('small', '', tr('Rakipler: ') + (opp.length ? opp.map(who).join(', ') : '-') + (ally.length ? tr(' · Takım arkadaşı: ') + ally.map(who).join(', ') : '')));
  const right = h('small', 'prof-when'); right.append(h('span', '', fmtDate(r.endedAt)), h('br'), h('span', '', tr('Süre {0}', fmtClock(r.gameTime))));
  top.append(left, right); d.append(top);
  let det = null;
  d.onclick = () => {
    if (det) { det.remove(); det = null; d.classList.remove('open'); return; }
    d.classList.add('open');
    det = h('div', 'prof-det');
    const s = r.stats || {}, g = s.gathered || {};
    const grid = h('div', 'prof-stats');
    grid.append(statRow(tr('Ulaşılan çağ'), ageName(r.myAge)));
    for (const k of P.RES_KEYS) grid.append(statRow(RES_ICON[k] + ' ' + RES_NAME[k], fmtNum(g[k])));
    for (const [k, n] of STAT_TR) grid.append(statRow(n, fmtNum(s[k])));
    det.append(grid);
    const pl = h('div', 'prof-players');
    ps.forEach((p, i) => {
      const line = h('div', '');
      line.append(h('span', 'prof-team', 'T' + p.team), h('span', p.won ? 'prof-w' : p.won === false ? 'prof-l' : '', ' ' + who(p) + (i === (r.me | 0) ? meLabel : '') + (p.won ? tr(' — kazandı') : '')));
      pl.append(line);
    });
    det.append(pl);
    d.append(det);
  };
  return d;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const WRING_R = 18;
const WRING_C = Math.round(2 * Math.PI * WRING_R * 100) / 100;
const STAT_ICO = {
  unitsTrained: 'u-spearman',
  unitsLost: 'x-stance-def',
  kills: 'u-swordsman',
  buildingsBuilt: 'b-towncenter',
  buildingsLost: 'b-tower',
  razed: 'u-ram',
  techs: 'b-university',
};
const PIP_CHAR = { won: tr('G'), lost: tr('M'), abandoned: tr('Y') };

// static icon wrapper (only ever receives hardcoded keys/markup from src/icons.js, never user text)
function icoBox(key, cls = '') {
  const s = h('span', 'pf-ico' + (cls ? ' ' + cls : ''));
  s.innerHTML = ico(key);
  return s;
}
function rawIcoBox(markup, cls = '') {
  const s = h('span', 'pf-ico' + (cls ? ' ' + cls : ''));
  s.innerHTML = keepIcons(String(markup).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])));
  return s;
}
function fmtAchTime(sec, ceilMin = false) {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 3600) {
    const mm = ceilMin ? Math.max(1, Math.ceil(sec / 60)) : Math.floor(sec / 60);
    return tr('{0} dk', mm);
  }
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60);
  return mm ? tr('{0} sa {1} dk', hh, mm) : tr('{0} sa', hh);
}
function fmtAchVal(a, val) {
  if (a.unit === 'age') return ageName(val);
  if (a.unit === 'time') return fmtAchTime(val, false);
  return fmtNum(val);
}
function fmtGoalText(a) {
  if (!a || !a.next) return '';
  if (a.unit === 'age') return tr('Sıradaki hedefin: {0} ({1}) — {2}', tr(a.name), tr(a.next.name), ageName(a.next.need));
  if (a.unit === 'time') return tr('Sıradaki hedefin: {0} ({1}) — {2} kaldı', tr(a.name), tr(a.next.name), fmtAchTime(a.next.remain, true));
  return tr('Sıradaki hedefin: {0} ({1}) — {2} kaldı', tr(a.name), tr(a.next.name), fmtNum(a.next.remain));
}
function winRingEl(rate) {
  const wrap = h('div', 'pf-wring');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 44 44');
  svg.setAttribute('aria-hidden', 'true');
  const bg = document.createElementNS(SVG_NS, 'circle');
  bg.setAttribute('class', 'pf-wring-bg');
  bg.setAttribute('cx', '22'); bg.setAttribute('cy', '22'); bg.setAttribute('r', String(WRING_R));
  const fg = document.createElementNS(SVG_NS, 'circle');
  const valid = typeof rate === 'number' && Number.isFinite(rate);
  const clamped = valid ? Math.max(0, Math.min(1, rate)) : 0;
  fg.setAttribute('class', 'pf-wring-fg' + (valid && clamped >= 0.5 ? ' good' : ''));
  fg.setAttribute('cx', '22'); fg.setAttribute('cy', '22'); fg.setAttribute('r', String(WRING_R));
  fg.setAttribute('stroke-dasharray', String(WRING_C));
  fg.setAttribute('stroke-dashoffset', String(Math.round(WRING_C * (1 - clamped) * 100) / 100));
  svg.append(bg, fg);
  wrap.append(svg, h('b', 'pf-wring-txt', valid ? pct(clamped) : '-'));
  return wrap;
}
function buildMpCard(info) {
  if (!info || typeof info !== 'object') return null;
  const placed = !!(info.rt && Number.isFinite(Number(info.rr)));
  const hasMp = placed || (info.mp | 0) > 0 || (info.mpNeed | 0) > 0;
  if (!hasMp) return null;
  const box = h('div', 'pf-mpcard');
  const left = h('div', 'pf-mp-left');
  const mid = h('div', 'pf-mp-mid');
  const right = h('div', 'pf-mp-right');
  const bar = h('div', 'pf-bar'); const fill = h('i', ''); bar.append(fill);
  const cap = h('div', 'pf-mp-cap');
  if (placed) {
    const rr = info.rr | 0;
    const rb = rankBadge(info.rt, 'pf-mptier');
    const head = h('div', 'pf-mp-head');
    head.append(h('b', 'pf-mp-val', fmtNum(rr)));
    if (rb) head.append(rb);
    left.append(head, h('span', 'pf-mp-lbl', tr('Rank puanı')));
    const idx = SKILL_TIERS.findIndex((x) => x.id === info.rt);
    const curT = idx >= 0 ? SKILL_TIERS[idx] : null;
    const nextT = idx >= 0 && idx + 1 < SKILL_TIERS.length ? SKILL_TIERS[idx + 1] : null;
    if (curT && nextT) {
      const frac = Math.max(0, Math.min(1, (rr - curT.min) / Math.max(1, nextT.min - curT.min)));
      fill.style.width = Math.round(frac * 100) + '%';
      cap.textContent = tr('{0} için {1} puan', tr(nextT.name), fmtNum(Math.max(1, nextT.min - rr)));
    } else {
      fill.style.width = '100%';
      fill.className = 'done';
      cap.textContent = tr('En yüksek kademe');
    }
    mid.append(bar, cap);
    const s1 = h('div', 'pf-mp-kv'); s1.append(h('b', '', tr('{0} G - {1} M', info.rw | 0, info.rl | 0)), h('span', '', tr('Dereceli')));
    const s2 = h('div', 'pf-mp-kv'); s2.append(h('b', '', fmtNum(info.mp | 0)), h('span', '', tr('Çok oyunculu maç')));
    right.append(s1, s2);
  } else {
    const mpNeed = (info.mpNeed | 0) || PLACEMENT_MATCHES;
    const mpCur = Math.min(mpNeed, Math.max(0, info.mp | 0));
    const head = h('div', 'pf-mp-head');
    head.append(placementBadge(mpCur, mpNeed, 'pf-mptier'));
    left.append(head, h('span', 'pf-mp-lbl', tr('Rank puanı')));
    fill.style.width = Math.round((mpCur / Math.max(1, mpNeed)) * 100) + '%';
    cap.textContent = tr('{0}/{1} çok oyunculu maç', mpCur, mpNeed);
    // (review 2026-12-04) the matches are done but the account is too new: say so instead of a full bar that never places
    if (mpCur >= mpNeed && (info.daysLeft | 0) > 0) cap.textContent = tr('en az 3 günlük hesap gerekli') + ' (' + tr('{0} gün kaldı', info.daysLeft | 0) + ')';
    mid.append(bar, cap);
    const s2 = h('div', 'pf-mp-kv'); s2.append(h('b', '', fmtNum(info.mp | 0)), h('span', '', tr('Çok oyunculu maç')));
    right.append(s2);
  }
  box.append(left, mid, right);
  return box;
}
function buildGoalCard(goal, totals) {
  const box = h('div', 'pf-goalcard' + (!goal ? ' done' : ''));
  if (!goal) {
    box.append(icoBox('c-ageup', 'pf-goal-ico'), h('div', 'pf-goal-txt', tr('Tüm başarımlar tamamlandı!') + ' (' + totals.earned + ' / ' + totals.total + ')'));
    return box;
  }
  box.append(icoBox(goal.icon, 'pf-goal-ico'));
  const col = h('div', 'pf-goal-col');
  col.append(h('div', 'pf-goal-line', fmtGoalText(goal)));
  const row = h('div', 'pf-goal-prog');
  const bar = h('div', 'pf-bar'); const fill = h('i', 't-' + goal.next.id);
  fill.style.width = Math.round(goal.next.frac * 100) + '%';
  bar.append(fill);
  const numTxt = goal.unit === 'age'
    ? ageName(goal.value) + ' → ' + ageName(goal.next.need)
    : fmtAchVal(goal, goal.value) + ' / ' + fmtAchVal(goal, goal.next.need);
  row.append(bar, h('span', 'pf-goal-num', numTxt));
  col.append(row);
  box.append(col);
  return box;
}
function buildGlance(t, recs) {
  const row = h('div', 'pf-glance');
  const tile = (label, valEl, subText, cls = '') => {
    const d = h('div', 'pf-tile' + (cls ? ' ' + cls : ''));
    d.append(valEl, h('span', 'pf-tlbl', label));
    if (subText) d.append(h('small', 'pf-tsub', subText));
    return d;
  };
  const decided = (t.wins | 0) + (t.losses | 0);
  const rw = t.rw || { decided: 0 };
  const allPct = decided ? Math.round((t.wins / decided) * 100) : null;
  let winVal = decided ? t.wins / decided : null;
  let winSub = decided ? tr('{0} maç', fmtNum(decided)) : '';
  let winTip = '';
  if (rw.decided > 0) {
    winVal = rw.rate;
    const winLbl = rw.basis === '6m' ? tr('Son 6 ay ({0})', fmtNum(rw.decided)) : tr('Son {0} maç', fmtNum(rw.decided));
    if (decided > rw.decided && allPct != null) {
      winSub = winLbl + ' · ' + tr('Tümü %{0}', allPct);
      winTip = tr('Son dönem: %{0} ({1} maç) · Tüm zamanlar: %{2} ({3} maç)', Math.round(rw.rate * 100), fmtNum(rw.decided), allPct, fmtNum(decided));
    } else {
      winSub = winLbl;
      if (allPct != null) winTip = tr('Tüm zamanlar: %{0} ({1} maç)', allPct, fmtNum(decided));
    }
  }
  row.append(tile(tr('Maç'), h('b', 'pf-tval', fmtNum(t.games)), tr('{0} tek · {1} çok', t.sp | 0, t.mp | 0)));
  const winTile = tile(tr('Kazanma Oranı'), winRingEl(winVal), winSub, 'pf-tile-ring');
  if (winTip) winTile.title = winTip;
  row.append(winTile);
  const gm = h('b', 'pf-tval pf-gm');
  gm.append(h('span', 'prof-w', fmtNum(t.wins)), h('i', 'pf-slash', '/'), h('span', 'prof-l', fmtNum(t.losses)));
  row.append(tile(tr('G / M'), gm, t.abandoned ? tr('{0} yarıda', fmtNum(t.abandoned)) : ''));
  row.append(tile(tr('Toplam Süre'), h('b', 'pf-tval pf-tval-sm', t.totalTime ? fmtDur(t.totalTime) : '-')));
  row.append(tile(tr('En Çok Oynanan'), h('b', 'pf-tval pf-tval-sm', t.topMap ? mapName(t.topMap) : '-'), t.topMap ? tr('{0} maç', fmtNum(t.topN)) : ''));

  const form = recentForm(recs);
  const pipsWrap = h('div', 'pf-pips');
  if (!form.pips.length) {
    pipsWrap.append(h('span', 'pf-pips-empty', '-'));
  } else {
    // chronological left-to-right (rightmost is the latest match)
    for (const res of form.pips.slice().reverse()) {
      const pip = h('i', 'pf-pip res-' + res, PIP_CHAR[res] || '?');
      pip.title = RES_TR[res] || res;
      pipsWrap.append(pip);
    }
  }
  const streakTxt = form.bestStreak > 0 ? tr('En iyi seri: {0}', form.bestStreak) : (form.pips.length ? tr('Henüz seri yok') : '');
  row.append(tile(tr('Son Form'), pipsWrap, streakTxt, 'pf-tile-form'));
  return row;
}
function buildAchCard(a) {
  const cardEl = h('div', 'pf-ach' + (a.tier > 0 ? ' earned t-' + a.tierId : ' locked'));
  cardEl.title = tr(a.name) + ' · ' + tr(a.sub) + ': ' + fmtAchVal(a, a.value) + ' (' + a.tiers.map((ti) => tr(ti.name) + ' ' + fmtAchVal(a, ti.need)).join(', ') + ')';
  const head = h('div', 'pf-ach-top');
  head.append(icoBox(a.icon, 'pf-ach-emblem'));
  const meta = h('div', 'pf-ach-meta');
  const pips = h('div', 'pf-ach-pips');
  a.tiers.forEach((ti, idx) => {
    const dot = h('i', 'pf-apip t-' + ti.id + (idx < a.tier ? ' on' : ''));
    dot.title = tr(ti.name) + ': ' + fmtAchVal(a, ti.need);
    pips.append(dot);
  });
  meta.append(pips, h('span', 'pf-ach-tier', a.tierName ? tr(a.tierName) : tr('Kilitli')));
  head.append(meta);

  const txt = h('div', 'pf-ach-txt');
  txt.append(h('b', '', tr(a.name)), h('small', '', tr(a.sub)));

  const prog = h('div', 'pf-ach-prog');
  const bar = h('div', 'pf-bar');
  const fill = h('i', a.next ? 't-' + a.next.id : 'done');
  fill.style.width = (a.next ? Math.round(a.next.frac * 100) : 100) + '%';
  bar.append(fill);
  const cap = h('div', 'pf-ach-cap');
  if (a.next) {
    cap.append(
      h('span', 'pf-ach-nxt', tr(a.next.name)),
      h('span', 'pf-ach-num', a.unit === 'age' ? ageName(a.next.need) : fmtAchVal(a, a.value) + ' / ' + fmtAchVal(a, a.next.need)),
    );
  } else {
    cap.append(h('span', 'pf-ach-done', tr('Tamamlandı')), h('span', 'pf-ach-num', fmtAchVal(a, a.value)));
  }
  prog.append(bar, cap);
  cardEl.append(head, txt, prog);
  return cardEl;
}

// another player's public profile (gchat-ui showPlayer; owner 2026-12-04: wide, motivating profile page with goals):
// pub = { s: totals, r: last matches } from profiles/{fb}.pub (sync.js playerProfile); opts = { info, own }
export function renderPublic(body, pub, opts = {}) {
  body.textContent = '';
  const info = opts && opts.info ? opts.info : null;
  const own = !!(opts && opts.own);
  const mpCard = buildMpCard(info);
  // (owner 2026-12-04) own page without a match yet: the goals from zero instead of an empty page (a new player's first look)
  if (!pub && own) pub = P.readPublic(P.publicSummary([]));
  if (!pub) {
    if (mpCard) { const st = h('div', 'pf-strip'); st.append(mpCard); body.append(st); }
    // (owner 2026-12-04) a player whose open game is an older version: at least the match and win counts of the card
    const cd = opts && opts.card;
    if (cd && (cd.games | 0) > 0) body.append(h('div', 'prof-empty', tr('{0} maç oynadı, {1} galibiyeti var. Ayrıntılı istatistikleri ve başarımları, oyunu güncel sürümle açtığında burada görünür.', cd.games | 0, cd.wins | 0)));
    else body.append(h('div', 'prof-empty', tr('Bu oyuncunun maç geçmişi henüz paylaşılmadı. Oyunu bir sonraki açışında burada görünür.')));
    return;
  }
  const t = pub.s;
  const recs = Array.isArray(pub.r) ? pub.r : [];
  const achList = achievements(t, info);
  const totals = achievementTotals(achList);
  const goal = nextGoal(achList);

  // 1. At-a-glance row (6 tiles)
  body.append(buildGlance(t, recs));

  // 2. Competitive + motivation strip (MP rank card + own-profile next goal spotlight)
  const goalCard = own ? buildGoalCard(goal, totals) : null;
  if (mpCard || goalCard) {
    const strip = h('div', 'pf-strip' + (mpCard && goalCard ? ' two' : ''));
    if (goalCard) strip.append(goalCard);
    if (mpCard) strip.append(mpCard);
    body.append(strip);
  }

  // 3. Achievements (goals)
  const achHead = h('h3', 'prof-h pf-ach-h');
  achHead.append(h('span', '', tr('Başarımlar')), h('span', 'pf-ach-cnt', tr('{0} / {1} başarım', totals.earned, totals.total)));
  body.append(achHead);
  const achGrid = h('div', 'pf-ach-grid');
  for (const a of achList) achGrid.append(buildAchCard(a));
  body.append(achGrid);

  // 4. Summed totals (compact 4-column grid with painted icons)
  section(body, tr('Toplam İstatistikler'));
  const sg = h('div', 'pf-totals');
  const addStat = (iconEl, label, value) => {
    const d = h('div', 'pf-stat');
    const col = h('div', 'pf-stat-col');
    col.append(h('span', 'pf-stat-lbl', label), h('b', 'pf-stat-val', value));
    d.append(iconEl, col);
    sg.append(d);
  };
  for (const r of P.RES_KEYS) addStat(rawIcoBox(RES_ICON[r], 'pf-stat-ico'), tr('Toplanan {0}', RES_NAME[r]), fmtNum(t.stats.gathered[r]));
  for (const [k, n] of STAT_TR) addStat(icoBox(STAT_ICO[k] || 'b-towncenter', 'pf-stat-ico'), n, fmtNum(t.stats[k]));
  addStat(icoBox('c-ageup', 'pf-stat-ico'), tr('En yüksek çağ'), ageName(t.maxAge));
  body.append(sg);

  // 5. Recent matches at the bottom (owner 2026-12-04: "son maçlar toplam istatistiklerin altında olması lazım")
  section(body, tr('Son Maçlar'));
  if (!recs.length) body.append(h('div', 'prof-empty', own ? tr('Henüz maçın yok. İlk maçını bitirdiğinde burada görünür ve başarımların ilerlemeye başlar.') : tr('Henüz kayıtlı maç yok.')));
  else {
    const list = h('div', 'prof-list pf-matches');
    for (const r of recs) list.append(matchItem(r, ''));
    body.append(list);
  }
}

export default { firstLaunch, menuProfile, openProfile, ownPublic, renderPublic };
