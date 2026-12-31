import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { BookOpenIcon } from "@phosphor-icons/react/dist/csr/BookOpen";
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/csr/BookmarkSimple";
import { BrowserIcon } from "@phosphor-icons/react/dist/csr/Browser";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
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
import { Fragment, useState, useSyncExternalStore } from "react";
import type { CardOf, KeptCard } from "../../shared/cards.ts";
import type { Turn } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxCard, CheckboxCardGroup } from "@/components/ui/checkbox-card";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";
import { type SortableColumn, SortableTable } from "@/components/ui/sortable-table";
import { Stepper, StepperStep } from "@/components/ui/stepper";
import { api } from "./api.ts";
import { depths } from "./depths.ts";
import { Markdown } from "./markdown.tsx";

type Ask = ((question: string) => void) | undefined;

export function Cards({
  turn,
  onAsk,
  kept,
  onKeep,
  roadmap,
}: {
  turn: Turn;
  onAsk: Ask;
  /** The ids of the cards that are in the library. */
  kept: Set<string | null>;
  /** Missing while the answer is still being written. */
  onKeep?: (at: number) => void;
  roadmap: React.ReactNode;
}) {
  return turn.cards.map((card, i) => {
    const id = `${turn.id}:${i}`;
    if (card.kind === "roadmap") return <Fragment key={id}>{roadmap}</Fragment>;
    if (card.kind === "questions") return onAsk && <Questions key={id} card={card} onAsk={onAsk} />;
    const keep = kept.has(id) ? (
      <span className="flex h-8 shrink-0 items-center gap-1.5 text-[14px] text-fg-2">
        <CheckIcon size={16} aria-hidden />
        In library
      </span>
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
      <CardView key={id} id={id} card={card} spaceId={turn.spaceId} onAsk={onAsk} action={keep} />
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
}: {
  id: string;
  card: KeptCard;
  spaceId: string;
  onAsk?: Ask;
  action?: React.ReactNode;
}) {
  switch (card.kind) {
    case "steps":
      return <Steps id={id} card={card} spaceId={spaceId} onAsk={onAsk} action={action} />;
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
        <h3 className="py-1 text-[20px] leading-6 font-medium">{title}</h3>
        {action}
      </div>
      {children}
      {note && <p className="text-[14px] leading-5 text-fg-2">{note}</p>}
    </section>
  );
}

/** A picture drawn by the agent runs as an image, so nothing inside it can act on the page. */
function Picture({
  drawing,
  sourceId,
  spaceId,
  className,
}: {
  drawing?: string;
  sourceId?: string;
  spaceId: string;
  className: string;
}) {
  const [broken, setBroken] = useState(false);
  const src = drawing
    ? `data:image/svg+xml,${encodeURIComponent(drawing)}`
    : sourceId && api.picture(spaceId, sourceId);
  if (!src || broken) return null;
  return <img src={src} alt="" onError={() => setBroken(true)} className={className} />;
}

function Steps({
  id,
  card,
  spaceId,
  onAsk,
  action,
}: {
  id: string;
  card: CardOf<"steps">;
  spaceId: string;
  onAsk: Ask;
  action: React.ReactNode;
}) {
  const key = `co-bench:step:${id}`;
  const [at, setAt] = useState(() => Number(localStorage.getItem(key)) || 0);
  const go = (step: number) => {
    localStorage.setItem(key, String(step));
    setAt(step);
  };
  const last = card.steps.length - 1;
  return (
    <Panel title={card.title} action={action}>
      <Stepper
        orientation="vertical"
        linear={false}
        value={at}
        onValueChange={go}
        aria-label={card.title}
      >
        {card.steps.map((step, i) => (
          <StepperStep key={i} title={<span className="text-[16px]">{step.title}</span>}>
            <div className="flex flex-col gap-3 pb-3">
              <Picture
                drawing={step.drawing}
                sourceId={step.sourceId}
                spaceId={spaceId}
                className="h-52 w-full rounded-xl bg-white object-contain p-2"
              />
              <Markdown text={step.text} />
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => go(i + 1)}>
                  {i === last ? "Done" : "Done, next"}
                </Button>
                {onAsk && (
                  <Button
                    variant="ghost"
                    onClick={() => onAsk(`I'm stuck on step ${i + 1}, "${step.title}".`)}
                  >
                    I'm stuck here
                  </Button>
                )}
              </div>
            </div>
          </StepperStep>
        ))}
      </Stepper>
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
        <Picture
          sourceId={part.sourceId}
          spaceId={spaceId}
          className="h-[68px] w-full object-cover"
        />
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

/** Collects every answer first, so they cost one message to the agent and not one each. */
function Questions({
  card,
  onAsk,
}: {
  card: CardOf<"questions">;
  onAsk: (question: string) => void;
}) {
  const [answers, setAnswers] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const total = card.questions.length;
  const question = card.questions[answers.length];
  if (!question) return null;
  const next = (answer: string) => {
    const all = [...answers, answer];
    setAnswers(all);
    setPicked([]);
    if (all.length === total) onAsk(card.questions.map((q, i) => `${q.text} ${all[i]}`).join("\n"));
  };
  return (
    <section aria-label="Questions" className="flex flex-col gap-4">
      <div>
        {total > 1 && (
          <p className="text-[14px] text-fg-2">
            Question {answers.length + 1} of {total}
          </p>
        )}
        <h3 className="text-[20px] leading-7 font-medium">{question.text}</h3>
        {question.several && <p className="text-[14px] text-fg-2">Pick all that fit</p>}
      </div>
      {question.several ? (
        <CheckboxCardGroup
          key={answers.length}
          aria-label={question.text}
          columns={1}
          value={picked}
          onValueChange={setPicked}
        >
          {question.options.map(({ name, hint }) => (
            <CheckboxCard
              key={name}
              value={name}
              title={<span className="text-[16px] whitespace-normal">{name}</span>}
              description={hint ? <span className="text-[14px]">{hint}</span> : undefined}
            />
          ))}
        </CheckboxCardGroup>
      ) : (
        <RadioCardGroup
          key={answers.length}
          aria-label={question.text}
          value={picked[0] ?? ""}
          onValueChange={(name) => setPicked([name])}
        >
          {question.options.map(({ name, hint }) => (
            <RadioCard
              key={name}
              value={name}
              title={<span className="text-[16px]">{name}</span>}
              description={hint && <span className="text-[14px]">{hint}</span>}
            />
          ))}
        </RadioCardGroup>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!picked.length}
          trailingIcon={<ArrowRightIcon size={16} />}
          onClick={() => next(picked.join(", "))}
        >
          {answers.length + 1 === total ? "Send" : "Next"}
        </Button>
        <Button variant="ghost" onClick={() => next("(skipped)")}>
          Skip
        </Button>
        <span className="text-[14px] text-fg-2">Or type your own answer below</span>
      </div>
    </section>
  );
}
