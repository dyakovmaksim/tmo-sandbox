// Sweep and "apply best" must change the same distribution parameters.
export function canSweepRate(n) {
  const p = n.params || {},
    d = p.distribution;
  const type = typeof d === 'string' ? d : (d?.type ?? 'exponential');
  if (
    n.type === 'source' &&
    (p.initialJobs || p.interval != null || (p.flow && p.flow.type !== 'poisson'))
  )
    return false;
  return ['exponential', 'deterministic', 'erlang', 'gamma'].includes(type);
}
export function setExperimentValue(n, key, value) {
  const p = n.params;
  if (!Number.isFinite(value) || value < 0) throw Error('Проверьте значение параметра.');
  if (key === 'rate') {
    if (!canSweepRate(n) || value === 0)
      throw Error('Для перебора нужна положительная интенсивность и совместимый закон.');
    if (p.flow?.type === 'poisson') p.flow = { ...p.flow, rate: value };
    const d = typeof p.distribution === 'string' ? { type: p.distribution } : p.distribution;
    if (d?.type === 'deterministic') p.distribution = { type: d.type, value: 1 / value };
    else if (d?.type === 'erlang' || d?.type === 'gamma')
      p.distribution = { type: d.type, shape: d.shape ?? 2, mean: 1 / value };
    else p.distribution = { type: 'exponential', rate: value };
  }
  if (key === 'duration') p.distribution = { type: 'deterministic', value };
  p[key] = value;
}
