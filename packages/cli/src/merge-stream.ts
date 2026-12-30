import { expandPaths, excludePaths } from "./reader.js";
import { streamEntries } from "./stream.js";
import type { LogEntry } from "./types.js";

interface Head { entry: LogEntry; sourceIndex: number }
const compare = (a: Head, b: Head) =>
  (a.entry.timestamp?.getTime() ?? Infinity) - (b.entry.timestamp?.getTime() ?? Infinity) ||
  a.sourceIndex - b.sourceIndex;

/** Merge individually sorted sources with one buffered entry per source. */
export async function* mergeTimeline(paths: string[], options: {
  exclude?: string[]; formatTemplate?: string; matches?: (entry: LogEntry) => boolean;
} = {}): AsyncGenerator<LogEntry> {
  const expanded: string[] = [];
  for (const path of paths) expanded.push(...await expandPaths(path));
  const selected = excludePaths(expanded, options.exclude);
  if (selected.filter(p => p === "-").length > 1) throw new Error("stdin may only be read once");
  if (selected.length > 256) throw new Error("streaming timeline supports up to 256 sources");
  const iterators = selected.map(path => streamEntries([path], { formatTemplate: options.formatTemplate })[Symbol.asyncIterator]());
  const previous: Array<number | undefined> = [];
  const heap: Head[] = [];
  const push = (head: Head) => {
    heap.push(head);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (compare(heap[parent]!, head) <= 0) break;
      heap[i] = heap[parent]!; i = parent;
    }
    heap[i] = head;
  };
  const pop = (): Head => {
    const first = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && compare(heap[child + 1]!, heap[child]!) < 0) child++;
        if (compare(last, heap[child]!) <= 0) break;
        heap[i] = heap[child]!; i = child;
      }
      heap[i] = last;
    }
    return first;
  };
  const advance = async (sourceIndex: number) => {
    const next = await iterators[sourceIndex]!.next();
    if (next.done) return;
    const time = next.value.timestamp?.getTime() ?? Infinity;
    if (previous[sourceIndex] !== undefined && time < previous[sourceIndex]!)
      throw new Error(`source is not in timestamp order: ${selected[sourceIndex]}`);
    previous[sourceIndex] = time;
    push({ entry: next.value, sourceIndex });
  };
  try {
    for (let i = 0; i < iterators.length; i++) await advance(i);
    while (heap.length) {
      const head = pop();
      if (!options.matches || options.matches(head.entry)) yield head.entry;
      await advance(head.sourceIndex);
    }
  } finally {
    await Promise.all(iterators.map(iterator => iterator.return?.(undefined)));
  }
}
