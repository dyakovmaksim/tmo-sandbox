import { simulationWorker } from './simulation-worker.js';
import { formatValue, attachPrecision } from './precision.js';
import { resultModes, methodRows } from './lab-cases.js';
import { presetFields, primaryKeys, paintArrivalChart } from './preset-view.js';
import { courseMetrics } from './course-metrics.js';
import { labSix } from './lab-six.js';
import './hints.js';
import {
  classicLabels as labels,
  aliases as metricAliases,
  notationGuide,
  typeset,
} from './metric-notation.js';
import { rateAt, ratePoints, validateRateSchedule } from './rate-schedule.js';
import { timeChart, distributionChart, setChartPlayhead } from './readable-charts.js';
import { PRESETS, validateConfig } from './engine.js';
import { mountSelectionTrack } from './assets/selection-track.js';
import { COURSE } from './course-data.js';

const $ = (id) => document.getElementById(id);
const node = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
};
const form = $('model-form');
const profile = presetFields(form);
const rateSymbol = () => (Number(form.elements.population.value) > 0 ? 'ω' : 'λ');
let modes = [],
  modeIndex = 0;
const rateFactor = () => Number($('rate-unit').value);
const limitFactor = () => Number($('limit-unit').value);
function setUnits(rate = 1, limit = 1) {
  $('rate-unit').value = String(rate);
  $('limit-unit').value = String(limit);
  $('rate-unit').dataset.factor = String(rate);
  $('limit-unit').dataset.factor = String(limit);
}
for (const id of ['rate-unit', 'limit-unit']) {
  const select = $(id);
  select.addEventListener('input', (e) => {
    e.stopPropagation();
    const old = Number(select.dataset.factor || 1),
      next = Number(select.value);
    const fields =
      id === 'rate-unit'
        ? [form.elements.arrivalRate, form.elements.serviceRate]
        : [form.elements.serviceTimeout];
    for (const field of fields)
      if (field.value !== '')
        field.value = String(
          id === 'rate-unit' ? (field.valueAsNumber * old) / next : (field.valueAsNumber * next) / old,
        );
    select.dataset.factor = String(next);
    profile.update();
    if (result && !dirty) replayAt(Number($('replay-range').value));
    else syncDiagram();
  });
}
const fields = () =>
  [...form.elements].filter((el) => el.name && !['button', 'submit', 'reset'].includes(el.type));
const fmt = (v, d = 3) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v.toLocaleString('ru-RU', { maximumFractionDigits: d })
    : '—';
const percent = (v) => (Number.isFinite(v) ? formatValue(v * 100, 1) + ' %' : '—');
function useU(c, id = result?.presetId) {
  return !!(
    c.population ||
    c.queueCapacity !== null ||
    c.errorProbability ||
    c.serviceTimeout ||
    c.breakdownRate ||
    c.patienceRate ||
    c.arrivalSchedule?.length ||
    c.serviceSchedule?.length ||
    c.arrivalDistribution?.type !== 'exponential' ||
    c.serviceDistribution?.type !== 'exponential' ||
    id === 'cooperation'
  );
}
function metricName(key) {
  const c = result?.config;
  if (key === 'retries' && c?.errorProbability) return 'Направлено на повтор Nповт,Σ';
  if (key === 'throughput' && c?.population) return 'Эффективный поток λэфф';
  if (key === 'throughput' && c?.serviceTimeout && !c.errorProbability)
    return 'Полностью обслужено Aполн';
  if (
    key === 'utilization' &&
    c?.errorProbability &&
    !c.population &&
    c.queueCapacity === null &&
    !c.serviceTimeout &&
    !c.breakdownRate &&
    !c.patienceRate
  )
    return 'Эффективная загрузка ρэфф';
  if (key === 'utilization' && c?.queueCapacity === 0 && !c.population) return 'Загрузка канала η (U)';
  if (key === 'utilization' && c && useU(c)) return 'Загрузка каналов U';
  if (key === 'observedDuration') return 'Длительность наблюдения Tнабл';
  if (key === 'meanServiceTime' && c?.serviceTimeout) return 'Среднее время попытки B̄';
  if (key === 'idleProbability' && result?.config?.breakdownRate > 0) return 'Простой всех каналов Pпр';
  return labels[key]?.[0] ?? key;
}
const integerMetrics = new Set([
  'arrivals',
  'accepted',
  'rejected',
  'completed',
  'abandoned',
  'timedOut',
  'starts',
  'errors',
  'retries',
  'maxQueueLength',
  'finalQueueLength',
  'finalSystemSize',
]);
const metricValue = (key, val) => {
  if (!Number.isFinite(val)) return '—';
  const unit = labels[key]?.[1];
  return unit === '%'
    ? formatValue(val * 100, 4) + ' %'
    : formatValue(val, 6, integerMetrics.has(key)) +
        (['ч', 'заявок/ч'].includes(unit) ? ' ' + unit : '');
};
let selectedPreset,
  result,
  analytic,
  worker,
  busy = false,
  dirty = false,
  timer,
  stored = [],
  theme = 'dark',
  presetExpanded = false,
  optimizationData = [];
