import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ChartBarIcon } from "@phosphor-icons/react/dist/csr/ChartBar";
import { ColumnsIcon } from "@phosphor-icons/react/dist/csr/Columns";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TableIcon } from "@phosphor-icons/react/dist/csr/Table";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useEffect, useRef, useState } from "react";
import type { CardOf } from "../../shared/cards.ts";
import {
  type Cell,
  cellText,
  type Chart,
  chartColumns,
  type Column,
  COLUMN_KINDS,
  type ColumnKind,
  type Edit,
  matches,
  MAX_CELL,
  MAX_COLUMNS,
  MAX_NAME,
  nameOf,
  type NewColumn,
  numberText,
  type Row,
  sumsOf,
  type Table,
  toCell,
} from "../../shared/tables.ts";
import { KEEP_DELETED_DAYS, MAX_PASSAGE, type Subject } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  type SortableColumn,
  SortableTable,
  type SortState,
  useSortedRows,
} from "@/components/ui/sortable-table";
import { Textarea } from "@/components/ui/textarea";
import { TwoStepConfirm } from "@/components/ui/two-step-confirm";
import { TableChart } from "./chart.tsx";
import { AskAboutButton } from "./subjects.tsx";

export type TableActions = {
  /** Shows the change at once. `said` is what the message with Undo says. */
  onEdit: (table: Table, edits: Edit[], said: string) => void;
  onNew: (name: string, columns: NewColumn[]) => Promise<string>;
  onDelete: (table: Table) => void;
  onRestore: (table: Pick<Table, "id" | "name">) => void;
  onSeen: (table: Table) => void;
};

const rowsText = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
const newId = () => crypto.randomUUID().slice(0, 8);
/** Wide enough for a table. Below it, each row is a card. */
const WIDE = 620;
const AT_ONCE = 100;

const subjectOf = (table: Table): Subject => ({
  kind: "text",
  title: `Table: ${table.name}`,
  sourceId: null,
  picture: null,
  text: `The table "${table.name}", id ${table.id}, with ${rowsText(table.rows.length)}. Its columns: ${table.columns.map((c) => c.name).join(", ")}. Read its rows with read_table.`.slice(
    0,
    MAX_PASSAGE,
  ),
});

