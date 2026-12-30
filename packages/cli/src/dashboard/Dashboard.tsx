import { Box, Text, useInput, useStdin, type Key } from "ink";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { LogEntry, LogLevel } from "../types.js";
import { groupEntries, type LogGroup } from "../grouping/index.js";
import { sparkline } from "./sparkline.js";
import { bucketCounts } from "./series.js";
import { filterEntries, highlightMatches, nextMatchIndex } from "./entries.js";
import { ALERT_THRESHOLDS, recentErrorCount } from "./alerts.js";
import { parseSgrMouse, type MouseEvent } from "./mouse.js";
import type { DashboardTheme } from "./themes.js";
import { levelIcon, symbol } from "../symbols.js";
import { bannerLines } from "./banner.js";
import { fieldValues, matchesField, type FieldValue } from "./fields.js";
import type { DashboardPanel } from "./layout.js";
import { serviceSummaries } from "../analysis/performance.js";
import type { AlertResult } from "../analysis/alert-rules.js";
import { DEFAULT_BOOKMARKS_FILE, readBookmarks, sameBookmarkedEntry, toggleBookmark, type Bookmark } from "../bookmarks.js";
import { compileQuery } from "../query.js";
import { completeQuery } from "./query-completion.js";
import { displayTimestamp } from "../time-display.js";

export interface DashboardProps {
  file: string;
  entries: LogEntry[];
  /** Filters to display as active (informational). */
  activeFilters: string[];
  theme?: DashboardTheme;
  icons?: boolean;
  panels?: DashboardPanel[];
  banner?: boolean;
  alertResults?: AlertResult[];
  replayControls?: { onToggle: () => void; onSpeed: (factor: number) => void };
  bookmarksFile?: string;
}

function StatBox({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <Box borderStyle="round" borderColor={color} paddingX={2}>
      <Text>
        <Text color={color} bold>
          {String(value).padStart(6)}
        </Text>{" "}
        <Text dimColor>{label}</Text>
      </Text>
    </Box>
  );
}

/**
 * Isolates Ink's raw-mode keyboard handling so the dashboard can also render
 * in non-TTY contexts (pipes/CI) without crashing.
 */
function KeyboardControls({ onKey }: { onKey: (input: string, key: Key) => void }): null {
  useInput((input, key) => onKey(input, key));
  return null;
}

function MouseControls({ onMouse }: { onMouse: (event: MouseEvent) => void }): null {
  const { stdin } = useStdin();
  useEffect(() => {
    if (!stdin.isTTY) return;
    process.stdout.write("\x1b[?1000h\x1b[?1006h");
    const onData = (chunk: Buffer | string) => {
      const event = parseSgrMouse(String(chunk));
      if (event) onMouse(event);
    };
    stdin.on("data", onData);
    return () => {
      stdin.off("data", onData);
      process.stdout.write("\x1b[?1000l\x1b[?1006l");
    };
  }, [stdin, onMouse]);
  return null;
}

/**
 * Full-screen live dashboard: totals, error-rate sparkline, and the top
 * message groups. ↑/↓ select a group, enter expands its line numbers,
 * q/ctrl+c quits.
 */
