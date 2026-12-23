import { simulate, theory } from './engine.js';
self.onmessage = ({ data }) => {
  try {
    if (data.kind === 'optimization') {
      const rows = [];
      for (let n = data.min || 1; n <= data.max; n++) {
        const config = { ...data.config, servers: n };
        const analytic = theory(config);
        const result = analytic?.metrics ? analytic : simulate(config);
        rows.push({
          n,
          metrics: result.metrics,
          method: analytic?.metrics
            ? 'Теория'
            : analytic?.stable === false
              ? 'Неустойчива · имитация'
              : 'Имитация',
          unstable: analytic?.stable === false,
        });
      }
      self.postMessage({ rows });
    } else {
      const result = simulate(data.config);
      self.postMessage({ result, analytic: theory(data.config) });
    }
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};
