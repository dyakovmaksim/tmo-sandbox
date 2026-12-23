/** Build a real tandem network; t_i is the mean service time of each channel. */
export function buildPhaseModel({
  arrivalRate,
  phases,
  duration = 800,
  seed = 42,
  warmup = 50,
  maxEvents = 150000,
}) {
  const lambda = Number(arrivalRate);
  if (!Number.isFinite(lambda) || lambda <= 0 || lambda > 1e6)
    throw new RangeError('Интенсивность λ должна быть положительным числом.');
  if (!Array.isArray(phases) || phases.length < 2 || phases.length > 8)
    throw new RangeError('Укажите от 2 до 8 фаз.');
  const nodes = [
    {
      id: 'phase-source',
      type: 'source',
      label: 'Поток заявок',
      x: 30,
      y: 110,
      params: { rate: lambda, distribution: { type: 'exponential', rate: lambda } },
    },
  ];
  const edges = [];
  let previous = nodes[0].id;
  const link = (from, to) => edges.push({ id: `${from}-${to}`, from, to, weight: 1 });
  phases.forEach((phase, index) => {
    const t = Number(phase.time),
      channels = Number(phase.channels),
      capacity = phase.capacity == null || phase.capacity === '' ? null : Number(phase.capacity);
    if (!Number.isFinite(t) || t <= 0 || t > 1e6)
      throw new RangeError(`Фаза ${index + 1}: время t должно быть положительным.`);
    if (!Number.isInteger(channels) || channels < 1 || channels > 100)
      throw new RangeError(`Фаза ${index + 1}: укажите от 1 до 100 каналов.`);
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 0 || capacity > 50000))
      throw new RangeError(`Фаза ${index + 1}: вместимость очереди — целое 0…50000 или пусто.`);
    const distribution = phase.distribution || 'exponential';
    if (!['exponential', 'deterministic'].includes(distribution))
      throw new RangeError(`Фаза ${index + 1}: неизвестный закон обслуживания.`);
    const name =
      String(phase.name || `Фаза ${index + 1}`)
        .trim()
        .slice(0, 40) || `Фаза ${index + 1}`;
    const queueId = `phase-${index + 1}-queue`,
      stationId = `phase-${index + 1}-station`;
    nodes.push({
      id: queueId,
      type: 'queue',
      label: `Очередь · ${name}`,
      x: 250 + index * 440,
      y: 110,
      params: { capacity, discipline: 'fifo' },
    });
    nodes.push({
      id: stationId,
      type: channels === 1 ? 'server' : 'pool',
      label: name,
      x: 470 + index * 440,
      y: 110,
      params: {
        servers: channels,
        rate: 1 / t,
        distribution:
          distribution === 'exponential'
            ? { type: 'exponential', rate: 1 / t }
            : { type: 'deterministic', mean: t },
        queueCapacity: 0,
      },
    });
    link(previous, queueId);
    link(queueId, stationId);
    previous = stationId;
  });
  const sink = {
    id: 'phase-sink',
    type: 'sink',
    label: 'Выход',
    x: 690 + (phases.length - 1) * 440,
    y: 110,
    params: {},
  };
  nodes.push(sink);
  link(previous, sink.id);
  return {
    version: 1,
    name: `Многофазная СМО · ${phases.length} ${phases.length <= 4 ? 'фазы' : 'фаз'}`,
    nodes,
    edges,
    settings: { duration, seed, warmup, maxEvents },
    description: 'Последовательные фазы с отдельной очередью и временем обслуживания каждой фазы.',
  };
}

