import { BookOpenIcon } from "@phosphor-icons/react/dist/csr/BookOpen";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/csr/BookmarkSimple";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { BrowserIcon } from "@phosphor-icons/react/dist/csr/Browser";
import { CodeIcon } from "@phosphor-icons/react/dist/csr/Code";
import { DatabaseIcon } from "@phosphor-icons/react/dist/csr/Database";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { FolderIcon } from "@phosphor-icons/react/dist/csr/Folder";
import { HardDrivesIcon } from "@phosphor-icons/react/dist/csr/HardDrives";
import { LockIcon } from "@phosphor-icons/react/dist/csr/Lock";
import { NetworkIcon } from "@phosphor-icons/react/dist/csr/Network";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { UserIcon } from "@phosphor-icons/react/dist/csr/User";
import { Handle, type Node, Position, ReactFlow } from "@xyflow/react";
import { useState, useSyncExternalStore } from "react";
import type { CardOf, KeptCard } from "../../shared/cards.ts";
import type { Source, Subject, Turn } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";
import { Arrive } from "./arrive.tsx";
import { Button } from "@/components/ui/button";
import { type SortableColumn, SortableTable } from "@/components/ui/sortable-table";
import { Stepper, StepperStep } from "@/components/ui/stepper";
import { LightboxTrigger } from "@/components/ui/lightbox";
import { AskAboutButton } from "./subjects.tsx";
import { api } from "./api.ts";
import { WhereButton } from "./go-to-source.tsx";
import { PictureViewer } from "./pictures.tsx";
import { depths } from "./depths.ts";
import { Markdown } from "./markdown.tsx";
import { ExerciseCard, type ExercisesPlace } from "./exercises.tsx";
import { ClaimList, ClaimsBadge } from "./claims.tsx";
import { TableCard, type TablesPlace } from "./tables.tsx";
import { judgeOf, ResultBadge, ReviewPoints } from "./review.tsx";

type Ask = ((question: string, about?: Subject[]) => void) | undefined;
/** Gives the way to open a source, or nothing when it is not in this library anymore. */
export type OpenSource = (id: string) => (() => void) | undefined;

export function Cards({
  turn,
  fresh,
  onAsk,
  kept,
  onKeep,
  planOf,
  tick,
  exercises,
  tables,
  openSource,
}: {
  turn: Turn;
  /** The cards came in while the page was open. */
  fresh: boolean;
  onAsk: Ask;
  /** The cards that are in the library, by their id. */
  kept: Map<string | null, Source>;
  /** Missing while the answer is still being written. */
  onKeep?: (at: number) => void;
  /** The plan as it is now. */
  planOf: (card: CardOf<"roadmap">) => React.ReactNode;
  /** What a review offers to do with its task. */
  tick: (card: CardOf<"review">) => React.ReactNode;
  exercises: ExercisesPlace;
  tables: TablesPlace;
  openSource: OpenSource;
}) {
  return turn.cards.map((card, i) => {
    const id = `${turn.id}:${i}`;
    if (card.kind === "roadmap")
      return (
        <Arrive key={id} fresh={fresh}>
          {planOf(card)}
        </Arrive>
      );
    if (card.kind === "questions") return null;
    if (card.kind === "exercises")
      return (
        <Arrive key={id} fresh={fresh}>
          <ExerciseCard
            id={id}
            card={card}
            spaceId={turn.spaceId}
            locked={turn.status === "running"}
            pictureOf={(item) => pictureOf(turn.spaceId, item) || undefined}
            onAsk={onAsk}
            {...exercises}
          />
        </Arrive>
      );
    if (card.kind === "table") {
      const table = tables.all.find((t) => t.id === card.tableId);
      return (
        <Arrive key={id} fresh={fresh}>
          <Panel
            title={table?.name ?? card.title}
            action={
              table && (
                <Button className="shrink-0" onClick={() => tables.onOpen(table.id)}>
                  Open
                </Button>
              )
            }
          >
            <TableCard card={card} table={table} onUndo={tables.onUndo} />
          </Panel>
        </Arrive>
      );
    }
    if (card.kind === "claims")
      return (
        <Arrive key={id} fresh={fresh}>
          <Panel title={card.title} action={<ClaimsBadge claims={card.claims} />}>
            <ClaimList claims={card.claims} openSource={openSource} />
          </Panel>
        </Arrive>
      );
    if (card.kind === "review")
      return (
        <Arrive key={id} fresh={fresh}>
          <Panel title={card.title} action={<ResultBadge result={card.result} />}>
            <ReviewPoints card={card} by={judgeOf(turn)} />
            {tick(card)}
          </Panel>
        </Arrive>
      );
    const saved = kept.get(id);
    const keep = saved ? (
      <div className="max-w-1/2 min-w-0">
        <WhereButton source={saved} />
      </div>
    ) : (
      onKeep && (
        <Button
          className="shrink-0"
          leadingIcon={<BookmarkSimpleIcon size={16} />}
          onClick={() => onKeep(i)}
        >
          Save
        </Button>
      )
    );
    return (
      <Arrive key={id} fresh={fresh}>
        <CardView
          id={id}
          card={card}
          spaceId={turn.spaceId}
          onAsk={onAsk}
          action={keep}
          openSource={openSource}
        />
      </Arrive>
    );
  });
}

