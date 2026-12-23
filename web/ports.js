// Port identities survive deletion, copying and JSON round trips. Older graphs use edge order.
export function layoutPorts(model) {
  const ports = new Map(model.nodes.map((n) => [n.id, { in: [], out: [] }]));
  for (const e of model.edges)
    for (const [side, key] of [
      ['out', 'from'],
      ['in', 'to'],
    ]) {
      const list = ports.get(e[key])[side],
        field = key + 'Port';
      let i = e[field];
      if (!Number.isInteger(i) || i < 0 || i >= 500 || list[i]) {
        i = 0;
        while (list[i]) i++;
      }
      list[i] = e;
      e[field] = i;
    }
  for (const n of model.nodes) {
    const p = ports.get(n.id);
    for (const side of ['in', 'out']) {
      const list = p[side],
        multi =
          side === 'in'
            ? ['join', 'queue', 'sink', 'batch'].includes(n.type)
            : ['fork', 'router', 'feedback', 'custom', 'queue'].includes(n.type);
      const count = multi
        ? Math.max(2, n.type === 'join' ? Math.min(16, Number(n.params?.expected) || 2) : 2)
        : 1;
      list.length = Math.max(list.length, Math.floor(count));
      if (multi && n.type !== 'feedback' && list.length < 500 && Array.from(list).every(Boolean))
        list.length++;
    }
  }
  return ports;
}
export function portY(index, count) {
  return count <= 1 ? 39 : 14 + index * (Math.max(50, (count - 1) * 18) / (count - 1));
}
export function portHeight(p) {
  return Math.max(78, 28 + 18 * (Math.max(p.in.length, p.out.length) - 1));
}
export function slot(list, preferred) {
  if (Number.isInteger(preferred) && preferred >= 0 && preferred < list.length && !list[preferred])
    return preferred;
  const empty = list.findIndex((e) => !e);
  return empty < 0 ? list.length : empty;
}
