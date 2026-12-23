import { layoutPorts, portY, portHeight, slot } from './ports.js';
import { BLOCK_GUIDE, libraryRow } from './block-guide.js';
import { splitPool } from './network-model.js';
const CATALOG = {
  source: [
    'Источник',
    'Поток заявок',
    {
      rate: 1,
      distribution: { type: 'exponential', rate: 1 },
      limit: null,
      className: 'обычный',
      priority: 0,
    },
  ],
  queue: ['Очередь', 'Буфер ожидания', { capacity: 100, discipline: 'fifo', patienceRate: 0 }],
  server: [
    'Канал',
    'Один независимый канал',
    { servers: 1, rate: 1, distribution: { type: 'exponential' }, queueCapacity: 0 },
  ],
  pool: [
    'Пул каналов',
    'Общая очередь и группа каналов',
    { servers: 3, rate: 1, distribution: { type: 'exponential' }, queueCapacity: 0 },
  ],
  sink: ['Выход', 'Завершение', {}],
  router: ['Маршрутизатор', 'Выбор пути', {}],
  delay: ['Задержка', 'Время в пути', { duration: 1, distribution: { type: 'deterministic', mean: 1 } }],
  fork: ['Разветвление', 'Копии заявки', { mode: 'copy' }],
  join: ['Синхронизация', 'Сбор подзадач', { expected: 2 }],
  batch: ['Партия', 'Накопление группы', { size: 2 }],
  unbatch: ['Разделение', 'Разбивка партии', {}],
  resource: ['Ресурс', 'Общий лимит', { capacity: 2 }],
  gate: ['Затвор', 'Управление потоком', { open: true }],
  feedback: ['Возврат', 'Повторный маршрут', { probability: 0.2 }],
  transformer: ['Атрибуты', 'Класс и приоритет', { setClass: '', setPriority: 0 }],
  monitor: ['Наблюдатель', 'Сбор статистики', {}],
  submodel: [
    'Подмодель',
    'Вложенная схема',
    {
      model: {
        version: 1,
        nodes: [
          {
            id: 'inner-delay',
            type: 'delay',
            x: 0,
            y: 0,
            label: 'Задержка',
            params: { duration: 1, distribution: { type: 'deterministic', mean: 1 } },
          },
        ],
        edges: [],
      },
      entry: 'inner-delay',
      exit: 'inner-delay',
    },
  ],
  custom: [
    'Своя логика',
    'Декларативный автомат',
    { initialState: 'idle', states: [{ id: 'idle', transitions: [] }] },
  ],
};
export const NODE_TYPES = CATALOG;
const EXECUTABLE_TYPES = new Set(Object.keys(CATALOG));
const ICONS = {
  source: 'M3 12h17m-5-5 5 5-5 5',
  queue: 'M4 5v14m4-12v10m4-13v16m4-13v10m4-12v14',
  server: 'M4 4h16v16H4zm4 8h8',
  pool: 'M3 4h7v7H3zm11 0h7v7h-7zM8 14h8v8H8z',
  sink: 'm5 12 4 4L19 6',
  router: 'M3 12h8m0 0 7-7m-7 7 7 7',
  delay: 'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2',
  fork: 'M3 12h8m0 0 7-7m-7 7 7 7',
  join: 'M3 5h8l7 7M3 19h8l7-7',
  batch: 'M4 4h6v6H4zm10 0h6v6h-6zM12 11v9',
  unbatch: 'M12 4v8m0 0-7 7m7-7 7 7',
  resource: 'M5 8h14v11H5zM8 5h8v3',
  gate: 'M5 4v16m14-16v16M5 9h14',
  feedback: 'M18 7a8 8 0 1 0 1 9m-1-9V3m0 4h-4',
  transformer: 'M4 7h16M4 12h11M4 17h7m8-3v6m-3-3h6',
  monitor: 'M3 18h18M5 15l4-5 4 3 6-7',
  submodel: 'M3 3h18v18H3zM8 12h8m-4-4v8',
  custom: 'm8 7-5 5 5 5m8-10 5 5-5 5m-3-13-4 16',
};
const icon = (t) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[t] || ICONS.custom}"/></svg>`;
const copy = (v) => JSON.parse(JSON.stringify(v));
const id = (p) =>
  p + '-' + (crypto.randomUUID?.().slice(0, 8) || Math.random().toString(36).slice(2, 10));
const numeric = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
  );