/** `shown` is the id of a table, or "all" for the list. */
export function TablesPanel({
  tables,
  deleted,
  shown,
  onShow,
  onSuggest,
  ...actions
}: TableActions & {
  tables: Table[];
  deleted: Pick<Table, "id" | "name">[];
  shown: string | null;
  onShow: (id: string | null) => void;
  /** Writes into the prompt box. The user sends it. */
  onSuggest: () => void;
}) {
  // Keeps its content while it slides away.
  const [last, setLast] = useState(shown);
  if (shown && shown !== last) setLast(shown);
  const table = tables.find((t) => t.id === last);
  return (
    <Sheet open={!!shown} onOpenChange={(open) => !open && onShow(null)}>
      <SheetContent defaultWidth={960} maxWidth={1280} resizable>
        <SheetHeader>
          <SheetTitle>{table?.name ?? "Tables"}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {table ? (
            <OneTable
              key={table.id}
              table={table}
              onBack={() => onShow("all")}
              {...actions}
              onDelete={(t) => {
                onShow("all");
                actions.onDelete(t);
              }}
            />
          ) : (
            <AllTables
              tables={tables}
              deleted={deleted}
              onShow={onShow}
              onSuggest={onSuggest}
              {...actions}
            />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function AllTables({
  tables,
  deleted,
  onShow,
  onSuggest,
  onNew,
  onRestore,
}: TableActions & {
  tables: Table[];
  deleted: Pick<Table, "id" | "name">[];
  onShow: (id: string) => void;
  onSuggest: () => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const make = async () => {
    if (!name?.trim() || saving) return;
    setSaving(true);
    await onNew(name.trim(), [{ name: "Name", kind: "text" }]).then(onShow, () => {});
    setSaving(false);
  };
  return (
    <div className="flex flex-col gap-6 pb-8">
      {!tables.length && name === null && (
        <EmptyState
          variant="first-use"
          icon={<TableIcon size={20} />}
          heading="No tables yet"
          description="For things that pile up, such as a practice log, prices or words you miss. Ask the agent, or start one yourself."
        >
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={onSuggest}>
              Ask the agent for one
            </Button>
            <Button onClick={() => setName("")}>Start an empty one</Button>
          </div>
        </EmptyState>
      )}
      {name !== null ? (
        <form
          className="flex flex-col gap-3 rounded-xl border border-line-2 bg-raised p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void make();
          }}
        >
          <Field label="Name of the table">
            <Input
              autoFocus
              aria-label="Name of the table"
              value={name}
              onValueChange={setName}
              maxLength={MAX_NAME}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={!name.trim() || saving}>
              Make it
            </Button>
            <Button onClick={() => setName(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        !!tables.length && (
          <Button
            className="self-start"
            leadingIcon={<PlusIcon size={16} />}
            onClick={() => setName("")}
          >
            New table
          </Button>
        )
      )}
      {!!tables.length && (
        <ul className="flex flex-col gap-2">
          {tables.map((t) => {
            const fresh = t.rows.filter((r) => r.fresh).length;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onShow(t.id)}
                  className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-line-2 bg-raised p-4 text-left outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-[16px] leading-5 font-medium break-words [overflow-wrap:anywhere]">
                      {t.name}
                    </span>
                    <span className="truncate text-[14px] leading-5 text-fg-2">
                      {[rowsText(t.rows.length), ...t.columns.map((c) => c.name)].join(" · ")}
                    </span>
                  </span>
                  {!!fresh && <Badge tone="info">{`${fresh} new`}</Badge>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!!deleted.length && (
        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-[15px] font-medium">Recently deleted</h3>
          <p className="text-[14px] text-fg-2">{`Gone for good after ${KEEP_DELETED_DAYS} days.`}</p>
          <ul>
            {deleted.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-[15px]">{t.name}</span>
                <Button aria-label={`Restore ${t.name}`} onClick={() => onRestore(t)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <span className="text-[14px] leading-5 break-words text-fg-2">{label}</span>
    {children}
  </div>
);

type Editing = { row: string; column: string } | null;

function columnsOf(
  table: Table,
  {
    draft,
    editing,
    onEditing,
    onDrop,
    onSet,
    onRemove,
  }: {
    /** A new row, until its first field is filled. */
    draft: Row | null;
    editing: Editing;
    onEditing: (next: Editing) => void;
    onDrop: () => void;
    onSet: (row: Row, column: Column, value: Cell) => void;
    onRemove: (row: Row) => void;
  },
): SortableColumn<Row>[] {
  return [
    ...table.columns.map((column, i): SortableColumn<Row> => ({
      key: column.id,
      header: column.name,
      numeric: column.kind === "number",
      sortValue: (r) => r.cells[column.id],
      className: "h-11 py-1",
      cell: (row) => (
        <span className="flex items-center gap-2">
          <TableCell
            column={column}
            row={row}
            name={nameOf(table, row)}
            editing={editing?.row === row.id && editing.column === column.id}
            onOpen={() => onEditing({ row: row.id, column: column.id })}
            onClose={() => {
              onEditing(null);
              if (row === draft) onDrop();
            }}
            onSet={(value, next) => {
              const after = next ? table.columns[i + next] : undefined;
              const lost = row === draft && value === null;
              onEditing(after && !lost ? { row: row.id, column: after.id } : null);
              onSet(row, column, value);
            }}
          />
          {!i && row.fresh && <Badge tone="info">New</Badge>}
        </span>
      ),
    })),
    {
      key: "delete",
      header: <span className="sr-only">Delete</span>,
      label: "Delete",
      sortable: false,
      width: 52,
      cell: (row) =>
        row !== draft && (
          <IconButton
            size="sm"
            label={`Delete ${nameOf(table, row) || "this row"}`}
            onClick={() => onRemove(row)}
          >
            <TrashIcon size={16} />
          </IconButton>
        ),
    },
  ];
}

function OneTable({
  table,
  onBack,
  onEdit,
  onDelete,
  onSeen,
}: TableActions & { table: Table; onBack: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWide(entry!.contentRect.width >= WIDE));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  // New marks stay for as long as the table is open.
  const latest = useRef({ table, onSeen });
  useEffect(() => {
    latest.current = { table, onSeen };
  });
  useEffect(
    () => () => {
      const now = latest.current;
      if (now.table.rows.some((r) => r.fresh)) now.onSeen(now.table);
    },
    [],
  );

  const [view, setView] = useState<"table" | "chart">("table");
  const [managing, setManaging] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState>(null);
  /** The row whose form is open. A new one is not saved yet. */
  const [form, setForm] = useState<Row | "new" | null>(null);
  const [draft, setDraft] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [limit, setLimit] = useState(AT_ONCE);
  const [chart, setChart] = useState<Partial<Chart>>({});

  const { columns } = table;
  const by = columns.find((c) => c.kind === "choice" && c.choices.length);
  const rows = table.rows.filter(
    (r) =>
      (!filter || !by || r.cells[by.id] === filter) && (!query.trim() || matches(table, r, query)),
  );
  const narrowed = !!filter || !!query.trim();
  const sums = sumsOf(columns, rows);
  const { numbers, bys } = chartColumns(columns);
  const canChart = !!numbers.length && !!bys.length;
  const shownChart = {
    number: (numbers.find((c) => c.id === chart.number) ?? numbers[0])?.id ?? "",
    by: (bys.find((c) => c.id === chart.by) ?? bys[0])?.id ?? "",
  };

  const addRow = () => {
    setView("table");
    if (!wide) return setForm("new");
    setFilter(null);
    setQuery("");
    setSort(null);
    const row = { id: newId(), cells: {}, fresh: false };
    setDraft(row);
    setEditing({ row: row.id, column: columns[0]!.id });
  };
  const setCell = (row: Row, column: Column, value: Cell) => {
    if (row === draft) {
      setDraft(null);
      if (value !== null)
        onEdit(
          table,
          [{ do: "add row", id: row.id, cells: { [column.id]: value }, at: 0 }],
          "Row added",
        );
      return;
    }
    if (value === (row.cells[column.id] ?? null)) return;
    onEdit(
      table,
      [{ do: "set cells", id: row.id, cells: { [column.id]: value } }],
      `Changed ${column.name}`,
    );
  };
  const removeRow = (row: Row) =>
    onEdit(table, [{ do: "remove row", id: row.id }], `Deleted ${nameOf(table, row) || "the row"}`);

  const cells = columnsOf(table, {
    draft,
    editing,
    onEditing: setEditing,
    onDrop: () => setDraft(null),
    onSet: setCell,
    onRemove: removeRow,
  });
  // Sorted before they are cut, so the first hundred are the right ones.
  const sorted = useSortedRows(rows, cells, sort);
  const visible = sorted.slice(0, limit);

  return (
    <div ref={box} className="@container flex min-w-0 flex-col gap-5 pb-8">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" leadingIcon={<ArrowLeftIcon size={16} />} onClick={onBack}>
          All tables
        </Button>
        <Button variant="primary" leadingIcon={<PlusIcon size={16} />} onClick={addRow}>
          Add a row
        </Button>
        <Button
          leadingIcon={<ColumnsIcon size={16} />}
          aria-expanded={managing}
          onClick={() => setManaging(!managing)}
        >
          Columns
        </Button>
        <AskAboutButton label="Ask about it" subjects={[subjectOf(table)]} />
      </div>
      {managing && (
        <Columns
          table={table}
          onEdit={(edits, said) => onEdit(table, edits, said)}
          onDelete={() => onDelete(table)}
          onClose={() => setManaging(false)}
        />
      )}
      {!!table.rows.length && (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <Sum name={narrowed ? "shown" : "in all"} value={rowsText(rows.length)} />
            {sums.map(({ column, average, low, high }) => (
              <Sum
                key={column.id}
                name={`${column.name} on average${low === high ? "" : `, ${numberText(low, column.unit)} to ${numberText(high, column.unit)}`}`}
                value={numberText(Math.round(average * 10) / 10, column.unit)}
              />
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-3">
            <div className="max-w-[300px] min-w-0 flex-1 basis-52">
              <SearchField
                value={query}
                onValueChange={setQuery}
                shortcut={false}
                aria-label="Search in this table"
                placeholder="Search in this table"
              />
            </div>
            {canChart && (
              <SegmentedControl
                aria-label="Show as"
                value={view}
                onValueChange={(next) => setView(next === "chart" ? "chart" : "table")}
              >
                <SegmentedControlItem value="table" icon={<TableIcon size={16} />}>
                  Table
                </SegmentedControlItem>
                <SegmentedControlItem value="chart" icon={<ChartBarIcon size={16} />}>
                  Chart
                </SegmentedControlItem>
              </SegmentedControl>
            )}
          </div>
          {by && (
            <ChoiceChips
              multiple={false}
              aria-label={by.name}
              value={filter ? [filter] : []}
              onValueChange={([next]) => setFilter(next ?? null)}
            >
              {by.choices.map((choice) => (
                <ChoiceChip
                  key={choice}
                  value={choice}
                  count={table.rows.filter((r) => r.cells[by.id] === choice).length}
                >
                  {choice}
                </ChoiceChip>
              ))}
            </ChoiceChips>
          )}
        </>
      )}
      {view === "chart" && canChart ? (
        <div className="flex min-w-0 flex-col gap-5 rounded-xl border border-line-2 bg-raised p-4">
          <div className="flex flex-wrap gap-3">
            <Pick
              label="Show"
              columns={numbers}
              value={shownChart.number}
              onPick={(number) => setChart({ ...chart, number })}
            />
            <Pick
              label="By"
              columns={bys}
              value={shownChart.by}
              onPick={(next) => setChart({ ...chart, by: next })}
            />
          </div>
          <TableChart table={table} rows={rows} chart={shownChart} />
        </div>
      ) : !table.rows.length && !draft ? (
        <EmptyState
          heading="No rows yet"
          description="Add one, or tell the agent what belongs here."
        />
      ) : !rows.length && !draft ? (
        <p className="text-[15px] leading-6 text-fg-2">No row fits what you picked.</p>
      ) : wide ? (
        <>
          <SortableTable
            caption={table.name}
            columns={cells}
            rows={draft ? [draft, ...visible] : visible}
            getRowId={(r) => r.id}
            sort={sort}
            onSortChange={setSort}
            minWidth={columns.length * 110 + 52}
          />
          <p className="text-[14px] text-fg-2">Press a cell to change it. Press a title to sort.</p>
        </>
      ) : (
        wide === false && (
          <ul className="flex flex-col gap-2">
            {visible.map((row) => (
              <li key={row.id}>
                <RowCard table={table} row={row} onOpen={() => setForm(row)} />
              </li>
            ))}
          </ul>
        )
      )}
      {view === "table" && sorted.length > limit && (
        <Button className="self-center" onClick={() => setLimit(limit + AT_ONCE)}>
          {`Show ${Math.min(AT_ONCE, sorted.length - limit)} more of ${sorted.length}`}
        </Button>
      )}
      <Sheet open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <SheetContent defaultWidth={480} maxWidth={720} resizable>
          <SheetHeader>
            <SheetTitle>
              {form === "new" ? "New row" : (form && nameOf(table, form)) || "Row"}
            </SheetTitle>
          </SheetHeader>
          <SheetBody>
            {form && (
              <RowForm
                key={form === "new" ? "new" : form.id}
                columns={columns}
                row={form === "new" ? null : form}
                onCancel={() => setForm(null)}
                onDelete={
                  form === "new"
                    ? undefined
                    : () => {
                        removeRow(form);
                        setForm(null);
                      }
                }
                onSave={(filled) => {
                  const isNew = form === "new";
                  const edit: Edit = isNew
                    ? { do: "add row", id: newId(), cells: filled, at: 0 }
                    : { do: "set cells", id: form.id, cells: filled };
                  if (isNew || Object.keys(filled).length)
                    onEdit(table, [edit], isNew ? "Row added" : "Saved");
                  if (isNew) {
                    setFilter(null);
                    setQuery("");
                  }
                  setForm(null);
                }}
              />
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const Sum = ({ name, value }: { name: string; value: string }) => (
  <div className="flex min-w-0 flex-col-reverse">
    <dt className="text-[14px] leading-5 break-words [overflow-wrap:anywhere] text-fg-2">{name}</dt>
    <dd className="text-[22px] leading-7 font-medium break-words tabular-nums">{value}</dd>
  </div>
);

function Pick({
  label,
  columns,
  value,
  onPick,
}: {
  label: string;
  columns: Column[];
  value: string;
  onPick: (id: string) => void;
}) {
  const items = columns.map((c) => ({ value: c.id, label: c.name }));
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="text-[14px] text-fg-2">{label}</span>
      <div className="w-44 min-w-0">
        <Select items={items} value={value} onValueChange={(next) => next && onPick(next)}>
          <SelectTrigger aria-label={label} />
          <SelectPopup alignItemWithTrigger={false}>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
    </div>
  );
}

/** Everything but the name of a row, in one line. */
const restOf = ({ columns }: Table, { cells }: Row) =>
  columns
    .slice(1)
    .flatMap((c) => {
      const value = cells[c.id];
      if (value == null || value === false) return [];
      const text = cellText(c, value);
      // A number with a unit says what it is.
      return [
        c.kind === "tick" ? c.name : c.kind === "number" && !c.unit ? `${c.name} ${text}` : text,
      ];
    })
    .join(" · ");

function RowCard({ table, row, onOpen }: { table: Table; row: Row; onOpen: () => void }) {
  const rest = restOf(table, row);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full min-w-0 flex-col gap-1 rounded-xl border border-line-2 bg-raised p-3.5 text-left outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="line-clamp-3 min-w-0 text-[16px] leading-6 font-medium break-words [overflow-wrap:anywhere]">
          {nameOf(table, row) || "No name"}
        </span>
        {row.fresh && <Badge tone="info">New</Badge>}
      </span>
      {rest && (
        <span className="line-clamp-3 text-[14px] leading-5 break-words [overflow-wrap:anywhere] text-fg-2">
          {rest}
        </span>
      )}
    </button>
  );
}

/** What was typed, as this column keeps it, or why it cannot. */
function read(column: Column, typed: string): { value: Cell } | { problem: string } {
  try {
    return { value: toCell(column, typed) };
  } catch (error) {
    return { problem: (error as Error).message };
  }
}
const asTyped = (value: Cell | undefined) => (value == null ? "" : String(value));
const TYPE: Partial<Record<ColumnKind, string>> = { day: "date", link: "url" };

/** Shows a value, and becomes a field when it is pressed. */
function TableCell({
  column,
  row,
  name,
  editing,
  onOpen,
  onClose,
  onSet,
}: {
  column: Column;
  row: Row;
  name: string;
  editing: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** `next` is 1 or -1 to go on to the field beside it. */
  onSet: (value: Cell, next?: 1 | -1) => void;
}) {
  const value = row.cells[column.id];
  const label = `${column.name}, ${name || "new row"}`;
  if (column.kind === "tick")
    return (
      <Checkbox
        aria-label={label}
        checked={value === true}
        disabled={!name}
        onCheckedChange={(on) => onSet(on)}
      />
    );
  if (editing)
    return column.kind === "choice" ? (
      <div className="w-36">
        <ChoiceSelect
          column={column}
          value={value}
          label={label}
          open
          onClose={onClose}
          onPick={(next) => onSet(next)}
        />
      </div>
    ) : (
      <CellInput column={column} value={value} label={label} onClose={onClose} onSet={onSet} />
    );
  const text = cellText(column, value);
  return (
    <>
      <button
        type="button"
        aria-label={`${label}: ${text || "empty"}`}
        onClick={onOpen}
        className={`-mx-1.5 min-h-8 min-w-0 flex-1 rounded-md px-1.5 text-[14px] leading-5 outline-none hover:bg-active focus-visible:outline-1 focus-visible:outline-fg-3 focus-visible:outline-solid ${column.kind === "number" ? "text-end tabular-nums" : "text-start"}`}
      >
        {text ? (
          column.kind === "choice" ? (
            <Badge>{text}</Badge>
          ) : (
            <span className="line-clamp-2 break-words [overflow-wrap:anywhere]">{text}</span>
          )
        ) : (
          <span className="text-fg-3">Empty</span>
        )}
      </button>
      {column.kind === "link" && text && (
        <IconButton
          size="sm"
          label={`Open ${text}`}
          onClick={() => window.open(String(value), "_blank", "noopener")}
        >
          <ArrowSquareOutIcon size={16} />
        </IconButton>
      )}
    </>
  );
}

function CellInput({
  column,
  value,
  label,
  onClose,
  onSet,
}: {
  column: Column;
  value: Cell | undefined;
  label: string;
  onClose: () => void;
  onSet: (value: Cell, next?: 1 | -1) => void;
}) {
  const [typed, setTyped] = useState(asTyped(value));
  const [problem, setProblem] = useState<string | null>(null);
  // Leaving the field after Enter or Escape must not save a second time.
  const over = useRef(false);
  const save = (next?: 1 | -1) => {
    if (over.current) return;
    const result = read(column, typed);
    if ("problem" in result) return setProblem(result.problem);
    over.current = true;
    onSet(result.value, next);
  };
  return (
    <span
      // The field takes the width that the column has, so nothing jumps.
      className={`flex w-0 flex-col gap-1 ${column.kind === "number" ? "min-w-[max(100%,5rem)]" : "min-w-[max(100%,9rem)]"}`}
    >
      <Input
        autoFocus
        size="sm"
        aria-label={label}
        type={TYPE[column.kind] ?? "text"}
        inputMode={column.kind === "number" ? "decimal" : undefined}
        maxLength={MAX_CELL}
        value={typed}
        invalid={!!problem}
        onFocus={(e) => column.kind !== "day" && e.currentTarget.select()}
        onValueChange={(next) => {
          setTyped(next);
          setProblem(null);
        }}
        onBlur={() => save()}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") save();
          if (e.key === "Tab") {
            e.preventDefault();
            save(e.shiftKey ? -1 : 1);
          }
          if (e.key === "Escape") {
            // The panel would close as well.
            e.stopPropagation();
            over.current = true;
            onClose();
          }
        }}
      />
      {problem && (
        <span role="alert" className="text-[13px] leading-4 whitespace-normal text-danger">
          {problem}
        </span>
      )}
    </span>
  );
}

const NONE = "";

function ChoiceSelect({
  column,
  value,
  label,
  open,
  onPick,
  onClose,
}: {
  column: Column;
  value: Cell | undefined;
  label: string;
  open?: boolean;
  onPick: (value: string | null) => void;
  onClose?: () => void;
}) {
  const items = [
    { value: NONE, label: "Empty" },
    ...column.choices.map((c) => ({ value: c, label: c })),
  ];
  return (
    <Select
      items={items}
      value={asTyped(value)}
      defaultOpen={open}
      onOpenChange={(isOpen) => !isOpen && onClose?.()}
      onValueChange={(next) => onPick(next || null)}
    >
      <SelectTrigger aria-label={label} />
      <SelectPopup alignItemWithTrigger={false}>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** All of one row, for a phone. */
function RowForm({
  columns,
  row,
  onSave,
  onCancel,
  onDelete,
}: {
  columns: Column[];
  row: Row | null;
  /** Only what changed. */
  onSave: (cells: Record<string, Cell>) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const save = () => {
    const cells: Record<string, Cell> = {};
    const wrong: Record<string, string> = {};
    for (const column of columns) {
      const text = typed[column.id];
      if (text === undefined) continue;
      const result = read(column, text);
      if ("problem" in result) wrong[column.id] = result.problem;
      else cells[column.id] = result.value;
    }
    const first = columns[0]!;
    if ((typed[first.id] ?? asTyped(row?.cells[first.id])).trim() === "")
      wrong[first.id] = `Fill in "${first.name}", so you can find this row again.`;
    setProblems(wrong);
    if (!Object.keys(wrong).length) onSave(cells);
  };
  return (
    <form
      className="flex flex-col gap-4 pb-8"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {columns.map((column) => {
        const value = typed[column.id] ?? asTyped(row?.cells[column.id]);
        const set = (next: string) => {
          setTyped({ ...typed, [column.id]: next });
          if (problems[column.id]) setProblems({ ...problems, [column.id]: "" });
        };
        const problem = problems[column.id];
        if (column.kind === "tick")
          return (
            <Checkbox
              key={column.id}
              label={column.name}
              checked={value === "true"}
              onCheckedChange={(on) => set(String(on))}
            />
          );
        return (
          <Field key={column.id} label={column.name}>
            {column.kind === "choice" ? (
              <ChoiceSelect
                column={column}
                value={value}
                label={column.name}
                onPick={(next) => set(next ?? "")}
              />
            ) : column.kind === "text" ? (
              <Textarea
                aria-label={column.name}
                minRows={1}
                maxLength={MAX_CELL}
                value={value}
                onValueChange={set}
              />
            ) : (
              <Input
                aria-label={column.name}
                type={TYPE[column.kind] ?? "text"}
                inputMode={column.kind === "number" ? "decimal" : undefined}
                suffix={column.unit || undefined}
                invalid={!!problem}
                value={value}
                onValueChange={set}
              />
            )}
            {problem && (
              <p role="alert" className="text-[14px] leading-5 break-words text-danger">
                {problem}
              </p>
            )}
          </Field>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary">
          Save
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
        {onDelete && (
          <Button variant="ghost" leadingIcon={<TrashIcon size={16} />} onClick={onDelete}>
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}

function Columns({
  table,
  onEdit,
  onDelete,
  onClose,
}: {
  table: Table;
  onEdit: (edits: Edit[], said: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState(table.name);
  return (
    <section
      aria-label="Columns"
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line-2 bg-raised p-4"
    >
      <ul className="flex flex-col gap-1">
        {table.columns.map((column, i) => (
          <li key={column.id} className="border-b border-line pb-1 last:border-0">
            {open === column.id ? (
              <ColumnForm
                column={column}
                columns={table.columns}
                onCancel={() => setOpen(null)}
                onSave={({ name: next, unit, choices, mine }) => {
                  onEdit(
                    [{ do: "set column", id: column.id, name: next, unit, choices, mine }],
                    `Changed ${next}`,
                  );
                  setOpen(null);
                }}
              />
            ) : (
              <div className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 text-[15px] leading-5 break-words [overflow-wrap:anywhere]">
                  {column.name}
                  <span className="text-[14px] text-fg-2">
                    {` · ${[COLUMN_KINDS[column.kind], column.unit, column.mine && "only you fill it"].filter(Boolean).join(", ")}`}
                  </span>
                </span>
                <IconButton
                  size="sm"
                  label={`Change ${column.name}`}
                  onClick={() => setOpen(column.id)}
                >
                  <PencilSimpleIcon size={16} />
                </IconButton>
                {!!i && (
                  <IconButton
                    size="sm"
                    label={`Delete the column ${column.name}`}
                    onClick={() =>
                      onEdit([{ do: "remove column", id: column.id }], `Deleted ${column.name}`)
                    }
                  >
                    <TrashIcon size={16} />
                  </IconButton>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {open === "new" ? (
        <ColumnForm
          columns={table.columns}
          onCancel={() => setOpen(null)}
          onSave={(column) => {
            onEdit([{ do: "add column", id: newId(), column }], `Added ${column.name}`);
            setOpen(null);
          }}
        />
      ) : (
        table.columns.length < MAX_COLUMNS && (
          <Button
            className="self-start"
            leadingIcon={<PlusIcon size={16} />}
            onClick={() => setOpen("new")}
          >
            Add a column
          </Button>
        )
      )}
      <form
        className="flex flex-wrap items-end gap-2 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== table.name)
            onEdit([{ do: "rename", name: name.trim() }], "Renamed");
        }}
      >
        <div className="min-w-0 flex-1 basis-52">
          <Field label="Name of the table">
            <Input
              aria-label="Name of the table"
              value={name}
              onValueChange={setName}
              maxLength={MAX_NAME}
            />
          </Field>
        </div>
        <Button type="submit" disabled={!name.trim() || name.trim() === table.name}>
          Rename
        </Button>
      </form>
      <div className="flex flex-wrap justify-between gap-2">
        <Button onClick={onClose}>Done</Button>
        <TwoStepConfirm
          variant="ghost"
          confirmLabel="Delete it?"
          confirmedLabel="Deleted"
          onConfirm={onDelete}
        >
          Delete this table
        </TwoStepConfirm>
      </div>
    </section>
  );
}

const kinds = Object.keys(COLUMN_KINDS) as ColumnKind[];

function ColumnForm({
  column,
  columns,
  onSave,
  onCancel,
}: {
  column?: Column;
  columns: Column[];
  onSave: (column: Required<NewColumn> & { mine: boolean }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(column?.name ?? "");
  const [kind, setKind] = useState<ColumnKind>(column?.kind ?? "text");
  const [unit, setUnit] = useState(column?.unit ?? "");
  const [choices, setChoices] = useState(column?.choices.join(", ") ?? "");
  const [mine, setMine] = useState(column?.mine ?? false);
  const taken = columns.some(
    (c) => c !== column && c.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const list = [...new Set(choices.split(/[,、\n]/).map((c) => c.trim().slice(0, 40)))]
    .filter(Boolean)
    .slice(0, 30);
  return (
    <form
      aria-label={column ? `Change ${column.name}` : "New column"}
      className="flex flex-col gap-4 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || taken) return;
        onSave({
          name: name.trim(),
          kind,
          unit: kind === "number" ? unit.trim() : "",
          choices: kind === "choice" ? list : [],
          mine,
        });
      }}
    >
      <Field label="Name of the column">
        <Input
          autoFocus
          aria-label="Name of the column"
          value={name}
          invalid={taken}
          onValueChange={setName}
          maxLength={MAX_NAME}
        />
        {taken && (
          <p className="text-[14px] text-danger">There is a column with this name already.</p>
        )}
      </Field>
      {!column && (
        <Field label="What goes in it">
          <ChoiceChips
            multiple={false}
            clearable={false}
            aria-label="What goes in it"
            value={[kind]}
            onValueChange={([next]) => next && setKind(next as ColumnKind)}
          >
            {kinds.map((k) => (
              <ChoiceChip key={k} value={k}>
                {COLUMN_KINDS[k]}
              </ChoiceChip>
            ))}
          </ChoiceChips>
        </Field>
      )}
      {kind === "choice" && (
        <Field label="The choices, with a comma between">
          <Input
            aria-label="The choices, with a comma between"
            placeholder="Good, Bad"
            value={choices}
            onValueChange={setChoices}
          />
        </Field>
      )}
      {kind === "number" && (
        <Field label="Unit, if it has one">
          <div className="w-32">
            <Input
              aria-label="Unit, if it has one"
              placeholder="min, km, $"
              value={unit}
              onValueChange={setUnit}
              maxLength={10}
            />
          </div>
        </Field>
      )}
      <Checkbox
        label="Only I fill this in"
        description="The agent leaves it alone, unless you ask."
        checked={mine}
        onCheckedChange={setMine}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!name.trim() || taken}>
          {column ? "Save" : "Add"}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

/** What the cards under the answers need to know about the tables of this space. */
export type TablesPlace = {
  all: Table[];
  onOpen: (id: string) => void;
  onUndo: (changes: string[]) => void;
};

const SHOWN_ROWS = 3;

/** What the agent did with a table, its newest rows, or a chart. */
export function TableCard({
  card,
  table,
  onUndo,
}: {
  card: CardOf<"table">;
  table: Table | undefined;
  onUndo: TablesPlace["onUndo"];
}) {
  if (!table) return <p className="text-[15px] leading-6 text-fg-2">This table was deleted.</p>;
  const can = card.changes.filter((c) => table.undoable.includes(c));
  const taken = !!card.changes.length && !can.length;
  const fresh = table.rows.filter((r) => r.fresh);
  const rows = card.changes.length ? fresh : table.rows;
  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {card.chart ? (
        <TableChart table={table} rows={table.rows} chart={card.chart} />
      ) : (
        !taken &&
        !!rows.length && (
          <ul className="flex flex-col divide-y divide-line">
            {rows.slice(-SHOWN_ROWS).map((row) => (
              <li key={row.id} className="flex flex-col gap-0.5 py-2 first:pt-0">
                <span className="text-[16px] leading-6 break-words [overflow-wrap:anywhere]">
                  {nameOf(table, row)}
                </span>
                <span className="text-[14px] leading-5 break-words [overflow-wrap:anywhere] text-fg-2">
                  {restOf(table, row)}
                </span>
              </li>
            ))}
          </ul>
        )
      )}
      {!!card.done.length && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[15px] leading-6">
            {card.done.join(", ")}
            {taken && <span className="text-fg-2"> · taken back, or too long ago to undo</span>}
          </p>
          {!!can.length && <Button onClick={() => onUndo(can)}>Undo</Button>}
        </div>
      )}
    </div>
  );
}
