let displayZone: string | undefined;

export function setDisplayTimeZone(zone?: string): void {
  if (zone) {
    try { new Intl.DateTimeFormat("en-GB", { timeZone: zone }); }
    catch { throw new Error(`Unknown timezone "${zone}". Use IANA names like UTC, America/New_York.`); }
  }
  displayZone = zone;
}

export function getDisplayTimeZone(): string | undefined { return displayZone; }

/** Format human timestamps while leaving machine output in UTC. */
export function displayTimestamp(value: Date | string, zone = displayZone): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!zone) return date.toISOString().replace("T", " ").slice(0, 19);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(date).reduce<Record<string, string>>((out, part) => { out[part.type] = part.value; return out; }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function displayClock(value: Date | string): string { return displayTimestamp(value).slice(11, 19); }

/** Preserve ISO output by default in human reports that already use ISO timestamps. */
export function displayReportTime(value: string | null | undefined): string {
  if (!value) return "?";
  return displayZone ? `${displayTimestamp(value)} [${displayZone}]` : value;
}
