import assert from 'node:assert/strict';
import {
  createRng,
  sampleDistribution,
  sampleArrivalTimes,
  distributionPdf,
  distributionCdf,
  distributionPmf,
  countCdf,
  validateDistribution,
} from '../web/random.js';
import {
  analyzeMG1,
  analyzeJackson,
  analyzeClosedMVA,
  analyzeNetwork,
} from '../web/network-analysis.js';
const near = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) <= tol, `${x} ≉ ${y}`);
const a = createRng(42, 'node-a'),
  b = createRng(42, 'node-a'),
  c = createRng(42, 'node-b');
for (let i = 0; i < 100; i++) near(a.uniform(), b.uniform(), 0);
assert.notEqual(a.uniform(), c.uniform(), 'component substreams differ');
const r = createRng(7),
  repeat = createRng(7);
for (const spec of [
  { type: 'exponential', rate: 2 },
  { type: 'deterministic', value: 1 },
  { type: 'uniform', min: 0, max: 2 },
  { type: 'normal', mean: 2, sd: 1 },
  { type: 'truncatedNormal', mean: 2, sd: 1, min: 0.5 },
  { type: 'lognormal', mu: 0, sigma: 0.4 },
  { type: 'erlang', shape: 3, mean: 2 },
  { type: 'gamma', shape: 1.5, scale: 2 },
  { type: 'weibull', shape: 2, scale: 3 },
  { type: 'pareto', shape: 3, min: 1 },
  { type: 'triangular', min: 0, mode: 1, max: 4 },
  { type: 'hyperexponential', rates: [0.5, 2], weights: [1, 3] },
  {
    type: 'phaseType',
    initial: [1, 0],
    generator: [
      [-2, 2],
      [0, -3],
    ],
  },
  { type: 'empirical', values: [1, 2, 3] },
  {
    type: 'mixture',
    components: [
      { type: 'deterministic', value: 1 },
      { type: 'exponential', rate: 2 },
    ],
  },
]) {
  validateDistribution(spec);
  for (let i = 0; i < 50; i++) {
    const x = sampleDistribution(spec, r);
    assert.ok(Number.isFinite(x) && x >= 0, spec.type);
    near(x, sampleDistribution(spec, repeat), 0);
  }
}
for (const spec of [
  { type: 'poisson', lambda: 2 },
  { type: 'binomial', n: 10, p: 0.3 },
  { type: 'bernoulli', p: 0.3 },
  { type: 'geometric', p: 0.4 },
  { type: 'empirical', values: [0, 1] },
])
  for (let i = 0; i < 100; i++) assert.ok(Number.isInteger(sampleDistribution(spec, r, 'count')));