export function Dashboard({ file, entries, activeFilters, theme, icons, panels = ["stats", "rate", "services", "alerts", "groups", "entries"], banner = false, alertResults = [], replayControls, bookmarksFile = DEFAULT_BOOKMARKS_FILE }: DashboardProps): React.ReactElement {
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [entryCursor, setEntryCursor] = useState(0);
  const [alertIndex, setAlertIndex] = useState(0);
  const [fieldMenu, setFieldMenu] = useState(false);
  const [fieldCursor, setFieldCursor] = useState(0);
  const [field, setField] = useState<FieldValue | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const bookmarkBusy = useRef(false);
  const [notice, setNotice] = useState("");
  const [editingWhere, setEditingWhere] = useState(false);
  const [whereDraft, setWhereDraft] = useState("");
  const [where, setWhere] = useState("");
  const fields = useMemo(() => fieldValues(entries), [entries]);
  const suggestions = useMemo(() => completeQuery(whereDraft, fields), [whereDraft, fields]);
  useEffect(() => {
    let active = true;
    readBookmarks(bookmarksFile, true).then(items => { if (active) setBookmarks(items); })
      .catch(error => { if (active) setNotice(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; };
  }, [bookmarksFile]);
  const whereFilter = useMemo(() => where ? compileQuery(where) : () => true, [where]);

  const stats = useMemo(() => {
    const levels = { ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0, UNKNOWN: 0 };
    let firstTs: number | null = null;
    let lastTs: number | null = null;
    for (const e of entries) {
      levels[e.level] = (levels[e.level] ?? 0) + 1;
      const t = e.timestamp?.getTime() ?? null;
      if (t !== null) {
        if (firstTs === null || t < firstTs) firstTs = t;
        if (lastTs === null || t > lastTs) lastTs = t;
      }
    }
    return { levels, firstTs, lastTs };
  }, [entries]);

  const groups = useMemo(() => groupEntries(entries), [entries]);
  const services = useMemo(() => serviceSummaries(entries).slice(0, 8), [entries]);
  const visibleEntries = useMemo(() => filterEntries(entries.filter(e => whereFilter(e) && (!field || matchesField(e, field))), query), [entries, query, field, whereFilter]);
  const recentErrors = recentErrorCount(entries, Date.now());

  // Per-level series sharing one time axis.
  const series = useMemo(() => {
    if (stats.firstTs === null || stats.lastTs === null) return null;
    const width = 40;
    const span = Math.max(1, stats.lastTs - stats.firstTs);
    const inRange = entries.filter((e) => e.timestamp);
    const build = (level: LogLevel) =>
      sparkline(
        bucketCounts(
          inRange.filter((e) => e.level === level).map((e) => e.timestamp!.getTime()),
          stats.firstTs!,
          stats.lastTs!,
          width,
        ),
        width,
      );
    return { errors: build("ERROR"), warnings: build("WARN"), info: build("INFO") };
  }, [entries, stats]);

  const handleKey = (input: string, key: Key) => {
    if (editingWhere) {
      if (key.escape) { setEditingWhere(false); setNotice(""); return; }
      if (key.tab && suggestions[0] !== undefined) { setWhereDraft(suggestions[0]); return; }
      if (key.return) {
        try {
          if (whereDraft.trim()) compileQuery(whereDraft);
          setWhere(whereDraft.trim()); setEditingWhere(false); setEntryCursor(0); setNotice("");
        } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
        return;
      }
      if (key.backspace || key.delete) setWhereDraft(s => s.slice(0, -1));
      else if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow)
        setWhereDraft(s => s + input.replace(/[\x00-\x1f\x7f]/g, ""));
      return;
    }
    if (fieldMenu) {
      if (key.escape) { setFieldMenu(false); return; }
      if (key.upArrow) setFieldCursor(i => Math.max(0, i - 1));
      if (key.downArrow) setFieldCursor(i => Math.min(Math.max(0, fields.length - 1), i + 1));
      if (key.return && fields[fieldCursor]) {
        setField(fields[fieldCursor]!); setFieldMenu(false); setBrowser(true); setEntryCursor(0);
      }
      if (input === "c") { setField(null); setFieldMenu(false); }
      return;
    }
    if (searching) {
      if (key.escape) { setSearching(false); setQuery(""); setEntryCursor(0); return; }
      if (key.return) { setSearching(false); return; }
      if (key.backspace || key.delete) { setQuery((q) => q.slice(0, -1)); setEntryCursor(0); return; }
      if (input && !key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow) {
        setQuery((q) => q + input.replace(/[\x00-\x1f\x7f]/g, "")); setEntryCursor(0);
      }
      return;
    }
    if (replayControls) {
      if (input === " ") { replayControls.onToggle(); return; }
      if (input === "+" || input === "=") { replayControls.onSpeed(2); return; }
      if (input === "-") { replayControls.onSpeed(0.5); return; }
    }
    if (input === "q" || key.escape) process.exit(0);
    if (input === "f") { setFieldCursor(0); setFieldMenu(true); return; }
    if (input === "e") { setBrowser((v) => !v); setEntryCursor(0); return; }
    if (input === "a") { setAlertIndex((i) => (i + 1) % ALERT_THRESHOLDS.length); return; }
    if (input === "/") { setBrowser(true); setSearching(true); return; }
    if (input === ":") { setWhereDraft(where); setEditingWhere(true); setNotice(""); setBrowser(true); return; }
    if (browser) {
      if (input === "b" && visibleEntries[entryCursor] && !bookmarkBusy.current) {
        bookmarkBusy.current = true;
        toggleBookmark(bookmarksFile, visibleEntries[entryCursor]!).then(items => {
          setBookmarks(items); setNotice("bookmark updated");
        }).catch(error => setNotice(error instanceof Error ? error.message : String(error)))
          .finally(() => { bookmarkBusy.current = false; });
        return;
      }
      if (query.trim() && (input === "n" || input === "N")) {
        setEntryCursor(i => nextMatchIndex(i, visibleEntries.length, input === "N")); return;
      }
      if (key.upArrow) setEntryCursor((i) => Math.max(0, i - 1));
      if (key.downArrow) setEntryCursor((i) => Math.min(Math.max(0, visibleEntries.length - 1), i + 1));
      return;
    }
    if (key.upArrow) setSelected((s) => Math.max(0, s - 1));
    if (key.downArrow) setSelected((s) => Math.min(Math.max(0, groups.length - 1), s + 1));
    if (key.return) setExpanded((v) => !v);
  };

  const handleMouse = (event: MouseEvent) => {
    if (event.button === "wheel-up") setEntryCursor((i) => Math.max(0, i - 1));
    if (event.button === "wheel-down") setEntryCursor((i) => Math.min(Math.max(0, visibleEntries.length - 1), i + 1));
    if (event.button === "left" && !event.release && event.row >= 13 && event.row < 23) {
      setSelected(Math.min(groups.length - 1, event.row - 13));
      setExpanded(true);
    }
  };

  const selectedGroup: LogGroup | null = groups[selected] ?? null;

  return (
    <Box flexDirection="column">
      {banner && bannerLines().map((line) => <Text key={line} color={theme?.accent ?? "cyan"}>{line}</Text>)}
      {process.stdin.isTTY ? <KeyboardControls onKey={handleKey} /> : null}
      {process.stdin.isTTY ? <MouseControls onMouse={handleMouse} /> : null}
      <Box marginBottom={1}>
        <Text bold color={theme?.accent ?? "cyan"}>
          ⌁ logscope
        </Text>
        <Text dimColor> — {file}</Text>
        {activeFilters.length > 0 && (
          <Text color="yellow"> [{activeFilters.join(", ")}]</Text>
        )}
      </Box>

      <Text dimColor>
        alert rule: {ALERT_THRESHOLDS[alertIndex] === null ? "off" : `${ALERT_THRESHOLDS[alertIndex]} errors/min`} · recent errors: {recentErrors} · press a to edit
      </Text>

      {panels.includes("stats") && <Box gap={2} marginBottom={1}>
        <StatBox label="lines" value={entries.length} color="white" />
        <StatBox label="errors" value={stats.levels.ERROR} color="red" />
        <StatBox label="warnings" value={stats.levels.WARN} color="yellow" />
        <StatBox label="unparsed" value={stats.levels.UNKNOWN} color="magenta" />
      </Box>}

      {panels.includes("rate") && <Box flexDirection="column" marginBottom={1}>
        <Text bold>rate over time</Text>
        {series ? (
          <Box flexDirection="column">
            <Text>
              <Text color="red">err </Text>
              {series.errors}
            </Text>
            <Text>
              <Text color="yellow">warn</Text> {series.warnings}
            </Text>
            <Text>
              <Text color="blue">info</Text> {series.info}
            </Text>
          </Box>
        ) : (
          <Text dimColor>(no timestamped entries yet)</Text>
        )}
      </Box>}

      {panels.includes("services") && <Box flexDirection="column" marginBottom={1}>
        <Text bold>service comparison <Text dimColor>(top 8 by traffic)</Text></Text>
        {services.length === 0 ? <Text dimColor>no service metadata found</Text> : services.map(row =>
          <Text key={row.service}>{row.service.padEnd(18).slice(0, 18)} {String(row.lines).padStart(6)} lines · {String(row.errors).padStart(4)} errors · {row.errorRate === null ? "n/a" : `${(row.errorRate * 100).toFixed(1)}%`.padStart(6)} · p95 {row.latency.p95 ?? "n/a"} ms</Text>)}
      </Box>}

      {panels.includes("alerts") && <Box flexDirection="column" marginBottom={1}>
        <Text bold>alert rules <Text dimColor>(rolling windows)</Text></Text>
        {alertResults.length === 0 ? <Text dimColor>no rules loaded · pass --rules &lt;file&gt;</Text> : alertResults.map(row =>
          <Text key={row.name} color={row.triggered ? "red" : "green"}>
            {row.triggered ? "ALERT" : "ok"} {row.name} · {row.metric} {row.value ?? "n/a"} / {row.threshold} · {row.samples} samples
          </Text>)}
      </Box>}

      {panels.includes("groups") && <Box flexDirection="column">
        <Text bold>
          top message groups{" "}
          <Text dimColor>({groups.length} total · ↑↓ select · enter expand · e entries · f fields · a alert · q quit)</Text>
        </Text>
        {groups.length === 0 && <Text dimColor>waiting for log lines…</Text>}
        {groups.slice(0, 10).map((group, i) => {
          const isSelected = i === selected;
          return (
            <React.Fragment key={`${group.level}:${group.signature}`}>
              <Box>
        <Text color={isSelected ? (theme?.accent ?? "cyan") : undefined}>
                  {isSelected ? symbol("❯ ", "> ") : "  "}
                </Text>
                <Text color={theme?.levels[group.level] ?? "white"}>{icons ? `${levelIcon(group.level)} ` : ""}{group.level.padEnd(7)}</Text>
                <Text bold>×{String(group.count).padEnd(4)}</Text>
                <Text>{group.sample}</Text>
              </Box>
              {isSelected && expanded && (
                <Box marginLeft={4}>
                  <Text dimColor>
                    lines: {group.lines.slice(0, 20).map((l) => l + 1).join(", ")}
                    {group.lines.length > 20 ? ` … (+${group.lines.length - 20} more)` : ""}
                  </Text>
                </Box>
              )}
            </React.Fragment>
          );
        })}
      </Box>}

      {fieldMenu && <Box flexDirection="column">
        <Text bold>metadata fields · ↑↓ select · enter filter · c clear · esc close</Text>
        {fields.slice(Math.max(0, fieldCursor - 4), fieldCursor + 6).map((f, i) =>
          <Text key={JSON.stringify([f.field, f.value])} color={Math.max(0, fieldCursor - 4) + i === fieldCursor ? "cyan" : undefined}>
            {f.field}={f.value} ×{f.count}
          </Text>)}
        {fields.length === 0 && <Text dimColor>no metadata fields</Text>}
      </Box>}
      {browser && (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>entries <Text dimColor>(↑↓ scroll · / search · : filter · b bookmark · n/N matches)</Text></Text>
          {where && <Text dimColor>where: {where}</Text>}
          {editingWhere && <Text color="yellow">:{whereDraft}▌ · tab {suggestions[0] ?? "no suggestion"}</Text>}
          {notice && <Text color="yellow">{notice}</Text>}
          {field && <Text dimColor>field: {field.field}={field.value} · f to change</Text>}
          {searching && <Text color="yellow">/{query}▌</Text>}
          {!searching && query && <Text dimColor>filter: /{query}/ ({visibleEntries.length})</Text>}
          {visibleEntries.slice(Math.max(0, entryCursor - 4), entryCursor + 6).map((entry, i) => {
            const actual = Math.max(0, entryCursor - 4) + i;
            return <Text key={`${entry.line}:${actual}`} color={actual === entryCursor ? "cyan" : undefined}>
              {actual === entryCursor ? "❯ " : "  "}{bookmarks.some(b => sameBookmarkedEntry(b.entry, entry)) ? "★" : " "}{String(entry.line + 1).padStart(5)} {highlightMatches(entry.level, query).map((part, j) => <Text key={j} bold={part.match} color={part.match ? "yellow" : undefined}>{part.text}</Text>)}{" ".repeat(8 - entry.level.length)}{file.includes(", ") && entry.source ? `[${entry.source}] ` : ""}{highlightMatches(entry.message, query).map((part, j) => <Text key={j} bold={part.match} color={part.match ? "yellow" : undefined}>{part.text}</Text>)}
            </Text>;
          })}
          {visibleEntries.length === 0 && <Text dimColor>no matching entries</Text>}
        </Box>
      )}

      {selectedGroup && (
        <Box marginTop={1}>
          <Text dimColor>
            seen {selectedGroup.firstSeen ? displayTimestamp(selectedGroup.firstSeen) : "?"}
            {" → "}
            {selectedGroup.lastSeen ? displayTimestamp(selectedGroup.lastSeen) : "?"}
          </Text>
        </Box>
      )}
    </Box>
  );
}
