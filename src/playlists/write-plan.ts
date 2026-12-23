export type WriteStep =
  | { kind: 'remove'; keys: string[] }
  | { kind: 'move'; from: number; count: number; to: number }
  | { kind: 'insert'; keys: string[]; at: number }
  | { kind: 'append'; keys: string[] }
  | { kind: 'rewrite'; keys: string[] };
export type WritePlan = {
  mode: 'none' | 'append' | 'incremental' | 'rewrite';
  steps: WriteStep[];
  requests: number;
  /** Kept entries that lose their "date added" because they have to be added again. */
  datesLost: number;
};

const CHUNK = 100;
/** More single moves than this take longer than rewriting the whole list. */
const MAX_MOVES = 40;
const isFixed = (key: string) => key.startsWith('fixed:');
const countOf = (keys: string[]) => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

export class WritePlanError extends Error {
  readonly code = 'playlist_contains_unsupported_items';
}

/**
 * The cheapest way from one order to another. Entries that stay are moved, not re-added,
 * so their dates survive. Removing works by track, so a track with duplicates that loses
 * only one copy is removed completely and the remaining copies are put back.
 */
export function planWrite(before: string[], after: string[], positional: boolean): WritePlan {
  if (before.length === after.length && before.every((key, index) => key === after[index]))
    return { mode: 'none', steps: [], requests: 0, datesLost: 0 };
  const had = countOf(before);
  const wants = countOf(after);
  if (
    [...new Set([...before, ...after])].some(
      (key) => isFixed(key) && had.get(key) !== wants.get(key),
    )
  )
    throw new WritePlanError(
      'Local files, episodes and removed tracks cannot be added or removed.',
    );
  const appended = before.every((key, index) => after[index] === key);
  if (appended) {
    const keys = after.slice(before.length);
    return {
      mode: 'append',
      steps: [{ kind: 'append', keys }],
      requests: Math.ceil(keys.length / CHUNK),
      datesLost: 0,
    };
  }
  const fixed = before.some(isFixed);
  const rewrite: WritePlan = {
    mode: 'rewrite',
    steps: [{ kind: 'rewrite', keys: after }],
    requests: Math.max(1, Math.ceil(after.length / CHUNK)),
    datesLost: [...wants].reduce((sum, [key, n]) => sum + Math.min(n, had.get(key) ?? 0), 0),
  };
  if (!positional) {
    if (fixed) throw new WritePlanError('This playlist has entries that cannot be written back.');
    return rewrite;
  }

  const removed = [...had].filter(([key, n]) => (wants.get(key) ?? 0) < n).map(([key]) => key);
  const gone = new Set(removed);
  const list = before.filter((key) => !gone.has(key));
  const available = countOf(list);
  const kept = after.map((key) => {
    const left = available.get(key) ?? 0;
    if (left) available.set(key, left - 1);
    return left > 0;
  });
  const order = after.filter((_, index) => kept[index]);
  if (!order.length && !fixed) return rewrite;

  const steps: WriteStep[] = [];
  for (let i = 0; i < removed.length; i += CHUNK)
    steps.push({ kind: 'remove', keys: removed.slice(i, i + CHUNK) });
  let moves = 0;
  for (let i = 0; i < order.length; i++) {
    if (list[i] === order[i]) continue;
    const from = list.indexOf(order[i]!, i + 1);
    let count = 1;
    while (count < CHUNK && from + count < list.length && list[from + count] === order[i + count])
      count++;
    list.splice(i, 0, ...list.splice(from, count));
    steps.push({ kind: 'move', from, count, to: i });
    moves++;
  }
  if (moves > MAX_MOVES && !fixed) return rewrite;
  for (let i = 0; i < after.length; i++) {
    if (kept[i]) continue;
    const at = i;
    const keys: string[] = [];
    while (i < after.length && !kept[i] && keys.length < CHUNK) keys.push(after[i++]!);
    i--;
    steps.push({ kind: 'insert', keys, at });
  }
  return {
    mode: 'incremental',
    steps,
    requests: steps.length,
    datesLost: removed.reduce((sum, key) => sum + (wants.get(key) ?? 0), 0),
  };
}
