import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/store.ts";
import { TableTools } from "../server/table-tools.ts";
import {
  applyEdits,
  barsOf,
  type Column,
  type Edit,
  matches,
  MAX_ROWS,
  numberText,
  pointsOf,
  type Table,
  type TableCard,
  toCell,
} from "../shared/tables.ts";

const column = (kind: Column["kind"], more: Partial<Column> = {}): Column => ({
  id: kind,
  name: kind,
  kind,
  unit: "",
  choices: [],
  mine: false,
  ...more,
});
const base = {
  name: "Log",
  columns: [column("text"), column("number"), column("choice", { choices: ["Good"] })],
  rows: [
    { id: "a", cells: { text: "One", number: 1, choice: "Good" }, fresh: false },
    { id: "b", cells: { text: "Two", number: 2, choice: null }, fresh: false },
  ],
};

test("a cell takes what people write, and says what it cannot take", () => {
  expect(toCell(column("number", { unit: "min" }), " 1,250 min")).toBe(1250);
  expect(toCell(column("number"), "-0.5")).toBe(-0.5);
  expect(toCell(column("number"), 0)).toBe(0);
  expect(toCell(column("number"), " ")).toBeNull();
  expect(() => toCell(column("number"), "a lot")).toThrow("takes a number");
  expect(toCell(column("day"), "2028-02-29")).toBe("2028-02-29");
  expect(() => toCell(column("day"), "2027-02-29")).toThrow("takes a day");
  expect(toCell(column("link"), "example.com/a")).toBe("https://example.com/a");
  expect(() => toCell(column("link"), "javascript:alert(1)")).toThrow("web address");
  expect(() => toCell(column("link"), "not a link")).toThrow("web address");
  expect(toCell(column("choice", { choices: ["Good"] }), "good")).toBe("Good");
  expect(toCell(column("tick"), "yes")).toBe(true);
  expect(toCell(column("tick"), null)).toBe(false);
});

test("every change can be taken back", () => {
  const edits: Edit[] = [
    { do: "rename", name: "Diary" },
    { do: "add row", id: "c", cells: { text: "Three", choice: "Bad" } },
    { do: "set cells", id: "a", cells: { number: 9 } },
    { do: "remove row", id: "b" },
    { do: "set column", id: "number", name: "Minutes", unit: "min" },
    { do: "remove column", id: "choice" },
  ];
  const { after, undo } = applyEdits(base, edits);
  expect(after.name).toBe("Diary");
  expect(after.rows.map((r) => r.cells)).toEqual(
    [{ text: "One", number: 9 }, { text: "Three", number: undefined } as never].map((c) =>
      JSON.parse(JSON.stringify(c)),
    ),
  );
  const back = applyEdits(after, undo, { forgiving: true }).after;
  // A choice that came along stays a choice.
  back.columns[2]!.choices = ["Good"];
  expect(back).toEqual(base);
});

test("taking back leaves what was changed again since", () => {
  const first = applyEdits(base, [
    { do: "set cells", id: "a", cells: { text: "Uno", number: 5 } },
    { do: "set cells", id: "b", cells: { number: 6 } },
  ]);
  const later = applyEdits(first.after, [
    { do: "set cells", id: "a", cells: { number: 7 } },
    { do: "remove row", id: "b" },
  ]).after;
  const { rows } = applyEdits(later, first.undo, { forgiving: true }).after;
  expect(rows.map((r) => r.cells)).toEqual([{ text: "One", number: 7, choice: "Good" }]);
});

test("a table keeps the column that names its rows, and has limits", () => {
  expect(() => applyEdits(base, [{ do: "remove column", id: "text" }])).toThrow("has to stay");
  expect(() => applyEdits(base, [{ do: "set column", id: "number", name: "TEXT" }])).toThrow(
    "already",
  );
  const rows = Array.from({ length: MAX_ROWS }, (_, i) => ({
    id: `${i}`,
    cells: { text: "x" },
    fresh: false,
  }));
  expect(() => applyEdits({ ...base, rows }, [{ do: "add row", id: "new", cells: {} }])).toThrow(
    "at most",
  );
  // A request that is sent twice adds one row.
  const twice: Edit = { do: "add row", id: "new", cells: { text: "x" } };
  expect(applyEdits(base, [twice, twice]).after.rows).toHaveLength(3);
});

