/** Keep the newest `limit` entries while preserving their order. */
export function retainRecent<T>(entries: T[], limit: number): T[] {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("entry retention limit must be a positive integer");
  return entries.length > limit ? entries.slice(entries.length - limit) : entries;
}
