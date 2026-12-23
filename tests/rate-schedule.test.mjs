import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rateAt,
  ratePoints,
  rateWork,
  timeForWork,
  validateRateSchedule,
} from '../web/rate-schedule.js';
import { simulate, validateConfig, theory, courseTheory } from '../web/engine.js';
const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
test('half-open intervals and exactly integrated work', () => {
  const s = validateRateSchedule(
    [
      { start: 0, end: 2, rate: 0.5 },
      { start: 2, end: 3, rate: 0 },
      { start: 3, end: 6, rate: 1 },
    ],
    6,
  );
  assert.equal(rateAt(2, s, 2), 0);
  assert.equal(rateAt(2, s, 3), 1);
  near(rateWork(2, s, 0.1, 3.05), 1);
  near(timeForWork(2, s, 0.1, 1), 3.05);
  assert.deepEqual(ratePoints(2, s, 6), [
    [0, 0.5],
    [2, 0],
    [3, 1],
    [6, 2],
  ]);
});
test('validation rejects overlaps, out-of-horizon and negative rates', () => {
  for (const schedule of [
    [
      { start: 0, end: 3, rate: 1 },
      { start: 2, end: 4, rate: 1 },
    ],
    [{ start: 0, end: 11, rate: 1 }],
    [{ start: 0, end: 1, rate: -1 }],
    [{ start: 0, end: 1, rate: Infinity }],
  ])
    assert.throws(() => validateRateSchedule(schedule, 10));
  assert.throws(() =>
    validateRateSchedule(
      Array.from({ length: 101 }, (_, i) => ({ start: i, end: i + 1, rate: 1 })),
      200,
    ),
  );
});
test('zero arrival intensity suspends generation, then resumes at right time', () => {
  const result = simulate({
    arrivalRate: 1,
    serviceRate: 10,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    arrivalSchedule: [{ start: 0, end: 2, rate: 0 }],
    duration: 6,
    seed: 42,
  });
  const arrivals = result.events.filter((x) => x.type === 'arrival');
  near(arrivals[0].time, 3);
  near(arrivals[1].time, 4);
  assert.equal(theory(result.config), null);
  assert.deepEqual(courseTheory(result.config), {});
});
test('existing service spans rate changes and zero service interval', () => {
  const result = simulate({
    arrivalRate: 10,
    serviceRate: 2,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    serviceSchedule: [
      { start: 0, end: 2, rate: 0.5 },
      { start: 2, end: 3, rate: 0 },
      { start: 3, end: 6, rate: 1 },
    ],
    queueCapacity: 0,
    duration: 6,
    seed: 42,
  });
  const completed = result.events.find((x) => x.type === 'completed');
  near(completed.time, 3.05);
  assert.ok(result.series.every((frame, i, a) => i === 0 || frame.t >= a[i - 1].t));
});
test('finite source and outages with schedules do not create backwards events', () => {
  const result = simulate({
    arrivalRate: 1,
    serviceRate: 1,
    population: 3,
    arrivalSchedule: [{ start: 0, end: 1, rate: 0 }],
    serviceSchedule: [{ start: 1, end: 3, rate: 0 }],
    breakdownRate: 0.3,
    repairRate: 1,
    duration: 20,
    seed: 42,
  });
  assert.ok(result.events.filter((x) => x.type === 'arrival').every((x) => x.time >= 1));
  assert.ok(result.events.every((x, i, a) => i === 0 || x.time >= a[i - 1].time));
  assert.ok(result.metrics.observedDuration === 20);
});
test('idle intervals still generate exact replay frames at every rate boundary', () => {
  const result = simulate({
    arrivalRate: 1,
    serviceRate: 1,
    arrivalSchedule: [{ start: 0, end: 4, rate: 0 }],
    serviceSchedule: [{ start: 1, end: 3, rate: 0 }],
    duration: 4,
    seed: 42,
  });
  assert.equal(result.metrics.arrivals, 0);
  for (const boundary of [1, 3, 4])
    assert.ok(
      result.series.some((s) => s.t === boundary),
      `no frame at t=${boundary}`,
    );
});
test('simultaneous completion frees capacity before a new arrival', () => {
  const r = simulate({
    arrivalRate: 1,
    serviceRate: 1,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    queueCapacity: 0,
    duration: 5,
  });
  assert.equal(r.metrics.arrivals, 5);
  assert.equal(r.metrics.blocked, 0);
  assert.equal(r.metrics.completed, 4);
});
test('replay cumulative mean queue matches the final time-weighted mean', () => {
  const r = simulate({
    arrivalRate: 2,
    serviceRate: 1,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    duration: 6,
    queueCapacity: null,
  });
  near(r.series[0].meanQueue, 0);
  near(r.series.at(-1).meanQueue, r.metrics.meanQueueLength);
  assert.ok(r.series.every((x) => Number.isFinite(x.meanQueue) && x.meanQueue >= 0));
});
test('mean service time excludes unfinished attempts at the horizon', () => {
  const r = simulate({
    arrivalRate: 2,
    serviceRate: 1,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    duration: 1.75,
  });
  assert.equal(r.metrics.starts, 2);
  assert.equal(r.metrics.completed, 1);
  near(r.metrics.meanServiceTime, 1);
});
