import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulateNetwork, validateNetwork } from '../web/network-engine.js';
import { analyzeNetwork } from '../web/network-analysis.js';
import { distributionPdf, validateDistribution } from '../web/random.js';
const node = (id, type, params = {}) => ({ id, type, params, x: 0, y: 0 });
const model = (nodes, arcs, settings = {}) => ({
  version: 1,
  nodes,
  edges: arcs.map(([from, to], i) => ({ id: 'e' + i, from, to })),
  settings: { duration: 100, seed: 42, maxEvents: 100000, ...settings },
});
const ring = (source = {}, server = {}, delay = {}) =>
  model(
    [
      node('s', 'source', { initialJobs: 3, ...source }),
      node('p', 'server', { rate: 1, ...server }),
      node('d', 'delay', { duration: 1, ...delay }),
    ],
    [
      ['s', 'p'],
      ['p', 'd'],
      ['d', 's'],
    ],
  );
test('MVA excludes finite buffers and nonconstant population', () => {
  assert.equal(analyzeNetwork(ring({}, { queueCapacity: 0 })).supported, false);
  assert.equal(analyzeNetwork(ring({ limit: 1 })).supported, false);
});
test('MVA uses explicit delay duration', () => {
  const r = analyzeNetwork(
    ring(
      { initialJobs: 1 },
      { rate: 10 },
      { duration: 5, distribution: { type: 'exponential', mean: 1 } },
    ),
  );
  assert.equal(r.supported, true);
  assert.ok(Math.abs(r.metrics.throughput - 1 / 5.1) < 1e-8);
});
test('warmup cannot inflate arrival-cohort loss probability', () => {
  const r = simulateNetwork(
    model(
      [
        node('s', 'source', { flow: { type: 'schedule', times: [...Array(20).fill(0), 2] } }),
        node('q', 'queue', { capacity: 100, patienceRate: 0.3 }),
        node('p', 'server', { distribution: { type: 'deterministic', value: 100 }, queueCapacity: 0 }),
        node('z', 'sink'),
      ],
      [
        ['s', 'q'],
        ['q', 'p'],
        ['p', 'z'],
      ],
      { duration: 20, warmup: 1 },
    ),
  );
  assert.equal(r.metrics.arrivals, 1);
  assert.ok(r.metrics.lost > 1);
  assert.ok(r.metrics.lossProbability >= 0 && r.metrics.lossProbability <= 1);
});
test('PS service demand excludes sharing time', () => {
  const r = simulateNetwork(
    model(
      [
        node('s', 'source', { initialJobs: 2 }),
        node('p', 'server', { discipline: 'ps', distribution: { type: 'deterministic', value: 1 } }),
        node('z', 'sink'),
      ],
      [
        ['s', 'p'],
        ['p', 'z'],
      ],
      { duration: 3 },
    ),
  );
  assert.equal(r.metrics.meanService, 1);
  assert.equal(r.metrics.meanSojourn, 2);
});
test('invalid density and nonfinite rates rejected', () => {
  assert.equal(distributionPdf({ type: 'truncatedNormal', mean: 2, sd: 1, min: 2 }, 1), 0);
  assert.throws(() => validateDistribution({ type: 'normal', mean: 'foo', sd: 1 }));
  assert.equal(
    validateNetwork(model([node('s', 'source', { rate: Infinity }), node('z', 'sink')], [['s', 'z']]))
      .valid,
    false,
  );
});
test('aggregate initial events bounded before allocation', () => {
  const sources = [0, 1, 2].map((i) => node('s' + i, 'source', { initialJobs: 50000 }));
  assert.throws(
    () =>
      simulateNetwork(
        model(
          [...sources, node('z', 'sink')],
          sources.map((s) => [s.id, 'z']),
        ),
      ),
    /начальных заявок/,
  );
});
test('closed population survives more than 1000 routing hops', () => {
  const m = ring(
    { initialJobs: 1 },
    { distribution: { type: 'deterministic', value: 1 } },
    { duration: 1 },
  );
  m.settings.duration = 1500;
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalLost, 0);
  assert.equal(r.metrics.active, 1);
  assert.ok(r.metrics.cycles > 500);
});
test('default class labels do not disable station theory; initial population needs a ring', () => {
  const m = model(
    [
      node('s', 'source', { rate: 0.5, className: 'обычный', priority: 0 }),
      node('p', 'server', { rate: 1, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
  );
  assert.equal(analyzeNetwork(m).supported, true);
  m.nodes[0].params.initialJobs = 0;
  assert.equal(analyzeNetwork(m).supported, false);
  m.nodes[0].params.initialJobs = 2;
  assert.equal(analyzeNetwork(m).supported, false);
});
