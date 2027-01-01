import {
  applyEdits,
  type Cell,
  cellText,
  type Chart,
  type Column,
  columnNamed,
  type Edit,
  MAX_ROWS,
  matches,
  nameOf,
  NewColumn,
  type Row,
  type Table,
  type TableCard,
  TableError,
} from "../shared/tables.ts";
import type { Step } from "../shared/types.ts";
import type { Store } from "./store.ts";

type Cells = Record<string, Cell>;
export type TableChange = {
  id: string;
  name?: string;
  rows?: { id?: string; cells: Cells }[];
  sameName?: "add" | "update";
  removeRows?: string[];
  addColumns?: NewColumn[];
  setColumns?: { name: string; newName?: string; unit?: string; choices?: string[] }[];
  removeColumns?: string[];
  deleteTable?: boolean;
  userColumns?: boolean;
};

const PAGE = 100;
const SHOWN = 12;
const shortId = () => crypto.randomUUID().slice(0, 8);
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const describe = (c: Column) =>
  `${c.name} (${[
    c.kind,
    c.unit,
    c.choices.length && c.choices.slice(0, SHOWN).join("/"),
    c.mine && "only the user fills it",
  ]
    .filter(Boolean)
    .join(", ")})`;

/** What the agent can do with one space's tables. Every method returns text for the agent. */
export class TableTools {
  #store: Store;
  #spaceId: string;
  /** The user may not be there, so nothing goes away. */
  #alone: boolean;
  #onStep: (step: Step) => void;
  #onChange: () => void;
  #onCard: (card: TableCard) => void;

  constructor(
    store: Store,
    spaceId: string,
    alone: boolean,
    onStep: (step: Step) => void,
    onChange: () => void,
    onCard: (card: TableCard) => void = () => {},
  ) {
    this.#store = store;
    this.#spaceId = spaceId;
    this.#alone = alone;
    this.#onStep = onStep;
    this.#onChange = onChange;
    this.#onCard = onCard;
  }