/** The id is the card's own, so steps stay where you were in the conversation and in the library. */
export function CardView({
  id,
  card,
  spaceId,
  onAsk,
  action,
  openSource,
}: {
  id: string;
  card: KeptCard;
  spaceId: string;
  onAsk?: Ask;
  openSource?: OpenSource;
  action?: React.ReactNode;
}) {
  switch (card.kind) {
    case "steps":
      return (
        <Steps
          id={id}
          card={card}
          spaceId={spaceId}
          onAsk={onAsk}
          action={action}
          openSource={openSource}
        />
      );
    case "map":
      return <PartsMap card={card} spaceId={spaceId} onAsk={onAsk} action={action} />;
    case "comparison":
      return <Comparison card={card} action={action} />;
  }
}

function Panel({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-5 rounded-2xl border border-line-2 bg-raised p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 py-1 text-[20px] leading-6 font-medium">{title}</h3>
        {action}
      </div>
      {children}
      {note && <p className="text-[14px] leading-5 text-fg-2">{note}</p>}
    </section>
  );
}

/** A picture drawn by the agent runs as an image, so nothing inside it can act on the page. */
const pictureOf = (
  spaceId: string,
  { drawing, sourceId, picture }: { drawing?: string; sourceId?: string; picture?: number },
) =>
  drawing
    ? `data:image/svg+xml,${encodeURIComponent(drawing)}`
    : sourceId && api.picture(spaceId, sourceId, picture);

