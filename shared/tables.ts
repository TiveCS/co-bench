import { z } from "zod";

export const COLUMN_KINDS = {
  text: "Text",
  number: "Number",
  day: "Day",
  choice: "Choice",
  tick: "Tick",
  link: "Link",
} as const;
export type ColumnKind = keyof typeof COLUMN_KINDS;
const KINDS = Object.keys(COLUMN_KINDS) as [ColumnKind, ...ColumnKind[]];

export type Column = {
  id: string;
  name: string;
  kind: ColumnKind;
  /** What a number counts, such as min or $. */
  unit: string;
  /** What a choice can be. */
  choices: string[];
  /** Only the user fills it, unless they ask the agent to. */
  mine: boolean;
};
/** A day is written as 2027-01-31. Null is an empty cell. */
export type Cell = string | number | boolean | null;
export type Row = {
  id: string;
  /** By the id of the column. */
  cells: Record<string, Cell>;
  /** The agent added it, and the user has not looked at the table since. */
  fresh: boolean;
};
export type Table = {
  id: string;
  name: string;
  /** The first one names the row. */
  columns: Column[];
  rows: Row[];
  /** What the agent changed and can still be taken back. */
  undoable: string[];
  changedAt: string;
};
export type Chart = { number: string; by: string };

export const MAX_TABLES = 30;
export const MAX_COLUMNS = 20;
export const MAX_ROWS = 1000;
export const MAX_CHOICES = 30;
export const MAX_NAME = 60;
export const MAX_CELL = 1000;

const Name = z.string().trim().min(1).max(MAX_NAME);
const Choices = z.array(z.string().trim().min(1).max(40)).max(MAX_CHOICES);
export const CellInput = z.union([z.string().max(MAX_CELL), z.number(), z.boolean(), z.null()]);
export const NewColumn = z.object({
  name: Name,
  kind: z.enum(KINDS),
  unit: z.string().trim().max(10).default(""),
  choices: Choices.default([]),
  mine: z.boolean().default(false),
});
export type NewColumn = z.input<typeof NewColumn>;

const Id = z.string().min(1).max(40);
const Cells = z.record(Id, CellInput);
/** One thing that changes in a table. What takes it back is written the same way. */
export const Edit = z.discriminatedUnion("do", [
  z.object({ do: z.literal("rename"), name: Name }),
  z.object({
    do: z.literal("add row"),
    id: Id,
    cells: Cells,
    at: z.number().int().min(0).optional(),
  }),
  z.object({
    do: z.literal("set cells"),
    id: Id,
    cells: Cells,
    /** Changes only what still says this. */
    was: Cells.optional(),
  }),
  z.object({ do: z.literal("remove row"), id: Id }),
  z.object({
    do: z.literal("add column"),
    id: Id,
    column: NewColumn,
    at: z.number().int().min(1).optional(),
    /** By the id of the row. */
    cells: Cells.optional(),
  }),
  z.object({
    do: z.literal("set column"),
    id: Id,
    name: Name.optional(),
    unit: z.string().trim().max(10).optional(),
    choices: Choices.optional(),
    mine: z.boolean().optional(),
  }),
  z.object({ do: z.literal("remove column"), id: Id }),
]);
export type Edit = z.infer<typeof Edit>;
export const NewTable = z.object({
  name: Name,
  columns: z.array(NewColumn).min(1).max(MAX_COLUMNS),
});

/** Says what is wrong in words that both the user and the agent can use. */
export class TableError extends Error {}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const columnNamed = (columns: Column[], name: string) =>
  columns.find((c) => same(c.name, name));
export const nameOf = ({ columns }: Pick<Table, "columns">, { cells }: Row) =>
  String(cells[columns[0]!.id] ?? "");