try {
  stored = JSON.parse(localStorage.getItem('tmo-scenarios') || '[]');
  stored = Array.isArray(stored)
    ? stored.filter((s) => typeof s?.name === 'string' && s.config && s.metrics).slice(0, 12)
    : [];
  theme = localStorage.getItem('tmo-theme') || 'dark';
} catch {}
document.documentElement.dataset.theme = theme;
function status(msg, type = '') {
  if ($('status')) {
    $('status').textContent = msg;
    $('status').dataset.state = type;
  }
  const opt = $('optimization-status');
  if (opt && !document.querySelector('[data-panel=optimization]').hidden) {
    opt.textContent = msg;
    opt.dataset.state = type;
  }
}
const erlangFields = [
  ['arrivalDistribution', 'arrivalErlangK', 'arrival-erlang-field'],
  ['serviceDistribution', 'serviceErlangK', 'service-erlang-field'],
];
function syncErlangFields() {
  for (const [distribution, shape, fieldId] of erlangFields) {
    const show = form.elements[distribution].value === 'erlang';
    $(fieldId).hidden = !show;
    form.elements[shape].disabled = !show;
  }
}
function syncPriorityFields() {
  const show = form.elements.discipline.value === 'priority';
  $('priority-share-field').hidden = !show;
  form.elements.priorityShare.disabled = !show;
}
function syncConditionalFields() {
  syncErlangFields();
  syncPriorityFields();
}
const scheduleKinds = ['arrival', 'service'];
function showScheduleError(message = '') {
  const error = $('rate-schedule-error');
  error.textContent = message;
  error.hidden = !message;
  if (message) {
    $('model-extra-settings').open = true;
    $('rate-schedule-settings').open = true;
  }
}
function readSchedules(kind) {
  return [...$(kind + '-schedule').querySelectorAll('.rate-row')].map((row) =>
    Object.fromEntries(
      [...row.querySelectorAll('input')].map((input) => [input.dataset.key, input.valueAsNumber]),
    ),
  );
}
function updateScheduleCount() {
  const n = scheduleKinds.reduce((sum, k) => sum + readSchedules(k).length, 0);
  $('model-extra-settings').querySelector('summary span').textContent = n
    ? 'Расписание · интервалов ' + n
    : 'Распределения, расписание и время';
  $('rate-schedule-count').textContent = n ? 'Интервалов: ' + n : 'Постоянные';
  for (const k of scheduleKinds) {
    const list = $(k + '-schedule');
    list.dataset.empty = String(!list.children.length);
    document.querySelector('[data-add-rate=' + k + ']').disabled = list.children.length >= 100;
  }
}
function scheduleRow(kind, values) {
  const list = $(kind + '-schedule'),
    row = node('div', 'rate-row');
  for (const [key, label] of [
    ['start', 'От, ч'],
    ['end', 'До, ч'],
    ['rate', kind === 'arrival' ? rateSymbol() : 'μ'],
  ]) {
    const field = node('label', 'field'),
      input = node('input');
    input.type = 'number';
    input.min = '0';
    input.max = '1000000';
    input.step = 'any';
    input.inputMode = 'decimal';
    input.required = true;
    input.dataset.key = key;
    input.value = values[key] ?? '';
    field.append(node('span', '', label), input);
    row.append(field);
  }
  const remove = node('button', 'rate-remove', '×');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Удалить интервал ' + (kind === 'arrival' ? rateSymbol() : 'μ'));
  remove.title = 'Удалить интервал';
  remove.onclick = () => {
    row.remove();
    updateScheduleCount();
    form.dispatchEvent(new Event('input', { bubbles: true }));
  };
  row.append(remove);
  list.append(row);
  return row;
}
for (const kind of scheduleKinds) {
  document.querySelector('[data-add-rate=' + kind + ']').onclick = () => {
    const current = readSchedules(kind),
      duration = Number(form.elements.duration.value) || 500,
      last = current.reduce((m, r) => Math.max(m, Number.isFinite(r.end) ? r.end : 0), 0),
      start = last < duration ? last : null,
      end = start == null ? null : Math.min(duration, start + Math.max(duration / 4, 0.001));
    const row = scheduleRow(kind, { start, end, rate: Number(form.elements[kind + 'Rate'].value) || 1 });
    updateScheduleCount();
    form.dispatchEvent(new Event('input', { bubbles: true }));
    row.querySelector('input').focus();
  };
}
function setSchedules(config) {
  showScheduleError();
  for (const kind of scheduleKinds) {
    $(kind + '-schedule').replaceChildren();
    for (const r of config[kind + 'Schedule'] || []) scheduleRow(kind, r);
  }
  updateScheduleCount();
  $('rate-schedule-settings').open = scheduleKinds.some((k) => (config[k + 'Schedule'] || []).length);
}
function readConfig() {
  const config = {};
  for (const el of fields()) {
    if (el.type === 'checkbox') config[el.name] = el.checked;
    else if (el.type === 'number' || el.type === 'range')
      config[el.name] = el.value === '' ? null : Number(el.value);
    else if (el.value === 'Infinity') config[el.name] = Infinity;
    else config[el.name] = el.value;
  }
  for (const key of ['arrivalRate', 'serviceRate']) if (config[key] != null) config[key] *= rateFactor();
  if (config.serviceTimeout != null) config.serviceTimeout /= limitFactor();
  if ($('infinite-queue')?.checked || config.queueCapacity === -1) config.queueCapacity = null;
  if (config.population === 0) config.population = null;
  if (config.serviceTimeout === 0) config.serviceTimeout = null;
  if (config.discipline !== 'priority') delete config.priorityShare;
  for (const [distribution, shape] of erlangFields) {
    const type = config[distribution];
    config[distribution] = type === 'erlang' ? { type, shape: config[shape] } : { type };
    delete config[shape];
  }
  for (const kind of scheduleKinds)
    config[kind + 'Schedule'] = readSchedules(kind).sort((a, b) => a.start - b.start);
  return config;
}
function setConfig(config, id = null, units = null) {
  setUnits(units?.rate ?? 1, units?.limit ?? 1);
  $('result-unit').value = units?.time ?? 'h';
  selectedPreset = id;
  setSchedules(config);
  for (const el of fields()) {
    let val = config[el.name];
    if (val === undefined) continue;
    if (val && typeof val === 'object') val = val.type;
    if (val != null && ['arrivalRate', 'serviceRate'].includes(el.name)) val /= rateFactor();
    if (val != null && el.name === 'serviceTimeout') val *= limitFactor();
    if (el.type === 'checkbox') el.checked = Boolean(val);
    else if (val === Infinity) el.value = el.type === 'number' ? '-1' : 'Infinity';
    else if (val === null)
      el.value =
        el.name === 'queueCapacity'
          ? '0'
          : el.name === 'population' || el.name === 'serviceTimeout'
            ? '0'
            : '';
    else el.value = String(val);
  }
  if ($('infinite-queue')) {
    $('infinite-queue').checked =
      config.queueCapacity == null ||
      config.queueCapacity === Infinity ||
      config.queueCapacity === 'Infinity';
    form.elements.queueCapacity.disabled = $('infinite-queue').checked;
  }
  for (const [distribution, shape] of erlangFields)
    form.elements[shape].value = config[distribution]?.shape ?? 2;
  syncConditionalFields();
  profile.place(config, id);
  syncDiagram();
  dirty = true;
}
function presetItems() {
  return Array.isArray(PRESETS)
    ? PRESETS.map((p, i) => [p.id || p.key || String(i), p])
    : Object.entries(PRESETS);
}
const aliases = {
  mmc: 'multiserver',
  finite: 'finiteQueue',
  retry: 'errors',
  all_as_one: 'full',
  uniform_help: 'full',
};
function presetById(id) {
  return presetItems().find(([k]) => k === (aliases[id] || id))?.[1];
}
function pickPreset(id, run = true) {
  const p = presetById(id);
  if (!p) return;
  id = aliases[id] || id;
  setConfig(validateConfig(p), id);
  $('model-label').textContent = p.title || p.name || p.label || id;
  document
    .querySelectorAll('[data-preset]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.preset === id)));
  updatePresetVisibility();
  if (run) runSimulation();
  if (!form.querySelector('.preset-fields').hidden) {
    const scroll = form.closest('.builder-scroll');
    if (scroll.scrollHeight > scroll.clientHeight)
      scroll.scrollTop += form.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 10;
  }
}
function updatePresetVisibility() {
  const buttons = [...$('preset-list').querySelectorAll('[data-preset]')];
  buttons.forEach(
    (b, i) => (b.hidden = !presetExpanded && i >= 4 && b.dataset.preset !== selectedPreset),
  );
  if ($('preset-more')) {
    $('preset-more').textContent = presetExpanded ? 'Свернуть список' : 'Все модели · ' + buttons.length;
    $('preset-more').setAttribute('aria-expanded', String(presetExpanded));
  }
}
$('preset-more')?.addEventListener('click', () => {
  presetExpanded = !presetExpanded;
  updatePresetVisibility();
});
function initPresets() {
  const parent = $('preset-list');
  parent.replaceChildren();
  for (const [id, p] of presetItems()) {
    const b = node('button', 'preset-item');
    b.type = 'button';
    b.dataset.preset = id;
    b.append(node('strong', '', p.title || p.label || p.name || id));
    if (p.description) b.append(node('small', '', p.description));
    b.dataset.hint = p.description || 'Выбрать готовые параметры модели';
    b.addEventListener('click', () => pickPreset(id));
    parent.append(b);
  }
}
function notation(c) {
  const map = {
    exponential: 'M',
    exp: 'M',
    deterministic: 'D',
    erlang: 'E',
    uniform: 'U',
    hyperexponential: 'H',
    hyperexp: 'H',
  };
  const symbol = (d) => (d?.type === 'erlang' ? 'E' + (d.shape ?? 2) : map[d?.type || d] || 'G');
  const a = symbol(c.arrivalDistribution),
    s = symbol(c.serviceDistribution);
  const capacity =
    c.queueCapacity == null
      ? Infinity
      : (c.cooperation === 'full' ? 1 : Number(c.servers)) + Number(c.queueCapacity);
  const cap = c.population
    ? '/' + Math.min(c.population, capacity)
    : Number.isFinite(capacity)
      ? '/' + capacity
      : '';
  return (
    (c.arrivalSchedule?.length || c.serviceSchedule?.length
      ? (c.population ? 'ω(t)' : 'λ(t)') + '/μ(t) · '
      : '') +
    a +
    '/' +
    s +
    '/' +
    (c.cooperation === 'full' ? 1 : c.servers) +
    cap +
    (c.population > 0 ? '/' + c.population : '')
  );
}
function focusField(name) {
  const field = form.elements[name];
  for (let el = field; el; el = el.parentElement) if (el.tagName === 'DETAILS') el.open = true;
  field.focus();
}
function syncDiagram(snapshot) {
  const c = snapshot && result ? result.config : readConfig();
  $('model-notation').textContent = notation(c);
  const diagram = $('diagram'),
    count = Math.max(1, Math.min(100, Math.trunc(Number(c.servers) || 1))),
    q = Number(snapshot?.queue ?? 0),
    b = Number(snapshot?.busy ?? 0) * (c.cooperation === 'full' ? count : 1);
  const states =
    snapshot?.channels || Array.from({ length: count }, (_, i) => (i < b ? 'busy' : 'idle'));
  const signature = JSON.stringify([
    count,
    c.cooperation,
    c.arrivalRate,
    c.serviceRate,
    c.queueCapacity,
    c.population,
    c.errorProbability,
    c.serviceTimeout,
    c.arrivalSchedule,
    c.serviceSchedule,
  ]);
  diagram.classList.add('channel-diagram');
  if (diagram.dataset.signature !== signature) {
    diagram.dataset.signature = signature;
    diagram.replaceChildren();
    const source = node('button', 'diagram-node source');
    source.type = 'button';
    source.dataset.field = 'arrivalRate';
    source.dataset.hint = c.population
      ? 'Настроить интенсивность возврата одного источника'
      : 'Настроить частоту поступления заявок';
    source.append(
      node('span', 'diagram-symbol', c.population ? 'ω' : 'λ'),
      node('strong', '', 'Поток'),
      node(
        'small',
        '',
        c.population
          ? 'N = ' + c.population + ' · ' + fmt(c.arrivalRate) + '/ч'
          : fmt(c.arrivalRate) + ' / ч',
      ),
    );
    if (c.population) source.querySelector('strong').textContent = 'Источники';
    const queue = node('button', 'diagram-node queue');
    queue.type = 'button';
    queue.dataset.field = 'queueCapacity';
    queue.dataset.hint = 'Настроить число мест ожидания';
    const qdots = node('span', 'queue-dots');
    for (let i = 0; i < 6; i++) qdots.append(node('i'));
    queue.append(qdots, node('strong', '', 'Очередь'), node('small', 'queue-caption'));
    const service = node('div', 'channel-bank');
    const head = node('div', 'channel-bank-head'),
      copy = node('div');
    copy.append(
      node('strong', '', c.cooperation === 'full' ? 'Совместная обработка' : 'Каналы'),
      node('small', 'channel-count', ''),
    );
    head.append(copy);
    const controls = node('div', 'channel-controls');
    for (const [delta, label] of [
      [-1, '−'],
      [1, '+'],
    ]) {
      const btn = node('button', 'channel-adjust', label);
      btn.type = 'button';
      btn.dataset.delta = delta;
      btn.setAttribute('aria-label', delta > 0 ? 'Добавить канал' : 'Убрать канал');
      btn.dataset.hint =
        delta > 0 ? 'Увеличить число обслуживающих каналов' : 'Уменьшить число обслуживающих каналов';
      btn.disabled = delta < 0 ? count <= 1 : count >= 100;
      btn.onclick = () => {
        const field = form.elements.servers;
        field.value = Math.max(1, Math.min(100, Number(field.value) + delta));
        field.dispatchEvent(new Event('input', { bubbles: true }));
      };
      controls.append(btn);
    }
    head.append(controls);
    service.append(head);
    const grid = node('div', 'channel-grid');
    grid.setAttribute('aria-label', 'Отдельные каналы обслуживания');
    for (let i = 0; i < count; i++) {
      const card = node('button', 'channel-card');
      card.type = 'button';
      card.dataset.channel = String(i + 1);
      card.dataset.field = 'serviceRate';
      card.dataset.hint = 'Настроить скорость обслуживания канала';
      card.append(
        node('span', 'channel-index', String(i + 1)),
        node('strong', '', 'Канал ' + (i + 1)),
        node('small', 'channel-state', 'Свободен'),
      );
      card.addEventListener('click', () => form.elements.serviceRate.focus());
      grid.append(card);
    }
    service.append(
      grid,
      node(
        'small',
        'channel-note',
        c.cooperation === 'full'
          ? 'Каналы совместно обслуживают одну заявку.'
          : 'Одинаковая μ = ' +
              fmt(c.serviceRate) +
              ' / ч. Разные скорости доступны в конструкторе сети.',
      ),
    );
    const output = node('button', 'diagram-node output');
    output.type = 'button';
    output.dataset.field = 'serviceRate';
    output.dataset.hint = 'Посмотреть итог обслуживания и настроить скорость канала';
    output.append(
      node('span', 'diagram-symbol', '✓'),
      node('strong', '', 'Выход'),
      node(
        'small',
        '',
        c.errorProbability
          ? 'Повтор при ошибке'
          : c.serviceTimeout
            ? 'Лимит услуги'
            : c.queueCapacity != null
              ? 'Успех / отказ'
              : 'Обслуживание',
      ),
    );
    if (c.population) {
      output.querySelector('strong').textContent = 'Возврат';
      output.querySelector('small').textContent = 'К источникам';
      output.dataset.field = 'population';
      output.dataset.hint = 'После обслуживания источник снова становится свободным.';
    }
    const arrow = (cls) => {
      const x = node('span', 'diagram-link ' + cls, '→');
      x.setAttribute('aria-hidden', 'true');
      return x;
    };
    diagram.append(
      source,
      arrow('to-queue'),
      queue,
      arrow('to-channels'),
      service,
      arrow('to-output'),
      output,
    );
    for (const el of [source, queue, output])
      el.addEventListener('click', () =>
        el.dataset.field === 'queueCapacity' && form.elements.queueCapacity.disabled
          ? $('infinite-queue').focus()
          : focusField(el.dataset.field),
      );
  }
  const caption = diagram.querySelector('.queue-caption');
  if (caption)
    caption.textContent = snapshot
      ? 'В очереди: ' + q
      : c.queueCapacity == null || c.queueCapacity === Infinity
        ? '∞ мест'
        : fmt(c.queueCapacity) + ' мест';
  diagram.querySelectorAll('.queue-dots i').forEach((el, i) => el.classList.toggle('filled', i < q));
  const t = snapshot?.t ?? snapshot?.time ?? 0,
    lambda = rateAt(c.arrivalRate, c.arrivalSchedule || [], t) / rateFactor(),
    mu = rateAt(c.serviceRate, c.serviceSchedule || [], t) / rateFactor(),
    per = rateFactor() === 60 ? ' / мин' : ' / ч';
  const sourceLabel = diagram.querySelector('.diagram-node.source small');
  if (sourceLabel)
    sourceLabel.textContent =
      (c.population ? 'N = ' + c.population + ' · ω' : 'λ') + ' = ' + fmt(lambda) + per;
  const serviceNote = diagram.querySelector('.channel-note');
  if (serviceNote)
    serviceNote.textContent =
      (c.cooperation === 'full' ? 'Совместная обработка · ' : 'На один канал · ') +
      'μ = ' +
      fmt(mu) +
      per;
  const countCaption = diagram.querySelector('.channel-count');
  if (countCaption)
    countCaption.textContent = snapshot ? b + ' / ' + count + ' занято' : count + ' · ' + fmt(mu) + per;
  diagram.querySelectorAll('.channel-card').forEach((el, i) => {
    const state = states[i] || 'idle';
    el.dataset.state = state;
    const text = state === 'busy' ? 'Занят' : state === 'down' ? 'Недоступен' : 'Свободен';
    el.querySelector('.channel-state').textContent = text;
    el.setAttribute('aria-label', 'Канал ' + (i + 1) + ', ' + text);
  });
  if ($('replay-status'))
    $('replay-status').textContent = snapshot
      ? 't = ' +
        fmt(snapshot.t ?? snapshot.time) +
        ' ч · очередь ' +
        q +
        ' · занято ' +
        b +
        (c.population ? ' · ω ' : ' · λ ') +
        fmt(lambda) +
        ' · μ ' +
        fmt(mu) +
        per
      : 'Нажмите «Запустить» для расчёта и воспроизведения.';
}
function runWorker(data, onDone) {
  if (worker) worker.terminate();
  busy = true;
  $('run-btn').disabled = true;
  syncReplayControls();
  status('Выполняется расчёт…', 'busy');
  try {
    worker = simulationWorker('./worker.js');
  } catch (error) {
    busy = false;
    $('run-btn').disabled = false;
    syncReplayControls();
    status('Не удалось создать поток расчёта: ' + error.message, 'error');
    $('replay-status').textContent = 'Не удалось создать поток расчёта. Повторите запуск.';
    return;
  }
  worker.onmessage = ({ data: payload }) => {
    busy = false;
    $('run-btn').disabled = false;
    worker.terminate();
    worker = null;
    if (payload.error) {
      syncReplayControls();
      status(payload.error, 'error');
      $('replay-status').textContent = payload.error;
      return;
    }
    onDone(payload);
    syncReplayControls();
  };
  worker.onerror = () => {
    busy = false;
    $('run-btn').disabled = false;
    worker?.terminate();
    worker = null;
    syncReplayControls();
    status('Не удалось выполнить расчёт. Проверьте параметры.', 'error');
    $('replay-status').textContent = 'Не удалось выполнить расчёт. Проверьте параметры.';
  };
  worker.postMessage(data);
}
function runSimulation(play = false, methodId = null) {
  stopReplay();
  showScheduleError();
  const scheduleInputs = [...document.querySelectorAll('.rate-list input')];
  if (scheduleInputs.some((x) => !x.checkValidity())) {
    $('model-extra-settings').open = true;
    $('rate-schedule-settings').open = true;
  }
  const invalid = form.querySelector(':invalid');
  if (invalid?.closest('#model-extra-settings')) $('model-extra-settings').open = true;
  if (invalid?.closest('#rate-schedule-settings')) $('rate-schedule-settings').open = true;
  if (invalid?.closest('.advanced')) invalid.closest('.advanced').open = true;
  if (!form.reportValidity()) {
    status('Проверьте значения в конструкторе.', 'error');
    $('replay-status').textContent = 'Проверьте значения в конструкторе.';
    return;
  }
  const c = readConfig();
  try {
    for (const kind of scheduleKinds)
      validateRateSchedule(
        c[kind + 'Schedule'],
        c.duration,
        'Расписание ' + (kind === 'arrival' ? rateSymbol() : 'μ'),
      );
  } catch (error) {
    showScheduleError(error.message);
    status(error.message, 'error');
    $('replay-status').textContent = error.message;
    return;
  }
  try {
    validateConfig(c);
  } catch (error) {
    status(error.message, 'error');
    $('replay-status').textContent = error.message;
    return;
  }
  const presetId = selectedPreset;
  runWorker({ kind: 'run', config: c }, ({ result: r, analytic: a }) => {
    r.presetId = presetId;
    result = r;
    analytic = a;
    try {
      dirty = jsonSafe(validateConfig(readConfig())) !== jsonSafe(r.config);
    } catch {
      dirty = true;
    }
    renderResult(methodId);
    status(
      dirty
        ? 'Расчёт завершён для предыдущих параметров. Запустите текущую модель.'
        : r.warnings?.length
          ? 'Имитация. ' + r.warnings.join(' · ')
          : 'Расчёт завершён. Результаты обновлены.',
      dirty || r.warnings?.length ? 'warning' : 'success',
    );
    if (play && !dirty && !document.querySelector('[data-panel=workspace]').hidden) startReplay();
  });
}
function card(key, val) {
  const part = node('div', 'metric-card'),
    desc = labels[key] || [key, ''];
  part.dataset.metric = key;
  part.dataset.hint =
    {
      meanOutside: 'N − L. Источники, у которых сейчас нет заявки в очереди или на обслуживании.',
      busyChannels: 'Загрузка U, умноженная на число каналов n.',
      admissionProbability:
        'Доля поступлений, которые система приняла. В СМО с отказами Pобс = 1 − Pотк.',
      completeShare: 'Доля попыток, уложившихся в лимит T, среди попыток с известным исходом.',
      timeoutShare: 'Доля попыток, прерванных по лимиту T, среди попыток с известным исходом.',
      interruptionRate: 'Число прерываний за час наблюдения.',
      successShare: 'Доля успешных попыток среди завершённых без таймаута.',
      attemptsPerSuccess:
        'Среднее число попыток по заявкам, которые удалось обслужить до конца наблюдения.',
      abandonmentRate: 'Количество ушедших из очереди за один модельный час.',
      priorityWait: 'Ожидание до начала обслуживания для заявок высокого приоритета.',
      regularWait: 'Ожидание до начала обслуживания для заявок обычного приоритета.',
      availability: 'Доля времени в исправном состоянии, усреднённая по всем каналам.',
      waitedProbability: 'Доля начатых попыток, перед которыми заявка ждала в очереди.',
      utilization: 'Доля времени, когда канал занят обслуживанием, в среднем по всем каналам.',
      meanQueue: 'Среднее по времени число ожидающих заявок во всех очередях.',
      meanWait: 'Сколько времени заявка в среднем ждёт начала обслуживания.',
      throughput: 'Сколько заявок система в среднем обслуживает за модельный час.',
      rejectionProbability: 'Какая доля поступивших заявок получила отказ.',
      meanSystem: 'Среднее число заявок в очереди и на обслуживании вместе.',
      meanSojourn: 'Сколько времени заявка в среднем проводит в системе.',
      idleProbability: 'Доля времени, когда в системе нет заявок.',
    }[key] || metricName(key);
  part.tabIndex = 0;
  const [value, unit] = presentMetric(key, val);
  part.append(
    typeset(node('span', 'metric-label', metricName(key))),
    node('strong', value.length > 9 ? 'metric-value long-value' : 'metric-value', value),
    node('small', 'metric-unit', unit),
  );
  return part;
}
function makeTable(rows, headers) {
  const wrap = node('div', 'table-scroll'),
    table = node('table'),
    thead = node('thead'),
    tr = node('tr'),
    tbody = node('tbody');
  headers.forEach((h) => tr.append(node('th', '', h)));
  thead.append(tr);
  table.append(thead);
  for (const row of rows) {
    const r = node('tr');
    row.forEach((v) => r.append(typeset(node('td', '', v))));
    tbody.append(r);
  }
  table.append(tbody);
  wrap.append(table);
  return wrap;
}
function presentMetric(key, value) {
  let unit = labels[key]?.[1] || '',
    factor = 1;
  if (unit === 'ч') {
    [factor, unit] = { h: [1, 'ч'], min: [60, 'мин'], s: [3600, 'с'] }[$('result-unit').value];
  } else if (unit === 'заявок/ч' && rateFactor() === 60) {
    factor = 1 / 60;
    unit = 'заявок/мин';
  }
  if (value == null) return ['—', unit];
  return unit === '%'
    ? [formatValue(value * 100, 4) + ' %', formatValue(value, 6)]
    : [formatValue(value * factor, 6), unit];
}
function paintCards() {
  if (!result || !modes.length) return;
  const parent = $('metrics'),
    mode = modes[modeIndex];
  parent.querySelectorAll('.metric-card').forEach((el) => el.remove());
  const keys = mode.keys || Object.keys(mode.values);
  const cards = keys.filter((k) => k in mode.values).map((key) => card(key, mode.values[key]));
  parent.prepend(...cards);
  $('source-note').textContent =
    mode.note + (rateFactor() === 60 ? ' Расписание и графики используют часы.' : '');
  $('result-source')
    .querySelectorAll('button')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(i === modeIndex)));
  parent.dataset.source = mode.id;
  if ($('course-calculation')) renderDerivation();
  if ($('theory') && $('course-calculation')) renderComparison();
}
$('result-unit').addEventListener('change', paintCards);
$('rate-unit').addEventListener('change', paintCards);
function prepareModes(c, m, methodId) {
  modes = resultModes(c, analytic, result.presetId);
  for (const mode of modes)
    if (mode.id === 'exact' && analytic?.metrics) {
      mode.keys = primaryKeys(c);
      if (result.presetId === 'errors' && mode.values.attemptsPerSuccess === 1)
        mode.keys = [
          'successShare',
          'attemptsPerSuccess',
          'repeatsPerSuccess',
          'utilization',
          'meanSystem',
          'meanSojourn',
          'throughput',
          'idleProbability',
        ];
    }
  modes.push({
    id: 'sim',
    name: 'Имитация',
    values: m,
    keys: primaryKeys(c),
    note:
      'Один случайный прогон за ' +
      fmt(m.observedDuration) +
      ' ч. Результат зависит от горизонта и зерна. Графики и счётчики ниже относятся к этому прогону.',
  });
  modeIndex = Math.max(
    0,
    modes.findIndex((x) => x.id === methodId),
  );
  const root = $('result-source');
  root.replaceChildren();
  modes.forEach((mode, i) => {
    const button = node('button', '', mode.name);
    button.type = 'button';
    button.dataset.method = mode.id;
    button.onclick = () => {
      modeIndex = i;
      paintCards();
      renderStateGraph();
      drawCharts();
    };
    root.append(button);
  });
  paintCards();
}
function renderResult(methodId, formatOnly = false) {
  if (!result) return;
  const m = result.metrics || {};
  const parent = $('metrics');
  parent.replaceChildren();

  if (formatOnly) paintCards();
  else prepareModes(result.config, m, methodId);
  const { config: c } = result;
  const worksheet = labSix(c);
  const calc = node('details', 'metric-more course-calculation');
  calc.id = 'course-calculation';
  const totals = node('div', 'metric-totals');
  totals.append(node('strong', '', 'Имитация'));
  for (const key of ['arrivals', 'completed', 'rejected', 'abandoned', 'timedOut', 'errors'])
    if (key in m && (m[key] > 0 || ['arrivals', 'completed', 'rejected'].includes(key))) {
      const item = node('span', '');
      item.append(typeset(node('small', '', labels[key][0])), node('strong', '', fmt(m[key])));
      totals.append(item);
    }
  parent.append(totals, calc);
  renderDerivation();
  if (worksheet) {
    const detail = node('details', 'metric-more course-calculation');
    detail.id = 'lab-six';
    detail.append(
      node('summary', '', 'Сравнение распределений состояний'),
      node(
        'p',
        'muted',
        'Биномиальные веса Pₖ = C(N,k)·(ω/μ)ᵏ·P₀ соответствуют выходу kμ. Для одного обслуживающего канала скорость выхода при k ≥ 1 равна μ. Это учитывает расчёт по балансу.',
      ),
      makeTable(
        worksheet.probabilities.map((v, k) => [
          'P' + k,
          formatValue(v, 7),
          formatValue(analytic?.probabilities[k], 7),
        ]),
        ['Состояние', 'Биномиальная оценка', 'Баланс одного канала'],
      ),
    );
    if (c.population > 120) detail.append(node('p', 'muted', 'Показаны состояния от 0 до 120.'));
    parent.append(detail);
  }
  const more = node('details', 'metric-more'),
    summary = node('summary', '', 'Все показатели имитации');
  more.append(
    summary,
    makeTable(
      Object.entries(m)
        .filter(
          ([key]) =>
            !(key in metricAliases) &&
            !['arrivals', 'completed', 'rejected', 'abandoned', 'timedOut', 'errors'].includes(key) &&
            [
              'meanQueue',
              'meanSystem',
              'utilization',
              'throughput',
              'rejectionProbability',
              'idleProbability',
              'meanWait',
              'meanSojourn',
              'busyChannels',
              'meanOutside',
              'admissionProbability',
              'completeShare',
              'timeoutShare',
              'interruptionRate',
              'successShare',
              'attemptsPerSuccess',
              'repeatsPerSuccess',
              'priorityWait',
              'regularWait',
              'abandonmentRate',
              'accepted',
              'starts',
              'retries',
              'availability',
              'completionProbability',
              'abandonmentProbability',
              'meanServiceTime',
              'waitedProbability',
              'p50WaitingTime',
              'p95WaitingTime',
              'maxQueueLength',
              'observedDuration',
              'finalQueueLength',
              'finalSystemSize',
            ].includes(key),
        )
        .map(([key, value]) => [metricName(key), metricValue(key, value)]),
      ['Показатель', 'Значение'],
    ),
  );
  parent.append(more, notationGuide(false, c.breakdownRate > 0, c, useU(c)));
  renderComparison();
  if (formatOnly) {
    renderStateGraph();
    drawCharts();
    return;
  }
  const events = result.series || result.events || [];
  const slider = $('replay-range');
  if (slider) {
    slider.max = Math.max(0, events.length - 1);
    slider.value = 0;
    slider.disabled = !events.length;
  }
  syncReplayControls();
  for (const id of ['export-json', 'export-csv']) if ($(id)) $(id).disabled = false;
  syncDiagram(dirty ? undefined : events[0]);
  renderStateGraph();
  drawCharts();
  renderScenarios();
}
function calculationMode() {
  return modes[modeIndex].id === 'sim'
    ? modes.find((x) => x.id === 'exact') || modes[modeIndex]
    : modes[modeIndex];
}
function derivation() {
  const mode = calculationMode(),
    rows = methodRows(result.config, mode);
  if (rows)
    return {
      rows,
      note:
        mode.id === 'cut'
          ? 'b₀ = 1, bₖ = bₖ₋₁·λ/[min(k,n)μ]. Pₖ = bₖ / Σ bₖ. При k > 10 слагаемые отброшены.'
          : mode.note,
    };
  return courseMetrics(result.config, result.metrics, analytic, result.presetId);
}
function displayUnit(value, unit) {
  if (!Number.isFinite(value)) return '—';
  if (unit === '%') return formatValue(value, 6) + ' · ' + formatValue(value * 100, 4) + ' %';
  if (unit === 'ч') {
    const [factor, name] = { h: [1, 'ч'], min: [60, 'мин'], s: [3600, 'с'] }[$('result-unit').value];
    return (
      formatValue(value * factor, 6) +
      ' ' +
      name +
      (factor === 1 ? '' : ' · ' + formatValue(value, 7) + ' ч')
    );
  }
  if (rateFactor() === 60 && ['заявок/ч', '1/ч'].includes(unit))
    return formatValue(value / 60, 6) + ' ' + unit.replace('/ч', '/мин');
  return formatValue(value, 6) + ' ' + unit;
}
function renderDerivation() {
  const calc = $('course-calculation'),
    course = derivation(),
    mode = calculationMode();
  calc.replaceChildren(
    node(
      'summary',
      '',
      mode.id === 'sim'
        ? 'Параметры и формулы'
        : mode.name === 'По формулам'
          ? 'Формулы и подстановка значений'
          : 'Формулы · ' + mode.name,
    ),
    node('p', 'muted', course.note),
    makeTable(
      course.rows.map(([name, formula, value, unit]) => [name, formula, displayUnit(value, unit)]),
      ['Показатель', 'Формула', 'Значение'],
    ),
  );
}
function renderComparison() {
  const box = $('theory'),
    mode = calculationMode(),
    m = result.metrics,
    c = result.config;
  box.replaceChildren();
  if (mode.id !== 'sim') {
    const method = mode.name;
    const rows = Object.entries(mode.values)
      .filter(([k, v]) => k in labels && !(k in metricAliases) && typeof v === 'number')
      .map(([k, v]) => [
        metricName(k),
        displayUnit(v, labels[k][1]),
        displayUnit(m[k], labels[k][1]),
        Number.isFinite(m[k]) && v !== 0 ? percent((m[k] - v) / Math.abs(v)) : '—',
      ]);
    const note =
      mode.id === 'book'
        ? 'Имитация одного канала следует балансу с выходом μ. Для проверки сходимости выберите «Баланс».'
        : mode.id === 'cut'
          ? 'Имитация учитывает и состояния выше 10. Для проверки сходимости выберите «Весь ряд».'
          : mode.note;
    box.append(
      node('p', 'theory-caption', note),
      makeTable(rows, ['Показатель', method, 'Имитация', 'Δ']),
    );
  } else
    box.append(
      node(
        'p',
        'muted',
        result.config.arrivalSchedule?.length || result.config.serviceSchedule?.length
          ? (c.population ? 'ω' : 'λ') +
              ' и/или μ меняются во времени. Стационарные формулы неприменимы; значения рассчитаны по траектории дискретно-событийной имитации.'
          : analytic?.assumptions?.join(' · ') ||
              'Для этих параметров нет стационарной аналитической формулы. Используйте имитацию; при перегрузке средние зависят от горизонта.',
      ),
    );
}

