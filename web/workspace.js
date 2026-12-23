import './hints.js';
import { BLOCK_GUIDE } from './block-guide.js';

const byId = (id) => document.getElementById('network-' + id);
function disclosure(parent, id, label, items) {
  const button = document.createElement('button'),
    panel = document.createElement('div');
  button.type = 'button';
  button.textContent = label;
  button.id = id + '-toggle';
  button.className = 'subtle-button menu-toggle';
  panel.className = 'lab-menu';
  panel.id = id + '-panel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', label);
  panel.popover = 'auto';
  button.popoverTargetElement = panel;
  for (const item of items) panel.append(typeof item === 'string' ? byId(item) : item);
  parent.append(button, panel);
  const place = () => {
    const r = button.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 10)) + 'px';
    panel.style.top =
      Math.max(
        8,
        Math.min(
          innerHeight - panel.offsetHeight - 8,
          r.bottom + panel.offsetHeight + 12 < innerHeight
            ? r.bottom + 5
            : r.top - panel.offsetHeight - 5,
        ),
      ) + 'px';
  };
  panel.addEventListener('toggle', () => {
    if (panel.matches(':popover-open')) {
      place();
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place);
    } else {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
    }
  });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('button') && panel.matches(':popover-open')) {
      panel.hidePopover();
      button.focus({ preventScroll: true });
    }
  });
  return button;
}
export function updateSettingsSummary() {
  const summary = document.querySelector('.settings-section .extra-settings summary');
  if (summary)
    summary.textContent =
      'Разогрев ' +
      Number(byId('warmup').value).toLocaleString('ru-RU', { maximumFractionDigits: 6 }) +
      ' ч · лимит ' +
      Number(byId('event-limit').value).toLocaleString('ru-RU') +
      ' событий';
}
export function organize({ groupBtn, report, help }) {
  const find = (s) => document.querySelector(s);
  const left = find('.command-left'),
    right = find('.command-right');
  const file = document.createElement('div'),
    tools = document.createElement('div');
  left.prepend(file, tools);
  byId('svg-export').textContent = 'Схема в SVG';
  byId('png-export').textContent = 'Схема в PNG';
  report.textContent = 'Скачать отчёт';
  byId('group').append('Группировать');
  byId('copy').append('Копировать');
  byId('arrange').textContent = 'Выровнять блоки';
  groupBtn.textContent = 'Свернуть в подмодель';
  disclosure(file, 'file', 'Файл', ['new', 'import', 'export', 'svg-export', 'png-export', report]);
  disclosure(tools, 'tools', 'Схема', ['arrange', 'readable', 'copy', 'group', groupBtn]);
  right.prepend(byId('validate'), byId('fit'));
  help.textContent = 'Справка';
  const transport = find('.transport');
  const extra = document.createElement('div');
  transport.append(extra);
  disclosure(extra, 'playback', 'Ещё', [find('.target-label'), 'run-to', find('.net-breakpoint')]);
  byId('step').textContent = 'Шаг';
  byId('fast').textContent = 'Без анимации';
  byId('validate').textContent = 'Проверить';
  const advanced = document.createElement('details');
  advanced.className = 'extra-settings';
  advanced.innerHTML = '<summary>Разогрев и лимит событий</summary><div class="settings-grid"></div>';
  const grid = find('.settings-grid');
  grid.after(advanced);
  advanced.lastChild.append(byId('warmup').parentElement, byId('event-limit').parentElement);
  updateSettingsSummary();
  byId('warmup').addEventListener('change', updateSettingsSummary);
  byId('event-limit').addEventListener('change', updateSettingsSummary);
  byId('seed').previousElementSibling.textContent = 'Зерно';
  byId('duration').previousElementSibling.textContent = 'Длительность, ч';
  const library = find('.network-library');
  library.querySelector('h2').textContent = 'Компоненты';
  library.querySelector('.rail-heading p').textContent = 'Нажмите или перетащите на схему';
  const presets = find('.library-section');
  library.prepend(presets);
  find('.library-scroll h3').remove();
  const info = find('.net-preset-info');
  const presetInfo = () => {
    if (info.querySelector('strong')) info.hidden = false;
    else info.hidden = true;
  };
  new MutationObserver(presetInfo).observe(info, { childList: true });
  presetInfo();
  for (const button of document.querySelectorAll('.library-item')) {
    button.dataset.hint = BLOCK_GUIDE[button.dataset.nodeType].purpose;
    button.removeAttribute('title');
  }
  for (const button of document.querySelectorAll('.block-info-button')) {
    button.dataset.hint = 'Как настроить блок и с чем его соединить. Открыть пример.';
    button.removeAttribute('title');
  }
  const hints = {
    'preset-select': 'Заменит текущую схему примером. Чтобы вернуть свою, нажмите Ctrl+Z.',
    duration: 'Сколько модельных часов наблюдать за системой.',
    seed: 'При одинаковом зерне и параметрах повторный расчёт даст тот же результат.',
    warmup: 'Начальный период, который исключается из измерений.',
    'event-limit': 'Расчёт остановится при достижении этого числа событий.',
    validate: 'Проверить связи и параметры перед запуском. Подробности появятся в предупреждениях.',
    fit: 'Подобрать масштаб так, чтобы всю схему было видно на поле.',
    run: 'Рассчитать модель и показать прохождение заявок по схеме.',
    fast: 'Сразу получить итоговые показатели и графики без воспроизведения событий.',
    step: 'Перейти к следующему событию журнала.',
    speed: 'Меняет только скорость показа событий. Результаты расчёта сохраняются.',
    stop: 'Остановить расчёт или воспроизведение.',
    pause: 'Приостановить или продолжить показ событий.',
    'zoom-in': 'Увеличить схему',
    'zoom-out': 'Уменьшить схему',
  };
  for (const [id, message] of Object.entries(hints)) byId(id).dataset.hint = message;
  for (const b of document.querySelectorAll(
    '.command-left > button[title],.network-topbar button[title]',
  )) {
    b.dataset.hint = b.title;
    b.removeAttribute('title');
  }
  document.getElementById('playback-toggle').dataset.hint =
    'Выполнить до заданного времени или остановиться на выбранном событии.';
  const actions = {
    statistics: 'Итоги расчёта по всей сети, блокам и классам заявок.',
    charts: 'Как менялись очереди и загрузка по ходу эксперимента.',
    log: 'Последовательность событий и переходов заявок.',
    warnings: 'Ошибки схемы и ограничения расчёта.',
    experiments: 'Повторить опыт несколько раз или сравнить разные значения параметра.',
    distributions: 'Исследовать распределения и потоки заявок.',
  };
  for (const tab of document.querySelectorAll('[data-results-tab]'))
    tab.dataset.hint = actions[tab.dataset.resultsTab];
  const panel = find('#property-panel'),
    scroll = find('.inspector-scroll');
  let key;
  const update = () => {
    const item = find('.graph-node.selected');
    const next = item?.dataset.id || find('#property-subtitle').textContent;
    if (key !== next) {
      scroll.scrollTop = 0;
      key = next;
    }
    const none =
      !item &&
      panel.querySelector(':scope > .inspector-empty') &&
      find('#property-subtitle').textContent === 'Выберите элемент схемы';
    find('.property-section').classList.toggle('empty-properties', !!none);
  };
  new MutationObserver(update).observe(panel, { childList: true });
  update();
}
