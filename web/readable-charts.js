import { formatValue } from './precision.js';
/** Small accessible Canvas charts for the coursework sandbox. All data comes from the DES result. */
const mounted = new WeakMap();
const fmt = (v, d = 2) =>
  Number.isFinite(v) ? v.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function stepSize(max, target = 4, integer = false) {
  if (!(max > 0)) return 1;
  const rough = max / target,
    p = 10 ** Math.floor(Math.log10(rough)),
    f = rough / p;
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  return integer ? Math.max(1, Math.ceil(step)) : step;
}
function pointAt(values, t) {
  let lo = 0,
    hi = values.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (values[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return values[lo];
}
function init(canvas) {
  const frame = canvas.closest('.chart-frame'),
    tip = document.createElement('div'),
    marker = document.createElement('div');
  tip.className = 'chart-tooltip';
  tip.hidden = true;
  marker.className = 'chart-playhead';
  marker.hidden = true;
  frame.append(marker, tip);
  const st = {
    canvas,
    frame,
    tip,
    marker,
    spec: null,
    pointer: null,
    keyboard: null,
    geom: null,
    playhead: null,
  };
  const inspect = (e) => {
    const r = canvas.getBoundingClientRect();
    st.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    st.keyboard = null;
    draw(st);
  };
  canvas.addEventListener('pointermove', inspect);
  canvas.addEventListener('pointerdown', inspect);
  canvas.addEventListener('pointerleave', () => {
    st.pointer = null;
    st.keyboard = null;
    draw(st);
  });
  canvas.addEventListener('blur', () => {
    st.pointer = null;
    st.keyboard = null;
    draw(st);
  });
  canvas.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Escape') {
      st.pointer = null;
      st.keyboard = null;
      draw(st);
      return;
    }
    const len = st.geom?.items?.length || 0;
    if (!len) return;
    let i = st.keyboard ?? 0;
    if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = len - 1;
    else i = clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, len - 1);
    st.keyboard = i;
    st.pointer = null;
    draw(st);
  });
  canvas.tabIndex = 0;
  canvas.setAttribute(
    'aria-label',
    (canvas.getAttribute('aria-label') || 'График') + '. Стрелки влево и вправо — просмотр значений.',
  );
  mounted.set(canvas, st);
  return st;
}
function colors() {
  const s = getComputedStyle(document.documentElement),
    light = document.documentElement.dataset.theme === 'light';
  return {
    text: s.getPropertyValue('--text').trim() || '#fff',
    muted: s.getPropertyValue('--muted').trim() || '#a4a7b0',
    line: s.getPropertyValue('--line').trim() || '#34373f',
    surface: s.getPropertyValue('--surface').trim() || '#181a1e',
    sim: light ? '#7057be' : '#b7a5f7',
    theory: light ? '#3379aa' : '#83b5e5',
    busy: light ? '#4d6c35' : '#c6db79',
  };
}
function draw(st) {
  const { canvas, spec, tip } = st;
  if (!spec) return;
  const rect = canvas.getBoundingClientRect(),
    w = rect.width,
    h = rect.height;
  if (w < 40 || h < 70) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const C = colors(),
    l = 46,
    r = 14,
    t = 22,
    b = 43,
    pw = Math.max(1, w - l - r),
    ph = Math.max(1, h - t - b);
  ctx.font = '11px Onest, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  const axes = (max, step, unit) => {
    const Y = (v) => t + ph - (v / max) * ph;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'left';
    ctx.fillText(unit, 4, 8);
    ctx.textAlign = 'right';
    const ticks = [];
    for (let v = 0; v <= max + 1e-8; v += step) ticks.push(v);
    if (Math.abs((ticks.at(-1) ?? 0) - max) > 1e-8) ticks.push(max);
    for (const v of ticks) {
      const y = Y(v);
      ctx.strokeStyle = C.line;
      ctx.beginPath();
      ctx.moveTo(l, y);
      ctx.lineTo(w - r, y);
      ctx.stroke();
      ctx.fillStyle = C.muted;
      ctx.fillText(fmt(v, step < 0.1 ? Math.min(6, Math.ceil(-Math.log10(step)) + 1) : 1), l - 7, y);
    }
    ctx.strokeStyle = C.muted;
    ctx.beginPath();
    ctx.moveTo(l, t);
    ctx.lineTo(l, t + ph);
    ctx.lineTo(w - r, t + ph);
    ctx.stroke();
    return Y;
  };
  const labelX = (title) => {
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'center';
    ctx.fillText(title, l + pw / 2, h - 8);
  };
  const showTip = (x, y, rows) => {
    tip.replaceChildren();
    for (const [i, line] of rows.entries()) {
      const e = document.createElement(i === 0 ? 'strong' : 'span');
      e.textContent = line;
      tip.append(e);
    }
    tip.hidden = false;
    const tw = tip.offsetWidth,
      th = tip.offsetHeight;
    tip.style.left = clamp(x + 12, 3, Math.max(3, w - tw - 3)) + 'px';
    tip.style.top = clamp(y - th - 9, 3, Math.max(3, h - th - 3)) + 'px';
  };
  tip.hidden = true;
  if (spec.kind === 'time') {
    const vals = spec.values,
      from = spec.from,
      to = Math.max(from + 1e-8, spec.to),
      visible = vals.filter((p) => p[0] >= from && p[0] <= to),
      start = pointAt(vals, from),
      end = pointAt(vals, to),
      items = [[from, start?.[1] ?? 0], ...visible, [to, end?.[1] ?? 0]].filter((p) =>
        Number.isFinite(p[1]),
      );
    const ymax = items.reduce(
        (a, p) => Math.max(a, p[1]),
        Math.max(spec.integer === false ? 0.001 : 1, spec.capacity || 0, Number(spec.mean) || 0),
      ),
      step = stepSize(ymax, 4, spec.integer !== false),
      max = spec.capacity || Math.ceil(ymax / step) * step,
      Y = axes(max, step, spec.yLabel),
      X = (v) => l + ((v - from) / (to - from)) * pw;
    const tickCount = w < 340 ? 3 : 4;
    ctx.textAlign = 'center';
    ctx.fillStyle = C.muted;
    for (let i = 0; i <= tickCount; i++) {
      const v = from + ((to - from) * i) / tickCount;
      ctx.fillText(fmt(v, to - from < 20 ? 2 : 1), X(v), h - 27);
    }
    labelX('Модельное время, ч');
    const color =
      spec.color === 'busy'
        ? C.busy
        : spec.color === 'arrival'
          ? C.theory
          : spec.color === 'service'
            ? C.busy
            : C.sim;
    ctx.save();
    ctx.beginPath();
    ctx.rect(l, t, pw, ph);
    ctx.clip();
    if (items.length) {
      ctx.beginPath();
      ctx.moveTo(X(items[0][0]), Y(0));
      let previous = items[0][1];
      for (const [x, y] of items) {
        if (!spec.linear) ctx.lineTo(X(x), Y(previous));
        ctx.lineTo(X(x), Y(y));
        previous = y;
      }
      ctx.lineTo(X(items.at(-1)[0]), Y(0));
      ctx.closePath();
      ctx.fillStyle = color + '1a';
      ctx.fill();
      if (Number.isFinite(spec.mean)) {
        ctx.strokeStyle = C.theory;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(l, Y(spec.mean));
        ctx.lineTo(w - r, Y(spec.mean));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(X(items[0][0]), Y(items[0][1]));
      previous = items[0][1];
      for (const [x, y] of items.slice(1)) {
        if (!spec.linear) ctx.lineTo(X(x), Y(previous));
        ctx.lineTo(X(x), Y(y));
        previous = y;
      }
      ctx.stroke();
    }
    ctx.restore();
    st.geom = { items, from, to, l, pw, t, ph };
    let hovered = null;
    if (st.keyboard != null) hovered = items[Math.min(st.keyboard, items.length - 1)];
    else if (
      st.pointer &&
      st.pointer.x >= l - 4 &&
      st.pointer.x <= w - r + 4 &&
      st.pointer.y >= t - 8 &&
      st.pointer.y <= t + ph + 8
    ) {
      const time = from + clamp((st.pointer.x - l) / pw, 0, 1) * (to - from),
        point = pointAt(items, time);
      hovered = spec.integer === false && !spec.linear ? [time, point[1]] : point;
    }
    if (hovered) {
      const [time, value] = hovered,
        x = X(time),
        y = Y(value);
      ctx.strokeStyle = C.muted;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, t);
      ctx.lineTo(x, t + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      showTip(x, y, [
        'Время: ' + fmt(time, 3) + ' ч',
        spec.tooltipLabel +
          ': ' +
          formatValue(value, 6, spec.integer !== false) +
          (spec.capacity ? ' из ' + spec.capacity : ''),
      ]);
    }
  } else {
    const buckets = buildDistributionBuckets(
      spec.observed,
      spec.theory,
      spec.tail,
      w < 380 ? 5 : w < 620 ? 8 : 12,
    );
    const actualMax = buckets.reduce((n, b) => Math.max(n, b.observed * 100, b.theory * 100), 1),
      step = stepSize(actualMax, 4, false),
      max = Math.min(100, Math.ceil(actualMax / step) * step),
      Y = axes(Math.max(1, max), step, 'Доля времени, %'),
      bw = pw / Math.max(1, buckets.length);
    const hasTheory = spec.theory.length > 0,
      bar = Math.min(38, (bw * 0.68) / (hasTheory ? 2 : 1));
    ctx.textAlign = 'center';
    for (const [i, bucket] of buckets.entries()) {
      const x = l + bw * (i + 0.5);
      ctx.fillStyle = C.sim;
      ctx.fillRect(
        x - (hasTheory ? bar : bar / 2),
        Y(bucket.observed * 100),
        bar,
        Y(0) - Y(bucket.observed * 100),
      );
      if (hasTheory) {
        ctx.fillStyle = C.theory;
        ctx.fillRect(x, Y(bucket.theory * 100), bar, Y(0) - Y(bucket.theory * 100));
      }
      ctx.fillStyle = C.muted;
      const label = bucket.label;
      if (ctx.measureText(label).width <= bw - 3 || i === 0 || i === buckets.length - 1)
        ctx.fillText(label, x, h - 27);
    }
    labelX('Число заявок в системе');
    st.geom = { items: buckets, l, pw, t, ph, bw };
    let i = st.keyboard;
    if (
      i == null &&
      st.pointer &&
      st.pointer.x >= l &&
      st.pointer.x <= w - r &&
      st.pointer.y >= t - 8 &&
      st.pointer.y <= t + ph + 8
    )
      i = clamp(Math.floor((st.pointer.x - l) / bw), 0, buckets.length - 1);
    if (i != null && buckets[i]) {
      const bucket = buckets[i],
        x = l + bw * (i + 0.5),
        yy = Y(Math.max(bucket.observed, bucket.theory) * 100);
      ctx.strokeStyle = C.muted;
      ctx.strokeRect(l + bw * i + 2, t, bw - 4, ph);
      showTip(x, yy, [
        bucket.description,
        'Имитация: ' + formatValue(bucket.observed * 100, 2) + ' %',
        ...(hasTheory ? ['Теория: ' + formatValue(bucket.theory * 100, 2) + ' %'] : []),
      ]);
    }
  }
  updateMarker(st);
}
function updateMarker(st) {
  const m = st.marker,
    g = st.geom;
  if (
    st.spec?.kind !== 'time' ||
    !g ||
    !Number.isFinite(st.playhead) ||
    st.playhead < g.from ||
    st.playhead > g.to
  ) {
    m.hidden = true;
    return;
  }
  m.hidden = false;
  m.style.left = g.l + ((st.playhead - g.from) / (g.to - g.from)) * g.pw + 'px';
  m.style.top = g.t + 'px';
  m.style.height = g.ph + 'px';
}
export function timeChart(canvas, spec) {
  const st = mounted.get(canvas) || init(canvas);
  st.spec = { ...spec, kind: 'time' };
  draw(st);
}
export function distributionChart(canvas, spec) {
  const st = mounted.get(canvas) || init(canvas);
  st.spec = { ...spec, kind: 'distribution' };
  draw(st);
}
export function setChartPlayhead(canvas, t) {
  const st = mounted.get(canvas);
  if (st) {
    st.playhead = t;
    updateMarker(st);
  }
}
export function buildDistributionBuckets(observed, theory, tail = 0, maxBuckets = 10) {
  const obs = observed.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])),
    the = theory.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const observedMax = obs.reduce((m, p) => (p[1] > 0 ? Math.max(m, p[0]) : m), 0);
  let cumulative = 0,
    significantMax = 0;
  for (const [state, p] of the) {
    cumulative += p;
    significantMax = state;
    if (cumulative >= 0.995) break;
  }
  const target = Math.max(0, observedMax, significantMax),
    width = Math.max(1, Math.ceil((target + 1) / Math.max(1, maxBuckets - 1))),
    last = Math.ceil((target + 1) / width) * width - 1;
  const result = [];
  for (let lo = 0; lo <= last; lo += width) {
    const hi = Math.min(last, lo + width - 1),
      label = lo === hi ? String(lo) : lo + '–' + hi;
    result.push({
      label,
      description: lo === hi ? 'Заявок в системе: ' + lo : 'Заявок в системе: ' + lo + '–' + hi,
      lo,
      hi,
      observed: 0,
      theory: 0,
    });
  }
  let remainingO = 0,
    remainingT = Math.max(0, tail || 0);
  for (const [state, p] of obs) {
    const i = Math.floor(state / width);
    if (result[i]) result[i].observed += p;
    else remainingO += p;
  }
  for (const [state, p] of the) {
    const i = Math.floor(state / width);
    if (result[i]) result[i].theory += p;
    else remainingT += p;
  }
  if (remainingO > 1e-10 || remainingT > 1e-10)
    result.push({
      label: '≥ ' + (last + 1),
      description: 'Заявок в системе: ' + (last + 1) + ' и более',
      lo: last + 1,
      hi: Infinity,
      observed: remainingO,
      theory: remainingT,
    });
  return result;
}
