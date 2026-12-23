import assert from 'node:assert/strict';
import { simulateNetwork, validateNetwork } from '../web/network-engine.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, params });
const graph = (nodes, arcs, settings = {}) => ({
  version: 1,
  name: 'Проверка',
  nodes,
  edges: arcs.map(([from, to], i) => ({ id: `e${i}`, from, to })),
  settings: { duration: 100, seed: 42, maxEvents: 100000, ...settings },
});
const line = (arrival, service, count = 1, queue = null, duration = 10000) =>
  graph(
    [
      node('s', 'source', { rate: arrival }),
      node('q', 'queue', { capacity: queue }),
      node('p', 'pool', { servers: count, rate: service, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'q'],
      ['q', 'p'],
      ['p', 'z'],
    ],
    { duration },
  );
const near = (x, y, tolerance, label) => assert.ok(Math.abs(x - y) < tolerance, `${label}: ${x} ≉ ${y}`);

{
  const m = line(0.7, 1);
  assert.equal(validateNetwork(m).valid, true);
  const a = simulateNetwork(m),
    b = simulateNetwork(m);
  assert.deepEqual(a, b, 'one seed must reproduce every result and event');
  near(a.metrics.meanSystem, 0.7 / 0.3, 0.5, 'M/M/1 mean jobs');
  near(a.metrics.throughput, 0.7, 0.04, 'M/M/1 throughput');
  assert.equal(a.metrics.balance, 0);
  assert.ok(a.nodes.q.meanQueue > 0);
  assert.equal(a.nodes.p.queue, 0, 'external Queue holds the jobs');
}
{
  const a = simulateNetwork(line(4, 1, 3, 0, 10000));
  const offered = 4,
    term = [1, offered, offered ** 2 / 2, offered ** 3 / 6],
    B = term[3] / term.reduce((x, y) => x + y, 0);
  near(a.metrics.lossProbability, B, 0.03, 'Erlang B');
  assert.equal(a.nodes.q.queue, 0);
  assert.equal(a.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0, 0] } }),
      node('q', 'queue'),
      node('p', 'server', { distribution: { type: 'deterministic', value: 1 }, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'q'],
      ['q', 'p'],
      ['p', 'z'],
    ],
    { duration: 10 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalArrivals, 3);
  assert.equal(r.metrics.totalCompleted, 3);
  assert.equal(r.metrics.balance, 0);
  near(r.nodes.q.meanQueue, 0.3, 1e-10, 'time-weighted queue');
  assert.ok(r.events.some((x) => x.kind === 'travel' && x.edgeId === 'e1'));
}
{
  const m = graph(
    [
      node('s', 'source', { initialJobs: 5, limit: 5 }),
      node('p', 'server', { rate: 1 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 's'],
    ],
    { duration: 30 },
  );
  assert.equal(
    validateNetwork({ ...m, nodes: m.nodes.slice(0, 2) }).valid,
    true,
    'closed graph does not require disconnected Sink',
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalArrivals, 5);
  assert.equal(r.metrics.active, 5);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 1, 2] } }),
      node('f', 'fork'),
      node('a', 'delay', { duration: 1 }),
      node('b', 'delay', { duration: 2 }),
      node('j', 'join', { expected: 2 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'f'],
      ['f', 'a'],
      ['f', 'b'],
      ['a', 'j'],
      ['b', 'j'],
      ['j', 'z'],
    ],
    { duration: 10 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 3);
  assert.equal(r.metrics.forked, 3);
  assert.equal(r.metrics.joined, 3);
  assert.equal(r.metrics.balance, 0);
  assert.ok(r.events.some((x) => x.kind === 'joined'));
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1, 0.2, 0.3] } }),
      node('b', 'batch', { size: 2 }),
      node('d', 'delay', { duration: 1 }),
      node('u', 'unbatch'),
      node('z', 'sink'),
    ],
    [
      ['s', 'b'],
      ['b', 'd'],
      ['d', 'u'],
      ['u', 'z'],
    ],
    { duration: 10 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 4);
  assert.equal(r.metrics.batched, 2);
  assert.equal(r.metrics.unbatched, 2);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { rate: 0.7 }),
      node('p', 'server', { rate: 1, queueCapacity: 0, retrialRate: 1, orbitCapacity: 100 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 500 },
  );
  const r = simulateNetwork(m);
  assert.ok(r.metrics.retrials > 0);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { rate: 0.6 }),
      node('p', 'server', { rate: 1, breakdownRate: 0.1, repairRate: 0.5 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 500 },
  );
  const r = simulateNetwork(m);
  assert.ok(r.nodes.p.outages > 0);
  assert.ok(r.events.some((x) => x.kind === 'interrupted'));
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [node('s', 'source', { rate: 1 }), node('p', 'pool', { rate: 1, servers: 2 }), node('z', 'sink')],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 100, warmup: 20 },
  );
  const r = simulateNetwork(m);
  assert.ok(r.metrics.arrivals < r.metrics.totalArrivals);
  assert.equal(r.metrics.balance, 0);
  assert.equal(r.metrics.warmup, 20);
}
{
  const invalid = graph(
    [node('s', 'source'), node('p', 'server', { servers: -1 }), node('z', 'sink')],
    [
      ['s', 'p'],
      ['p', 'missing'],
    ],
  );
  assert.equal(validateNetwork(invalid).valid, false);
}

