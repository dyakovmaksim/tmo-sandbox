import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeNetwork, analyzeJackson } from '../web/network-analysis.js';
import { simulateNetwork, validateNetwork } from '../web/network-engine.js';
import { simulate } from '../web/engine.js';
import {
  createRng,
  prepareSampler,
  sampleDistribution,
  sampleArrivalTimes,
  validateDistribution,
} from '../web/random.js';
import { setExperimentValue } from '../web/experiment-params.js';
const near = (x, y, tol = 1e-10) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < tol, x + ' ≉ ' + y);
function station(distribution, params = {}) {
  return {
    version: 1,
    nodes: [
      { id: 'src', type: 'source', params: { flow: { type: 'poisson', rate: 0.4 } } },
      { id: 'srv', type: 'server', params: { distribution, ...params } },
      { id: 'snk', type: 'sink', params: {} },
    ],
    edges: [
      { id: 'a', from: 'src', to: 'srv' },
      { id: 'b', from: 'srv', to: 'snk' },
    ],
    settings: { duration: 25000, warmup: 100, seed: 42, maxEvents: 150000 },
  };
}
test('uniform default U(0,1) and explicit node rate use the same service law', () => {
  const m = station({ type: 'uniform' }),
    a = analyzeNetwork(m).metrics;
  near(a.utilization, 0.2);
  near(a.meanWait, 1 / 12);
  near(a.meanSojourn, 7 / 12);
  const r = simulateNetwork(m, { metricsOnly: true });
  near(r.nodes.srv.utilization, 0.2, 0.015);
  near(r.metrics.meanWait, 1 / 12, 0.012);
  near(analyzeNetwork(station({ type: 'uniform' }, { rate: 1 })).metrics.utilization, 0.4);
  near(analyzeNetwork(station({ type: 'erlang', shape: 2 })).metrics.utilization, 0.8);
  near(analyzeNetwork(station({ type: 'gamma', shape: 2 }, { rate: 2 })).metrics.utilization, 0.2);
});
test('Jackson near-closed feedback, pivoting, actual closed classes and overload', () => {
  const j = (e, p) => analyzeJackson({ externalRates: e, routing: p, serviceRates: e.map(() => 1) });
  near(j([0.0001], [[0.999]]).trafficRates[0], 0.1);
  const r = j(
    [0.01, 0],
    [
      [0.9, 0.05],
      [1, 0],
    ],
  );
  near(r.trafficRates[0], 0.2);
  near(r.trafficRates[1], 0.01);
  assert.throws(() =>
    j(
      [0, 0],
      [
        [0, 1],
        [1, 0],
      ],
    ),
  );
  assert.equal(j([0.01], [[0.999]]).stable, false);
});
test('NHPP silence does not consume arrival budget, invalid flow rejected before execution', () => {
  const f = {
    type: 'nhpp',
    segments: [
      { until: 99, rate: 0 },
      { until: 100, rate: 200 },
    ],
  };
  const times = sampleArrivalTimes(f, createRng(42), 100, 12);
  assert.equal(times.length, 12);
  assert.ok(times.every((t) => t >= 99 && t < 100));
  const m = station('exponential');
  f.segments[1].until = 99;
  m.nodes[0].params.flow = f;
  assert.equal(validateNetwork(m).valid, false);
  assert.throws(() =>
    sampleArrivalTimes({ type: 'mmpp', rates: [1, 2], transitions: [[0, 1], [1]] }, createRng(1)),
  );
  assert.throws(() =>
    validateDistribution({
      type: 'phaseType',
      initial: [1, 0],
      generator: [
        [-1, 1],
        [1, -1],
      ],
    }),
  );
});
test('Horizon tolerates decimal roundoff only in both engines', () => {
  const m = station({ type: 'deterministic', value: 0.2 });
  m.nodes[0].params.flow = { type: 'schedule', times: [0.1] };
  m.settings = { duration: 0.3, warmup: 0 };
  assert.equal(simulateNetwork(m).metrics.completed, 1);
  m.nodes[1].params.distribution.value += 5e-11;
  assert.equal(simulateNetwork(m).metrics.completed, 0);
  assert.equal(
    simulate({
      arrivalRate: 10,
      serviceRate: 5,
      arrivalDistribution: 'deterministic',
      serviceDistribution: 'deterministic',
      duration: 0.3,
    }).metrics.completed,
    1,
  );
});
test('parameter sweep updates effective duration, prepared RNG draws stay identical', () => {
  for (const type of ['deterministic', 'gamma', 'erlang', 'exponential']) {
    const n = station({ type, shape: 3, mean: 1 }).nodes[1];
    setExperimentValue(n, 'rate', 4);
    const a = createRng(7),
      b = createRng(7),
      draw = prepareSampler(n.params.distribution);
    for (let i = 0; i < 20; i++) assert.equal(draw(a), sampleDistribution(n.params.distribution, b));
    near(analyzeNetwork(station(n.params.distribution)).metrics.utilization, 0.1);
  }
});