export function mountPhaseBuilder(container, { getSettings, applyModel, announce }) {
  if (!container) return;
  const form = document.createElement('form');
  form.className = 'phase-builder';
  form.noValidate = true;
  const intro = document.createElement('p');
  intro.className = 'phase-intro';
  intro.textContent =
    'Создание заменяет текущую схему. Каждая заявка проходит все фазы по порядку. t — среднее время услуги одного канала; μ = 1/t.';
  const rowList = document.createElement('div');
  rowList.className = 'phase-rows';
  const status = document.createElement('p');
  status.className = 'phase-status';
  status.setAttribute('role', 'status');
  const field = (title, { value, type = 'number', min, step = 'any', placeholder, options } = {}) => {
    const label = document.createElement('label'),
      caption = document.createElement('span');
    caption.textContent = title;
    label.append(caption);
    let input;
    if (options) {
      input = document.createElement('select');
      for (const [v, t] of options) {
        const option = document.createElement('option');
        option.value = v;
        option.textContent = t;
        input.append(option);
      }
    } else {
      input = document.createElement('input');
      input.type = type;
      if (min != null) input.min = String(min);
      if (step != null) input.step = String(step);
      if (placeholder) input.placeholder = placeholder;
      if (type === 'number') input.inputMode = 'decimal';
    }
    if (value != null) input.value = String(value);
    input.required = type === 'number' && !placeholder;
    label.append(input);
    return { label, input };
  };
  const lambda = field('Входной поток λ, заявок/ч', { value: 0.8, min: 0.0001 });
  const makeRow = (n = 1, values = {}) => {
    const row = document.createElement('fieldset');
    row.className = 'phase-row';
    const legend = document.createElement('legend');
    legend.textContent = `Фаза ${n}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'phase-remove';
    remove.textContent = 'Удалить фазу';
    remove.setAttribute('aria-label', `Удалить фазу ${n}`);
    remove.addEventListener('click', () => {
      if (rowList.children.length <= 2) return;
      row.remove();
      renumber();
    });
    const head = document.createElement('div');
    head.className = 'phase-row-head';
    head.append(remove);
    row.append(legend, head);
    const name = field('Название', { value: values.name || `Фаза ${n}`, type: 'text' });
    name.input.maxLength = 40;
    const time = field('Среднее время t, ч', { value: values.time ?? 1, min: 0.0001 });
    const mu = document.createElement('output');
    mu.className = 'phase-mu';
    const updateMu = () => {
      const t = Number(time.input.value);
      mu.textContent =
        Number.isFinite(t) && t > 0
          ? `μ = ${Number((1 / t).toPrecision(5)).toLocaleString('ru-RU')} 1/ч на канал`
          : 'Укажите положительное время t';
    };
    time.input.addEventListener('input', updateMu);
    updateMu();
    const channels = field('Каналы', { value: values.channels ?? 1, min: 1, step: 1 });
    channels.input.max = '100';
    const capacity = field('Очередь, мест (пусто = ∞)', {
      value: values.capacity,
      min: 0,
      step: 1,
      placeholder: 'Без ограничения',
    });
    capacity.input.max = '50000';
    const law = field('Закон времени', {
      value: values.distribution || 'exponential',
      options: [
        ['exponential', 'Экспоненциальное'],
        ['deterministic', 'Постоянное'],
      ],
    });
    for (const part of [name, time, channels, capacity, law]) {
      row.append(part.label);
      if (part === time) row.append(mu);
    }
    rowList.append(row);
    row.phaseInputs = {
      name: name.input,
      time: time.input,
      channels: channels.input,
      capacity: capacity.input,
      distribution: law.input,
    };
    renumber();
  };
  const renumber = () => {
    [...rowList.children].forEach((row, i) => {
      row.querySelector('legend').textContent = `Фаза ${i + 1}`;
      row.querySelector('.phase-remove').setAttribute('aria-label', `Удалить фазу ${i + 1}`);
      row.querySelector('.phase-remove').disabled = rowList.children.length <= 2;
    });
    add.disabled = rowList.children.length >= 8;
  };
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'phase-add';
  add.textContent = 'Добавить фазу';
  add.addEventListener('click', () => {
    if (rowList.children.length < 8) makeRow(rowList.children.length + 1);
  });
  const create = document.createElement('button');
  create.type = 'submit';
  create.className = 'phase-create';
  create.textContent = 'Создать схему из фаз';
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const phases = [...rowList.children].map((row) => {
        const p = row.phaseInputs;
        for (const key of ['time', 'channels'])
          if (!p[key].checkValidity())
            throw new RangeError(
              `Проверьте поле «${key === 'time' ? 'Время t' : 'Каналы'}» в ${row.querySelector('legend').textContent.toLowerCase()}.`,
            );
        if (p.capacity.value !== '' && !p.capacity.checkValidity())
          throw new RangeError('Проверьте вместимость очереди.');
        return {
          name: p.name.value,
          time: p.time.value,
          channels: p.channels.value,
          capacity: p.capacity.value,
          distribution: p.distribution.value,
        };
      });
      if (!lambda.input.checkValidity()) throw new RangeError('Проверьте λ входного потока.');
      const model = buildPhaseModel({ arrivalRate: lambda.input.value, phases, ...getSettings() });
      applyModel(model);
      status.textContent = `Схема из ${phases.length} фаз создана. Запустите расчёт.`;
      announce(status.textContent, 'success');
    } catch (error) {
      status.textContent = error.message;
      announce(error.message, 'error');
    }
  });
  form.append(intro, lambda.label, rowList, add, create, status);
  container.append(form);
  makeRow(1, { name: 'Фаза 1', time: 1, channels: 1 });
  makeRow(2, { name: 'Фаза 2', time: 0.8, channels: 1 });
}