{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1] } }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 1 }, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 5 },
  );
  assert.equal(
    simulateNetwork(m).metrics.totalLost,
    1,
    'direct zero-buffer Server blocks simultaneous jobs',
  );
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 1] } }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 1 }, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 4 },
  );
  assert.equal(
    simulateNetwork(m).metrics.totalCompleted,
    2,
    'same-time service completion precedes arrival',
  );
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 1, 2] }, className: 'standard' }),
      node('t', 'transformer', {
        setClass: 'urgent',
        setPriority: 3,
        setAttributes: { region: 'north' },
      }),
      node('r', 'router', { rules: [{ field: 'className', op: 'eq', value: 'urgent', to: 'a' }] }),
      node('a', 'sink'),
      node('b', 'sink'),
    ],
    [
      ['s', 't'],
      ['t', 'r'],
      ['r', 'a'],
      ['r', 'b'],
    ],
    { duration: 3 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.nodes.a.completed, 3);
  assert.equal(r.nodes.b.completed, 0);
  assert.equal(r.classes.urgent.completed, 3);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 1] } }),
      node('c', 'custom', {
        initialState: 'open',
        states: [
          {
            id: 'open',
            transitions: [
              {
                field: 'priority',
                op: 'gte',
                value: 0,
                toState: 'closed',
                routeTo: 'a',
                setAttributes: { tag: 'first' },
              },
            ],
          },
          {
            id: 'closed',
            transitions: [{ field: 'priority', op: 'gte', value: 0, toState: 'open', routeTo: 'b' }],
          },
        ],
      }),
      node('a', 'sink'),
      node('b', 'sink'),
    ],
    [
      ['s', 'c'],
      ['c', 'a'],
      ['c', 'b'],
    ],
    { duration: 4 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.nodes.a.completed, 1);
  assert.equal(r.nodes.b.completed, 1);
  assert.ok(r.events.some((x) => x.kind === 'custom' && x.state === 'closed'));
}
{
  const m = graph(
    [
      node('low', 'source', { flow: { type: 'schedule', times: [0] }, className: 'low', priority: 0 }),
      node('high', 'source', {
        flow: { type: 'schedule', times: [0.1] },
        className: 'high',
        priority: 5,
      }),
      node('p', 'server', {
        distribution: { type: 'deterministic', value: 5 },
        queueCapacity: 2,
        discipline: 'priority',
        preemptive: true,
        preemptMode: 'resume',
      }),
      node('z', 'sink'),
    ],
    [
      ['low', 'p'],
      ['high', 'p'],
      ['p', 'z'],
    ],
    { duration: 20 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 2);
  assert.equal(r.metrics.balance, 0);
  assert.ok(r.events.some((x) => x.kind === 'preempt' && x.mode === 'resume'));
  const high = r.events.find((x) => x.kind === 'sink' && x.className === 'high');
  const low = r.events.find((x) => x.kind === 'sink' && x.className === 'low');
  assert.ok(high.time < low.time, 'high priority departs first');
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0, 0] } }),
      node('g', 'gate', { open: false, schedule: [{ start: 2, end: 4 }] }),
      node('z', 'sink'),
    ],
    [
      ['s', 'g'],
      ['g', 'z'],
    ],
    { duration: 5 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 3);
  assert.ok(r.events.some((x) => x.kind === 'gate-wait'));
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1] } }),
      node('r', 'resource', { capacity: 1, holdTime: 1 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'r'],
      ['r', 'z'],
    ],
    { duration: 5 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 2);
  assert.ok(r.nodes.r.utilization > 0);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1] } }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 1 }, queueCapacity: 1 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 5 },
  );
  const r = simulateNetwork(m);
  assert.ok(Math.abs(r.distribution.reduce((a, x) => a + x.probability, 0) - 1) < 1e-10);
  assert.ok(r.metrics.meanWait > 0);
  assert.ok(r.metrics.meanSojourn > 1);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0] }, deadline: 1.5 }),
      node('p', 'server', {
        distribution: { type: 'deterministic', value: 1 },
        discipline: 'ps',
        queueCapacity: 2,
      }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 5 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 2);
  assert.equal(r.metrics.missedDeadlines, 2);
  assert.equal(r.metrics.balance, 0);
  const ends = r.events.filter((x) => x.kind === 'service-done' && x.discipline === 'ps');
  assert.equal(ends.length, 2);
  near(ends[0].time, 2, 1e-10, 'PS completion at t=2');
  near(ends[1].time, 2, 1e-10, 'PS tie completion at t=2');
}
{
  const m = graph(
    [
      node('s', 'source', { rate: 0.7 }),
      node('p', 'server', { rate: 1, discipline: 'ps' }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 20000 },
  );
  const r = simulateNetwork(m);
  near(r.metrics.meanSystem, 0.7 / 0.3, 0.5, 'M/M/1 PS mean jobs');
  assert.equal(r.metrics.balance, 0);
  assert.ok(r.nodes.p.utilization > 0.6 && r.nodes.p.utilization < 0.8);
}
{
  const m = graph(
    [
      node('s', 'source'),
      node('p', 'server', { rate: 1, discipline: 'ps', breakdownRate: 0.1 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
  );
  assert.equal(validateNetwork(m).valid, false, 'PS excludes incompatible failure scheduling');
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0] } }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 2 }, serviceTimeout: 1 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 5 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.timeouts, 1);
  assert.equal(r.metrics.totalCompleted, 0);
  assert.equal(r.metrics.totalLost, 1);
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0, 0] } }),
      node('negative', 'source', { flow: { type: 'schedule', times: [0.1] }, effect: 'negative' }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 2 } }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['negative', 'p'],
      ['p', 'z'],
    ],
    { duration: 10 },
  );
  const r = simulateNetwork(m);
  assert.ok(r.events.some((x) => x.kind === 'rejected' && x.reason === 'negative-arrival'));
  assert.equal(r.metrics.balance, 0);
  assert.equal(r.metrics.lossProbability, null, 'control signals are not ordinary customer losses');
}

