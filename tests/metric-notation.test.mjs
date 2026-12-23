import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classicLabels, networkLabels, aliases } from '../web/metric-notation.js';
import { simulate, theory } from '../web/engine.js';
import { NETWORK_PRESETS } from '../web/network-presets.js';
import { expandModel } from '../web/network-model.js';
import { simulateNetwork } from '../web/network-engine.js';
import { analyzeNetwork } from '../web/network-analysis.js';

test('Classic metrics and analytic aliases have named symbols', () => {
  for (const r of [simulate({ duration: 5 }), theory({})]) {
    for (const key of Object.keys(r.metrics)) assert.ok(classicLabels[aliases[key] ?? key], key);
  }
  assert.match(classicLabels.utilization[0], / ρ$/);
  assert.match(classicLabels.rejectionProbability[0], / Pотк$/);
});
test('Network metrics and supported preset analytics have readable labels', () => {
  const models = NETWORK_PRESETS.map((p) => expandModel(p.model));
  const m = models[0];
  m.settings = { ...m.settings, duration: 5, warmup: 0 };
  for (const r of [simulateNetwork(m), ...models.map((x) => analyzeNetwork(x))]) {
    for (const key of Object.keys(r?.metrics ?? {})) assert.ok(networkLabels[key], key);
  }
  assert.match(networkLabels.lossProbability, / Pпот$/);
});
