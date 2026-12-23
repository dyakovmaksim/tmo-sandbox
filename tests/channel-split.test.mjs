import assert from 'node:assert/strict';
import { splitPool, expandModel } from '../web/network-model.js';
import { simulateNetwork, validateNetwork } from '../web/network-engine.js';
import { analyzeNetwork } from '../web/network-analysis.js';
import { networkPreset } from '../web/network-presets.js';
import { simulate } from '../web/engine.js';
for (const id of ['bank', 'loss', 'finite']) {
  const original = networkPreset(id),
    pool = original.nodes.find((n) => n.type === 'pool'),
    s = splitPool(original, pool.id);
  assert.equal(s.nodes.filter((n) => n.type === 'server').length, pool.params.servers);
  assert.ok(s.nodes.every((n) => n.type !== 'server' || n.params.servers === 1));
  assert.ok(validateNetwork(expandModel(s)).valid);
  const theory = analyzeNetwork(s);
  assert.ok(theory.supported, id + ' equivalent analytic station');
  const originalTheory = analyzeNetwork(original);
  assert.ok(originalTheory.supported);
  assert.ok(Math.abs(theory.metrics.meanSystem - originalTheory.metrics.meanSystem) < 1e-8);
  const r = simulateNetwork(s);
  assert.equal(r.metrics.balance, 0);
  assert.ok(r.metrics.completed > 0);
}
const m = networkPreset('separate-channels');
assert.ok(analyzeNetwork(m).supported);
m.nodes.find((n) => n.label === 'Канал 2').params.rate = 2;
m.nodes.find((n) => n.label === 'Канал 2').params.distribution = { type: 'exponential', rate: 2 };
assert.equal(analyzeNetwork(m).supported, false);
assert.throws(() => splitPool(networkPreset('adaptive'), 'Каналы'));
const classic = simulate({
  servers: 5,
  arrivalRate: 3,
  serviceRate: 1,
  duration: 100,
  seed: 42,
  breakdownRate: 0.1,
  repairRate: 0.5,
});
assert.ok(
  classic.series.every(
    (s) => s.channels.length === 5 && s.channels.filter((x) => x === 'busy').length === s.busy,
  ),
);
assert.ok(classic.series.some((s) => s.channels.includes('down')));
const full = simulate({
  servers: 4,
  arrivalRate: 0.5,
  serviceRate: 1,
  duration: 100,
  cooperation: 'full',
});
assert.ok(full.series.every((s) => s.channels.length === 4 && new Set(s.channels).size === 1));
console.log('PASS split pools preserve shared queue semantics, analytic guards, per-channel states');