console.log(
  'PASS: network DES scenarios, replay, routing, components, conservation and analytic comparisons',
);
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1, 0.2, 0.3] } }),
      node('p', 'server', { distribution: { type: 'empirical', values: [1, 2, 3] }, discipline: 'sjf' }),
      node('z', 'sink'),
    ],
    [
      ['s', 'p'],
      ['p', 'z'],
    ],
    { duration: 30 },
  );
  const r = simulateNetwork(m),
    starts = r.events.filter((e) => e.kind === 'start').map((e) => e.duration);
  assert.equal(starts.length, 4);
  assert.ok(
    starts.slice(1).every((x, i, a) => !i || x >= a[i - 1]),
    'SJF queued demands are sorted',
  );
  assert.equal(r.metrics.balance, 0);
}
{
  const m = graph(
    [
      node('a', 'source', {
        flow: { type: 'schedule', times: [0, 0.1] },
        deadline: 20,
        className: 'regular',
      }),
      node('b', 'source', {
        flow: { type: 'schedule', times: [0.2] },
        deadline: 1,
        className: 'urgent',
      }),
      node('p', 'server', { distribution: { type: 'deterministic', value: 2 }, discipline: 'edf' }),
      node('z', 'sink'),
    ],
    [
      ['a', 'p'],
      ['b', 'p'],
      ['p', 'z'],
    ],
    { duration: 20 },
  );
  const r = simulateNetwork(m),
    starts = r.events.filter((e) => e.kind === 'start');
  assert.equal(starts[1].className, 'urgent');
  assert.equal(r.metrics.balance, 0);
}
{
  let preempted = false;
  for (let seed = 1; seed <= 20; seed++) {
    const m = graph(
      [
        node('s', 'source', { flow: { type: 'schedule', times: [0, 0.1, 0.2, 0.3] } }),
        node('p', 'server', { distribution: { type: 'empirical', values: [1, 5] }, discipline: 'srpt' }),
        node('z', 'sink'),
      ],
      [
        ['s', 'p'],
        ['p', 'z'],
      ],
      { duration: 40, seed },
    );
    const r = simulateNetwork(m);
    assert.equal(r.metrics.balance, 0);
    assert.equal(r.metrics.totalCompleted, 4);
    preempted ||= r.events.some((e) => e.kind === 'preempt' && e.mode === 'srpt');
  }
  assert.ok(preempted, 'SRPT interrupts longer job');
}
console.log('PASS: SJF, EDF, SRPT and discipline invariants');
{
  const m = graph(
    [
      node('s', 'source', { flow: { type: 'schedule', times: [0, 1.1, 2.2] } }),
      node('a', 'server', {
        distribution: { type: 'deterministic', value: 1 },
        blockingAfterService: true,
      }),
      node('b', 'server', { distribution: { type: 'deterministic', value: 3 }, queueCapacity: 0 }),
      node('z', 'sink'),
    ],
    [
      ['s', 'a'],
      ['a', 'b'],
      ['b', 'z'],
    ],
    { duration: 30 },
  );
  const r = simulateNetwork(m);
  assert.equal(r.metrics.totalCompleted, 3);
  assert.equal(r.metrics.totalLost, 0);
  assert.equal(r.metrics.balance, 0);
  assert.ok(r.nodes.a.blockedFraction > 0);
  assert.ok(r.events.some((e) => e.kind === 'blocked-after-service'));
  assert.ok(r.events.some((e) => e.kind === 'unblocked'));
}
console.log('PASS: blocking-after-service conservation and occupancy');
