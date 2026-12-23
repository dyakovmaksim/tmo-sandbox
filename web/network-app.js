import { simulationWorker } from './simulation-worker.js';
import { renderOverview, clearReport, renderJournal, heading, validation } from './network-report.js';
let refreshJournal = null;
import { formatValue, attachPrecision } from './precision.js';
import { organize, updateSettingsSummary } from './workspace.js';
import { networkLabels as labels, notationGuide, typeset } from './metric-notation.js';
import { mountSelectionTrack } from './assets/selection-track.js';
import { GraphEditor } from './graph-editor.js';
import { NETWORK_PRESETS, networkPreset } from './network-presets.js';
import { validateNetwork } from './network-engine.js';
import { chart, histogram, ecdf, palette } from './network-charts.js';
import { expandModel, collapseSelected } from './network-model.js';
import { mountLabs } from './network-labs.js';
const $ = (id) => document.getElementById(id),
  el = (tag, cls = '', text) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text !== undefined) x.textContent = text;
    return x;
  };
const val = (v) =>
  typeof v === 'number'
    ? Number.isFinite(v)
      ? formatValue(v, 3, Number.isInteger(v))
      : '∞'
    : v == null
      ? '—'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
const pct = (v) => (Number.isFinite(v) ? formatValue(v * 100) + '%' : '—'),
  get = (o, ...keys) => keys.map((k) => o?.[k]).find((v) => v !== undefined) ?? null;
function metricName(k) {
  if (k === 'throughput' && result && !result.model.nodes.some((n) => n.type === 'sink'))
    return 'Пропускная способность X';
  return labels[k] ?? k;
}
function reportMetrics() {
  return Object.entries(result.metrics).filter(([k]) => k !== 'rejectionProbability');
}
const percents = new Set([
    'utilization',
    'idleProbability',
    'waitedProbability',
    'rejectionProbability',
    'lossProbability',
    'availability',
    'deadlineMissRate',
  ]),
  display = (k, v) =>
    percents.has(k)
      ? pct(v)
      : typeof v === 'number' && /^(mean|throughput|variance|p[0-9]|observedDuration)/.test(k)
        ? formatValue(v)
        : val(v);