const EMPTY = () => ({
  version: 1,
  name: 'Новая модель',
  nodes: [],
  edges: [],
  settings: { duration: 500, seed: 42, warmup: 0, maxEvents: 100000 },
});
const SPECS = {
  source: [
    ['rate', 'Интенсивность λ, заявок/ч', 0.001],
    ['limit', 'Лимит поступлений (пусто = безлимит)', 0],
    ['initialJobs', 'Начальное население (пусто = открытый поток)', 0],
    ['className', 'Класс заявки'],
    ['priority', 'Приоритет', 0],
    ['deadline', 'Дедлайн, ч', 0],
  ],
  queue: [
    ['capacity', 'Вместимость (0 = отказ)', 0],
    ['discipline', 'Дисциплина', ['fifo', 'lifo', 'siro', 'priority', 'edf']],
    ['patienceRate', 'Уход из очереди, 1/ч', 0],
  ],
  server: [
    ['rate', 'Интенсивность μ, 1/ч', 0.001],
    ['queueCapacity', 'Встроенная очередь (пусто = ∞)', 0],
    [
      'discipline',
      'Дисциплина',
      [
        ['fifo', 'FIFO'],
        ['lifo', 'LIFO'],
        ['siro', 'SIRO'],
        ['priority', 'Приоритет'],
        ['sjf', 'SJF'],
        ['edf', 'EDF'],
        ['srpt', 'SRPT'],
        ['ps', 'Processor Sharing'],
      ],
    ],
    ['patienceRate', 'Уход из очереди, 1/ч', 0],
    ['serviceTimeout', 'Таймаут услуги, ч', 0.001],
    ['errorProbability', 'Вероятность ошибки', 0],
    ['breakdownRate', 'Отказы, 1/ч', 0],
    ['repairRate', 'Восстановление, 1/ч', 0.001],
    ['retrialRate', 'Интенсивность повторов', 0.001],
    ['blockingAfterService', 'Удерживать канал при блокировке', 'boolean'],
    ['preemptive', 'Вытеснение', 'boolean'],
    [
      'preemptMode',
      'После вытеснения',
      [
        ['resume', 'Продолжить'],
        ['restart', 'Начать снова'],
        ['resample', 'Новая длительность'],
      ],
    ],
  ],
  pool: [
    ['servers', 'Число каналов', 1],
    ['rate', 'Интенсивность μ, 1/ч', 0.001],
    ['queueCapacity', 'Встроенная очередь (пусто = ∞)', 0],
    [
      'discipline',
      'Дисциплина',
      [
        ['fifo', 'FIFO'],
        ['lifo', 'LIFO'],
        ['siro', 'SIRO'],
        ['priority', 'Приоритет'],
        ['sjf', 'SJF'],
        ['edf', 'EDF'],
      ],
    ],
    ['patienceRate', 'Уход из очереди, 1/ч', 0],
    ['serviceTimeout', 'Таймаут услуги, ч', 0.001],
    ['errorProbability', 'Вероятность ошибки', 0],
  ],
  router: [
    [
      'policy',
      'Правило выбора',
      [
        ['weighted', 'По весам связей'],
        ['shortestQueue', 'Короткая очередь'],
      ],
    ],
  ],
  delay: [['duration', 'Длительность, ч', 0]],
  join: [['expected', 'Ожидается подзадач', 1]],
  batch: [['size', 'Размер партии', 1]],
  resource: [['capacity', 'Доступно ресурсов', 1]],
  gate: [['open', 'Открыт', 'boolean']],
  feedback: [['probability', 'Вероятность возврата', 0]],
  transformer: [
    ['setClass', 'Новый класс заявки'],
    ['setPriority', 'Новый приоритет', 0],
  ],
};
const DIST = [
  'exponential',
  'deterministic',
  'uniform',
  'erlang',
  'hyperexponential',
  'normal',
  'lognormal',
  'gamma',
  'weibull',
  'pareto',
  'triangular',
  'empirical',
];
const DIST_NAMES = [
  'Экспоненциальное',
  'Постоянное',
  'Равномерное',
  'Эрланга',
  'Гиперэкспоненциальное',
  'Нормальное',
  'Логнормальное',
  'Гамма',
  'Вейбулла',
  'Парето',
  'Треугольное',
  'Эмпирическое',
];
export class GraphEditor {
  constructor(root, { onChange = () => {}, onSelectionChange = () => {} } = {}) {
    if (!root) throw Error('Не найден редактор #graph-editor');
    this.root = root;
    this.onChange = onChange;
    this.onSelectionChange = onSelectionChange;
    this.model = EMPTY();
    this.selected = new Set();
    this.selectedEdge = null;
    this.undoStack = [];
    this.redoStack = [];
    this.clipboard = null;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.pointer = null;
    this.connectionFrom = null;
    this.connectionPort = null;
    this.targetPort = null;
    this.connectionTarget = null;
    this.linkMode = false;
    this.space = false;
    this.listeners = [];
    this.lastWidth = 0;
    this.viewport = root.querySelector('#graph-viewport');
    this.world = root.querySelector('#graph-world');
    this.nodesEl = root.querySelector('#graph-nodes');
    this.edgesEl = root.querySelector('#graph-edge-lines');
    this.groupsEl = root.querySelector('#graph-groups');
    this.previewEl = root.querySelector('#graph-preview-edge');
    this.marqueeEl = root.querySelector('#graph-marquee');
    this.propertyEl = document.querySelector('#property-panel');
    this.minimap = document.querySelector('#graph-minimap');
    this.drawLibrary();
    this.bind();
    this.render();
    this.fit();
  }
  getModel() {
    return copy(this.model);
  }
  setSettings(patch) {
    if (!patch || typeof patch !== 'object') return;
    this.snapshot();
    this.model.settings = { ...this.model.settings, ...patch };
    this.emit();
  }
  sanitize(input) {
    if (!input || !Array.isArray(input.nodes) || !Array.isArray(input.edges))
      throw Error('Модель должна содержать nodes и edges');
    if (input.version !== 1) throw Error('Поддерживается версия модели 1');
    if (input.nodes.length > 200 || input.edges.length > 500)
      throw Error('Лимит: 200 блоков, 500 связей');
    const m = EMPTY();
    m.name = String(input.name || m.name).slice(0, 80);
    m.settings = { ...m.settings, ...(input.settings || {}) };
    const ids = new Set();
    for (const n of input.nodes) {
      if (!n || typeof n !== 'object') throw Error('Некорректный блок');
      if (!EXECUTABLE_TYPES.has(n.type)) throw Error('Тип блока пока не исполняется: ' + n.type);
      const nid = String(n.id || id('n'));
      if (ids.has(nid)) throw Error('Повторяющийся ID: ' + nid);
      ids.add(nid);
      const legacyPool = n.type === 'server' && Number(n.params?.servers) > 1;
      const type = legacyPool ? 'pool' : n.type;
      const params =
        n.params && typeof n.params === 'object' && !Array.isArray(n.params)
          ? copy(n.params)
          : copy(CATALOG[type][2]);
      if (type === 'server') params.servers = 1;
      if (typeof params.distribution === 'string') params.distribution = { type: params.distribution };
      m.nodes.push({
        id: nid,
        type,
        x: Math.max(-10000, Math.min(10000, numeric(n.x))),
        y: Math.max(-10000, Math.min(10000, numeric(n.y))),
        label: String(n.label || CATALOG[n.type][0]).slice(0, 80),
        params,
        ...(n.group ? { group: String(n.group) } : {}),
      });
    }
    const edgeIds = new Set(),
      usedOutputs = new Set(),
      strictOutputs = new Map(
        m.nodes.filter((n) => ['feedback', 'fork'].includes(n.type)).map((n) => [n.id, n.type]),
      );
    for (const e of input.edges) {
      if (!e || !ids.has(String(e.from)) || !ids.has(String(e.to)))
        throw Error('Связь указывает на отсутствующий блок');
      for (const key of ['fromPort', 'toPort'])
        if (e[key] !== undefined && (!Number.isInteger(e[key]) || e[key] < 0 || e[key] >= 500))
          throw Error('Недопустимый номер порта');
      if (strictOutputs.has(String(e.from)) && e.fromPort !== undefined) {
        const key = JSON.stringify([String(e.from), e.fromPort]);
        if (usedOutputs.has(key) || (strictOutputs.get(String(e.from)) === 'feedback' && e.fromPort > 1))
          throw Error('Недопустимый или повторный выход блока ' + e.from);
        usedOutputs.add(key);
      }
      const eid = String(e.id || id('e'));
      if (edgeIds.has(eid)) throw Error('Повтор ID связи: ' + eid);
      edgeIds.add(eid);
      m.edges.push({
        id: eid,
        from: String(e.from),
        to: String(e.to),
        ...(e.weight !== undefined ? { weight: e.weight } : {}),
        fromPort: e.fromPort,
        toPort: e.toPort,
      });
    }
    return m;
  }
  load(input, { notify = true, remember = true } = {}) {
    const sanitized = this.sanitize(input);
    if (remember) this.snapshot();
    else {
      this.undoStack = [];
      this.redoStack = [];
    }
    this.cancelConnection(false);
    this.model = sanitized;
    this.selected.clear();
    this.selectedEdge = null;
    this.render();
    this.fit();
    this.selectionChanged();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      [...this.nodesEl.children].slice(0, 12).forEach((node, i) =>
        node.animate(
          [
            { opacity: 0.4, transform: 'translateY(5px) scale(.98)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 220, delay: Math.min(120, i * 25), easing: 'cubic-bezier(.23,1,.32,1)' },
        ),
      );
    if (notify) this.emit();
  }
  snapshot() {
    this.undoStack.push(JSON.stringify(this.model));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.updateUndoControls();
  }
  commit() {
    this.cancelConnection(false);
    this.render();
    this.emit();
  }
  emit() {
    this.onChange(this.getModel());
    this.updateUndoControls();
  }
  updateUndoControls() {
    const u = document.querySelector('#network-undo'),
      r = document.querySelector('#network-redo');
    if (u) u.disabled = !this.undoStack.length;
    if (r) r.disabled = !this.redoStack.length;
  }
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(this.undoStack.pop());
    this.selected.clear();
    this.selectedEdge = null;
    this.commit();
    this.fit();
    this.selectionChanged();
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.model));
    this.model = JSON.parse(this.redoStack.pop());
    this.selected.clear();
    this.selectedEdge = null;
    this.commit();
    this.fit();
    this.selectionChanged();
  }
  findNode(nid) {
    return this.model.nodes.find((n) => n.id === nid);
  }
  addNode(type, x, y) {
    const meta = CATALOG[type];
    if (!EXECUTABLE_TYPES.has(type)) throw Error('Тип блока пока не исполняется: ' + type);
    if (this.model.nodes.length >= 200) {
      this.message('Максимум 200 блоков', true);
      return;
    }
    const r = this.viewport.getBoundingClientRect(),
      center = this.toWorld(r.left + r.width / 2, r.top + r.height / 2);
    const manual = Number.isFinite(x) && Number.isFinite(y);
    if (!manual) {
      const last = this.findNode([...this.selected].at(-1)) || this.model.nodes.at(-1);
      const base = last ? { x: last.x + 220, y: last.y } : { x: center.x - 81, y: center.y - 39 };
      let placement = base;
      const free = (a, b) =>
        !this.model.nodes.some((n) => Math.abs(n.x - a) < 190 && Math.abs(n.y - b) < 112);
      if (!free(base.x, base.y)) {
        for (let i = 1; i < 300; i++) {
          const col = i % 4,
            row = Math.floor(i / 4);
          const a = base.x + col * 220,
            b = base.y + row * 125;
          if (free(a, b)) {
            placement = { x: a, y: b };
            break;
          }
        }
      }
      x = placement.x;
      y = placement.y;
    }
    this.snapshot();
    const node = { id: id('n'), type, x, y, label: meta[0], params: copy(meta[2]) };
    this.model.nodes.push(node);
    this.selected = new Set([node.id]);
    this.selectedEdge = null;
    this.commit();
    this.selectionChanged();
    if (!manual) {
      const left = x * this.zoom + this.pan.x,
        top = y * this.zoom + this.pan.y;
      if (left < 0 || left + 162 * this.zoom > r.width || top < 0 || top + 78 * this.zoom > r.height)
        this.fit();
    }
    return node;
  }
  arrange() {
    if (this.model.nodes.length < 2) return;
    this.snapshot();
    const layers = new Map(),
      pending = this.model.nodes.filter((n) => n.type === 'source').map((n) => [n.id, 0]);
    for (let i = 0; i < pending.length; i++) {
      const [id, depth] = pending[i];
      if (layers.has(id)) continue;
      layers.set(id, depth);
      for (const e of this.model.edges)
        if (e.from === id && !layers.has(e.to)) pending.push([e.to, depth + 1]);
    }
    let tail = Math.max(-1, ...layers.values()) + 1;
    for (const n of this.model.nodes) if (!layers.has(n.id)) layers.set(n.id, tail++);
    const cols = new Map();
    for (const n of this.model.nodes) {
      const layer = layers.get(n.id),
        list = cols.get(layer) || [];
      list.push(n);
      cols.set(layer, list);
    }
    for (const [col, nodes] of cols) {
      nodes.forEach((n, i) => {
        n.x = 30 + col * 238;
        n.y = 100 + i * 132 - (nodes.length - 1) * 66;
      });
    }
    this.commit();
    this.fit();
    this.hint('Блоки разложены. Можно соединять их по портам или кнопкой «Связать».');
    this.message('Схема разложена');
  }
  connect(from, to, weight, output, input) {
    if (
      !this.findNode(from) ||
      !this.findNode(to) ||
      this.model.edges.some((e) => e.from === from && e.to === to)
    )
      return false;
    if (this.model.edges.length >= 500) {
      this.message('Максимум 500 связей', true);
      return false;
    }
    const fromPort = slot(this.ports.get(from).out, output),
      toPort = slot(this.ports.get(to).in, input);
    if (this.findNode(from).type === 'feedback' && fromPort >= 2) {
      this.message('Оба выхода заняты. Удалите прежнюю связь для замены.', true);
      return false;
    }
    this.snapshot();
    this.model.edges.push({
      id: id('e'),
      from,
      to,
      fromPort,
      toPort,
      ...(Number.isFinite(weight) ? { weight } : {}),
    });
    this.commit();
    return true;
  }
  updateNode(nid, patch) {
    const n = this.findNode(nid);
    if (!n) return;
    this.snapshot();
    if (patch.params) {
      n.params = { ...n.params, ...patch.params };
      for (const key of Object.keys(patch.params))
        if (patch.params[key] === undefined) delete n.params[key];
      if (n.type === 'server') n.params.servers = 1;
      if (
        patch.params.discipline !== undefined &&
        patch.params.discipline !== 'priority' &&
        n.params.preemptive
      )
        n.params.preemptive = false;
      if (patch.params.rate !== undefined && n.params.distribution) {
        const d = { ...n.params.distribution };
        if (d.type === 'exponential') d.rate = Number(patch.params.rate);
        else if (d.type === 'deterministic' && d.value != null) d.value = 1 / Number(patch.params.rate);
        else if (d.mean !== undefined) d.mean = 1 / Number(patch.params.rate);
        n.params.distribution = d;
      }
      if (
        patch.params.distribution &&
        n.type === 'delay' &&
        patch.params.distribution.type !== 'deterministic'
      )
        delete n.params.duration;
      if (patch.params.duration !== undefined && n.type === 'delay' && n.params.distribution) {
        const d = { ...n.params.distribution };
        if (d.mean !== undefined) d.mean = Number(patch.params.duration);
        if (d.rate !== undefined) d.rate = 1 / Number(patch.params.duration);
        n.params.distribution = d;
      }
    }
    for (const k of ['label', 'x', 'y', 'group']) if (k in patch) n[k] = patch[k];
    this.commit();
    this.selectionChanged();
  }
  select(nid, { toggle = false, add = false } = {}) {
    if (!add && !toggle) this.selected.clear();
    if (toggle && this.selected.has(nid)) this.selected.delete(nid);
    else this.selected.add(nid);
    this.selectedEdge = null;
    this.updateSelection();
    this.selectionChanged();
  }
  selectEdge(eid) {
    if (!this.model.edges.some((e) => e.id === eid)) return;
    this.cancelConnection(false);
    this.selected.clear();
    this.selectedEdge = eid;
    this.updateSelection();
    this.selectionChanged();
    this.hint('Связь выбрана. Delete — удалить; или используйте кнопку в свойствах.');
  }
  clearSelection() {
    this.selected.clear();
    this.selectedEdge = null;
    this.updateSelection();
    this.selectionChanged();
  }
  selectionChanged() {
    const n = this.selected.size === 1 ? this.findNode([...this.selected][0]) : null;
    this.onSelectionChange(n ? copy(n) : null);
    this.renderProperties();
  }
  updateSelection() {
    this.nodesEl
      .querySelectorAll('.graph-node')
      .forEach((el) => el.classList.toggle('selected', this.selected.has(el.dataset.id)));
    this.edgesEl
      .querySelectorAll('.graph-edge')
      .forEach((el) => el.classList.toggle('selected', el.dataset.id === this.selectedEdge));
    this.edgesEl
      .querySelectorAll('.graph-edge-hit')
      .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.id === this.selectedEdge)));
  }
  deleteSelected() {
    if (!this.selected.size && !this.selectedEdge) return;
    const edgeOnly = Boolean(this.selectedEdge && !this.selected.size);
    this.snapshot();
    this.model.nodes = this.model.nodes.filter((n) => !this.selected.has(n.id));
    this.model.edges = this.model.edges.filter(
      (e) => !this.selected.has(e.from) && !this.selected.has(e.to) && e.id !== this.selectedEdge,
    );
    this.selected.clear();
    this.selectedEdge = null;
    this.commit();
    this.selectionChanged();
    if (edgeOnly) {
      this.hint('Связь удалена. Ctrl+Z — отменить.');
      this.message('Связь удалена');
    }
  }
  copySelected() {
    if (!this.selected.size) return;
    const nodes = this.model.nodes.filter((n) => this.selected.has(n.id)),
      ids = new Set(nodes.map((n) => n.id));
    this.clipboard = {
      nodes: copy(nodes),
      edges: copy(this.model.edges.filter((e) => ids.has(e.from) && ids.has(e.to))),
    };
  }
  paste() {
    if (!this.clipboard) return;
    if (
      this.model.nodes.length + this.clipboard.nodes.length > 200 ||
      this.model.edges.length + this.clipboard.edges.length > 500
    ) {
      this.message('Лимит: 200 блоков, 500 связей', true);
      return;
    }
    this.snapshot();
    const ids = new Map(),
      nodes = this.clipboard.nodes.map((n) => {
        const nid = id('n');
        ids.set(n.id, nid);
        return { ...copy(n), id: nid, x: n.x + 32, y: n.y + 32, group: undefined };
      }),
      edges = this.clipboard.edges.map((e) => ({
        ...copy(e),
        id: id('e'),
        from: ids.get(e.from),
        to: ids.get(e.to),
      }));
    this.model.nodes.push(...nodes);
    this.model.edges.push(...edges);
    this.selected = new Set(nodes.map((n) => n.id));
    this.clipboard = { nodes: copy(nodes), edges: copy(edges) };
    this.commit();
    this.selectionChanged();
  }
  groupSelection() {
    if (this.selected.size < 2) return;
    this.snapshot();
    const gid = id('g');
    this.model.nodes.forEach((n) => {
      if (this.selected.has(n.id)) n.group = gid;
    });
    this.commit();
  }
  ungroupSelection() {
    if (![...this.selected].some((nid) => this.findNode(nid)?.group)) return;
    this.snapshot();
    this.model.nodes.forEach((n) => {
      if (this.selected.has(n.id)) delete n.group;
    });
    this.commit();
  }
  drawLibrary() {
    const target = document.querySelector('#node-library');
    if (!target) return;
    target.replaceChildren();
    for (const [type, meta] of Object.entries(CATALOG)) {
      if (!EXECUTABLE_TYPES.has(type)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'library-item';
      button.draggable = true;
      button.dataset.nodeType = type;
      button.title = meta[1];
      const ico = document.createElement('span');
      ico.className = 'library-icon';
      ico.innerHTML = icon(type);
      button.append(ico, document.createTextNode(meta[0]));
      button.addEventListener('click', () => this.addNode(type));
      button.addEventListener('dragstart', (e) => {
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('application/x-tmo-node', type);
        e.dataTransfer.setData('text/plain', type);
      });
      target.append(libraryRow(type, button));
    }
  }
  bind() {
    const on = (el, event, handler, opts) => {
      if (el) {
        el.addEventListener(event, handler, opts);
        this.listeners.push([el, event, handler, opts]);
      }
    };
    on(
      this.viewport,
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomAt(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
      },
      { passive: false },
    );
    on(this.viewport, 'dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    on(this.viewport, 'drop', (e) => {
      e.preventDefault();
      const type =
        e.dataTransfer.getData('application/x-tmo-node') || e.dataTransfer.getData('text/plain');
      if (CATALOG[type]) {
        const p = this.toWorld(e.clientX, e.clientY);
        this.addNode(type, p.x - 81, p.y - 39);
      }
    });
    on(this.viewport, 'pointerdown', (e) => this.onPointerDown(e));
    on(window, 'pointermove', (e) => this.onPointerMove(e));
    on(window, 'pointerup', (e) => this.onPointerUp(e));
    on(window, 'pointercancel', (e) => this.onPointerCancel(e));
    on(document, 'keydown', (e) => this.onKeyDown(e));
    on(document, 'keyup', (e) => {
      if (e.code === 'Space') this.space = false;
    });
    on(window, 'blur', () => {
      this.space = false;
      this.onPointerCancel();
    });
    on(document.querySelector('#network-connect'), 'click', () => {
      if (this.connectionFrom || this.linkMode) {
        this.cancelConnection();
        return;
      }
      this.linkMode = true;
      this.syncConnectionUI();
      this.hint('Выберите исходный блок, затем блок назначения. Esc — отмена.');
    });
    for (const [selector, fn] of [
      ['#network-undo', () => this.undo()],
      ['#network-redo', () => this.redo()],
      ['#network-copy', () => this.copySelected()],
      ['#network-delete', () => this.deleteSelected()],
      ['#network-group', () => this.groupSelection()],
      ['#network-fit', () => this.fit()],
      ['#network-readable', () => this.readableZoom()],
      ['#network-arrange', () => this.arrange()],
      ['#network-zoom-in', () => this.zoomAt(this.zoom * 1.2)],
      ['#network-zoom-out', () => this.zoomAt(this.zoom / 1.2)],
      [
        '#network-export',
        () =>
          this.download('tmo-model.json', JSON.stringify(this.getModel(), null, 2), 'application/json'),
      ],
      ['#network-svg-export', () => this.download('tmo-diagram.svg', this.exportSVG(), 'image/svg+xml')],
      ['#network-png-export', () => this.exportPNG()],
    ])
      on(document.querySelector(selector), 'click', fn);
    on(document.querySelector('#network-new'), 'click', () => {
      this.snapshot();
      this.model = EMPTY();
      this.selected.clear();
      this.commit();
      this.fit();
      this.selectionChanged();
    });
    on(document.querySelector('#network-import'), 'click', () =>
      document.querySelector('#network-model-import')?.click(),
    );
    on(document.querySelector('#network-model-import'), 'change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        if (file.size > 2e6) throw Error('Файл больше 2 МБ');
        this.load(JSON.parse(await file.text()));
        this.message('Модель загружена');
      } catch (error) {
        this.message(error.message, true);
      }
      e.target.value = '';
    });
    on(document.querySelector('#network-project-name'), 'change', (e) => {
      const name = e.target.value.trim().slice(0, 80);
      if (name === this.model.name) return;
      this.snapshot();
      this.model.name = name || 'Новая модель';
      this.emit();
    });
    on(this.minimap, 'click', (e) => {
      const r = this.minimap.getBoundingClientRect(),
        b = this.bounds(),
        x = b.minX + ((e.clientX - r.left) / r.width) * b.width,
        y = b.minY + ((e.clientY - r.top) / r.height) * b.height,
        v = this.viewport.getBoundingClientRect();
      this.pan = { x: v.width / 2 - x * this.zoom, y: v.height / 2 - y * this.zoom };
      this.applyTransform();
    });
    on(window, 'resize', () => {
      const width = this.viewport.getBoundingClientRect().width;
      if (Math.abs(width - this.lastWidth) > 30) {
        this.lastWidth = width;
        this.fit();
      } else {
        this.drawMinimap();
        this.drawEdges();
      }
    });
    this.lastWidth = this.viewport.getBoundingClientRect().width;
    this.updateUndoControls();
  }
  onKeyDown(e) {
    if (
      e.defaultPrevented ||
      e.target.closest('dialog,.block-info-button') ||
      (e.code === 'Space' && e.target.closest('button,summary,a,[role=button]'))
    )
      return;
    const input = e.target.closest('input,textarea,select,[contenteditable=true]');
    if (e.code === 'Space' && !input) {
      this.space = true;
      e.preventDefault();
      return;
    }
    if (input) return;
    const mod = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (mod && k === 'c' && !window.getSelection()?.isCollapsed) return;
    if (mod && k === 'z') {
      e.preventDefault();
      e.shiftKey ? this.redo() : this.undo();
    } else if (mod && k === 'y') {
      e.preventDefault();
      this.redo();
    } else if (mod && k === 'c') {
      e.preventDefault();
      this.copySelected();
    } else if (mod && k === 'v') {
      e.preventDefault();
      this.paste();
    } else if (mod && k === 'g') {
      e.preventDefault();
      e.shiftKey ? this.ungroupSelection() : this.groupSelection();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.deleteSelected();
    } else if (e.key === 'Escape') {
      this.cancelConnection();
      this.clearSelection();
    } else if (mod && k === '0') {
      e.preventDefault();
      this.fit();
    }
  }
  hint(text) {
    const h = document.querySelector('#network-hint');
    if (h) h.textContent = text;
  }
  showPreview(show) {
    if (show) this.previewEl.removeAttribute('hidden');
    else {
      this.previewEl.setAttribute('hidden', '');
      this.previewEl.removeAttribute('d');
    }
  }
  syncConnectionUI() {
    this.viewport.classList.toggle('is-connecting', Boolean(this.connectionFrom || this.linkMode));
    this.nodesEl.querySelectorAll('.graph-node').forEach((node) => {
      const id = node.dataset.id,
        model = this.findNode(id);
      node.classList.toggle('connection-origin', id === this.connectionFrom);
      node.classList.toggle('connection-target', id === this.connectionTarget);
      node.classList.toggle(
        'connection-eligible',
        Boolean(this.connectionFrom && this.acceptsInput(model) && id !== this.connectionFrom),
      );
    });
    const button = document.querySelector('#network-connect');
    if (button) {
      const active = Boolean(this.connectionFrom || this.linkMode);
      button.setAttribute('aria-pressed', String(active));
      button.title = active ? 'Отменить соединение' : 'Соединить два блока';
    }
  }
  cancelConnection(announce = true) {
    this.connectionFrom = null;
    this.connectionPort = null;
    this.targetPort = null;
    this.connectionTarget = null;
    this.linkMode = false;
    this.keyboardFrom = null;
    this.showPreview(false);
    this.syncConnectionUI();
    if (announce) this.hint('Перетащите выходной порт или нажмите «Связать».');
  }
  beginConnection(id, x, y, output) {
    const node = this.findNode(id);
    if (!node || node.type === 'sink') return false;
    if (node.type === 'feedback' && this.ports.get(id).out[output]) {
      this.selectEdge(this.ports.get(id).out[output].id);
      return false;
    }
    this.connectionPort = slot(this.ports.get(id).out, output);
    this.connectionFrom = id;
    this.connectionTarget = null;
    this.linkMode = true;
    this.showPreview(true);
    this.syncConnectionUI();
    this.hint('Связь из «' + node.label + '». Выберите вход или сам целевой блок. Esc — отмена.');
    if (Number.isFinite(x) && Number.isFinite(y)) this.updatePreviewEdge(id, x, y);
    return true;
  }
  acceptsInput(node) {
    return !!node && (node.type !== 'source' || Number(node.params?.initialJobs) > 0);
  }
  resolveConnectionTarget(x, y, from, strictSelf = false) {
    const hit = document.elementFromPoint(x, y),
      direct = hit?.closest('.node-port.in'),
      body = hit?.closest('.graph-node');
    if (!this.viewport.contains(hit)) return null;
    this.targetPort = undefined;
    if (direct) {
      this.targetPort = Number(direct.dataset.port);
      const id = direct.closest('.graph-node')?.dataset.id;
      if (this.acceptsInput(this.findNode(id))) return id;
    }
    if (body) {
      const id = body.dataset.id;
      if (id !== from && this.acceptsInput(this.findNode(id))) return id;
    }
    let best = null,
      distance = 30;
    for (const port of this.nodesEl.querySelectorAll('.node-port.in')) {
      const id = port.closest('.graph-node')?.dataset.id;
      if (id === from || !this.acceptsInput(this.findNode(id))) continue;
      const r = port.getBoundingClientRect();
      if (!r.width) continue;
      const d = Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y);
      if (d < distance) {
        distance = d;
        best = id;
      }
    }
    return best;
  }
  finishConnection(to, input = this.targetPort) {
    const from = this.connectionFrom,
      output = this.connectionPort;
    this.cancelConnection(false);
    if (!from || !to) return false;
    const source = this.findNode(from),
      target = this.findNode(to);
    if (!source || !target || !this.acceptsInput(target) || source.type === 'sink') {
      this.hint('Связь невозможна: нужен выход и вход.');
      return false;
    }
    if (this.connect(from, to, undefined, output, input)) {
      this.hint('Связь создана: ' + source.label + ' → ' + target.label);
      this.message('Связь создана');
      return true;
    }
    this.hint('Такая связь уже существует.');
    return false;
  }
  capturePointer(e) {
    try {
      this.viewport.setPointerCapture(e.pointerId);
    } catch {}
  }
  releasePointer(e) {
    try {
      if (e && this.viewport.hasPointerCapture(e.pointerId))
        this.viewport.releasePointerCapture(e.pointerId);
    } catch {}
  }
  onPointerDown(e) {
    if ((e.button !== 0 && e.button !== 1) || this.pointer) return;
    const port = e.target.closest('.node-port'),
      nodeEl = e.target.closest('.graph-node'),
      nid = nodeEl?.dataset.id;
    // At low zoom the enlarged port hit regions can overlap a short line.
    // A tap on the actual port still starts a connection; a tap in the gap selects the line.
    if (e.button === 0 && !this.connectionFrom && !this.linkMode && port) {
      const r = port.getBoundingClientRect(),
        d = Math.hypot(e.clientX - (r.x + r.width / 2), e.clientY - (r.y + r.height / 2));
      if (d > Math.max(5, r.width / 2 + 2)) {
        const behind = document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((x) => x.classList.contains('graph-edge-hit'));
        if (behind) {
          e.preventDefault();
          this.selectEdge(behind.dataset.id);
          behind.focus({ preventScroll: true });
          return;
        }
      }
    }
    if (e.button === 0 && (this.connectionFrom || this.linkMode || port?.classList.contains('out'))) {
      e.preventDefault();
      if (this.connectionFrom) {
        const target = this.resolveConnectionTarget(e.clientX, e.clientY, this.connectionFrom);
        if (target) {
          this.finishConnection(target);
          return;
        }
        if (!port?.classList.contains('out')) {
          if (!nid) this.cancelConnection();
          return;
        }
      }
      if (
        nid &&
        this.beginConnection(
          nid,
          e.clientX,
          e.clientY,
          port?.classList.contains('out') ? Number(port.dataset.port) : undefined,
        )
      ) {
        this.pointer = {
          type: 'connect',
          id: nid,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        };
        this.capturePointer(e);
        return;
      }
      if (this.linkMode) {
        this.hint('Выберите блок с выходом.');
        return;
      }
    }
    if (nodeEl) {
      e.preventDefault();
      if (!this.selected.has(nid)) this.select(nid, { toggle: e.ctrlKey || e.metaKey, add: e.shiftKey });
      if (!this.selected.has(nid)) return;
      this.pointer = {
        type: 'node',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        positions: new Map(
          this.model.nodes.filter((n) => this.selected.has(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]),
        ),
        moved: false,
      };
      nodeEl.classList.add('dragging');
      this.capturePointer(e);
      return;
    }
    const edgeHit = e.target.closest('.graph-edge-hit,.graph-edge');
    if (edgeHit && e.button === 0) {
      e.preventDefault();
      this.selectEdge(edgeHit.dataset.id);
      this.edgesEl
        .querySelector(`[data-id="${CSS.escape(edgeHit.dataset.id)}"].graph-edge-hit`)
        ?.focus({ preventScroll: true });
      return;
    }
    if (e.shiftKey) {
      this.clearSelection();
      this.pointer = { type: 'marquee', pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      this.marqueeEl.hidden = false;
      this.capturePointer(e);
      return;
    }
    this.clearSelection();
    this.pointer = {
      type: 'pan',
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      panX: this.pan.x,
      panY: this.pan.y,
    };
    this.viewport.classList.add('panning');
    this.capturePointer(e);
  }
  onPointerMove(e) {
    const p = this.pointer;
    if (p && p.pointerId !== e.pointerId) return;
    if (this.connectionFrom && (!p || p.type === 'connect')) {
      if (p && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 4) p.moved = true;
      if (!p && !this.viewport.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
      const target = this.resolveConnectionTarget(e.clientX, e.clientY, this.connectionFrom);
      if (target !== this.connectionTarget) {
        this.connectionTarget = target;
        this.syncConnectionUI();
      }
      this.updatePreviewEdge(this.connectionFrom, e.clientX, e.clientY, target);
      return;
    }
    if (!p) return;
    if (p.type === 'pan') {
      this.pan.x = p.panX + e.clientX - p.x;
      this.pan.y = p.panY + e.clientY - p.y;
      this.applyTransform();
    } else if (p.type === 'node') {
      const dx = (e.clientX - p.startX) / this.zoom,
        dy = (e.clientY - p.startY) / this.zoom;
      if (!p.moved && Math.hypot(dx, dy) > 2) {
        p.moved = true;
        this.snapshot();
      }
      if (!p.moved) return;
      for (const [nid, start] of p.positions) {
        const n = this.findNode(nid);
        if (n) {
          n.x = Math.round(start.x + dx);
          n.y = Math.round(start.y + dy);
          const el = this.nodesEl.querySelector(`[data-id="${CSS.escape(nid)}"]`);
          if (el) {
            el.style.left = n.x + 'px';
            el.style.top = n.y + 'px';
          }
        }
      }
      this.drawEdges();
      this.drawGroups();
      this.drawMinimap();
    } else if (p.type === 'marquee') {
      const r = this.viewport.getBoundingClientRect();
      Object.assign(this.marqueeEl.style, {
        left: Math.min(p.x, e.clientX) - r.left + 'px',
        top: Math.min(p.y, e.clientY) - r.top + 'px',
        width: Math.abs(e.clientX - p.x) + 'px',
        height: Math.abs(e.clientY - p.y) + 'px',
      });
    }
  }
  onPointerUp(e) {
    const p = this.pointer;
    if (!p || p.pointerId !== e.pointerId) return;
    this.pointer = null;
    this.releasePointer(e);
    this.viewport.classList.remove('panning');
    this.nodesEl.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    if (p.type === 'node' && p.moved) this.commit();
    else if (p.type === 'connect') {
      const target = this.resolveConnectionTarget(e.clientX, e.clientY, p.id);
      if (target && p.moved) this.finishConnection(target);
      else if (p.moved) {
        this.cancelConnection(false);
        this.hint('Связь не создана: отпустите на целевом блоке или воспользуйтесь «Связать».');
      } else {
        this.connectionTarget = null;
        this.syncConnectionUI();
      }
    } else if (p.type === 'marquee') {
      const a = this.toWorld(p.x, p.y),
        b = this.toWorld(e.clientX, e.clientY),
        minX = Math.min(a.x, b.x),
        minY = Math.min(a.y, b.y),
        maxX = Math.max(a.x, b.x),
        maxY = Math.max(a.y, b.y);
      this.selected = new Set(
        this.model.nodes
          .filter((n) => n.x + 162 >= minX && n.x <= maxX && n.y + 78 >= minY && n.y <= maxY)
          .map((n) => n.id),
      );
      this.marqueeEl.hidden = true;
      this.updateSelection();
      this.selectionChanged();
    }
  }
  onPointerCancel(e) {
    if (e && this.pointer && e.pointerId !== this.pointer.pointerId) return;
    const p = this.pointer;
    this.releasePointer(e);
    this.pointer = null;
    this.viewport.classList.remove('panning');
    this.nodesEl.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    this.marqueeEl.hidden = true;
    if (p?.type === 'node' && p.moved) this.commit();
    this.cancelConnection(false);
  }
  toWorld(cx, cy) {
    const r = this.viewport.getBoundingClientRect();
    return { x: (cx - r.left - this.pan.x) / this.zoom, y: (cy - r.top - this.pan.y) / this.zoom };
  }
  applyTransform() {
    this.viewport.scrollLeft = 0;
    this.viewport.scrollTop = 0;
    this.world.style.setProperty('--port-hit', Math.max(19, 32 / this.zoom) + 'px');
    this.world.style.transform = `translate(${this.pan.x}px,${this.pan.y}px) scale(${this.zoom})`;
    this.viewport.style.setProperty('--grid-x', this.pan.x + 'px');
    this.viewport.style.setProperty('--grid-y', this.pan.y + 'px');
    this.viewport.style.backgroundSize = 22 * this.zoom + 'px ' + 22 * this.zoom + 'px';
    const out = document.querySelector('#network-zoom-value');
    if (out) out.value = Math.round(this.zoom * 100) + ' %';
    this.drawMinimap();
  }
  readableZoom() {
    const n = this.findNode([...this.selected][0]) || this.model.nodes[0];
    if (!n) {
      this.zoomAt(Math.max(0.85, this.zoom));
      return;
    }
    const r = this.viewport.getBoundingClientRect();
    this.zoom = Math.max(0.85, this.zoom);
    this.pan = { x: r.width / 2 - (n.x + 81) * this.zoom, y: r.height / 2 - (n.y + 39) * this.zoom };
    this.applyTransform();
    this.hint('Читаемый масштаб. Перемещайте поле, чтобы увидеть остальные блоки.');
  }
  zoomAt(value, cx, cy) {
    const old = this.zoom;
    this.zoom = Math.min(2.5, Math.max(0.25, value));
    const r = this.viewport.getBoundingClientRect();
    cx ??= r.left + r.width / 2;
    cy ??= r.top + r.height / 2;
    this.pan.x = cx - r.left - ((cx - r.left - this.pan.x) * this.zoom) / old;
    this.pan.y = cy - r.top - ((cy - r.top - this.pan.y) * this.zoom) / old;
    this.applyTransform();
  }
  fit() {
    const r = this.viewport.getBoundingClientRect();
    if (!r.width) return;
    if (!this.model.nodes.length) {
      this.zoom = 1;
      this.pan = { x: Math.max(30, r.width / 2 - 160), y: Math.max(30, r.height / 2 - 90) };
    } else {
      const b = this.bounds();
      this.zoom = Math.max(
        0.04,
        Math.min(1.25, Math.min((r.width - 36) / b.width, (r.height - 36) / b.height)),
      );
      this.pan = {
        x: r.width / 2 - (b.minX + b.width / 2) * this.zoom,
        y: r.height / 2 - (b.minY + b.height / 2) * this.zoom,
      };
    }
    this.applyTransform();
  }
  bounds() {
    if (!this.model.nodes.length) return { minX: 0, minY: 0, width: 400, height: 280 };
    const xs = this.model.nodes.map((n) => n.x),
      ys = this.model.nodes.map((n) => n.y),
      minX = Math.min(...xs) - 50,
      minY = Math.min(...ys) - 45,
      maxX = Math.max(...xs) + 212,
      maxY = Math.max(...this.model.nodes.map((n) => n.y + portHeight(this.ports.get(n.id)))) + 45;
    return { minX, minY, width: maxX - minX, height: maxY - minY };
  }
  edgePath(a, b, edge) {
    const out = this.ports.get(a.id).out,
      ins = this.ports.get(b.id).in;
    const oi = edge?.fromPort ?? slot(out, this.connectionPort),
      ii = edge?.toPort ?? slot(ins, this.targetPort),
      start = portY(oi, Math.max(oi + 1, out.length)),
      end = portY(ii, Math.max(ii + 1, ins.length));
    if (a.id === b.id)
      return `M${a.x + 162} ${a.y + 39} C${a.x + 250} ${a.y + 39} ${a.x + 250} ${a.y + 155} ${a.x + 81} ${a.y + 155} S${a.x - 88} ${a.y + 39} ${a.x} ${a.y + 39}`;
    const x1 = a.x + 162,
      y1 = a.y + start,
      x2 = b.x,
      y2 = b.y + end,
      dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
    if (x2 < x1) {
      const y = Math.min(a.y, b.y) - 30;
      return `M${x1} ${y1} C${x1 + 38} ${y1} ${x1 + 38} ${y} ${x1} ${y} H${x2} C${x2 - 38} ${y} ${x2 - 38} ${y2} ${x2} ${y2}`;
    }
    return `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
  }
  updatePreviewEdge(from, cx, cy, target = null) {
    const n = this.findNode(from);
    if (!n) return;
    const to = target && this.findNode(target);
    if (to) {
      this.previewEl.setAttribute('d', this.edgePath(n, to));
      return;
    }
    const b = this.toWorld(cx, cy),
      x = n.x + 162,
      y =
        n.y +
        portY(this.connectionPort, Math.max(this.connectionPort + 1, this.ports.get(n.id).out.length)),
      dx = Math.max(45, Math.abs(b.x - x) * 0.45);
    this.previewEl.setAttribute('d', `M${x} ${y} C${x + dx} ${y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`);
  }
  drawEdges() {
    this.edgesEl.replaceChildren();
    for (const edge of this.model.edges) {
      const from = this.findNode(edge.from),
        to = this.findNode(edge.to);
      if (!from || !to) continue;
      const d = this.edgePath(from, to, edge),
        path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'graph-edge' + (this.selectedEdge === edge.id ? ' selected' : ''));
      path.dataset.id = edge.id;
      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      hit.setAttribute('d', d);
      hit.setAttribute('class', 'graph-edge-hit');
      hit.dataset.id = edge.id;
      hit.setAttribute('role', 'button');
      hit.setAttribute('tabindex', '0');
      hit.setAttribute('aria-label', 'Связь: ' + from.label + ' → ' + to.label);
      hit.setAttribute('aria-pressed', String(this.selectedEdge === edge.id));
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectEdge(edge.id);
      });
      hit.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          this.selectEdge(edge.id);
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          this.selectEdge(edge.id);
          this.deleteSelected();
        }
      });
      this.edgesEl.append(path, hit);
    }
  }
  drawGroups() {
    this.groupsEl.replaceChildren();
    const groups = new Map();
    for (const n of this.model.nodes) {
      if (!n.group) continue;
      const arr = groups.get(n.group) || [];
      arr.push(n);
      groups.set(n.group, arr);
    }
    for (const nodes of groups.values()) {
      if (nodes.length < 2) continue;
      const minX = Math.min(...nodes.map((n) => n.x)) - 15,
        minY = Math.min(...nodes.map((n) => n.y)) - 25,
        maxX = Math.max(...nodes.map((n) => n.x)) + 177,
        maxY = Math.max(...nodes.map((n) => n.y)) + 95,
        el = document.createElement('div');
      el.className = 'graph-group';
      Object.assign(el.style, {
        left: minX + 'px',
        top: minY + 'px',
        width: maxX - minX + 'px',
        height: maxY - minY + 'px',
      });
      const label = document.createElement('span');
      label.textContent = 'Группа';
      el.append(label);
      this.groupsEl.append(el);
    }
  }
  drawMinimap() {
    if (!this.minimap) return;
    const ctx = this.minimap.getContext('2d'),
      w = this.minimap.width,
      h = this.minimap.height,
      b = this.bounds(),
      scale = Math.min(w / b.width, h / b.height),
      ox = (w - b.width * scale) / 2,
      oy = (h - b.height * scale) / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = getComputedStyle(this.root).getPropertyValue('--line');
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = getComputedStyle(this.root).getPropertyValue('--accent');
    for (const n of this.model.nodes)
      ctx.fillRect(
        ox + (n.x - b.minX) * scale,
        oy + (n.y - b.minY) * scale,
        Math.max(3, 162 * scale),
        Math.max(3, 78 * scale),
      );
    const r = this.viewport.getBoundingClientRect(),
      wx = -this.pan.x / this.zoom,
      wy = -this.pan.y / this.zoom;
    ctx.strokeStyle = getComputedStyle(this.root).getPropertyValue('--ice');
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      ox + (wx - b.minX) * scale,
      oy + (wy - b.minY) * scale,
      (r.width / this.zoom) * scale,
      (r.height / this.zoom) * scale,
    );
  }
  render() {
    this.ports = layoutPorts(this.model);
    // Edge order is significant for legacy routing rules. Only reorder within each origin.
    const order = new Map();
    for (const e of this.model.edges) {
      if (!order.has(e.from)) order.set(e.from, this.ports.get(e.from).out.filter(Boolean).values());
    }
    this.model.edges = this.model.edges.map((e) => order.get(e.from).next().value);
    this.nodesEl.replaceChildren();
    for (const n of this.model.nodes) {
      const el = document.createElement('div');
      el.className = 'graph-node' + (this.selected.has(n.id) ? ' selected' : '');
      el.dataset.id = n.id;
      el.dataset.type = n.type;
      el.dataset.hint = BLOCK_GUIDE[n.type]?.purpose || CATALOG[n.type][1];
      if (n.type === 'source' && Number(n.params?.initialJobs) > 0) el.dataset.closedSource = 'true';
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.setAttribute('aria-label', `${n.label}, ${CATALOG[n.type][0]}`);
      const header = document.createElement('div');
      header.className = 'graph-node-header';
      const ico = document.createElement('span');
      ico.className = 'library-icon';
      ico.innerHTML = icon(n.type);
      const title = document.createElement('span');
      title.className = 'graph-node-title';
      title.textContent = n.label;
      header.append(ico, title);
      const type = document.createElement('span');
      type.className = 'graph-node-type';
      type.textContent =
        n.type === 'pool'
          ? Number(n.params?.servers ?? 2) + ' каналов · общий буфер'
          : n.type === 'server'
            ? '1 канал · μ ' + String(n.params?.rate ?? 1)
            : CATALOG[n.type][1];
      el.append(header, type);
      if (n.type === 'feedback') type.textContent = 'p = ' + (n.params.probability ?? 0.2);
      const layout = this.ports.get(n.id);
      el.classList.toggle('has-many-in', layout.in.length > 1);
      el.classList.toggle('has-many-out', layout.out.length > 1);
      el.style.height = portHeight(layout) + 'px';
      for (const kind of ['in', 'out']) {
        if ((kind === 'in' && !this.acceptsInput(n)) || (kind === 'out' && n.type === 'sink')) continue;
        const list = layout[kind];
        for (let i = 0; i < list.length; i++) {
          const port = document.createElement('span'),
            isOut = kind === 'out',
            line = list[i],
            multi = list.length > 1;
          const role =
            n.type === 'feedback' && isOut
              ? i === 0
                ? 'Повтор'
                : 'Дальше'
              : (isOut ? 'Выход' : 'Вход') + ' ' + (i + 1);
          port.className = 'node-port ' + kind + (multi ? ' multi' : '') + (line ? ' linked' : '');
          port.dataset.port = i;
          port.style.top = portY(i, list.length) - 1 + 'px';
          port.style.setProperty('--slot-height', list.length > 3 ? '17px' : '23px');
          port.setAttribute('role', 'button');
          port.tabIndex = 0;
          port.title =
            role + (line ? ' · ' + this.findNode(isOut ? line.to : line.from)?.label : ' · свободен');
          port.setAttribute('aria-label', n.label + ' · ' + port.title);
          if (multi) {
            const tag = document.createElement('span');
            tag.className = 'port-tag';
            tag.textContent = n.type === 'feedback' && isOut ? role : String(i + 1);
            port.append(tag);
          }
          port.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (isOut) this.beginConnection(n.id, undefined, undefined, i);
              else if (this.connectionFrom) this.finishConnection(n.id, i);
            }
          });
          el.append(port);
        }
      }
      const pulse = document.createElement('span');
      pulse.className = 'node-pulse';
      el.append(pulse);
      const stats = document.createElement('div');
      stats.className = 'node-stats';
      el.append(stats);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (this.connectionFrom && this.connectionFrom !== n.id && this.acceptsInput(n)) {
            this.finishConnection(n.id);
            return;
          }
          if (this.linkMode && n.type !== 'sink') {
            this.beginConnection(n.id);
            return;
          }
          this.select(n.id, { toggle: e.ctrlKey || e.metaKey, add: e.shiftKey });
        }
      });
      this.nodesEl.append(el);
    }
    this.drawEdges();
    this.drawGroups();
    this.drawMinimap();
    this.updateSelection();
    this.root.querySelector('#graph-empty').hidden = this.model.nodes.length > 0;
    this.root.querySelector('#canvas-count').textContent =
      `${this.model.nodes.length} блоков · ${this.model.edges.length} связей`;
    const name = document.querySelector('#network-project-name');
    if (name && document.activeElement !== name) name.value = this.model.name;
    this.renderProperties();
  }
  renderProperties() {
    if (!this.propertyEl) return;
    if (this.deferInspector) {
      clearTimeout(this.inspectorTimer);
      this.inspectorTimer = setTimeout(() => this.renderProperties(), 0);
      return;
    }
    const key = this.selectedEdge ?? [...this.selected].join('|'),
      same = key === this.inspectorKey,
      active = document.activeElement,
      field = active?.closest('[data-field-label]')?.dataset.fieldLabel,
      opened = [...this.propertyEl.querySelectorAll('details')].map((d) => d.open),
      scroll = this.propertyEl.scrollTop;
    this.inspectorKey = key;
    this.buildProperties();
    if (same) {
      this.propertyEl.querySelectorAll('details').forEach((d, i) => (d.open = !!opened[i]));
      this.propertyEl.scrollTop = scroll;
      if (field) {
        const target = [...this.propertyEl.querySelectorAll('[data-field-label]')]
          .find((x) => x.dataset.fieldLabel === field)
          ?.querySelector('input,select,textarea');
        target?.focus({ preventScroll: true });
      }
    }
  }
  buildProperties() {
    if (!this.propertyEl) return;
    this.propertyEl.replaceChildren();
    const subtitle = document.querySelector('#property-subtitle');
    if (this.selectedEdge) {
      const e = this.model.edges.find((x) => x.id === this.selectedEdge);
      if (!e) return;
      subtitle.textContent = 'Направленная связь';
      const wrap = document.createElement('div');
      wrap.className = 'property-form';
      const title = document.createElement('strong');
      title.textContent =
        (this.findNode(e.from)?.label || e.from) + ' → ' + (this.findNode(e.to)?.label || e.to);
      wrap.append(
        title,
        this.field('Вес маршрута', e.weight ?? 1, 'number', (v) => {
          this.snapshot();
          e.weight = Number(v);
          this.emit();
        }),
      );
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'subtle-button';
      del.textContent = 'Удалить связь';
      del.onclick = () => this.deleteSelected();
      wrap.append(del);
      this.propertyEl.append(wrap);
      return;
    }
    if (this.selected.size !== 1) {
      subtitle.textContent = this.selected.size
        ? `Выбрано блоков: ${this.selected.size}`
        : 'Выберите элемент схемы';
      const p = document.createElement('div');
      p.className = 'inspector-empty';
      p.textContent = this.selected.size
        ? 'Перемещайте выбранные блоки вместе. Ctrl+G — группа, Delete — удалить.'
        : 'Параметры выбранного блока появятся здесь.';
      this.propertyEl.append(p);
      return;
    }
    const n = this.findNode([...this.selected][0]);
    if (!n) return;
    subtitle.textContent = n.id;
    const meta = CATALOG[n.type],
      form = document.createElement('div');
    form.className = 'property-form';
    const title = document.createElement('div');
    title.className = 'property-title';
    const ico = document.createElement('span');
    ico.className = 'library-icon';
    ico.innerHTML = icon(n.type);
    const strong = document.createElement('strong');
    strong.textContent = meta[0];
    title.append(ico, strong);
    form.append(title);
    const caption = document.createElement('p');
    caption.className = 'property-description';
    caption.textContent = meta[1];
    form.append(
      caption,
      this.field('Название блока', n.label, 'text', (v) =>
        this.updateNode(n.id, { label: String(v).slice(0, 80) }),
      ),
    );
    if (
      ['server', 'pool'].includes(n.type) &&
      ['exponential', 'deterministic'].includes(n.params.distribution?.type ?? 'exponential')
    ) {
      const d = n.params.distribution || {},
        time =
          d.type === 'deterministic'
            ? (d.value ?? d.mean ?? 1 / n.params.rate)
            : d.rate != null
              ? 1 / d.rate
              : (d.mean ?? 1 / (n.params.rate ?? 1));
      const control = this.field(
        'Время услуги t, ч на канал',
        Number(Number(time).toPrecision(10)),
        'number',
        (v) => {
          const t = Number(v);
          if (t > 0)
            this.updateNode(n.id, {
              params: {
                rate: 1 / t,
                distribution:
                  d.type === 'deterministic'
                    ? { type: 'deterministic', mean: t }
                    : { type: 'exponential', rate: 1 / t },
              },
            });
        },
        0.000001,
      );
      control.querySelector('input').required = true;
      control.querySelector('input').name = 'phaseTime';
      control.querySelector('input').max = '1000000';
      control.dataset.phaseTime = 'true';
      form.append(control);
    }
    if (n.type === 'server') {
      const one = document.createElement('p');
      one.className = 'inspector-empty channel-single-note';
      one.textContent =
        'Один блок = один канал. Добавляйте другие каналы отдельно и соединяйте с общей очередью.';
      form.append(one);
    }
    if (n.type === 'pool') {
      const split = document.createElement('button');
      split.type = 'button';
      split.className = 'subtle-button split-pool';
      split.textContent = 'Разделить на ' + Number(n.params?.servers ?? 2) + ' каналов';
      split.disabled = Number(n.params?.servers ?? 2) < 2;
      split.onclick = () => {
        try {
          const next = splitPool(this.model, n.id);
          this.snapshot();
          this.model = this.sanitize(next);
          this.selected.clear();
          this.selectedEdge = null;
          this.commit();
          this.fit();
          this.selectionChanged();
          this.hint('Пул разделён: общая очередь и отдельные каналы. Ctrl+Z — отменить.');
          this.message('Каналы разделены');
        } catch (e) {
          this.message(e.message, true);
          this.hint(e.message);
        }
      };
      form.append(split);
    }
    for (const [key, label, extra] of SPECS[n.type] || []) {
      if (key === 'preemptive' && n.params?.discipline !== 'priority') continue;
      if (key === 'preemptMode' && (n.params?.discipline !== 'priority' || !n.params?.preemptive))
        continue;
      const kind = Array.isArray(extra)
        ? 'select'
        : extra === 'boolean'
          ? 'checkbox'
          : typeof extra === 'number'
            ? 'number'
            : 'text';
      const control = this.field(
        label,
        n.params?.[key],
        kind,
        (v) =>
          this.updateNode(n.id, {
            params: {
              [key]:
                kind === 'number'
                  ? v === ''
                    ? ['capacity', 'queueCapacity', 'limit'].includes(key)
                      ? null
                      : undefined
                    : Number(v)
                  : v,
            },
          }),
        extra,
      );
      if (key === 'rate') {
        const input = control.querySelector('input');
        input.min = '0.000001';
        input.required = n.params?.rate != null;
      }
      if (key === 'initialJobs') {
        const input = control.querySelector('input');
        input.step = '1';
        input.max = '50000';
      }
      if (key === 'servers') {
        const input = control.querySelector('input');
        input.max = '100';
        input.step = '1';
        input.required = true;
        input.name = 'poolServers';
      }
      control.dataset.param = key;
      form.append(control);
    }
    if (['source', 'server', 'pool', 'delay'].includes(n.type)) {
      const raw = n.params?.distribution || { type: 'exponential' },
        dist = typeof raw === 'string' ? { type: raw } : raw;
      form.append(
        this.field(
          'Распределение',
          dist.type,
          'select',
          (v) => this.updateNode(n.id, { params: { distribution: this.defaultDistribution(v, n) } }),
          DIST.map((type, i) => [type, DIST_NAMES[i]]),
        ),
      );
      if (dist.type === 'erlang' && !(n.type === 'source' && n.params?.flow)) {
        const label =
          n.type === 'source'
            ? 'Форма Эрланга поступлений k'
            : n.type === 'delay'
              ? 'Форма Эрланга задержки k'
              : 'Форма Эрланга обслуживания k';
        const field = this.field(
          label,
          dist.shape ?? 2,
          'number',
          (v) => {
            const k = Number(v);
            if (!Number.isInteger(k) || k < 1 || k > 100) return;
            const next = { ...dist, shape: k };
            if (dist.rate != null) {
              const currentMean = (dist.shape ?? 2) / Number(dist.rate);
              next.rate = k / currentMean;
            }
            this.updateNode(n.id, { params: { distribution: next } });
          },
          1,
        );
        const input = field.querySelector('input');
        input.step = '1';
        input.max = '100';
        input.required = true;
        input.name = 'erlangShape';
        const help = document.createElement('small');
        help.textContent = 'Число фаз, средняя длительность сохраняется.';
        field.append(help);
        form.append(field);
      }
    }
    const timeField = form.querySelector('[data-phase-time]');
    if (timeField) form.querySelector('[data-field-label^=Интенсивность]')?.after(timeField);
    const secondary = [...form.querySelectorAll('[data-param]')].filter(
      (c) =>
        [
          'limit',
          'initialJobs',
          'className',
          'priority',
          'deadline',
          'patienceRate',
          'serviceTimeout',
          'errorProbability',
          'breakdownRate',
          'repairRate',
          'retrialRate',
          'blockingAfterService',
        ].includes(c.dataset.param) && ['source', 'queue', 'server', 'pool'].includes(n.type),
    );
    if (secondary.length) {
      const extra = document.createElement('details'),
        head = document.createElement('summary'),
        body = document.createElement('div');
      extra.className = 'extra-settings';
      head.textContent =
        n.type === 'source'
          ? 'Лимиты и свойства заявок'
          : n.type === 'queue'
            ? 'Уход из очереди'
            : 'Ограничения и отказы';
      body.className = 'property-form';
      body.append(...secondary);
      extra.append(head, body);
      form.append(extra);
    }
    const advanced = document.createElement('details');
    advanced.className = 'property-advanced';
    const summary = document.createElement('summary');
    summary.textContent = 'Дополнительные параметры JSON';
    const textarea = document.createElement('textarea');
    textarea.value = JSON.stringify(n.params, null, 2);
    textarea.setAttribute('aria-label', 'Параметры блока JSON');
    const error = document.createElement('span');
    error.className = 'property-error';
    error.setAttribute('role', 'alert');
    textarea.addEventListener('change', () => {
      try {
        const parsed = JSON.parse(textarea.value);
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
          throw Error('Ожидается объект JSON');
        this.snapshot();
        if (n.type === 'server' && Number(parsed.servers) > 1) {
          n.type = 'pool';
        }
        if (n.type === 'server') parsed.servers = 1;
        n.params = parsed;
        this.commit();
        this.selectionChanged();
      } catch (e) {
        error.textContent = e.message;
        textarea.setAttribute('aria-invalid', 'true');
      }
    });
    advanced.append(summary, textarea, error);
    form.append(advanced);
    const related = this.model.edges.filter((e) => e.from === n.id || e.to === n.id);
    if (related.length) {
      const connections = document.createElement('div');
      connections.className = 'node-connections';
      const heading = document.createElement('strong');
      heading.textContent = 'Связи блока';
      connections.append(heading);
      for (const edge of related) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'subtle-button node-connection';
        row.textContent =
          (this.findNode(edge.from)?.label || edge.from) +
          ' → ' +
          (this.findNode(edge.to)?.label || edge.to);
        row.addEventListener('click', () => this.selectEdge(edge.id));
        connections.append(row);
      }
      form.append(connections);
    }
    const actions = document.createElement('div');
    actions.className = 'property-actions';
    for (const [text, fn] of [
      [
        'Дублировать',
        () => {
          this.copySelected();
          this.paste();
        },
      ],
      ['Удалить', () => this.deleteSelected()],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'subtle-button';
      b.textContent = text;
      b.onclick = fn;
      actions.append(b);
    }
    form.append(actions);
    this.propertyEl.append(form);
  }
  defaultDistribution(type, node) {
    const mean =
      node.type === 'delay' ? Number(node.params?.duration) || 1 : 1 / (Number(node.params?.rate) || 1);
    const base = { type, mean };
    if (type === 'exponential') return { type, rate: 1 / mean };
    if (type === 'erlang') return { type, mean, shape: 2 };
    if (type === 'hyperexponential') return { type, rates: [0.5 / mean, 2 / mean] };
    if (type === 'empirical') return { type, values: [mean] };
    return base;
  }
  field(label, value, kind, onChange, extra) {
    const field = document.createElement('label');
    field.className = 'field';
    field.dataset.fieldLabel = label;
    const title = document.createElement('span');
    title.textContent = label;
    field.append(title);
    let c;
    if (kind === 'select') {
      c = document.createElement('select');
      for (const optionValue of extra || []) {
        const [v, text] = Array.isArray(optionValue)
          ? optionValue
          : [optionValue, optionValue.toUpperCase()];
        const o = document.createElement('option');
        o.value = v;
        o.textContent = text;
        c.append(o);
      }
      c.value = String(
        value ?? (kind === 'select' ? (Array.isArray(extra?.[0]) ? extra[0][0] : extra?.[0] || '') : ''),
      );
    } else {
      c = document.createElement('input');
      c.type = kind === 'checkbox' ? 'checkbox' : kind === 'number' ? 'number' : 'text';
      if (kind === 'checkbox') c.checked = Boolean(value);
      else c.value = String(value ?? '');
      if (kind === 'number') {
        c.step = 'any';
        if (typeof extra === 'number') c.min = String(extra);
        c.inputMode = 'decimal';
      } else c.maxLength = 80;
    }
    c.addEventListener('change', () => {
      if (c.type === 'number' && !c.reportValidity()) return;
      this.deferInspector = true;
      try {
        onChange(c.type === 'checkbox' ? c.checked : c.value);
      } finally {
        this.deferInspector = false;
      }
    });
    field.append(c);
    return field;
  }
  setActiveStates(states) {
    const activeNode = states?.activeNode || states?.event?.nodeId || states?.event?.node;
    this.nodesEl.querySelectorAll('.graph-node').forEach((el) => {
      const s = states?.[el.dataset.id],
        highlight = el.dataset.id === activeNode;
      el.classList.toggle('running', highlight);
      const row = el.querySelector('.node-stats');
      if (row) {
        const q = Number(s?.queue || 0),
          b = Number(s?.busy || 0),
          o = Number(s?.orbit || 0);
        row.textContent = s ? `Очередь ${q} · занято ${b}${o ? ' · орбита ' + o : ''}` : '';
      }
      if (highlight && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.025)' }, { transform: 'scale(1)' }],
          { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)' },
        );
      }
    });
    this.edgesEl
      .querySelectorAll('.graph-edge')
      .forEach((el) => el.classList.toggle('activity', el.dataset.id === states?.activeEdge));
    if (states?.activeEdge && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const path = this.edgesEl.querySelector(`.graph-edge[data-id="${CSS.escape(states.activeEdge)}"]`);
      if (path) {
        this.edgesEl.querySelectorAll('.graph-packet').forEach((el) => el.remove());
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('r', '4');
        dot.setAttribute('class', 'graph-packet');
        this.edgesEl.append(dot);
        const length = path.getTotalLength(),
          start = performance.now(),
          duration = 420;
        const tick = (now) => {
          if (!dot.isConnected) return;
          const t = Math.min(1, (now - start) / duration),
            p = path.getPointAtLength(length * t);
          dot.setAttribute('cx', p.x);
          dot.setAttribute('cy', p.y);
          if (t < 1) requestAnimationFrame(tick);
          else dot.remove();
        };
        requestAnimationFrame(tick);
      }
    }
  }
  exportSVG() {
    const b = this.bounds(),
      pad = 25,
      w = Math.ceil(b.width + 2 * pad),
      h = Math.ceil(b.height + 2 * pad),
      ox = pad - b.minX,
      oy = pad - b.minY,
      dark = document.documentElement.dataset.theme !== 'light',
      bg = dark ? '#101113' : '#eeeff1',
      surface = dark ? '#181a1e' : '#fafafa',
      ink = dark ? '#f1f2f5' : '#22242a',
      muted = dark ? '#aeb1b9' : '#595c66',
      line = dark ? '#34373f' : '#c8cbd3';
    const edges = this.model.edges
        .map((e) => {
          const a = this.findNode(e.from),
            c = this.findNode(e.to);
          if (!a || !c) return '';
          return `<path d="${this.edgePath({ ...a, x: a.x + ox, y: a.y + oy }, { ...c, x: c.x + ox, y: c.y + oy }, e)}" fill="none" stroke="#83b5e5" stroke-width="2" marker-end="url(#arrow)"/>`;
        })
        .join(''),
      nodes = this.model.nodes
        .map((n) => {
          const x = n.x + ox,
            y = n.y + oy;
          return `<g><rect x="${x}" y="${y}" width="162" height="${portHeight(this.ports.get(n.id))}" rx="15" fill="${surface}" stroke="${line}"/><circle cx="${x + 20}" cy="${y + 24}" r="10" fill="#a898ed" opacity=".25"/><text x="${x + 38}" y="${y + 28}" fill="${ink}" font-size="12" font-family="Onest,Arial,sans-serif">${esc(n.label)}</text><text x="${x + 12}" y="${y + 56}" fill="${muted}" font-size="10" font-family="Onest,Arial,sans-serif">${esc(CATALOG[n.type][1])}</text></g>`;
        })
        .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="#83b5e5" stroke-width="1.6"/></marker></defs><rect width="100%" height="100%" fill="${bg}"/>${edges}${nodes}</svg>`;
  }
  async exportPNG() {
    const blob = new Blob([this.exportSVG()], { type: 'image/svg+xml' }),
      url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(img.naturalWidth * 2, 4000);
      canvas.height = Math.min(img.naturalHeight * 2, 4000);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => {
        if (b) this.download('tmo-diagram.png', b, 'image/png');
      }, 'image/png');
    } catch (e) {
      this.message('Не удалось создать PNG: ' + e.message, true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type }),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  message(v, error = false) {
    const status = document.querySelector('#network-status');
    if (status) {
      status.textContent = v;
      status.dataset.state = error ? 'error' : 'info';
    }
  }
  destroy() {
    for (const [el, event, handler, opts] of this.listeners)
      el.removeEventListener(event, handler, opts);
    this.listeners = [];
  }
}
