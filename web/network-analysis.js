import { durationSpec, validateDistribution } from './random.js';
/** Exact stationary results only where stated assumptions hold. No guessed network formula. */
import { theory as singleStationTheory } from './engine.js';
const positive = (v, name) => {
  v = Number(v);
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${name}: ожидается положительное число`);
  return v;
};
const nonnegative = (v, name) => {
  v = Number(v);
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name}: ожидается неотрицательное число`);
  return v;
};
/** Pollaczek–Khinchine for stable Poisson arrival, independent service, single FIFO server. */
export function analyzeMG1({ arrivalRate, serviceMean, serviceSecondMoment, serviceVariance } = {}) {
  const lambda = nonnegative(arrivalRate, 'λ'),
    m = positive(serviceMean, 'E[S]');
  const m2 =
    serviceSecondMoment != null
      ? nonnegative(serviceSecondMoment, 'E[S²]')
      : serviceVariance != null
        ? nonnegative(serviceVariance, 'Var[S]') + m * m
        : null;
  if (m2 === null) throw new RangeError('Требуется E[S²] или Var[S]');
  if (m2 + 1e-12 < m * m) throw new RangeError('E[S²] не может быть меньше E[S]²');
  const rho = lambda * m;
  if (rho >= 1)
    return {
      model: 'M/G/1',
      stable: false,
      assumptions: [
        'Пуассоновский входящий поток; FIFO; независимые одинаково распределённые обслуживания; ρ < 1 требуется для стационарности.',
      ],
      metrics: null,
    };
  const Wq = (lambda * m2) / (2 * (1 - rho)),
    W = Wq + m,
    Lq = lambda * Wq,
    L = lambda * W;
  return {
    model: 'M/G/1',
    stable: true,
    assumptions: [
      'Пуассоновский входящий поток; один FIFO канал; i.i.d. обслуживание с конечным вторым моментом; бесконечная очередь.',
    ],
    metrics: {
      utilization: rho,
      meanWait: Wq,
      meanSojourn: W,
      meanQueue: Lq,
      meanSystem: L,
      throughput: lambda,
      idleProbability: 1 - rho,
    },
    formulas: ['Wq=λE[S²]/(2(1−ρ))', 'ρ=λE[S]', 'Lq=λWq'],
  };
}
/** Open Jackson network of M/M/c FIFO stations with infinite queues. */
export function analyzeJackson({ externalRates, routing, serviceRates, serverCounts } = {}) {
  if (!Array.isArray(externalRates) || !externalRates.length || externalRates.length > 50)
    throw new RangeError('Число узлов: 1…50');
  const n = externalRates.length;
  if (
    !Array.isArray(routing) ||
    routing.length !== n ||
    !Array.isArray(serviceRates) ||
    serviceRates.length !== n
  )
    throw new RangeError('Размерности матриц не совпадают');
  const e = externalRates.map((v) => nonnegative(v, 'внешняя интенсивность')),
    mu = serviceRates.map((v) => positive(v, 'μ'));
  const counts = (serverCounts ?? Array(n).fill(1)).map((v) => {
    v = Number(v);
    if (!Number.isInteger(v) || v < 1 || v > 100) throw new RangeError('Число каналов: 1…100');
    return v;
  });
  if (counts.length !== n) throw new RangeError('Размерность serverCounts не совпадает');
  const P = routing.map((row) => {
    if (!Array.isArray(row) || row.length !== n) throw new RangeError('Неверная матрица маршрутов');
    const r = row.map((x) => nonnegative(x, 'p'));
    if (r.reduce((a, b) => a + b, 0) > 1 + 1e-12)
      throw new RangeError('Сумма вероятностей выхода из узла > 1');
    return r;
  });
  // Solve (I − Pᵀ)λ = e with partial pivoting. The iteration count of a
  // fixed-point solver grows without bound as the return probability approaches 1.
  const matrix = P.map((_, i) => [...P.map((row, j) => Number(i === j) - row[i]), e[i]]);
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(matrix[i][k]) > Math.abs(matrix[pivot][k])) pivot = i;
    if (Math.abs(matrix[pivot][k]) <= Number.EPSILON * n)
      throw new RangeError(
        'Замкнутый класс или вырожденная матрица маршрутов. Проверьте пути к выходу.',
      );
    [matrix[k], matrix[pivot]] = [matrix[pivot], matrix[k]];
    for (let i = k + 1; i < n; i++) {
      const factor = matrix[i][k] / matrix[k][k];
      if (!factor) continue;
      for (let j = k + 1; j <= n; j++) matrix[i][j] -= factor * matrix[k][j];
    }
  }
  const rates = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = matrix[i][n];
    for (let j = i + 1; j < n; j++) v -= matrix[i][j] * rates[j];
    rates[i] = v / matrix[i][i];
  }
  for (let i = 0; i < n; i++) {
    const incoming = P.reduce((sum, row, j) => sum + rates[j] * row[i], e[i]);
    if (
      !Number.isFinite(rates[i]) ||
      rates[i] < 0 ||
      Math.abs(incoming - rates[i]) > 1e-10 * Math.max(incoming, rates[i], Number.MIN_VALUE)
    )
      throw new RangeError('Не удалось подтвердить баланс потоков сети.');
  }
  const unstable = rates.some((l, i) => l >= counts[i] * mu[i]);
  if (unstable)
    return {
      model: 'Открытая сеть Джексона (M/M/c)',
      stable: false,
      trafficRates: rates,
      assumptions: ['Для стационарности каждого узла требуется λᵢ<cᵢμᵢ.'],
      metrics: null,
    };
  const stations = rates.map((l, i) => {
    if (l === 0)
      return {
        index: i,
        arrivalRate: 0,
        serviceRate: mu[i],
        servers: counts[i],
        utilization: 0,
        meanSystem: 0,
        meanQueue: 0,
        meanSojourn: 0,
        meanWait: 0,
        idleProbability: 1,
      };
    const m = singleStationTheory({
      arrivalRate: l,
      serviceRate: mu[i],
      servers: counts[i],
      queueCapacity: null,
    }).metrics;
    return {
      index: i,
      arrivalRate: l,
      serviceRate: mu[i],
      servers: counts[i],
      utilization: m.utilization,
      meanSystem: m.meanSystem,
      meanQueue: m.meanQueue,
      meanSojourn: m.meanSojourn,
      meanWait: m.meanWait,
      idleProbability: m.idleProbability,
    };
  });
  const external = e.reduce((a, b) => a + b, 0),
    L = stations.reduce((a, b) => a + b.meanSystem, 0),
    Lq = stations.reduce((a, b) => a + b.meanQueue, 0);
  return {
    model: 'Открытая сеть Джексона (M/M/c)',
    stable: true,
    trafficRates: rates,
    stations,
    assumptions: [
      'Открытая сеть; независимые внешние пуассоновские потоки; M/M/c FIFO на каждом узле; фиксированная маршрутизация; бесконечные очереди.',
    ],
    metrics: {
      meanSystem: L,
      meanQueue: Lq,
      meanSojourn: external ? L / external : 0,
      meanWait: external ? Lq / external : 0,
      throughput: external,
    },
  };
}
/** Single-class exact MVA for closed exponential FCFS M/M/1 and infinite-server delay centers. */
export function analyzeClosedMVA({ population, stations } = {}) {
  const N = Number(population);
  if (!Number.isInteger(N) || N < 1 || N > 10000) throw new RangeError('N: целое 1…10000');
  if (!Array.isArray(stations) || !stations.length || stations.length > 50)
    throw new RangeError('Станций: 1…50');
  const p = stations.map((s) => ({
    visitRatio: nonnegative(s.visitRatio ?? 1, 'V'),
    serviceTime: positive(s.serviceTime, 'S'),
    servers: s.servers ?? 1,
  }));
  for (const s of p)
    if (s.servers !== 1 && s.servers !== 'infinite')
      throw new RangeError('MVA поддерживает только M/M/1 или infinite-server');
  let Q = p.map(() => 0),
    X = 0,
    R = [];
  for (let n = 1; n <= N; n++) {
    R = p.map((s, i) => (s.servers === 'infinite' ? s.serviceTime : s.serviceTime * (1 + Q[i])));
    const cycle = R.reduce((a, r, i) => a + p[i].visitRatio * r, 0);
    X = n / cycle;
    Q = R.map((r, i) => X * p[i].visitRatio * r);
  }
  const stationResults = p.map((s, i) => ({
    index: i,
    meanSystem: Q[i],
    meanSojourn: R[i],
    throughput: X * s.visitRatio,
    visitRatio: s.visitRatio,
    utilization: s.servers === 'infinite' ? null : X * s.visitRatio * s.serviceTime,
  }));
  return {
    model: 'Замкнутая сеть: Mean Value Analysis',
    stable: true,
    stations: stationResults,
    assumptions: [
      'Один класс заявок; замкнутая сеть с N заявками; экспоненциальные FIFO M/M/1 узлы и/или центры задержки с бесконечными каналами; фиксированные коэффициенты визитов.',
    ],
    metrics: {
      population: N,
      throughput: X,
      meanSystem: Q.reduce((a, b) => a + b, 0),
      meanCycleTime: N / X,
    },
  };
}
const unsupported = (reason) => ({ supported: false, reason, metrics: null });
const distType = (d) => (typeof d === 'string' ? d : (d?.type ?? 'exponential'));
const effectiveRate = (p) =>
  positive(
    p?.distribution?.rate ??
      (p?.distribution?.mean ? 1 / p.distribution.mean : undefined) ??
      p?.rate ??
      p?.serviceRate ??
      1,
    'μ',
  );
