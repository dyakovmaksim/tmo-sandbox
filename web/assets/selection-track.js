const tracks = new WeakMap();
// Decoration only: the host keeps its native buttons, focus and selection behavior.
export function mountSelectionTrack(group) {
  if (tracks.has(group)) return tracks.get(group);
  const marker = document.createElement('span');
  marker.className = 'selection-indicator';
  marker.setAttribute('aria-hidden', 'true');
  group.prepend(marker);
  group.classList.add('selection-track');
  let frame = 0,
    readyFrame = 0,
    destroyed = false;
  function update() {
    if (destroyed) return;
    const selected = [...group.children].find(
      (child) =>
        child.matches('button[aria-pressed="true"],button[aria-selected="true"]') && !child.hidden,
    );
    if (!selected) {
      marker.hidden = true;
      return;
    }
    const r = selected.getBoundingClientRect(),
      g = group.getBoundingClientRect();
    marker.hidden = !r.width || !r.height;
    if (marker.hidden) return;
    marker.style.width = r.width + 'px';
    marker.style.height = r.height + 'px';
    marker.style.borderRadius = getComputedStyle(selected).borderRadius;
    marker.style.transform = `translate(${r.left - g.left - group.clientLeft + group.scrollLeft}px,${r.top - g.top - group.clientTop + group.scrollTop}px)`;
    if (!group.hasAttribute('data-selection-ready')) {
      cancelAnimationFrame(readyFrame);
      readyFrame = requestAnimationFrame(() => {
        if (!destroyed) group.dataset.selectionReady = 'true';
      });
    }
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }
  const mutations = new MutationObserver(schedule);
  mutations.observe(group, {
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-selected', 'hidden', 'disabled'],
    childList: true,
    characterData: true,
  });
  const resize = new ResizeObserver(schedule);
  resize.observe(group);
  for (const child of group.children) if (child.matches('button')) resize.observe(child);
  document.fonts.ready.then(schedule);
  update();
  const api = {
    update,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(readyFrame);
      mutations.disconnect();
      resize.disconnect();
      marker.remove();
      group.classList.remove('selection-track');
      group.removeAttribute('data-selection-ready');
      tracks.delete(group);
    },
  };
  tracks.set(group, api);
  return api;
}
export function mountSelectionExamples(motion) {
  const groups = document.querySelectorAll(
    '.floating-mobile-nav,.icon-weight,.filter-group,.selection-demo,.feedback-variants,.segment[role=tablist],.mini-tabs',
  );
  for (const group of groups) mountSelectionTrack(group);
  const content = {
    overview: ['01 / ОБЗОР', 'Всё в одном месте.', 'Компоненты, материалы и состояния одной коллекции.'],
    materials: [
      '02 / МАТЕРИАЛЫ',
      'Поверхности с характером.',
      'Матовое стекло, прозрачные слои и внутренний свет.',
    ],
    details: [
      '03 / ДЕТАЛИ',
      'Внимание к каждому жесту.',
      'Выбор, фокус и нажатие — части одного интерфейса.',
    ],
  };
  document.querySelectorAll('[data-selection-view]').forEach((button) =>
    button.addEventListener('click', () => {
      for (const sibling of button.parentElement.querySelectorAll('button'))
        sibling.setAttribute('aria-pressed', String(sibling === button));
      const [label, title, copy] = content[button.dataset.selectionView];
      document.querySelector('#selection-preview-label').textContent = label;
      document.querySelector('#selection-preview-title').textContent = title;
      document.querySelector('#selection-preview-copy').textContent = copy;
      const preview = document.querySelector('.selection-preview');
      preview.getAnimations().forEach((animation) => animation.cancel());
      motion.animate(preview, [
        { opacity: 0.45, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ]);
    }),
  );
}
