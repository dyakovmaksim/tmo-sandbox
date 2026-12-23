import {
  createRng,
  sampleDistribution,
  sampleArrivalTimes,
  validateDistribution,
  durationSpec,
  prepareSampler,
  validateFlow,
} from './random.js';

const TYPES = new Set([
  'source',
  'queue',
  'server',
  'pool',
  'sink',
  'router',
  'delay',
  'fork',
  'join',
  'batch',
  'unbatch',
  'resource',
  'gate',
  'feedback',
  'transformer',
  'monitor',
  'custom',
]);
const RULE_OPS = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte']);
const RULE_FIELD = /^(className|priority|attribute\.[\p{L}\p{N}_-]{1,40})$/u;
const number = (value, fallback) =>
  value === undefined || value === null || value === '' ? fallback : Number(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const copy = (value) => JSON.parse(JSON.stringify(value));
const hash = (value) => {
  let n = 2166136261;
  for (const c of String(value)) {
    n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  }
  return n >>> 0;
};
function jsonError(value, path = 'model', seen = new WeakSet()) {
  if (typeof value === 'number' && !Number.isFinite(value))
    return `${path}: число должно быть конечным.`;
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
    return null;
  if (typeof value !== 'object' || seen.has(value))
    return `${path}: значение не может быть записано в JSON.`;
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    return `${path}: требуется обычный JSON-объект.`;
  if (Array.isArray(value) && Object.keys(value).length !== value.length)
    return `${path}: массив содержит пропущенные элементы или дополнительные поля.`;
  seen.add(value);
  for (const [key, item] of Object.entries(value)) {
    const error = jsonError(item, `${path}.${key}`, seen);
    if (error) return error;
  }
  seen.delete(value);
  return null;
}

export const NETWORK_TYPES = [...TYPES];

export function validateNetwork(model) {
  const errors = [],
    warnings = [];
  if (!isObject(model)) return { valid: false, errors: ['Модель должна быть объектом.'], warnings };
  const serializationError = jsonError(model);
  if (serializationError) return { valid: false, errors: [serializationError], warnings };
  if (model.version !== 1) errors.push('Поддерживается версия модели 1.');
  if (model.nodes !== undefined && !Array.isArray(model.nodes))
    errors.push('Компоненты должны быть массивом.');
  if (model.edges !== undefined && !Array.isArray(model.edges))
    errors.push('Связи должны быть массивом.');
  const nodes = Array.isArray(model.nodes) ? model.nodes : [];
  const edges = Array.isArray(model.edges) ? model.edges : [];
  if (nodes.some((n) => !isObject(n)) || edges.some((e) => !isObject(e)))
    return { valid: false, errors: [...errors, 'Компоненты и связи должны быть объектами.'], warnings };
  if (!nodes.length || nodes.length > 200) errors.push('Число компонентов должно быть от 1 до 200.');
  if (edges.length > 800) errors.push('Не более 800 связей.');
  const ids = new Set(),
    edgeIds = new Set();
  for (const node of nodes) {
    if (!isObject(node) || typeof node.id !== 'string' || !node.id || node.id.length > 80) {
      errors.push('У каждого компонента должен быть короткий строковый id.');
      continue;
    }
    if (ids.has(node.id)) errors.push(`Повтор id ${node.id}.`);
    ids.add(node.id);
    if (!TYPES.has(node.type)) errors.push(`${node.id}: неизвестный тип ${node.type}.`);
    const p = node.params ?? {};
    if (!isObject(p)) {
      errors.push(`${node.id}: параметры должны быть объектом.`);
      continue;
    }
    for (const key of ['rate', 'repairRate', 'retrialRate'])
      if (p[key] !== undefined && (!Number.isFinite(Number(p[key])) || !(Number(p[key]) > 0)))
        errors.push(`${node.id}: ${key} должно быть положительным.`);
    for (const key of ['breakdownRate', 'patienceRate'])
      if (p[key] !== undefined && (!Number.isFinite(Number(p[key])) || !(Number(p[key]) >= 0)))
        errors.push(`${node.id}: ${key} не может быть отрицательным.`);
    if (
      p.serviceTimeout !== undefined &&
      (!Number.isFinite(Number(p.serviceTimeout)) || !(Number(p.serviceTimeout) > 0))
    )
      errors.push(`${node.id}: serviceTimeout должен быть положительным.`);
    for (const key of ['duration', 'holdTime', 'startAt'])
      if (p[key] !== undefined && (!Number.isFinite(Number(p[key])) || Number(p[key]) < 0))
        errors.push(`${node.id}: ${key} должно быть конечным неотрицательным числом.`);
    for (const key of ['priority', 'setPriority'])
      if (p[key] !== undefined && !Number.isFinite(Number(p[key])))
        errors.push(`${node.id}: ${key} должно быть конечным числом.`);
    if (p.interval !== undefined && (!Number.isFinite(Number(p.interval)) || Number(p.interval) <= 0))
      errors.push(`${node.id}: interval должен быть конечным положительным числом.`);
    for (const key of ['initialJobs', 'orbitCapacity'])
      if (
        p[key] !== undefined &&
        (!Number.isSafeInteger(Number(p[key])) || Number(p[key]) < 0 || Number(p[key]) > 50000)
      )
        errors.push(`${node.id}: ${key} должно быть целым числом 0…50000.`);
    if (
      p.errorProbability !== undefined &&
      (!Number.isFinite(Number(p.errorProbability)) ||
        !(Number(p.errorProbability) >= 0 && Number(p.errorProbability) < 1))
    )
      errors.push(`${node.id}: errorProbability должна быть в [0,1).`);
    if (node.type === 'server' && p.servers != null && Number(p.servers) !== 1)
      errors.push(
        `${node.id}: отдельный Server имеет ровно один канал. Используйте Pool или отдельные блоки.`,
      );
    if (node.type === 'pool' && Number(p.servers) > 100)
      errors.push(`${node.id}: пул ограничен 100 каналами.`);
    if (
      p.discipline !== undefined &&
      !['fifo', 'lifo', 'priority', 'siro', 'ps', 'sjf', 'edf', 'srpt'].includes(p.discipline)
    )
      errors.push(`${node.id}: неизвестная дисциплина.`);
    if (node.type === 'queue' && ['ps', 'sjf', 'srpt'].includes(p.discipline))
      errors.push(`${node.id}: дисциплина требует знания длительности услуги; задайте её в Server.`);
    if (
      p.discipline === 'srpt' &&
      (node.type !== 'server' ||
        number(p.servers, 1) !== 1 ||
        p.breakdownRate ||
        p.resourceId ||
        p.schedule ||
        p.preemptive ||
        p.serviceTimeout ||
        p.errorProbability ||
        p.retrialRate ||
        p.queueCapacity === 0)
    )
      errors.push(
        `${node.id}: SRPT поддерживается одним Server с местом для прерванной заявки, без дополнительных режимов.`,
      );
    if (
      p.discipline === 'ps' &&
      (node.type !== 'server' ||
        number(p.servers, 1) !== 1 ||
        p.breakdownRate ||
        p.resourceId ||
        p.schedule ||
        p.preemptive ||
        p.serviceTimeout ||
        p.errorProbability)
    )
      errors.push(
        `${node.id}: PS поддерживается одним Server без отказов, ресурсов, расписания, вытеснения, таймаута и ошибок.`,
      );
    if (
      node.type === 'source' &&
      p.deadline !== undefined &&
      (!Number.isFinite(Number(p.deadline)) || !(Number(p.deadline) >= 0))
    )
      errors.push(`${node.id}: deadline должна быть неотрицательной длительностью.`);
    if (p.preemptive && p.discipline !== 'priority')
      errors.push(`${node.id}: вытеснение доступно для дисциплины priority.`);
    if (p.preemptive && number(p.queueCapacity, Infinity) === 0)
      errors.push(`${node.id}: вытеснение требует место для прерванной заявки.`);
    if (p.preemptMode !== undefined && !['resume', 'restart', 'resample'].includes(p.preemptMode))
      errors.push(`${node.id}: неизвестный preemptMode.`);
    for (const key of ['capacity', 'queueCapacity', 'servers', 'limit', 'size', 'expected'])
      if (
        p[key] !== undefined &&
        p[key] !== null &&
        (!Number.isInteger(Number(p[key])) ||
          Number(p[key]) < (['servers', 'size', 'expected'].includes(key) ? 1 : 0) ||
          Number(p[key]) > 50000)
      )
        errors.push(`${node.id}: некорректное ${key}.`);
    if (
      p.probability !== undefined &&
      (!Number.isFinite(Number(p.probability)) ||
        !(Number(p.probability) >= 0 && Number(p.probability) <= 1))
    )
      errors.push(`${node.id}: probability должна быть в [0,1].`);
    if (p.flow !== undefined) {
      const flow = p.flow;
      try {
        validateFlow(flow);
      } catch (error) {
        errors.push(node.id + ': ' + error.message);
      }
    }
    if (p.distribution)
      try {
        validateDistribution(durationSpec(p));
      } catch (error) {
        errors.push(`${node.id}: ${error.message}`);
      }
    if (p.resourceId !== undefined && typeof p.resourceId !== 'string')
      errors.push(`${node.id}: resourceId должен быть строкой.`);
  }
  for (const edge of edges) {
    if (!isObject(edge) || typeof edge.id !== 'string' || !edge.id) {
      errors.push('Каждой связи требуется id.');
      continue;
    }
    if (edgeIds.has(edge.id)) errors.push(`Повтор id связи ${edge.id}.`);
    edgeIds.add(edge.id);
    if (!ids.has(edge.from) || !ids.has(edge.to))
      errors.push(`${edge.id}: отсутствует компонент связи.`);
    if (
      edge.fromPort !== undefined &&
      (!Number.isInteger(edge.fromPort) || edge.fromPort < 0 || edge.fromPort > 499)
    )
      errors.push(`${edge.id}: неверный номер выходного порта.`);
    if (
      edge.toPort !== undefined &&
      (!Number.isInteger(edge.toPort) || edge.toPort < 0 || edge.toPort > 499)
    )
      errors.push(`${edge.id}: неверный номер входного порта.`);
    if (
      edge.weight !== undefined &&
      (!Number.isFinite(Number(edge.weight)) || !(Number(edge.weight) >= 0))
    )
      errors.push(`${edge.id}: отрицательный вес.`);
  }
  const outgoingWeight = new Map();
  for (const edge of edges)
    if (ids.has(edge.from))
      outgoingWeight.set(edge.from, (outgoingWeight.get(edge.from) ?? 0) + Number(edge.weight ?? 1));
  for (const [id, weight] of outgoingWeight)
    if (!Number.isFinite(weight)) errors.push(`${id}: сумма весов связей превышает допустимое число.`);
  const sources = nodes.filter((x) => x.type === 'source'),
    sinks = nodes.filter((x) => x.type === 'sink');
  if (!sources.length) errors.push('Добавьте Source.');
  const closed = !sinks.length && sources.some((x) => Number(x.params?.initialJobs) > 0);
  if (!sinks.length && !closed) errors.push('Добавьте Sink или замкнутый Source с initialJobs.');
  const adj = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) adj.get(e.from)?.push(e.to);
  for (const n of nodes) {
    if (n.type !== 'sink' && !adj.get(n.id)?.length) warnings.push(`${n.id}: нет выхода.`);
    if (
      n.type !== 'sink' &&
      adj.get(n.id)?.length &&
      !edges.some((edge) => edge.from === n.id && Number(edge.weight ?? 1) > 0)
    )
      errors.push(`${n.id}: все исходящие связи имеют нулевой вес.`);
    if (n.type === 'feedback' && adj.get(n.id)?.length !== 2)
      errors.push(`${n.id}: Feedback требует ровно два выхода — повтор и продолжение.`);
    if (n.type === 'join') {
      const incoming = edges.filter((e) => e.to === n.id).length;
      if (incoming !== Number(n.params?.expected ?? 2))
        warnings.push(
          `${n.label || n.id}: входящих связей ${incoming}, для синхронизации нужно частей одной заявки: ${n.params?.expected ?? 2}. Проверьте разделение потока.`,
        );
    }
    if (n.type === 'fork' && (adj.get(n.id)?.length ?? 0) < 2)
      errors.push(`${n.id}: Fork требует не менее двух ветвей.`);
    const outputs = edges.filter((edge) => edge.from === n.id);
    if (['feedback', 'fork'].includes(n.type) && outputs.some((edge) => edge.fromPort !== undefined)) {
      const ports = outputs.map((edge) => edge.fromPort);
      if (ports.some((port) => port === undefined) || new Set(ports).size !== ports.length)
        errors.push(`${n.id}: у исходящих связей должны быть разные номера портов.`);
      if (n.type === 'feedback' && outputs.length === 2 && (!ports.includes(0) || !ports.includes(1)))
        errors.push(`${n.id}: Feedback использует выходы 0 (повтор) и 1 (продолжение).`);
    }
    if (
      n.params?.blockingAfterService &&
      (!['server', 'pool'].includes(n.type) ||
        adj.get(n.id)?.length !== 1 ||
        n.params.discipline === 'ps' ||
        n.params.breakdownRate ||
        n.params.preemptive ||
        n.params.discipline === 'srpt')
    )
      errors.push(
        `${n.id}: блокировка после услуги требует один выход и не сочетается с PS, вытеснением или отказами канала.`,
      );
    if (
      n.params?.resourceId &&
      !nodes.some((r) => r.id === n.params.resourceId && r.type === 'resource')
    )
      errors.push(`${n.id}: resourceId не указывает на Resource Pool.`);
    const ruleLists =
      n.type === 'router'
        ? [n.params?.rules]
        : n.type === 'custom' && Array.isArray(n.params?.states)
          ? n.params.states.map((s) => s?.transitions)
          : [];
    for (const list of ruleLists) {
      if (list === undefined) continue;
      if (!Array.isArray(list) || list.length > 100) {
        errors.push(`${n.id}: список правил должен содержать не более 100 записей.`);
        continue;
      }
      for (const r of list) {
        if (!isObject(r)) {
          errors.push(`${n.id}: неверное условие правила.`);
          continue;
        }
        if (!RULE_FIELD.test(r.field ?? '') || !RULE_OPS.has(r.op))
          errors.push(`${n.id}: неверное условие правила.`);
        if (r.to !== undefined && !edges.some((e) => e.from === n.id && e.to === r.to))
          errors.push(`${n.id}: правило ведёт к отсутствующей связи.`);
        if (r.routeTo !== undefined && !edges.some((e) => e.from === n.id && e.to === r.routeTo))
          errors.push(`${n.id}: переход ведёт к отсутствующей связи.`);
      }
    }
    if (n.type === 'custom') {
      const states = n.params?.states;
      if (
        !Array.isArray(states) ||
        !states.length ||
        states.length > 30 ||
        states.some((s) => !isObject(s) || typeof s.id !== 'string')
      )
        errors.push(`${n.id}: Custom требует 1…30 состояний с id.`);
      else {
        const names = new Set(states.map((s) => s.id));
        if (names.size !== states.length || !names.has(n.params?.initialState ?? states[0].id))
          errors.push(`${n.id}: неверные состояния Custom.`);
        for (const s of states)
          for (const t of Array.isArray(s?.transitions) ? s.transitions : [])
            if (t && t.toState !== undefined && !names.has(t.toState))
              errors.push(`${n.id}: переход в неизвестное состояние.`);
      }
    }
  }
  const reached = new Set(),
    pending = sources.map((x) => x.id);
  while (pending.length) {
    const id = pending.pop();
    if (reached.has(id)) continue;
    reached.add(id);
    pending.push(...(adj.get(id) || []));
  }
  if (sources.length && sinks.length && !sinks.some((x) => reached.has(x.id)))
    warnings.push('От Source недостижим ни один Sink: сеть замкнута или содержит тупик.');
  if (model.settings !== undefined && !isObject(model.settings))
    errors.push('Настройки должны быть объектом.');
  const settings = isObject(model.settings) ? model.settings : {},
    duration = number(settings.duration, 500),
    warmup = number(settings.warmup, 0),
    maxEvents = number(settings.maxEvents, 100000),
    seed = number(settings.seed, 42);
  if (!(Number.isFinite(duration) && duration > 0 && duration <= 1e6))
    errors.push('duration должна быть >0 и ≤1000000.');
  if (!(Number.isFinite(warmup) && warmup >= 0 && warmup < duration))
    errors.push('warmup должна быть в [0,duration).');
  if (!Number.isInteger(maxEvents) || maxEvents < 100 || maxEvents > 1e6)
    errors.push('maxEvents должна быть целым 100…1000000.');
  if (!Number.isSafeInteger(seed)) errors.push('seed должен быть безопасным целым числом.');
  return { valid: !errors.length, errors, warnings };
}

