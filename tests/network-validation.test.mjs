import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateNetwork, simulateNetwork } from '../web/network-engine.js';
const model = () => ({
  version: 1,
  nodes: [
    { id: 'src', type: 'source', params: { flow: { type: 'schedule', times: [0] } } },
    { id: 'sink', type: 'sink', params: {} },
  ],
  edges: [{ id: 'edge', from: 'src', to: 'sink' }],
  settings: { duration: 10, warmup: 0, maxEvents: 1000, seed: 42 },
});
test('non-finite horizon, warmup and probabilities are rejected before simulation', () => {
  for (const [part, key] of [
    ['settings', 'duration'],
    ['settings', 'warmup'],
    ['params', 'errorProbability'],
    ['params', 'serviceTimeout'],
    ['params', 'deadline'],
  ]) {
    const m = model();
    if (part === 'settings') m.settings[key] = Infinity;
    else m.nodes[0].params[key] = Infinity;
    assert.equal(validateNetwork(m).valid, false, key);
  }
});
test('zero-weight outgoing route is rejected, positive alternative stays executable', () => {
  const m = model();
  m.edges[0].weight = 0;
  assert.equal(validateNetwork(m).valid, false);
  m.edges.push({ id: 'other', from: 'src', to: 'sink', weight: 1 });
  assert.equal(validateNetwork(m).valid, true);
  assert.equal(simulateNetwork(m).metrics.completed, 1);
});
test('feedback retry follows output port zero regardless of edge array order', () => {
  const m = model();
  m.nodes.splice(
    1,
    0,
    { id: 'feedback', type: 'feedback', params: { probability: 1 } },
    { id: 'retry', type: 'delay', params: { duration: 1 } },
  );
  m.edges = [
    { id: 'src-f', from: 'src', to: 'feedback' },
    { id: 'continue', from: 'feedback', to: 'sink', fromPort: 1 },
    { id: 'retry', from: 'feedback', to: 'retry', fromPort: 0 },
    { id: 'retry-z', from: 'retry', to: 'sink' },
  ];
  assert.equal(validateNetwork(m).valid, true);
  const r = simulateNetwork(m);
  assert.equal(r.metrics.completed, 1);
  assert.ok(r.events.some((e) => e.kind === 'travel' && e.edgeId === 'retry'));
  assert.ok(!r.events.some((e) => e.kind === 'travel' && e.edgeId === 'continue'));
});
test('feedback and fork reject incomplete outputs', () => {
  const m = model();
  m.nodes.splice(1, 0, { id: 'split', type: 'fork', params: {} });
  m.edges = [
    { id: 'in', from: 'src', to: 'split' },
    { id: 'out', from: 'split', to: 'sink' },
  ];
  assert.equal(validateNetwork(m).valid, false);
  m.nodes[1].type = 'feedback';
  assert.equal(validateNetwork(m).valid, false);
});
test('indexed feedback rejects duplicate and incomplete port assignments', () => {
  const m = model();
  m.nodes.splice(1, 0, { id: 'feedback', type: 'feedback', params: { probability: 0 } });
  m.edges = [
    { id: 'in', from: 'src', to: 'feedback' },
    { id: 'retry', from: 'feedback', to: 'sink', fromPort: 0 },
    { id: 'continue', from: 'feedback', to: 'sink', fromPort: 0 },
  ];
  assert.equal(validateNetwork(m).valid, false);
  m.edges[2].fromPort = undefined;
  assert.equal(validateNetwork(m).valid, false);
  m.edges[2].fromPort = 1;
  assert.equal(validateNetwork(m).valid, true);
});
test('network cumulative Lq excludes warmup and sums every queue', () => {
  const m = model();
  m.settings.warmup = 1;
  m.settings.duration = 5;
  m.nodes[0].params.flow.times = [0, 0, 0];
  m.nodes.push(
    { id: 'q', type: 'queue', params: {} },
    {
      id: 'service',
      type: 'server',
      params: { queueCapacity: 0, distribution: { type: 'deterministic', value: 2 } },
    },
  );
  m.edges = ['src', 'q', 'service'].map((from, i) => ({
    id: String(i),
    from,
    to: ['q', 'service', 'sink'][i],
  }));
  const r = simulateNetwork(m);
  assert.equal(r.series.at(-1).meanQueue, 1);
  assert.equal(r.metrics.meanQueue, 1);
  assert.ok(r.series.every((x) => x.t > 1 || x.meanQueue == null));
});
