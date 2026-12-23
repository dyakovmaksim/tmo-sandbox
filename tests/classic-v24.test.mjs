import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulate } from '../web/engine.js';
import { rateWork, timeForWork } from '../web/rate-schedule.js';

const deterministic = {
  arrivalRate: 1,
  serviceRate: 1,
  arrivalDistribution: 'deterministic',
  serviceDistribution: 'deterministic',
};

test('horizon excludes arrivals even when they are less than EPS after duration', () => {
  const duration = 1 - 5e-11;
  const result = simulate({ ...deterministic, duration });
  assert.equal(result.metrics.arrivals, 0);
  assert.equal(result.metrics.finalSystemSize, 0);
  assert.equal(result.metrics.observedDuration, duration);
  assert.deepEqual(result.events, []);
});

test('horizon excludes completions just after duration and includes exact-boundary events', () => {
  const before = simulate({ ...deterministic, duration: 2 - 5e-11 });
  assert.equal(before.metrics.arrivals, 1);
  assert.equal(before.metrics.completed, 0);
  assert.equal(before.metrics.finalSystemSize, 1);
  const at = simulate({ ...deterministic, duration: 2 });
  assert.equal(at.metrics.arrivals, 2);
  assert.equal(at.metrics.completed, 1);
});

test('zero-rate schedule pauses work and the exact boundary resumes it', () => {
  const schedule = [{ start: 1, end: 3, rate: 0 }];
  assert.equal(rateWork(1, schedule, 0, 3), 1);
  assert.equal(timeForWork(1, schedule, 0, 2), 4);
});

test('priority chooses an eligible waiting job before older ordinary jobs', () => {
  const result = simulate({
    arrivalRate: 2,
    serviceRate: 0.25,
    arrivalDistribution: 'deterministic',
    serviceDistribution: 'deterministic',
    discipline: 'priority',
    priorityShare: 0.5,
    seed: 5,
    duration: 12,
  });
  assert.deepEqual(
    result.events.filter((event) => event.type === 'start').map((event) => event.id),
    [1, 3, 5],
  );
  assert.equal(result.metrics.accepted, result.metrics.completed + result.metrics.finalSystemSize);
});

test('active-job limit reports guard refusals and preserves conservation', () => {
  const result = simulate({
    ...deterministic,
    arrivalRate: 2,
    serviceRate: 0.25,
    maxActive: 2,
    duration: 6,
  });
  assert.ok(result.metrics.blocked > 0);
  assert.ok(result.warnings.some((warning) => warning.includes('защитный предел')));
  assert.equal(result.metrics.arrivals, result.metrics.accepted + result.metrics.blocked);
  assert.equal(result.metrics.accepted, result.metrics.completed + result.metrics.finalSystemSize);
});

test('timeout does not trigger a false overload warning based on raw service rate', () => {
  const base = { arrivalRate: 1.5, serviceRate: 1, duration: 100 };
  assert.ok(simulate(base).warnings.some((warning) => warning.includes('стационарное состояние')));
  const capped = simulate({ ...base, serviceTimeout: 0.1 });
  assert.ok(!capped.warnings.some((warning) => warning.includes('стационарное состояние')));
});