/** A drawing says its own shape, so it gets a box that fits it before it is there. */
const shapeOf = (drawing?: string) => {
  const [, width, height] =
    drawing?.match(/viewBox=["'][-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/) ?? [];
  return Number(width) && Number(height) ? `${width} / ${height}` : undefined;
};

function Cover({ sourceId, spaceId }: { sourceId?: string; spaceId: string }) {
  const [broken, setBroken] = useState(false);
  if (!sourceId || broken) return null;
  return (
    <img
      src={api.picture(spaceId, sourceId)}
      alt=""
      onError={() => setBroken(true)}
      className="h-[68px] w-full object-cover"
    />
  );
}

function Steps({
  id,
  card,
  spaceId,
  onAsk,
  action,
  openSource,
}: {
  id: string;
  card: CardOf<"steps">;
  spaceId: string;
  onAsk: Ask;
  action: React.ReactNode;
  openSource?: OpenSource;
}) {
  const key = `co-bench:step:${id}`;
  const [at, setAt] = useState(() => Number(localStorage.getItem(key)) || 0);
  const go = (step: number) => {
    localStorage.setItem(key, String(step));
    setAt(step);
  };
  const last = card.steps.length - 1;
  const [broken, setBroken] = useState<ReadonlySet<number>>(new Set());
  const subjects = card.steps.map((step, i): Subject => ({
    kind: "step",
    title: `Step ${i + 1}: ${step.title}`,
    sourceId: step.sourceId ?? null,
    picture: step.sourceId ? (step.picture ?? 0) : null,
    text: [
      `From the steps "${card.title}".`,
      step.text,
      step.drawing && `Its drawing, as SVG:\n${step.drawing}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  }));
  const pictures = card.steps.flatMap((step, i) => {
    const src = pictureOf(spaceId, step);
    return src && !broken.has(i)
      ? { i, src, alt: step.title, caption: step.title, about: subjects[i] }
      : [];
  });
  /** Where each step's picture is among all of them. */
  const shown = new Map(pictures.map(({ i }, place) => [i, place]));
  return (
    <Panel title={card.title} action={action}>
      {card.purpose && (
        <KeyValueList divided={false} labelWidth={150} className="text-[15px]!">
          <KeyValue label="Trains" truncate="none">
            {card.purpose.trains}
          </KeyValue>
          <KeyValue label="You need it for" truncate="none">
            {card.purpose.usedFor}
          </KeyValue>
          {card.purpose.ignore && (
            <KeyValue label="Don't worry about" truncate="none">
              {card.purpose.ignore}
            </KeyValue>
          )}
        </KeyValueList>
      )}
      <PictureViewer pictures={pictures}>
        <Stepper
          orientation="vertical"
          linear={false}
          value={at}
          onValueChange={go}
          aria-label={card.title}
        >
          {card.steps.map((step, i) => {
            const source = step.sourceId && openSource?.(step.sourceId);
            return (
              <StepperStep
                key={i}
                title={<span className="text-[16px] whitespace-normal">{step.title}</span>}
              >
                <div className="flex flex-col gap-3 pb-3">
                  {shown.has(i) && (
                    <LightboxTrigger
                      index={shown.get(i)!}
                      style={{ aspectRatio: shapeOf(step.drawing) }}
                      className={`w-full rounded-xl bg-white p-2 ${shapeOf(step.drawing) ? "max-h-[min(60dvh,440px)] min-h-40" : "h-72"}`}
                      // The component itself fills the box and cuts the rest off, such as the labels at the edge.
                      imgClassName="object-contain!"
                      onErrorCapture={() => setBroken((before) => new Set(before).add(i))}
                    />
                  )}
                  <Markdown text={step.text} />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" onClick={() => go(i + 1)}>
                      {i === last ? "Done" : "Done, next"}
                    </Button>
                    {source && (
                      <Button leadingIcon={<BooksIcon size={16} />} onClick={source}>
                        Open the source
                      </Button>
                    )}
                    <AskAboutButton subjects={[subjects[i]!]} />
                    {onAsk && (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          onAsk(`I'm stuck on step ${i + 1} of "${card.title}": ${step.title}.`, [
                            subjects[i]!,
                          ])
                        }
                      >
                        I'm stuck here
                      </Button>
                    )}
                  </div>
                </div>
              </StepperStep>
            );
          })}
        </Stepper>
      </PictureViewer>
      {at > last && (
        <output className="text-[16px]">
          All {card.steps.length} done. Open any step to see it again.
        </output>
      )}
    </Panel>
  );
}

const ICONS = {
  book: BookOpenIcon,
  browser: BrowserIcon,
  code: CodeIcon,
  database: DatabaseIcon,
  flag: FlagIcon,
  folder: FolderIcon,
  lock: LockIcon,
  network: NetworkIcon,
  pencil: PencilSimpleIcon,
  server: HardDrivesIcon,
  star: StarIcon,
  user: UserIcon,
};

type Part = CardOf<"map">["parts"][number];
type PartNode = Node<{
  part: Part;
  spaceId: string;
  picked: boolean;
  down: boolean;
  onPick: () => void;
}>;

function PartBox({ data: { part, spaceId, picked, down, onPick } }: { data: PartNode["data"] }) {
  const Icon = part.icon && ICONS[part.icon];
  return (
    <>
      <Handle type="target" position={down ? Position.Top : Position.Left} className="opacity-0!" />
      <button
        type="button"
        aria-pressed={picked}
        onClick={onPick}
        className={`nodrag nopan pointer-events-auto w-[138px] cursor-pointer overflow-hidden rounded-xl border bg-raised text-left text-fg outline-none transition-colors hover:bg-hover focus-visible:border-fg ${picked ? "border-fg" : "border-line-2"}`}
      >
        <Cover sourceId={part.sourceId} spaceId={spaceId} />
        <span className="block px-2.5 py-2">
          {Icon && !part.sourceId && <Icon size={20} className="mb-1.5" aria-hidden />}
          <span className="block truncate text-[15px] leading-5 font-medium">{part.name}</span>
          <span
            className={`block truncate text-[13px] leading-4 ${part.here ? "text-info" : "text-fg-2"}`}
          >
            {part.hint}
          </span>
        </span>
      </button>
      <Handle
        type="source"
        position={down ? Position.Bottom : Position.Right}
        className="opacity-0!"
      />
    </>
  );
}
const nodeTypes = { part: PartBox };

