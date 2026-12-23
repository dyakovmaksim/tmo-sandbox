/** Exact course relations. Values are raw; the caller formats units and precision. */
export function courseMetrics(c, m, a, presetId = null) {
  const rows = [],
    notes = [];
  const add = (name, formula, value, unit = '') => {
    if (Number.isFinite(value)) rows.push([name, formula, value, unit]);
  };
  const λ = c.arrivalRate,
    μ = c.serviceRate,
    n = c.servers;
  const closed = c.population !== null,
    full = c.cooperation === 'full';
  const servers = full ? 1 : n,
    rate = full ? n * μ : μ;
  const at = c.arrivalDistribution?.type ?? c.arrivalDistribution;
  const st = c.serviceDistribution?.type ?? c.serviceDistribution;
  const markov =
    at === 'exponential' &&
    st === 'exponential' &&
    !c.arrivalSchedule?.length &&
    !c.serviceSchedule?.length;
  const basic =
    markov &&
    !c.patienceRate &&
    !c.breakdownRate &&
    c.serviceTimeout === null &&
    !c.errorProbability &&
    c.discipline === 'fifo';
  const exact = basic && a?.stable === true && a.metrics;
  const ρ = λ / (n * μ);
  add(closed ? 'Частота возврата источника ω' : 'Интенсивность входа λ', closed ? 'ω' : 'λ', λ, '1/ч');
  add('Интенсивность канала μ', 'μ', μ, '1/ч');
  if (c.arrivalSchedule.length || c.serviceSchedule.length) {
    rows.length = 0;
    for (const [kind, symbol] of [
      ['arrival', closed ? 'ω' : 'λ'],
      ['service', 'μ'],
    ]) {
      add('Базовое значение ' + symbol, symbol, c[kind + 'Rate'], '1/ч');
      for (const { start, end, rate } of c[kind + 'Schedule'])
        add('Интервал ' + symbol + '(t)', '[' + start + ', ' + end + ') ч', rate, '1/ч');
    }
    return {
      rows,
      note: 'Интенсивности меняются во времени. Сравнивайте среднюю очередь Lq и загрузку U за один и тот же горизонт. Стационарные формулы здесь не применяются.',
    };
  }
  add('Среднее время без прерываний', full ? '1/(nμ)' : '1/μ', 1 / rate, 'ч');
  add('Число каналов n', 'n', n, 'каналов');
  if (closed) {
    add('Число источников N', 'N', c.population, 'источников');
    add('Отношение скоростей ρ', 'μ/ω', μ / λ);
    add('Обратное отношение ω/μ', 'ω/μ', λ / μ);
    notes.push(
      'Число источников фиксировано. Сравните число обслуживаний за час λэфф и ожидание Wq. Отношение μ/ω отличается от загрузки канала U.',
    );
    if (exact)
      notes.push(
        full
          ? 'При k ≥ 1 суммарный темп выхода nμ.'
          : 'Для k ≥ 1 баланс даёт Pₖ = Pₖ₋₁·(N−k+1)ω / [min(k,n)μ]. Сумма Pₖ равна 1.',
      );
  } else {
    const loss = c.queueCapacity === 0;
    add(loss ? 'Приведённая интенсивность ρ' : 'Приведённая интенсивность a', 'λ/μ', λ / μ, 'Эрл');
    add(loss ? 'Нагрузка на канал ρ/n' : 'Нагрузка на мощность ρ', 'λ/(nμ)', ρ);
    if (presetId === 'cooperation' && !full && !closed && c.queueCapacity === null) {
      add('Обозначение ρ для приведённого потока', 'λ/μ', λ / μ);
      notes.push('Для устойчивости бесконечной очереди проверяется λ/(nμ)<1.');
    }
  }
  if (c.queueCapacity !== null) {
    const K = servers + c.queueCapacity;
    add('Места в очереди m', 'm', c.queueCapacity, 'мест');
    add(
      'Общая вместимость K',
      closed ? (full ? 'min(N,1+m)' : 'min(N,n+m)') : full ? '1+m' : 'n+m',
      closed ? Math.min(c.population, K) : K,
      'заявок',
    );
  }
  if (exact) {
    const t = a.metrics;
    const open = !closed && c.queueCapacity === null;
    const one = servers === 1;
    const denominator = open
      ? one
        ? '1−ρ'
        : '[Σₖ₌₀ⁿ⁻¹ aᵏ/k! + aⁿ/(n!·(1−ρ))]⁻¹'
      : '1 / Σ весов состояний';
    add('Вероятность пустой системы P₀', denominator, t.idleProbability, '%');
    add('Загрузка каналов U', full || n === 1 ? '1−P₀' : 'Σ min(k,n)Pₖ/n', t.utilization, '%');
    if (open && !full) add('Среднее число занятых каналов Nзан', 'λ/μ', t.utilization * n, 'каналов');
    if (c.queueCapacity === 0 && !closed) {
      add('Доля загрузки η', 'Nзан/n', t.utilization, '');
      add('Поток отказов', 'λ·Pотк', λ * t.rejectionProbability, 'заявок/ч');
      add('Среднее число занятых каналов Nзан', 'ρ·Pобс', t.utilization * n, 'каналов');
      if (n === 1) add('Занятость P₁', 'ρ/(1+ρ)', t.utilization, '%');
      notes.push(
        'Формула Эрланга B. P₀ = 1 / Σₖ₌₀ⁿ(ρᵏ/k!), Pотк = P₀·ρⁿ/n!. Сравнивайте долю отказов и число обслуженных заявок за час.',
      );
    }
    if (closed && c.queueCapacity !== null) {
      add('Вероятность отказа Pотк', '(N−K)ωPₖ / [(N−L)ω], k=K', t.rejectionProbability, '%');
    }
    if (!closed) {
      add(
        'Вероятность отказа Pотк',
        c.queueCapacity === null ? '0' : 'Pₖ при k=K',
        t.rejectionProbability,
        '%',
      );
      add(
        'Вероятность приёма Pобс = Q',
        '1−Pотк',
        t.admissionProbability ?? 1 - t.rejectionProbability,
        '%',
      );
    }
    add(
      closed ? 'Эффективный поток λэфф' : 'Пропускная способность A = λэфф',
      closed ? (full ? 'nμ(1−P₀)' : n === 1 ? 'μ(1−P₀)' : 'Σ min(k,n)μPₖ') : 'λ(1−Pотк)',
      t.throughput,
      'заявок/ч',
    );
    add(
      'Среднее число в системе L',
      open ? (one ? 'ρ/(1−ρ)' : 'Lq + nρ') : 'Σₖ kPₖ',
      t.meanSystemSize,
      'заявок',
    );
    add(
      'Средняя длина очереди Lq',
      open ? (one ? 'ρ²/(1−ρ)' : 'Pожид·ρ/(1−ρ)') : full ? 'Σ max(k−1,0)Pₖ' : 'Σ max(k−n,0)Pₖ',
      t.meanQueueLength,
      'заявок',
    );
    add('Среднее время в системе W', 'L/λэфф', t.meanSojournTime, 'ч');
    add('Среднее ожидание Wq', 'Lq/λэфф', t.meanWaitingTime, 'ч');
    add(
      'Вероятность ожидания Pожид',
      open ? (one ? 'ρ' : 'P₀·aⁿ / [n!·(1−ρ)]') : 'P(ожидание при условии приёма)',
      t.waitedProbability,
      '%',
    );
    if (!closed && c.queueCapacity !== 0)
      notes.push(
        'Lq показывает потребность в местах ожидания, Wq — задержку перед обслуживанием.' +
          (c.queueCapacity === null
            ? ' В устойчивом режиме λ < nμ.'
            : ' Вместимость ограничена, поэтому проверьте и долю отказов.'),
      );
    if (!closed)
      notes.push(
        'Вес состояния 0 равен 1. Для k ≥ 1 вес равен предыдущему, умноженному на ' +
          (full ? 'λ/(nμ).' : 'λ/[min(k,n)μ].'),
      );
  } else if (basic && a?.stable === false) {
    notes.push(
      'При λ≥nμ открытая бесконечная очередь неустойчива: стационарные L, Lq, W, Wq и P₀ не определены.',
    );
  }
  if (full) notes.push('Полная кооперация: одна активная заявка, dₖ=nμ при k≥1.');
  else if (presetId === 'cooperation' && !full && !closed && c.queueCapacity === null)
    notes.push('При независимых каналах dₖ=min(k,n)μ, как у M/M/n; новый клиент ждёт уже при k=n.');
  if (c.serviceTimeout !== null && st === 'exponential') {
    const t = c.serviceTimeout,
      p = Math.exp(-rate * t),
      complete = -Math.expm1(-rate * t);
    add('Скорость без прерываний μэфф', full ? 'nμ' : 'μ', rate, '1/ч');
    add('Лимит услуги T', 'T', t, 'ч');
    add('Относительный лимит μэффT', 'μэфф·T', rate * t);
    if (
      !closed &&
      c.queueCapacity === null &&
      !c.errorProbability &&
      !c.breakdownRate &&
      !c.patienceRate
    ) {
      const load = (λ * complete) / (n * μ);
      add('Нагрузка с ограничением ρT', 'λ·B̄ / число параллельных услуг', load);
      if (load < 1) {
        add('Полные обслуживания Aполн', 'λ·Pполн', λ * complete, 'заявок/ч');
        add('Прерывания Aпрер', 'λ·Pпрер', λ * p, 'заявок/ч');
      } else
        notes.push(
          'При ρT ≥ 1 система не успевает обработать все поступления. Стационарные потоки не приведены.',
        );
    }
    add('Вероятность полного обслуживания Pполн', '1−exp(−μэффT)', complete, '%');
    add('Вероятность прерывания Pпрер', 'exp(−μэффT)', p, '%');
    add('Средняя длительность попытки', '[1−exp(−μэффT)]/μэфф', complete / rate, 'ч');
    notes.push('Таймаут ограничивает услугу, не ожидание; эти доли относятся к начатым попыткам.');
  }
  if (
    c.errorProbability > 0 ||
    (presetId === 'errors' && basic && !closed && c.queueCapacity === null)
  ) {
    const p = c.errorProbability,
      q = 1 - p;
    add('Вероятность ошибки p', 'p', p, '%');
    add('Вероятность успеха попытки q', '1−p', q, '%');
    if (!c.patienceRate && c.serviceTimeout === null) {
      add('Среднее число попыток Nпопыток', '1/(1−p)', 1 / q, 'попыток');
      add('Среднее число повторов Nповт', 'p/(1−p)', p / q, 'повторов');
    }
    if (
      !closed &&
      c.serviceTimeout === null &&
      !c.patienceRate &&
      !c.breakdownRate &&
      c.queueCapacity === null
    ) {
      const load = λ / (n * μ * q);
      add('Эффективная нагрузка ρэфф', 'λ/[nμ(1−p)]', load);
      if (markov && load < 1 && servers === 1 && c.discipline === 'fifo') {
        add('Среднее число в системе L', 'ρэфф/(1−ρэфф)', load / (1 - load), 'заявок');
        add('Время до успеха W', 'L/λ', 1 / (rate * q - λ), 'ч');
      }
      notes.push(
        load < 1
          ? 'Для открытой очереди без потерь выполнено условие устойчивости ρэфф<1.'
          : 'ρэфф≥1: стационарные средние ожидания не определены.',
      );
    }
    if (!c.patienceRate && c.serviceTimeout === null)
      notes.push(
        'При независимых неограниченных повторах итоговый шанс успеха равен 1; q — шанс одной попытки.',
      );
  }
  if (c.breakdownRate > 0) {
    add('Интенсивность поломок α', 'α', c.breakdownRate, '1/ч');
    add('Интенсивность ремонта β', 'β', c.repairRate, '1/ч');
    add('Готовность канала Kг', 'β/(α+β)', c.repairRate / (c.breakdownRate + c.repairRate), '%');
    add('Среднее время до отказа', '1/α', 1 / c.breakdownRate, 'ч');
    add('Среднее время ремонта', '1/β', 1 / c.repairRate, 'ч');
    notes.push(
      'Готовность точна для экспоненциальных отказов и ремонтов; задержки требуют отдельной модели.',
    );
  }
  if (c.patienceRate > 0) {
    add('Интенсивность ухода θ', 'θ', c.patienceRate, '1/ч');
    add('Среднее терпение', '1/θ', 1 / c.patienceRate, 'ч');
    notes.push(
      'Уход из очереди не является выполненной услугой. Сравните долю уходов и число обслуженных за час.',
    );
  }
  if (at === 'erlang') {
    const k = c.arrivalDistribution.shape;
    add('Фазы Эрланга k', 'k', k, 'фаз');
    add('Скорость фазы', closed ? 'kω' : 'kλ', k * λ, '1/ч');
    add('CV² межприхода', '1/k', 1 / k);
    notes.push(
      'При неизменном среднем интервале увеличение k уменьшает разброс. Оцените влияние на очередь и время ожидания.',
    );
  }
  if (st === 'erlang') add('CV² услуги', '1/k', 1 / (c.serviceDistribution.shape ?? 2));
  if (c.discipline === 'priority') {
    add('Доля приоритетных заявок p₁', 'p₁', c.priorityShare, '%');
    add('Доля обычных заявок p₂', '1−p₁', 1 - c.priorityShare, '%');
    notes.push(
      'Сравните Wq₁ и Wq₂. Приоритет меняет порядок ожидания, но не прерывает начатое обслуживание. Прочерк означает, что для класса ещё нет наблюдений.',
    );
  }
  if (!markov) notes.push('Формулы M/M/n для очереди неприменимы к этому распределению или расписанию.');

  return { rows, note: notes.join(' ') };
}
