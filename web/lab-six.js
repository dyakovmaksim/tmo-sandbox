// Separate worksheet transcription, never used to drive transitions or optimization.
export function labSix(c) {
  if (
    !c.population ||
    c.servers !== 1 ||
    c.queueCapacity !== null ||
    c.patienceRate ||
    c.breakdownRate ||
    c.errorProbability ||
    c.serviceTimeout ||
    c.arrivalSchedule.length ||
    c.serviceSchedule.length ||
    c.arrivalDistribution.type !== 'exponential' ||
    c.serviceDistribution.type !== 'exponential' ||
    c.discipline !== 'fifo'
  )
    return null;
  const N = c.population,
    mu = c.serviceRate,
    x = c.arrivalRate / mu;
  const logP0 = -N * Math.log1p(x),
    p0 = Math.exp(logP0),
    u = -Math.expm1(logP0);
  const L = (N * x) / (1 + x),
    Lq = Math.max(0, L - u),
    rate = mu * u;
  const rows = [
    ['Параметр ρ', 'μ/ω', 1 / x, ''],
    ['Простой P₀', '(1 + ω/μ)⁻ᴺ', p0, '%'],
    ['Загрузка U', '1 − P₀', u, '%'],
    ['В системе L', 'Σ kPₖ', L, 'заявок'],
    ['В очереди Lq', 'L − U', Lq, 'заявок'],
    ['Пропускная способность λэфф', 'μU', rate, 'заявок/ч'],
    ['В системе W', 'L/λэфф', L / rate, 'ч'],
    ['В очереди Wq', 'Lq/λэфф', Lq / rate, 'ч'],
  ];
  let logP = logP0;
  const probabilities = [p0];
  for (let k = 1; k <= Math.min(N, 120); k++) {
    logP += Math.log(((N - k + 1) * x) / k);
    probabilities.push(Math.exp(logP));
  }
  return {
    rows,
    probabilities,
    metrics: {
      idleProbability: p0,
      utilization: u,
      meanSystem: L,
      meanQueue: Lq,
      throughput: rate,
      meanSojourn: L / rate,
      meanWait: Lq / rate,
    },
  };
}
