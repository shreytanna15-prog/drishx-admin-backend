/** Pure list reorder helper for SKU-group member sortOrder (I-30). */
export function moveMember<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const to = index + direction;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) {
    return list;
  }
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}
