// Display names follow the practical work. The serialized rate remains arrivalRate
// so previously saved experiments and the worker keep the same schema.
const names = {
  closed: ['population'],
  impatient: ['patienceRate'],
  timeout: ['serviceTimeout'],
  errors: ['errorProbability'],
  unreliable: ['breakdownRate', 'repairRate'],
  priority: ['discipline', 'priorityShare'],
  erlang: ['arrivalDistribution', 'arrivalErlangK'],
  full: ['cooperation'],
  cooperation: ['cooperation'],
};
export function presetFields(form) {
  const grid = form.querySelector('.field-grid');
  const slots = new Map();
  for (const key of new Set(Object.values(names).flat())) {
    const field = form.elements[key].closest('label'),
      anchor = document.createComment(key);
    field.before(anchor);
    slots.set(key, { field, anchor });
  }
  const panel = document.createElement('div');
  panel.className = 'field-grid preset-fields';
  grid.before(panel);
  const arrival = form.elements.arrivalRate,
    caption = arrival.closest('label').firstElementChild;
  const editor = form.querySelector('[data-rate-kind=arrival]');
  const info = document.createElement('p');
  info.className = 'field-note preset-info';
  grid.after(info);
  function update() {
    const closed = Number(form.elements.population.value) > 0;
    const symbol = closed ? 'ω' : 'λ';
    caption.firstChild.textContent = closed ? 'Возврат источника ' : 'Интенсивность заявок ';
    caption.querySelector('em').textContent = symbol;
    const minute = form.querySelector('#rate-unit').value === '60';
    const unit = minute ? 'мин' : 'ч';
    arrival.nextElementSibling.textContent = (closed ? '1/' : 'заявок/') + unit;
    form.elements.serviceRate.nextElementSibling.textContent = '1/' + unit;
    form.elements.serviceRate.dataset.hint =
      'Число услуг одного канала за ' + (minute ? 'минуту' : 'час');
    form.elements.serviceTimeout.closest('label').firstElementChild.textContent =
      'Лимит услуги T, ' + (form.querySelector('#limit-unit').value === '60' ? 'мин' : 'ч');

    const meaning = closed
      ? 'Частота возврата одного свободного источника'
      : 'Среднее число поступлений за ' + (minute ? 'минуту' : 'час');
    arrival.dataset.hint = meaning;
    form.querySelector('#arrival-help').textContent = meaning;
    form.elements.arrivalDistribution.dataset.hint = closed
      ? 'Закон времени возврата каждого свободного источника.'
      : 'Распределение интервалов между поступлениями.';
    form.elements.servers.dataset.hint =
      form.elements.cooperation.value === 'full'
        ? 'Сколько каналов совместно обслуживают одну заявку.'
        : 'Сколько заявок можно обслуживать одновременно.';
    form.elements.arrivalDistribution.closest('label').firstElementChild.textContent = closed
      ? 'Время между выходом и возвратом'
      : 'Поступления';
    form.querySelector('#rate-schedule-settings summary span').textContent =
      'Расписание ' + symbol + '(t) и μ(t)';
    editor.querySelector('strong').textContent = closed ? 'Возврат · ω(t)' : 'Поступления · λ(t)';
    editor.querySelector('small').textContent = closed ? '1/ч на источник' : 'заявок/ч';
    const add = editor.querySelector('.rate-add');
    add.textContent = '+ Добавить интервал ' + symbol;
    add.dataset.hint = closed
      ? 'Изменить темп возврата свободного источника на интервале.'
      : 'Изменить интенсивность поступлений на интервале.';
    for (const field of editor.querySelectorAll('[data-key=rate]'))
      field.previousElementSibling.textContent = symbol;
    for (const remove of editor.querySelectorAll('.rate-remove'))
      remove.setAttribute('aria-label', 'Удалить интервал ' + symbol);
    const c = form.elements,
      n = Number(c.servers.value),
      finite = !form.querySelector('#infinite-queue').checked;
    const markov = c.arrivalDistribution.value === 'exponential';
    info.textContent = closed
      ? markov
        ? 'При k заявках на обслуживании и в очереди суммарная интенсивность возврата равна (N − k)ω.'
        : 'У каждого свободного источника свой интервал возврата. Внешнего потока нет.'
      : finite
        ? Number(c.queueCapacity.value) === 0
          ? 'Без ожидания. Если все каналы заняты, новая заявка получит отказ.'
          : 'Общая вместимость K = ' +
            (Number(c.queueCapacity.value) + (c.cooperation.value === 'full' ? 1 : n)) +
            ' заявок с учётом обслуживания.'
        : c.cooperation.value === 'full'
          ? 'Все каналы вместе обслуживают одну заявку со скоростью nμ.'
          : '';
    info.hidden = !info.textContent;
  }
  return {
    update,
    place(c, id) {
      for (const { field, anchor } of slots.values()) anchor.after(field);
      const keys = new Set(names[id] || []);
      for (const [condition, key] of [
        [c.population, 'closed'],
        [c.patienceRate, 'impatient'],
        [c.serviceTimeout, 'timeout'],
        [c.errorProbability, 'errors'],
        [c.breakdownRate, 'unreliable'],
        [c.discipline === 'priority', 'priority'],
        [c.arrivalDistribution?.type === 'erlang', 'erlang'],
        [c.cooperation === 'full', 'full'],
      ]) {
        if (condition) for (const k of names[key]) keys.add(k);
      }
      for (const key of keys) panel.append(slots.get(key).field);
      panel.hidden = !keys.size;
      form.querySelector('.advanced').hidden = !form.querySelector('.advanced .field');
      form.closest('.builder-scroll')?.scrollTo(0, 0);
      update();
    },
  };
}

