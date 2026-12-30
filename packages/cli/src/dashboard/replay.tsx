import React, { useEffect, useMemo, useState } from "react";
import { Box, Text } from "ink";
import { Dashboard, type DashboardProps } from "./Dashboard.js";
import { annotationTrack, type Annotation } from "../annotations.js";
import type { LogEntry } from "../types.js";

/** Timestamped entries are played in chronological order. Untimed entries follow them. */
export function orderReplay(entries: LogEntry[]): LogEntry[] {
  return [...entries].sort((a, b) =>
    (a.timestamp?.getTime() ?? Infinity) - (b.timestamp?.getTime() ?? Infinity) || 0);
}

export function replayCount(entries: LogEntry[], elapsed: number): number {
  const start = entries.find(e => e.timestamp)?.timestamp?.getTime();
  if (start === undefined) return elapsed >= 0 ? entries.length : 0;
  let count = 0;
  for (const entry of entries) {
    if (!entry.timestamp || entry.timestamp.getTime() - start > elapsed) break;
    count++;
  }
  return count === entries.filter(e => e.timestamp).length && elapsed >= (entries.filter(e => e.timestamp).at(-1)?.timestamp?.getTime() ?? start) - start ? entries.length : count;
}

export function ReplayDashboard(props: DashboardProps & { speed: number; annotations?: Annotation[] }) {
  const ordered = useMemo(() => orderReplay(props.entries), [props.entries]);
  const timed = ordered.filter(e => e.timestamp);
  const duration = Math.max(0, (timed.at(-1)?.timestamp?.getTime() ?? 0) - (timed[0]?.timestamp?.getTime() ?? 0));
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(props.speed);
  useEffect(() => {
    if (!playing || elapsed >= duration) return;
    const timer = setInterval(() => setElapsed(t => Math.min(duration, t + 100 * speed)), 100);
    return () => clearInterval(timer);
  }, [playing, speed, duration, elapsed >= duration]);
  const start = timed[0]?.timestamp?.getTime();
  const end = timed.at(-1)?.timestamp?.getTime();
  const marks = (props.annotations ?? []).filter(a => start !== undefined && end !== undefined && Date.parse(a.time) >= start && Date.parse(a.time) <= end);
  const visible = marks.filter(a => Date.parse(a.time) <= (start ?? 0) + elapsed);
  return <Box flexDirection="column">
    <Text color="cyan">replay {elapsed >= duration ? "finished" : playing ? "playing" : "paused"} · {speed}× · space pause/restart · -/+ speed</Text>
    {start !== undefined && end !== undefined && marks.length > 0 && <Box flexDirection="column">
      <Text color="yellow">{annotationTrack(start, end, elapsed, marks)} ◆ event · ● playback</Text>
      {visible.slice(-3).map(a => <Text key={a.id} color="yellow">{a.time} {a.label}</Text>)}
    </Box>}
    <Dashboard {...props} entries={ordered.slice(0, replayCount(ordered, elapsed))} replayControls={{ onToggle: () => {
      if (elapsed >= duration) { setElapsed(0); setPlaying(true); }
      else setPlaying(v => !v);
    }, onSpeed: factor => setSpeed(s => Math.min(64, Math.max(0.25, s * factor))) }} />
  </Box>;
}