  outline(): string {
    return this.#store
      .tables(this.#spaceId)
      .map(
        ({ id, name, columns, rows }) =>
          `- "${name}", id ${id}, ${count(rows.length, "row")}: ${columns.map(describe).join(", ")}`,
      )
      .join("\n");
  }

  read(id: string, { search = "", start = 0 } = {}): string {
    const table = this.#require(id);
    this.#onStep({ kind: "read", detail: table.name });
    const found = search ? table.rows.filter((r) => matches(table, r, search)) : table.rows;
    const end = start + PAGE;
    return JSON.stringify({
      name: table.name,
      columns: table.columns.map(describe),
      total: found.length,
      rows: found.slice(start, end).map((r) => ({ id: r.id, ...named(table.columns, r) })),
      ...(end < found.length && { more: `Continue with start=${end}.` }),
    });
  }

  make(name: string, columns: NewColumn[], rows: Cells[]): string {
    const twin = this.#store
      .tables(this.#spaceId)
      .find((t) => t.name.toLowerCase() === name.trim().toLowerCase());
    if (twin) throw new TableError(`There is a table "${twin.name}" already, with id ${twin.id}.`);
    if (columns[0]?.kind !== "text")
      throw new TableError("The first column names each row, so it has to be text.");
    const empty = { name, columns: [], rows: [] };
    const { columns: made } = applyEdits(
      empty,
      columns.map((c) => ({ do: "add column", id: shortId(), column: NewColumn.parse(c) })),
    ).after;
    const filled = applyEdits({ name, columns: made, rows: [] }, this.#newRows(made, rows)).after;
    const table = this.#store.addTable(this.#spaceId, filled);
    this.#onStep({ kind: "table", detail: name });
    this.#onChange();
    this.#onCard({
      tableId: table.id,
      title: table.name,
      done: ["New table", ...(rows.length ? [count(rows.length, "row")] : [])],
      changes: [],
      chart: null,
    });
    return `Made, with id ${table.id}. The user sees it under your answer and can change every cell there, so do not repeat what is in it.`;
  }

  change(input: TableChange): string {
    const { id, rows = [], removeRows = [], addColumns = [], removeColumns = [] } = input;
    const table = this.#require(id);
    if (this.#alone && (removeRows.length || removeColumns.length || input.deleteTable))
      throw new TableError("The user is not here, so nothing is removed. Suggest it instead.");
    if (input.deleteTable) {
      this.#store.deleteTable(this.#spaceId, id);
      this.#onStep({ kind: "delete", detail: table.name });
      this.#onChange();
      return `Deleted "${table.name}". The user can restore it for 30 days, on the Tables page.`;
    }
    const edits: Edit[] = [
      ...(input.name ? [{ do: "rename" as const, name: input.name }] : []),
      ...addColumns.map((c) => ({
        do: "add column" as const,
        id: shortId(),
        column: NewColumn.parse(c),
      })),
      ...(input.setColumns ?? []).map(({ name, newName, ...rest }) => ({
        do: "set column" as const,
        id: this.#column(table.columns, name).id,
        ...rest,
        ...(newName && { name: newName }),
      })),
      ...removeColumns.map((name) => ({
        do: "remove column" as const,
        id: this.#column(table.columns, name).id,
      })),
      ...removeRows.map((row) => ({ do: "remove row" as const, id: row })),
    ];
    // Cells can name columns that come with this change.
    const { columns } = applyEdits(table, edits).after;
    let added = 0;
    const changed = new Set<string>();
    for (const row of rows) {
      const cells = this.#cells(columns, row.cells, input.userColumns);
      const name = String(cells[columns[0]!.id] ?? "").trim();
      const twin =
        !row.id && input.sameName === "update" && name
          ? table.rows.find((r) => nameOf(table, r).toLowerCase() === name.toLowerCase())
          : undefined;
      const old = row.id ?? twin?.id;
      if (old) {
        changed.add(old);
        edits.push({ do: "set cells", id: old, cells });
      } else {
        if (!name)
          throw new TableError(`Each new row needs "${columns[0]!.name}", which names it.`);
        const [edit] = this.#newRows(columns, [row.cells], input.userColumns);
        // What is new is on top, in the order it was given.
        edits.push({ ...edit!, at: added } as Edit);
        added += 1;
      }
    }
    if (!edits.length) throw new TableError("Nothing to change was given.");
    const change = this.#store.editTable(this.#spaceId, id, edits, true);
    const done = [
      ...(added ? [`${count(added, "row")} added`] : []),
      ...(changed.size ? [`${count(changed.size, "row")} changed`] : []),
      ...(removeRows.length ? [`${count(removeRows.length, "row")} removed`] : []),
      ...(addColumns.length ? [`${count(addColumns.length, "column")} added`] : []),
      ...(removeColumns.length ? [`${count(removeColumns.length, "column")} removed`] : []),
      ...(input.setColumns?.length ? [`${count(input.setColumns.length, "column")} changed`] : []),
      ...(input.name ? ["Renamed"] : []),
    ];
    const now = this.#require(id);
    this.#onStep({ kind: "table", detail: now.name });
    this.#onChange();
    this.#onCard({ tableId: id, title: now.name, done, changes: [change], chart: null });
    return `${done.join(", ")}. The user sees that under your answer and can undo it. The table has ${count(now.rows.length, "row")} of at most ${MAX_ROWS}.`;
  }

  show(id: string, chart?: { number: string; by: string }): string {
    const table = this.#require(id);
    const place: Chart | null = chart
      ? {
          number: this.#column(table.columns, chart.number, ["number"]).id,
          by: this.#column(table.columns, chart.by, ["choice", "day"]).id,
        }
      : null;
    this.#onCard({ tableId: id, title: table.name, done: [], changes: [], chart: place });
    return "The user sees it under your answer, so do not repeat what is in it.";
  }

  #require(id: string): Table {
    const table = this.#store.table(this.#spaceId, id);
    if (!table) throw new TableError(`No table with id ${id} in this space.`);
    return table;
  }

  #column(columns: Column[], name: string, kinds?: Column["kind"][]): Column {
    const column = columnNamed(columns, name);
    if (!column)
      throw new TableError(
        `There is no column "${name}". There is: ${columns.map((c) => c.name).join(", ")}.`,
      );
    if (kinds && !kinds.includes(column.kind))
      throw new TableError(
        `"${column.name}" is ${column.kind}, and this takes ${kinds.join(" or ")}.`,
      );
    return column;
  }

  /** From names to ids. */
  #cells(columns: Column[], cells: Cells, userColumns = false): Cells {
    return Object.fromEntries(
      Object.entries(cells).map(([name, value]) => {
        const column = this.#column(columns, name);
        if (column.mine && !userColumns)
          throw new TableError(
            `Only the user fills "${column.name}". Leave it out, or set userColumns when they asked you to fill it.`,
          );
        return [column.id, value];
      }),
    );
  }

  #newRows(columns: Column[], rows: Cells[], userColumns = true): Edit[] {
    return rows.map((cells) => ({
      do: "add row",
      id: shortId(),
      cells: {
        ...Object.fromEntries(columns.map((c) => [c.id, null])),
        ...this.#cells(columns, cells, userColumns),
      },
    }));
  }
}

const named = (columns: Column[], { cells }: Row) =>
  Object.fromEntries(
    columns.flatMap((c) => {
      const value = cells[c.id];
      return value == null ? [] : [[c.name, value]];
    }),
  );

/** The whole table in words, for asking about it. */
export const tableText = (table: Table, rows = table.rows) =>
  [
    table.columns.map((c) => c.name).join(" | "),
    ...rows.map((r) => table.columns.map((c) => cellText(c, r.cells[c.id])).join(" | ")),
  ].join("\n");
