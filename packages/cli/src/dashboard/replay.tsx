import React, { useEffect, useMemo, useState } from "react";
import { Box, Text, useInput } from "ink";
import { Dashboard, type DashboardProps } from "./Dashboard.js";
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

export function ReplayDashboard(props: DashboardProps & { speed: number }) {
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
  if (process.stdin.isTTY) {
    // The parent dashboard retains its normal controls.
  }
  return <Box flexDirection="column">
    <ReplayControls onToggle={() => {
      if (elapsed >= duration) { setElapsed(0); setPlaying(true); }
      else setPlaying(v => !v);
    }} onSpeed={factor => setSpeed(s => Math.min(64, Math.max(0.25, s * factor)))} />
    <Text color="cyan">replay {elapsed >= duration ? "finished" : playing ? "playing" : "paused"} · {speed}× · space pause/restart · -/+ speed</Text>
    <Dashboard {...props} entries={ordered.slice(0, replayCount(ordered, elapsed))} />
  </Box>;
}

function ReplayControls({ onToggle, onSpeed }: { onToggle: () => void; onSpeed: (factor: number) => void }) {
  useInput(input => {
    if (input === " ") onToggle();
    if (input === "+" || input === "=") onSpeed(2);
    if (input === "-") onSpeed(0.5);
  }, { isActive: Boolean(process.stdin.isTTY) });
  return null;
}