near(distributionPdf({ type: 'exponential', rate: 2 }, 0), 2);
near(distributionCdf({ type: 'exponential', rate: 2 }, 1), 1 - Math.exp(-2));
near(distributionCdf({ type: 'erlang', rate: 2, shape: 2 }, 1), 1 - 3 * Math.exp(-2));
near(distributionPmf({ type: 'poisson', lambda: 2 }, 2), 2 * Math.exp(-2));
near(distributionPmf({ type: 'binomial', n: 2, p: 0.5 }, 1), 0.5);
near(countCdf({ type: 'geometric', p: 0.5 }, 2), 0.75);
near(distributionCdf({ type: 'normal', mean: 0, sd: 1 }, 0), 0);
near(distributionPdf({ type: 'normal', mean: 0, sd: 1 }, 0), Math.sqrt(2 / Math.PI));
assert.throws(() => sampleDistribution({ type: 'normal', mean: -1000, sd: 0.01 }, r));
assert.throws(() => sampleDistribution({ type: 'uniform', min: 2, max: 1 }, r));
assert.deepEqual(sampleArrivalTimes({ type: 'schedule', times: [2, 1, 3] }, r, 2.1), [1, 2]);
for (const flow of [
  { type: 'poisson', rate: 2 },
  { type: 'renewal', interval: { type: 'deterministic', value: 0.5 } },
  { type: 'periodic', period: 0.7 },
  { type: 'nhpp', segments: [{ until: 10, rate: 2 }] },
  {
    type: 'mmpp',
    rates: [1, 3],
    transitions: [
      [0, 0.5],
      [0.5, 0],
    ],
  },
  {
    type: 'map',
    D0: [
      [-1.2, 0.2],
      [0.1, -1.1],
    ],
    D1: [
      [1, 0],
      [0, 1],
    ],
  },
  {
    type: 'bmap',
    D0: [
      [-1.2, 0.2],
      [0.1, -1.1],
    ],
    Dk: [
      [
        [0.5, 0],
        [0, 0.5],
      ],
      [
        [0.5, 0],
        [0, 0.5],
      ],
    ],
  },
  { type: 'hawkes', baseRate: 1, alpha: 0.2, beta: 1 },
]) {
  const times = sampleArrivalTimes(flow, createRng(9), 10, 10000);
  assert.ok(
    times.every((v, i) => v >= 0 && v <= 10 && (i === 0 || v >= times[i - 1])),
    flow.type,
  );
}
const mg = analyzeMG1({ arrivalRate: 0.5, serviceMean: 1, serviceSecondMoment: 2 });
near(mg.metrics.meanWait, 1);
near(mg.metrics.meanSystem, 1);
assert.equal(analyzeMG1({ arrivalRate: 2, serviceMean: 1, serviceVariance: 1 }).stable, false);
const j = analyzeJackson({
  externalRates: [0.5, 0],
  serviceRates: [2, 2],
  routing: [
    [0, 1],
    [0, 0],
  ],
});
near(j.trafficRates[1], 0.5);
near(j.metrics.meanSystem, 2 / 3);
assert.equal(analyzeJackson({ externalRates: [2], serviceRates: [1], routing: [[0]] }).stable, false);
assert.throws(() => analyzeJackson({ externalRates: [1], serviceRates: [2], routing: [[1]] }));
const mva = analyzeClosedMVA({
  population: 1,
  stations: [
    { visitRatio: 1, serviceTime: 1 },
    { visitRatio: 1, serviceTime: 2, servers: 'infinite' },
  ],
});
near(mva.metrics.throughput, 1 / 3);
near(mva.metrics.meanSystem, 1);
const line = {
  version: 1,
  nodes: [
    { id: 's', type: 'source', params: { rate: 0.5 } },
    { id: 'q', type: 'queue', params: { capacity: null } },
    {
      id: 'v',
      type: 'pool',
      params: { rate: 1, servers: 1, distribution: 'exponential', queueCapacity: 0 },
    },
    { id: 'x', type: 'sink', params: {} },
  ],
  edges: [
    { from: 's', to: 'q' },
    { from: 'q', to: 'v' },
    { from: 'v', to: 'x' },
  ],
};
const lineResult = analyzeNetwork(line);
assert.equal(lineResult.supported, true);
near(lineResult.metrics.meanQueue, 0.5);
const finiteLine = structuredClone(line);
finiteLine.nodes[1].params.capacity = 0;
near(analyzeNetwork(finiteLine).metrics.rejectionProbability, 1 / 3);
const mgLine = structuredClone(line);
mgLine.nodes[2].params.distribution = { type: 'deterministic', value: 1 };
near(analyzeNetwork(mgLine).metrics.meanWait, 0.5);
const uniformLine = structuredClone(line);
uniformLine.nodes[2].params.distribution = 'uniform';
near(analyzeNetwork(uniformLine).metrics.meanWait, 2 / 3);
const graphJackson = {
  version: 1,
  nodes: [
    { id: 'src', type: 'source', params: { rate: 0.5 } },
    { id: 'a', type: 'server', params: { rate: 2 } },
    { id: 'router', type: 'router', params: {} },
    { id: 'b', type: 'server', params: { rate: 2 } },
    { id: 'sink', type: 'sink', params: {} },
  ],
  edges: [
    { from: 'src', to: 'a' },
    { from: 'a', to: 'router' },
    { from: 'router', to: 'b', weight: 1 },
    { from: 'b', to: 'sink' },
  ],
};
const gj = analyzeNetwork(graphJackson);
assert.equal(gj.supported, true);
near(gj.trafficRates[1], 0.5);
const ring = {
  version: 1,
  nodes: [
    { id: 'src', type: 'source', params: { initialJobs: 1, limit: 1 } },
    { id: 'a', type: 'server', params: { rate: 1, servers: 1, distribution: 'exponential' } },
    { id: 'wait', type: 'delay', params: { duration: 2 } },
  ],
  edges: [
    { from: 'src', to: 'a' },
    { from: 'a', to: 'wait' },
    { from: 'wait', to: 'src' },
  ],
};
near(analyzeNetwork(ring).metrics.throughput, 1 / 3);
const unsupportedGraph = structuredClone(line);
unsupportedGraph.nodes[2].params.distribution = 'phaseType';
assert.equal(analyzeNetwork(unsupportedGraph).supported, false);
for (const [id, field, value] of [
  ['v', 'breakdownRate', 0.1],
  ['v', 'retrialRate', 1],
  ['v', 'schedule', [{ start: 0, end: 10, servers: 1 }]],
  ['q', 'patienceRate', 1],
  ['s', 'limit', 100],
]) {
  const graph = structuredClone(line);
  graph.nodes.find((n) => n.id === id).params[field] = value;
  assert.equal(analyzeNetwork(graph).supported, false, `${field} must suppress classical formula`);
}
const weightedGraph = structuredClone(graphJackson);
weightedGraph.edges.push({ from: 'b', to: 'a', weight: 1 });
weightedGraph.edges[3].weight = 1;
const wg = analyzeNetwork(weightedGraph);
assert.equal(wg.supported, true);
near(wg.trafficRates[0], 1);
const infinite = {
  version: 1,
  nodes: [
    { id: 'src', type: 'source', params: { rate: 1.5 } },
    { id: 'delay', type: 'delay', params: { distribution: { type: 'exponential', rate: 1 } } },
    { id: 'sink', type: 'sink', params: {} },
  ],
  edges: [
    { from: 'src', to: 'delay' },
    { from: 'delay', to: 'sink' },
  ],
};
const inf = analyzeNetwork(infinite);
assert.equal(inf.model, 'M/M/∞');
near(inf.metrics.meanSystem, 1.5);
near(inf.metrics.meanWait, 0);
near(inf.probabilities[0], Math.exp(-1.5));
const deterministicDelay = structuredClone(infinite);
deterministicDelay.nodes[1].params.duration = 2;
assert.equal(analyzeNetwork(deterministicDelay).model, 'M/G/∞');
near(analyzeNetwork(deterministicDelay).metrics.meanSystem, 3);
const rulesGraph = structuredClone(graphJackson);
rulesGraph.nodes.find((n) => n.id === 'router').params.rules = [
  { field: 'class', equals: 'vip', to: 'b' },
];
assert.equal(analyzeNetwork(rulesGraph).supported, false);
console.log('PASS: seeded streams, 20 distribution/flow families, M/G/1, Jackson, closed MVA');
