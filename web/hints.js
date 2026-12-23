// One transient explanation, including controls rebuilt after a model change.
const tip = document.createElement('div');
tip.id = 'lab-hint';
tip.setAttribute('role', 'tooltip');
tip.hidden = true;
document.body.append(tip);
let anchor, timer;
function close() {
  clearTimeout(timer);
  if (anchor) {
    const ids = (anchor.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter((id) => id && id !== tip.id);
    if (ids.length) anchor.setAttribute('aria-describedby', ids.join(' '));
    else anchor.removeAttribute('aria-describedby');
  }
  anchor = null;
  tip.hidden = true;
}
function show(target, delay) {
  if (!target || target === anchor) return;
  close();
  anchor = target;
  timer = setTimeout(() => {
    if (!target.isConnected || target.closest('dialog') || target.matches(':disabled')) return close();
    const r = target.getBoundingClientRect();
    if (!r.width || !r.height) return close();
    tip.textContent = target.dataset.hint;
    tip.hidden = false;
    const w = tip.offsetWidth,
      h = tip.offsetHeight;
    const side = target.closest('.network-library') && r.right + w + 20 < innerWidth;
    const x = side ? r.right + 9 : r.left + (r.width - w) / 2;
    const y = side
      ? r.top + (r.height - h) / 2
      : r.bottom + h + 16 < innerHeight
        ? r.bottom + 8
        : r.top - h - 8;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
    target.setAttribute(
      'aria-describedby',
      [target.getAttribute('aria-describedby') || '', tip.id].join(' ').trim(),
    );
  }, delay);
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch' || e.buttons || e.target.closest('.node-port')) return;
  show(e.target.closest('[data-hint]'), 380);
});
document.addEventListener('pointerout', (e) => {
  if (anchor && anchor.contains(e.target) && !anchor.contains(e.relatedTarget)) close();
});
document.addEventListener('focusin', (e) => {
  if (e.target.matches(':focus-visible')) show(e.target.closest('[data-hint]'), 150);
});
document.addEventListener('focusout', close);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
for (const event of ['pointerdown', 'scroll', 'resize', 'blur', 'dragstart'])
  window.addEventListener(event, close, true);