function renderStateGraph() {
  const el = $('state-graph');
  if (!el || !result) return;
  el.replaceChildren();
  const mode = calculationMode(),
    states = mode.probabilities;
  const c = result.config,
    active = c.cooperation === 'full' ? 1 : c.servers,
    rate = c.serviceRate * (c.cooperation === 'full' ? c.servers : 1);
  const max =
    c.population != null
      ? Math.min(c.population, c.queueCapacity == null ? Infinity : active + c.queueCapacity)
      : c.queueCapacity == null
        ? Infinity
        : active + c.queueCapacity;
  const last = Math.min(5, max),
    row = node('div', 'state-chain'),
    stationary = Boolean(states?.length),
    observed = new Map(result.distribution.map((d) => [d.state, d.probability]));
  el.append(
    node('h3', '', 'Что означают состояния'),
    node(
      'p',
      'muted',
      'Sₖ — в системе находится ровно k заявок: ожидающие плюс находящиеся на обслуживании. P(Sₖ) — доля модельного времени, проведённого в этом состоянии.',
    ),
  );
  const simple = !c.breakdownRate;
  const description = (k) =>
    (c.population ? 'Свободно источников ' + (c.population - k) + '. ' : '') + describe(k);
  const describe = (k) =>
    k === 0
      ? 'Система пуста'
      : simple && c.cooperation === 'full'
        ? 'Все каналы обслуживают одну заявку, в очереди ' + (k - 1)
        : simple
          ? k <= active
            ? k + ' на обслуживании, очередь пуста'
            : active + ' на обслуживании, ' + (k - active) + ' в очереди'
          : k + ' заявок в системе; распределение по состояниям каналов зависит от режима';
  if (stationary) {
    el.append(
      node(
        'p',
        'muted',
        'Стрелки показывают интенсивность переходов между соседними состояниями, 1/ч. Вероятности взяты из расчёта «' +
          mode.name +
          '».' +
          (mode.id === 'book'
            ? ' Биномиальные веса соответствуют обратным переходам kμ. Имитация использует μ при k ≥ 1.'
            : mode.id === 'cut'
              ? ' При нормировке учитываются только состояния 0…10.'
              : ''),
      ),
    );
    for (let k = 0; k <= last; k++) {
      if (k) {
        const forward = c.population != null ? (c.population - k + 1) * c.arrivalRate : c.arrivalRate,
          back = (mode.id === 'book' ? k : Math.min(k, active)) * rate,
          a = node('div', 'state-arrows');
        a.append(node('span', '', fmt(forward) + ' →'), node('span', '', '← ' + fmt(back)));
        row.append(a);
      }
      const state = node('div', 'state-node');
      state.title = description(k);
      state.append(node('strong', '', 'S' + k), node('small', '', percent(states?.[k])));
      row.append(state);
    }
    if (max > last) row.append(node('span', 'muted', '…'));
    el.append(row);
  } else
    el.append(
      node(
        'p',
        'muted',
        'Для этого способа расчёта показаны наблюдения. Доли времени получены из имитации. Ноль означает, что состояние не занимало измеримого времени.',
      ),
    );
  const all = [
      ...new Set([
        ...Array.from(
          {
            length:
              Math.min(
                Number.isFinite(max) ? max : Math.max(last, active + 1, mode.id === 'cut' ? 10 : 0),
                119,
              ) + 1,
          },
          (_, k) => k,
        ),
        ...observed.keys(),
      ]),
    ].sort((a, b) => a - b),
    rows = all
      .slice(0, 120)
      .map((k) => [
        'S' + k,
        description(k),
        percent(observed.get(k) ?? 0),
        ...(stationary ? [formatValue(states[k], 6)] : []),
      ]);
  if (all.length > 120)
    rows.push([
      'S' + all[120] + '…S' + all.at(-1),
      'Остальные наблюдавшиеся состояния (' + (all.length - 120) + ')',
      percent(all.slice(120).reduce((a, k) => a + (observed.get(k) ?? 0), 0)),
      ...(stationary ? ['—'] : []),
    ]);
  const headers = [
    'Состояние',
    'Что происходит',
    'Доля времени',
    ...(stationary ? [mode.name + ' · Pₖ'] : []),
  ];
  el.append(makeTable(rows.slice(0, 12), headers));
  if (rows.length > 12) {
    const detail = node('details', 'metric-more');
    detail.append(
      node('summary', '', 'Остальные состояния · ' + (rows.length - 12)),
      makeTable(rows.slice(12), headers),
    );
    el.append(detail);
  }
}
function graph(canvas, curves, options = {}) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(devicePixelRatio || 1, 2),
    w = rect.width,
    h = rect.height;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const style = getComputedStyle(document.documentElement),
    color = style.getPropertyValue('--muted').trim() || '#999',
    line = style.getPropertyValue('--line').trim() || '#444';
  const all = curves
    .flatMap((c) => c.values)
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!all.length) {
    ctx.fillStyle = color;
    ctx.font = '12px Onest, sans-serif';
    ctx.fillText('Нет данных', 20, 30);
    return;
  }
  const maxX = all.reduce((m, p) => Math.max(m, p[0]), 1),
    maxY = all.reduce((m, p) => Math.max(m, p[1]), options.minY || 0.001) * 1.08;
  const l = 43,
    r = 14,
    t = 17,
    b = 30,
    pw = Math.max(1, w - l - r),
    ph = Math.max(1, h - t - b),
    X = (x) => l + (x / maxX) * pw,
    Y = (y) => t + ph - (y / maxY) * ph;
  ctx.font = '11px Onest, sans-serif';
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const val = (maxY * i) / 4,
      y = Y(val);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(l, y);
    ctx.lineTo(w - r, y);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(fmt(val, 1), l - 7, y);
  }
  ctx.textAlign = 'center';
  if (options.integerX) {
    const stride = Math.max(1, Math.ceil(maxX / 5));
    for (let x = 0; x <= maxX; x += stride) ctx.fillText(fmt(x, 0), X(x), h - 12);
  } else for (let i = 0; i <= 4; i++) ctx.fillText(fmt((maxX * i) / 4, 1), X((maxX * i) / 4), h - 12);
  curves.forEach((curve, j) => {
    ctx.strokeStyle = curve.color;
    ctx.fillStyle = curve.color;
    ctx.lineWidth = 2;
    if (options.bars) {
      let bw = Math.max(1, Math.min(24, (pw / (maxX + 1) / curves.length) * 0.7));
      curve.values.forEach(([x, y]) => {
        if (Number.isFinite(y))
          ctx.fillRect(X(x) + (j - (curves.length - 1) / 2) * bw - bw / 2, Y(y), bw, Y(0) - Y(y));
      });
    } else {
      ctx.beginPath();
      let started = false,
        previousY = 0;
      curve.values.forEach(([x, y]) => {
        if (!Number.isFinite(y)) return;
        if (started) {
          if (options.step) ctx.lineTo(X(x), Y(previousY));
          ctx.lineTo(X(x), Y(y));
        } else ctx.moveTo(X(x), Y(y));
        previousY = y;
        started = true;
      });
      ctx.stroke();
    }
  });
}
let refreshOptimization = () => {};
function drawOptimization() {
  if (optimizationData.length)
    graph(
      $('optimization-chart'),
      [{ values: optimizationData.map((r) => [r.n, r.cost]), color: '#a898ed' }],
      { integerX: true },
    );
}
function updateChartContext() {
  if (!$('chart-context')) return;
  $('chart-context').textContent = result
    ? (dirty ? 'Показан предыдущий расчёт · ' : '') +
      notation(result.config) +
      ' · ' +
      fmt(result.metrics.observedDuration ?? result.config.duration, 1) +
      ' ч'
    : 'Запустите эксперимент.';
  $('chart-context').dataset.stale = String(Boolean(result && dirty));
}
function chartMarker(time) {
  for (const id of [
    'chart-queue',
    'chart-mean-queue',
    'chart-state',
    'chart-arrival-rate',
    'chart-service-rate',
  ]) {
    const canvas = $(id);
    if (canvas) setChartPlayhead(canvas, time);
  }
}
function drawCharts() {
  updateChartContext();
  if (!result) return;
  const series = result.series || [],
    m = result.metrics,
    c = result.config,
    observed = m.observedDuration ?? c.duration;
  const choice = $('chart-period')?.value || 'all',
    from = choice === 'last' ? observed * 0.75 : 0,
    to = choice === 'first' ? observed * 0.25 : observed;
  const points = (key) => series.map((s) => [s.t ?? s.time, s[key]]);
  const avgQueue = m.meanQueue ?? m.meanQueueLength,
    peak = m.maxQueueLength,
    avgBusy = m.utilization * c.servers;
  timeChart($('chart-mean-queue'), {
    values: points('meanQueue'),
    from,
    to,
    mean: avgQueue,
    yLabel: 'Заявок',
    tooltipLabel: 'Средняя очередь',
    integer: false,
    linear: true,
    color: 'queue',
  });
  $('mean-queue-insight').textContent =
    'За ' +
    fmt(observed) +
    ' ч средняя очередь по всем каналам составила ' +
    formatValue(avgQueue, 4) +
    '. Lq(t) = площадь под Q(t) от 0 до t, делённая на t. Линия соединяет измерения в сохранённых кадрах.';
  timeChart($('chart-queue'), {
    values: points('queue'),
    from,
    to,
    mean: avgQueue,
    yLabel: 'Заявок',
    tooltipLabel: 'Ожидают',
    color: 'queue',
  });
  timeChart($('chart-state'), {
    values: series.map((s) => [s.t ?? s.time, s.busy * (c.cooperation === 'full' ? c.servers : 1)]),
    from,
    to,
    mean: avgBusy,
    capacity: c.servers,
    yLabel: 'Каналов',
    tooltipLabel: 'Занято',
    color: 'busy',
  });
  paintArrivalChart($('chart-arrival-rate'), !!c.population);
  for (const [kind, short, canvas, label] of [
    ['arrival', 'arrival', 'chart-arrival-rate', c.population ? 'ω' : 'λ'],
    ['service', 'service', 'chart-service-rate', 'μ'],
  ]) {
    const values = ratePoints(c[kind + 'Rate'], c[kind + 'Schedule'] || [], observed);
    let area = 0;
    for (let i = 1; i < values.length; i++) area += (values[i][0] - values[i - 1][0]) * values[i - 1][1];
    const mean = observed > 0 ? area / observed : 0,
      max = values.slice(0, -1).reduce((m, p) => Math.max(m, p[1]), 0);
    timeChart($(canvas), {
      values,
      from,
      to,
      mean,
      yLabel: kind === 'arrival' && !c.population ? 'Заявок/ч' : '1/ч',
      tooltipLabel: label,
      color: kind === 'arrival' ? 'arrival' : 'service',
      integer: false,
    });
    $('chart-' + short + '-avg').textContent = formatValue(mean, 6);
    $('chart-' + short + '-max').textContent = fmt(max, 6);
    $(short + '-rate-insight').textContent =
      (c[kind + 'Schedule']?.length
        ? 'Интервалов расписания: ' +
          c[kind + 'Schedule'].length +
          '. Вне интервалов действует базовая интенсивность.'
        : 'Постоянная интенсивность: ' + fmt(c[kind + 'Rate'], 6) + '.') +
      (kind === 'arrival' && c.population ? ' ω задана на один свободный источник.' : '');
  }
  const convert = (dist) =>
    Array.isArray(dist)
      ? dist.map((v, i) =>
          typeof v === 'number' ? [i, v] : [v.state ?? v.k ?? i, v.probability ?? v.p],
        )
      : Object.entries(dist || {}).map(([k, v]) => [+k, v]);
  const selected = calculationMode(),
    observedDist = convert(result.distribution),
    theoretical = convert(selected.probabilities || []);
  const tail =
    selected.id === 'book'
      ? Math.max(0, 1 - theoretical.reduce((sum, row) => sum + row[1], 0))
      : selected.id === 'exact'
        ? analytic?.tailProbability || 0
        : 0;
  distributionChart($('chart-distribution'), { observed: observedDist, theory: theoretical, tail });
  $('chart-queue-avg').textContent = formatValue(avgQueue, 2);
  $('chart-queue-max').textContent = fmt(peak, 0);
  $('chart-busy-avg').textContent = percent(m.utilization);
  $('chart-busy-cap').textContent = fmt(c.servers, 0);
  $('queue-insight').textContent =
    peak === 0
      ? 'Очередь ни разу не образовалась за весь эксперимент.'
      : 'Всего по всем каналам в среднем ожидали ' +
        formatValue(avgQueue, 2) +
        ' заявки; самая длинная очередь — ' +
        fmt(peak, 0) +
        '.';
  const lost = m.rejectionProbability ?? 0;
  $('busy-insight').textContent =
    'В среднем занято ' +
    formatValue(avgBusy, 2) +
    ' из ' +
    fmt(c.servers, 0) +
    ' каналов' +
    (lost > 0 ? '. Доля отказов: ' + percent(lost) + '.' : '. Отказов не зафиксировано.');
  const mode = observedDist.reduce((best, x) => (x[1] > (best?.[1] ?? -1) ? x : best), null);
  $('chart-mode-state').textContent = mode ? fmt(mode[0], 0) + ' заявок' : '—';
  $('chart-mode-prob').textContent = mode ? percent(mode[1]) : '—';
  $('chart-theory-legend').hidden = !theoretical.length;
  $('distribution-insight').textContent =
    (mode
      ? 'Чаще всего в системе было ' + fmt(mode[0], 0) + ' заявок (' + percent(mode[1]) + ' времени). '
      : '') +
    (theoretical.length
      ? 'Соседние столбцы сопоставляют имитацию с расчётом «' + selected.name + '». '
      : 'Для этой модели доступно только наблюдаемое распределение. ') +
    'Большие диапазоны объединяют соседние состояния без потери их суммарной вероятности.';
  if (dirty) chartMarker(null);
  else {
    const frame = series[Number($('replay-range')?.value || 0)];
    chartMarker(frame?.t ?? frame?.time ?? 0);
  }
}
$('chart-period')?.addEventListener('change', drawCharts);
function syncReplayControls() {
  const btn = $('replay-btn'),
    slider = $('replay-range'),
    frames = result?.series || result?.events || [];
  if (slider) slider.disabled = busy || dirty || !frames.length;
  if (!btn) return;
  btn.disabled = busy;
  if (busy) {
    btn.textContent = 'Расчёт…';
    btn.setAttribute('aria-label', 'Выполняется расчёт');
    btn.title = 'Выполняется расчёт';
    return;
  }
  if (timer) {
    btn.textContent = 'Ⅱ Пауза';
    btn.setAttribute('aria-label', 'Пауза');
    btn.title = 'Приостановить воспроизведение';
    return;
  }
  const fresh = dirty || !frames.length;
  btn.textContent = fresh ? '▶ Запустить' : '▶ Воспроизвести';
  btn.setAttribute(
    'aria-label',
    fresh ? 'Запустить расчёт и воспроизведение' : 'Воспроизвести моделирование',
  );
  btn.title = fresh
    ? 'Рассчитать текущую модель и сразу воспроизвести'
    : 'Воспроизвести рассчитанную модель';
}
function stopReplay() {
  clearInterval(timer);
  timer = null;
  syncReplayControls();
}
function replayAt(i) {
  const frames = result?.series || result?.events || [];
  if (frames[i] && !dirty) {
    syncDiagram(frames[i]);
    chartMarker(frames[i].t ?? frames[i].time);
  }
}
function startReplay() {
  if (busy) return;
  const frames = result?.series || result?.events || [];
  if (dirty || !frames.length) {
    $('replay-status').textContent = 'Рассчитываем текущую модель…';
    runSimulation(true);
    return;
  }
  stopReplay();
  const slider = $('replay-range'),
    max = frames.length - 1;
  let i = Number(slider.value);
  if (i >= max) i = 0;
  replayAt(i);
  slider.value = i;
  if (i >= max) {
    syncReplayControls();
    return;
  }
  timer = setInterval(() => {
    i++;
    replayAt(i);
    slider.value = i;
    if (i >= max) stopReplay();
  }, 75);
  syncReplayControls();
}
$('replay-btn')?.addEventListener('click', () => {
  if (timer) stopReplay();
  else startReplay();
});
$('replay-range')?.addEventListener('input', (e) => {
  stopReplay();
  replayAt(+e.target.value);
});
function jsonSafe(value) {
  return JSON.stringify(value, (k, v) => (v === Infinity ? 'Infinity' : v), 2);
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('export-json')?.addEventListener('click', () => {
  if (result && !dirty)
    download(
      'tmo-experiment.json',
      jsonSafe({
        result,
        analytic,
        selectedMethod: modes[modeIndex].id,
        resultsByMethod: modes.map(({ id, name, values, probabilities }) => ({
          id,
          name,
          values,
          probabilities,
        })),
        units: 'Интенсивности за час, время в часах, вероятности в долях',
        formulas: derivation(),
        binomialEstimate: labSix(result.config),
      }),
      'application/json',
    );
  else status('Выполните расчёт текущей модели.', 'warning');
});
$('export-csv')?.addEventListener('click', () => {
  if (!result || dirty) {
    status('Выполните расчёт текущей модели.', 'warning');
    return;
  }
  const rows = [
    ['Показатель', 'Единица', ...modes.map((mode) => mode.name)],
    ...[...new Set(modes.flatMap((mode) => Object.keys(mode.values)))]
      .filter((k) => !(k in metricAliases))
      .map((k) => [
        metricName(k),
        labels[k]?.[1] === '%' ? 'доля' : labels[k]?.[1],
        ...modes.map((mode) => mode.values[k] ?? ''),
      ]),
  ];
  rows.push([], ['Показатель', 'Формула', 'Значение', 'Единица']);
  for (const [name, formula, value, unit] of derivation().rows)
    rows.push([name, formula, unit === '%' ? value * 100 : value, unit]);
  download(
    'tmo-metrics.csv',
    '\uFEFF' + rows.map((r) => r.join(';')).join('\n'),
    'text/csv;charset=utf-8',
  );
});
function saveScenarios() {
  try {
    localStorage.setItem('tmo-scenarios', jsonSafe(stored));
  } catch {
    status('Хранилище браузера недоступно.', 'warning');
  }
}
$('save-scenario')?.addEventListener('click', () => {
  if (!result || dirty || busy) {
    status('Выполните расчёт текущей конфигурации перед сохранением.', 'warning');
    return;
  }
  if (
    stored.some(
      (s) =>
        (s.methodId || 'sim') === modes[modeIndex].id && jsonSafe(s.config) === jsonSafe(result.config),
    )
  ) {
    status('Этот сценарий уже сохранён. Измените параметры или зерно генератора.', 'warning');
    return;
  }
  if (stored.length >= 12) {
    status('Можно сохранить до 12 сценариев. Удалите один.', 'warning');
    return;
  }
  let ordinal = 1;
  while (stored.some((s) => s.name.startsWith('Сценарий ' + ordinal + ' ·'))) ordinal++;
  stored.push({
    name: 'Сценарий ' + ordinal + ' · ' + notation(result.config || readConfig()),
    config: result.config || readConfig(),
    metrics: modes[modeIndex].values,
    methodId: modes[modeIndex].id,
    method: modes[modeIndex].name,
    units: { rate: rateFactor(), limit: limitFactor(), time: $('result-unit').value },
    presetId: result.presetId,
  });
  saveScenarios();
  renderScenarios();
  status('Сценарий сохранён в браузере.', 'success');
});
function renderScenarios() {
  if ($('compare-btn'))
    $('compare-btn').textContent = stored.length < 2 ? 'К песочнице' : 'К показателям';
  const box = $('scenario-list');
  if (!box) return;
  box.replaceChildren();
  $('comparison-result')?.replaceChildren(node('p', 'muted', 'Сохраните сценарии для сравнения.'));
  if (!stored.length) {
    box.append(
      node('p', 'muted', 'Сохраните два или больше рассчитанных сценария, чтобы сравнить показатели.'),
    );
    return;
  }
  for (const [i, s] of stored.entries()) {
    const row = node('div', 'scenario-row');
    row.append(node('strong', '', s.name));
    const open = node('button', 'secondary', 'Открыть');
    open.type = 'button';
    open.onclick = () => {
      setConfig(s.config, s.presetId, s.units);
      $('model-label').textContent = s.name;
      document.querySelectorAll('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      showView('workspace');
      runSimulation(false, s.methodId || 'sim');
    };
    const del = node('button', 'secondary', 'Удалить');
    del.type = 'button';
    del.onclick = () => {
      stored.splice(i, 1);
      saveScenarios();
      renderScenarios();
    };
    row.append(open, del);
    box.append(row);
  }
  const keys = [
    ...new Set([
      'utilization',
      'meanWait',
      'meanQueue',
      'throughput',
      'rejectionProbability',
      'meanSystem',
      ...stored.flatMap((s) =>
        s.methodId && s.methodId !== 'sim'
          ? Object.keys(s.metrics).filter((k) => labels[k])
          : primaryKeys(s.config),
      ),
    ]),
  ];
  ($('comparison-result') || box).append(
    makeTable(
      keys.map((k) => [
        k === 'utilization' && stored.some((s) => useU(s.config, s.presetId))
          ? 'Загрузка каналов U'
          : k === 'throughput' && stored.some((s) => s.config.population)
            ? 'Пропускная способность A / λэфф · заявок/ч'
            : labels[k][0] + (['ч', 'заявок/ч'].includes(labels[k][1]) ? ' · ' + labels[k][1] : ''),
        ...stored.map((s) =>
          labels[k][1] === '%'
            ? metricValue(k, s.metrics[k])
            : formatValue(s.metrics[k], 6, integerMetrics.has(k)),
        ),
      ]),
      [
        'Показатель',
        ...stored.map(
          (s) =>
            s.name + ' · ' + (s.methodId === 'book' ? 'Биномиальная оценка' : s.method || 'Имитация'),
        ),
      ],
    ),
  );
}
function showView(view) {
  stopReplay();
  document.querySelectorAll('[data-panel]').forEach((el) => {
    el.hidden = el.dataset.panel !== view;
  });
  document.querySelectorAll('[data-view]').forEach((el) => {
    const active = el.dataset.view === view;
    el.setAttribute('aria-pressed', String(active));
    el.classList.toggle('is-active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  requestAnimationFrame(() => {
    drawCharts();
    drawOptimization();
  });
}
document
  .querySelectorAll('[data-view]')
  .forEach((el) => el.addEventListener('click', () => showView(el.dataset.view)));
$('compare-btn')?.addEventListener('click', () => {
  if (stored.length < 2) showView('workspace');
  else $('comparison-result')?.scrollIntoView({ block: 'center' });
});
function renderCourse() {
  const box = $('course-list'),
    detail = $('course-detail');
  if (!box) return;
  box.replaceChildren();
  const display = (item, button) => {
    const section = detail || box;
    section.replaceChildren(node('h2', '', item.title), node('p', '', item.description));
    if (item.formulas)
      (Array.isArray(item.formulas) ? item.formulas : [item.formulas]).forEach((f) =>
        section.append(node('div', 'formula', typeof f === 'string' ? f : JSON.stringify(f))),
      );
    if (item.preset && presetById(item.preset)) {
      const b = node('button', 'btn btn-primary', 'Открыть модель');
      b.onclick = () => {
        showView('workspace');
        pickPreset(aliases[item.preset] || item.preset);
      };
      section.append(b);
    }
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
  };
  if (detail) {
    for (const item of COURSE) {
      const b = node('button', 'preset-item', item.title);
      b.onclick = () => display(item, b);
      box.append(b);
    }
    display(COURSE[0], box.firstElementChild);
  }
}
$('optimization-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = new FormData(e.target);
  const max = Math.max(1, Math.min(20, Number(data.get('maxServers') || 8))),
    min = Math.max(1, Number(data.get('minServers') || 1)),
    channel = Number(data.get('channelCost') ?? data.get('serverCost') ?? 1),
    waiting = Number(data.get('waitingCost') ?? 1),
    loss = Number(data.get('lossCost') ?? data.get('rejectionCost') ?? 0);
  if (min > max) {
    $('optimization-result').textContent = 'Проверьте диапазон каналов (1–20).';
    return;
  }
  const c = readConfig();
  try {
    validateConfig(c);
  } catch (error) {
    $('optimization-result').textContent = error.message;
    return;
  }
  $('optimization-result').textContent = 'Выполняется поиск…';
  runWorker({ kind: 'optimization', config: c, min, max }, ({ rows }) => {
    const scored = rows.map((row) => {
      const m = row.metrics;
      const attempts =
        m.arrivals != null
          ? m.arrivals / m.observedDuration
          : c.population != null
            ? m.throughput / Math.max(1e-12, 1 - m.rejectionProbability)
            : c.arrivalRate;
      return {
        ...row,
        cost:
          row.n * channel +
          (m.meanQueue || 0) * waiting +
          (m.rejectionProbability || 0) * attempts * loss,
      };
    });
    const eligible = scored.filter((r) => !r.unstable);
    const best = (eligible.length ? eligible : scored).reduce((a, b) => (a.cost <= b.cost ? a : b));
    optimizationData = scored;
    refreshOptimization = () => {
      const box = $('optimization-result');
      box.replaceChildren(
        node(
          'h3',
          '',
          'Минимум среди ' +
            (eligible.length ? 'допустимых' : 'смоделированных') +
            ' вариантов: ' +
            best.n,
        ),
        node(
          'p',
          'muted',
          'Затраты в час: ' + formatValue(best.cost) + '. C = c₁·n + c₂·Lq + c₃·λпопыток·Pотк.',
        ),
        makeTable(
          scored.map((row) => [
            row.n,
            formatValue(row.cost),
            formatValue(row.metrics.meanQueue),
            percent(row.metrics.rejectionProbability),
            row.method,
          ]),
          ['Каналы c', 'Затраты C(c), за час', 'Очередь Lq', 'Отказ Pотк', 'Метод'],
        ),
      );
      if (scored.some((r) => r.unstable))
        box.append(
          node(
            'p',
            'muted',
            eligible.length
              ? 'Неустойчивые стационарные варианты исключены из отбора. Их затраты показаны только за заданный горизонт.'
              : 'Все проверенные варианты неустойчивы; минимум относится только к заданному горизонту.',
          ),
        );
      const apply = node('button', 'btn btn-subtle', 'Применить: ' + best.n + ' (число каналов)');
      apply.onclick = () => {
        setConfig({ ...c, servers: best.n }, selectedPreset, {
          rate: rateFactor(),
          limit: limitFactor(),
          time: $('result-unit').value,
        });
        $('model-label').textContent = 'Оптимизированная модель';
        showView('workspace');
        runSimulation();
      };
      box.append(apply);
      drawOptimization();
    };
    refreshOptimization();
    status('Оптимизация завершена.', 'success');
  });
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  runSimulation(false, modes.length > 1 ? modes[modeIndex].id : null);
});
for (const [distribution] of erlangFields)
  form.elements[distribution].addEventListener('change', syncConditionalFields);
form.elements.discipline.addEventListener('change', syncConditionalFields);
$('run-btn').addEventListener('click', (e) => {
  e.preventDefault();
  runSimulation(false, modes.length > 1 ? modes[modeIndex].id : null);
});
$('reset-btn')?.addEventListener('click', (e) => {
  e.preventDefault();
  pickPreset(selectedPreset || presetItems()[0][0], true);
});
form.addEventListener('input', () => {
  showScheduleError();
  syncConditionalFields();
  profile.update();
  if ($('infinite-queue')) form.elements.queueCapacity.disabled = $('infinite-queue').checked;
  stopReplay();
  dirty = true;
  syncReplayControls();
  updateChartContext();
  chartMarker(null);
  $('model-label').textContent = 'Пользовательская модель';
  document.querySelectorAll('[data-preset]').forEach((el) => el.setAttribute('aria-pressed', 'false'));
  syncDiagram();
  status('Параметры изменены. Нажмите «Запустить эксперимент», чтобы обновить результаты.', 'warning');
});
document.querySelectorAll('[data-theme-toggle],#theme-toggle').forEach((el) =>
  el.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('tmo-theme', theme);
    } catch {}
    drawCharts();
    drawOptimization();
  }),
);
let resize;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopReplay();
});
window.addEventListener('resize', () => {
  clearTimeout(resize);
  resize = setTimeout(() => {
    drawCharts();
    drawOptimization();
  }, 100);
});
attachPrecision($('result-precision'), () => {
  if (result) {
    const sections = () => document.querySelectorAll('#metrics details,#state-graph details');
    const opened = Array.from(sections(), (d) => d.open);
    renderResult(null, true);
    sections().forEach((d, i) => (d.open = !!opened[i]));
  }
  renderScenarios();
  refreshOptimization();
});
initPresets();
renderCourse();
renderScenarios();
showView('workspace');
mountSelectionTrack(document.querySelector('.primary-nav'));
pickPreset(presetItems()[0][0]);

