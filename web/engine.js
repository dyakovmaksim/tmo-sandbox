import { validateRateSchedule, rateWork, timeForWork } from './rate-schedule.js';
/** Browser-only, seeded discrete-event queue simulator. Time units are arbitrary but consistent. */
const EPS = 1e-10;
const finite = (x, fallback) => (x === undefined || x === null || x === '' ? fallback : Number(x));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const PRESETS = Object.freeze({
  mm1: { label: 'M/M/1 — ожидание', arrivalRate: 0.7, serviceRate: 1, servers: 1, queueCapacity: null },
  loss: { label: 'M/M/n/0 — отказы', arrivalRate: 3, serviceRate: 1, servers: 3, queueCapacity: 0 },
  loss1: { label: 'M/M/1/0 — отказы', arrivalRate: 0.7, serviceRate: 1, servers: 1, queueCapacity: 0 },
  multiserver: {
    label: 'M/M/n — ожидание',
    arrivalRate: 2.5,
    serviceRate: 1,
    servers: 4,
    queueCapacity: null,
  },
  finiteQueue: {
    label: 'M/M/n/K — конечная очередь',
    arrivalRate: 3,
    serviceRate: 1,
    servers: 2,
    queueCapacity: 3,
  },
  closed: {
    label: 'Замкнутая система',
    arrivalRate: 3,
    serviceRate: 9,
    servers: 1,
    population: 3,
    queueCapacity: null,
  },
  impatient: {
    label: 'Уход из очереди',
    arrivalRate: 2.5,
    serviceRate: 1,
    servers: 2,
    patienceRate: 0.5,
  },
  timeout: {
    label: 'Ограничение времени обслуживания',
    arrivalRate: 0.7,
    serviceRate: 1,
    servers: 1,
    serviceTimeout: 1.5,
  },
  errors: {
    label: 'Ошибки и повторная обработка',
    arrivalRate: 0.65,
    serviceRate: 1,
    servers: 1,
    errorProbability: 0.2,
  },
  priority: {
    label: 'Относительный приоритет',
    arrivalRate: 2,
    serviceRate: 1,
    servers: 3,
    discipline: 'priority',
    priorityShare: 0.3,
  },
  unreliable: {
    label: 'Ненадёжные каналы',
    arrivalRate: 1.6,
    serviceRate: 1,
    servers: 3,
    breakdownRate: 0.1,
    repairRate: 0.6,
  },
  erlang: {
    label: 'Поток Эрланга',
    arrivalRate: 1.5,
    serviceRate: 1,
    servers: 2,
    arrivalDistribution: { type: 'erlang', shape: 3 },
  },
  cooperation: { label: 'Взаимопомощь: min(k,n)μ', arrivalRate: 2, serviceRate: 1, servers: 3 },
  full: {
    label: 'Полная кооперация: nμ',
    arrivalRate: 2,
    serviceRate: 1,
    servers: 3,
    cooperation: 'full',
  },
});

