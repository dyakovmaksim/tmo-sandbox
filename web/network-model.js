/** Compile nested graph blocks to primitive topology; no dynamic execution. */
export function expandModel(model) {
  const base = structuredClone(model);
  let count = 0;
  function expand(nodes, edges, prefix = '', depth = 0) {
    if (depth > 4) throw Error('Вложенность подмоделей: не более 4 уровней.');
    const ids = new Map(),
      entries = new Map(),
      exits = new Map(),
      flat = [],
      links = [];
    for (const n of nodes) {
      if (++count > 500) throw Error('Слишком много вложенных блоков.');
      const id = prefix + n.id;
      if (id.length > 80) throw Error('Вложенные идентификаторы слишком длинные.');
      if (n.type !== 'submodel') {
        const c = { ...n, id, params: { ...n.params } };
        if (c.type === 'server' && Number(c.params.servers) > 1) c.type = 'pool';
        flat.push(c);
        ids.set(n.id, id);
        entries.set(n.id, id);
        exits.set(n.id, id);
        continue;
      }
      const nested = n.params?.model,
        entry = n.params?.entry ?? nested?.entry,
        exit = n.params?.exit ?? nested?.exit;
      if (!nested || !Array.isArray(nested.nodes) || !Array.isArray(nested.edges) || !entry || !exit)
        throw Error('Подмодель ' + n.label + ': нужны model.nodes, model.edges, entry, exit.');
      const sub = expand(nested.nodes, nested.edges, id + '/', depth + 1);
      if (!sub.entries.has(entry) || !sub.exits.has(exit))
        throw Error('Подмодель ' + n.label + ': некорректные вход и выход.');
      entries.set(n.id, sub.entries.get(entry));
      exits.set(n.id, sub.exits.get(exit));
      flat.push(...sub.nodes.map((x) => ({ ...x, label: n.label + ' / ' + x.label })));
      links.push(...sub.edges);
    }
    for (const node of flat) {
      if (node.id.startsWith(prefix) && !node.id.slice(prefix.length).includes('/')) {
        if (node.params.resourceId && ids.has(node.params.resourceId))
          node.params.resourceId = ids.get(node.params.resourceId);
        if (Array.isArray(node.params.rules))
          node.params.rules = node.params.rules.map((r) => ({ ...r, to: entries.get(r.to) ?? r.to }));
        if (Array.isArray(node.params.states))
          node.params.states = node.params.states.map((st) => ({
            ...st,
            transitions: (st.transitions || []).map((r) => ({
              ...r,
              routeTo: entries.get(r.routeTo) ?? r.routeTo,
            })),
          }));
      }
    }
    for (const e of edges) {
      if (!exits.has(e.from) || !entries.has(e.to))
        throw Error('Связь подмодели указывает на отсутствующий блок.');
      links.push({ ...e, id: prefix + e.id, from: exits.get(e.from), to: entries.get(e.to) });
    }
    return { nodes: flat, edges: links, entries, exits };
  }
  const x = expand(base.nodes, base.edges);
  return { ...base, nodes: x.nodes, edges: x.edges };
}
export function collapseSelected(model, selection) {
  const selected = new Set(selection),
    inside = model.nodes.filter((n) => selected.has(n.id));
  if (inside.length < 2) throw Error('Выберите минимум два связанных блока.');
  const innerEdges = model.edges.filter((e) => selected.has(e.from) && selected.has(e.to)),
    incoming = model.edges.filter((e) => !selected.has(e.from) && selected.has(e.to)),
    outgoing = model.edges.filter((e) => selected.has(e.from) && !selected.has(e.to));
  let ins = [...new Set(incoming.map((e) => e.to))],
    outs = [...new Set(outgoing.map((e) => e.from))];
  if (!ins.length) ins = inside.filter((n) => !innerEdges.some((e) => e.to === n.id)).map((n) => n.id);
  if (!outs.length)
    outs = inside.filter((n) => !innerEdges.some((e) => e.from === n.id)).map((n) => n.id);
  if (ins.length !== 1 || outs.length !== 1)
    throw Error('Составной блок должен иметь ровно один вход и один выход. Выберите связный участок.');
  const id = 'sub-' + crypto.randomUUID().slice(0, 8),
    x = Math.min(...inside.map((n) => n.x)),
    y = Math.min(...inside.map((n) => n.y)),
    nested = {
      version: 1,
      nodes: inside.map((n) => ({ ...n, x: n.x - x, y: n.y - y })),
      edges: innerEdges,
    };
  const node = {
    id,
    type: 'submodel',
    label: 'Составной блок',
    x,
    y,
    params: { model: nested, entry: ins[0], exit: outs[0] },
  };
  return {
    ...model,
    nodes: [...model.nodes.filter((n) => !selected.has(n.id)), node],
    edges: model.edges
      .filter((e) => !(selected.has(e.from) && selected.has(e.to)))
      .map((e) => ({
        ...e,
        from: selected.has(e.from) ? id : e.from,
        to: selected.has(e.to) ? id : e.to,
      })),
  };
}

