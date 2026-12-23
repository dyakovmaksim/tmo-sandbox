import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateNetwork, simulateNetwork } from '../web/network-engine.js';

const model = () => ({
  version: 1,
  nodes: [
    { id: 'source', type: 'source', params: { flow: { type: 'schedule', times: [0] } } },
    { id: 'sink', type: 'sink', params: {} },
  ],
  edges: [{ id: 'route', from: 'source', to: 'sink' }],
  settings: { duration: 2, seed: 42, maxEvents: 1000 },
});

test('ordinary JSON network still runs with conserved jobs', () => {
  const m = model();
  assert.equal(validateNetwork(m).valid, true);
  const result = simulateNetwork(m);
  assert.equal(result.metrics.totalCompleted, 1);
  assert.equal(result.metrics.balance, 0);
});

test('nonfinite and non-JSON values are rejected before JSON cloning', () => {
  for (const [path, mutate] of [
    [
      'flow time',
      (m) => {
        m.nodes[0].params.flow.times[0] = NaN;
      },
    ],
    [
      'attribute',
      (m) => {
        m.nodes[0].params.attributes = { x: Infinity };
      },
    ],
    [
      'undefined',
      (m) => {
        m.nodes[0].params.attributes = { x: undefined };
      },
    ],
    [
      'Date',
      (m) => {
        m.nodes[0].params.attributes = { x: new Date(0) };
      },
    ],
  ]) {
    const m = model();
    mutate(m);
    assert.equal(validateNetwork(m).valid, false, path);
    assert.throws(() => simulateNetwork(m), undefined, path);
  }
});

test('malformed arrays and numeric boundaries return validation errors', () => {
  for (const mutate of [
    (m) => {
      m.nodes = [null];
    },
    (m) => {
      m.edges = 'invalid';
    },
    (m) => {
      m.nodes[0].params.initialJobs = 'Infinity';
    },
    (m) => {
      m.nodes[0].params.interval = 0;
    },
    (m) => {
      m.settings.seed = Number.MAX_SAFE_INTEGER + 1;
    },
    (m) => {
      m.settings = [];
    },
    (m) => {
      m.nodes[0].params.flow.times = [-1];
    },
    (m) => {
      m.nodes[0].params.flow.type = 'unknown';
    },
  ]) {
    const m = model();
    mutate(m);
    assert.equal(validateNetwork(m).valid, false);
  }
});

test('overflowing route weight sum is rejected; finite boundary stays valid', () => {
  const m = model();
  m.edges[0].weight = 1e308;
  assert.equal(validateNetwork(m).valid, true);
  m.edges.push({ id: 'route2', from: 'source', to: 'sink', weight: 1e308 });
  assert.equal(validateNetwork(m).valid, false);
  assert.match(validateNetwork(m).errors.join(' '), /сумма весов/);
});

test('weighted routing cache preserves deterministic replay', () => {
  const m = model();
  m.nodes[0].params.flow.times = [0, 0.1, 0.2, 0.3];
  m.edges.push({ id: 'route2', from: 'source', to: 'sink', weight: 2 });
  assert.deepEqual(simulateNetwork(m), simulateNetwork(m));
});

test('metricsOnly omits trace and intermediate series without changing metrics', () => {
  const m = model();
  m.nodes[0].params.flow.times = [0, 0.1, 0.2];
  const full = simulateNetwork(m);
  const compact = simulateNetwork(m, { metricsOnly: true });
  assert.deepEqual(compact.metrics, full.metrics);
  assert.deepEqual(compact.nodes, full.nodes);
  assert.deepEqual(compact.classes, full.classes);
  assert.deepEqual(compact.distribution, full.distribution);
  assert.deepEqual(compact.samples, full.samples);
  assert.equal(compact.events.length, 0);
  assert.equal(compact.series.length, 2);
});

test('invalid event cap cannot silently stop the simulation', () => {
  assert.throws(() => simulateNetwork(model(), { maxEvents: NaN }), /options.maxEvents/);
  assert.throws(() => simulateNetwork(model(), { maxEvents: 0 }), /options.maxEvents/);
  assert.equal(simulateNetwork(model(), { maxEvents: 100 }).metrics.totalCompleted, 1);
});