test("charts leave out rows with nothing to show", () => {
  const rows = [
    ...base.rows,
    {
      id: "c",
      cells: { text: "Three", number: 4, choice: "Good", day: "2027-01-02" },
      fresh: false,
    },
    { id: "d", cells: { text: "Four", number: 0, choice: "Bad", day: "2027-01-01" }, fresh: false },
  ];
  expect(barsOf(rows, { number: "number", by: "choice" })).toEqual([
    { name: "Good", average: 2.5, rows: 2 },
    { name: "Bad", average: 0, rows: 1 },
  ]);
  expect(pointsOf(base, rows, { number: "number", by: "day" })).toEqual([
    { day: "2027-01-01", value: 0, name: "Four" },
    { day: "2027-01-02", value: 4, name: "Three" },
  ]);
  expect(numberText(-1250.5, "$")).toBe("-$1,250.5");
  expect(numberText(30, "min")).toBe("30 min");
  expect(numberText(30, "%")).toBe("30%");
  expect(matches(base, base.rows[0]!, " ONE ")).toBe(true);
});

let store: Store;
let spaceId: string;
let card: TableCard | undefined;
const tools = (alone = false) =>
  new TableTools(
    store,
    spaceId,
    alone,
    () => {},
    () => {},
    (c) => (card = c),
  );
const only = (): Table => store.tables(spaceId)[0]!;
const words = (table = only()) =>
  table.rows.map((r) => table.columns.map((c) => r.cells[c.id] ?? null));

beforeEach(() => {
  store = new Store(mkdtempSync(join(tmpdir(), "co-bench-tables-")));
  spaceId = store.createSpace("Drawing", "learn")!.id;
  tools().make(
    "Practice",
    [
      { name: "What", kind: "text" },
      { name: "Minutes", kind: "number", unit: "min" },
      { name: "Felt", kind: "choice", choices: ["Hard"], mine: true },
    ],
    [{ What: "Hands", Minutes: 20 }],
  );
});

test("the agent fills a table by name, and the user can take that back", () => {
  expect(tools().outline()).toContain("Felt (choice, Hard, only the user fills it)");
  tools().change({
    id: only().id,
    sameName: "update",
    addColumns: [{ name: "Day", kind: "day" }],
    rows: [
      { cells: { What: "hands", Minutes: 25 } },
      { cells: { What: "Faces", day: "2027-01-01" } },
    ],
  });
  expect(words()).toEqual([
    ["Faces", null, null, "2027-01-01"],
    ["hands", 25, null, null],
  ]);
  expect(card).toMatchObject({ done: ["1 row added", "1 row changed", "1 column added"] });
  expect(only().rows.map((r) => r.fresh)).toEqual([true, false]);
  expect(only().undoable).toEqual(card!.changes);
  expect(store.undoTable(spaceId, card!.changes)).toBe(true);
  expect(words()).toEqual([["Hands", 20, null]]);
  expect(only().undoable).toEqual([]);
  expect(store.undoTable(spaceId, card!.changes)).toBe(false);
});

test("the agent leaves the user's own columns alone, and says what is wrong", () => {
  const { id } = only();
  const row = { cells: { What: "Feet", Felt: "Hard" } };
  expect(() => tools().change({ id, rows: [row] })).toThrow("Only the user fills");
  tools().change({ id, rows: [row], userColumns: true });
  expect(words()[0]).toEqual(["Feet", null, "Hard"]);
  expect(() => tools().change({ id, rows: [{ cells: { Hours: 1 } }] })).toThrow(
    "There is: What, Minutes, Felt.",
  );
  expect(() => tools().change({ id, rows: [{ cells: { Minutes: 1 } }] })).toThrow("which names it");
  expect(() => tools().change({ id })).toThrow("Nothing to change");
  expect(() => tools().make("practice", [{ name: "What", kind: "text" }], [])).toThrow("already");
  expect(() => tools().show(id, { number: "What", by: "Felt" })).toThrow("takes number");
});

test("nothing goes away while the user is not there", () => {
  const { id, rows } = only();
  const gone = [{ removeRows: [rows[0]!.id] }, { removeColumns: ["Felt"] }, { deleteTable: true }];
  for (const change of gone)
    expect(() => tools(true).change({ id, ...change })).toThrow("not here");
  tools(true).change({ id, rows: [{ cells: { What: "Feet" } }] });
  expect(words()).toHaveLength(2);
});

test("a deleted table comes back, and a deleted space takes its tables with it", () => {
  const { id } = only();
  tools().change({ id, deleteTable: true });
  expect(store.tables(spaceId)).toEqual([]);
  expect(store.deletedTables(spaceId)).toEqual([{ id, name: "Practice" }]);
  expect(() => tools().read(id)).toThrow("No table");
  store.restoreTable(spaceId, id);
  expect(JSON.parse(tools().read(id, { search: "hands" }))).toMatchObject({
    total: 1,
    rows: [{ What: "Hands", Minutes: 20 }],
  });
});
