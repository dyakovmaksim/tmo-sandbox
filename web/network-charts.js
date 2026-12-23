import { formatValue } from './precision.js';
const colors = ['#a898ed', '#83b5e5', '#c6db79', '#e7b46c', '#e6a0bd', '#eb7957'];
const finite = Number.isFinite;
export const palette = colors;
export function chart(
  canvas,
  series,
  { area = false, bars = false, step = false, xLabel = '', yLabel = '', integerX = false } = {},
) {
  if (!canvas) return () => {};
  let original = series.map((s, i) => ({
      ...s,
      color: s.color || colors[i % colors.length],
      data: s.data.filter((p) => finite(p[0]) && finite(p[1])),
    })),
    range = null,
    hover = null;
  const container = canvas.parentElement,
    info = document.createElement('div');
  info.className = 'net-chart-info';
  info.textContent = [xLabel, yLabel].filter(Boolean).join(' · ');
  container.append(info);
  const all = original.flatMap((s) => s.data),
    minX = Math.min(0, ...all.slice(0, 1).map((p) => p[0])),
    maxX = all.reduce((m, p) => Math.max(m, p[0]), 1);
  let raf = 0;
  function draw() {
    const box = canvas.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    const width = box.width,
      height = box.height,
      dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement),
      muted = css.getPropertyValue('--muted').trim() || '#a4a7b0',
      line = css.getPropertyValue('--line').trim() || '#343740';
    const lo = range?.[0] ?? minX,
      hi = range?.[1] ?? maxX,
      ys = all.filter((p) => p[0] >= lo && p[0] <= hi),
      minY = ys.reduce((m, p) => Math.min(m, p[1]), 0) * 1.08,
      peak = ys.reduce((m, p) => Math.max(m, p[1]), 0),
      maxY = area ? 4 * Math.max(1, Math.ceil(peak / 4)) : peak * 1.08 || 1,
      ml = 42,
      mr = 23,
      mt = 15,
      mb = 25,
      pw = width - ml - mr,
      ph = height - mt - mb,
      X = (x) => ml + ((x - lo) / (hi - lo || 1)) * pw,
      Y = (y) => mt + ph - ((y - minY) / (maxY - minY)) * ph;
    ctx.font = '11px Onest, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = line;
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const val = minY + ((maxY - minY) * i) / 4,
        y = Y(val);
      ctx.beginPath();
      ctx.moveTo(ml, y);
      ctx.lineTo(width - mr, y);
      ctx.stroke();
      ctx.fillText(val.toLocaleString('ru-RU', { maximumFractionDigits: 2 }), ml - 6, y);
    }
    ctx.textAlign = 'center';
    const ticks = Math.min(width < 400 ? 3 : 5, integerX ? Math.max(1, Math.floor(hi - lo)) : 5);
    for (let i = 0; i <= ticks; i++) {
      const val = lo + ((hi - lo) * i) / ticks;
      ctx.fillText(
        val.toLocaleString('ru-RU', { maximumFractionDigits: integerX ? 0 : 2 }),
        X(val),
        height - 11,
      );
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(ml, mt, pw, ph);
    ctx.clip();
    for (const [j, s] of original.entries()) {
      const ink = area ? css.getPropertyValue('--accent').trim() : s.color;
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineWidth = 1.7;
      if (bars) {
        const bw = Math.max(1, Math.min(20, (pw / Math.max(1, s.data.length) / original.length) * 0.8));
        for (const [x, y] of s.data)
          ctx.fillRect(X(x) + bw * (j - (original.length - 1) / 2) - bw / 2, Y(y), bw, Y(0) - Y(y));
      } else {
        ctx.beginPath();
        let last = null;
        for (const [x, y] of s.data) {
          if (last) {
            if (step) ctx.lineTo(X(x), Y(last[1]));
            ctx.lineTo(X(x), Y(y));
          } else ctx.moveTo(X(x), Y(y));
          last = [x, y];
        }
        ctx.stroke();
        if (area && last) {
          const fill = ctx.createLinearGradient(0, mt, 0, mt + ph);
          fill.addColorStop(0, ink + '50');
          fill.addColorStop(1, ink + '07');
          ctx.lineTo(X(last[0]), Y(0));
          ctx.lineTo(X(s.data[0][0]), Y(0));
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
        }
      }
    }
    if (hover !== null) {
      const xx = lo + ((hover - ml) / pw) * (hi - lo);
      ctx.strokeStyle = muted;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hover, mt);
      ctx.lineTo(hover, height - mb);
      ctx.stroke();
      ctx.setLineDash([]);
      const nearest = original
        .map((s) => [
          s.label,
          s.data.reduce(
            (a, b) => (Math.abs(b[0] - xx) < Math.abs((a?.[0] ?? Infinity) - xx) ? b : a),
            null,
          ),
        ])
        .filter((p) => p[1]);
      info.textContent =
        nearest
          .filter(([, p]) => p)
          .slice(0, 5)
          .map(([label, p]) => label + ': ' + formatValue(p[1]))
          .join(' · ') +
        ' · x=' +
        xx.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
    }
    ctx.restore();
  }
  const schedule = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
  };
  const pointer = (e) => {
    const b = canvas.getBoundingClientRect();
    hover = e.clientX - b.left;
    schedule();
  };
  const leave = () => {
    hover = null;
    info.textContent = [xLabel, yLabel].filter(Boolean).join(' · ');
    schedule();
  };
  const zoom = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const b = canvas.getBoundingClientRect(),
      at = Math.max(0, Math.min(1, (e.clientX - b.left - 42) / (b.width - 54))),
      lo = range?.[0] ?? minX,
      hi = range?.[1] ?? maxX,
      span = hi - lo,
      factor = e.deltaY > 0 ? 1.2 : 0.8,
      newSpan = Math.max((maxX - minX) / 100, Math.min(maxX - minX, span * factor)),
      center = lo + at * span;
    let left = center - at * newSpan;
    left = Math.max(minX, Math.min(maxX - newSpan, left));
    range = [left, left + newSpan];
    schedule();
  };
  const reset = () => {
    range = null;
    schedule();
  };
  canvas.addEventListener('pointermove', pointer);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('wheel', zoom, { passive: false });
  canvas.addEventListener('dblclick', reset);
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  schedule();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(raf);
    canvas.removeEventListener('pointermove', pointer);
    canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('wheel', zoom);
    canvas.removeEventListener('dblclick', reset);
    info.remove();
  };
}
export function histogram(values, bins = 25) {
  const vals = values.filter(finite);
  if (!vals.length) return [];
  const lo = vals.reduce((m, x) => Math.min(m, x), Infinity),
    hi = vals.reduce((m, x) => Math.max(m, x), -Infinity),
    step = (hi - lo || 1) / bins,
    counts = Array(bins).fill(0);
  for (const x of vals) counts[Math.max(0, Math.min(bins - 1, Math.floor((x - lo) / step)))]++;
  return counts.map((n, i) => [lo + (i + 0.5) * step, n / vals.length]);
}
export function ecdf(values) {
  const xs = values.filter(finite).sort((a, b) => a - b);
  if (!xs.length) return [];
  const stride = Math.max(1, Math.ceil(xs.length / 1000));
  return xs.flatMap((v, i) =>
    i % stride === 0 || i === xs.length - 1 ? [[v, (i + 1) / xs.length]] : [],
  );
}
