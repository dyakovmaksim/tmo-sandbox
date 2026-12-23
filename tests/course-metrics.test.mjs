import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, validateConfig, theory } from '../web/engine.js';
import { courseMetrics } from '../web/course-metrics.js';

const run = (input, presetId) => {
  const c = validateConfig(input);
  return courseMetrics(c, { throughput: 999999, meanQueueLength: 999999 }, theory(c), presetId);
};
const value = (result, start) => result.rows.find((row) => row[0].startsWith(start))?.[2];

test('all fourteen presets and a custom finite queue return finite theoretical rows', () => {
  for (const [id, preset] of Object.entries(PRESETS)) {
    const result = run(preset, id);
    assert.ok(result.rows.length >= 4, id);
    assert.equal(typeof result.note, 'string', id);
    assert.ok(
      result.rows.every((row) => row.length === 4 && Number.isFinite(row[2])),
      id,
    );
    assert.ok(
      result.rows.every((row) => row[2] !== 999999),
      id,
    );
  }
  assert.ok(
    value(run({ arrivalRate: 2, serviceRate: 1, servers: 3, queueCapacity: 2 }), 'Общая вместимость') ===
      5,
  );
});

test('closed metrics use the stationary balance from theory, not simulation', () => {
  const c = validateConfig({
    ...PRESETS.closed,
    population: 3,
    arrivalRate: 3,
    serviceRate: 9,
    servers: 1,
  });
  const a = theory(c);
  const out = courseMetrics(c, { throughput: 999999 }, a);
  assert.equal(value(out, 'Отношение скоростей'), 3);
  assert.equal(value(out, 'Обратное отношение'), 1 / 3);
  for (const [label, expected] of [
    ['Вероятность пустой', a.metrics.idleProbability],
    ['Загрузка каналов', a.metrics.utilization],
    ['Эффективный поток', a.metrics.throughput],
    ['Среднее число в системе', a.metrics.meanSystemSize],
    ['Средняя длина очереди', a.metrics.meanQueueLength],
    ['Среднее время в системе', a.metrics.meanSojournTime],
    ['Среднее ожидание', a.metrics.meanWaitingTime],
  ])
    assert.equal(value(out, label), expected, label);
  assert.match(out.note, /Pₖ/);
});

test('unstable open queue has no stationary means; practice 7 shows both rho conventions', () => {
  const out = run({ arrivalRate: 4, serviceRate: 1, servers: 3 }, 'cooperation');
  assert.equal(value(out, 'Нагрузка на мощность'), 4 / 3);
  assert.equal(value(out, 'Обозначение ρ'), 4);
  assert.equal(value(out, 'Среднее ожидание'), undefined);
  assert.match(out.note, /неустойчива/);
});

test('timeout, retry, breakdown and Erlang rows are parameter derived', () => {
  const timeout = run(PRESETS.timeout);
  assert.ok(Math.abs(value(timeout, 'Вероятность полного') - (1 - Math.exp(-1.5))) < 1e-12);
  assert.equal(value(run(PRESETS.errors), 'Среднее число попыток'), 1.25);
  assert.ok(Math.abs(value(run(PRESETS.unreliable), 'Готовность канала') - 0.6 / 0.7) < 1e-12);
  assert.equal(value(run(PRESETS.erlang), 'CV² межприхода'), 1 / 3);
});

import { labSix } from '../web/lab-six.js';
import { simulate } from '../web/engine.js';
import { primaryKeys } from '../web/preset-view.js';
const near = (x, y, t = 1e-10) => assert.ok(Math.abs(x - y) < t, x + ' ≠ ' + y);

test('practice 6 variant 4 distinguishes the worksheet, single-server balance and simulation', () => {
  const c = validateConfig(PRESETS.closed),
    t = theory(c),
    book = labSix(c);
  near(book.probabilities[0], 27 / 64);
  near(book.rows[5][2], 5.203125);
  near(t.probabilities[0], 9 / 26);
  for (let k = 1; k <= c.population; k++)
    near(t.probabilities[k] * 9, t.probabilities[k - 1] * (4 - k) * 3);
  near(t.metrics.throughput, 9 * (1 - 9 / 26));
  near(t.metrics.throughput, (3 - t.metrics.meanSystem) * 3);
  const m = simulate({ ...c, duration: 4500 }).metrics;
  near(m.idleProbability, 9 / 26, 0.02);
  near(m.throughput, t.metrics.throughput, 0.13);
  for (const change of [
    { servers: 2 },
    { population: null },
    { queueCapacity: 0 },
    { serviceSchedule: [{ start: 1, end: 3, rate: 2 }] },
    { errorProbability: 0.1 },
  ])
    assert.equal(labSix({ ...c, ...change }), null);
});
test('course throughput and delays, exercises 2, 3, 4, 5 and 8', () => {
  const loss = run(PRESETS.loss),
    one = run(PRESETS.loss1);
  near(value(loss, 'Среднее число занятых'), 3 * (1 - value(loss, 'Вероятность отказа')));
  near(value(one, 'Занятость'), 0.7 / 1.7);
  near(
    value(run(PRESETS.multiserver), 'Средняя длина'),
    (value(run(PRESETS.multiserver), 'Вероятность ожидания') * 2.5) / 1.5,
  );
  const timer = run(PRESETS.timeout);
  near(value(timer, 'Полные обслуживания') + value(timer, 'Прерывания'), 0.7);
  near(value(run(PRESETS.errors), 'Время до успеха'), 1 / 0.15);
  assert.equal(value(run({ ...PRESETS.errors, arrivalRate: 1 }), 'Время до успеха'), undefined);
  assert.equal(
    value(
      run({ ...PRESETS.timeout, serviceSchedule: [{ start: 1, end: 2, rate: 3 }] }),
      'Вероятность полного',
    ),
    undefined,
  );
});
test('every displayed primary metric has a matching measured value', () => {
  for (const [id, p] of Object.entries(PRESETS)) {
    const r = simulate(p),
      keys = primaryKeys(r.config);
    assert.equal(new Set(keys).size, 8, id);
    for (const key of keys) assert.ok(Number.isFinite(r.metrics[key]), id + ': ' + key);
  }
  const priority = simulate({ ...PRESETS.priority, priorityShare: 0 }).metrics;
  assert.equal(priority.priorityWait, null);
  near(priority.regularWait, priority.meanWait);
});
