import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AnswerUsage } from "../shared/types.ts";
import { Store } from "../server/store.ts";
import { planLimits } from "../server/usage.ts";
import { startTurn } from "./start-turn.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-usage-"));
});
afterEach(() => rmSync(dir, { recursive: true }));

test("a library from before usage was recorded opens and keeps its answers and sources", () => {
  const old = new Database(join(dir, "library.db"), { create: true });
  old.exec(`
    CREATE TABLE spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL, sessionId TEXT);
    CREATE TABLE turns (id TEXT PRIMARY KEY, spaceId TEXT NOT NULL, question TEXT NOT NULL, status TEXT NOT NULL,
      steps TEXT NOT NULL DEFAULT '[]', answer TEXT NOT NULL DEFAULT '', sourceIds TEXT NOT NULL DEFAULT '[]', error TEXT);
    CREATE TABLE sources (id TEXT PRIMARY KEY, spaceId TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
      reason TEXT NOT NULL, labels TEXT NOT NULL, hasCopy INTEGER NOT NULL, imageType TEXT, savedAt TEXT NOT NULL, body TEXT NOT NULL,
      UNIQUE (spaceId, url));
    INSERT INTO spaces VALUES ('s', 'Drawing', '2026', NULL);
    INSERT INTO sources VALUES ('x', 's', 'https://example.com', 'Hands', 'page', 'Good', '[]', 1, NULL, '2026', 'Palm');
    INSERT INTO turns (id, spaceId, question, status, answer) VALUES ('t', 's', 'Hands?', 'done', 'Boxes.');
  `);
  old.close();
  for (const _ of ["first start", "second start"]) {
    const store = new Store(dir);
    expect(store.turns("s")).toMatchObject([{ answer: "Boxes.", usage: null, startedAt: null }]);
    expect(store.search("s", "palm").map((h) => h.source.title)).toEqual(["Hands"]);
    store.close();
  }
});

test("adds up each model and effort across spaces, and skips what was not measured", () => {
  const store = new Store(dir);
  const answer = (space: string, usage: AnswerUsage | null) =>
    store.finishTurn({ ...startTurn(store, space, "Q"), status: "done", usage });
  const [a, b] = [
    store.createSpace("Drawing", "learn").id,
    store.createSpace("Japanese", "learn").id,
  ];
  const tokens = { read: 100, cached: 60, written: 10 };
  answer(a, { model: "claude-opus-5-6", effort: "medium", tokens });
  answer(b, { model: "claude-opus-5-6", effort: "medium", tokens });
  answer(b, { model: "claude-opus-5-6", effort: "high", tokens });
  answer(b, { model: "claude-opus-5-6", effort: "high", tokens: null });
  answer(b, null);
  expect(store.modelTotals(new Date(0))).toEqual([
    {
      model: "claude-opus-5-6",
      effort: "medium",
      answers: 2,
      tokens: { read: 200, cached: 120, written: 20 },
    },
    { model: "claude-opus-5-6", effort: "high", answers: 1, tokens },
  ]);
  expect(store.modelTotals(new Date(Date.now() + 60_000))).toEqual([]);
  store.close();
});

test("shows only the limits Claude gave a number for", () => {
  const resets_at = "2026-01-01T10:00:00Z";
  expect(
    planLimits({
      five_hour: { utilization: 41.6, resets_at },
      seven_day: { utilization: 0, resets_at: null },
      seven_day_opus: null,
      seven_day_sonnet: { utilization: null, resets_at },
      model_scoped: [{ display_name: "Fable", utilization: 12, resets_at }],
    }),
  ).toEqual([
    { label: "5 hours", usedPercent: 42, resetsAt: resets_at },
    { label: "Week", usedPercent: 0, resetsAt: null },
    { label: "Week, Fable only", usedPercent: 12, resetsAt: resets_at },
  ]);
});
