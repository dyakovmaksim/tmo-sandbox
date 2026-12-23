import { parseArrivalCsv } from './arrival-csv.js';
import { canSweepRate, setExperimentValue } from './experiment-params.js';
import {
  createRng,
  validateDistribution,
  prepareSampler,
  distributionPdf,
  distributionCdf,
  distributionPmf,
  countCdf,
  sampleArrivalTimes,
} from './random.js';
import { histogram, ecdf } from './network-charts.js';
const $ = (id) => document.getElementById(id);
export function mountLabs({
  getModel,
  getSelected,
  applyModel,
  spawnTask,
  announce,
  table,
  figure,
  download,
  val,
  el,
}) {
  let repaintExperiment = () => {},
    repaintSample = () => {};
  let lastExperiment = null,
    expClean = [],
    distClean = [];
  const button = (text, fn, secondary = false) => {
    const x = el('button', 'net-action' + (secondary ? ' secondary' : ''), text);
    x.type = 'button';
    x.onclick = fn;
    return x;
  };
  const select = (pairs) => {
    const s = el('select');
    pairs.forEach(([v, l]) => {
      const o = el('option', '', l);
      o.value = v;
      s.append(o);
    });
    return s;
  };
  const num = (v, min, max, step = 'any') => {
    const n = el('input');
    n.type = 'number';
    n.value = v;
    n.min = min;
    n.max = max;
    n.step = step;
    n.required = true;
    return n;
  };
  const field = (label, input, wide = false) => {
    const l = el('label', wide ? 'net-wide' : '');
    l.append(el('span', '', label), input);
    return l;
  };
  const exp = $('network-experiments');
  let nodePick,
    parameter,
    syncFields = () => {};
  let clearExperiment = () => {};
  function refresh(invalidate = false) {
    if (invalidate) clearExperiment();
    if (!nodePick) return;
    const old = nodePick.value;
    nodePick.replaceChildren();
    const opt = el('option', '', 'Текущая модель');
    opt.value = '';
    nodePick.append(opt);
    for (const n of getModel().nodes.filter((n) =>
      ['source', 'server', 'pool', 'queue', 'delay'].includes(n.type),
    )) {
      const o = el('option', '', n.label || n.id);
      o.value = n.id;
      nodePick.append(o);
    }
    nodePick.value = [...nodePick.options].some((o) => o.value === old) ? old : '';
    updateParams();
  }
  function updateParams() {
    if (!parameter) return;
    const n = getModel().nodes.find((n) => n.id === nodePick.value),
      old = parameter.value;
    const map = {
      source: [['rate', 'Интенсивность']],
      server: [
        ['rate', 'Интенсивность'],
        ['queueCapacity', 'Ёмкость встроенной очереди'],
        ['patienceRate', 'Интенсивность ухода'],
      ],
      pool: [
        ['rate', 'Интенсивность'],
        ['servers', 'Число каналов'],
        ['queueCapacity', 'Ёмкость встроенной очереди'],
      ],
      queue: [
        ['capacity', 'Ёмкость очереди'],
        ['patienceRate', 'Интенсивность ухода'],
      ],
      delay: [['duration', 'Задержка']],
    };
    parameter.replaceChildren(
      ...(map[n?.type] || [['', 'Выберите узел']])
        .filter(([key]) => key !== 'rate' || canSweepRate(n))
        .map(([v, l]) => {
          const o = el('option', '', l);
          o.value = v;
          return o;
        }),
    );
    if ([...parameter.options].some((o) => o.value === old)) parameter.value = old;
    syncFields();
  }
  if (exp) {
    exp.replaceChildren(
      el('h3', 'net-section-title', 'Сравнение сценариев'),
      el(
        'p',
        'net-muted',
        'Повторите расчёт, чтобы оценить разброс результатов. Для сравнения вариантов выберите узел и диапазон значений.',
      ),
    );
    const grid = el('div', 'net-control-grid'),
      reps = num(5, 1, 30, 1),
      metric = select([
        ['meanSojourn', 'Среднее пребывание W'],
        ['meanWait', 'Среднее ожидание Wq'],
        ['meanQueue', 'Средняя очередь Lq'],
        ['throughput', 'Пропускная способность A / X'],
        ['rejectionProbability', 'Доля потерь Pпот'],
      ]);
    nodePick = select([]);
    parameter = select([]);
    const lo = num(1, 0, 100000),
      hi = num(5, 0, 100000),
      count = num(5, 2, 12, 1),
      common = el('input');
    common.type = 'checkbox';
    common.checked = true;
    grid.append(
      field('Прогонов на вариант', reps),
      field('Целевой показатель', metric),
      field('Что изменить', nodePick),
      field('Параметр', parameter),
      field('От', lo),
      field('До', hi),
      field('Число точек', count),
      field('Использовать одинаковые зерна для сравниваемых вариантов', common),
    );
    exp.append(grid);
    syncFields = () => {
      for (const control of [parameter, lo, hi, count, common]) {
        control.closest('label').hidden = control.disabled = !nodePick.value;
      }
    };
    nodePick.onchange = updateParams;
    refresh();
    const actions = el('div', 'net-action-row'),
      progress = el('div', 'net-progress'),
      bar = el('i'),
      status = el('p', 'net-muted', 'Готово к запуску'),
      out = el('div');
    progress.append(bar);
    clearExperiment = () => {
      repaintExperiment = () => {};
      expClean.forEach((f) => f());
      expClean = [];
      lastExperiment = null;
      out.replaceChildren();
      bar.style.transform = 'scaleX(0)';
      status.textContent = 'Модель изменена. Запустите эксперимент заново.';
    };
    const run = button('Запустить эксперимент', () => {
      const model = getModel(),
        min = +lo.value,
        max = +hi.value,
        n = +count.value,
        rep = +reps.value;
      if (![reps, lo, hi, count].every((x) => x.checkValidity()) || (nodePick.value && min > max)) {
        status.textContent = 'Проверьте границы диапазона и число прогонов.';
        return;
      }
      let sweep = null;
      if (nodePick.value) {
        if (!parameter.value) {
          status.textContent = 'Для этого узла перебор параметров недоступен.';
          return;
        }
        let values = Array.from({ length: n }, (_, i) => min + ((max - min) * i) / (n - 1));
        if (['servers', 'capacity', 'queueCapacity'].includes(parameter.value))
          values = [...new Set(values.map(Math.round))];
        sweep = { node: nodePick.value, param: parameter.value, values };
      }
      if ((sweep?.values.length || 1) * rep > 120) {
        status.textContent = 'Ограничение — 120 прогонов за эксперимент.';
        return;
      }
      expClean.forEach((f) => f());
      expClean = [];
      lastExperiment = null;
      repaintExperiment = () => {};
      out.replaceChildren();
      status.textContent = 'Выполняется…';
      bar.style.transform = 'scaleX(0)';
      spawnTask(
        {
          type: 'experiment',
          model,
          replications: rep,
          sweep,
          metricKey: metric.value,
          common: common.checked,
        },
        (data) => {
          if (data.type === 'error') {
            status.textContent = data.error;
            return;
          }
          if (data.type === 'progress') {
            bar.style.transform = 'scaleX(' + data.done / data.total + ')';
            status.textContent = data.done + ' / ' + data.total + ' прогонов';
            return;
          }
          lastExperiment = { ...data, model, sweep };
          status.textContent = 'Эксперимент завершён';
          const rows = data.rows;
          const caption = metric.selectedOptions[0].textContent;
          repaintExperiment = () => {
            expClean.forEach((f) => f());
            expClean = [];
            out.replaceChildren(
              el('h3', 'net-section-title', caption),
              el(
                'p',
                'net-muted',
                rep > 1
                  ? 'Границы 95 % доверительного интервала показывают точность оценки среднего.'
                  : 'Для оценки разброса и доверительного интервала нужны минимум два прогона.',
              ),
              table(
                [
                  ...(sweep ? ['Параметр'] : []),
                  'Прогонов',
                  'Среднее',
                  'Отклонение',
                  'Нижняя граница',
                  'Верхняя граница',
                ],
                rows.map((r) => [
                  ...(sweep ? [val(r.parameter)] : []),
                  val(r.n),
                  val(r.mean),
                  val(r.sd),
                  val(r.low),
                  val(r.high),
                ]),
              ),
            );
            const valid = rows.filter((r) => Number.isFinite(r.mean));
            if (sweep && valid.length) {
              const best = valid.reduce((a, b) =>
                data.metricKey === 'throughput' ? (a.mean >= b.mean ? a : b) : a.mean <= b.mean ? a : b,
              );
              out.append(
                el(
                  'p',
                  'net-note',
                  'Лучшее измеренное значение: ' +
                    val(best.mean) +
                    (best.parameter != null ? ' при параметре ' + val(best.parameter) : '') +
                    '. Оценки конечного горизонта, не доказательство устойчивости.',
                ),
              );
              if (sweep)
                out.append(
                  button(
                    'Применить лучший вариант',
                    () => {
                      const m = structuredClone(model),
                        target = m.nodes.find((n) => n.id === sweep.node);
                      setExperimentValue(target, sweep.param, best.parameter);
                      applyModel(m);
                    },
                    true,
                  ),
                );
            }
            const chartGrid = el('div', 'net-chart-grid');
            out.append(chartGrid);
            if (rows.length > 1)
              expClean.push(
                figure(chartGrid, 'Среднее и 95% доверительный интервал', [
                  { label: 'Среднее', data: rows.map((r) => [r.parameter, r.mean]) },
                  { label: 'Нижняя', data: rows.map((r) => [r.parameter, r.low]) },
                  { label: 'Верхняя', data: rows.map((r) => [r.parameter, r.high]) },
                ]),
              );
            else if (rows[0])
              expClean.push(
                figure(
                  chartGrid,
                  'Результаты прогонов',
                  [{ label: 'Результат', data: rows[0].sample.map((r, i) => [i + 1, r.value]) }],
                  { bars: true, integerX: true },
                ),
              );
          };
          repaintExperiment();
          announce('Эксперимент завершён.', 'success');
        },
      );
    });
    run.id = 'network-experiment-run';
    actions.append(
      run,
      button(
        'Экспорт эксперимента',
        () => {
          if (lastExperiment)
            download('tmo-network-experiment.json', JSON.stringify(lastExperiment, null, 2));
        },
        true,
      ),
    );
    exp.append(actions, progress, status, out);
    status.setAttribute('role', 'status');
    const save = actions.lastChild;
    save.hidden = true;
    const syncRun = () => {
      save.hidden = !lastExperiment;
      progress.hidden = !run.disabled;
    };
    new MutationObserver(syncRun).observe(run, { attributes: true, attributeFilter: ['disabled'] });
    new MutationObserver(syncRun).observe(out, { childList: true });
    grid.addEventListener('input', () => {
      if (lastExperiment) clearExperiment();
    });
    syncRun();
  }
  const dist = $('network-distributions');
  if (dist) {
    const laws = {
      exponential: { type: 'exponential', rate: 1 },
      deterministic: { type: 'deterministic', mean: 1 },
      uniform: { type: 'uniform', min: 0.5, max: 1.5 },
      normal: { type: 'normal', mean: 1, sd: 0.3 },
      truncatedNormal: { type: 'truncatedNormal', mean: 1, sd: 0.4, min: 0 },
      lognormal: { type: 'lognormal', mu: -0.125, sigma: 0.5 },
      erlang: { type: 'erlang', shape: 3, rate: 3 },
      gamma: { type: 'gamma', shape: 2, scale: 0.5 },
      weibull: { type: 'weibull', shape: 2, scale: 1 },
      pareto: { type: 'pareto', shape: 3, min: 0.5 },
      geometric: { type: 'geometric', p: 0.5 },
      bernoulli: { type: 'bernoulli', p: 0.5 },
      poisson: { type: 'poisson', lambda: 3 },
      binomial: { type: 'binomial', n: 10, p: 0.3 },
      triangular: { type: 'triangular', min: 0.1, mode: 1, max: 2 },
      hyperexponential: { type: 'hyperexponential', rates: [0.5, 2], weights: [0.5, 0.5] },
      phaseType: {
        type: 'phaseType',
        initial: [1, 0],
        generator: [
          [-2, 2],
          [0, -2],
        ],
      },
      empirical: { type: 'empirical', values: [0.5, 1, 1.3, 2] },
      mixture: {
        type: 'mixture',
        components: [
          { type: 'exponential', rate: 1 },
          { type: 'deterministic', mean: 2 },
        ],
        weights: [0.7, 0.3],
      },
    };
    const flowTypes = {
      poisson: { type: 'poisson', rate: 1 },
      renewal: { type: 'renewal', interval: { type: 'gamma', shape: 2, scale: 0.5 } },
      periodic: { type: 'periodic', period: 1 },
      nhpp: {
        type: 'nhpp',
        segments: [
          { until: 20, rate: 0.5 },
          { until: 100, rate: 2 },
        ],
      },
      mmpp: {
        type: 'mmpp',
        rates: [0.5, 3],
        transitions: [
          [0, 0.2],
          [0.5, 0],
        ],
        initialMode: 0,
      },
      map: {
        type: 'map',
        D0: [
          [-2, 0.5],
          [0.3, -2],
        ],
        D1: [
          [1, 0.5],
          [0.5, 1.2],
        ],
      },
      bmap: { type: 'bmap', D0: [[-2]], Dk: [[[1]], [[1]]] },
      hawkes: { type: 'hawkes', baseRate: 0.6, alpha: 0.4, beta: 1 },
      schedule: { type: 'schedule', times: [1, 2, 3, 10, 11, 12] },
      csv: { type: 'csv', times: [1.2, 2.4, 3.7] },
    };
    dist.replaceChildren(
      el('h3', 'net-section-title', 'Распределения и потоки'),
      el(
        'p',
        'net-muted',
        'Выберите закон и постройте графики на случайной выборке. Длительности измеряются в часах, количества — в заявках.',
      ),
    );
    const grid = el('div', 'net-control-grid'),
      kind = select([
        ['duration', 'Длительность'],
        ['count', 'Количество'],
        ['flow', 'Поток поступлений'],
      ]),
      type = select(Object.keys(laws).map((x) => [x, x])),
      editor = el('textarea'),
      n = num(1500, 100, 10000, 1),
      seed = num(42, 0, 4294967295, 1),
      horizon = num(100, 1, 100000);
    editor.value = JSON.stringify(laws.exponential, null, 2);
    const lawNames = {
      exponential: 'Экспоненциальное',
      deterministic: 'Детерминированное',
      uniform: 'Равномерное',
      normal: 'Нормальное',
      truncatedNormal: 'Усечённое нормальное',
      lognormal: 'Логнормальное',
      erlang: 'Эрланга',
      gamma: 'Гамма',
      weibull: 'Вейбулла',
      pareto: 'Парето',
      geometric: 'Геометрическое',
      bernoulli: 'Бернулли',
      poisson: 'Пуассона',
      binomial: 'Биномиальное',
      triangular: 'Треугольное',
      hyperexponential: 'Гиперэкспоненциальное',
      phaseType: 'Фазовое',
      empirical: 'Эмпирическое',
      mixture: 'Смесь',
      renewal: 'Поток восстановления',
      periodic: 'Периодический',
      nhpp: 'Неоднородный пуассоновский',
      mmpp: 'Марковски модулированный',
      hawkes: 'Хоукса',
      schedule: 'Расписание',
    };
    const update = () => {
      const library = kind.value === 'flow' ? flowTypes : laws;
      const prev = type.value;
      let keys = Object.keys(library);
      if (kind.value === 'count')
        keys = keys.filter((k) =>
          [
            'deterministic',
            'geometric',
            'bernoulli',
            'poisson',
            'binomial',
            'empirical',
            'mixture',
          ].includes(k),
        );
      else if (kind.value === 'duration')
        keys = keys.filter((k) => !['geometric', 'bernoulli', 'poisson', 'binomial'].includes(k));
      type.replaceChildren(
        ...keys.map((k) => {
          const o = el('option', '', lawNames[k] || k.toUpperCase());
          o.value = k;
          return o;
        }),
      );
      type.value = keys.includes(prev) ? prev : keys[0];
      editor.value = JSON.stringify(library[type.value], null, 2);
    };
    grid.append(
      field('Тип величины', kind),
      field('Распределение', type),
      field('Размер выборки', n),
      field('Зерно генератора', seed),
      field('Длительность потока, ч', horizon),
    );
    const options = el('div', 'spec-fields'),
      raw = field('Параметры в JSON', editor, true),
      toggle = button('Редактировать JSON', null, true);
    editor.spellcheck = false;
    editor.rows = 7;
    const names = {
      rate: 'Интенсивность, 1/ч',
      mean: 'Среднее',
      sd: 'Стандартное отклонение',
      min: 'Минимум',
      max: 'Максимум',
      mu: 'Среднее логарифма μ',
      sigma: 'Отклонение логарифма σ',
      shape: 'Форма',
      scale: 'Масштаб',
      lambda: 'Среднее λ',
      period: 'Период, ч',
      p: 'Вероятность p',
      n: 'Число испытаний',
      mode: 'Мода',
      alpha: 'Параметр α',
      beta: 'Параметр β',
      baseRate: 'Базовая интенсивность',
    };
    function showParameters() {
      options.replaceChildren();
      let spec;
      try {
        spec = JSON.parse(editor.value);
      } catch {}
      const simple =
        spec &&
        spec.type === type.value &&
        Object.entries(spec).every(([k, v]) => k === 'type' || (names[k] && Number.isFinite(v)));
      raw.hidden = !!simple;
      options.hidden = !simple;
      toggle.hidden = !simple;
      if (!simple) return;
      for (const [key, value] of Object.entries(spec)) {
        if (key === 'type') continue;
        const input = num(value, -1e12, 1e12);
        input.dataset.key = key;
        input.oninput = () => {
          spec[key] = input.valueAsNumber;
          editor.value = JSON.stringify(spec, null, 2);
        };
        options.append(field(names[key], input));
      }
      toggle.textContent = 'Редактировать JSON';
    }
    toggle.onclick = () => {
      if (raw.hidden) {
        options.hidden = true;
        raw.hidden = false;
        toggle.textContent = 'Показать поля';
        editor.focus();
      } else {
        try {
          const obj = JSON.parse(editor.value);
          if (obj?.type !== type.value) throw Error();
          showParameters();
        } catch {
          status.textContent = 'Проверьте формат JSON и тип распределения.';
        }
      }
    };
    function syncLaw() {
      const flow = kind.value === 'flow';
      horizon.closest('label').hidden = horizon.disabled = !flow;
      n.closest('label').hidden = n.disabled = flow;
      editor.value = JSON.stringify((flow ? flowTypes : laws)[type.value], null, 2);
      showParameters();
    }
    kind.onchange = () => {
      update();
      syncLaw();
    };
    type.onchange = syncLaw;
    update();
    syncLaw();
    grid.append(options, raw, toggle);
    dist.append(grid);
    const status = el('p', 'net-muted', ''),
      plots = el('div', 'net-chart-grid'),
      actions = el('div', 'net-action-row');
    const read = () => {
      if (raw.hidden && options.querySelector(':invalid'))
        throw Error('Заполните числовые параметры распределения.');
      let spec;
      try {
        spec = JSON.parse(editor.value);
      } catch {
        throw Error('Проверьте синтаксис JSON.');
      }
      if (spec?.type !== type.value)
        throw Error('Тип в JSON должен совпадать с выбранным распределением.');
      if (kind.value !== 'flow') validateDistribution(spec, kind.value);
      return spec;
    };
    const preview = () => {
      repaintSample = () => {};
      try {
        if (!seed.checkValidity() || !(kind.value === 'flow' ? horizon : n).checkValidity())
          throw Error('Проверьте размер выборки, горизонт и зерно.');
        const spec = read(),
          rng = createRng(+seed.value, 'distribution');
        distClean.forEach((f) => f());
        distClean = [];
        plots.replaceChildren();
        if (kind.value === 'flow') {
          const times = sampleArrivalTimes(spec, rng, +horizon.value, 10000);
          status.textContent = 'Поступлений: ' + times.length + ' за ' + horizon.value + ' ч';
          distClean.push(
            figure(
              plots,
              'Накопленный поток',
              [{ label: 'N(t)', data: times.map((t, i) => [t, i + 1]) }],
              { step: true },
            ),
          );
          const intervals = times.map((t, i) => t - (times[i - 1] || 0));
          if (intervals.length)
            distClean.push(
              figure(
                plots,
                'Интервалы между поступлениями, ч',
                [{ label: 'Доля', data: histogram(intervals) }],
                { bars: true },
              ),
            );
          return;
        }
        const sample = prepareSampler(spec, kind.value),
          samples = Array.from({ length: Math.min(10000, +n.value) }, () => sample(rng)),
          mean = samples.reduce((a, b) => a + b, 0) / samples.length;
        repaintSample = () => {
          status.textContent = 'Выборочное среднее x̄: ' + val(mean) + ' · n=' + samples.length;
        };
        repaintSample();
        distClean.push(
          figure(plots, 'Выборочная гистограмма', [{ label: 'Доля', data: histogram(samples) }], {
            bars: true,
          }),
        );
        distClean.push(
          figure(plots, 'Эмпирическая функция распределения', [{ label: 'F', data: ecdf(samples) }], {
            step: true,
          }),
        );
        const max = samples.reduce((a, b) => Math.max(a, b), 1),
          xs = Array.from(
            { length: kind.value === 'count' ? Math.min(101, Math.ceil(max) + 1) : 101 },
            (_, i) => (kind.value === 'count' ? i : (max * i) / 100),
          );
        try {
          const pdf = xs.map((x) => [
              x,
              kind.value === 'count' ? distributionPmf(spec, x) : distributionPdf(spec, x),
            ]),
            cdf = xs.map((x) => [
              x,
              kind.value === 'count' ? countCdf(spec, x) : distributionCdf(spec, x),
            ]);
          if (pdf.some((p) => Number.isFinite(p[1])))
            distClean.push(
              figure(plots, 'Теоретическая плотность / PMF', [{ label: 'f', data: pdf }], {
                bars: kind.value === 'count',
              }),
            );
          if (cdf.some((p) => Number.isFinite(p[1])))
            distClean.push(
              figure(plots, 'Теоретическая F(x)', [{ label: 'F', data: cdf }], {
                step: kind.value === 'count',
              }),
            );
        } catch {
          status.textContent += ' · Закрытая формула PDF/CDF недоступна.';
        }
      } catch (e) {
        status.textContent = e.message;
      }
    };
    const apply = () => {
      try {
        const selected = getSelected(),
          spec = read();
        if (!selected) throw Error('Выберите компонент на схеме.');
        const m = getModel(),
          target = m.nodes.find((n) => n.id === selected.id);
        if (!target) throw Error('Компонент не найден.');
        if (kind.value === 'flow') {
          if (target.type !== 'source') throw Error('Выберите на схеме источник заявок.');
          sampleArrivalTimes(spec, createRng(+seed.value), Math.min(+horizon.value, 100), 10000);
          target.params.flow = spec;
        } else {
          if (kind.value !== 'duration' || !['source', 'server', 'pool', 'delay'].includes(target.type))
            throw Error('Выберите источник, канал, пул каналов или задержку.');
          target.params.distribution = spec;
          if (target.type === 'delay') delete target.params.duration;
          if (target.type === 'source') delete target.params.flow;
        }
        applyModel(m);
        status.textContent = 'Применено к ' + (target.label || target.id);
      } catch (e) {
        status.textContent = e.message;
      }
    };
    const csv = el('input');
    csv.type = 'file';
    csv.accept = '.csv,text/csv';
    csv.onchange = async () => {
      const file = csv.files[0];
      if (!file) return;
      csv.value = '';

      try {
        const selected = getSelected();
        if (!selected || selected.type !== 'source') throw Error('Выберите источник на схеме.');
        if (file.size > 2e6) throw Error('CSV больше 2 МБ.');
        const times = parseArrivalCsv(await file.text());
        const m = getModel();
        const source = m.nodes.find((n) => n.id === selected.id && n.type === 'source');
        if (!source || getSelected()?.id !== selected.id)
          throw Error('Источник изменился. Выберите файл повторно.');
        source.params.flow = { type: 'csv', times };
        applyModel(m);
        status.textContent = 'Загружено ' + times.length + ' поступлений.';
      } catch (e) {
        status.textContent = e.message;
      }
    };
    const upload = button('Загрузить времена поступления из CSV', () => csv.click(), true);
    csv.hidden = true;
    upload.dataset.hint = 'Первый столбец — время в часах. Файл применяется к выбранному источнику.';
    const applyBtn = button('Применить к выбранному блоку', apply, true);
    actions.append(button('Построить графики', preview), applyBtn, upload, csv);
    status.setAttribute('role', 'status');
    dist.append(actions, status, plots);
    function invalidate() {
      upload.hidden = kind.value !== 'flow';
      applyBtn.hidden = kind.value === 'count';
      repaintSample = () => {};
      status.textContent = '';
      distClean.forEach((f) => f());
      distClean = [];
      plots.replaceChildren();
    }
    grid.addEventListener('input', invalidate);
    invalidate();
  }
  return {
    refresh,
    reformat() {
      repaintExperiment();
      repaintSample();
    },
  };
}
