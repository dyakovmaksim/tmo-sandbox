import assert from 'node:assert/strict';
import { buildPhaseModel } from '../web/phase-builder.js';
import { validateNetwork, simulateNetwork } from '../web/network-engine.js';
const model = buildPhaseModel({
  arrivalRate: 0.5,
  phases: [
    { name: 'Приём', time: 2, channels: 1, capacity: 4 },
    { name: 'Контроль', time: 0.25, channels: 3, capacity: '' },
  ],
});
assert.equal(model.nodes.length, 6);
assert.equal(model.edges.length, 5);
assert.equal(model.nodes[2].type, 'server');
assert.equal(model.nodes[2].params.rate, 0.5);
assert.equal(model.nodes[4].type, 'pool');
assert.equal(model.nodes[4].params.rate, 4);
assert.equal(model.nodes[3].params.capacity, null);
assert.deepEqual(
  model.edges.map((e) => [e.from, e.to]),
  [
    ['phase-source', 'phase-1-queue'],
    ['phase-1-queue', 'phase-1-station'],
    ['phase-1-station', 'phase-2-queue'],
    ['phase-2-queue', 'phase-2-station'],
    ['phase-2-station', 'phase-sink'],
  ],
);
assert.equal(validateNetwork(model).valid, true);
const result = simulateNetwork({ ...model, settings: { ...model.settings, duration: 150, warmup: 10 } });
assert.ok(result.metrics.completed > 0);
assert.ok(result.nodes['phase-1-station'].completed > 0);
assert.ok(result.nodes['phase-2-station'].completed > 0);
assert.throws(
  () =>
    buildPhaseModel({
      arrivalRate: 1,
      phases: [
        { time: 0, channels: 1 },
        { time: 1, channels: 1 },
      ],
    }),
  /время t/,
);
assert.throws(
  () =>
    buildPhaseModel({
      arrivalRate: 1,
      phases: [
        { time: 1, channels: 101 },
        { time: 1, channels: 1 },
      ],
    }),
  /каналов/,
);
