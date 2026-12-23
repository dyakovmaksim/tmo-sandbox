// Plain text is shared with CSV and Markdown. Indices on counters describe events.
const terms = {
  repeatsPerSuccess: ['Повторы на заявку', 'Nповт', 'повторов'],
  admissionProbability: ['Вероятность приёма', 'Pобс', '%'],
  busyChannels: ['Среднее число занятых каналов', 'Nзан', 'каналов'],
  meanOutside: ['Свободные источники', 'Nсв', 'источников'],
  completeShare: ['Полные попытки', 'Pполн', '%'],
  timeoutShare: ['Прерывания', 'Pпрер', '%'],
  interruptionRate: ['Прервано за час', 'Aпрер', 'заявок/ч'],
  successShare: ['Успех попытки без таймаута', 'q', '%'],
  attemptsPerSuccess: ['Попыток на завершённую заявку', 'Nпопыток', 'попыток'],
  abandonmentRate: ['Уходы за час', 'Aух', 'заявок/ч'],
  priorityWait: ['Ожидание с приоритетом', 'Wq₁', 'ч'],
  regularWait: ['Ожидание без приоритета', 'Wq₂', 'ч'],
  utilization: ['Загрузка каналов', 'ρ', '%'],
  meanQueue: ['Суммарная средняя очередь', 'Lq', 'заявок'],
  meanSystem: ['Среднее число заявок в системе', 'L', 'заявок'],
  meanWait: ['Среднее ожидание', 'Wq', 'ч'],
  meanSojourn: ['Среднее время в системе', 'W', 'ч'],
  throughput: ['Пропускная способность', 'A', 'заявок/ч'],
  rejectionProbability: ['Вероятность отказа', 'Pотк', '%'],
  idleProbability: ['Вероятность простоя', 'P₀', '%'],
  waitedProbability: ['Вероятность ожидания', 'Pож', '%'],
  availability: ['Доступность каналов', 'Kг', '%'],
  completionProbability: ['Завершено среди принятых', 'Pзав', '%'],
  abandonmentProbability: ['Уход среди принятых', 'Pух', '%'],
  meanServiceTime: ['Среднее время обслуживания за попытку', 'E[S]', 'ч'],
  p50WaitingTime: ['Медиана ожидания', 'q₀,₅', 'ч'],
  p95WaitingTime: ['95-й процентиль ожидания', 'q₀,₉₅', 'ч'],
  maxQueueLength: ['Максимальная очередь', 'Qmax'],
  observedDuration: ['Фактическая длительность', 'T', 'ч'],
  finalQueueLength: ['Очередь к концу', 'Q(T)'],
  finalSystemSize: ['В системе к концу', 'N(T)'],
  arrivals: ['Поступило', 'Nвх'],
  completed: ['Обслужено', 'Nобс'],
  rejected: ['Отказано', 'Nотк'],
  accepted: ['Принято', 'Nпр'],
  abandoned: ['Ушли из очереди', 'Nух'],
  timedOut: ['Прервано по времени', 'Nтайм'],
  starts: ['Начато попыток', 'Nнач', 'попыток'],
  retries: ['Повторные попытки', 'Nповт', 'попыток'],
  errors: ['Ошибки обслуживания', 'Nош', 'ошибок'],
};
export const aliases = {
  meanQueueLength: 'meanQueue',
  meanSystemSize: 'meanSystem',
  meanWaitingTime: 'meanWait',
  meanSojournTime: 'meanSojourn',
  blocked: 'rejected',
};
export const classicLabels = Object.fromEntries(
  Object.entries(terms).map(([k, [name, symbol, unit]]) => [k, [name + ' ' + symbol, unit ?? 'заявок']]),
);
export const networkLabels = {
  ...Object.fromEntries(Object.entries(classicLabels).map(([k, [label]]) => [k, label])),
  completed: 'Завершено Nвых',
  lost: 'Потеряно Nпот',
  active: 'В системе к концу N(T)',
  rejectionProbability: 'Доля потерь Pпот',
  lossProbability: 'Доля потерь Pпот',
  cohortLost: 'Потери среди поступивших после разогрева Nпот,вх',
  totalArrivals: 'Поступило за весь прогон Nвх,Σ',
  totalCompleted: 'Завершено за весь прогон Nвых,Σ',
  totalLost: 'Потеряно за весь прогон Nпот,Σ',
  forked: 'Создано копий Nкоп',
  joined: 'Объединено копий Nобъед',
  batched: 'Сокращение числа заявок при сборке партий Nсб',
  unbatched: 'Прирост при разборке партий Nразб',
  feedbacks: 'Возвраты Nвозв',
  retrials: 'Повторные попытки Nповт',
  guardDrops: 'Потери по защитному лимиту Nлим',
  timeouts: 'Превышения времени Nтайм',
  serviceErrors: 'Ошибки обслуживания Nош',
  missedDeadlines: 'Нарушения срока Nпроср',
  deadlineMissRate: 'Доля завершённых с просрочкой Pпроср',
  cycles: 'Завершено циклов Nц',
  cycleThroughput: 'Частота циклов X',
  meanCycleTime: 'Среднее время цикла Tц',
  peakActive: 'Максимум заявок в системе Nmax',
  processedEvents: 'Обработано событий Nсоб',
  warmup: 'Время разогрева T₀',
  meanService: 'Среднее время обслуживания E[S]',
  varianceWait: 'Дисперсия ожидания D[Wq]',
  varianceSojourn: 'Дисперсия времени в системе D[W]',
  varianceService: 'Дисперсия обслуживания D[S]',
  balance: 'Невязка баланса ΔN',
  population: 'Размер источника N',
  meanBusy: 'Среднее число занятых каналов E[B]',
};
for (const [alias, key] of Object.entries(aliases)) networkLabels[alias] = networkLabels[key];
export function notationGuide(network = false, failures = false, c = {}, useU = false) {
  const details = document.createElement('details');
  details.className = 'metric-more notation-guide';
  const summary = document.createElement('summary');
  summary.textContent = 'Обозначения и формулы';
  details.append(summary);
  const lines = [
    ...(c.population
      ? [
          [
            'ω, N',
            'ω — частота возврата одного свободного источника, N — число источников. При экспоненциальном возврате поток в состоянии k равен (N−k)ω.',
          ],
          ['ρ, U', 'Параметр ρ = μ/ω. Загрузка U — среднее число занятых каналов, делённое на n.'],
        ]
      : !network && c.queueCapacity === 0
        ? [['ρ, η', 'Для модели с отказами ρ = λ/μ. Доля занятого времени канала η = Nзан/n.']]
        : !network && c.errorProbability
          ? [['ρэфф', 'При повторных попытках в открытой очереди без потерь ρэфф = λ/[nμ(1−p)].']]
          : useU
            ? [
                [
                  'U',
                  'Доля занятого времени каналов. Параметр нагрузки ρ в формулах зависит от выбранной модели.',
                ],
              ]
            : [
                [
                  'ρ',
                  'Доля занятого времени каналов. Для устойчивой M/M/c с неограниченной очередью ρ = λ/(cμ), где λ — интенсивность поступлений, μ — скорость одного канала, c — число каналов (в форме n).',
                ],
              ]),
    [
      'Q(t), N(t), B(t)',
      'В момент t это число ожидающих, всех заявок в системе и занятых каналов соответственно.',
    ],
    [
      'Lq, L',
      'Средние по времени значения Q(t) и N(t). Общая очередь учитывает всех ожидающих один раз.',
    ],
    [
      'Wq, W',
      network
        ? 'Среднее суммарное ожидание и среднее время в сети для завершённых заявок.'
        : 'Ожидание усредняется по начатым попыткам, время в системе — по завершённым заявкам.',
    ],
    c.population
      ? [
          'λэфф',
          'Завершённые циклы за час наблюдения. По балансу без потерь λэфф = ω(N − L). В биномиальном приближении используют λэфф = μU с биномиальными вероятностями.',
        ]
      : [
          'A',
          network
            ? 'Число выходов за час измерения. В замкнутой сети считаются завершённые циклы.'
            : 'A = Nобс / T. Число обслуженных заявок за единицу модельного времени.',
        ],
    ...(network
      ? [
          [
            'Pпот',
            'Доля потерянных среди поступивших после разогрева. Потери включают отказы и другие причины выбытия.',
          ],
          [
            'T, T₀',
            'Конец наблюдения и длительность разогрева. Длительность измерения равна T − T₀. Индекс Σ охватывает весь прогон.',
          ],
          ['D, σ', 'Дисперсия и стандартное отклонение. S — длительность услуги.'],
        ]
      : [
          ['Pотк, Pож', 'Pотк = Nотк / Nвх. Pож — доля начатых попыток, перед которыми заявка ждала.'],
          [
            failures ? 'Pпр' : 'P₀',
            failures
              ? 'Доля времени без занятых каналов. При поломках в системе могут оставаться заявки.'
              : 'Доля времени в пустой системе. Pₖ — вероятность того, что в системе ровно k заявок.',
          ],
          [
            'Kг, E[S]',
            'Доля времени исправности каналов и средняя длительность завершённой попытки обслуживания.',
          ],
          [
            'Tнабл, q',
            'Tнабл — фактический горизонт расчёта. T — лимит времени обслуживания. Квантили q₀,₅ и q₀,₉₅ показывают медиану и 95-й процентиль ожидания.',
          ],
        ]),
    [
      'N с индексом',
      'Счётчик событий. Индексы вх, пр, обс и отк означают поступление, приём, обслуживание и отказ. Остальные индексы расшифрованы рядом с числом.',
    ],
  ];
  for (const [symbol, description] of lines) {
    const p = document.createElement('p'),
      strong = document.createElement('strong');
    strong.textContent = symbol;
    p.append(strong, ' — ', description);
    details.append(p);
  }
  return details;
}

// Keep formula indices readable without changing copied text or exported column names.
const known = new Set([
  ...Object.values(networkLabels),
  ...Object.values(classicLabels).map(([name]) => name),
  'Простой всех каналов Pпр',
  'Пропускная способность X',
]);
export function typeset(element) {
  const text = element.textContent;
  if (!known.has(text)) return element;
  const space = text.lastIndexOf(' '),
    mark = document.createElement('span');
  const symbol = text.slice(space + 1);
  mark.className = 'metric-symbol';
  const match = /^([WL]q|[NPKT][а-яё,Σ]+|[NQ]max)$/.exec(symbol);
  if (match) {
    const sub = document.createElement('sub');
    sub.textContent = symbol.slice(1);
    mark.append(symbol[0], sub);
  } else mark.textContent = symbol;
  element.replaceChildren(text.slice(0, space) + ' ', mark);
  return element;
}