/** What this column makes of it, or an error. A new choice is allowed and has to be added to the column. */
export function toCell({ name, kind, unit, choices }: Column, value: Cell): Cell {
  const text = typeof value === "string" ? value.trim() : value;
  if (kind === "tick") {
    if (text === null || text === "") return false;
    if (typeof text === "boolean") return text;
    if (/^(yes|true|1)$/i.test(String(text))) return true;
    if (/^(no|false|0)$/i.test(String(text))) return false;
    throw new TableError(`"${name}" is ticked or not, so it takes true or false.`);
  }
  if (text === null || text === "") return null;
  switch (kind) {
    case "number": {
      const plain = String(text).replace(unit, "").replaceAll(/[\s,]/g, "");
      const number = plain === "" ? Number.NaN : Number(plain);
      if (typeof text === "boolean" || !Number.isFinite(number))
        throw new TableError(`"${name}" takes a number, and "${text}" is none.`);
      return number;
    }
    case "day": {
      const day = String(text);
      const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
      const real = new Date(Date.UTC(year, month - 1, date));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || real.toISOString().slice(0, 10) !== day)
        throw new TableError(`"${name}" takes a day such as 2027-01-31, and "${day}" is none.`);
      return day;
    }
    case "link": {
      const url = URL.parse(/^https?:/i.test(String(text)) ? String(text) : `https://${text}`);
      if (!url?.hostname.includes(".") || /\s/.test(String(text)))
        throw new TableError(`"${name}" takes a web address, and "${text}" is none.`);
      return url.href;
    }
    case "choice": {
      const choice = String(text).slice(0, 40);
      return choices.find((c) => same(c, choice)) ?? choice;
    }
    case "text":
      return String(text);
  }
}

type Content = Pick<Table, "name" | "columns" | "rows">;

/**
 * Makes the changes in a copy, and says how to take them back. Taking back is forgiving, because the user may have
 * removed something since.
 */
export function applyEdits(
  before: Content,
  edits: Edit[],
  { fresh = false, forgiving = false } = {},
): { after: Content; undo: Edit[] } {
  const t: Content = structuredClone({
    name: before.name,
    columns: before.columns,
    rows: before.rows,
  });
  const undo: Edit[] = [];
  const fill = (cells: Record<string, Cell>) =>
    Object.fromEntries(
      Object.entries(cells).flatMap(([id, value]) => {
        const column = t.columns.find((c) => c.id === id);
        if (!column && forgiving) return [];
        if (!column) throw new TableError("That column is gone.");
        const cell = toCell(column, value);
        if (column.kind === "choice" && cell !== null && !column.choices.includes(String(cell))) {
          if (column.choices.length >= MAX_CHOICES)
            throw new TableError(`"${column.name}" has ${MAX_CHOICES} choices, which is the most.`);
          column.choices.push(String(cell));
        }
        return [[id, cell]];
      }),
    );
  const requireName = (name: string, except?: Column) => {
    const twin = columnNamed(t.columns, name);
    if (twin && twin !== except) throw new TableError(`There is a column "${twin.name}" already.`);
  };
  for (const edit of edits) {
    if (edit.do === "rename") {
      undo.unshift({ do: "rename", name: t.name });
      t.name = edit.name;
    } else if (edit.do === "add row") {
      if (t.rows.some((r) => r.id === edit.id)) continue;
      if (t.rows.length >= MAX_ROWS)
        throw new TableError(`A table holds ${MAX_ROWS} rows at most. Start another one.`);
      const cells = fill(edit.cells);
      t.rows.splice(edit.at ?? t.rows.length, 0, { id: edit.id, cells, fresh });
      undo.unshift({ do: "remove row", id: edit.id });
    } else if (edit.do === "add column") {
      if (t.columns.some((c) => c.id === edit.id)) continue;
      if (t.columns.length >= MAX_COLUMNS)
        throw new TableError(`A table has ${MAX_COLUMNS} columns at most.`);
      if (!forgiving) requireName(edit.column.name);
      t.columns.splice(edit.at ?? t.columns.length, 0, { id: edit.id, ...edit.column });
      for (const row of t.rows)
        Object.assign(row.cells, fill({ [edit.id]: edit.cells?.[row.id] ?? null }));
      undo.unshift({ do: "remove column", id: edit.id });
    } else if (edit.do === "set cells" || edit.do === "remove row") {
      const at = t.rows.findIndex((r) => r.id === edit.id);
      const row = t.rows[at];
      if (!row && forgiving) continue;
      if (!row) throw new TableError("That row is gone.");
      if (edit.do === "remove row") {
        t.rows.splice(at, 1);
        undo.unshift({ do: "add row", id: row.id, cells: row.cells, at });
      } else {
        const filled = fill(edit.cells);
        // Taking back leaves what was changed again since.
        const next = Object.fromEntries(
          Object.entries(filled).filter(
            ([id]) => !edit.was || (row.cells[id] ?? null) === (edit.was[id] ?? null),
          ),
        );
        const old = Object.fromEntries(Object.keys(next).map((id) => [id, row.cells[id] ?? null]));
        undo.unshift({ do: "set cells", id: row.id, cells: old, was: next });
        Object.assign(row.cells, next);
      }
    } else {
      const at = t.columns.findIndex((c) => c.id === edit.id);
      const column = t.columns[at];
      if (!column && forgiving) continue;
      if (!column) throw new TableError("That column is gone.");
      if (edit.do === "remove column") {
        if (!at) throw new TableError("The first column names the rows, so it has to stay.");
        t.columns.splice(at, 1);
        const cells = Object.fromEntries(t.rows.map((r) => [r.id, r.cells[column.id] ?? null]));
        for (const row of t.rows) delete row.cells[column.id];
        const { id, ...rest } = column;
        undo.unshift({ do: "add column", id, column: rest, at, cells });
      } else {
        const { do: _, id, ...next } = edit;
        if (next.name) requireName(next.name, column);
        const { name, unit, choices, mine } = column;
        undo.unshift({ do: "set column", id, name, unit, choices: [...choices], mine });
        Object.assign(column, next);
        // What rows still say stays a choice.
        for (const row of t.rows) {
          const used = row.cells[id];
          if (column.kind === "choice" && used != null && !column.choices.includes(String(used)))
            column.choices.push(String(used));
        }
      }
    }
  }
  return { after: t, undo };
}

