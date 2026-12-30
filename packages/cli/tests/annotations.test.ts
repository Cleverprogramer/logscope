import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addAnnotation, annotationTime, annotationTrack, readAnnotations, removeAnnotation } from "../src/annotations.js";

test("annotations persist, sort and can be removed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "logscope-annotations-"));
  try {
    const file = join(dir, "events.json");
    const later = await addAnnotation(file, "2026-01-02T00:00:00Z", "deploy");
    const earlier = await addAnnotation(file, "2026-01-01T00:00:00Z", "start");
    expect((await readAnnotations(file)).map(a => a.id)).toEqual([earlier.id, later.id]);
    await removeAnnotation(file, earlier.id);
    expect((await readAnnotations(file)).map(a => a.id)).toEqual([later.id]);
    await expect(removeAnnotation(file, "missing")).rejects.toThrow();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("annotation tracks show in range events and playback", () => {
  const target = annotationTrack(0, 1000, 0, [{ id: "x", time: new Date(1000).toISOString(), label: "end" }], 4);
  expect(target).toBe("●──◆");
  expect(() => annotationTime("yesterday")).toThrow();
});