export function paintArrivalChart(canvas, closed) {
  const figure = canvas.closest('figure');
  figure.querySelector('figcaption strong').textContent = closed
    ? 'Возврат одного источника'
    : 'Интенсивность входящего потока';
  figure.querySelector('figcaption span').textContent = closed ? 'ω(t) · 1/ч' : 'λ(t) · заявок/ч';
  figure.querySelector('.chart-explanation').textContent = closed
    ? 'Заданный темп возврата одного свободного источника. Число свободных источников меняется во времени.'
    : 'Заданный режим поступлений, включая смену интенсивности и паузы.';
  const kpis = figure.querySelectorAll('.chart-kpis span');
  kpis[0].firstChild.textContent = closed ? 'Средняя ω за прогон ' : 'Средняя λ за прогон ';
  kpis[1].firstChild.textContent = closed ? 'Максимальная ω ' : 'Максимальная λ ';
  canvas.setAttribute(
    'aria-label',
    closed
      ? 'Интенсивность возврата одного источника во времени'
      : 'Интенсивность поступления по модельному времени',
  );
}

export function primaryKeys(c) {
  let keys = [
    'utilization',
    'meanQueue',
    'meanWait',
    'throughput',
    'rejectionProbability',
    'meanSystem',
    'meanSojourn',
    'idleProbability',
  ];
  if (c.population)
    keys = [
      'throughput',
      'utilization',
      'idleProbability',
      'meanOutside',
      'meanSystem',
      'meanQueue',
      'meanSojourn',
      'meanWait',
    ];
  else if (c.queueCapacity === 0)
    keys = [
      'rejectionProbability',
      'admissionProbability',
      'throughput',
      'busyChannels',
      'idleProbability',
      'utilization',
      'meanSystem',
      'meanSojourn',
    ];
  else if (c.queueCapacity !== null)
    keys = [
      'rejectionProbability',
      'admissionProbability',
      'throughput',
      'utilization',
      'meanQueue',
      'meanWait',
      'meanSystem',
      'meanSojourn',
    ];
  else if (c.servers > 1) keys[4] = 'waitedProbability';
  const extra = [];
  if (c.serviceTimeout)
    extra.push('completeShare', 'timeoutShare', 'throughput', 'interruptionRate', 'meanServiceTime');
  if (c.errorProbability) extra.push('successShare', 'attemptsPerSuccess', 'throughput', 'meanSojourn');
  if (c.breakdownRate) extra.push('availability', 'utilization', 'throughput', 'meanQueue');
  if (c.patienceRate) extra.push('abandonmentProbability', 'abandonmentRate', 'meanQueue', 'throughput');
  if (c.discipline === 'priority') extra.push('priorityWait', 'regularWait', 'meanWait', 'meanQueue');
  return [...new Set([...extra, ...keys])].slice(0, 8);
}
