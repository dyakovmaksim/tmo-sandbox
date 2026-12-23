// Presentation only. Preserve the underlying values for subsequent calculations and exports.
const key = 'tmo-display-precision';
const valid = (value) => (/^[0-8]$/.test(value) ? String(value) : 'auto');
let places = 'auto';
try {
  places = valid(localStorage.getItem(key));
} catch {}
const cache = new Map();
export function formatValue(value, defaultDigits = 3, integer = false) {
  if (!Number.isFinite(value)) return '—';
  const fixed = !integer && places !== 'auto';
  const digits = integer ? 0 : fixed ? Number(places) : defaultDigits;
  const id = digits + (fixed ? 'f' : 'a');
  if (!cache.has(id))
    cache.set(
      id,
      new Intl.NumberFormat('ru-RU', {
        maximumFractionDigits: digits,
        minimumFractionDigits: fixed ? digits : 0,
      }),
    );
  return cache
    .get(id)
    .format(value)
    .replace(/^-0(?=,0+$|$)/, '0');
}
export function attachPrecision(select, refresh) {
  select.add(new Option('Авто', 'auto'));
  for (let i = 0; i <= 8; i++)
    select.add(
      new Option(i + ' ' + (i === 1 ? 'знак' : i >= 2 && i <= 4 ? 'знака' : 'знаков'), String(i)),
    );
  select.value = places;
  const update = (value) => {
    const next = valid(value);
    if (places === next) return;
    places = next;
    select.value = places;
    refresh();
  };
  select.addEventListener('change', () => {
    update(select.value);
    try {
      localStorage.setItem(key, places);
    } catch {}
  });
  window.addEventListener('storage', (e) => {
    if (e.key === key) update(e.newValue);
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted)
      try {
        update(localStorage.getItem(key));
      } catch {}
  });
}
