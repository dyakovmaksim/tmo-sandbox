import { readFileSync } from 'node:fs';
import { PRESETS, validateConfig, theory } from '../web/engine.js';
import { cases } from './reference-examples.mjs';
import { resultModes } from '../web/lab-cases.js';
const source = JSON.parse(readFileSync(new URL('./practice-reference.json', import.meta.url)));
const keys = {
  U: 'utilization',
  N: 'busyChannels',
  B: 'rejectionProbability',
  Q: 'admissionProbability',
  A: 'throughput',
  C: 'waitedProbability',
  Lq: 'meanQueue',
  L: 'meanSystem',
  W: 'meanSojourn',
  Wq: 'meanWait',
  Wqs: 'meanWait',
  Ws: 'meanSojourn',
  Pc: 'completeShare',
  Pt: 'timeoutShare',
  S: 'meanServiceTime',
  At: 'interruptionRate',
  M: 'attemptsPerSuccess',
  R: 'repeatsPerSuccess',
};
export const checks = source.map(([id, title, method, ref, changes]) => {
  const [key, , opts] = cases[id],
    c = validateConfig({ ...PRESETS[key], ...opts, ...changes });
  const mode = resultModes(c, theory(c), key).find((v) => v.id === method);
  const values = Object.entries(ref).map(([k, expected]) => {
    const factor = ['W', 'Wq', 'S'].includes(k) ? 60 : ['Ws', 'Wqs'].includes(k) ? 3600 : 1;
    const got = /^P\d+$/.test(k)
      ? mode.probabilities[Number(k.slice(1))]
      : mode.values[keys[k]] * factor;
    const tolerance = 0.5 * 10 ** -(expected.split('.')[1]?.length || 0);
    return { k, expected, got, match: Math.abs(got - Number(expected)) <= tolerance + 1e-12 };
  });
  return { title, method, values, c };
});
