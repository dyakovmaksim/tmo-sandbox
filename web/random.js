import { parseArrivalCsv } from './arrival-csv.js';
/** Seeded, independent random streams and nonnegative variates (hours for duration). */
const h32 = (value) => {
  let h = 2166136261;
  for (const c of String(value)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const pos = (x, label) => {
  const v = Number(x);
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: ожидается положительное число`);
  return v;
};
const nn = (x, label) => {
  const v = Number(x);
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: ожидается неотрицательное число`);
  return v;
};
export function createRng(seed = 42, stream = 0) {
  if (!Number.isSafeInteger(Number(seed))) throw new RangeError('seed должен быть целым');
  const root = (Number(seed) >>> 0) ^ h32(stream);
  let state = root >>> 0,
    spare = null;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return v;
    }
    const r = Math.sqrt(-2 * Math.log(Math.max(Number.MIN_VALUE, uniform()))),
      a = 2 * Math.PI * uniform();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
  return { uniform, normal, fork: (key) => createRng(root, h32(key)), seed: root };
}
const U = (rng) => Math.max(Number.MIN_VALUE, rng.uniform());
const choose = (weights, n, rng) => {
  if (!weights) return Math.min(n - 1, Math.floor(rng.uniform() * n));
  const total = weights.reduce((a, b) => a + Number(b), 0);
  let r = rng.uniform() * total;
  for (let i = 0; i < n; i++) if ((r -= Number(weights[i])) < 0) return i;
  return n - 1;
};
function weights(w, n) {
  if (w == null) return;
  if (
    !Array.isArray(w) ||
    w.length !== n ||
    w.some((v) => !Number.isFinite(Number(v)) || v < 0) ||
    !Number.isFinite(w.reduce((a, b) => a + Number(b), 0)) ||
    w.reduce((a, b) => a + Number(b), 0) <= 0
  )
    throw new RangeError('Некорректные веса');
}
const duration = new Set([
  'exponential',
  'deterministic',
  'uniform',
  'normal',
  'truncatedNormal',
  'lognormal',
  'erlang',
  'gamma',
  'weibull',
  'pareto',
  'triangular',
  'hyperexponential',
  'phaseType',
  'empirical',
  'mixture',
]);
const count = new Set([
  'deterministic',
  'geometric',
  'bernoulli',
  'poisson',
  'binomial',
  'empirical',
  'mixture',
]);
export function validateDistribution(input, kind = 'duration') {
  const s = typeof input === 'string' ? { type: input } : input;
  if (!s || typeof s !== 'object' || !s.type) throw new TypeError('Нужно задать тип распределения');
  if (!(kind === 'duration' ? duration : count).has(s.type))
    throw new RangeError(`Закон ${s.type} не подходит для ${kind}`);
  const t = s.type;
  if (t === 'exponential') pos(s.rate ?? 1 / (s.mean ?? 1), 'rate');
  if (t === 'deterministic') {
    const value = nn(s.value ?? s.mean ?? 0, 'value');
    if (kind === 'count' && !Number.isSafeInteger(value))
      throw new RangeError('Количество должно быть целым');
  }
  if (t === 'uniform') {
    const a = nn(s.min ?? 0, 'min'),
      b = nn(s.max ?? (s.mean ? 2 * s.mean : 1), 'max');
    if (b < a) throw new RangeError('max < min');
  }
  if (t === 'normal' || t === 'truncatedNormal') {
    pos(s.sd ?? 1, 'sd');
    if (!Number.isFinite(Number(s.mean ?? 1))) throw new RangeError('mean: ожидается конечное число');
    nn(s.min ?? 0, 'min');
  }
  if (t === 'lognormal') {
    pos(s.sigma ?? 1, 'sigma');
    if (!Number.isFinite(Number(s.mu ?? 0))) throw new RangeError('μ должно быть конечным');
  }
  if (t === 'erlang') {
    const k = Number(s.shape ?? 2);
    if (!Number.isInteger(k) || k < 1 || k > 100) throw new RangeError('shape: 1…100');
    pos(s.rate ?? k / (s.mean ?? k), 'rate');
  }
  if (t === 'gamma') {
    pos(s.shape ?? 2, 'shape');
    pos(s.scale ?? (s.mean ? Number(s.mean) / Number(s.shape ?? 2) : 1), 'scale');
  }
  if (t === 'weibull') {
    pos(s.shape ?? 2, 'shape');
    pos(s.scale ?? 1, 'scale');
  }
  if (t === 'pareto') {
    pos(s.min ?? 1, 'min');
    pos(s.shape ?? 2, 'shape');
  }
  if (t === 'triangular') {
    const a = nn(s.min ?? 0, 'min'),
      b = nn(s.max ?? 1, 'max'),
      c = nn(s.mode ?? (a + b) / 2, 'mode');
    if (a > b || c < a || c > b) throw new RangeError('Треугольное: min ≤ mode ≤ max');
  }
  if (['geometric', 'bernoulli', 'binomial'].includes(t)) {
    const p = Number(s.p ?? 0.5);
    if (!Number.isFinite(p) || p < 0 || p > 1 || (t === 'geometric' && p === 0))
      throw new RangeError('p: (0,1]');
  }
  if (t === 'binomial') {
    const n = Number(s.n ?? 1);
    if (!Number.isInteger(n) || n < 0 || n > 100000) throw new RangeError('n: 0…100000');
  }
  if (t === 'poisson') {
    const l = nn(s.lambda ?? s.mean ?? 1, 'lambda');
    if (l > 100000) throw new RangeError('lambda > 100000');
  }
  if (t === 'hyperexponential') {
    if (!Array.isArray(s.rates) || s.rates.length < 2) throw new RangeError('Нужны ≥2 интенсивности');
    s.rates.forEach((v) => pos(v, 'rate'));
    weights(s.weights, s.rates.length);
  }
  if (t === 'phaseType') {
    if (!Array.isArray(s.initial) || !Array.isArray(s.generator))
      throw new RangeError('PH: нужны матрица и начальный вектор');
    const n = s.initial.length;
    if (!Number.isInteger(n) || n < 1 || n > 20 || s.generator?.length !== n)
      throw new RangeError('PH: initial/generator размерности 1…20');
    weights(s.initial, n);
    s.generator.forEach((row, i) => {
      if (!Array.isArray(row) || row.length !== n || !(row[i] < 0))
        throw new RangeError('PH: неверная строка');
      let sum = 0;
      row.forEach((v, j) => {
        if (!Number.isFinite(v) || (i !== j && v < 0))
          throw new RangeError('PH: неверная интенсивность');
        sum += v;
      });
      if (sum > 1e-10) throw new RangeError('PH: сумма строки > 0');
    });
    const exits = s.generator.map((row) => row.reduce((a, b) => a + b, 0) < 0);
    for (let k = 0; k < n; k++)
      for (let i = 0; i < n; i++)
        if (!exits[i]) exits[i] = s.generator[i].some((v, j) => v > 0 && exits[j]);
    if (exits.includes(false)) throw new RangeError('PH: из каждой фазы должен быть путь к поглощению');
  }
  if (t === 'empirical') {
    if (!Array.isArray(s.values) || !s.values.length || s.values.length > 100000)
      throw new RangeError('Выборка: 1…100000');
    s.values.forEach((v) => {
      nn(v, 'value');
      if (kind === 'count' && !Number.isInteger(v)) throw new RangeError('Количество должно быть целым');
    });
    weights(s.weights, s.values.length);
  }
  if (t === 'mixture') {
    if (!Array.isArray(s.components) || s.components.length < 2 || s.components.length > 20)
      throw new RangeError('Смесь: 2…20 компонент');
    weights(s.weights, s.components.length);
    s.components.forEach((v) => validateDistribution(v, kind));
  }
  return s;
}
function gamma(k, scale, rng) {
  if (k < 1) return gamma(k + 1, scale, rng) * U(rng) ** (1 / k);
  const d = k - 1 / 3,
    c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 10000; i++) {
    const z = rng.normal(),
      v = (1 + c * z) ** 3;
    if (v <= 0) continue;
    const q = rng.uniform();
    if (q < 1 - 0.0331 * z ** 4 || Math.log(q) < 0.5 * z * z + d * (1 - v + Math.log(v)))
      return d * v * scale;
  }
  throw new Error('Гамма: не удалось сгенерировать значение');
}
export function sampleDistribution(spec, rng, kind = 'duration') {
  return drawSample(validateDistribution(spec, kind), rng, kind);
}
// A prepared sampler owns its immutable input snapshot. Repeated draws need
// no further scans of empirical samples or phase generators.
export function prepareSampler(spec, kind = 'duration') {
  const checked = validateDistribution(structuredClone(spec), kind);
  return (rng) => drawSample(checked, rng, kind);
}
function drawSample(s, rng, kind) {
  if (!rng?.uniform) throw new TypeError('Нужен RNG');
  let x;
  switch (s.type) {
    case 'exponential':
      x = -Math.log(U(rng)) / Number(s.rate ?? 1 / (s.mean ?? 1));
      break;
    case 'deterministic':
      x = Number(s.value ?? s.mean ?? 0);
      break;
    case 'uniform':
      x =
        Number(s.min ?? 0) +
        rng.uniform() * (Number(s.max ?? (s.mean ? 2 * s.mean : 1)) - Number(s.min ?? 0));
      break;
    case 'normal':
    case 'truncatedNormal': {
      const mean = Number(s.mean ?? 1),
        sd = Number(s.sd ?? 1),
        min = Number(s.min ?? 0);
      for (let i = 0; i < 10000; i++) {
        x = mean + sd * rng.normal();
        if (x >= min) break;
      }
      if (x < min) throw new Error('Не удалось усечь нормальное распределение');
      break;
    }
    case 'lognormal':
      x = Math.exp(Number(s.mu ?? 0) + Number(s.sigma ?? 1) * rng.normal());
      break;
    case 'erlang': {
      const k = Number(s.shape ?? 2),
        rate = Number(s.rate ?? k / (s.mean ?? k));
      x = 0;
      for (let i = 0; i < k; i++) x -= Math.log(U(rng)) / rate;
      break;
    }
    case 'gamma':
      x = gamma(
        Number(s.shape ?? 2),
        Number(s.scale ?? (s.mean ? Number(s.mean) / Number(s.shape ?? 2) : 1)),
        rng,
      );
      break;
    case 'weibull':
      x = Number(s.scale ?? 1) * (-Math.log(U(rng))) ** (1 / Number(s.shape ?? 2));
      break;
    case 'pareto':
      x = Number(s.min ?? 1) / U(rng) ** (1 / Number(s.shape ?? 2));
      break;
    case 'triangular': {
      const a = Number(s.min ?? 0),
        b = Number(s.max ?? 1),
        c = Number(s.mode ?? (a + b) / 2),
        r = rng.uniform();
      x =
        a === b
          ? a
          : r < (c - a) / (b - a)
            ? a + Math.sqrt(r * (b - a) * (c - a))
            : b - Math.sqrt((1 - r) * (b - a) * (b - c));
      break;
    }
    case 'geometric':
      x = Number(s.p ?? 0.5) === 1 ? 1 : Math.ceil(Math.log(U(rng)) / Math.log(1 - Number(s.p ?? 0.5)));
      break;
    case 'bernoulli':
      x = rng.uniform() < Number(s.p ?? 0.5) ? 1 : 0;
      break;
    case 'binomial':
      x = 0;
      for (let i = 0; i < Number(s.n ?? 1); i++) x += rng.uniform() < Number(s.p ?? 0.5);
      break;
    case 'poisson': {
      const l = Number(s.lambda ?? s.mean ?? 1);
      x = 0;
      let left = l;
      while (left > 0) {
        const part = Math.min(20, left),
          limit = Math.exp(-part);
        let p = 1,
          k = 0;
        do {
          k++;
          p *= rng.uniform();
        } while (p > limit);
        x += k - 1;
        left -= part;
      }
      break;
    }
    case 'hyperexponential':
      x = -Math.log(U(rng)) / Number(s.rates[choose(s.weights, s.rates.length, rng)]);
      break;
    case 'phaseType': {
      let i = choose(s.initial, s.initial.length, rng);
      x = 0;
      for (let step = 0; step < 100000; step++) {
        const row = s.generator[i],
          rate = -row[i];
        x += -Math.log(U(rng)) / rate;
        let r = rng.uniform() * rate,
          next = -1;
        for (let j = 0; j < row.length; j++)
          if (j !== i) {
            r -= row[j];
            if (r < 0) {
              next = j;
              break;
            }
          }
        if (next < 0) break;
        i = next;
        if (step === 99999) throw new Error('PH: поглощение не достигнуто');
      }
      break;
    }
    case 'empirical':
      x = Number(s.values[choose(s.weights, s.values.length, rng)]);
      break;
    case 'mixture':
      x = sampleDistribution(s.components[choose(s.weights, s.components.length, rng)], rng, kind);
      break;
    default:
      throw new Error('Неизвестный закон');
  }
  if (!Number.isFinite(x) || x < 0)
    throw new RangeError('Получено отрицательное или бесконечное значение');
  return x;
}
const erf = (x) => {
  const sign = Math.sign(x),
    a = Math.abs(x),
    t = 1 / (1 + 0.3275911 * a);
  return (
    sign *
    (1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-a * a))
  );
};
const factorial = (n) => {
  let v = 1;
  for (let i = 2; i <= n; i++) v *= i;
  return v;
};
export function distributionPdf(spec, x) {
  const s = validateDistribution(spec);
  if (!Number.isFinite(x) || x < 0) return 0;
  switch (s.type) {
    case 'exponential': {
      const r = s.rate ?? 1 / (s.mean ?? 1);
      return r * Math.exp(-r * x);
    }
    case 'uniform': {
      const a = s.min ?? 0,
        b = s.max ?? (s.mean ? 2 * s.mean : 1);
      return b === a ? null : x >= a && x <= b ? 1 / (b - a) : 0;
    }
    case 'normal':
    case 'truncatedNormal': {
      if (x < (s.min ?? 0)) return 0;
      const m = s.mean ?? 1,
        sd = s.sd ?? 1,
        z = (x - m) / sd,
        base = Math.exp((-z * z) / 2) / (sd * Math.sqrt(2 * Math.PI));
      return base / (0.5 * (1 - erf(((s.min ?? 0) - m) / (sd * Math.SQRT2))));
    }
    case 'lognormal':
      return x > 0
        ? Math.exp(-((Math.log(x) - (s.mu ?? 0)) ** 2) / (2 * (s.sigma ?? 1) ** 2)) /
            (x * (s.sigma ?? 1) * Math.sqrt(2 * Math.PI))
        : 0;
    case 'erlang': {
      const k = s.shape ?? 2,
        r = s.rate ?? k / (s.mean ?? k);
      return x === 0 && k > 1 ? 0 : (r ** k * x ** (k - 1) * Math.exp(-r * x)) / factorial(k - 1);
    }
    case 'weibull': {
      const k = s.shape ?? 2,
        l = s.scale ?? 1;
      return x ? (k / l) * (x / l) ** (k - 1) * Math.exp(-((x / l) ** k)) : k === 1 ? 1 / l : 0;
    }
    case 'pareto': {
      const a = s.min ?? 1,
        k = s.shape ?? 2;
      return x >= a ? (k * a ** k) / x ** (k + 1) : 0;
    }
    case 'triangular': {
      const a = s.min ?? 0,
        b = s.max ?? 1,
        c = s.mode ?? (a + b) / 2;
      if (a === b) return null;
      if (x < a || x > b) return 0;
      return x < c || c === b
        ? (2 * (x - a)) / ((b - a) * (c - a))
        : (2 * (b - x)) / ((b - a) * (b - c));
    }
    case 'hyperexponential': {
      const w = s.weights ?? s.rates.map(() => 1),
        total = w.reduce((a, b) => a + b, 0);
      return s.rates.reduce((v, r, i) => v + (w[i] / total) * r * Math.exp(-r * x), 0);
    }
    case 'mixture': {
      const w = s.weights ?? s.components.map(() => 1),
        total = w.reduce((a, b) => a + b, 0);
      let sum = 0;
      for (let i = 0; i < s.components.length; i++) {
        const density = distributionPdf(s.components[i], x);
        if (density === null) return null;
        sum += (w[i] / total) * density;
      }
      return sum;
    }
    default:
      return null;
  }
}
export function distributionCdf(spec, x) {
  const s = validateDistribution(spec);
  if (x < 0) return 0;
  switch (s.type) {
    case 'deterministic':
      return x >= Number(s.value ?? s.mean ?? 0) ? 1 : 0;
    case 'empirical': {
      const w = s.weights ?? s.values.map(() => 1),
        total = w.reduce((a, b) => a + Number(b), 0);
      return s.values.reduce((a, v, i) => a + (Number(v) <= x ? Number(w[i]) / total : 0), 0);
    }
    case 'exponential':
      return 1 - Math.exp(-(s.rate ?? 1 / (s.mean ?? 1)) * x);
    case 'uniform': {
      const a = s.min ?? 0,
        b = s.max ?? (s.mean ? 2 * s.mean : 1);
      return b > a ? Math.max(0, Math.min(1, (x - a) / (b - a))) : x >= a ? 1 : 0;
    }
    case 'normal':
    case 'truncatedNormal': {
      const m = s.mean ?? 1,
        sd = s.sd ?? 1,
        min = s.min ?? 0;
      if (x < min) return 0;
      const F = (z) => 0.5 * (1 + erf((z - m) / (sd * Math.SQRT2)));
      return (F(x) - F(min)) / (1 - F(min));
    }
    case 'lognormal':
      return x <= 0 ? 0 : 0.5 * (1 + erf((Math.log(x) - (s.mu ?? 0)) / ((s.sigma ?? 1) * Math.SQRT2)));
    case 'erlang': {
      const k = s.shape ?? 2,
        r = s.rate ?? k / (s.mean ?? k);
      let sum = 0,
        term = 1;
      for (let i = 0; i < k; i++) {
        if (i) term *= (r * x) / i;
        sum += term;
      }
      return Math.max(0, Math.min(1, 1 - Math.exp(-r * x) * sum));
    }
    case 'weibull':
      return 1 - Math.exp(-((x / (s.scale ?? 1)) ** (s.shape ?? 2)));
    case 'pareto':
      return x < (s.min ?? 1) ? 0 : 1 - ((s.min ?? 1) / x) ** (s.shape ?? 2);
    case 'triangular': {
      const a = s.min ?? 0,
        b = s.max ?? 1,
        c = s.mode ?? (a + b) / 2;
      if (x < a) return 0;
      if (x >= b) return 1;
      if (a === b) return 1;
      return x < c ? (x - a) ** 2 / ((b - a) * (c - a)) : 1 - (b - x) ** 2 / ((b - a) * (b - c));
    }
    case 'hyperexponential': {
      const w = s.weights ?? s.rates.map(() => 1),
        total = w.reduce((a, b) => a + b, 0);
      return s.rates.reduce((v, r, i) => v + (w[i] / total) * (1 - Math.exp(-r * x)), 0);
    }
    case 'mixture': {
      const w = s.weights ?? s.components.map(() => 1),
        total = w.reduce((a, b) => a + b, 0);
      return s.components.reduce((v, c, i) => v + (w[i] / total) * distributionCdf(c, x), 0);
    }
    default:
      return null;
  }
}
/** Probability mass function for integer-valued count distributions. */
export function distributionPmf(spec, k) {
  const s = validateDistribution(spec, 'count');
  if (!Number.isInteger(k) || k < 0) return 0;
  switch (s.type) {
    case 'deterministic':
      return k === Number(s.value ?? s.mean ?? 0) ? 1 : 0;
    case 'bernoulli':
      return k === 1 ? Number(s.p ?? 0.5) : k === 0 ? 1 - Number(s.p ?? 0.5) : 0;
    case 'geometric':
      return k >= 1 ? Number(s.p ?? 0.5) * (1 - Number(s.p ?? 0.5)) ** (k - 1) : 0;
    case 'poisson': {
      const l = Number(s.lambda ?? s.mean ?? 1);
      if (l === 0) return k === 0 ? 1 : 0;
      let log = -l + k * Math.log(l);
      for (let i = 2; i <= k; i++) log -= Math.log(i);
      return Math.exp(log);
    }
    case 'binomial': {
      const n = Number(s.n ?? 1),
        p = Number(s.p ?? 0.5);
      if (k > n) return 0;
      if (p === 0) return k === 0 ? 1 : 0;
      if (p === 1) return k === n ? 1 : 0;
      let log = k * Math.log(p) + (n - k) * Math.log(1 - p);
      for (let i = 1; i <= k; i++) log += Math.log(n - k + i) - Math.log(i);
      return Math.exp(log);
    }
    case 'empirical': {
      const w = s.weights ?? s.values.map(() => 1),
        total = w.reduce((a, b) => a + Number(b), 0);
      return s.values.reduce((a, v, i) => a + (Number(v) === k ? Number(w[i]) / total : 0), 0);
    }
    case 'mixture': {
      const w = s.weights ?? s.components.map(() => 1),
        total = w.reduce((a, b) => a + Number(b), 0);
      return s.components.reduce((a, c, i) => a + (Number(w[i]) / total) * distributionPmf(c, k), 0);
    }
    default:
      return null;
  }
}
export function countCdf(spec, k) {
  if (k < 0) return 0;
  const s = validateDistribution(spec, 'count'),
    n = Math.floor(k);
  if (s.type === 'geometric') return 1 - (1 - Number(s.p ?? 0.5)) ** n;
  if (s.type === 'deterministic') return n >= Number(s.value ?? s.mean ?? 0) ? 1 : 0;
  if (s.type === 'empirical') {
    const w = s.weights ?? s.values.map(() => 1),
      total = w.reduce((a, b) => a + Number(b), 0);
    return s.values.reduce((a, v, i) => a + (Number(v) <= n ? Number(w[i]) / total : 0), 0);
  }
  if (s.type === 'mixture') {
    const w = s.weights ?? s.components.map(() => 1),
      total = w.reduce((a, b) => a + Number(b), 0);
    let sum = 0;
    for (let i = 0; i < s.components.length; i++) {
      const c = countCdf(s.components[i], n);
      if (c === null) return null;
      sum += (Number(w[i]) / total) * c;
    }
    return sum;
  }
  // Avoid quadratic work or an inaccurate tail when the requested range is extreme.
  if (
    n > 2000 ||
    (s.type === 'poisson' && Number(s.lambda ?? s.mean ?? 1) > 700) ||
    (s.type === 'binomial' && Number(s.n ?? 1) > 2000)
  )
    return null;
  let total = 0;
  for (let i = 0; i <= n; i++) total += distributionPmf(s, i);
  return Math.min(1, total);
}
export function validateFlow(f) {
  if (!f || typeof f !== 'object') throw new RangeError('Задайте тип потока.');
  if (f.type === 'poisson') pos(f.rate ?? 1, 'λ');
  else if (f.type === 'periodic') pos(f.period ?? 1, 'Период');
  else if (f.type === 'renewal') validateDistribution(f.interval);
  else if (f.type === 'nhpp') {
    if (!Array.isArray(f.segments) || !f.segments.length)
      throw new RangeError('NHPP: задайте интервалы.');
    let previous = 0;
    for (const segment of f.segments) {
      if (
        !Number.isFinite(segment?.until) ||
        segment.until <= previous ||
        !Number.isFinite(segment.rate) ||
        segment.rate < 0
      )
        throw new RangeError(
          'NHPP: границы интервалов должны возрастать, а интенсивности быть неотрицательными.',
        );
      previous = segment.until;
    }
  } else if (f.type === 'hawkes') {
    pos(f.baseRate ?? f.rate ?? 1, 'λ');
    if (nn(f.alpha ?? 0.2, 'α') >= pos(f.beta ?? 1, 'β'))
      throw new RangeError('Для стационарного процесса Хоукса требуется α < β.');
  } else if (['map', 'bmap', 'mmpp'].includes(f.type)) {
    const mm = f.type === 'mmpp',
      base = mm ? f.transitions : f.D0,
      n = base?.length,
      mode = f.initialMode ?? 0;
    const arrivals = mm ? [] : f.type === 'map' ? [f.D1] : f.Dk;
    if (
      !Array.isArray(base) ||
      !n ||
      n > 30 ||
      !Number.isInteger(mode) ||
      mode < 0 ||
      mode >= n ||
      !Array.isArray(arrivals) ||
      (!mm && !arrivals.length)
    )
      throw new RangeError('Неверные размерности матриц или начальный режим.');
    if (mm && (!Array.isArray(f.rates) || f.rates.length !== n))
      throw new RangeError('MMPP: неверные интенсивности.');
    for (const matrix of [base, ...arrivals])
      if (
        !Array.isArray(matrix) ||
        matrix.length !== n ||
        matrix.some((row) => !Array.isArray(row) || row.length !== n)
      )
        throw new RangeError('Нужны квадратные матрицы одной размерности.');
    for (let i = 0; i < n; i++) {
      let total = mm ? nn(f.rates[i], 'λ') : 0;
      for (let j = 0; j < n; j++) {
        if (i !== j) total += nn(base[i][j], 'Переход');
        for (const matrix of arrivals) total += nn(matrix[i][j], 'Интенсивность поступлений');
      }
      if (
        !Number.isFinite(total) ||
        (!mm && Math.abs(total - pos(-base[i][i], '−D0ᵢᵢ')) > 1e-8 * Math.max(1, total))
      )
        throw new RangeError('Нарушен баланс интенсивностей в строке ' + (i + 1));
    }
  } else if (f.type === 'schedule' || f.type === 'csv') {
    if (f.times == null) {
      if (typeof f.csv !== 'string') throw new RangeError('Задайте времена поступлений.');
      return parseArrivalCsv(f.csv);
    }
    if (!Array.isArray(f.times) || f.times.some((t) => !Number.isFinite(t) || t < 0))
      throw new RangeError('Неверные времена поступления.');
    return [...f.times].sort((a, b) => a - b);
  } else throw new RangeError('Неизвестный поток');
}
/** Sorted exogenous arrival times. Each item is a number in [0,horizon]. */
export function sampleArrivalTimes(flow, rng, horizon = 100, maxEvents = 100000) {
  const f = flow || { type: 'poisson', rate: 1 };
  pos(horizon, 'horizon');
  if (!Number.isInteger(maxEvents) || maxEvents < 1 || maxEvents > 1e6)
    throw new RangeError('maxEvents: 1…1e6');
  const schedule = validateFlow(f);
  const out = [];
  let t = 0,
    mode = Number(f.initialMode ?? 0),
    intensity = Number(f.baseRate ?? f.rate ?? 1),
    last = 0;
  const add = (when, size = 1) => {
    if (when > horizon) return false;
    for (let i = 0; i < size && out.length < maxEvents; i++) out.push(when);
    return out.length < maxEvents;
  };
  if (schedule) {
    for (const at of schedule) {
      if (at > horizon || !add(at)) break;
    }
    return out;
  }
  // Generate each Poisson segment independently. Quiet intervals consume
  // neither proposal budget nor arrival slots.
  if (f.type === 'nhpp') {
    for (const { until, rate } of f.segments) {
      const end = Math.min(horizon, until);
      if (rate > 0)
        while (out.length < maxEvents) {
          t -= Math.log(U(rng)) / rate;
          if (t >= end) break;
          out.push(t);
        }
      if (end === horizon || out.length >= maxEvents) break;
      t = end;
    }
    return out;
  }
  const renew = f.type === 'renewal' ? prepareSampler(f.interval) : null;
  const maxSteps = Math.max(10000, maxEvents * 10);
  for (let k = 0; out.length < maxEvents && t < horizon; k++) {
    if (k >= maxSteps)
      throw new RangeError(
        'Слишком много внутренних переходов потока. Проверьте интенсивности или сократите горизонт.',
      );
    if (f.type === 'poisson' || f.type === 'renewal' || f.type === 'periodic') {
      const interval =
        f.type === 'poisson'
          ? sampleDistribution({ type: 'exponential', rate: f.rate ?? 1 }, rng)
          : f.type === 'periodic'
            ? pos(f.period ?? 1, 'period')
            : renew(rng);
      if (interval <= 0) throw new RangeError('Нулевой межприход создаёт бесконечный поток');
      t += interval;
      if (!add(t)) break;
      continue;
    }
    if (f.type === 'map' || f.type === 'bmap') {
      const D0 = f.D0,
        Ds = f.type === 'map' ? [f.D1] : f.Dk;
      const n = D0?.length;
      if (
        !Number.isInteger(n) ||
        n < 1 ||
        n > 30 ||
        !Array.isArray(Ds) ||
        !Ds.length ||
        Ds.some((D) => D?.length !== n)
      )
        throw new RangeError('MAP/BMAP: нужны D0 и D1 либо Dk одинаковой размерности');
      if (mode < 0 || mode >= n) throw new RangeError('Неверный начальный режим');
      const row = D0[mode],
        rate = -Number(row?.[mode]);
      pos(rate, '−D0ᵢᵢ');
      let transitions = [],
        sum = 0;
      for (let j = 0; j < n; j++)
        if (j !== mode) {
          const v = nn(row?.[j], 'D0');
          transitions.push({ to: j, count: 0, rate: v });
          sum += v;
        }
      Ds.forEach((D, b) => {
        if (!Array.isArray(D[mode]) || D[mode].length !== n) throw new RangeError('Неверная строка Dk');
        for (let j = 0; j < n; j++) {
          const v = nn(D[mode][j], 'Dk');
          transitions.push({ to: j, count: b + 1, rate: v });
          sum += v;
        }
      });
      if (Math.abs(sum - rate) > 1e-8 * Math.max(1, rate))
        throw new RangeError('MAP/BMAP: сумма интенсивностей строки должна равняться −D0ᵢᵢ');
      t += sampleDistribution({ type: 'exponential', rate }, rng);
      if (t > horizon) break;
      let draw = rng.uniform() * rate,
        choice = transitions.at(-1);
      for (const tr of transitions) {
        draw -= tr.rate;
        if (draw < 0) {
          choice = tr;
          break;
        }
      }
      mode = choice.to;
      if (choice.count && !add(t, choice.count)) break;
      continue;
    }
    if (f.type === 'mmpp') {
      const rates = f.rates,
        trans = f.transitions;
      if (
        !Array.isArray(rates) ||
        !Array.isArray(trans) ||
        rates.length !== trans.length ||
        !rates.length
      )
        throw new RangeError('MMPP: rates/transitions');
      const arrival = nn(rates[mode], 'rate'),
        row = trans[mode];
      if (!Array.isArray(row) || row.length !== rates.length) throw new RangeError('Неверная матрица');
      const move = row.reduce((sum, v, i) => sum + (i === mode ? 0 : nn(v, 'rate')), 0),
        total = arrival + move;
      if (total <= 0) break;
      t += sampleDistribution({ type: 'exponential', rate: total }, rng);
      if (t > horizon) break;
      let r = rng.uniform() * total;
      if (r < arrival) {
        if (!add(t)) break;
      } else {
        r -= arrival;
        for (let i = 0; i < row.length; i++)
          if (i !== mode) {
            r -= row[i];
            if (r < 0) {
              mode = i;
              break;
            }
          }
      }
      continue;
    }
    if (f.type === 'hawkes') {
      const base = pos(f.baseRate ?? f.rate ?? 1, 'baseRate'),
        alpha = nn(f.alpha ?? 0.2, 'alpha'),
        beta = pos(f.beta ?? 1, 'beta');
      if (alpha >= beta)
        throw new RangeError('Для стационарного процесса Хоукса требуется alpha < beta');
      const bound = Math.max(base, intensity);
      t += sampleDistribution({ type: 'exponential', rate: bound }, rng);
      intensity = base + (intensity - base) * Math.exp(-beta * (t - last));
      last = t;
      if (t > horizon) break;
      if (rng.uniform() < intensity / bound) {
        if (!add(t)) break;
        intensity += alpha;
      }
      continue;
    }
    throw new RangeError('Неизвестный поток');
  }
  return out;
}

// Resolve node-level rates once using the same precedence in DES and analytics.
export function durationSpec(p = {}) {
  const raw = p.distribution;
  const spec = typeof raw === 'string' ? { type: raw } : { ...raw };
  if (!raw) spec.type = 'exponential';
  if (
    p.rate !== undefined &&
    spec.mean === undefined &&
    spec.rate === undefined &&
    spec.value === undefined &&
    ['exponential', 'deterministic', 'erlang', 'gamma', 'uniform'].includes(spec.type)
  )
    spec.mean = 1 / Number(p.rate);
  return spec;
}
