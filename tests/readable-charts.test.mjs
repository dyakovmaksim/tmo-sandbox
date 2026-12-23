import assert from 'node:assert/strict';
import { buildDistributionBuckets } from '../web/readable-charts.js';
const observed = [
    [0, 0.2],
    [1, 0.5],
    [2, 0.3],
  ],
  theory = [
    [0, 0.25],
    [1, 0.4],
    [2, 0.2],
    [3, 0.1],
    [4, 0.04],
  ],
  tail = 0.01;
const b = buildDistributionBuckets(observed, theory, tail, 6);
assert.ok(b.length <= 6);
assert.ok(Math.abs(b.reduce((s, x) => s + x.observed, 0) - 1) < 1e-10);
assert.ok(Math.abs(b.reduce((s, x) => s + x.theory, 0) - 1) < 1e-10);
assert.ok(b.at(-1).label.startsWith('≥'));
const broad = buildDistributionBuckets(
  [
    [0, 0.1],
    [32, 0.4],
    [9999, 0.5],
  ],
  [],
  0,
  5,
);
assert.ok(broad.length <= 5);
assert.ok(Math.abs(broad.reduce((s, x) => s + x.observed, 0) - 1) < 1e-10);
assert.equal(
  broad.reduce((s, x) => s + x.theory, 0),
  0,
);
console.log('PASS probability mass is preserved in grouped distribution charts');