const DAY = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
/** Signs for money go in front. Everything else follows the number. */
export const numberText = (value: number, unit: string) =>
  /^\p{Sc}$/u.test(unit)
    ? `${value < 0 ? "-" : ""}${unit}${NUMBER.format(Math.abs(value))}`
    : [NUMBER.format(value), unit].filter(Boolean).join(/^[\p{L}]/u.test(unit) ? " " : "");
export const dayText = (day: string) => DAY.format(new Date(day));

/** The cell as the user reads it. */
export function cellText({ kind, unit }: Column, value: Cell | undefined): string {
  if (value === null || value === undefined) return "";
  if (kind === "tick") return value ? "Yes" : "No";
  if (kind === "number") return numberText(Number(value), unit);
  if (kind === "day") return dayText(String(value));
  if (kind === "link")
    return String(value)
      .replace(/^https?:\/\/(www\.)?/, "")
      .replace(/\/$/, "");
  return String(value);
}

export const matches = ({ columns }: Pick<Table, "columns">, { cells }: Row, query: string) =>
  columns.some((c) =>
    cellText(c, cells[c.id])
      .normalize("NFKC")
      .toLowerCase()
      .includes(query.normalize("NFKC").trim().toLowerCase()),
  );

const numbers = (rows: Row[], id: string) =>
  rows.flatMap(({ cells }) => {
    const value = cells[id];
    return typeof value === "number" ? [value] : [];
  });
export type Sum = { column: Column; average: number; low: number; high: number; total: number };
/** What the number columns add up to, for those that hold any. */
export const sumsOf = (columns: Column[], rows: Row[]): Sum[] =>
  columns.flatMap((column) => {
    const all = column.kind === "number" ? numbers(rows, column.id) : [];
    if (!all.length) return [];
    const total = all.reduce((a, b) => a + b, 0);
    return [
      {
        column,
        total,
        average: total / all.length,
        low: Math.min(...all),
        high: Math.max(...all),
      },
    ];
  });

export type Bar = { name: string; average: number; rows: number };
/** The average for each choice, the highest first. */
export function barsOf(rows: Row[], { number, by }: Chart): Bar[] {
  const groups = Map.groupBy(
    rows.filter((r) => r.cells[by] != null && typeof r.cells[number] === "number"),
    (r) => String(r.cells[by]),
  );
  return [...groups]
    .map(([name, its]) => {
      const all = numbers(its, number);
      return { name, average: all.reduce((a, b) => a + b, 0) / all.length, rows: all.length };
    })
    .toSorted((a, b) => b.average - a.average);
}

export type Point = { day: string; value: number; name: string };
/** Every row with a day and a number, the oldest first. */
export const pointsOf = (table: Pick<Table, "columns">, rows: Row[], { number, by }: Chart) =>
  rows
    .flatMap((row): Point[] => {
      const day = row.cells[by];
      const value = row.cells[number];
      return typeof day === "string" && typeof value === "number"
        ? [{ day, value, name: nameOf(table, row) }]
        : [];
    })
    .toSorted((a, b) => a.day.localeCompare(b.day));

/** What a chart can show: a number, by a choice or over days. */
export const chartColumns = (columns: Column[]) => ({
  numbers: columns.filter((c) => c.kind === "number"),
  bys: columns.filter((c) => c.kind === "choice" || c.kind === "day"),
});

/** The card under an answer that says what the agent did with a table. */
export type TableCard = {
  tableId: string;
  title: string;
  /** Such as: 3 rows added. Empty when it was only shown. */
  done: string[];
  /** What takes it back. */
  changes: string[];
  chart: Chart | null;
};