function table(headers, rows) {
  const wrap = el('div', 'net-table-wrap');
  wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', headers.join(', '));
  const t = el('table', 'net-table'),
    head = el('thead'),
    hr = el('tr'),
    body = el('tbody');
  headers.forEach((h) => hr.append(el('th', '', h)));
  head.append(hr);
  for (const row of rows) {
    const tr = el('tr');
    row.forEach((cell) => tr.append(typeset(el('td', '', cell))));
    body.append(tr);
  }
  t.append(head, body);
  wrap.append(t);
  return wrap;
}
function download(name, content, type = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const u = URL.createObjectURL(blob),
    a = el('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
const json = (x) => JSON.stringify(x, null, 2),
  csv = (rows) =>
    '\uFEFF' +
    rows
      .map((r) => r.map((x) => '"' + String(x ?? '').replaceAll('"', '""') + '"').join(';'))
      .join('\n');
const listen = (id, type, fn) => $(id)?.addEventListener(type, fn);
let graph,
  selected = null,
  result = null,
  analytic = null,
  runModel = null,
  worker = null,
  replayIndex = 0,
  replayTimer = null,
  replayStates = {},
  charts = [],
  saveTimer,
  dirty = false,
  initializing = true,
  labs;
const safeGet = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  safeSet = (k, v) => {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  };
document.documentElement.dataset.theme = safeGet('tmo-theme') || 'dark';
function announce(text, kind = 'info') {
  if ($('network-status')) {
    $('network-status').textContent = text;
    $('network-status').dataset.state = kind;
  }
}
function markBusy(state) {
  for (const id of [
    'network-run',
    'network-step',
    'network-run-to',
    'network-fast',
    'network-experiment-run',
  ]) {
    if ($(id)) $(id).disabled = state;
  }
  for (const id of ['network-export-results', 'network-export-csv'])
    if ($(id)) $(id).disabled = state || !result || dirty;
  if ($('network-stop')) $('network-stop').disabled = !state && !result;
  if ($('network-pause')) $('network-pause').disabled = state || !result || dirty;
  if ($('network-run')) {
    $('network-run').setAttribute('aria-busy', String(state));
    const span = $('network-run').querySelector('span');
    if (span) span.textContent = state ? 'Расчёт…' : 'Запустить';
  }
}
const settingsFields = [
  ['network-duration', 'duration', 800],
  ['network-seed', 'seed', 42],
  ['network-warmup', 'warmup', 0],
  ['network-event-limit', 'maxEvents', 150000],
];
function getModel() {
  const m = graph.getModel();
  m.settings = { ...m.settings };
  for (const [id, k, d] of settingsFields)
    m.settings[k] = $(id) ? Number($(id).value) : (m.settings[k] ?? d);
  const n = $('network-project-name');
  if (n && 'value' in n && n.value.trim()) m.name = n.value.trim();
  return m;
}
function showSettings(m) {
  for (const [id, k, d] of settingsFields) if ($(id)) $(id).value = m.settings?.[k] ?? d;
  updateSettingsSummary();
  const n = $('network-project-name');
  if (n && 'value' in n) n.value = m.name || 'Новая сеть';
  else if (n) n.textContent = m.name || 'Новая сеть';
}
let autosaveEnabled = true;
function flushLocal() {
  if (!autosaveEnabled) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!safeSet('tmo-network-v1', json(getModel())))
    announce('Локальное хранилище недоступно. Экспортируйте JSON.', 'warning');
}
function saveLocal() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushLocal, 200);
}
function clearResults(loading = false) {
  charts.forEach((f) => f());
  charts = [];
  refreshJournal = null;
  for (const id of ['network-node-stats', 'network-class-stats', 'sample-stats', 'network-analytic'])
    $(id).replaceChildren();
  clearReport(loading);
}
function load(m, remember = true) {
  haltReplay();
  stopTask();
  initializing = true;
  try {
    graph.load(m, { remember });
    if (remember) {
      try {
        sessionStorage.setItem('tmo-before-preset', graph.undoStack.at(-1));
      } catch {}
    }
    showSettings(graph.getModel());
  } finally {
    initializing = false;
  }
  result = null;
  runModel = null;
  dirty = true;
  clearResults();
  resetReplay();
  markBusy(false);
  saveLocal();
  announce('Модель «' + (m.name || 'Новая сеть') + '» готова к запуску');
  labs?.refresh(true);
}
function changed(m) {
  if (initializing) return;
  const preset = $('network-preset-select');
  if (preset) {
    preset.value = '';
    const info = document.querySelector('.net-preset-info');
    if (info) info.textContent = 'Пользовательская модель';
  }
  if (m?.settings) showSettings(m);
  dirty = true;
  haltReplay();
  stopTask();
  result = null;
  runModel = null;
  clearResults();
  resetReplay();
  markBusy(false);
  saveLocal();
  announce('Модель изменена. Запустите новый расчёт.', 'warning');
  labs?.refresh(true);
}
function presetList() {
  const box = $('network-preset-list');
  if (!box) return;
  box.replaceChildren();
  const select = el('select'),
    placeholder = el('option', '', 'Выберите пример');
  placeholder.value = '';
  select.append(placeholder);
  select.id = 'network-preset-select';
  for (const group of [...new Set(NETWORK_PRESETS.map((p) => p.group))]) {
    const optgroup = el('optgroup');
    optgroup.label = group;
    for (const p of NETWORK_PRESETS.filter((x) => x.group === group)) {
      const o = el('option', '', p.model.name);
      o.value = p.id;
      optgroup.append(o);
    }
    select.append(optgroup);
  }
  const info = el('div', 'net-preset-info');
  select.addEventListener('change', () => {
    const p = NETWORK_PRESETS.find((x) => x.id === select.value);
    if (!p) return;
    load(networkPreset(p.id));
    announce('Модель «' + p.model.name + '». Вернуть схему — Ctrl+Z или «Отменить».');
    info.replaceChildren(
      el('strong', '', p.model.name),
      el('div', '', p.model.description),
      el('div', '', p.model.question),
    );
  });
  box.append(select, info);
  select.value = '';
  info.textContent = 'Выберите готовую модель, чтобы заменить текущую схему.';
}
function stopTask() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  markBusy(false);
}
function spawnTask(payload, onMessage) {
  stopTask();
  markBusy(true);
  try {
    worker = simulationWorker('./network-worker.js');
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        onMessage(data);
        return;
      }
      stopTask();
      if (data.type === 'error') {
        announce(data.error, 'error');
        if ($('network-warnings'))
          $('network-warnings').replaceChildren(el('p', 'net-warning', data.error));
        onMessage(data);
        return;
      }
      onMessage(data);
    };
    worker.onerror = (e) => {
      stopTask();
      announce('Ошибка потока: ' + e.message, 'error');
      onMessage({ type: 'error', error: e.message });
    };
    worker.postMessage(payload);
  } catch (e) {
    stopTask();
    announce(e.message, 'error');
    onMessage({ type: 'error', error: e.message });
  }
}
function validInputs() {
  const bad = document.querySelector('.network-inspector input:invalid');
  if (!bad) return true;
  bad.closest('details')?.setAttribute('open', '');
  bad.reportValidity();
  announce('Исправьте значение в панели свойств и эксперимента.', 'error');
  return false;
}
function run({ fast = false, until = null, one = false } = {}) {
  if (!validInputs()) return;
  haltReplay();
  let m = getModel();
  if (until !== null) {
    if (!Number.isFinite(until) || until <= 0) {
      announce('Введите положительное время.', 'error');
      return;
    }
    m.settings.duration = until;
    m.settings.warmup = Math.min(m.settings.warmup || 0, Math.max(0, until - 1e-6));
  }
  let v;
  try {
    v = validateNetwork(expandModel(m));
  } catch (e) {
    announce(e.message, 'error');
    return;
  }
  if (!v.valid) {
    document.querySelector('[data-results-tab=warnings]')?.click();
    announce('Исправьте модель: ' + v.errors.join(' · '), 'error');
    validation(v.errors, v.warnings);
    return;
  }
  dirty = false;
  runModel = m;
  result = null;
  clearResults(true);
  announce('Вычисляется календарь событий…', 'busy');
  spawnTask({ type: 'run', model: m }, (data) => {
    if (data.type === 'error') {
      clearResults();
      validation([data.error]);
      document.querySelector('[data-results-tab=warnings]').click();
      return;
    }
    result = data.result;
    analytic = data.analytic;
    markBusy(false);
    renderResults();
    resetReplay();
    announce(
      dirty
        ? 'Расчёт завершён для предыдущей версии модели.'
        : 'Расчёт готов · завершено заявок — ' + val(get(result.metrics, 'completed', 'departed')),
      dirty ? 'warning' : 'success',
    );
    if (one && !dirty) stepReplay();
    else if (!fast && !dirty && result.events?.length) playReplay();
  });
}
function timeText(t) {
  if ($('network-time')) $('network-time').textContent = 't = ' + val(t) + ' ч';
}
function resetReplay() {
  document.querySelector('.network-runbar').classList.remove('has-playback');
  $('network-log')?.querySelector('.event-active')?.classList.remove('event-active');
  if ($('net-replay-progress')) $('net-replay-progress').style.transform = 'scaleX(0)';
  replayIndex = 0;
  replayStates = {};
  graph.setActiveStates({});
  timeText(0);
}
function haltReplay() {
  clearTimeout(replayTimer);
  replayTimer = null;
  if ($('network-pause')) {
    $('network-pause').textContent = 'Продолжить';
    $('network-pause').setAttribute('aria-pressed', 'false');
  }
}
function renderEvent(e) {
  document.querySelector('.network-runbar').classList.add('has-playback');
  const id = (e.nodeId || e.node || e.to || '').split('/')[0];
  const state = e.nodeState || e.state || {};
  for (const x of Object.values(replayStates)) x.active = false;
  if (id) {
    const prev = replayStates[id] || {};
    replayStates[id] = {
      ...prev,
      ...state,
      active: true,
      kind: e.kind || e.type,
      queue: state.queue ?? e.queue ?? prev.queue ?? 0,
      busy: state.busy ?? e.busy ?? prev.busy ?? 0,
    };
  }
  graph.setActiveStates({
    ...replayStates,
    activeNode: id,
    edgeId: e.edgeId,
    activeEdge: e.edgeId,
    event: e,
  });
  timeText(e.time ?? e.t ?? 0);
  if ($('net-replay-progress'))
    $('net-replay-progress').style.transform =
      'scaleX(' + replayIndex / Math.max(1, result.events.length) + ')';
  if ($('network-log')) {
    const last = $('network-log').querySelector('.event-active');
    last?.classList.remove('event-active');
    $('network-log')
      .querySelector("[data-event-index='" + (replayIndex - 1) + "']")
      ?.classList.add('event-active');
  }
}
function stepReplay() {
  if (!result?.events?.length || dirty || replayIndex >= result.events.length) return false;
  const event = result.events[replayIndex++];
  renderEvent(event);
  return true;
}
function playReplay() {
  if (!result || dirty) return;
  haltReplay();
  if (replayIndex >= result.events.length) resetReplay();
  if ($('network-pause')) {
    $('network-pause').textContent = 'Пауза';
    $('network-pause').setAttribute('aria-pressed', 'true');
  }
  const tick = () => {
    const speed = Math.max(0.25, Number($('network-speed')?.value || 1));
    let moved = false;
    for (let i = 0; i < Math.min(30, Math.max(1, Math.floor(speed))); i++) {
      moved = stepReplay() || moved;
      const breakpoint = $('network-breakpoint')?.value;
      if (breakpoint && result.events[replayIndex - 1]?.kind === breakpoint) {
        haltReplay();
        announce(
          'Точка останова: ' +
            (names[breakpoint] || breakpoint) +
            ' · t=' +
            val(result.events[replayIndex - 1].time),
        );
        return;
      }
    }
    if (moved && replayIndex < result.events.length) {
      replayTimer = setTimeout(tick, 110 / Math.min(1, speed));
    } else {
      haltReplay();
      announce('Воспроизведение записанного журнала завершено.', 'success');
    }
  };
  tick();
}
const metricHints = {
  arrivals: 'Сколько заявок поступило за период измерения.',
  completed: 'Заявки, завершившие путь в этот период. Часть могла поступить во время разогрева.',
  lost: 'Заявки, потерянные за период измерения.',
  active: 'Сколько заявок осталось в сети к моменту остановки.',
  throughput: 'Число завершений в среднем за один модельный час.',
  meanQueue: 'Среднее по времени число ожидающих во всех очередях сети вместе.',
  meanSystem: 'Среднее по времени число заявок во всей сети, включая обслуживание.',
  meanWait: 'Сколько времени заявка в среднем проводит в ожидании.',
  meanSojourn: 'Среднее время от поступления до завершения пути через сеть.',
  rejectionProbability: 'Доля потерянных заявок за период измерения.',
};
const names = {
  arrival: 'Поступление',
  move: 'Переход',
  start: 'Начало услуги',
  complete: 'Завершение',
  completed: 'Выход',
  departure: 'Выход',
  reject: 'Отказ',
  abandon: 'Уход',
  breakdown: 'Поломка',
  repair: 'Восстановление',
  fork: 'Разделение',
  join: 'Синхронизация',
  batch: 'Партия',
  unbatch: 'Разделение партии',
};
Object.assign(names, {
  source: 'Поступление',
  arrive: 'Вход в блок',
  travel: 'Переход',
  sink: 'Выход',
  queued: 'В очередь',
  dequeue: 'Из очереди',
  rejected: 'Потеря',
  acquire: 'Ресурс занят',
  release: 'Ресурс освобождён',
  feedback: 'Возврат',
  delay: 'Задержка',
  'delay-done': 'Конец задержки',
  'gate-wait': 'Ожидание открытия',
  'resource-wait': 'Ожидание ресурса',
  'join-wait': 'Ожидание ветвей',
  joined: 'Синхронизация',
  'batch-wait': 'Сбор партии',
  batched: 'Партия собрана',
  custom: 'Переход состояния',
  cycle: 'Цикл',
  interrupted: 'Прерывание',
  monitor: 'Наблюдение',
  orbit: 'На орбиту',
  preempt: 'Вытеснение',
  retrial: 'Повторная попытка',
  'route-decision': 'Выбор маршрута',
  schedule: 'Смена расписания',
  'service-done': 'Конец услуги',
  'service-error': 'Ошибка обслуживания',
  timeout: 'Таймаут',
  transform: 'Смена атрибутов',
  'blocked-after-service': 'Блокировка',
  unblocked: 'Разблокировка',
});
function renderResults(formatOnly = false) {
  const r = result,
    m = r.metrics;
  renderOverview($('network-metrics'), r, {
    display,
    val,
    table,
    metricName,
    metricHints,
    notationGuide,
  });
  const summary = $('sample-stats');
  summary.replaceChildren(
    el(
      'p',
      'net-muted',
      'P95 — время, которое не превысили 95 % наблюдений. Время дано в часах, дисперсия — в ч².' +
        (r.samples?.truncated ? ' Выборка ограничена по размеру.' : ''),
    ),
  );
  const samples = r.samples || {},
    desc = [];
  for (const [label, arr] of [
    ['Ожидание', samples.waits],
    ['Время пребывания', samples.sojourns],
    ['Услуга', samples.services],
  ])
    if (Array.isArray(arr) && arr.length) {
      const x = arr.slice().sort((a, b) => a - b),
        q = (p) => x[Math.floor((x.length - 1) * p)],
        mean = x.reduce((a, b) => a + b, 0) / x.length,
        variance = x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length;
      desc.push([
        label,
        x.length,
        val(x[0]),
        val(x.at(-1)),
        val(q(0.5)),
        val(q(0.9)),
        val(q(0.95)),
        val(q(0.99)),
        val(variance),
        val(Math.sqrt(variance)),
      ]);
    }
  summary.parentElement.hidden = !desc.length;
  if (desc.length)
    summary.append(
      table(
        [
          'Этап',
          'Замеров',
          'Мин.',
          'Макс.',
          'Медиана',
          'P90',
          'P95',
          'P99',
          'Дисперсия D',
          'Отклонение σ',
        ],
        desc,
      ),
    );
  const rows = Object.entries(r.nodes || {}).map(([id, st]) => [
    result.model?.nodes.find((n) => n.id === id)?.label ||
      runModel?.nodes.find((n) => n.id === id)?.label ||
      id,
    val(get(st, 'arrived', 'arrivals', 'entered')),
    val(get(st, 'completed', 'departed')),
    val(get(st, 'rejected', 'lost')),
    val(get(st, 'meanQueue', 'meanQueueLength')),
    pct(st.utilization),
    pct(st.blockedFraction),
    val(get(st, 'meanWait', 'meanWaitingTime')),
    val(st.queue),
  ]);
  if ($('network-node-stats'))
    $('network-node-stats').replaceChildren(
      heading(
        'Работа компонентов',
        'Средняя очередь и ожидание рассчитаны отдельно для каждого узла. Прочерк означает, что показатель неприменим.',
      ),
      table(
        [
          'Компонент',
          'Вошло',
          'Вышло',
          'Потери',
          'Очередь Lq',
          'Загрузка ρ',
          'Блокировка',
          'Ожидание, ч',
          'В очереди в конце',
        ],
        rows,
      ),
    );
  if ($('network-class-stats'))
    $('network-class-stats').replaceChildren(
      table(
        ['Класс', 'Поступило', 'Завершено', 'Потери', 'Время в сети, ч'],
        Object.entries(r.classes || {}).map(([k, v]) => [
          k,
          val(get(v, 'arrivals', 'arrived', 'generated')),
          val(v.completed),
          val(get(v, 'rejected', 'lost')),
          val(get(v, 'meanSojourn', 'meanSojournTime')),
        ]),
      ),
    );
  $('network-class-stats').parentElement.hidden = !Object.keys(r.classes || {}).length;
  $('network-node-stats')
    .querySelectorAll('tbody tr')
    .forEach((row, i) => {
      const stat = Object.values(r.nodes)[i],
        cell = row.cells[5];
      if (Number.isFinite(stat.utilization)) {
        const bar = el('span', 'load-meter');
        bar.style.setProperty('--level', Math.max(0, Math.min(100, stat.utilization * 100)) + '%');
        cell.prepend(bar);
      }
    });
  renderAnalytic();
  renderPlots();
  if (formatOnly) {
    refreshJournal?.();
    return;
  }
  refreshJournal = renderJournal(
    $('network-log'),
    r,
    names,
    (t) => formatValue(t, 5),
    table,
    () => replayIndex,
  );
  validation([], r.warnings, true);
  const panel = $('network-metrics');
  if (panel && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    panel.animate(
      [
        { opacity: 0.5, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 230, easing: 'cubic-bezier(.23,1,.32,1)' },
    );
}
function renderAnalytic() {
  const box = $('network-analytic');
  if (!box) return;
  box.replaceChildren(heading('Аналитическое решение'));
  if (
    !analytic ||
    analytic.supported === false ||
    analytic.applicable === false ||
    analytic.valid === false
  ) {
    box.append(
      el(
        'p',
        'net-muted',
        analytic?.reason ||
          'Для этой топологии нет подтверждённого аналитического решения. Используйте репликации.',
      ),
    );
    return;
  }
  box.append(
    el('p', 'net-muted', analytic.model || analytic.method || analytic.name || 'Аналитическое решение'),
  );
  const metrics = analytic.metrics || analytic.system || {};
  const aliases = {
      meanQueueLength: 'meanQueue',
      meanWaitingTime: 'meanWait',
      meanSystemSize: 'meanSystem',
      meanSojournTime: 'meanSojourn',
    },
    seen = new Set(),
    mapped = Object.entries(metrics).map(([k, v]) => [aliases[k] || k, v]);
  const rows = mapped
    .filter(([k, v]) => {
      if (typeof v !== 'number' || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map(([k, v]) => {
      let sim = result.metrics[k];
      if (k === 'idleProbability')
        sim = result.distribution.find((d) => d.state === 0)?.probability ?? 0;
      if (!result.metrics.completed && ['meanWait', 'meanSojourn'].includes(k)) sim = null;
      if (k === 'utilization' || k === 'busyChannels') {
        const stations = Object.values(result.nodes).filter((n) => ['server', 'pool'].includes(n.type));
        if (stations.length === 1)
          sim = k === 'busyChannels' ? stations[0].meanBusy : stations[0].utilization;
      }
      return [
        k === 'rejectionProbability' ? 'Вероятность отказа Pотк' : metricName(k),
        display(k, v),
        display(k, sim),
        Number.isFinite(sim) && v !== 0 ? pct((sim - v) / Math.abs(v)) : '—',
      ];
    });
  if (rows.length) box.append(table(['Показатель', 'Теория', 'Имитация', 'Отклонение, %'], rows));
  if (analytic.stable === false)
    box.append(el('p', 'net-warning', 'Стационарное решение не существует.'));
  const stations = analytic.stations || analytic.nodes;
  if (stations) {
    const arr = Array.isArray(stations)
      ? stations
      : Object.entries(stations).map(([id, v]) => ({ id, ...v }));
    box.append(
      table(
        ['Станция', 'λ', 'ρ', 'L', 'W'],
        arr.map((n) => [
          val(n.id ?? n.name ?? n.index),
          val(get(n, 'lambda', 'arrivalRate', 'throughput')),
          pct(get(n, 'rho', 'utilization')),
          val(get(n, 'L', 'meanSystem')),
          val(get(n, 'W', 'meanSojourn')),
        ]),
      ),
    );
  }
  if (analytic.assumptions)
    box.append(
      el(
        'p',
        'net-muted',
        Array.isArray(analytic.assumptions)
          ? analytic.assumptions.join(' · ')
          : String(analytic.assumptions),
      ),
    );
}
function figure(parent, title, series, opts = {}) {
  const box = el('div', 'net-chart-box'),
    canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', title);
  box.append(el('h3', '', title), canvas);
  parent.append(box);
  return chart(canvas, series, opts);
}
function renderPlots() {
  const holder = $('network-chart');
  if (!holder) return;
  charts.forEach((f) => f());
  charts = [];
  holder.replaceChildren(
    heading(
      'Графики сети',
      'Наведите курсор на график, чтобы увидеть значения. Ctrl и колесо меняют масштаб, двойной щелчок его сбрасывает.',
    ),
  );
  const group = (title, description) => {
    const section = el('section', 'plot-group'),
      grid = el('div', 'net-chart-grid');
    section.append(heading(title, description), grid);
    holder.append(section);
    return grid;
  };
  let grid = group(
    'Состояние сети',
    'Q(t) показывает число ожидающих в момент t. Lq(t) — среднюю длину очереди с конца разогрева до t.',
  );
  const s = result.series || [];
  for (const [label, key, color] of [
    ['Суммарная очередь по всем узлам Q(t)', 'queue', palette[0]],
    ['Средняя очередь Lq(t) по всей сети', 'meanQueue', palette[3]],
    ['Число в системе N(t)', 'system', palette[1]],
    ['Занятые каналы B(t)', 'busy', palette[2]],
  ])
    if (s.some((x) => Number.isFinite(x[key])))
      charts.push(
        figure(
          grid,
          label,
          [
            {
              label,
              data: s.filter((x) => Number.isFinite(x[key])).map((x) => [x.t ?? x.time, x[key]]),
              color,
            },
          ],
          { step: key !== 'meanQueue', xLabel: 't, ч' },
        ),
      );
  const samples = result.samples || {},
    waits = samples.waits || samples.waiting || [],
    sojourn = samples.sojourns || samples.sojourn || [];
  const dist = result.distribution || result.stateDistribution;
  if (waits.length || sojourn.length || dist?.length)
    grid = group(
      'Время и вероятности',
      'Гистограммы показывают долю наблюдений в каждом интервале. Pₖ — доля времени, когда в сети было k заявок.',
    );
  if (waits.length) {
    charts.push(
      figure(grid, 'Время ожидания, ч', [{ label: 'Доля', data: histogram(waits) }], {
        bars: true,
        xLabel: 'ч',
      }),
    );
    charts.push(
      figure(grid, 'Доля заявок с ожиданием до t часов', [{ label: 'F', data: ecdf(waits) }], {
        step: true,
      }),
    );
  }
  if (sojourn.length) {
    charts.push(
      figure(grid, 'Время в сети, ч', [{ label: 'Доля', data: histogram(sojourn) }], { bars: true }),
    );
    let sum = 0;
    charts.push(
      figure(
        grid,
        'Среднее время в сети по мере завершения заявок, ч',
        [{ label: 'W', data: sojourn.map((x, i) => [i + 1, (sum += x) / (i + 1)]) }],
        { xLabel: 'завершения' },
      ),
    );
  }
  if (Array.isArray(dist) && dist.length)
    charts.push(
      figure(
        grid,
        'Вероятности состояний Pₖ',
        [
          {
            label: 'Pₖ',
            data: dist.map((v, i) =>
              typeof v === 'number' ? [i, v] : [v.state ?? v.n ?? i, v.probability ?? v.p],
            ),
          },
        ],
        { bars: true, integerX: true },
      ),
    );
  const heat = el('div', 'net-heat');
  for (const [id, n] of Object.entries(result.nodes || {})) {
    if (!Number.isFinite(n.utilization)) continue;
    const tile = el('div');
    tile.style.background =
      'color-mix(in srgb,#a898ed ' +
      Math.min(75, Math.max(5, n.utilization * 75)) +
      '%,var(--inset,#14161b))';
    tile.append(
      el('strong', '', result.model?.nodes.find((x) => x.id === id)?.label || id),
      el('small', '', pct(n.utilization)),
    );
    heat.append(tile);
  }
  if (heat.children.length)
    holder.append(heading('Загрузка каналов', 'Доля времени, когда канал или ресурс был занят.'), heat);
  const events = result.events || [],
    jobs = [...new Set(events.map((e) => e.jobId).filter((x) => x != null))].slice(0, 20);
  const hasStarts = events.some((e) => e.kind === 'start' && Number.isFinite(e.duration));
  if (jobs.length || hasStarts)
    grid = group(
      'Путь заявки',
      'По горизонтали — модельное время в часах. Номера узлов идут в порядке таблицы компонентов.',
    );
  if (jobs.length) {
    const path = jobs.map((id, i) => ({
      label: 'Заявка ' + id,
      data: events
        .filter((e) => e.jobId === id)
        .map((e) => [
          e.time ?? e.t,
          Math.max(1, (result.model?.nodes || runModel.nodes).findIndex((n) => n.id === e.nodeId) + 1),
        ]),
    }));
    charts.push(
      figure(grid, 'Траектории первых заявок', path, {
        xLabel: 't, ч',
        yLabel: 'номер узла',
        step: true,
      }),
    );
  }
  const gantt = events.filter((e) => e.kind === 'start' && Number.isFinite(e.duration)).slice(0, 60);
  if (gantt.length) {
    const lanes = [...new Set(gantt.map((e) => e.nodeId + ':' + e.slot))];
    const bars = gantt.map((e) => ({
      label: e.nodeId + ' · ' + e.jobId,
      data: [
        [e.time, lanes.indexOf(e.nodeId + ':' + e.slot) + 1],
        [e.time + e.duration, lanes.indexOf(e.nodeId + ':' + e.slot) + 1],
      ],
    }));
    charts.push(
      figure(grid, 'Гант: запланированные интервалы первых услуг', bars, {
        xLabel: 't, ч',
        yLabel: 'канал',
      }),
    );
  }
}
function showHelp() {
  let dialog = $('network-help');
  if (!dialog) {
    dialog = el('dialog', 'net-help');
    dialog.id = 'network-help';
    const close = el('button', 'net-action', 'Закрыть');
    close.onclick = () => dialog.close();
    dialog.append(
      el('h2', '', 'Как собрать сеть'),
      el(
        'p',
        '',
        'Добавьте блоки из библиотеки, соедините выходной порт с входным. Поля с весом задают относительные вероятности маршрутов. Для конечного буфера укажите вместимость; пустое поле — без ограничения. Ctrl+Z — отмена, Ctrl+C/V — копия, Ctrl+G — группировка, Delete — удаление.',
      ),
      el('h3', '', 'Математика и моделирование'),
      el(
        'p',
        '',
        'Расчёт выполняется в Web Worker; виртуальное время определяется календарём событий. Визуальная панель воспроизводит записанный журнал независимо от расчёта. Разогрев исключает ранний интервал из временных средних. Стационарная теория показывается только для проверенных предпосылок.',
      ),
      el('h3', '', 'Декларативные правила'),
      el(
        'p',
        '',
        'В расширенных параметрах Transformer изменяйте setAttributes, setClass, setPriority. Router может выбирать shortestQueue или rules: условия на атрибутах и целевой узел. Custom — конечный автомат с initialState, states и transitions; выражения не исполняются как JavaScript.',
      ),
      el('h3', '', 'Составные блоки'),
      el(
        'p',
        '',
        'Выберите несколько связанных узлов с единственным входом и выходом и нажмите «В подмодель». Подмодель разворачивается в исходные компоненты перед запуском; внутренние параметры сохраняются в JSON.',
      ),
      el('h3', '', 'Границы реализации'),
      el(
        'p',
        '',
        'Сеть моделирует поддерживаемые универсальные блоки, но не обещает аналитического решения для всех топологий. Для продвинутых дисциплин и нестандартной логики используйте подтверждённые параметры компонентов; неисполняемые методы не включены в расчёт.',
      ),
      close,
    );
    document.body.append(dialog);
  }
  dialog.showModal();
}
function mountResizers() {
  const workspace = document.querySelector('.network-workspace');
  if (!workspace) return;
  const rail = workspace.querySelector('.network-library'),
    inspector = workspace.querySelector('.network-inspector');
  for (const [target, name, sign, initial, min, max] of [
    [rail, 'library', 1, 244, 180, 360],
    [inspector, 'inspector', -1, 302, 220, 440],
  ]) {
    if (!target) continue;
    const handle = el('div', 'net-resize net-' + name);
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-label', 'Ширина ' + (name === 'library' ? 'библиотеки' : 'инспектора'));
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-valuemin', min);
    handle.setAttribute('aria-valuemax', max);
    let w = Number(safeGet('tmo-rail-' + name)) || initial;
    const set = (v) => {
      w = Math.max(min, Math.min(max, v));
      workspace.style.setProperty('--net-' + name + '-width', w + 'px');
      handle.setAttribute('aria-valuenow', w);
    };
    set(w);
    target.append(handle);
    let start = null;
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      start = { x: e.clientX, w };
      document.body.classList.add('net-resizing');
    });
    handle.addEventListener('pointermove', (e) => {
      if (start) set(start.w + sign * (e.clientX - start.x));
    });
    const end = () => {
      if (start) {
        start = null;
        safeSet('tmo-rail-' + name, w);
        document.body.classList.remove('net-resizing');
        graph.fit();
      }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('keydown', (e) => {
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        set(w + sign * (e.key === 'ArrowRight' ? 20 : -20));
        safeSet('tmo-rail-' + name, w);
        graph.fit();
      }
    });
  }
}
function init() {
  graph = new GraphEditor($('graph-editor'), {
    onChange: changed,
    onSelectionChange: (n) => {
      selected = n || null;
    },
  });
  presetList();
  const raw = safeGet('tmo-network-v1');
  let model = null;
  try {
    if (raw !== null) {
      model = JSON.parse(raw);
      if (!Array.isArray(model?.nodes) || !Array.isArray(model?.edges))
        throw Error('Некорректная схема');
    }
    load(model || networkPreset('mm1'), false);
  } catch (error) {
    if (raw === null) throw error;
    autosaveEnabled = safeSet('tmo-network-invalid-backup', raw);
    model = networkPreset('mm1');
    load(model, false);
    announce(
      autosaveEnabled
        ? 'Сохранённая модель повреждена. Исходные данные сохранены в резервной копии. Открыт пример.'
        : 'Не удалось создать резервную копию. Автосохранение отключено. Экспортируйте модель в JSON.',
      'warning',
    );
  }
  window.addEventListener('pagehide', () => {
    if (saveTimer) flushLocal();
  });
  // One recovery point survives a refresh in this tab, including after autosave.
  if (model)
    try {
      const backup = sessionStorage.getItem('tmo-before-preset');
      if (backup && backup !== JSON.stringify(graph.model)) {
        const restored = graph.sanitize(JSON.parse(backup));
        graph.undoStack.push(JSON.stringify(restored));
        graph.updateUndoControls();
      }
    } catch {}
  attachPrecision($('result-precision'), () => {
    if (result) {
      const details = () => document.querySelectorAll('#network-metrics details');
      const opened = Array.from(details(), (d) => d.open);
      renderResults(true);
      details().forEach((d, i) => (d.open = !!opened[i]));
    }
    labs?.reformat();
  });
  labs = mountLabs({
    getModel,
    getSelected: () => selected,
    applyModel: (m) => graph.load(m),
    spawnTask,
    announce,
    table,
    figure,
    download,
    val,
    el,
  });
  listen('network-run', 'click', () => run());
  listen('network-fast', 'click', () => run({ fast: true }));
  listen('network-pause', 'click', () => {
    if (replayTimer) haltReplay();
    else playReplay();
  });
  listen('network-stop', 'click', () => {
    haltReplay();
    stopTask();
    if (!result) clearResults();
    resetReplay();
    announce('Остановлено.');
  });
  listen('network-step', 'click', () => {
    haltReplay();
    if (!result || dirty) run({ fast: true, one: true });
    else stepReplay();
  });
  listen('network-run-to', 'click', () =>
    run({ fast: true, until: Number($('network-target-time')?.value) }),
  );
  for (const [id] of settingsFields) {
    $(id).required = true;
    listen(id, 'change', () => {
      if (!validInputs()) return;
      graph.setSettings(getModel().settings);
    });
  }
  listen('network-project-name', 'change', () => {
    graph.model.name = getModel().name;
    changed();
  });
  listen('network-export-results', 'click', () => {
    if (result) download('tmo-network-results.json', json({ model: runModel, result, analytic }));
  });
  listen('network-export-csv', 'click', () => {
    if (result)
      download(
        'tmo-network-results.csv',
        csv([['Показатель', 'Значение'], ...reportMetrics().map(([k, v]) => [metricName(k), v])]),
        'text/csv;charset=utf-8',
      );
  });
  listen('network-theme', 'click', () => {
    document.documentElement.dataset.theme =
      document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    safeSet('tmo-theme', document.documentElement.dataset.theme);
    if (result) {
      renderPlots();
      document.querySelector('.trend-switch [aria-pressed=true]')?.click();
    }
  });
  const tabs = [...document.querySelectorAll('[data-results-tab]')],
    panels = [...document.querySelectorAll('[data-results-panel]')];
  const activate = (tab) => {
    for (const t of tabs) {
      t.setAttribute('aria-selected', String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
    }
    for (const p of panels) p.hidden = p.dataset.resultsPanel !== tab.dataset.resultsTab;
    const section = document.querySelector('.network-results');
    section.dataset.section = tab.dataset.resultsTab;
    if (section.getBoundingClientRect().top < 0)
      section.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  for (const [i, tab] of tabs.entries()) {
    tab.id = 'tab-' + tab.dataset.resultsTab;
    tab.setAttribute('aria-controls', 'panel-' + tab.dataset.resultsTab);
    const p = panels.find((p) => p.dataset.resultsPanel === tab.dataset.resultsTab);
    p.id = 'panel-' + tab.dataset.resultsTab;
    p.setAttribute('role', 'tabpanel');
    p.setAttribute('aria-labelledby', tab.id);
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (e) => {
      const j = {
        ArrowRight: (i + 1) % tabs.length,
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[e.key];
      if (j !== undefined) {
        e.preventDefault();
        activate(tabs[j]);
        tabs[j].focus();
      }
    });
  }
  activate(tabs[0]);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) haltReplay();
  });
  markBusy(false);
  const groupBtn = el('button', 'subtle-button', 'В подмодель');
  groupBtn.type = 'button';
  groupBtn.title = 'Свернуть выбранный участок с одним входом и выходом';
  groupBtn.onclick = () => {
    try {
      const m = collapseSelected(getModel(), graph.selected);
      graph.snapshot();
      graph.model = graph.sanitize(m);
      graph.selected.clear();
      graph.commit();
      graph.selectionChanged();
      announce('Составной блок создан.');
    } catch (e) {
      announce(e.message, 'error');
    }
  };
  document.querySelector('.command-left')?.append(groupBtn);
  const report = el('button', 'subtle-button', 'Отчёт');
  report.type = 'button';
  report.onclick = () => {
    if (!result) {
      announce('Сначала выполните расчёт.', 'warning');
      return;
    }
    const lines = [
      '# Отчёт о моделировании',
      runModel.name,
      'Горизонт: ' +
        result.settings.duration +
        ' ч; seed: ' +
        result.settings.seed +
        '; разогрев: ' +
        result.settings.warmup +
        ' ч.',
      '## Показатели',
      ...reportMetrics().map(([k, v]) => '- ' + metricName(k) + ': ' + val(v)),
      '## Предупреждения',
      ...(result.warnings || []).map((w) => '- ' + w),
      '## Конфигурация',
      '~~~json',
      json(runModel),
      '~~~',
    ];
    download('tmo-report.md', lines.join('\n'), 'text/markdown');
  };
  document.querySelector('.command-right')?.append(report);
  const help = el('button', 'subtle-button', 'Справка');
  help.type = 'button';
  help.onclick = showHelp;
  document.querySelector('.command-right')?.append(help);
  mountSelectionTrack(document.querySelector('.results-tabs'));
  mountResizers();
  const check = el('button', 'subtle-button', 'Проверить схему');
  check.type = 'button';
  check.id = 'network-validate';
  document.querySelector('.command-left').append(check);
  check.onclick = () => {
    if (!validInputs()) return;
    let messages = [],
      ok = false;
    try {
      const v = validateNetwork(expandModel(getModel()));
      ok = v.valid;
      messages = [...v.errors, ...v.warnings];
    } catch (e) {
      messages = [e.message];
    }
    const panel = $('network-warnings');
    validation(ok ? [] : messages, ok ? messages : []);
    document.querySelector('[data-results-tab=warnings]').click();
    announce(
      ok
        ? messages.length
          ? 'Проверка завершена с предупреждениями'
          : 'Схема готова к расчёту'
        : 'Проверьте схему. Ошибок и замечаний: ' + messages.length,
      ok ? 'success' : 'error',
    );
    panel.scrollIntoView({ block: 'nearest' });
  };
  const runbar = document.querySelector('.network-runbar');
  if (runbar) {
    const mobile = matchMedia('(max-width:650px)'),
      workspace = document.querySelector('.network-workspace');
    const placeTransport = () => (mobile.matches ? workspace.before(runbar) : workspace.after(runbar));
    placeTransport();
    mobile.addEventListener('change', placeTransport);
    const wrap = el('label', 'net-breakpoint', 'Стоп по событию ');
    const chooser = el('select');
    chooser.id = 'network-breakpoint';
    for (const [v, l] of [
      ['', 'Нет'],
      ['rejected', 'Отказ'],
      ['breakdown', 'Поломка'],
      ['sink', 'Выход'],
      ['joined', 'Синхронизация'],
    ]) {
      const o = el('option', '', l);
      o.value = v;
      chooser.append(o);
    }
    wrap.append(chooser);
    runbar.append(wrap);
    const progress = el('div', 'net-transport-progress'),
      bar = el('i');
    bar.id = 'net-replay-progress';
    progress.append(bar);
    runbar.append(progress);
  }
  organize({ groupBtn, report, help });
  if (!model) setTimeout(() => run({ fast: true }), 100);
}
init();
