// Aevum - the "working" state of a menu button (owner 2026-12-01: "butona basınca bekliyorsun, basıldı mı
// anlaşılmıyor"). withBusy(btn, fn) marks the button on the click itself (class is-busy + a small CSS ring in the
// button's own text colour: style.css .btn-spin), ignores further clicks and clears it all when fn settles. The
// button keeps its size and its look; nothing else changes.
const busy = new WeakSet();
const quiet = (fn) => { try { return fn(); } catch (e) { return undefined; } };

export const isBusy = (btn) => !!btn && busy.has(btn);

// only the mark (for a button that is rebuilt while its work is still running: the new one gets the mark again)
export function showBusy(btn) {
  if (!btn || busy.has(btn)) return;
  busy.add(btn);
  quiet(() => {
    btn.classList.add('is-busy');
    btn.setAttribute('aria-busy', 'true');
    const sp = document.createElement('i');
    sp.className = 'btn-spin';
    btn.append(sp);
    btn._busySpin = sp;
  });
}
export function hideBusy(btn) {
  if (!btn || !busy.has(btn)) return;
  busy.delete(btn);
  quiet(() => {
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    if (btn._busySpin) btn._busySpin.remove();
    btn._busySpin = null;
  });
}

// resolves once the browser has painted (two frames): work that freezes the page (building a match, opening a save)
// starts after the pressed button and its ring are on screen. A hidden tab has no frames: the timer covers it.
export function afterPaint() {
  return new Promise((res) => {
    let done = false;
    const go = () => { if (!done) { done = true; res(); } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
    setTimeout(go, typeof requestAnimationFrame === 'function' ? 250 : 0);
  });
}

// opts.paint: fn freezes the page, so wait for a paint first (and skip fn if the button left the screen meanwhile);
// opts.also: other buttons that are disabled while this one works.
// -> fn's result (undefined for a click on a button that is already working)
export async function withBusy(btn, fn, opts) {
  if (!btn) return fn();
  if (busy.has(btn)) return undefined;
  const also = ((opts && opts.also) || []).filter((x) => x && x !== btn && !x.disabled);
  showBusy(btn);
  for (const x of also) x.disabled = true;
  try {
    if (opts && opts.loading) { showLoading(opts.loading, opts.card && opts.card()); await new Promise((r) => setTimeout(r, 620)); }   // (the veil fades in first)
    if (opts && opts.paint) {
      await afterPaint();
      if (btn.isConnected === false) { if (opts.loading) hideLoading(); return undefined; }
    }
    return await fn();
  } finally {
    if (opts && opts.loading) hideLoading();
    hideBusy(btn);
    for (const x of also) x.disabled = false;
  }
}

// for a button factory: the handler's promise (if it returns one) puts the button in the working state
export function busyOn(btn, r) {
  if (r && typeof r.then === 'function') withBusy(btn, () => r).catch(() => {});
  return r;
}

export default { withBusy, afterPaint, showBusy, hideBusy, isBusy, busyOn };

// (owner 2026-12-11) match loading: the chosen map card lifts off the setup screen, grows in the middle with its
// name and a thin gold line filling under it; when the world is ready the card dives in (grows and fades) onto the
// first frame. Only transform/opacity animate, which the browser runs off the main thread, so it keeps moving while the
// world is built synchronously.
let veil = null;
export function showLoading(text, card) {
  if (typeof document === 'undefined') return;
  if (!veil) {
    const st = document.createElement('style');
    st.textContent = '#aev-load{position:fixed;inset:0;z-index:99999;pointer-events:all;display:flex;align-items:center;justify-content:center}'
      + '#aev-load .bd{position:absolute;inset:0;background:radial-gradient(ellipse at center,#141a24 0%,#07090d 80%);opacity:0;transition:opacity .45s ease}'
      + '#aev-load.on .bd{opacity:1}'
      + '#aev-load .cd{position:relative;width:340px;display:flex;flex-direction:column;align-items:center;gap:16px;will-change:transform,opacity;transform-origin:50% 40%;transition:transform .6s cubic-bezier(.2,.8,.2,1),opacity .5s ease}'
      + '#aev-load .pic{width:340px;height:340px;border-radius:14px;overflow:hidden;border:1px solid rgba(242,197,82,.55);box-shadow:0 24px 70px rgba(0,0,0,.7),0 0 0 6px rgba(242,197,82,.06);background:#0d1118;display:flex;align-items:center;justify-content:center;font:700 120px/1 var(--serif,Georgia,serif);color:rgba(242,197,82,.5)}'
      + '#aev-load .pic canvas{width:100%;height:100%;display:block}'
      + '#aev-load .nm{font:600 22px/1 var(--serif,Georgia,serif);letter-spacing:.14em;color:var(--gold,#f2c552)}'
      + '#aev-load .sub{font:500 11px/1 var(--sans,system-ui,sans-serif);letter-spacing:.28em;text-transform:uppercase;color:rgba(201,212,230,.7);margin-top:-8px}'
      + '#aev-load .ln{width:220px;height:2px;background:rgba(242,197,82,.15);border-radius:2px;overflow:hidden}'
      + '#aev-load .ln i{display:block;height:100%;background:var(--gold,#f2c552);transform-origin:0 50%;transform:scaleX(0);will-change:transform}'
      + '#aev-load.on .ln i{animation:aevln 3s cubic-bezier(.15,.7,.3,1) forwards}'
      + '#aev-load.done .ln i{animation:none;transform:scaleX(1);transition:transform .2s ease}'
      + '#aev-load.done .cd{transform:scale(1.9)!important;opacity:0;transition:transform .9s cubic-bezier(.4,0,.2,1),opacity .7s ease}'
      + '#aev-load.done .bd{opacity:0;transition:opacity 1s ease .2s}'
      + 'body.aev-intro .hud{opacity:0!important;transition:none!important}body.aev-hudin .hud{transition:opacity .7s ease!important}'
      + '@keyframes aevln{to{transform:scaleX(.9)}}';
    document.head.appendChild(st);
    veil = document.createElement('div'); veil.id = 'aev-load';
    veil.innerHTML = '<div class="bd"></div><div class="cd"><div class="pic"></div><div class="nm"></div><div class="sub"></div><div class="ln"><i></i></div></div>';
  }
  veil.className = '';
  const pic = veil.querySelector('.pic'), cd = veil.querySelector('.cd');
  pic.innerHTML = '';
  const src = card && card.src;
  if (src && src.width) { const k = document.createElement('canvas'); k.width = 680; k.height = 680; const x = k.getContext('2d'); x.imageSmoothingEnabled = true; x.drawImage(src, 0, 0, 680, 680); pic.append(k); }
  else pic.textContent = '?';
  veil.querySelector('.nm').textContent = (card && card.name) || '';
  veil.querySelector('.sub').textContent = text || '';
  document.body.classList.remove('aev-hudin'); document.body.classList.add('aev-intro');
  if (!veil.isConnected) document.body.appendChild(veil);
  // start where the card sat on the setup screen (FLIP), then glide to the middle
  const from = card && card.el && card.el.getBoundingClientRect ? card.el.getBoundingClientRect() : null;
  cd.style.transition = 'none';
  if (from && from.width) {
    const r = pic.getBoundingClientRect(), k = from.width / r.width;
    cd.style.transform = 'translate(' + (from.left + from.width / 2 - (r.left + r.width / 2)) + 'px,' + (from.top + from.height / 2 - (r.top + r.height / 2)) + 'px) scale(' + k + ')';
  } else { cd.style.transform = 'scale(.85)'; cd.style.opacity = '0'; }
  void cd.offsetWidth;
  cd.style.transition = ''; cd.style.transform = ''; cd.style.opacity = '';
  veil.classList.add('on');
}
export function hideLoading() {
  if (!veil || !veil.isConnected) return;
  const v = veil;
  // two frames after the build, so the first frame of the match is drawn behind it, then the card dives in
  requestAnimationFrame(() => requestAnimationFrame(() => { v.classList.add('done');
    setTimeout(() => { const b = document.body; b.classList.add('aev-hudin'); b.classList.remove('aev-intro'); }, 750);   // (the game's bars fade in after the world)
    setTimeout(() => { if (v.classList.contains('done')) v.remove(); document.body.classList.remove('aev-hudin'); }, 1600); }));
}