export function validateConfig(input = {}) {
  const c = {
    arrivalRate: finite(input.arrivalRate, 0.7),
    serviceRate: finite(input.serviceRate, 1),
    servers: finite(input.servers, 1),
    queueCapacity:
      input.queueCapacity === null || input.queueCapacity === '' || input.queueCapacity === undefined
        ? null
        : Number(input.queueCapacity),
    duration: finite(input.duration, 500),
    seed: finite(input.seed, 42),
    arrivalDistribution: input.arrivalDistribution || 'exponential',
    serviceDistribution: input.serviceDistribution || 'exponential',
    discipline: input.discipline || 'fifo',
    patienceRate: finite(input.patienceRate, 0),
    population:
      input.population === null || input.population === '' || input.population === undefined
        ? null
        : Number(input.population),
    breakdownRate: finite(input.breakdownRate, 0),
    repairRate: finite(input.repairRate, 1),
    serviceTimeout:
      input.serviceTimeout === null || input.serviceTimeout === '' || input.serviceTimeout === undefined
        ? null
        : Number(input.serviceTimeout),
    errorProbability: finite(input.errorProbability, 0),
    priorityShare: finite(input.priorityShare, 0.3),
    cooperation: input.cooperation || 'standard',
    maxEvents: finite(input.maxEvents, 250000),
    maxActive: finite(input.maxActive, 50000),
    arrivalSchedule: validateRateSchedule(
      input.arrivalSchedule,
      finite(input.duration, 500),
      Number(input.population) > 0 ? 'Расписание ω' : 'Расписание λ',
    ),
    serviceSchedule: validateRateSchedule(
      input.serviceSchedule,
      finite(input.duration, 500),
      'Расписание μ',
    ),
  };
  for (const [k, lo, hi] of [
    ['arrivalRate', EPS, 1e6],
    ['serviceRate', EPS, 1e6],
    ['servers', 1, 100],
    ['duration', EPS, 1e6],
    ['patienceRate', 0, 1e6],
    ['breakdownRate', 0, 1e6],
    ['repairRate', EPS, 1e6],
    ['errorProbability', 0, 0.999],
    ['priorityShare', 0, 1],
    ['maxEvents', 100, 1e6],
    ['maxActive', 1, 1e6],
  ])
    if (!Number.isFinite(c[k]) || c[k] < lo || c[k] > hi)
      throw new RangeError(`${k}: ожидалось число от ${lo} до ${hi}`);
  for (const k of ['servers', 'maxEvents', 'maxActive'])
    if (!Number.isInteger(c[k])) throw new RangeError(`${k}: требуется целое число`);
  if (!Number.isInteger(c.seed)) throw new RangeError('seed: требуется целое число');
  if (
    c.queueCapacity !== null &&
    (!Number.isInteger(c.queueCapacity) || c.queueCapacity < 0 || c.queueCapacity > 50000)
  )
    throw new RangeError('queueCapacity: 0…50000 или пусто');
  if (
    c.population !== null &&
    (!Number.isInteger(c.population) || c.population < 1 || c.population > 50000)
  )
    throw new RangeError('population: 1…50000 или пусто');
  if (c.serviceTimeout !== null && (!Number.isFinite(c.serviceTimeout) || c.serviceTimeout <= 0))
    throw new RangeError('serviceTimeout: положительное число');
  if (!['fifo', 'lifo', 'priority'].includes(c.discipline))
    throw new RangeError('discipline: fifo, lifo или priority');
  if (!['standard', 'full'].includes(c.cooperation))
    throw new RangeError('cooperation: standard или full');
  for (const k of ['arrivalDistribution', 'serviceDistribution']) {
    const d = typeof c[k] === 'string' ? { type: c[k] } : c[k];
    if (
      !d ||
      !['exponential', 'deterministic', 'erlang', 'uniform', 'hyperexponential'].includes(d.type)
    )
      throw new RangeError(`${k}: неизвестное распределение`);
    if (
      d.type === 'erlang' &&
      (!Number.isInteger(Number(d.shape ?? 2)) || Number(d.shape ?? 2) < 1 || Number(d.shape ?? 2) > 30)
    )
      throw new RangeError(`${k}: порядок Эрланга 1…30`);
    c[k] = { type: d.type, shape: Number(d.shape ?? 2) };
  }
  return c;
}

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sample(rate, d, random) {
  const u = () => Math.max(Number.MIN_VALUE, random());
  switch (d.type) {
    case 'deterministic':
      return 1 / rate;
    case 'uniform':
      return (0.5 + random()) / rate;
    case 'erlang': {
      let s = 0;
      for (let i = 0; i < d.shape; i++) s -= Math.log(u());
      return s / (rate * d.shape);
    }
    default:
      return -Math.log(u()) / rate;
  }
}
function sampleMeanOne(rate, d, random) {
  if (d.type !== 'hyperexponential') return sample(rate, d, random);
  // Equal mixture of Exp(2r/3) and Exp(2r): E[X]=1/r, CV²=1.5.
  return -Math.log(Math.max(Number.MIN_VALUE, random())) / (random() < 0.5 ? (2 * rate) / 3 : 2 * rate);
}
class Heap {
  static before(a, b) {
    return a.t < b.t || (a.t === b.t && (a.rank < b.rank || (a.rank === b.rank && a.order < b.order)));
  }
  constructor() {
    this.a = [];
  }
  push(x) {
    const a = this.a;
    let i = a.length;
    a.push(x);
    while (i) {
      const p = (i - 1) >> 1;
      if (Heap.before(a[p], x)) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = x;
  }
  pop() {
    const a = this.a,
      top = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (true) {
        let l = i * 2 + 1;
        if (l >= a.length) break;
        let r = l + 1,
          j = r < a.length && Heap.before(a[r], a[l]) ? r : l;
        if (!Heap.before(a[j], last)) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = last;
    }
    return top;
  }
  get length() {
    return this.a.length;
  }
}

export function simulate(input = {}) {
  const c = validateConfig(input),
    random = rng(c.seed),
    h = new Heap();
  const activeServers = c.cooperation === 'full' ? 1 : c.servers;
  const activeRate = c.cooperation === 'full' ? c.serviceRate * c.servers : c.serviceRate;
  const variableArrival = c.arrivalSchedule.length > 0,
    variableService = c.serviceSchedule.length > 0;
  const serviceSchedule =
    c.cooperation === 'full'
      ? c.serviceSchedule.map((x) => ({ ...x, rate: x.rate * c.servers }))
      : c.serviceSchedule;
  const arrivalTime = (t) =>
    variableArrival
      ? timeForWork(c.arrivalRate, c.arrivalSchedule, t, sampleMeanOne(1, c.arrivalDistribution, random))
      : t + sampleMeanOne(c.arrivalRate, c.arrivalDistribution, random);
  const serviceTime = (t, work) =>
    variableService ? timeForWork(activeRate, serviceSchedule, t, work) : t + work;
  const serviceWork = (from, to) => rateWork(activeRate, serviceSchedule, from, to);
  let now = 0,
    previous = 0,
    seq = 0,
    created = 0,
    nSystem = 0,
    busy = 0,
    areaQueue = 0,
    areaSystem = 0,
    areaBusy = 0,
    areaAvailable = 0,
    areaIdle = 0;
  let arrivals = 0,
    accepted = 0,
    blocked = 0,
    abandoned = 0,
    completed = 0,
    timedOut = 0,
    errors = 0,
    retries = 0,
    starts = 0,
    serviceEnds = 0;
  let successfulAttempts = 0;
  const classStats = [
    { count: 0, wait: 0 },
    { count: 0, wait: 0 },
  ];
  let sumWait = 0,
    sumSojourn = 0,
    sumService = 0,
    waited = 0,
    maxQueue = 0,
    processed = 0,
    truncated = false,
    guardBlocks = 0;
  const queue = [],
    servers = Array.from({ length: activeServers }, () => ({
      up: true,
      job: null,
      token: 0,
      end: 0,
      work: 0,
      startedAt: 0,
    }));
  const channelStates = () => {
    const values = servers.map((s) => (!s.up ? 'down' : s.job ? 'busy' : 'idle'));
    return c.cooperation === 'full' ? Array(c.servers).fill(values[0]) : values;
  };
  const log = [],
    waits = [],
    states = [{ t: 0, queue: 0, busy: 0, system: 0, channels: channelStates(), meanQueue: 0 }],
    stateAreas = new Map();
  const push = (t, type, data = {}) => {
    if (t > c.duration && t - c.duration <= Number.EPSILON * c.duration) t = c.duration;
    if (Number.isFinite(t) && t <= c.duration)
      h.push({
        t,
        type,
        rank: type === 'departure' || type === 'repair' ? 0 : type === 'arrival' ? 1 : 2,
        order: seq++,
        ...data,
      });
  };
  const eventLog = (type, extra = {}) => {
    if (log.length < 120)
      log.push({ time: now, type, queue: queue.length, busy, channels: channelStates(), ...extra });
  };
  const free = () => servers.findIndex((s) => s.up && !s.job);
  const pick = () => {
    if (!queue.length) return null;
    if (c.discipline === 'lifo') return queue.pop();
    if (c.discipline === 'priority') {
      let i = queue.findIndex((j) => j.priority);
      if (i < 0) i = 0;
      return queue.splice(i, 1)[0];
    }
    return queue.shift();
  };
  const maybeStart = () => {
    let i;
    while (queue.length && (i = free()) >= 0) {
      const j = pick(),
        s = servers[i];
      j.status = 'service';
      const w = now - j.queuedAt;
      const group = classStats[Number(j.priority)];
      group.count++;
      group.wait += w;
      sumWait += w;
      if (w > EPS) waited++;
      if (waits.length < 10000) waits.push(w);
      s.job = j;
      s.work = sampleMeanOne(variableService ? 1 : activeRate, c.serviceDistribution, random);
      s.token++;
      busy++;
      starts++;
      s.startedAt = now;
      j.serviceUsed = 0;
      const completion = serviceTime(now, s.work),
        deadline = now + (c.serviceTimeout ?? Infinity);
      s.end = Math.min(completion, deadline);
      push(s.end, 'departure', { server: i, token: s.token, timeout: deadline + EPS < completion });
      eventLog('start', { id: j.id, server: i });
    }
  };
  if (c.population !== null) {
    for (let i = 0; i < c.population; i++) push(arrivalTime(0), 'arrival', { source: i });
  } else push(arrivalTime(0), 'arrival');
  if (variableArrival || variableService) {
    const boundaries = new Set(
      [...c.arrivalSchedule, ...c.serviceSchedule].flatMap((x) => [x.start, x.end]),
    );
    for (const at of boundaries) if (at > 0 && at <= c.duration) push(at, 'rate-change');
  }
  if (c.breakdownRate)
    servers.forEach((s, i) =>
      push(-Math.log(Math.max(Number.MIN_VALUE, random())) / c.breakdownRate, 'breakdown', {
        server: i,
      }),
    );
  const finish = (j, outcome) => {
    nSystem--;
    if (outcome === 'completed') {
      completed++;
      successfulAttempts += j.attempts + 1;
      sumSojourn += now - j.arrivalAt;
    }
    if (outcome === 'timeout') timedOut++;
    if (c.population !== null) push(arrivalTime(now), 'arrival', { source: j.source });
    eventLog(outcome, { id: j.id });
  };
  while (h.length && processed < c.maxEvents) {
    const e = h.pop();
    if (e.t > c.duration) break;
    now = e.t;
    const dt = now - previous;
    if (dt < -EPS) throw new Error('Внутренняя ошибка: события идут не по времени');
    areaQueue += queue.length * dt;
    areaSystem += nSystem * dt;
    areaBusy += busy * dt;
    areaAvailable += servers.reduce((n, s) => n + (s.up ? 1 : 0), 0) * dt;
    if (busy === 0) areaIdle += dt;
    stateAreas.set(nSystem, (stateAreas.get(nSystem) || 0) + dt);
    previous = now;
    processed++;
    if (e.type === 'arrival') {
      arrivals++;
      if (c.population === null) push(arrivalTime(now), 'arrival');
      if (
        nSystem >= c.maxActive ||
        (c.queueCapacity !== null && queue.length >= c.queueCapacity && free() < 0)
      ) {
        blocked++;
        if (nSystem >= c.maxActive) guardBlocks++;
        eventLog('blocked');
        if (c.population !== null) push(arrivalTime(now), 'arrival', { source: e.source });
      } else {
        const j = {
          id: ++created,
          source: e.source,
          arrivalAt: now,
          queuedAt: now,
          status: 'queue',
          priority: random() < c.priorityShare,
          attempts: 0,
          waitToken: 1,
        };
        accepted++;
        nSystem++;
        queue.push(j);
        if (c.patienceRate)
          push(now - Math.log(Math.max(Number.MIN_VALUE, random())) / c.patienceRate, 'abandon', {
            job: j,
            token: j.waitToken,
          });
        eventLog('arrival', { id: j.id });
        maybeStart();
        maxQueue = Math.max(maxQueue, queue.length);
      }
    } else if (e.type === 'departure') {
      const s = servers[e.server];
      if (e.token !== s.token || !s.job) continue;
      const j = s.job;
      sumService += j.serviceUsed + now - s.startedAt;
      serviceEnds++;
      s.job = null;
      s.work = 0;
      busy--;
      if (e.timeout) finish(j, 'timeout');
      else if (c.errorProbability && random() < c.errorProbability) {
        errors++;
        retries++;
        j.attempts++;
        j.queuedAt = now;
        j.status = 'queue';
        j.waitToken++;
        queue.push(j);
        if (c.patienceRate)
          push(now - Math.log(Math.max(Number.MIN_VALUE, random())) / c.patienceRate, 'abandon', {
            job: j,
            token: j.waitToken,
          });
        eventLog('retry', { id: j.id });
      } else finish(j, 'completed');
      maybeStart();
      maxQueue = Math.max(maxQueue, queue.length);
    } else if (e.type === 'abandon') {
      const j = e.job;
      if (j.status !== 'queue' || j.waitToken !== e.token) continue;
      const i = queue.indexOf(j);
      if (i < 0) continue;
      queue.splice(i, 1);
      j.status = 'abandoned';
      abandoned++;
      nSystem--;
      if (c.population !== null) push(arrivalTime(now), 'arrival', { source: j.source });
      eventLog('abandoned', { id: j.id });
    } else if (e.type === 'breakdown') {
      const s = servers[e.server];
      if (!s.up) continue;
      s.up = false;
      if (s.job) {
        // Resume the interrupted job after repair, retaining its remaining work.
        const elapsed = Math.max(0, now - s.startedAt);
        s.work = Math.max(EPS, s.work - (variableService ? serviceWork(s.startedAt, now) : elapsed));
        s.job.serviceUsed += elapsed;
        s.token++;
        busy--;
      }
      push(now - Math.log(Math.max(Number.MIN_VALUE, random())) / c.repairRate, 'repair', {
        server: e.server,
      });
      eventLog('breakdown', { server: e.server });
    } else if (e.type === 'repair') {
      const s = servers[e.server];
      if (s.up) continue;
      s.up = true;
      if (s.job) {
        const completion = serviceTime(now, s.work),
          deadline = now + (c.serviceTimeout ?? Infinity) - s.job.serviceUsed;
        s.startedAt = now;
        s.end = Math.min(completion, deadline);
        s.token++;
        busy++;
        push(s.end, 'departure', {
          server: e.server,
          token: s.token,
          timeout: deadline + EPS < completion,
        });
      }
      push(now - Math.log(Math.max(Number.MIN_VALUE, random())) / c.breakdownRate, 'breakdown', {
        server: e.server,
      });
      eventLog('repair', { server: e.server });
      maybeStart();
    }
    if (
      states.length < 10000 &&
      (e.type === 'rate-change' ||
        states.length < 2 ||
        now - states[states.length - 1].t >= c.duration / 200 ||
        states.length < 12)
    )
      states.push({
        t: now,
        queue: queue.length,
        busy,
        system: nSystem,
        channels: channelStates(),
        meanQueue: now > 0 ? areaQueue / now : 0,
      });
  }
  if (h.length && processed >= c.maxEvents) truncated = true;
  const observed = truncated ? now : c.duration,
    tail = Math.max(0, observed - previous);
  areaQueue += queue.length * tail;
  areaSystem += nSystem * tail;
  areaBusy += busy * tail;
  areaAvailable += servers.reduce((n, s) => n + (s.up ? 1 : 0), 0) * tail;
  if (busy === 0) areaIdle += tail;
  stateAreas.set(nSystem, (stateAreas.get(nSystem) || 0) + tail);
  states.push({
    t: observed,
    queue: queue.length,
    busy,
    system: nSystem,
    channels: channelStates(),
    meanQueue: observed > 0 ? areaQueue / observed : 0,
  });
  waits.sort((a, b) => a - b);
  const q = (p) =>
    waits.length ? waits[Math.min(waits.length - 1, Math.floor(p * (waits.length - 1)))] : 0;
  const metrics = {
    arrivals,
    accepted,
    blocked,
    abandoned,
    completed,
    timedOut,
    errors,
    retries,
    starts,
    rejectionProbability: arrivals ? blocked / arrivals : 0,
    abandonmentProbability: accepted ? abandoned / accepted : 0,
    completionProbability: accepted ? completed / accepted : 0,
    throughput: completed / observed,
    meanQueueLength: areaQueue / observed,
    meanSystemSize: areaSystem / observed,
    utilization: areaBusy / (observed * activeServers),
    availability: areaAvailable / (observed * activeServers),
    idleProbability: areaIdle / observed,
    meanWaitingTime: starts ? sumWait / starts : 0,
    meanSojournTime: completed ? sumSojourn / completed : 0,
    meanServiceTime: serviceEnds ? sumService / serviceEnds : 0,
    waitedProbability: starts ? waited / starts : 0,
    p50WaitingTime: q(0.5),
    p95WaitingTime: q(0.95),
    maxQueueLength: maxQueue,
    observedDuration: observed,
    finalQueueLength: queue.length,
    finalSystemSize: nSystem,
  };
  Object.assign(metrics, {
    rejected: blocked,
    meanQueue: metrics.meanQueueLength,
    meanSystem: metrics.meanSystemSize,
    meanWait: metrics.meanWaitingTime,
    meanSojourn: metrics.meanSojournTime,
  });
  metrics.busyChannels = metrics.utilization * c.servers;
  if (c.queueCapacity !== null) metrics.admissionProbability = arrivals ? accepted / arrivals : null;
  if (c.population) metrics.meanOutside = Math.max(0, c.population - metrics.meanSystem);
  if (c.serviceTimeout !== null) {
    metrics.completeShare = serviceEnds ? (serviceEnds - timedOut) / serviceEnds : null;
    metrics.timeoutShare = serviceEnds ? timedOut / serviceEnds : null;
    metrics.interruptionRate = timedOut / observed;
  }
  if (c.errorProbability) {
    metrics.successShare = serviceEnds > timedOut ? completed / (serviceEnds - timedOut) : null;
    metrics.attemptsPerSuccess = completed ? successfulAttempts / completed : null;
    metrics.repeatsPerSuccess = completed ? (successfulAttempts - completed) / completed : null;
  }
  if (c.patienceRate) metrics.abandonmentRate = abandoned / observed;
  if (c.discipline === 'priority') {
    const [regular, priority] = classStats;
    metrics.priorityWait = priority.count ? priority.wait / priority.count : null;
    metrics.regularWait = regular.count ? regular.wait / regular.count : null;
  }
  const warnings = [];
  if (guardBlocks)
    warnings.push(
      'Достигнут защитный предел активных заявок; ' +
        guardBlocks +
        ' отказов вызваны этим пределом, а не параметрами модели.',
    );
  if (truncated)
    warnings.push(
      'Достигнут предел событий: результаты относятся только к фактически смоделированному интервалу.',
    );
  if (nSystem && !truncated)
    warnings.push(
      'Часть заявок осталась в системе на момент завершения: временные показатели рассчитаны по завершённым наблюдениям.',
    );
  if (
    !variableArrival &&
    !variableService &&
    c.queueCapacity === null &&
    c.population === null &&
    c.serviceTimeout === null &&
    c.arrivalRate >= c.servers * c.serviceRate * (1 - c.errorProbability) &&
    !c.patienceRate
  )
    warnings.push('Поток может превышать мощность каналов: стационарное состояние не гарантировано.');
  return {
    config: c,
    metrics,
    series: states,
    distribution: [...stateAreas]
      .sort((a, b) => a[0] - b[0])
      .map(([state, area]) => ({ state, probability: area / observed })),
    events: log,
    warnings,
  };
}

/** Stationary birth–death formulas for Markovian queues, including finite sources. */
export function theory(input = {}) {
  const c = validateConfig(input);
  if (c.arrivalSchedule.length || c.serviceSchedule.length) return null;
  if (
    c.arrivalDistribution.type !== 'exponential' ||
    c.serviceDistribution.type !== 'exponential' ||
    c.patienceRate ||
    c.breakdownRate ||
    c.serviceTimeout !== null ||
    c.errorProbability ||
    c.discipline !== 'fifo'
  )
    return null;
  const activeServers = c.cooperation === 'full' ? 1 : c.servers;
  const activeRate = c.cooperation === 'full' ? c.serviceRate * c.servers : c.serviceRate;
  const K =
    c.population !== null
      ? Math.min(c.population, c.queueCapacity === null ? Infinity : activeServers + c.queueCapacity)
      : c.queueCapacity === null
        ? Infinity
        : activeServers + c.queueCapacity;
  if (K === Infinity && c.arrivalRate >= activeServers * activeRate)
    return {
      model: `M/M/${c.servers}`,
      stable: false,
      assumptions: ['Открытый поток, бесконечная очередь, ρ ≥ 1: стационарные средние не существуют.'],
      metrics: null,
      probabilities: [],
    };
  if (K === Infinity) {
    const a = c.arrivalRate / activeRate,
      rho = a / activeServers;
    const weights = [1];
    for (let n = 1; n <= activeServers; n++) weights.push((weights[n - 1] * a) / n);
    const norm =
      weights.slice(0, activeServers).reduce((s, x) => s + x, 0) + weights[activeServers] / (1 - rho);
    const p0 = 1 / norm,
      pn = weights[activeServers] * p0;
    const Lq = (pn * rho) / (1 - rho) ** 2,
      L = Lq + a;
    const metrics = {
      busyChannels: rho * c.servers,
      meanQueueLength: Lq,
      meanSystemSize: L,
      utilization: rho,
      idleProbability: p0,
      throughput: c.arrivalRate,
      rejectionProbability: 0,
      meanWaitingTime: Lq / c.arrivalRate,
      meanSojournTime: L / c.arrivalRate,
      waitedProbability: pn / (1 - rho),
    };
    Object.assign(metrics, {
      meanQueue: Lq,
      meanSystem: L,
      meanWait: metrics.meanWaitingTime,
      meanSojourn: metrics.meanSojournTime,
    });
    const probabilities = weights.slice(0, activeServers).map((x) => x * p0);
    let tailProbability = 1 - probabilities.reduce((s, x) => s + x, 0);
    for (let n = activeServers; n < activeServers + 300 && tailProbability > 1e-8; n++) {
      const value = pn * rho ** (n - activeServers);
      probabilities.push(value);
      tailProbability = Math.max(0, tailProbability - value);
    }
    return {
      model:
        c.cooperation === 'full'
          ? `M/M/1 (совместная работа ${c.servers} каналов, nμ)`
          : `M/M/${c.servers}/∞`,
      stable: true,
      assumptions: [
        'Пуассоновский входящий поток, экспоненциальное обслуживание, FIFO, стационарное состояние.',
        ...(c.cooperation === 'full'
          ? [
              'Все каналы совместно ускоряют одну заявку: суммарная интенсивность обслуживания nμ при k≥1.',
            ]
          : ['Независимые каналы: суммарная интенсивность min(k,n)μ.']),
      ],
      metrics,
      probabilities,
      tailProbability,
    };
  }
  const logTerms = [0];
  let logTerm = 0,
    maxLog = 0;
  const upper = K;
  for (let n = 1; n <= Math.min(upper, 100000); n++) {
    const birth = c.population !== null ? (c.population - n + 1) * c.arrivalRate : c.arrivalRate;
    logTerm += Math.log(birth) - Math.log(Math.min(n, activeServers) * activeRate);
    logTerms.push(logTerm);
    maxLog = Math.max(maxLog, logTerm);
  }
  const terms = logTerms.map((x) => Math.exp(x - maxLog));
  const total = terms.reduce((a, b) => a + b, 0),
    p = terms.map((x) => x / total);
  let L = 0,
    Lq = 0,
    busy = 0,
    effective = 0;
  p.forEach((pn, n) => {
    L += n * pn;
    Lq += Math.max(0, n - activeServers) * pn;
    busy += Math.min(n, activeServers) * pn;
    effective += Math.min(n, activeServers) * activeRate * pn;
  });
  const attemptedRate =
    c.population === null
      ? c.arrivalRate
      : p.reduce((s, pn, n) => s + pn * (c.population - n) * c.arrivalRate, 0);
  const blockedRate = Number.isFinite(K)
    ? (c.population === null ? c.arrivalRate : (c.population - K) * c.arrivalRate) * p[p.length - 1]
    : 0;
  const blocked = attemptedRate ? blockedRate / attemptedRate : 0;
  const admissionRate = effective;
  const waitedRate = p.reduce(
    (sum, pn, n) =>
      sum +
      (n >= activeServers && n < K
        ? pn * (c.population === null ? c.arrivalRate : (c.population - n) * c.arrivalRate)
        : 0),
    0,
  );
  return {
    model:
      c.cooperation === 'full'
        ? `M/M/1 (совместная работа ${c.servers} каналов, nμ)`
        : c.population !== null
          ? `M/M/${c.servers}/${K}/${c.population} (замкнутая)`
          : `M/M/${c.servers}/${Number.isFinite(K) ? K : '∞'}`,
    stable: true,
    assumptions: [
      c.population !== null
        ? 'Свободные источники возвращаются независимо с интенсивностью ω. При k заявках частота обращений равна (N−k)ω. Обслуживание экспоненциальное, FIFO.'
        : 'Пуассоновский входящий поток, экспоненциальное обслуживание, FIFO, стационарное состояние.',
      ...(c.cooperation === 'full'
        ? ['Все каналы совместно ускоряют одну заявку: суммарная интенсивность обслуживания nμ при k≥1.']
        : ['Независимые каналы: суммарная интенсивность min(k,n)μ.']),
    ],
    probabilities: p,
    metrics: {
      busyChannels: (busy * c.servers) / activeServers,
      ...(c.queueCapacity !== null
        ? { admissionProbability: attemptedRate ? effective / attemptedRate : 0 }
        : {}),
      ...(c.population ? { meanOutside: Math.max(0, c.population - L) } : {}),
      meanQueueLength: Lq,
      meanSystemSize: L,
      meanQueue: Lq,
      meanSystem: L,
      utilization: busy / activeServers,
      idleProbability: p[0],
      throughput: effective,
      rejectionProbability: blocked,
      meanWaitingTime: effective ? Lq / effective : 0,
      meanSojournTime: effective ? L / effective : 0,
      meanWait: effective ? Lq / effective : 0,
      meanSojourn: effective ? L / effective : 0,
      waitedProbability: admissionRate > 0 ? waitedRate / admissionRate : 0,
    },
  };
}

/** Course-specific exact scalar relations; distinct from classical queue metrics. */
export function courseTheory(input = {}) {
  const c = validateConfig(input),
    result = {};
  if (c.arrivalSchedule.length || c.serviceSchedule.length) return result;
  if (c.serviceTimeout !== null && c.serviceDistribution.type === 'exponential') {
    const rate = c.serviceRate * (c.cooperation === 'full' ? c.servers : 1);
    const interrupted = Math.exp(-rate * c.serviceTimeout);
    result.timeout = {
      completeProbability: 1 - interrupted,
      timeoutProbability: interrupted,
      meanActualServiceTime: (1 - interrupted) / rate,
      assumptions:
        'Экспоненциальное требуемое время обслуживания; лимит T отсчитывается по фактической работе канала.',
    };
  }
  if (c.errorProbability > 0) {
    const q = 1 - c.errorProbability;
    result.errors = {
      meanAttempts: 1 / q,
      effectiveLoad: c.arrivalRate / (c.servers * c.serviceRate * q),
      eventualSuccessProbability: 1,
      assumptions:
        'Независимые ошибки, неограниченное число повторов; вероятность итогового успеха 1 только при p<1. Для открытой очереди стационарность требует эффективную нагрузку <1.',
    };
  }
  if (c.cooperation === 'standard')
    result.cooperation = {
      rates: Array.from({ length: c.servers + 2 }, (_, k) => Math.min(k, c.servers) * c.serviceRate),
      description: 'Интенсивность выхода при k заявках: min(k,n)μ.',
    };
  else
    result.cooperation = {
      rates: Array.from({ length: c.servers + 2 }, (_, k) => (k > 0 ? c.servers * c.serviceRate : 0)),
      description: 'Интенсивность выхода при k≥1: nμ (полная совместная работа).',
    };
  return result;
}