function serviceMoments(distribution, rate) {
  const d = durationSpec({ distribution, rate });
  try {
    validateDistribution(d);
  } catch {
    return null;
  }
  for (const key of ['mean', 'min', 'max', 'mode', 'shape', 'scale', 'mu', 'sigma', 'rate', 'value'])
    if (d[key] != null) d[key] = Number(d[key]);
  const type = d.type;
  if (type === 'exponential') {
    const m = d.rate != null ? 1 / d.rate : (d.mean ?? 1);
    return [m, 2 * m * m];
  }
  if (type === 'deterministic') {
    const m = d.value ?? d.mean ?? 0;
    return [m, m * m];
  }
  if (type === 'uniform') {
    const a = d.min ?? 0,
      b = d.max ?? (d.mean ? 2 * d.mean : 1);
    return [(a + b) / 2, (a * a + a * b + b * b) / 3];
  }
  if (type === 'erlang') {
    const k = d.shape ?? 2,
      m = d.rate != null ? k / d.rate : (d.mean ?? k);
    return [m, m * m * (1 + 1 / k)];
  }
  if (type === 'gamma') {
    const k = d.shape ?? 2,
      scale = d.scale ?? (d.mean ? d.mean / k : 1);
    return [k * scale, k * (k + 1) * scale * scale];
  }
  if (type === 'lognormal') {
    const mu = d.mu ?? 0,
      sigma = d.sigma ?? 1;
    return [Math.exp(mu + (sigma * sigma) / 2), Math.exp(2 * mu + 2 * sigma * sigma)];
  }
  if (type === 'hyperexponential') {
    if (!Array.isArray(d.rates) || !d.rates.length) return null;
    const w = d.weights?.map(Number) ?? d.rates.map(() => 1),
      total = w.reduce((a, b) => a + b, 0);
    return [
      d.rates.reduce((a, r, i) => a + w[i] / total / r, 0),
      d.rates.reduce((a, r, i) => a + (2 * w[i]) / total / (r * r), 0),
    ];
  }
  if (type === 'weibull') {
    const k = d.shape ?? 2,
      l = d.scale ?? 1;
    return [l * gammaFunction(1 + 1 / k), l * l * gammaFunction(1 + 2 / k)];
  }
  if (type === 'pareto') {
    const a = d.min ?? 1,
      k = d.shape ?? 2;
    if (k <= 2) return null;
    return [(a * k) / (k - 1), (a * a * k) / (k - 2)];
  }
  if (type === 'triangular') {
    const a = d.min ?? 0,
      b = d.max ?? 1,
      c = d.mode ?? (a + b) / 2;
    return [(a + b + c) / 3, (a * a + b * b + c * c + a * b + a * c + b * c) / 6];
  }
  return null;
}
function gammaFunction(z) {
  const p = [
    0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.6150291621406,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gammaFunction(1 - z));
  z -= 1;
  let x = p[0];
  for (let i = 1; i < p.length; i++) x += p[i] / (z + i);
  let t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * x;
}
function graphLinks(model) {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const outgoing = new Map(model.nodes.map((n) => [n.id, []]));
  for (const e of model.edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) return null;
    outgoing.get(e.from).push(e);
  }
  return { byId, outgoing };
}
function simpleChain(model, links) {
  const sources = model.nodes.filter((n) => n.type === 'source');
  if (sources.length !== 1) return null;
  const path = [],
    seen = new Set();
  let id = sources[0].id;
  while (!seen.has(id)) {
    seen.add(id);
    const node = links.byId.get(id);
    if (!node) return null;
    path.push(node);
    if (node.type === 'sink') break;
    const edges = links.outgoing.get(id);
    if (edges.length !== 1) return null;
    id = edges[0].to;
  }
  return path.at(-1)?.type === 'sink' ? path : null;
}
function closedRing(model, links) {
  const source = model.nodes.find(
    (n) =>
      n.type === 'source' &&
      Number.isInteger(Number(n.params?.initialJobs)) &&
      Number(n.params.initialJobs) > 0,
  );
  if (!source) return null;
  const sequence = [],
    seen = new Set([source.id]);
  let id = source.id;
  while (true) {
    const edges = links.outgoing.get(id);
    if (edges.length !== 1) return null;
    id = edges[0].to;
    if (id === source.id) break;
    if (seen.has(id)) return null;
    seen.add(id);
    const node = links.byId.get(id);
    if (!node || !['queue', 'server', 'pool', 'delay'].includes(node.type)) return null;
    sequence.push(node);
  }
  if (!sequence.some((n) => ['server', 'pool'].includes(n.type))) return null;
  return { source, sequence };
}
function sourceRate(p = {}) {
  return positive(
    p.flow?.type === 'poisson'
      ? (p.flow.rate ?? 1)
      : typeof p.distribution === 'object'
        ? (p.distribution.rate ??
          (p.distribution.mean != null ? 1 / p.distribution.mean : (p.rate ?? 1)))
        : (p.rate ?? 1),
    'λ',
  );
}
function nonClassicalReason(nodes) {
  for (const n of nodes) {
    const p = n.params ?? {};
    if (Number(p.breakdownRate) > 0) return `${n.id}: отказы каналов меняют стационарные интенсивности.`;
    if (Number(p.retrialRate) > 0)
      return `${n.id}: орбита повторных вызовов не входит в эту аналитическую модель.`;
    if (Number(p.patienceRate) > 0)
      return `${n.id}: уход из очереди не входит в эту аналитическую модель.`;
    if (Array.isArray(p.schedule) && p.schedule.length)
      return `${n.id}: расписание делает параметры нестационарными.`;
    if (
      p.blockingAfterService ||
      p.serviceTimeout != null ||
      Number(p.errorProbability) > 0 ||
      p.balkThreshold != null ||
      Number(p.balkProbability) > 0 ||
      p.preemptive ||
      p.adaptive
    )
      return `${n.id}: дополнительные правила обслуживания требуют имитации.`;
    if (n.type === 'router' && p.policy && p.policy !== 'weighted')
      return `${n.id}: маршрутизация зависит от состояния сети.`;
    if (p.resourceId) return `${n.id}: общий ресурс требует отдельного анализа.`;
    if (p.discipline && p.discipline !== 'fifo') return `${n.id}: формула требует FIFO.`;
    if (
      p.byClass ||
      (n.type !== 'source' && p.className) ||
      p.priority ||
      p.setClass ||
      p.setPriority ||
      p.setAttributes ||
      p.attributes
    )
      return `${n.id}: классы и атрибуты не учтены в формуле.`;
    if (p.effect || p.probability != null || p.orbitCapacity != null)
      return `${n.id}: управляющие заявки или орбита не учтены.`;
    if (n.type === 'router' && Array.isArray(p.rules) && p.rules.length)
      return `${n.id}: маршруты по правилам и атрибутам не учтены в формуле.`;
    if (
      n.type === 'source' &&
      (p.limit != null || p.interval != null || p.startAt != null || p.size != null) &&
      !p.initialJobs
    )
      return `${n.id}: конечный или пакетный поток не является стационарным пуассоновским.`;
    if (n.type === 'queue' && p.capacity != null && !Number.isInteger(Number(p.capacity)))
      return `${n.id}: ёмкость очереди должна быть целой.`;
  }
  return null;
}
function graphAnalysis(model) {
  if (model?.version !== 1 || !Array.isArray(model.nodes) || !Array.isArray(model.edges))
    return unsupported('Ожидается граф версии 1 с nodes и edges.');
  const links = graphLinks(model);
  if (!links) return unsupported('Связь указывает на отсутствующий узел.');
  const ring = closedRing(model, links);
  const special = nonClassicalReason(model.nodes);
  if (special) return unsupported(special);
  if (ring) {
    try {
      if (
        ring.sequence.length + 1 !== model.nodes.length ||
        (ring.source.params?.limit != null &&
          Number(ring.source.params.limit) < Number(ring.source.params.initialJobs)) ||
        ring.sequence.some((n) =>
          n.type === 'queue'
            ? n.params?.capacity != null
            : ['server', 'pool'].includes(n.type) && n.params?.queueCapacity != null,
        )
      )
        return unsupported(
          'MVA требует фиксированного населения, единственного кольца и неограниченных буферов.',
        );
      const stations = ring.sequence
        .filter((n) => ['server', 'pool', 'delay'].includes(n.type))
        .map((n) => {
          if (n.type === 'delay') {
            const d =
              n.params?.duration != null
                ? { type: 'deterministic', value: n.params.duration }
                : (n.params?.distribution ?? { type: 'deterministic', value: n.params?.time ?? 1 });
            const m = serviceMoments(d, n.params?.rate);
            if (!m) throw new RangeError('Распределение задержки не имеет доступного среднего');
            return { visitRatio: 1, serviceTime: m[0], servers: 'infinite' };
          }
          if (Number(n.params?.servers ?? 1) !== 1 || distType(n.params?.distribution) !== 'exponential')
            throw new RangeError('MVA поддерживает M/M/1 и центры задержки');
          return { visitRatio: 1, serviceTime: 1 / effectiveRate(n.params), servers: 1 };
        });
      const result = analyzeClosedMVA({ population: Number(ring.source.params.initialJobs), stations });
      return {
        ...result,
        supported: true,
        stationIds: ring.sequence
          .filter((n) => ['server', 'pool', 'delay'].includes(n.type))
          .map((n) => n.id),
      };
    } catch (error) {
      return unsupported(error.message);
    }
  }
  const sourceNodes = model.nodes.filter((n) => n.type === 'source');
  if (sourceNodes.some((n) => n.params?.initialJobs != null))
    return unsupported(
      'Конечное начальное население вне замкнутого кольца не является стационарным потоком.',
    );
  const stations = model.nodes.filter((n) => ['server', 'pool'].includes(n.type));
  // A shared FIFO buffer feeding distinct homogeneous single-server nodes is the same station as M/M/c/K.
  const buffers = model.nodes.filter((n) => n.type === 'queue'),
    sinks = model.nodes.filter((n) => n.type === 'sink');
  if (
    sourceNodes.length === 1 &&
    buffers.length === 1 &&
    sinks.length === 1 &&
    stations.length >= 2 &&
    model.nodes.length === stations.length + 3 &&
    stations.every(
      (n) =>
        n.type === 'server' &&
        Number(n.params?.servers ?? 1) === 1 &&
        Number(n.params?.queueCapacity) === 0 &&
        distType(n.params?.distribution) === 'exponential',
    ) &&
    stations.every((n) => Math.abs(effectiveRate(n.params) - effectiveRate(stations[0].params)) < 1e-12)
  ) {
    const source = sourceNodes[0],
      queue = buffers[0],
      sink = sinks[0],
      srcOut = links.outgoing.get(source.id),
      qOut = links.outgoing.get(queue.id);
    const sourcePoisson =
      source.params?.flow?.type === 'poisson' ||
      (!source.params?.flow && distType(source.params?.distribution) === 'exponential');
    if (
      sourcePoisson &&
      srcOut.length === 1 &&
      srcOut[0].to === queue.id &&
      qOut.length === stations.length &&
      stations.every(
        (n) =>
          qOut.some((e) => e.to === n.id) &&
          links.outgoing.get(n.id).length === 1 &&
          links.outgoing.get(n.id)[0].to === sink.id,
      ) &&
      (queue.params?.discipline ?? 'fifo') === 'fifo'
    ) {
      const r = singleStationTheory({
        arrivalRate: sourceRate(source.params),
        serviceRate: effectiveRate(stations[0].params),
        servers: stations.length,
        queueCapacity: queue.params?.capacity ?? null,
        arrivalDistribution: 'exponential',
        serviceDistribution: 'exponential',
      });
      if (r)
        return {
          ...r,
          supported: true,
          assumptions: [
            ...r.assumptions,
            'Одна общая FIFO очередь и отдельные однородные каналы; эквивалентная многоканальная станция.',
          ],
        };
    }
  }

  const delayChain = simpleChain(model, links);
  if (
    delayChain?.length === 3 &&
    delayChain[0].type === 'source' &&
    delayChain[1].type === 'delay' &&
    delayChain[2].type === 'sink'
  ) {
    const src = delayChain[0],
      delay = delayChain[1];
    if (
      !(
        src.params?.flow == null ||
        ['poisson', 'exponential'].includes(src.params.flow?.type ?? src.params.flow)
      ) ||
      distType(src.params?.distribution) !== 'exponential'
    )
      return unsupported('Для M/G/∞ нужен пуассоновский источник.');
    const lambda = sourceRate(src.params);
    const mean =
      delay.params?.duration != null
        ? nonnegative(delay.params.duration, 'длительность')
        : serviceMoments(delay.params?.distribution, delay.params?.rate)?.[0];
    if (mean == null) return unsupported('Для задержки не найдено конечное среднее.');
    const offered = lambda * mean,
      probabilities = Array.from(
        { length: Math.min(100, Math.ceil(offered + 10 * Math.sqrt(offered + 1)) + 1) },
        (_, k) => {
          let p = Math.exp(-offered);
          for (let i = 1; i <= k; i++) p *= offered / i;
          return p;
        },
      );
    return {
      supported: true,
      model:
        delay.params?.duration == null && distType(delay.params?.distribution) === 'exponential'
          ? 'M/M/∞'
          : 'M/G/∞',
      stable: true,
      assumptions: [
        'Пуассоновский входящий поток; каждая заявка получает отдельный канал; независимые одинаково распределённые неотрицательные длительности с конечным средним.',
      ],
      probabilities,
      metrics: {
        meanSystem: offered,
        meanQueue: 0,
        meanSojourn: mean,
        meanWait: 0,
        throughput: lambda,
        idleProbability: Math.exp(-offered),
      },
    };
  }
  if (!sourceNodes.length || !stations.length) return unsupported('Нужны Source и Server/Pool.');
  if (model.nodes.some((n) => !['source', 'queue', 'server', 'pool', 'router', 'sink'].includes(n.type)))
    return unsupported('Аналитика для этого типа компонента не выведена; используйте имитацию.');
  if (
    sourceNodes.some(
      (n) =>
        n.params?.initialJobs ||
        !(
          n.params?.flow == null ||
          ['poisson', 'exponential'].includes(n.params.flow?.type ?? n.params.flow)
        ) ||
        distType(n.params?.distribution) !== 'exponential',
    )
  )
    return unsupported('Для стационарной аналитики нужен открытый пуассоновский источник.');
  if (
    model.nodes.some((n) => n.type === 'queue' && n.params?.discipline && n.params.discipline !== 'fifo')
  )
    return unsupported('Аналитика требует FIFO.');
  const chain = simpleChain(model, links);
  if (
    chain &&
    chain.filter((n) => ['server', 'pool'].includes(n.type)).length === 1 &&
    chain.every((n) => ['source', 'queue', 'server', 'pool', 'sink'].includes(n.type))
  ) {
    const src = chain[0],
      station = chain.find((n) => ['server', 'pool'].includes(n.type)),
      queue = chain.find((n) => n.type === 'queue');
    const lambda = sourceRate(src.params),
      mu = effectiveRate(station.params),
      servers = Number(station.params?.servers ?? 1),
      cap =
        queue?.params?.capacity != null
          ? queue.params.capacity
          : station.params?.queueCapacity === 0 && queue
            ? null
            : (station.params?.queueCapacity ?? null);
    if (!Number.isInteger(servers) || servers < 1)
      return unsupported('Число каналов должно быть положительным целым.');
    if (
      queue?.params?.capacity != null &&
      (station.params?.queueCapacity == null || Number(station.params.queueCapacity) !== 0)
    )
      return unsupported('Конечная очередь перед каналом требует queueCapacity=0 внутри канала.');
    if (distType(station.params?.distribution) === 'exponential') {
      const result = singleStationTheory({
        arrivalRate: lambda,
        serviceRate: mu,
        servers,
        queueCapacity: cap,
        arrivalDistribution: 'exponential',
        serviceDistribution: 'exponential',
      });
      return result
        ? {
            ...result,
            supported: true,
            assumptions: [
              ...result.assumptions,
              'Одна станция; внешняя очередь перед каналами эквивалентна общей FIFO очереди.',
            ],
          }
        : unsupported('Аналитическое решение недоступно.');
    }
    if (servers === 1 && cap == null) {
      const moments = serviceMoments(station.params?.distribution, station.params?.rate);
      if (moments) {
        const result = analyzeMG1({
          arrivalRate: lambda,
          serviceMean: moments[0],
          serviceSecondMoment: moments[1],
        });
        return { ...result, supported: true };
      }
    }
    return unsupported(
      'Для G/G/c или ограниченной неэкспоненциальной очереди точная формула не реализована.',
    );
  }
  if (
    stations.some((s) => {
      if (distType(s.params?.distribution) !== 'exponential') return true;
      const capacity = s.params?.queueCapacity;
      if (capacity == null) return false;
      // An external unlimited FIFO buffer may feed a zero-buffer service node.
      return !(
        Number(capacity) === 0 &&
        model.edges.some(
          (e) =>
            e.to === s.id &&
            links.byId.get(e.from)?.type === 'queue' &&
            links.byId.get(e.from)?.params?.capacity == null,
        )
      );
    })
  )
    return unsupported('Сеть Джексона здесь поддерживает только M/M/c с бесконечной FIFO очередью.');
  if (model.nodes.some((n) => n.type === 'queue' && n.params?.capacity != null))
    return unsupported('Сеть Джексона не применима при конечных очередях и блокировках.');
  // Collapse zero-time routers and queues into eventual probabilities for each source or station.
  const stationIndex = new Map(stations.map((s, i) => [s.id, i]));
  const absorbed = new Map();
  const absorb = (id, visited = new Set()) => {
    if (absorbed.has(id)) return absorbed.get(id);
    if (visited.has(id)) throw new RangeError('Цикл маршрутизаторов без станции обслуживания');
    const node = links.byId.get(id);
    if (!node) throw new RangeError('Маршрут ведёт в отсутствующий узел');
    const vector = Array(stations.length).fill(0);
    if (stationIndex.has(id)) {
      vector[stationIndex.get(id)] = 1;
      return vector;
    }
    if (node.type === 'sink') return vector;
    if (!['source', 'router', 'queue'].includes(node.type))
      throw new RangeError('Неподдерживаемый транзитный компонент');
    const edges = links.outgoing.get(id);
    if (!edges.length) throw new RangeError('Незавершённый маршрут');
    if (node.type !== 'router' && edges.length !== 1) throw new RangeError('Ветвление требует Router');
    let total = 0;
    const w = edges.map((e) => {
      const p = Number(e.weight ?? 1);
      if (!Number.isFinite(p) || p < 0) throw new RangeError('Неверный вес маршрута');
      total += p;
      return p;
    });
    if (total <= 0) throw new RangeError('Нулевой вес маршрута');
    const next = new Set([...visited, id]);
    edges.forEach((e, i) => {
      if (!w[i]) return;
      const sub = absorb(e.to, next);
      sub.forEach((v, j) => (vector[j] += (v * w[i]) / total));
    });
    absorbed.set(id, vector);
    return vector;
  };
  try {
    const external = Array(stations.length).fill(0);
    for (const s of sourceNodes) {
      const a = absorb(s.id),
        rate = sourceRate(s.params);
      a.forEach((p, i) => (external[i] += p * rate));
    }
    const routing = stations.map((s) => {
      const edges = links.outgoing.get(s.id);
      if (!edges.length) throw new RangeError('Станция без выхода');
      const weights = edges.map((e) => nonnegative(e.weight ?? 1, 'вес')),
        total = weights.reduce((a, b) => a + b, 0);
      if (total <= 0) throw new RangeError('Нулевой вес');
      const row = Array(stations.length).fill(0);
      edges.forEach(
        (e, i) => weights[i] && absorb(e.to).forEach((v, j) => (row[j] += (v * weights[i]) / total)),
      );
      return row;
    });
    const result = analyzeJackson({
      externalRates: external,
      serviceRates: stations.map((s) => effectiveRate(s.params)),
      serverCounts: stations.map((s) => Number(s.params?.servers ?? (s.type === 'server' ? 1 : 2))),
      routing,
    });
    return { ...result, supported: true, stationIds: stations.map((s) => s.id) };
  } catch (error) {
    return unsupported(error.message);
  }
}
export function analyzeNetwork(model) {
  if (model?.type === 'jackson') return analyzeJackson(model);
  if (model?.type === 'closedMVA') return analyzeClosedMVA(model);
  if (model?.type === 'mg1') return analyzeMG1(model);
  return graphAnalysis(model);
}
