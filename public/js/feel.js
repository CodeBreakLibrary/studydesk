/* How buttons feel: instant press, a ripple, a name bubble for icon-only buttons, and a small buzz where phones allow it. */
(function () {
  const U = App.u;
  const h = U.h;
  const TARGET = 'button, a[href], summary, label.btn, [role="button"]';
  const RIPPLE = '.btn, .tool, .filter, .segment > *';
  const BUZZ = '.btn, .tabs a, .more, .filter, .segment > *, .tool, .date, .cell > a';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const look = () => (App.store && App.store.look ? App.store.look() : { haptics: true, labels: true });

  const press = { el: null, at: 0, timer: 0, pointer: -1 };
  let hint = null;

  /* The one called "Options for Biology" says so while it's held, even though it only shows three dots. */
  const nameOf = (el) => {
    const label = (el.getAttribute('aria-label') || '').trim();
    const shown = (el.textContent || '').trim();
    return label && label !== shown && shown.length <= 2 ? label : '';
  };

  function showHint(el) {
    const name = look().labels ? nameOf(el) : '';
    if (!name || !el.isConnected) return;
    if (!hint) { hint = h('div', { class: 'hint', role: 'tooltip' }); document.body.append(hint); }
    hint.textContent = name;
    hint.classList.add('show');
    const box = el.getBoundingClientRect();
    const width = hint.offsetWidth;
    const left = Math.min(Math.max(8, box.left + box.width / 2 - width / 2), window.innerWidth - width - 8);
    const above = box.top - hint.offsetHeight - 10;
    hint.style.left = `${left}px`;
    hint.style.top = `${above < 8 ? box.bottom + 10 : above}px`;
  }
  const hideHint = () => { if (hint) hint.classList.remove('show'); };

  function ripple(el, x, y) {
    if (calm.matches || !el.matches(RIPPLE)) return;
    const box = el.getBoundingClientRect();
    const size = Math.max(box.width, box.height) * 2;
    const dot = h('span', { class: 'ripple', 'aria-hidden': 'true', vars: { '--x': `${x - box.left - size / 2}px`, '--y': `${y - box.top - size / 2}px`, '--s': `${size}px` } });
    el.append(dot);
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
    setTimeout(() => dot.remove(), 700);
  }

  function release() {
    clearTimeout(press.timer);
    const el = press.el;
    press.el = null;
    hideHint();
    if (!el) return;
    /* A very quick tap still shows the press for a moment. */
    setTimeout(() => el.classList.remove('pressed'), Math.max(0, 110 - (performance.now() - press.at)));
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.target.closest ? e.target.closest(TARGET) : null;
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    release();
    press.el = el;
    press.at = performance.now();
    press.pointer = e.pointerId;
    el.classList.add('pressed');
    ripple(el, e.clientX, e.clientY);
    press.timer = setTimeout(() => showHint(el), e.pointerType === 'mouse' ? 450 : 320);
  }, { passive: true });

  /* Sliding off a button cancels the tap, so it stops showing as pressed. */
  document.addEventListener('pointermove', (e) => {
    if (!press.el || e.pointerId !== press.pointer) return;
    const box = press.el.getBoundingClientRect();
    const inside = e.clientX >= box.left - 8 && e.clientX <= box.right + 8 && e.clientY >= box.top - 8 && e.clientY <= box.bottom + 8;
    press.el.classList.toggle('pressed', inside);
    if (!inside) { clearTimeout(press.timer); hideHint(); }
  }, { passive: true });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, release, { passive: true });
  window.addEventListener('blur', release);
  window.addEventListener('scroll', () => { if (press.el) { press.el.classList.remove('pressed'); release(); } hideHint(); }, { passive: true, capture: true });

  /* Keyboard: the focused button gets its name shown too. */
  document.addEventListener('focusin', (e) => { const el = e.target; if (el.matches && el.matches(TARGET) && el.matches(':focus-visible')) showHint(el); });
  document.addEventListener('focusout', hideHint);

  document.addEventListener('click', (e) => {
    const el = e.target.closest ? e.target.closest(BUZZ) : null;
    if (el && !el.disabled && look().haptics && navigator.vibrate) navigator.vibrate(8);
  }, { capture: true, passive: true });

  /* Icon-only buttons also get the browser's own tooltip for mouse users. */
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      for (const el of [n, ...n.querySelectorAll('[aria-label]')]) if (el.getAttribute && el.matches(TARGET) && nameOf(el) && !el.title) el.title = nameOf(el);
    }
  }).observe(document.body, { childList: true, subtree: true });
}());
