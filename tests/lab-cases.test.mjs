import test from 'node:test';
import assert from 'node:assert/strict';
import { checks } from './practice-check.mjs';
import { PRESETS, validateConfig, theory } from '../web/engine.js';
import { cases } from './reference-examples.mjs';
import { resultModes } from '../web/lab-cases.js';

function calculate(id, overrides = {}) {
  const [key, , opts] = cases[id],
    c = validateConfig({ ...PRESETS[key], ...opts, ...overrides });
  const a = theory(c);
  return { a, modes: resultModes(c, a, key) };
}
for (const { title, values } of checks) {
  test('Reference · ' + title, () => {
    for (const { k, expected, got, match } of values)
      assert.ok(match, k + ' ' + got + ' vs ' + expected);
  });
}
test('No stationary means at saturation', () => {
  for (const patch of [{ servers: 4 }, { arrivalRate: 6000 }, { serviceRate: 960 }]) {
    const { a, modes } = calculate('lab4', patch);
    assert.equal(a.stable, false);
    assert.equal(modes.length, 0);
  }
  assert.equal(calculate('lab5', { serviceTimeout: 0.25 }).modes[0].values.throughput, undefined);
  assert.ok(calculate('lab5', { serviceTimeout: 0.2 }).modes[0].values.utilization < 1);
});
test('Manual input follows the method selected for the model', () => {
  for (const id of ['lab2', 'pr3', 'pr4', 'pr5', 'pr6', 'pr7', 'pr8']) {
    const [key, , opts] = cases[id],
      c = validateConfig({ ...PRESETS[key], ...opts });
    const direct = resultModes(c, theory(c), key);
    assert.deepEqual(direct, calculate(id).modes);
  }
});
test('Arrival rate and service rate scaling leaves probabilities invariant', () => {
  for (const id of ['lab2', 'pr3', 'pr4', 'pr6', 'pr7', 'pr8']) {
    const { arrivalRate, serviceRate } = cases[id][2];
    const base = calculate(id).modes[0].values;
    const scaled = calculate(id, { arrivalRate: 60 * arrivalRate, serviceRate: 60 * serviceRate })
      .modes[0].values;
    for (const k of [
      'meanQueue',
      'meanSystem',
      'idleProbability',
      'utilization',
      'rejectionProbability',
    ]) {
      if (k in base) assert.ok(Math.abs(scaled[k] - base[k]) < 1e-10);
    }
    assert.ok(Math.abs(scaled.meanSojourn * 60 - base.meanSojourn) < 1e-10);
  }
});
test('Worksheet, balance and truncated approximation remain distinct', () => {
  const six = calculate('lab6').modes;
  assert.equal(six[0].id, 'exact');
  assert.ok(Math.abs(six[0].values.idleProbability - 0.62295597) < 1e-7);
  const seven = calculate('pr7').modes;
  assert.ok(Math.abs(seven[1].values.meanWait * 60 - 3.80576822) < 1e-7);
  assert.ok(seven[0].values.meanWait * 60 > 5.13);
  assert.ok(Math.abs(calculate('lab7').modes[0].values.meanWait * 60 - 6.72549) < 1e-6);
});
test('Retries and domain of stationary formulas', () => {
  const v = calculate('lab8').modes[0].values;
  assert.ok(Math.abs(v.meanSojourn * 60 - 300) < 1e-10);
  assert.ok(Math.abs(v.meanSystem - 15) < 1e-10);
  assert.equal(v.attemptsPerSuccess, 1.25);
  assert.equal(calculate('lab8', { arrivalRate: 3.2 }).modes[0].values.meanSojourn, undefined);
  assert.equal(calculate('lab6', { servers: 2 }).modes[0].id, 'exact');
});