/** Convert a homogeneous service pool into real single-channel nodes and one shared buffer.
 * We deliberately reject pooled scheduling policies that cannot be reproduced by independent nodes.
 */
export function splitPool(input, poolId) {
  const model = structuredClone(input),
    pool = model.nodes.find((n) => n.id === poolId);
  if (!pool || pool.type !== 'pool') throw Error('Выберите пул каналов.');
  const p = pool.params || {},
    count = Number(p.servers ?? 2);
  if (!Number.isInteger(count) || count < 2 || count > 100)
    throw Error('Для разделения нужно от 2 до 100 каналов.');
  const unsupported =
    p.adaptive ||
    p.schedule ||
    p.resourceId ||
    p.preemptive ||
    p.breakdownRate ||
    p.retrialRate ||
    p.errorProbability ||
    p.balkThreshold != null ||
    p.balkProbability ||
    p.discipline === 'sjf' ||
    p.discipline === 'srpt' ||
    p.discipline === 'ps';
  if (unsupported)
    throw Error(
      'Этот пул использует общую динамику каналов, ресурсы или специальную дисциплину. Разделение изменит модель; оставьте пул либо соберите отдельные каналы вручную.',
    );
  const incoming = model.edges.filter((e) => e.to === poolId),
    outgoing = model.edges.filter((e) => e.from === poolId);
  if (!incoming.length || !outgoing.length) throw Error('Сначала подключите вход и выход пула.');
  const predecessor =
    incoming.length === 1 && incoming[0].from !== poolId
      ? model.nodes.find((n) => n.id === incoming[0].from)
      : null;
  const transparentBuffer =
    predecessor?.params?.capacity == null &&
    (predecessor?.params?.discipline ?? 'fifo') === 'fifo' &&
    !(predecessor?.params?.patienceRate > 0) &&
    p.queueCapacity == null;
  const reuse =
    predecessor?.type === 'queue' &&
    (p.queueCapacity === 0 || transparentBuffer) &&
    model.edges.filter((e) => e.from === predecessor.id).length === 1;
  const queueId = reuse ? predecessor.id : poolId;
  if (reuse && !transparentBuffer && ((p.discipline ?? 'fifo') !== 'fifo' || (p.patienceRate ?? 0) > 0))
    throw Error('Дисциплина пула или уход из его очереди требуют отдельной настройки общей очереди.');
  const fresh = (prefix) => prefix + '-' + crypto.randomUUID().slice(0, 12),
    group = fresh('channels');
  const channels = Array.from({ length: count }, (_, i) => {
    const params = { ...p, servers: 1, queueCapacity: 0, discipline: 'fifo' };
    delete params.patienceRate;
    return {
      id: fresh('channel'),
      type: 'server',
      label: 'Канал ' + (i + 1),
      x: pool.x + 240,
      y: pool.y + i * 120 - (count - 1) * 60,
      params,
      group,
    };
  });
  const others = model.nodes.filter((n) => n.id !== poolId);
  if (reuse && transparentBuffer) {
    predecessor.params = {
      ...predecessor.params,
      capacity: null,
      discipline: p.discipline || 'fifo',
      patienceRate: p.patienceRate || 0,
    };
  }
  // Move nodes at the right of the former pool to keep the new bank legible.
  for (const n of others) if (n.x >= pool.x - 10) n.x += 240;
  const queue = reuse
    ? null
    : {
        id: poolId,
        type: 'queue',
        label: 'Общая очередь',
        x: pool.x,
        y: pool.y,
        params: {
          capacity: p.queueCapacity ?? null,
          discipline: p.discipline || 'fifo',
          patienceRate: p.patienceRate || 0,
        },
      };
  // Ensure the bank has no overlapping pre-existing nodes, including vertical branches.
  for (const n of channels) {
    let attempts = 0;
    while (
      others.some((o) => Math.abs(o.x - n.x) < 185 && Math.abs(o.y - n.y) < 112) &&
      attempts++ < 100
    )
      n.x += 220;
  }
  const edges = model.edges.filter((e) => e.from !== poolId && e.to !== poolId);
  if (!reuse)
    for (const e of incoming.filter((e) => e.from !== poolId)) edges.push({ ...e, to: queueId });
  for (const n of channels) {
    edges.push({ id: fresh('e'), from: queueId, to: n.id, weight: 1 });
    for (const e of outgoing)
      edges.push({ ...e, id: fresh('e'), from: n.id, to: e.to === poolId ? queueId : e.to });
  }
  const nodes = [...others, ...(queue ? [queue] : []), ...channels];
  if (nodes.length > 200 || edges.length > 500)
    throw Error('После разделения превышен лимит блоков или связей. Уменьшите число каналов.');
  return { ...model, nodes, edges };
}
