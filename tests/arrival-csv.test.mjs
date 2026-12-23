import { sampleArrivalTimes, validateFlow } from '../web/random.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArrivalCsv } from '../web/arrival-csv.js';
test('CSV preserves simultaneous arrivals and sorts the input', () => {
  assert.deepEqual(parseArrivalCsv('\uFEFFtime,id\r\n2,b\r\n0,a\n2,c\n'), [0, 2, 2]);
  assert.deepEqual(parseArrivalCsv('время;заявка\n1.2;A\n.4;B'), [0.4, 1.2]);
});
test('CSV identifies malformed rows instead of dropping arrivals', () => {
  for (const bad of ['oops', ',id', '-1', '1e999', 'time', '0x12']) {
    assert.throws(() => parseArrivalCsv('time\n1\n' + bad + '\n2'), /Строка 3/);
  }
  assert.throws(() => parseArrivalCsv('time\n'), /нет поступлений/);
});
test('Embedded CSV and file import have identical validation and horizon handling', () => {
  const csv = 'time\n2\n\n1\n3\n';
  assert.deepEqual(sampleArrivalTimes({ type: 'csv', csv }, null, 2), [1, 2]);
  assert.throws(() => validateFlow({ type: 'csv', csv: 'time\n1\n,missing' }), /Строка 3/);
  const times = [3, 2, 2];
  assert.deepEqual(sampleArrivalTimes({ type: 'schedule', times }, null, 2), [2, 2]);
  assert.deepEqual(times, [3, 2, 2]);
});
