// One event per row. Blank lines are allowed, missing fields are not.
export function parseArrivalCsv(text) {
  const times = [];
  let first = true;
  for (const [index, row] of text
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .entries()) {
    if (!row.trim()) continue;
    const field = row
      .split(/[;,\t]/, 1)[0]
      .trim()
      .replace(/^"(.*)"$/, '$1');
    const header = first;
    first = false;
    if (header && /^(time|t|arrival[ _-]?time|время( поступления)?)$/iu.test(field)) continue;
    const time = Number(field);
    if (!/^[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(field) || !Number.isFinite(time)) {
      throw Error(
        'Строка ' + (index + 1) + '. В первом столбце укажите неотрицательное время, например 1.5.',
      );
    }
    times.push(time);
  }
  if (!times.length) throw Error('В CSV нет поступлений.');
  return times.sort((a, b) => a - b);
}