class Heap {
  constructor() {
    this.items = [];
  }
  static before(a, b) {
    return (
      a.time < b.time ||
      (a.time === b.time && (a.rank < b.rank || (a.rank === b.rank && a.order < b.order)))
    );
  }
  push(item) {
    const a = this.items;
    let i = a.length;
    a.push(item);
    while (i) {
      const p = (i - 1) >> 1;
      if (Heap.before(a[p], item)) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = item;
  }
  pop() {
    const a = this.items,
      first = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (true) {
        let j = 2 * i + 1;
        if (j >= a.length) break;
        const k = j + 1;
        if (k < a.length && Heap.before(a[k], a[j])) j = k;
        if (Heap.before(last, a[j])) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = last;
    }
    return first;
  }
  get length() {
    return this.items.length;
  }
}

/** Time is measured in hours. All departures, queues and routing are DES events. */
export function simulateNetwork(input, options = {}) {
  const validation = validateNetwork(input);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  if (
    options.maxEvents !== undefined &&
    (!Number.isSafeInteger(options.maxEvents) || options.maxEvents < 1 || options.maxEvents > 1e6)
  )
    throw new RangeError('options.maxEvents должно быть целым числом 1…1000000.');
  const model = copy(input),
    cfg = model.settings ?? {};
  const settings = {
    duration: number(cfg.duration, 500),
    warmup: number(cfg.warmup, 0),
    seed: number(cfg.seed, 42),
    maxEvents: Math.min(number(cfg.maxEvents, 100000), number(options.maxEvents, 1000000)),
  };
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const outgoing = new Map(model.nodes.map((n) => [n.id, []]));
  for (const edge of model.edges) outgoing.get(edge.from).push(edge);
  for (const list of outgoing.values())
    if (list.some((edge) => edge.fromPort !== undefined))
      list.sort((a, b) => Number(a.fromPort ?? 0) - Number(b.fromPort ?? 0));
  const routeWeights = new Map(
    [...outgoing].map(([id, list]) => {
      const eligible = list.filter((edge) => Number(edge.weight ?? 1) > 0);
      return [
        id,
        { eligible, sum: eligible.reduce((total, edge) => total + Number(edge.weight ?? 1), 0) },
      ];
    }),
  );
  const state = new Map(),
    streams = new Map();
  for (const node of model.nodes) {
    state.set(node.id, {
      id: node.id,
      type: node.type,
      label: node.label || node.id,
      queue: [],
      active: [],
      up: [],
      orbit: 0,
      pending: 0,
      used: 0,
      psJobs: [],
      psLast: 0,
      psToken: 0,
      customState: node.params?.initialState ?? node.params?.states?.[0]?.id ?? null,
      joins: new Map(),
      batches: new Map(),
      arrived: 0,
      completed: 0,
      rejected: 0,
      enteredService: 0,
      queued: 0,
      waitSum: 0,
      queueArea: 0,
      busyArea: 0,
      usedArea: 0,
      serviceSum: 0,
      blockedArea: 0,
      blockedReleases: 0,
      outages: 0,
    });
    streams.set(node.id, createRng(settings.seed, hash(node.id)));
  }
  const heap = new Heap(),
    events = [],
    series = [{ t: 0, system: 0, queue: 0, busy: 0 }],
    classes = new Map(),
    waits = [],
    sojourns = [],
    services = [];
  const MAX_PENDING = 100000;
  const MAX_TRACE = 3000,
    MAX_SERIES = 1000,
    MAX_SAMPLES = 10000,
    MAX_ACTIVE = 50000,
    MAX_HOPS = 1000;
  let order = 0,
    nextId = 0,
    time = 0,
    previous = 0,
    processedEvents = 0,
    inSystem = 0,
    areaSystem = 0,
    peakActive = 0;
  let cohortLost = 0;
  let arrivals = 0,
    completed = 0,
    lost = 0,
    totalArrivals = 0,
    totalCompleted = 0,
    totalLost = 0;
  let forked = 0,
    joined = 0,
    batched = 0,
    unbatched = 0,
    feedbacks = 0,
    retrials = 0,
    guardDrops = 0,
    timeouts = 0,
    serviceErrors = 0;
  let cycles = 0,
    cycleTimeSum = 0,
    missedDeadlines = 0;
  let waitSum = 0,
    waitSquares = 0,
    sojournSum = 0,
    sojournSquares = 0,
    serviceSum = 0,
    serviceSquares = 0,
    serviceCount = 0;
  const stateAreas = new Map();
  let traceTruncated = false,
    sameTimeEvents = 0,
    previousEventTime = -Infinity,
    stopReason = null;
  const warnings = [...validation.warnings];

  function schedule(when, kind, nodeId, job = null, extra = {}) {
    if (!Number.isFinite(when) || when < time - 1e-10)
      throw new Error(`Событие ${kind} имеет некорректное время.`);
    const rank = [
      'service-done',
      'ps-done',
      'delay-done',
      'resource-done',
      'repair',
      'schedule-change',
    ].includes(kind)
      ? 0
      : kind === 'arrive'
        ? 1
        : 2;
    if (when > settings.duration && when - settings.duration <= Number.EPSILON * settings.duration)
      when = settings.duration;
    if (when <= settings.duration) {
      if (heap.length >= MAX_PENDING)
        throw new RangeError(
          'Превышен лимит ожидающих событий (100 000). Уменьшите поток или начальное население.',
        );
      heap.push({ time: when, rank, order: order++, kind, nodeId, job, ...extra });
    }
  }
  function statClass(name) {
    let c = classes.get(name);
    if (!c) {
      c = { className: name, arrivals: 0, completed: 0, lost: 0, waitSum: 0, sojournSum: 0 };
      classes.set(name, c);
    }
    return c;
  }
  function busyCount(s) {
    let count = 0;
    for (const slot of s.active) if (slot) count++;
    return count;
  }
  function waitingCount(s) {
    let count = s.queue.length;
    for (const group of s.joins.values()) count += group.length;
    for (const group of s.batches.values()) count += group.length;
    return count;
  }
  function snapshot(kind, nodeId, job, extra = {}) {
    if (options.metricsOnly === true) return;
    if (events.length >= MAX_TRACE) {
      traceTruncated = true;
      return;
    }
    const s = state.get(nodeId);
    events.push({
      time,
      kind,
      nodeId,
      jobId: job?.id ?? null,
      className: job?.className ?? null,
      nodeState: s ? { queue: waitingCount(s), busy: busyCount(s), orbit: s.orbit, used: s.used } : null,
      system: inSystem,
      ...extra,
    });
  }
  function integrate(to) {
    const dt = Math.max(0, to - Math.max(previous, settings.warmup));
    if (dt) {
      areaSystem += inSystem * dt;
      stateAreas.set(inSystem, (stateAreas.get(inSystem) || 0) + dt);
      for (const s of state.values()) {
        s.queueArea += waitingCount(s) * dt;
        let busy = 0,
          blocked = 0;
        for (const slot of s.active)
          if (slot) {
            busy++;
            if (slot.blocked) blocked++;
          }
        s.busyArea += busy * dt;
        s.blockedArea += blocked * dt;
        s.usedArea += s.used * dt;
      }
    }
    previous = to;
  }
  function cumulativeQueue(t) {
    if (t <= settings.warmup) return null;
    let area = 0;
    for (const s of state.values()) area += s.queueArea;
    return area / (t - settings.warmup);
  }
  function capture() {
    if (options.metricsOnly === true) return;
    if (series.length >= MAX_SERIES) return;
    if (series.length > 10 && time - series.at(-1).t < settings.duration / 500) return;
    let queue = 0,
      busy = 0;
    for (const s of state.values()) {
      queue += waitingCount(s);
      busy += busyCount(s);
    }
    series.push({ t: time, system: inSystem, queue, busy, meanQueue: cumulativeQueue(time) });
  }
  const samplers = new Map();
  function duration(n) {
    if (!samplers.has(n.id)) samplers.set(n.id, prepareSampler(durationSpec(n.params)));
    return samplers.get(n.id)(streams.get(n.id));
  }
  function match(rule, job) {
    const actual =
      rule.field === 'className'
        ? job.className
        : rule.field === 'priority'
          ? job.priority
          : job.attributes[rule.field.slice('attribute.'.length)];
    switch (rule.op) {
      case 'eq':
        return actual === rule.value;
      case 'ne':
        return actual !== rule.value;
      case 'lt':
        return typeof actual === 'number' && typeof rule.value === 'number' && actual < rule.value;
      case 'lte':
        return typeof actual === 'number' && typeof rule.value === 'number' && actual <= rule.value;
      case 'gt':
        return typeof actual === 'number' && typeof rule.value === 'number' && actual > rule.value;
      case 'gte':
        return typeof actual === 'number' && typeof rule.value === 'number' && actual >= rule.value;
      default:
        return false;
    }
  }
  function setAttributes(job, attributes) {
    for (const [key, value] of Object.entries(attributes))
      if (
        key !== '__proto__' &&
        key !== 'constructor' &&
        key !== 'prototype' &&
        /^[\p{L}\p{N}_-]{1,40}$/u.test(key)
      )
        job.attributes[key] = copy(value);
  }
  function drop(n, job, reason) {
    if (!job || job.status === 'done') return;
    job.status = 'done';
    inSystem--;
    totalLost++;
    if (time >= settings.warmup) {
      lost++;
      if (job.createdAt >= settings.warmup) cohortLost++;
      state.get(n.id).rejected++;
      statClass(job.className).lost++;
    }
    snapshot('rejected', n.id, job, { reason });
  }
  function sink(n, job) {
    if (job.status === 'done') return;
    job.status = 'done';
    inSystem--;
    totalCompleted++;
    if (time >= settings.warmup) {
      completed++;
      state.get(n.id).completed++;
      const span = time - job.createdAt;
      sojournSum += span;
      sojournSquares += span * span;
      waitSum += job.wait;
      waitSquares += job.wait * job.wait;
      const c = statClass(job.className);
      c.completed++;
      c.sojournSum += span;
      c.waitSum += job.wait;
      if (job.deadline !== null && job.deadline !== undefined && time > job.deadline + 1e-10) {
        missedDeadlines++;
        c.missedDeadlines = (c.missedDeadlines ?? 0) + 1;
      }
      if (sojourns.length < MAX_SAMPLES) sojourns.push(span);
    }
    snapshot('sink', n.id, job);
  }
  function route(n, job, selected = null) {
    const all = outgoing.get(n.id) ?? [];
    const { eligible, sum } = routeWeights.get(n.id);
    let edge = selected ?? (all.length === 1 && Number(all[0].weight ?? 1) > 0 ? all[0] : null);
    if (!edge && n.type === 'router' && n.params?.policy === 'shortestQueue') {
      edge = eligible.reduce((best, item) => {
        const score = (x) => {
          const s = state.get(x.to);
          return waitingCount(s) + s.pending + busyCount(s);
        };
        return !best || score(item) < score(best) ? item : best;
      }, null);
    }
    if (!edge && all.length) {
      let cutoff = streams.get(n.id).uniform() * sum;
      for (const item of eligible) {
        cutoff -= Number(item.weight ?? 1);
        if (cutoff <= 0) {
          edge = item;
          break;
        }
      }
      edge ??= eligible.at(-1);
    }
    if (!edge) {
      drop(n, job, 'no-route');
      return;
    }
    job.hops++;
    if (job.hops > MAX_HOPS) {
      guardDrops++;
      drop(n, job, 'loop-guard');
      return;
    }
    if (byId.get(edge.to).type === 'source' && n.type !== 'source') {
      if (time >= settings.warmup) {
        cycles++;
        cycleTimeSum += time - (job.lastCycleAt ?? job.createdAt);
      }
      job.lastCycleAt = time;
      if (Number(byId.get(edge.to).params?.initialJobs) > 0) job.hops = 0;
      snapshot('cycle', n.id, job, { to: edge.to });
    }
    state.get(edge.to).pending++;
    snapshot('travel', n.id, job, { edgeId: edge.id, from: edge.from, to: edge.to });
    schedule(time, 'arrive', edge.to, job, { edgeId: edge.id });
  }
  function slots(n) {
    const p = n.params ?? {},
      base = number(p.servers, n.type === 'server' ? 1 : 2);
    if (p.adaptive && isObject(p.adaptive)) {
      const local = state.get(n.id),
        upstream = state.get(p.adaptive.queueNodeId);
      const observed =
        busyCount(local) +
        waitingCount(local) +
        local.pending +
        (upstream ? waitingCount(upstream) : 0) +
        1;
      const step = Math.max(1, number(p.adaptive.threshold, 1));
      return Math.max(
        0,
        Math.min(base, Math.max(number(p.adaptive.minServers, 1), Math.ceil(observed / step))),
      );
    }
    const segment = Array.isArray(p.schedule)
      ? p.schedule.find((x) => time >= Number(x.start) && time < Number(x.end))
      : null;
    return segment ? Math.max(0, Math.min(base, Number(segment.servers))) : base;
  }
  function freeSlot(n) {
    const s = state.get(n.id);
    for (let i = 0; i < slots(n); i++) if (s.up[i] !== false && !s.active[i]) return i;
    return -1;
  }
  function resourceAvailable(n) {
    const id = n.params?.resourceId;
    return !id || state.get(id).used < number(byId.get(id).params?.capacity, 1);
  }
  function canReceive(n) {
    const p = n.params ?? {},
      s = state.get(n.id);
    if (n.type === 'queue') return s.queue.length + s.pending < number(p.capacity, Infinity);
    if (n.type === 'server' || n.type === 'pool')
      return (
        (p.discipline === 'ps' ? s.psJobs.length : busyCount(s) + s.queue.length) + s.pending <
        slots(n) + number(p.queueCapacity, Infinity)
      );
    if (n.type === 'gate' && p.open === false)
      return s.queue.length + s.pending < number(p.capacity, Infinity);
    return true;
  }
  function chooseForward(n) {
    return (outgoing.get(n.id) ?? []).find(
      (edge) => Number(edge.weight ?? 1) > 0 && canReceive(byId.get(edge.to)),
    );
  }
  function service(n, job) {
    const s = state.get(n.id),
      slotIndex = freeSlot(n);
    if (slotIndex < 0 || !resourceAvailable(n)) return false;
    const resourceId = n.params?.resourceId;
    if (resourceId) state.get(resourceId).used++;
    const remaining = job.remaining?.[n.id] ?? duration(n);
    if (!(remaining >= 0 && Number.isFinite(remaining)))
      throw new Error(`${n.id}: недопустимое время обслуживания.`);
    delete job.remaining?.[n.id];
    const timeoutRemaining =
      number(n.params?.serviceTimeout, Infinity) - number(job.serviceSpent?.[n.id], 0);
    const actual = Math.max(0, Math.min(remaining, timeoutRemaining));
    const token = order++,
      entry = { job, token, started: time, remaining, actual, timeout: actual < remaining - 1e-10 };
    s.active[slotIndex] = entry;
    job.status = 'service';
    if (job.queuedAt !== undefined) {
      const wait = time - job.queuedAt;
      job.wait += wait;
      if (time >= settings.warmup) {
        s.waitSum += wait;
        if (waits.length < MAX_SAMPLES) waits.push(wait);
      }
      delete job.queuedAt;
    }
    if (time >= settings.warmup) s.enteredService++;
    snapshot('start', n.id, job, { slot: slotIndex, duration: actual });
    schedule(time + actual, 'service-done', n.id, job, { slot: slotIndex, token });
    return true;
  }
  function startQueued(n) {
    const s = state.get(n.id),
      p = n.params ?? {};
    while (s.queue.length && freeSlot(n) >= 0 && resourceAvailable(n)) {
      let index = 0;
      if (p.discipline === 'lifo') index = s.queue.length - 1;
      else if (p.discipline === 'priority') {
        for (let i = 1; i < s.queue.length; i++)
          if (s.queue[i].priority > s.queue[index].priority) index = i;
      } else if (p.discipline === 'siro')
        index = Math.floor(streams.get(n.id).uniform() * s.queue.length);
      else if (p.discipline === 'sjf' || p.discipline === 'srpt') {
        for (let i = 1; i < s.queue.length; i++)
          if (
            (s.queue[i].remaining?.[n.id] ?? Infinity) < (s.queue[index].remaining?.[n.id] ?? Infinity)
          )
            index = i;
      } else if (p.discipline === 'edf') {
        for (let i = 1; i < s.queue.length; i++)
          if ((s.queue[i].deadline ?? Infinity) < (s.queue[index].deadline ?? Infinity)) index = i;
      }
      service(n, s.queue.splice(index, 1)[0]);
    }
  }
  function enterServer(n, job) {
    const s = state.get(n.id),
      p = n.params ?? {};
    if (p.discipline === 'ps') {
      enterProcessorSharing(n, job);
      return;
    }
    if (['sjf', 'srpt'].includes(p.discipline) && job.remaining[n.id] === undefined)
      job.remaining[n.id] = duration(n);
    if (service(n, job)) return;
    if (
      number(p.balkThreshold, Infinity) <= s.queue.length ||
      (s.queue.length && number(p.balkProbability, 0) > streams.get(n.id).uniform())
    ) {
      drop(n, job, 'balking');
      return;
    }
    if (p.discipline === 'srpt') {
      const active = s.active[0],
        remaining = active ? Math.max(0, active.remaining - (time - active.started)) : Infinity;
      if (
        active &&
        job.remaining[n.id] < remaining - 1e-10 &&
        s.queue.length < number(p.queueCapacity, Infinity)
      ) {
        active.job.remaining[n.id] = remaining;
        active.job.serviceSpent ??= {};
        active.job.serviceSpent[n.id] =
          number(active.job.serviceSpent[n.id], 0) + Math.max(0, time - active.started);
        active.job.queuedAt = time;
        active.job.status = 'queue';
        s.queue.push(active.job);
        s.active[0] = null;
        s.queued++;
        snapshot('preempt', n.id, active.job, { by: job.id, remaining, mode: 'srpt' });
        service(n, job);
        return;
      }
    }
    if (p.preemptive && p.discipline === 'priority') {
      let candidate = -1;
      for (let i = 0; i < slots(n); i++)
        if (
          s.active[i] &&
          (candidate < 0 || s.active[i].job.priority < s.active[candidate].job.priority)
        )
          candidate = i;
      const current = candidate >= 0 ? s.active[candidate] : null;
      if (
        current &&
        job.priority > current.job.priority &&
        s.queue.length < number(p.queueCapacity, Infinity)
      ) {
        const remaining = Math.max(0, current.remaining - (time - current.started));
        current.job.serviceSpent ??= {};
        current.job.serviceSpent[n.id] =
          number(current.job.serviceSpent[n.id], 0) + Math.max(0, time - current.started);
        if (p.preemptMode === 'restart') current.job.remaining[n.id] = current.remaining;
        else if (p.preemptMode === 'resample') delete current.job.remaining[n.id];
        else current.job.remaining[n.id] = remaining;
        current.job.queuedAt = time;
        current.job.status = 'queue';
        s.queue.push(current.job);
        s.active[candidate] = null;
        if (p.resourceId) state.get(p.resourceId).used--;
        snapshot('preempt', n.id, current.job, {
          by: job.id,
          remaining,
          mode: p.preemptMode ?? 'resume',
        });
        service(n, job);
        return;
      }
    }
    if (s.queue.length >= number(p.queueCapacity, Infinity)) {
      if (number(p.retrialRate, 0) > 0 && s.orbit < number(p.orbitCapacity, 1000)) {
        s.orbit++;
        job.status = 'orbit';
        snapshot('orbit', n.id, job);
        schedule(
          time +
            sampleDistribution({ type: 'exponential', rate: Number(p.retrialRate) }, streams.get(n.id)),
          'retrial',
          n.id,
          job,
        );
      } else drop(n, job, 'capacity');
      return;
    }
    job.queuedAt = time;
    job.status = 'queue';
    s.queue.push(job);
    s.queued++;
    snapshot('queued', n.id, job, { length: s.queue.length });
    if (number(p.patienceRate, 0) > 0)
      schedule(
        time +
          sampleDistribution({ type: 'exponential', rate: Number(p.patienceRate) }, streams.get(n.id)),
        'abandon',
        n.id,
        job,
      );
  }
  function advanceProcessorSharing(s) {
    const elapsed = time - s.psLast;
    if (elapsed > 0 && s.psJobs.length)
      for (const entry of s.psJobs)
        entry.remaining = Math.max(0, entry.remaining - elapsed / s.psJobs.length);
    s.psLast = time;
  }
  function planProcessorSharing(n) {
    const s = state.get(n.id);
    s.psToken++;
    if (s.psJobs.length) {
      const minimum = Math.min(...s.psJobs.map((x) => x.remaining));
      schedule(time + minimum * s.psJobs.length, 'ps-done', n.id, null, { token: s.psToken });
    }
  }
  function enterProcessorSharing(n, job) {
    const s = state.get(n.id),
      p = n.params ?? {};
    if (s.psJobs.length >= 1 + number(p.queueCapacity, Infinity)) {
      drop(n, job, 'capacity');
      return;
    }
    advanceProcessorSharing(s);
    const demand = duration(n);
    if (!(demand >= 0 && Number.isFinite(demand)))
      throw new Error(`${n.id}: PS получила неверный объём работы.`);
    s.psJobs.push({ job, remaining: demand, demand, startedAt: time });
    s.active[0] = { job: s.psJobs[0].job };
    job.status = 'service';
    if (time >= settings.warmup) s.enteredService++;
    snapshot('start', n.id, job, { discipline: 'ps', demand, concurrent: s.psJobs.length });
    planProcessorSharing(n);
  }
  function discardControl(n, job) {
    const effect = job.attributes.effect;
    if (!effect) return false;
    const s = state.get(n.id);
    if (effect === 'negative') {
      const victim = s.queue.shift();
      if (victim) drop(n, victim, 'negative-arrival');
    } else if (effect === 'catastrophe')
      for (const victim of s.queue.splice(0)) drop(n, victim, 'catastrophe');
    else return false;
    drop(n, job, 'control-signal');
    return true;
  }
  function acquire(n, job) {
    const s = state.get(n.id),
      p = n.params ?? {};
    s.used++;
    job.status = 'resource';
    snapshot('acquire', n.id, job);
    const span = p.holdTime !== undefined ? Number(p.holdTime) : p.distribution ? duration(n) : 0;
    if (!(span >= 0 && Number.isFinite(span)))
      throw new Error(`${n.id}: holdTime должно быть неотрицательным.`);
    schedule(time + span, 'resource-done', n.id, job);
  }
  function arrive(n, job) {
    const s = state.get(n.id),
      p = n.params ?? {};
    s.pending = Math.max(0, s.pending - 1);
    if (job.status === 'done') return;
    job.status = 'active';
    if (time >= settings.warmup) s.arrived++;
    snapshot('arrive', n.id, job);
    if (['queue', 'server', 'pool'].includes(n.type) && discardControl(n, job)) return;
    switch (n.type) {
      case 'source':
        route(n, job);
        break; // closes a finite-source network without creating another job
      case 'sink':
        sink(n, job);
        break;
      case 'queue': {
        if (number(p.capacity, Infinity) === 0) {
          const next = chooseForward(n);
          if (next) route(n, job, next);
          else drop(n, job, 'capacity');
          break;
        }
        if (s.queue.length >= number(p.capacity, Infinity)) {
          drop(n, job, 'capacity');
          break;
        }
        s.queue.push(job);
        s.queued++;
        job.queuedAt = time;
        job.status = 'queue';
        snapshot('queued', n.id, job, { length: s.queue.length });
        if (number(p.patienceRate, 0) > 0)
          schedule(
            time +
              sampleDistribution(
                { type: 'exponential', rate: Number(p.patienceRate) },
                streams.get(n.id),
              ),
            'abandon',
            n.id,
            job,
          );
        break;
      }
      case 'server':
      case 'pool':
        enterServer(n, job);
        break;
      case 'router': {
        const rule = p.rules?.find((r) => match(r, job));
        const edge = rule?.to ? outgoing.get(n.id).find((e) => e.to === rule.to) : null;
        snapshot('route-decision', n.id, job, { rule: rule?.field ?? null, to: edge?.to ?? null });
        route(n, job, edge);
        break;
      }
      case 'delay': {
        const span = p.duration !== undefined ? Number(p.duration) : duration(n);
        if (!(span >= 0 && Number.isFinite(span)))
          throw new Error(`${n.id}: время задержки недопустимо.`);
        job.status = 'delay';
        snapshot('delay', n.id, job, { duration: span });
        schedule(time + span, 'delay-done', n.id, job);
        break;
      }
      case 'gate': {
        if (
          p.open !== false ||
          (Array.isArray(p.schedule) &&
            p.schedule.some((x) => time >= Number(x.start) && time < Number(x.end)))
        )
          route(n, job);
        else if (s.queue.length < number(p.capacity, Infinity)) {
          s.queue.push(job);
          s.queued++;
          job.queuedAt = time;
          job.status = 'queue';
          snapshot('gate-wait', n.id, job);
        } else drop(n, job, 'closed-gate');
        break;
      }
      case 'resource': {
        if (s.used < number(p.capacity, 1)) acquire(n, job);
        else if (s.queue.length < number(p.queueCapacity, Infinity)) {
          s.queue.push(job);
          s.queued++;
          job.queuedAt = time;
          job.status = 'queue';
          snapshot('resource-wait', n.id, job);
        } else drop(n, job, 'resource-capacity');
        break;
      }
      case 'monitor':
        snapshot('monitor', n.id, job, { attributes: copy(job.attributes) });
        route(n, job);
        break;
      case 'transformer': {
        if (p.setClass !== undefined) job.className = String(p.setClass);
        if (p.setPriority !== undefined) job.priority = Number(p.setPriority);
        if (isObject(p.setAttributes)) setAttributes(job, p.setAttributes);
        snapshot('transform', n.id, job);
        route(n, job);
        break;
      }
      case 'custom': {
        const current = p.states.find((x) => x.id === s.customState);
        const transition = current?.transitions?.find((r) => match(r, job));
        if (transition) {
          if (transition.toState) s.customState = transition.toState;
          if (isObject(transition.setAttributes)) setAttributes(job, transition.setAttributes);
        }
        snapshot('custom', n.id, job, { state: s.customState, transition: transition?.toState ?? null });
        const edge = transition?.routeTo
          ? outgoing.get(n.id).find((e) => e.to === transition.routeTo)
          : null;
        route(n, job, edge);
        break;
      }
      case 'feedback': {
        const out = outgoing.get(n.id);
        if (out.length < 2) {
          route(n, job);
          break;
        }
        const repeat = streams.get(n.id).uniform() < number(p.probability, 0.2);
        if (repeat) feedbacks++;
        snapshot('feedback', n.id, job, { repeat });
        route(n, job, out[repeat ? 0 : 1]); // first edge is retry, second is completion
        break;
      }
      case 'fork': {
        const out = outgoing.get(n.id);
        if (!out.length) {
          drop(n, job, 'no-route');
          break;
        }
        const groupId = `${n.id}:${job.id}:${order++}`;
        for (let i = 0; i < out.length; i++) {
          const child =
            i === 0
              ? job
              : {
                  ...job,
                  id: ++nextId,
                  attributes: { ...job.attributes },
                  remaining: { ...job.remaining },
                  status: 'active',
                };
          if (i) {
            inSystem++;
            forked++;
            peakActive = Math.max(peakActive, inSystem);
          }
          child.groupId = groupId;
          child.attributes.branch = i;
          snapshot('fork', n.id, child, { branch: i, groupId });
          route(n, child, out[i]);
        }
        break;
      }
      case 'join': {
        const group = job.groupId ?? `root:${job.root}`,
          bucket = s.joins.get(group) ?? [];
        bucket.push(job);
        s.joins.set(group, bucket);
        job.status = 'join';
        snapshot('join-wait', n.id, job, { count: bucket.length });
        if (bucket.length >= number(p.expected, 2)) {
          s.joins.delete(group);
          const primary = bucket[0];
          for (const extra of bucket.slice(1)) {
            extra.status = 'done';
            inSystem--;
            joined++;
          }
          primary.status = 'active';
          snapshot('joined', n.id, primary, { count: bucket.length });
          route(n, primary);
        }
        break;
      }
      case 'batch': {
        const key = p.byClass ? job.className : 'all',
          bucket = s.batches.get(key) ?? [];
        bucket.push(job);
        s.batches.set(key, bucket);
        job.status = 'batch';
        snapshot('batch-wait', n.id, job, { count: bucket.length });
        const size = number(p.size, 2);
        if (bucket.length >= size) {
          const parts = bucket.splice(0, size),
            primary = parts[0];
          primary.batchMembers = parts.map((x) => ({
            id: x.id,
            root: x.root,
            createdAt: x.createdAt,
            className: x.className,
            priority: x.priority,
            attributes: copy(x.attributes),
            sourceId: x.sourceId,
            wait: x.wait,
          }));
          for (const extra of parts.slice(1)) {
            extra.status = 'done';
            inSystem--;
            batched++;
          }
          primary.status = 'active';
          snapshot('batched', n.id, primary, { count: size });
          route(n, primary);
        }
        break;
      }
      case 'unbatch': {
        const members = job.batchMembers;
        if (!members || members.length < 2) {
          route(n, job);
          break;
        }
        job.batchMembers = null;
        for (const [index, member] of members.entries()) {
          const child =
            index === 0
              ? job
              : {
                  ...member,
                  id: ++nextId,
                  status: 'active',
                  hops: job.hops,
                  remaining: {},
                  groupId: job.groupId,
                };
          if (index) {
            inSystem++;
            unbatched++;
            peakActive = Math.max(peakActive, inSystem);
          }
          snapshot('unbatch', n.id, child, { index });
          route(n, child);
        }
        break;
      }
      default:
        throw new Error(`${n.id}: неподдерживаемый тип.`);
    }
  }
  function pump() {
    for (const n of model.nodes) {
      const s = state.get(n.id),
        p = n.params ?? {};
      if (n.type === 'queue') {
        let count = 0;
        while (s.queue.length && count++ < 100) {
          const edge = chooseForward(n);
          if (!edge) break;
          let index = 0;
          if (p.discipline === 'lifo') index = s.queue.length - 1;
          else if (p.discipline === 'siro')
            index = Math.floor(streams.get(n.id).uniform() * s.queue.length);
          else if (p.discipline === 'priority') {
            for (let i = 1; i < s.queue.length; i++)
              if (s.queue[i].priority > s.queue[index].priority) index = i;
          } else if (p.discipline === 'edf') {
            for (let i = 1; i < s.queue.length; i++)
              if ((s.queue[i].deadline ?? Infinity) < (s.queue[index].deadline ?? Infinity)) index = i;
          }
          const job = s.queue.splice(index, 1)[0],
            wait = time - job.queuedAt;
          job.wait += wait;
          if (time >= settings.warmup) {
            s.waitSum += wait;
            s.completed++;
            if (waits.length < MAX_SAMPLES) waits.push(wait);
          }
          delete job.queuedAt;
          snapshot('dequeue', n.id, job);
          route(n, job, edge);
        }
      } else if (n.type === 'server' || n.type === 'pool') {
        for (let i = 0; i < s.active.length; i++) {
          const slot = s.active[i];
          if (!slot?.blocked) continue;
          const edge = chooseForward(n);
          if (!edge) break;
          s.active[i] = null;
          if (p.resourceId) state.get(p.resourceId).used--;
          s.blockedReleases++;
          slot.job.serviceSpent && delete slot.job.serviceSpent[n.id];
          snapshot('unblocked', n.id, slot.job, { slot: i });
          route(n, slot.job, edge);
        }
        startQueued(n);
      } else if (n.type === 'resource') {
        let count = 0;
        while (s.queue.length && s.used < number(p.capacity, 1) && count++ < 100) {
          const job = s.queue.shift(),
            wait = time - job.queuedAt;
          job.wait += wait;
          delete job.queuedAt;
          if (time >= settings.warmup) s.waitSum += wait;
          acquire(n, job);
        }
      } else if (
        n.type === 'gate' &&
        (p.open !== false ||
          (Array.isArray(p.schedule) &&
            p.schedule.some((x) => time >= Number(x.start) && time < Number(x.end))))
      ) {
        for (const job of s.queue.splice(0, 100)) {
          job.wait += time - job.queuedAt;
          delete job.queuedAt;
          route(n, job);
        }
      }
    }
  }
  const generated = new Map();
  for (const n of model.nodes) {
    const p = n.params ?? {};
    if (n.type === 'source') {
      if (p.initialJobs !== undefined) {
        const quantity = Number(p.initialJobs);
        if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50000)
          throw new RangeError(`${n.id}: initialJobs должен быть целым 0…50000.`);
        if (heap.length + quantity > MAX_PENDING)
          throw new RangeError('Слишком много начальных заявок для одной сети.');
        for (let i = 0; i < quantity; i++) schedule(0, 'source', n.id);
      } else if (p.flow) {
        const limit = Math.min(settings.maxEvents, number(p.limit, settings.maxEvents));
        if (limit > 0) {
          const room = MAX_PENDING - heap.length;
          const times = sampleArrivalTimes(
            p.flow,
            streams.get(n.id),
            settings.duration,
            Math.min(limit, room + 1),
          );
          if (times.length > room)
            throw new RangeError(
              'Поток превышает лимит ожидающих событий. Уменьшите горизонт или интенсивность.',
            );
          for (const at of times) schedule(at, 'source', n.id);
        }
      } else if (number(p.limit, Infinity) > 0) schedule(number(p.startAt, 0), 'source', n.id);
    }
    if (n.type === 'server' || n.type === 'pool') {
      const s = state.get(n.id),
        count = number(p.servers, n.type === 'server' ? 1 : 2);
      for (let i = 0; i < count; i++) {
        s.up[i] = true;
        s.active[i] = null;
        if (number(p.breakdownRate, 0) > 0)
          schedule(
            sampleDistribution(
              { type: 'exponential', rate: Number(p.breakdownRate) },
              streams.get(n.id),
            ),
            'breakdown',
            n.id,
            null,
            { slot: i },
          );
      }
      if (Array.isArray(p.schedule))
        for (const segment of p.schedule)
          for (const at of [segment.start, segment.end])
            if (Number.isFinite(Number(at)) && Number(at) >= 0)
              schedule(Number(at), 'schedule-change', n.id);
    }
    if (n.type === 'gate' && Array.isArray(p.schedule))
      for (const segment of p.schedule)
        for (const at of [segment.start, segment.end])
          if (Number.isFinite(Number(at)) && Number(at) >= 0)
            schedule(Number(at), 'schedule-change', n.id);
  }