const narrow = matchMedia("(max-width: 640px)");
const useNarrow = () =>
  useSyncExternalStore(
    (changed) => {
      narrow.addEventListener("change", changed);
      return () => narrow.removeEventListener("change", changed);
    },
    () => narrow.matches,
  );

function PartsMap({
  card,
  spaceId,
  onAsk,
  action,
}: {
  card: CardOf<"map">;
  spaceId: string;
  onAsk: Ask;
  action: React.ReactNode;
}) {
  const { parts, links } = card;
  const [pickedId, setPickedId] = useState((parts.find((p) => p.here) ?? parts[0]!).id);
  const depth = depths(card);
  const levels = Map.groupBy(parts, (p) => depth.get(p.id)!);
  const down = useNarrow() || Math.max(...levels.keys()) > 3;
  const tall = parts.some((p) => p.sourceId) ? 124 : 88;
  const widest = Math.max(...[...levels.values()].map((l) => l.length));
  const picked = parts.find((p) => p.id === pickedId)!;
  const nodes = parts.map((part): PartNode => {
    const along = depth.get(part.id)!;
    const level = levels.get(along)!;
    const across = level.indexOf(part) - (level.length - 1) / 2;
    return {
      id: part.id,
      type: "part",
      position: down
        ? { x: across * 156, y: along * (tall + 36) }
        : { x: along * 178, y: across * (tall + 24) },
      data: {
        part,
        spaceId,
        down,
        picked: part.id === pickedId,
        onPick: () => setPickedId(part.id),
      },
    };
  });
  return (
    <Panel title={card.title} action={action}>
      <div
        style={{
          height: down ? (Math.max(...levels.keys()) + 1) * (tall + 36) : widest * (tall + 24) + 8,
        }}
      >
        <ReactFlow
          key={String(down)}
          nodes={nodes}
          edges={links.map(({ from, to }) => ({
            id: `${from} ${to}`,
            source: from,
            target: to,
            style: { stroke: "var(--fg-3)" },
          }))}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.01, maxZoom: 1 }}
          minZoom={0.2}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          panOnDrag={false}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <p aria-live="polite" className="min-w-52 flex-1 text-[16px] leading-6">
          <b className="font-medium">{picked.name}.</b> {picked.about}
        </p>
        {onAsk && (
          <Button onClick={() => onAsk(`Tell me more about ${picked.name}.`)}>Tell me more</Button>
        )}
      </div>
    </Panel>
  );
}

type Point = CardOf<"comparison">["points"][number];

const pointColumn: SortableColumn<Point> = {
  key: "point",
  header: <span className="sr-only">Point</span>,
  label: "Point",
  sortable: false,
  width: "26%",
  cell: (point) => <span className="whitespace-normal text-fg-2">{point.name}</span>,
};

const optionColumn = (option: string, at: number, pick?: string): SortableColumn<Point> => ({
  key: `option ${at}`,
  label: option,
  sortable: false,
  header: (
    <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-normal text-fg">
      {option}
      {option === pick && <Badge tone="success">My pick</Badge>}
    </span>
  ),
  cell: (point) => (
    <span className={`whitespace-normal ${pick && option !== pick ? "text-fg-2" : "text-fg"}`}>
      {point.values[at]}
    </span>
  ),
});

const Comparison = ({ card, action }: { card: CardOf<"comparison">; action: React.ReactNode }) => (
  <Panel title={card.title} note={card.note} action={action}>
    <SortableTable
      caption={card.title}
      className="[&_td]:h-auto! [&_td]:py-2.5! [&_td]:align-top [&_td]:text-[15px]! [&_td]:leading-5 [&_th]:h-auto! [&_th]:py-2! [&_th]:text-[15px]!"
      minWidth={card.options.length > 2 ? 480 : undefined}
      rows={card.points}
      getRowId={(point) => point.name}
      columns={[pointColumn, ...card.options.map((o, i) => optionColumn(o, i, card.pick))]}
    />
  </Panel>
);
