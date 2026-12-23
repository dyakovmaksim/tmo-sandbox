import assert from 'node:assert/strict';
import { NETWORK_PRESETS, networkPreset } from '../web/network-presets.js';
import { expandModel, collapseSelected } from '../web/network-model.js';
import { simulateNetwork, validateNetwork } from '../web/network-engine.js';
import { analyzeNetwork } from '../web/network-analysis.js';
assert.ok(NETWORK_PRESETS.length >= 25);
for (const p of NETWORK_PRESETS) {
  const model = expandModel(p.model);
  model.settings.duration = 80;
  model.settings.warmup = 0;
  const validation = validateNetwork(model);
  assert.ok(validation.valid, p.id + ': ' + validation.errors.join(';'));
  const r = simulateNetwork(model);
  assert.equal(r.metrics.balance, 0, p.id + ' conservation');
  assert.ok(Number.isFinite(r.metrics.meanSystem), p.id + ' finite estimate');
  assert.ok(r.events.length > 0, p.id + ' no events');
}
for (const id of [
  'failure',
  'retrial',
  'vacation',
  'adaptive',
  'adaptive-state',
  'impatient',
  'call',
  'processor-sharing',
  'balking',
  'shortest',
  'timeout',
  'custom',
]) {
  assert.equal(
    analyzeNetwork(expandModel(networkPreset(id))).supported,
    false,
    id + ' must not use classical formulas',
  );
}
const original = networkPreset('tandem'),
  collapsed = collapseSelected(original, ['Фаза 1', 'Фаза 2']),
  flat = expandModel(collapsed);
assert.equal(flat.nodes.length, original.nodes.length);
assert.equal(flat.edges.length, original.edges.length);
assert.equal(simulateNetwork(flat).metrics.balance, 0);
console.log(
  'PASS ' + NETWORK_PRESETS.length + ' executable presets, 12 analytic guards, nested model compilation',
);
