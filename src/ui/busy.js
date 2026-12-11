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
    if (opts && opts.loading) { showLoading(opts.loading); await new Promise((r) => setTimeout(r, 380)); }   // (the veil fades in first)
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

// (owner 2026-12-11: "minik bir loading olsun, yüklensin sonra açılsın") a full-screen loading veil while a match is
// built. Its spin and pulse are transform/opacity CSS animations, which the browser runs off the main thread, so they
// keep moving through the synchronous world build.
let veil = null;
export function showLoading(text) {
  if (typeof document === 'undefined') return;
  if (!veil) {
    const st = document.createElement('style');
    st.textContent = '#aev-load{position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;'
      + 'background:radial-gradient(ellipse at center,#1b2230 0%,#0a0d13 75%);opacity:0;transition:opacity .35s ease;pointer-events:all}'
      + '#aev-load.on{opacity:1}#aev-load .rg{position:relative;width:74px;height:74px}'
      + '#aev-load .rg i{position:absolute;inset:0;border-radius:50%;border:3px solid transparent;border-top-color:#e8c46a;will-change:transform;animation:aevsp 1.1s cubic-bezier(.5,.1,.5,.9) infinite}'
      + '#aev-load .rg i+i{inset:12px;border-top-color:transparent;border-bottom-color:#c9d4e6;animation-duration:1.6s;animation-direction:reverse}'
      + '#aev-load .rg b{position:absolute;left:50%;top:50%;width:12px;height:12px;margin:-6px;background:#e8c46a;transform:rotate(45deg);will-change:transform,opacity;animation:aevpl 1.1s ease-in-out infinite}'
      + '#aev-load .tx{font:600 15px/1 system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#c9d4e6;will-change:opacity;animation:aevfd 1.6s ease-in-out infinite}'
      + '@keyframes aevsp{to{transform:rotate(360deg)}}@keyframes aevpl{50%{transform:rotate(45deg) scale(.6);opacity:.5}}@keyframes aevfd{50%{opacity:.45}}';
    document.head.appendChild(st);
    veil = document.createElement('div'); veil.id = 'aev-load';
    veil.innerHTML = '<div class="rg"><i></i><i></i><b></b></div><div class="tx"></div>';
  }
  veil.querySelector('.tx').textContent = text || '';
  if (!veil.isConnected) document.body.appendChild(veil);
  void veil.offsetWidth; veil.classList.add('on');
}
export function hideLoading() {
  if (!veil || !veil.isConnected) return;
  const v = veil;
  // two frames after the build so the first frame of the match is already drawn behind it, then fade
  requestAnimationFrame(() => requestAnimationFrame(() => { v.classList.remove('on'); setTimeout(() => { if (!v.classList.contains('on')) v.remove(); }, 400); }));
}
