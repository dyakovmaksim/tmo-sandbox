/** Piecewise constant intensity in model hours. Intervals are [start,end). */
export function validateRateSchedule(input, duration, name = 'Расписание') {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 100)
    throw new RangeError(`${name}: ожидается не более 100 интервалов.`);
  let previousEnd = 0;
  return input.map((item, index) => {
    if (!item || typeof item !== 'object')
      throw new RangeError(`${name}: неверный интервал ${index + 1}.`);
    const { start, end, rate } = item;
    if (
      ![start, end, rate].every((v) => typeof v === 'number' && Number.isFinite(v)) ||
      start < 0 ||
      !(end > start) ||
      end > duration ||
      rate < 0 ||
      rate > 1e6 ||
      start < previousEnd
    )
      throw new RangeError(
        `${name}: интервалы должны быть непересекающимися, упорядоченными, внутри горизонта, λ/μ от 0 до 1 000 000.`,
      );
    previousEnd = end;
    return { start, end, rate };
  });
}
export function rateAt(base, schedule = [], t = 0) {
  for (const x of schedule || []) {
    if (t < x.start) break;
    if (t < x.end) return x.rate;
  }
  return base;
}
export function ratePoints(base, schedule = [], duration) {
  const boundaries = new Set([0, duration]);
  for (const item of schedule) {
    if (item.start < duration) boundaries.add(item.start);
    if (item.end < duration) boundaries.add(item.end);
  }
  return [...boundaries].sort((a, b) => a - b).map((t) => [t, rateAt(base, schedule, t)]);
}
export function rateWork(base, schedule, from, to) {
  let total = 0,
    time = from;
  for (const item of schedule || []) {
    if (item.end <= time) continue;
    if (item.start >= to) break;
    const gapEnd = Math.min(to, item.start);
    if (gapEnd > time) {
      total += (gapEnd - time) * base;
      time = gapEnd;
    }
    const segmentEnd = Math.min(to, item.end);
    if (segmentEnd > time) {
      total += (segmentEnd - time) * item.rate;
      time = segmentEnd;
    }
  }
  if (time < to) total += (to - time) * base;
  return total;
}
export function timeForWork(base, schedule, from, work) {
  if (work <= 0) return from;
  let time = from;
  for (const item of schedule || []) {
    if (item.end <= time) continue;
    if (item.start > time) {
      const area = (item.start - time) * base;
      if (work <= area && base > 0) return time + work / base;
      work -= area;
      time = item.start;
    }
    const end = item.end,
      area = (end - time) * item.rate;
    if (work <= area && item.rate > 0) return time + work / item.rate;
    work -= area;
    time = end;
  }
  return base > 0 ? time + work / base : Infinity;
}
