import { chart } from './network-charts.js';

const byId = (id) => document.getElementById(id);
function tag(name, cls = '', text) {
  const node = document.createElement(name);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function action(text, fn) {
  const b = tag('button', 'subtle-button', text);
  b.type = 'button';
  b.onclick = fn;
  return b;
}
export function heading(title, note) {
  const h = tag('div', 'report-heading');
  h.append(tag('h3', '', title));
  if (note) h.append(tag('p', '', note));
  return h;
}
function noticeCount(n) {
  const tab = document.querySelector('[data-results-tab=warnings]');
  tab.querySelector('.notice-count')?.remove();
  if (n) tab.append(tag('span', 'notice-count', n));
}
export function validation(errors = [], warnings = [], calculated = false) {
  const panel = byId('network-warnings');
  const messages = [...new Set(warnings)],
    issues = [...new Set(errors)];
  const title = issues.length
    ? 'Схему нужно исправить'
    : calculated
      ? 'Проверка расчёта'
      : 'Проверка схемы';
  const header = heading(
    title,
    issues.length
      ? 'Исправьте ошибки в компонентах и связях, затем повторите проверку.'
      : messages.length
        ? 'Ошибок в структуре не найдено. Учитывайте замечания при чтении результатов.'
        : 'Ошибок и предупреждений не обнаружено.',
  );
  const retry = action('Проверить схему', () => byId('network-validate').click());
  const top = tag('div', 'report-row');
  top.append(header, retry);
  panel.replaceChildren(top);
  for (const [items, label, cls] of [
    [issues, 'Ошибка', 'error'],
    [messages, 'Примечание', 'note'],
  ]) {
    for (const item of items) {
      const line = tag('div', 'check-line ' + cls);
      line.append(tag('strong', '', label), tag('span', '', item));
      panel.append(line);
    }
  }
  if (!issues.length && !calculated)
    panel.append(
      action('Рассчитать без анимации', () => {
        document.querySelector('[data-results-tab=statistics]').click();
        byId('network-fast').click();
      }),
    );
  noticeCount(issues.length + messages.length);
}
let cleanup,
  selected = 'queue';
export function clearReport(loading = false) {
  cleanup?.();
  cleanup = null;
  noticeCount(0);
  document.querySelector('.stat-details').hidden = true;
  for (const [id, title, copy] of [
    [
      'metrics',
      'Результаты моделирования',
      'Запустите расчёт, чтобы увидеть время ожидания, очередь и потери.',
    ],
    [
      'chart',
      'Динамика сети',
      'После расчёта здесь появятся графики очереди, занятости и времени обслуживания.',
    ],
    [
      'log',
      'Журнал событий',
      'После запуска можно проследить путь каждой записанной заявки по узлам сети.',
    ],
    ['warnings', 'Проверка схемы', 'Проверьте параметры компонентов и связи между ними до запуска.'],
  ]) {
    const box = byId('network-' + id),
      empty = tag('div', 'report-empty'),
      check = id === 'warnings';
    empty.append(
      heading(
        loading ? 'Выполняется расчёт…' : title,
        loading ? 'Показатели появятся после завершения прогона.' : copy,
      ),
    );
    if (!loading)
      empty.append(
        action(check ? 'Проверить схему' : 'Рассчитать без анимации', () =>
          byId(check ? 'network-validate' : 'network-fast').click(),
        ),
      );
    box.replaceChildren(empty);
  }
}
export function renderOverview(box, r, { display, val, table, metricName, metricHints, notationGuide }) {
  const m = r.metrics,
    cycle = !r.model.nodes.some((n) => n.type === 'sink');
  const start = m.warmup || 0,
    stop = m.observedDuration;
  const header = heading('Итоги моделирования', r.model.name || 'Модель сети');
  const top = tag('div', 'report-row');
  top.append(
    header,
    tag('span', 'report-period', 'Период измерения  ' + val(start) + '–' + val(stop) + ' ч'),
  );
  box.replaceChildren(top);
  const flow = tag('div', 'flow-summary'),
    measures = tag('div', 'key-measures');
  const keys = new Set();
  function measure(target, key, label, unit = '', symbol = '', unavailable = false) {
    keys.add(key);
    const kpi = tag('div', 'net-kpi'),
      caption = tag('small', '', label),
      line = tag('div', 'measure-number');
    const number = unavailable ? '—' : display(key, m[key]);
    kpi.tabIndex = 0;
    kpi.dataset.hint = unavailable
      ? 'За период нет завершённых заявок.'
      : metricHints[key] || metricName(key);
    if (symbol) caption.append(tag('span', 'symbol', symbol));
    line.append(tag('strong', String(number).length > 9 ? 'long-value' : '', number));
    if (unit && number !== '—') line.append(tag('span', 'uom', unit));
    kpi.append(caption, line);
    target.append(kpi);
  }
  measure(flow, 'arrivals', 'Поступило', '', 'Nвх');
  measure(flow, 'completed', 'Завершено', '', 'Nвых');
  measure(flow, 'lost', 'Потеряно', '', 'Nпот');
  measure(flow, 'active', 'Осталось в сети', '', 'N(T)');
  const context = tag('p', 'flow-note');
  const notes = [];
  if (start > 0) {
    notes.push('Первые ' + val(start) + ' ч — разогрев.');
    const initial =
      m.totalArrivals - m.arrivals - (m.totalCompleted - m.completed) - (m.totalLost - m.lost);
    if (!m.balance && !m.forked && !m.joined && !m.batched && !m.unbatched && initial >= 0) {
      notes.push('Заявок в сети к началу измерения — ' + val(initial) + '.');
      if (initial && m.completed)
        notes.push('В число завершённых могут входить заявки, поступившие раньше.');
    }
  }
  if (m.forked || m.joined || m.batched || m.unbatched)
    notes.push('При разделении и объединении заявок число входов и выходов может различаться.');
  if (m.balance !== 0) notes.push('Невязка баланса за весь прогон — ' + val(m.balance) + '.');
  context.textContent = notes.join(' ');
  box.append(flow);
  if (notes.length) box.append(context);
  const focus = tag('div', 'report-focus'),
    figure = tag('div', 'overview-plot');
  measure(
    measures,
    'throughput',
    cycle ? 'Частота циклов' : 'Пропускная способность',
    cycle ? 'циклов/ч' : 'заявок/ч',
    cycle ? 'X' : 'A',
  );
  measure(measures, 'meanQueue', 'Средняя очередь', 'заявок', 'Lq');
  measure(measures, 'meanSystem', 'В среднем в сети', 'заявок', 'L');
  measure(measures, 'meanWait', 'Среднее ожидание', 'ч', 'Wq', !m.completed);
  measure(measures, 'meanSojourn', 'Время в системе', 'ч', 'W', !m.completed);
  measure(measures, 'lossProbability', 'Доля потерь', '', 'Pпот');
  measures.lastChild.dataset.hint =
    m.lossProbability == null
      ? 'Доля не определена для этой структуры сети или нет поступлений.'
      : 'Доля потерянных из числа заявок, поступивших за период измерения.';
  const select = tag('div', 'trend-switch');
  select.setAttribute('role', 'group');
  select.setAttribute('aria-label', 'Показатель на графике');
  const title = tag('div', 'report-row'),
    canvas = tag('canvas'),
    choices = [
      ['queue', 'Очередь', 'заявок'],
      ['system', 'В сети', 'заявок'],
      ['busy', 'Занято', 'каналов'],
    ];
  title.append(tag('h4', '', 'Динамика сети'), select);
  figure.append(title, canvas);
  canvas.setAttribute('role', 'img');
  const choose = (key) => {
    cleanup?.();
    selected = key;
    for (const b of select.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
    const [, label, unit] = choices.find((x) => x[0] === key);
    canvas.setAttribute('aria-label', label + ' в течение прогона, ' + unit);
    cleanup = chart(canvas, [{ label, data: r.series.map((x) => [x.t, x[key]]) }], {
      step: true,
      area: true,
      xLabel: 'Время, ч',
      yLabel: unit,
    });
  };
  for (const [key, label] of choices) {
    const b = action(label, () => choose(key));
    b.dataset.key = key;
    select.append(b);
  }
  focus.append(figure, measures);
  box.append(focus);
  choose(selected);
  const all = tag('details', 'extra-metrics');
  const rows = Object.entries(m)
    .filter(
      ([k, v]) => k !== 'rejectionProbability' && !keys.has(k) && (v == null || typeof v === 'number'),
    )
    .map(([k, v]) => [metricName(k), display(k, v)]);
  all.append(tag('summary', '', 'Дополнительные показатели'), table(['Показатель', 'Значение'], rows));
  box.append(all, notationGuide(true));
  document.querySelector('.stat-details').hidden = false;
}
export function renderJournal(holder, r, names, format, table, current) {
  const events = r.events || [],
    size = 50;
  const nodes = new Map(r.model.nodes.map((n) => [n.id, n.label || n.id]));
  const controls = tag('div', 'journal-filters net-control-grid'),
    pages = tag('div', 'journal-pages'),
    info = tag('span', 'net-muted');
  info.setAttribute('aria-live', 'polite');
  const filter = (label, items, all) => {
    const wrap = tag('label', '', label),
      select = tag('select');
    select.add(new Option(all, ''));
    for (const [id, text] of items) select.add(new Option(text, id));
    wrap.append(select);
    controls.append(wrap);
    return select;
  };
  const kind = filter(
    'Событие',
    Array.from(new Set(events.map((e) => e.kind)), (k) => [k, names[k] || k]),
    'Все события',
  );
  const component = filter('Компонент', nodes, 'Все компоненты');
  const job = tag('input');
  job.type = 'search';
  job.placeholder = 'Номер заявки';
  const label = tag('label', '', 'Заявка');
  label.append(job);
  controls.append(label);
  let offset = 0,
    filtered = [];
  const prev = action('Назад', () => {
      offset -= size;
      page();
    }),
    next = action('Далее', () => {
      offset += size;
      page();
    });
  pages.append(prev, info, next);
  const tableBox = tag('div', 'journal-body');
  function page() {
    const chunk = filtered.slice(offset, offset + size);
    const rows = chunk.map((i) => {
      const e = events[i];
      return [
        format(e.time),
        names[e.kind] || e.kind,
        nodes.get(e.nodeId) || e.nodeId || '—',
        e.jobId ?? '—',
        e.from && e.to ? (nodes.get(e.from) || e.from) + ' → ' + (nodes.get(e.to) || e.to) : '—',
      ];
    });
    const t = table(['Время, ч', 'Событие', 'Компонент', 'Заявка', 'Переход'], rows);
    t.querySelectorAll('tbody tr').forEach((tr, i) => {
      tr.dataset.eventIndex = chunk[i];
      tr.classList.toggle('event-active', chunk[i] === current() - 1);
    });
    info.textContent = filtered.length
      ? offset + 1 + '–' + (offset + rows.length) + ' из ' + filtered.length
      : '0 событий';
    prev.disabled = !offset;
    next.disabled = offset + size >= filtered.length;
    tableBox.replaceChildren(
      rows.length
        ? t
        : tag(
            'p',
            'net-muted',
            events.length
              ? 'Ничего не найдено. Измените фильтры.'
              : 'В этом прогоне нет записанных событий.',
          ),
    );
  }
  function search() {
    offset = 0;
    filtered = [];
    const id = job.value.trim();
    events.forEach((e, i) => {
      if (
        (!kind.value || e.kind === kind.value) &&
        (!component.value || e.nodeId === component.value) &&
        (!id || String(e.jobId ?? '') === id)
      )
        filtered.push(i);
    });
    page();
  }
  controls.append(
    action('Сбросить', () => {
      job.value = kind.value = component.value = '';
      search();
    }),
  );
  controls.addEventListener('input', search);
  holder.replaceChildren(
    heading(
      'Журнал событий',
      'Показаны записанные события прогона. Выберите компонент или введите номер заявки, чтобы проследить её путь.',
    ),
    controls,
    pages,
    tableBox,
  );
  search();
  return page;
}
