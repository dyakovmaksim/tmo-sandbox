import assert from 'node:assert/strict';
import { simulate, theory, courseTheory, validateConfig, PRESETS } from '../web/engine.js';
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);

assert.equal(PRESETS.loss1.queueCapacity, 0);
assert.equal(PRESETS.full.cooperation, 'full');
assert.throws(() => validateConfig({ servers: 0 }), RangeError);
assert.throws(() => validateConfig({ serviceRate: -1 }), RangeError);
assert.throws(() => validateConfig({ arrivalDistribution: 'invalid' }), RangeError);

{
  const a = simulate({ ...PRESETS.mm1, duration: 1000, seed: 33 });
  const b = simulate({ ...PRESETS.mm1, duration: 1000, seed: 33 });
  assert.deepEqual(a, b, 'seeded runs must be identical');
  assert.equal(a.metrics.arrivals, a.metrics.accepted + a.metrics.blocked);
  assert.equal(
    a.metrics.accepted,
    a.metrics.completed + a.metrics.abandoned + a.metrics.timedOut + a.metrics.finalSystemSize,
  );
  near(
    a.distribution.reduce((s, x) => s + x.probability, 0),
    1,
  );
  near(a.metrics.meanSystemSize, a.metrics.meanQueueLength + a.metrics.utilization);
}
{
  const t = theory({ ...PRESETS.mm1, arrivalRate: 0.6 });
  near(t.metrics.meanQueueLength, 0.9, 1e-7);
  near(t.metrics.meanSystemSize, 1.5, 1e-7);
  near(t.metrics.meanWaitingTime, 1.5, 1e-7);
  near(t.metrics.idleProbability, 0.4, 1e-7);
}
{
  const t = theory({ arrivalRate: 0.99999, serviceRate: 1, servers: 1 });
  near(t.metrics.meanSystemSize, 99999, 0.001);
  assert.ok(t.tailProbability > 0.99, 'truncated chart must expose undisplayed tail');
}
{
  const t = theory({ ...PRESETS.loss1, arrivalRate: 2, serviceRate: 3 });
  near(t.metrics.rejectionProbability, 0.4);
  near(t.metrics.throughput, 1.2);
  near(t.metrics.meanWaitingTime, 0);
}
{
  const t = theory({ ...PRESETS.closed, population: 6, servers: 2 });
  near(
    t.probabilities.reduce((s, x) => s + x, 0),
    1,
  );
  assert.equal(t.probabilities.length, 7);
  near(t.metrics.meanSystemSize, t.metrics.throughput * t.metrics.meanSojournTime);
}
{
  const t = theory({ ...PRESETS.closed, population: 6, servers: 2, queueCapacity: 1 });
  assert.equal(t.probabilities.length, 4);
  assert.ok(t.metrics.rejectionProbability > 0);
}
{
  const c = { ...PRESETS.loss, arrivalRate: 4, duration: 10000, seed: 7 };
  const s = simulate(c),
    t = theory(c);
  assert.ok(
    Math.abs(s.metrics.rejectionProbability - t.metrics.rejectionProbability) < 0.035,
    'loss simulation should approach Erlang B',
  );
}
{
  const c = { ...PRESETS.timeout, arrivalRate: 0.1, duration: 10000, seed: 19 };
  const s = simulate(c);
  assert.ok(
    Math.abs(
      s.metrics.timedOut / (s.metrics.completed + s.metrics.timedOut) -
        Math.exp(-c.serviceRate * c.serviceTimeout),
    ) < 0.04,
    'timeout proportion should approach exp(-μT)',
  );
  near(courseTheory(c).timeout.timeoutProbability, Math.exp(-1.5));
}
{
  const c = { ...PRESETS.errors, arrivalRate: 0.1, duration: 10000, seed: 19 };
  const s = simulate(c);
  assert.ok(s.metrics.errors > 100 && s.metrics.retries === s.metrics.errors);
  assert.ok(s.metrics.completed > 900, 'retrying error model eventually completes most arrivals');
  assert.equal(theory(c), null, 'classic formulas must not be shown for retries');
  near(courseTheory(c).errors.meanAttempts, 1.25);
}
{
  const c = { ...PRESETS.full, duration: 20000, seed: 21, arrivalRate: 1.5 };
  const s = simulate(c),
    t = theory(c);
  assert.ok(Math.abs(s.metrics.meanSystemSize - t.metrics.meanSystemSize) < 0.2);
  assert.ok(t.model.includes('nμ'));
}
{
  const s = simulate({ ...PRESETS.impatient, duration: 1000, seed: 5 });
  assert.ok(s.metrics.abandoned > 0);
  assert.equal(
    s.metrics.accepted,
    s.metrics.completed + s.metrics.abandoned + s.metrics.finalSystemSize,
  );
}
{
  const s = simulate({ ...PRESETS.unreliable, duration: 1000, seed: 6 });
  assert.ok(s.metrics.availability < 1);
  assert.ok(s.events.some((e) => e.type === 'breakdown'));
}
{
  const s = simulate({
    arrivalRate: 10,
    serviceRate: 1,
    duration: 1e4,
    maxEvents: 1000,
    maxActive: 100,
  });
  assert.ok(s.metrics.observedDuration < 1e4);
  assert.ok(s.warnings.some((w) => w.includes('предел событий')));
}

console.log('PASS: 13 queue engine scenarios and invariants');
{
  const t = theory(PRESETS.loss1);
  assert.equal(t.metrics.waitedProbability, 0, 'Loss arrivals admitted to service never wait');
}
{
  const s = simulate({ arrivalRate: 20, serviceRate: 1, duration: 50, maxActive: 3, maxEvents: 10000 });
  assert.ok(s.warnings.some((w) => w.includes('защитный предел')));
}
console.log('PASS: 2 additional guard / conditional probability checks');