  while (heap.length && processedEvents < settings.maxEvents) {
    const ev = heap.pop();
    if (ev.time > settings.duration) break;
    time = ev.time;
    integrate(time);
    processedEvents++;
    sameTimeEvents = Math.abs(time - previousEventTime) <= 1e-10 ? sameTimeEvents + 1 : 0;
    previousEventTime = time;
    if (sameTimeEvents > 2000) {
      stopReason = 'Нулевой цикл: более 2000 событий в один момент модельного времени.';
      break;
    }
    const n = byId.get(ev.nodeId),
      s = state.get(n.id),
      p = n.params ?? {},
      job = ev.job;
    switch (ev.kind) {
      case 'source': {
        const count = generated.get(n.id) ?? 0;
        if (count >= number(p.limit, Infinity)) break;
        generated.set(n.id, count + 1);
        const name = String(p.className ?? (p.effect ? 'управляющий' : 'основной'));
        const item = {
          id: ++nextId,
          root: nextId,
          createdAt: time,
          deadline: p.deadline === undefined ? null : time + Number(p.deadline),
          className: name,
          priority: number(p.priority, 0),
          attributes: isObject(p.attributes) ? copy(p.attributes) : {},
          sourceId: n.id,
          status: 'active',
          hops: 0,
          wait: 0,
          remaining: {},
        };
        if (p.effect) item.attributes.effect = p.effect;
        inSystem++;
        peakActive = Math.max(peakActive, inSystem);
        totalArrivals++;
        if (time >= settings.warmup) {
          arrivals++;
          statClass(name).arrivals++;
          s.completed++;
        }
        snapshot('source', n.id, item);
        route(n, item);
        if (p.initialJobs === undefined && !p.flow && count + 1 < number(p.limit, Infinity)) {
          const span = p.interval !== undefined ? Number(p.interval) : duration(n);
          if (!(span > 0 && Number.isFinite(span)))
            throw new Error(`${n.id}: интервалы Source должны быть положительными.`);
          schedule(time + span, 'source', n.id);
        }
        break;
      }
      case 'arrive':
        arrive(n, job);
        break;
      case 'service-done': {
        const slot = s.active[ev.slot];
        if (!slot || slot.token !== ev.token || slot.blocked) break;
        if (time >= settings.warmup) {
          s.completed++;
          const span = time - slot.started + number(job.serviceSpent?.[n.id], 0);
          s.serviceSum += span;
          serviceSum += span;
          serviceSquares += span * span;
          serviceCount++;
          if (services.length < MAX_SAMPLES) services.push(span);
        }
        const failed =
          !slot.timeout &&
          number(p.errorProbability, 0) > 0 &&
          streams.get(n.id).uniform() < Number(p.errorProbability);
        if (!slot.timeout && !failed && p.blockingAfterService && !chooseForward(n)) {
          slot.blocked = true;
          job.status = 'blocked';
          snapshot('blocked-after-service', n.id, job, { slot: ev.slot });
          break;
        }
        s.active[ev.slot] = null;
        if (p.resourceId) state.get(p.resourceId).used--;
        if (slot.timeout) {
          timeouts++;
          snapshot('timeout', n.id, job, { slot: ev.slot });
          drop(n, job, 'service-timeout');
        } else if (failed) {
          serviceErrors++;
          job.queuedAt = time;
          job.status = 'queue';
          job.serviceSpent ??= {};
          job.serviceSpent[n.id] = 0;
          s.queue.push(job);
          snapshot('service-error', n.id, job, { slot: ev.slot });
        } else {
          job.serviceSpent && delete job.serviceSpent[n.id];
          snapshot('service-done', n.id, job, { slot: ev.slot });
          route(n, job, p.blockingAfterService ? chooseForward(n) : null);
        }
        startQueued(n);
        break;
      }
      case 'ps-done': {
        if (ev.token !== s.psToken || !s.psJobs.length) break;
        advanceProcessorSharing(s);
        let index = 0;
        for (let i = 1; i < s.psJobs.length; i++)
          if (s.psJobs[i].remaining < s.psJobs[index].remaining - 1e-10) index = i;
        const done = s.psJobs.splice(index, 1)[0];
        s.active[0] = s.psJobs.length ? { job: s.psJobs[0].job } : null;
        if (time >= settings.warmup) {
          const spent = done.demand;
          s.completed++;
          s.serviceSum += spent;
          serviceSum += spent;
          serviceSquares += spent * spent;
          serviceCount++;
          if (services.length < MAX_SAMPLES) services.push(spent);
        }
        snapshot('service-done', n.id, done.job, { discipline: 'ps', concurrent: s.psJobs.length });
        route(n, done.job);
        planProcessorSharing(n);
        break;
      }
      case 'delay-done':
        if (time >= settings.warmup) s.completed++;
        snapshot('delay-done', n.id, job);
        route(n, job);
        break;
      case 'resource-done':
        s.used = Math.max(0, s.used - 1);
        if (time >= settings.warmup) s.completed++;
        snapshot('release', n.id, job);
        route(n, job);
        break;
      case 'abandon':
        if (job.status === 'queue') {
          const i = s.queue.indexOf(job);
          if (i >= 0) {
            s.queue.splice(i, 1);
            drop(n, job, 'abandoned');
          }
        }
        break;
      case 'retrial':
        s.orbit = Math.max(0, s.orbit - 1);
        if (job.status !== 'done') {
          retrials++;
          snapshot('retrial', n.id, job);
          enterServer(n, job);
        }
        break;
      case 'breakdown': {
        if (s.up[ev.slot] === false) break;
        s.up[ev.slot] = false;
        s.outages++;
        const slot = s.active[ev.slot];
        if (slot) {
          const remaining = Math.max(0, slot.remaining - (time - slot.started));
          slot.job.remaining[n.id] = remaining;
          slot.job.serviceSpent ??= {};
          slot.job.serviceSpent[n.id] = number(slot.job.serviceSpent[n.id], 0) + (time - slot.started);
          slot.job.queuedAt = time;
          slot.job.status = 'queue';
          s.queue.unshift(slot.job);
          s.active[ev.slot] = null;
          if (p.resourceId) state.get(p.resourceId).used--;
          snapshot('interrupted', n.id, slot.job, { slot: ev.slot, remaining });
        }
        snapshot('breakdown', n.id, null, { slot: ev.slot });
        if (number(p.repairRate, 0) > 0)
          schedule(
            time +
              sampleDistribution({ type: 'exponential', rate: Number(p.repairRate) }, streams.get(n.id)),
            'repair',
            n.id,
            null,
            { slot: ev.slot },
          );
        break;
      }
      case 'repair': {
        s.up[ev.slot] = true;
        snapshot('repair', n.id, null, { slot: ev.slot });
        if (number(p.breakdownRate, 0) > 0)
          schedule(
            time +
              sampleDistribution(
                { type: 'exponential', rate: Number(p.breakdownRate) },
                streams.get(n.id),
              ),
            'breakdown',
            n.id,
            null,
            { slot: ev.slot },
          );
        startQueued(n);
        break;
      }
      case 'schedule-change':
        snapshot('schedule', n.id, null);
        break;
    }
    pump();
    capture();
    if (inSystem > MAX_ACTIVE) {
      stopReason = 'Достигнут защитный предел 50 000 активных заявок.';
      break;
    }
  }
  if (!stopReason && processedEvents >= settings.maxEvents && heap.length)
    stopReason = 'Достигнут лимит событий.';
  const observedDuration = stopReason ? time : settings.duration;
  integrate(observedDuration);
  let queue = 0,
    busy = 0;
  for (const s of state.values()) {
    queue += waitingCount(s);
    busy += busyCount(s);
  }
  series.push({
    t: observedDuration,
    system: inSystem,
    queue,
    busy,
    meanQueue: cumulativeQueue(observedDuration),
  });
  if (stopReason)
    warnings.push(`${stopReason} Результаты относятся к фактически рассчитанному интервалу.`);
  if ([...state.values()].some((s) => s.active.some((x) => x?.blocked)))
    warnings.push(
      'К концу моделирования есть каналы, заблокированные после обслуживания; проверьте ёмкость downstream-буферов.',
    );
  if (inSystem > 0)
    warnings.push(
      'Остались незавершённые заявки. Оценки времени пребывания используют завершённые наблюдения.',
    );
  if (traceTruncated)
    warnings.push('Журнал содержит первые 3000 событий; статистика учитывает весь рассчитанный период.');
  const span = Math.max(1e-10, observedDuration - settings.warmup);
  const nodeResults = {};
  for (const [id, s] of state) {
    const n = byId.get(id),
      servers = number(n.params?.servers, n.type === 'server' ? 1 : 2);
    const waiting = waitingCount(s);
    nodeResults[id] = {
      id,
      type: s.type,
      label: s.label,
      arrived: s.arrived,
      completed: s.completed,
      rejected: s.rejected,
      queued: s.queued,
      enteredService: s.enteredService,
      meanQueue: s.queueArea / span,
      meanBusy: s.busyArea / span,
      utilization:
        n.type === 'server' || n.type === 'pool'
          ? s.busyArea / (span * servers)
          : n.type === 'resource'
            ? s.usedArea / (span * number(n.params?.capacity, 1))
            : null,
      meanWait: s.enteredService || s.completed ? s.waitSum / (s.enteredService || s.completed) : 0,
      queue: s.queue.length,
      busy: busyCount(s),
      orbit: s.orbit,
      used: s.used,
      outages: s.outages,
      blockedFraction: ['server', 'pool'].includes(n.type) ? s.blockedArea / (span * servers) : null,
      blockedReleases: s.blockedReleases,
      pending: waiting + busyCount(s) + s.orbit,
    };
  }
  const classResults = {};
  for (const [name, c] of classes)
    classResults[name] = {
      ...c,
      meanWait: c.completed ? c.waitSum / c.completed : 0,
      meanSojourn: c.completed ? c.sojournSum / c.completed : 0,
    };
  const lossProbability =
    arrivals &&
    !forked &&
    !joined &&
    !batched &&
    !unbatched &&
    !model.nodes.some((n) => ['negative', 'catastrophe'].includes(n.params?.effect))
      ? cohortLost / arrivals
      : null;
  const metrics = {
    arrivals,
    completed,
    lost,
    cohortLost,
    totalArrivals,
    totalCompleted,
    totalLost,
    forked,
    joined,
    batched,
    unbatched,
    feedbacks,
    retrials,
    guardDrops,
    timeouts,
    serviceErrors,
    missedDeadlines,
    deadlineMissRate: completed ? missedDeadlines / completed : null,
    cycles,
    cycleThroughput: cycles / span,
    meanCycleTime: cycles ? cycleTimeSum / cycles : 0,
    active: inSystem,
    peakActive,
    processedEvents,
    observedDuration,
    warmup: settings.warmup,
    meanSystem: areaSystem / span,
    meanQueue: Object.values(nodeResults).reduce((a, x) => a + x.meanQueue, 0),
    meanWait: completed ? waitSum / completed : 0,
    meanSojourn: completed ? sojournSum / completed : 0,
    meanService: serviceCount ? serviceSum / serviceCount : 0,
    varianceWait: completed ? Math.max(0, waitSquares / completed - (waitSum / completed) ** 2) : 0,
    varianceSojourn: completed
      ? Math.max(0, sojournSquares / completed - (sojournSum / completed) ** 2)
      : 0,
    varianceService: serviceCount
      ? Math.max(0, serviceSquares / serviceCount - (serviceSum / serviceCount) ** 2)
      : 0,
    throughput: (model.nodes.some((n) => n.type === 'sink') ? completed : cycles) / span,
    lossProbability,
    rejectionProbability: lossProbability,
  };
  metrics.balance =
    totalArrivals + forked + unbatched - joined - batched - totalCompleted - totalLost - inSystem;
  if (settings.warmup > 0 && lossProbability !== null)
    warnings.push(
      'Доля потерь рассчитана среди заявок, поступивших после прогрева; незавершённые к концу наблюдения ещё могут быть потеряны.',
    );
  if (metrics.balance !== 0) warnings.push(`Нарушен баланс заявок: ${metrics.balance}.`);
  const distribution = [...stateAreas]
    .sort((a, b) => a[0] - b[0])
    .map(([state, area]) => ({ state, probability: area / span }));
  return {
    model,
    settings,
    metrics,
    nodes: nodeResults,
    classes: classResults,
    series,
    distribution,
    events,
    samples: {
      waits,
      sojourns,
      services,
      truncated: completed > MAX_SAMPLES || serviceCount > MAX_SAMPLES,
    },
    warnings,
  };
}
