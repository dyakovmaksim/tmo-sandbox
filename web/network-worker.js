import { setExperimentValue } from './experiment-params.js';
import { simulateNetwork, validateNetwork } from './network-engine.js';
import { expandModel } from './network-model.js';
import { analyzeNetwork } from './network-analysis.js';
function metric(result, key) {
  return (
    result.metrics?.[key] ??
    (key === 'rejectionProbability' ? result.metrics?.lossProbability : null) ??
    result.metrics?.[
      {
        meanQueue: 'meanQueueLength',
        meanWait: 'meanWaitingTime',
        meanSystem: 'meanSystemSize',
        meanSojourn: 'meanSojournTime',
      }[key]
    ] ??
    null
  );
}
function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function statistics(values) {
  const v = values.filter(finite),
    n = v.length;
  if (!n) return { n: 0, mean: null, sd: null, low: null, high: null };
  const mean = v.reduce((a, b) => a + b, 0) / n,
    sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  const critical = [
    0, 0, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16,
    2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048,
    2.045,
  ];
  const half = n > 1 ? ((critical[n] || 1.96) * sd) / Math.sqrt(n) : null;
  return {
    n,
    mean,
    sd,
    low: half == null ? null : mean - half,
    high: half == null ? null : mean + half,
  };
}
self.onmessage = ({ data }) => {
  try {
    const validation = validateNetwork(expandModel(data.model));
    if (!validation.valid) throw new Error(validation.errors.join('; '));
    if (data.type === 'experiment') {
      const { replications = 5, sweep, metricKey = 'meanSojourn', common = true } = data;
      const rows = [];
      const values = sweep?.values || [null],
        reps = Math.max(1, Math.min(30, replications));
      let done = 0;
      const total = values.length * reps;
      if (total * Number(data.model.settings.maxEvents || 100000) > 12000000)
        throw Error('Слишком большой бюджет событий: уменьшите число репликаций или лимит событий.');
      for (let i = 0; i < values.length; i++) {
        const sample = [];
        for (let j = 0; j < reps; j++) {
          const model = structuredClone(data.model);
          model.settings.seed =
            (Number(model.settings.seed) + j * 104729 + (common ? 0 : i * 1000003)) >>> 0;
          if (sweep) {
            const n = model.nodes.find((n) => n.id === sweep.node);
            if (!n) throw new Error('Узел для перебора удалён');
            setExperimentValue(n, sweep.param, values[i]);
          }
          const result = simulateNetwork(expandModel(model), { metricsOnly: true });
          sample.push({
            seed: model.settings.seed,
            value: metric(result, metricKey),
            warnings: result.warnings || [],
            metrics: result.metrics,
          });
          self.postMessage({ type: 'progress', done: ++done, total });
        }
        rows.push({ parameter: values[i], sample, ...statistics(sample.map((x) => x.value)) });
      }
      self.postMessage({ type: 'experiment', rows, metricKey });
    } else {
      const compiled = expandModel(data.model);
      const result = simulateNetwork(compiled);
      let analytic = null;
      try {
        analytic = analyzeNetwork(compiled);
      } catch (error) {
        analytic = { applicable: false, reason: error.message };
      }
      self.postMessage({ type: 'result', result, analytic });
    }
  } catch (error) {
    self.postMessage({ type: 'error', error: error.message || String(error) });
  }
};
