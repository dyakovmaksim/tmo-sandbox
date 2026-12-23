import { labSix } from './lab-six.js';

function truncatedDistribution(c) {
  const { arrivalRate: l, serviceRate: u, servers: n } = c;
  const weights = [1];
  for (let k = 1; k <= 10; k++) weights.push((weights[k - 1] * l) / (u * Math.min(k, n)));
  const sum = weights.reduce((a, b) => a + b, 0),
    p = weights.map((w) => w / sum);
  const meanSystem = p.reduce((a, v, k) => a + k * v, 0);
  const meanQueue = p.reduce((a, v, k) => a + Math.max(k - n, 0) * v, 0);
  return {
    probabilities: p,
    values: {
      idleProbability: p[0],
      waitedProbability: p.slice(n).reduce((a, b) => a + b, 0),
      meanSystem,
      meanQueue,
      meanWait: meanQueue / l,
      meanSojourn: meanSystem / l,
    },
  };
}

// Stationary formulas are never estimated from the sample path.
export function resultModes(c, a, presetId) {
  const modes = [];
  const add = (id, name, values, note, probabilities) =>
    modes.push({ id, name, values, note, probabilities });
  const book = labSix(c);
  if (book) {
    const { idleProbability, utilization, meanSystem, meanQueue, throughput, meanSojourn, meanWait } =
      book.metrics;
    add(
      'book',
      'Биномиальная оценка',
      {
        throughput,
        utilization,
        idleProbability,
        meanOutside: c.population - meanSystem,
        meanSystem,
        meanQueue,
        meanSojourn,
        meanWait,
      },
      'P₀ = (1 + ω/μ)⁻ᴺ. Это приближение с биномиальными весами. Для одного канала используйте «Баланс».',
      book.probabilities,
    );
  }
  if (
    presetId === 'cooperation' &&
    c.servers <= 10 &&
    a?.metrics &&
    !c.population &&
    c.queueCapacity === null &&
    c.cooperation === 'standard'
  ) {
    const cut = truncatedDistribution(c);
    const addCut = () =>
      add(
        'cut',
        'До k = 10',
        cut.values,
        'Вероятности нормированы на состояниях 0…10. Для Pож учитываем k ≥ n. Время Wq = Lq/λ.',
        cut.probabilities,
      );
    add(
      'exact',
      'Весь ряд',
      a.metrics,
      'Формула Эрланга C для неограниченной очереди. Время ожидания учитывает все состояния.',
      a.probabilities,
    );
    addCut();
  } else if (a?.metrics) {
    add(
      'exact',
      book ? 'Баланс' : 'По формулам',
      a.metrics,
      book
        ? 'Переходы по одному каналу с интенсивностью обслуживания μ. Результаты имитации сходятся к этому расчёту.'
        : 'Стационарные значения. Длительность и зерно влияют только на имитацию.',
      a.probabilities,
    );
  } else if (
    !c.population &&
    c.queueCapacity === null &&
    !c.patienceRate &&
    !c.breakdownRate &&
    c.discipline === 'fifo' &&
    !c.arrivalSchedule.length &&
    !c.serviceSchedule.length &&
    c.arrivalDistribution.type === 'exponential' &&
    c.serviceDistribution.type === 'exponential'
  ) {
    const { arrivalRate: l, serviceRate: u, errorProbability: p, serviceTimeout: T, servers: n } = c;
    if (T && !p) {
      const rate = c.cooperation === 'full' ? n * u : u;
      const completeShare = -Math.expm1(-rate * T),
        timeoutShare = Math.exp(-rate * T),
        meanServiceTime = completeShare / rate;
      const utilization = (l * completeShare) / (n * u);
      const values = { completeShare, timeoutShare, meanServiceTime };
      if (utilization < 1)
        Object.assign(values, {
          throughput: l * completeShare,
          interruptionRate: l * timeoutShare,
          utilization,
        });
      add(
        'exact',
        'По формулам',
        values,
        utilization < 1
          ? 'Лимит T действует только во время обслуживания. Потоки завершений и прерываний в сумме дают λ.'
          : 'При этой нагрузке стационарной очереди нет. Показаны только свойства одной попытки.',
      );
    }
    if (p && !T && n === 1) {
      const q = 1 - p,
        capacity = u * q,
        rho = l / capacity;
      const values = { successShare: q, attemptsPerSuccess: 1 / q, repeatsPerSuccess: p / q };
      if (capacity > l)
        Object.assign(values, {
          utilization: rho,
          meanSystem: l / (capacity - l),
          meanSojourn: 1 / (capacity - l),
          throughput: l,
          idleProbability: 1 - rho,
        });
      add(
        'exact',
        'По формулам',
        values,
        capacity > l
          ? 'W включает ожидание и обслуживание всех повторов. Эффективная скорость успешных завершений равна μ(1 − p).'
          : 'При λ ≥ μ(1 − p) стационарные L и W не существуют.',
      );
    }
  }
  if (
    presetId === 'errors' &&
    !c.errorProbability &&
    a?.metrics &&
    c.queueCapacity === null &&
    !c.population
  ) {
    Object.assign(modes[0], {
      values: { successShare: 1, attemptsPerSuccess: 1, repeatsPerSuccess: 0, ...a.metrics },
    });
  }
  if (book && modes.length === 2) modes.reverse();
  return modes;
}

// Use the same probability law in the derivation, export and state table.
export function methodRows(c, mode) {
  if (mode.id === 'book') return labSix(c).rows;
  if (mode.id !== 'cut') return null;
  const v = mode.values;
  return [
    ['Приведённая интенсивность ρ', 'λ/μ', c.arrivalRate / c.serviceRate, ''],
    ['Нагрузка на канал', 'λ/(nμ)', c.arrivalRate / (c.servers * c.serviceRate), ''],
    ['Сумма весов', 'Σ bₖ, k = 0…10', 1 / v.idleProbability, ''],
    ['Простой P₀', '1 / Σ bₖ', v.idleProbability, '%'],
    ['Ожидание Pож', 'Σ Pₖ, k = n…10', v.waitedProbability, '%'],
    [
      'Очередь уже есть',
      'Σ Pₖ, k = n+1…10',
      mode.probabilities.slice(c.servers + 1).reduce((a, b) => a + b, 0),
      '%',
    ],
    ['Очередь Lq', 'Σ max(k−n,0)Pₖ', v.meanQueue, 'заявок'],
    ['В системе L', 'Σ kPₖ', v.meanSystem, 'заявок'],
    ['Ожидание Wq', 'Lq/λ', v.meanWait, 'ч'],
    ['В системе W', 'L/λ', v.meanSojourn, 'ч'],
  ];
}