// Brief guidance stays on controls; the shared hint layer renders these strings.
for (const [name, hint] of Object.entries({
  arrivalRate: 'Среднее число новых заявок за модельный час',
  serviceRate: 'Среднее число заявок, которое обслуживает один канал за час',
  servers: 'Сколько заявок можно обслуживать одновременно',
  queueCapacity: 'Максимум ожидающих заявок; отключите безлимитную очередь для изменения',
  arrivalDistribution: 'Как распределены интервалы между поступлениями',
  serviceDistribution: 'Как распределено время обслуживания одной заявки',
  discipline: 'В каком порядке заявки выбираются из очереди',
  duration: 'Длительность имитации в модельных часах',
  seed: 'Одинаковое зерно позволяет повторить случайный эксперимент',
})) {
  const control = form.elements[name];
  if (control) control.dataset.hint = hint;
}
for (const [id, hint] of Object.entries({
  'infinite-queue': 'Когда включено, заявки могут ждать без ограничения мест',
  'chart-period': 'Выберите часть эксперимента для просмотра на графиках',
  'replay-btn': 'Показать движение заявок после расчёта',
  'replay-range': 'Перейти к выбранному моменту эксперимента',
  'export-csv': 'Скачать таблицу результатов',
  'export-json': 'Скачать данные эксперимента',
})) {
  const control = $(id);
  if (control) control.dataset.hint = hint;
}
