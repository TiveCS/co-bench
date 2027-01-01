import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleIcon } from "@phosphor-icons/react/dist/csr/Circle";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  type Exercises,
  isMissing,
  type Item,
  type Outcome,
  pictureName,
  type Reply,
  UNDERSTOOD,
  uses,
  VERDICTS,
  waitsForAgent,
} from "../../shared/exercises.ts";
import type { Ink } from "../../shared/strokes.ts";
import type { Subject, Turn } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Input } from "@/components/ui/input";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";
import { Textarea } from "@/components/ui/textarea";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import { api } from "./api.ts";
import { DrawPad } from "./draw-pad.tsx";
import { lighter, pictureFile } from "./ink.ts";
import { tagOf } from "./subjects.tsx";

/** What the user has filled in, kept in the browser until it is judged. */
type Draft = {
  texts: string[];
  part: number | null;
  why: string;
  option: string;
  lines: string[];
  ink: Ink[][];
  brush: boolean;
  guide: boolean;
  helped: boolean;
  /** Strokes and a talk start over. Everything typed can just be changed. */
  again: boolean;
};
const startOf = ({ answer }: Item): Draft => ({
  texts: answer.by === "write" ? answer.fields.map(() => "") : [""],
  part: null,
  why: "",
  option: "",
  lines: [],
  ink: [],
  // A brush suits a kanji. A line shows more in any other drawing.
  brush: answer.by === "draw" && !!answer.character,
  guide: false,
  helped: false,
  again: false,
});
const fromReply = (item: Item, reply: Reply): Draft => {
  const start = startOf(item);
  switch (reply.by) {
    case "write":
      return { ...start, texts: reply.texts };
    case "fix":
      return { ...start, part: reply.part, texts: [reply.text], why: reply.why };
    case "pick":
      return { ...start, option: reply.option, why: reply.why };
    case "talk":
      return { ...start, lines: reply.lines };
    case "draw":
      return { ...start, ink: reply.ink, brush: reply.brush, helped: reply.helped };
    case "skip":
      return start;
  }
};
const toReply = ({ answer }: Item, draft: Draft): Reply => {
  const text = draft.texts[0]!.trim();
  switch (answer.by) {
    case "write":
      return { by: "write", texts: draft.texts.map((t) => t.trim()) };
    case "fix":
      return { by: "fix", part: draft.part ?? 1, text, why: draft.why.trim() };
    case "pick":
      return { by: "pick", option: draft.option, why: draft.why.trim() };
    case "talk":
      return { by: "talk", lines: draft.lines };
    case "draw":
      return { by: "draw", ink: lighter(draft.ink), brush: draft.brush, helped: draft.helped };
  }
};

const draftKey = (id: string, at: number) => `co-bench:exercise:${id}:${at}`;
function useAnswer(id: string, at: number, item: Item, outcome: Outcome | null) {
  const key = draftKey(id, at);
  const [draft, setDraft] = useState<Draft>(() => {
    const start = outcome ? fromReply(item, outcome.reply) : startOf(item);
    try {
      return { ...start, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
    } catch {
      return start;
    }
  });
  return {
    draft,
    /** The answer is in. What was kept in the browser is gone by now. */
    settle: () => setDraft((now) => ({ ...now, again: false })),
    change: (part: Partial<Draft>) => {
      const next = { ...draft, ...part };
      setDraft(next);
      try {
        localStorage.setItem(key, JSON.stringify({ ...next, ink: lighter(next.ink) }));
      } catch {
        // The browser's storage is full. The answer is still on the page.
      }
    },
  };
}

const placeKey = (id: string) => `co-bench:exercise:${id}`;
const places = new EventTarget();
const goTo = (id: string, at: number) => {
  localStorage.setItem(placeKey(id), String(at));
  places.dispatchEvent(new Event("move"));
};
const watchPlaces = (onMove: () => void) => {
  places.addEventListener("move", onMove);
  return () => places.removeEventListener("move", onMove);
};
export const cardElement = (id: string) => `exercises-${id}`;

const TONE = {
  "not yet": "danger",
  acceptable: "warning",
  correct: "success",
  skipped: "neutral",
} as const;
function VerdictBadge({ outcome, judging }: { outcome: Outcome | null; judging: boolean }) {
  if (!outcome) return <Badge>Not answered</Badge>;
  if (!outcome.verdict)
    return (
      <Badge tone="info" dot pulse={judging}>
        {judging ? "Being judged" : "Saved"}
      </Badge>
    );
  return (
    <Badge tone={TONE[outcome.verdict]}>
      {outcome.verdict === "skipped" ? "I don't know" : VERDICTS[outcome.verdict]}
    </Badge>
  );
}

const DAY = 86_400_000;
function backText({ on, understood }: NonNullable<Outcome["back"]>, today: string): string {
  const days = Math.round((Date.parse(on) - Date.parse(today)) / DAY);
  if (days > 365) return "Understood. It does not come back anymore.";
  const when =
    days <= 0
      ? "Ready to practice again"
      : days === 1
        ? "Comes back tomorrow"
        : `Comes back in ${days} days`;
  return understood ? `Understood: right on ${UNDERSTOOD} days or more. ${when}.` : `${when}.`;
}

/** What the page needs to know from around the card. */
export type ExercisesPlace = {
  today: string;
  /** The ids of the cards whose answers the agent reads now, or soon. */
  judging: Set<string>;
  onAnswered: (turn: Turn) => void;
  onSend: (question: string, attachments: PromptAttachment[]) => Promise<void>;
};

/** One exercise at a time. What the agent has to judge goes to it in one message, after the last one. */
export function ExerciseCard({
  id,
  card,
  spaceId,
  locked,
  pictureOf,
  onAsk,
  today,
  judging: allJudging,
  onAnswered,
  onSend,
}: {
  id: string;
  card: Exercises;
  spaceId: string;
  /** The agent is still writing the answer this is in. */
  locked: boolean;
  pictureOf: (item: Item) => string | undefined;
  onAsk?: (question: string) => void;
} & ExercisesPlace) {
  const { items, outcomes } = card;
  const open = outcomes.indexOf(null);
  const kept = useSyncExternalStore(watchPlaces, () => localStorage.getItem(placeKey(id)));
  const at = Math.min(
    kept === null ? (open < 0 ? items.length : open) : Number(kept),
    items.length,
  );
  const judging = allJudging.has(id);
  const [failed, setFailed] = useState<string | null>(null);
  const waiting = waitsForAgent(card);
  const item = items[at];

  const sendToAgent = async (now: Exercises) => {
    setFailed(null);
    try {
      const pictures = await Promise.all(
        waitsForAgent(now).flatMap((i) => {
          const { reply } = now.outcomes[i]!;
          return reply.by === "draw" ? [pictureFile(reply.ink, reply.brush, pictureName(i))] : [];
        }),
      );
      const about: Subject = {
        kind: "answers",
        title: card.title,
        sourceId: null,
        picture: null,
        text: id,
      };
      await onSend("Check my answers", [
        tagOf(spaceId, about),
        ...pictures.map((file) => ({
          id: file.name,
          name: file.name,
          size: file.size,
          type: file.type,
          file,
        })),
      ]);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };
  const answer = async (reply: Reply) => {
    const turn = await api.answer(spaceId, id, at, reply);
    localStorage.removeItem(draftKey(id, at));
    // The card stays on this exercise, also after a reload.
    goTo(id, at);
    onAnswered(turn);
    const now = turn.cards[Number(id.split(":")[1])];
    if (now?.kind !== "exercises" || now.outcomes.includes(null)) return false;
    if (!waitsForAgent(now).length) return false;
    await sendToAgent(now);
    return true;
  };
  const missed = items.filter((_, i) => isMissing(outcomes[i]));

  return (
    <section
      id={cardElement(id)}
      aria-label={card.title}
      className="flex scroll-mt-4 flex-col gap-5 rounded-2xl border border-line-2 bg-raised p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 py-1 text-[20px] leading-6 font-medium break-words">{card.title}</h3>
        {items.length > 1 && item && (
          <span className="shrink-0 py-1 text-[14px] leading-6 text-fg-2">
            {`${at + 1} of ${items.length}`}
          </span>
        )}
      </div>
      {item ? (
        <Exercise
          key={at}
          id={id}
          at={at}
          item={item}
          outcome={outcomes[at] ?? null}
          locked={locked}
          judging={judging}
          isLast={open < 0 || (open === at && !outcomes.includes(null, at + 1))}
          picture={pictureOf(item)}
          today={today}
          onAnswer={answer}
        />
      ) : (
        <Results id={id} card={card} judging={judging} />
      )}
      {failed && <Callout tone="danger">{failed}</Callout>}
      {!!waiting.length &&
        (judging ? (
          <output className="text-[14px] text-info">
            {`The agent reads ${waiting.length === 1 ? "1 answer" : `${waiting.length} answers`} now.`}
          </output>
        ) : (
          (!item || open < 0) && (
            <Button
              variant="primary"
              className="self-start"
              disabled={locked}
              onClick={() => void sendToAgent(card)}
            >
              {waiting.length === 1 ? "Send 1 answer" : `Send ${waiting.length} answers`}
            </Button>
          )
        ))}
      {!item && onAsk && !waiting.length && open < 0 && !!missed.length && (
        <Button
          className="self-start"
          onClick={() =>
            onAsk(
              `Give me new exercises on what was not right yet: ${missed.map((m) => m.skill).join(", ")}.`,
            )
          }
        >
          Practice what was not right
        </Button>
      )}
      {items.length > 1 && (
        <nav
          aria-label={`Exercises in ${card.title}`}
          className="flex flex-wrap items-center gap-2 border-t border-line pt-4"
        >
          <Button
            variant="ghost"
            leadingIcon={<ArrowLeftIcon size={16} />}
            disabled={at === 0}
            onClick={() => goTo(id, at - 1)}
          >
            Back
          </Button>
          {item && (
            <Button
              variant={outcomes[at] ? "primary" : "ghost"}
              trailingIcon={<ArrowRightIcon size={16} />}
              onClick={() => goTo(id, at + 1)}
            >
              {at === items.length - 1 ? "See all" : "Next"}
            </Button>
          )}
        </nav>
      )}
    </section>
  );
}

/** Every exercise with what came of it. Also shown under the agent's answer, where the user is at that moment. */
export function Results({
  id,
  card,
  judging,
  withReasons = false,
}: {
  id: string;
  card: Exercises;
  judging: boolean;
  withReasons?: boolean;
}) {
  return (
    <ul className="flex flex-col gap-1">
      {card.items.map((item, i) => {
        const outcome = card.outcomes[i] ?? null;
        return (
          <li key={i}>
            <button
              type="button"
              onClick={() => {
                goTo(id, i);
                document.getElementById(cardElement(id))?.scrollIntoView({ block: "start" });
              }}
              className="flex w-full flex-col gap-1 rounded-xl border border-line-2 px-3 py-2.5 text-left outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
            >
              <span className="flex w-full items-start justify-between gap-3">
                <span className="min-w-0 text-[16px] leading-6 break-words">{item.skill}</span>
                <span className="shrink-0 pt-0.5">
                  <VerdictBadge outcome={outcome} judging={judging} />
                </span>
              </span>
              {withReasons && outcome?.verdict && outcome.verdict !== "correct" && (
                <span className="text-[14px] leading-5 break-words text-fg-2">
                  {outcome.why[0]}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A phone's keyboard must not finish or correct the answer. */
const BY_HAND = {
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "none",
  spellCheck: false,
} as const;

function Exercise({
  id,
  at,
  item,
  outcome,
  locked,
  judging,
  isLast,
  picture,
  today,
  onAnswer,
}: {
  id: string;
  at: number;
  item: Item;
  outcome: Outcome | null;
  locked: boolean;
  judging: boolean;
  isLast: boolean;
  picture?: string;
  today: string;
  /** True when it also went to the agent, and the page moves on to its answer. */
  onAnswer: (reply: Reply) => Promise<boolean>;
}) {
  const { answer } = item;
  const { draft, change, settle } = useAnswer(id, at, item, outcome);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const model = useStrokes(answer.by === "draw" ? answer.character : undefined);
  const verdictAt = useRef<HTMLDivElement>(null);
  const label = useId();
  const startsOver = answer.by === "draw" || answer.by === "talk";
  const settled = !!outcome && (!startsOver || !draft.again);
  const closed = settled && (startsOver || outcome.verdict === "correct" || judging);
  const reply = toReply(item, draft);
  const isSame = settled && JSON.stringify(reply) === JSON.stringify(outcome.reply);
  const ready = (() => {
    switch (reply.by) {
      case "write":
        return reply.texts.every(Boolean);
      case "fix":
        return (
          answer.by === "fix" &&
          draft.part !== null &&
          !!reply.text &&
          reply.text !== answer.parts[draft.part - 1]
        );
      case "pick":
        return !!reply.option;
      case "talk":
        return answer.by === "talk" && reply.lines.length === answer.lines.length;
      case "draw":
        return !!draft.ink.length;
      case "skip":
        return true;
    }
  })();

  const give = async (what: Reply) => {
    setSending(true);
    setFailed(null);
    try {
      const isSent = await onAnswer(what);
      settle();
      setShown(false);
      // It shows up under the answer, which on a phone can be below the screen.
      if (!isSent) setTimeout(() => verdictAt.current?.scrollIntoView({ block: "nearest" }));
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };
  const check = () => ready && !isSame && !locked && !sending && void give(reply);
  const onEnter = (e: React.KeyboardEvent) => {
    // Enter also ends a Japanese word, and that is not an answer yet.
    if (e.key === "Enter" && !e.nativeEvent.isComposing) check();
  };
  const field = (i: number, text: string) =>
    change({ texts: draft.texts.map((t, j) => (j === i ? text : t)) });
  const why = (name: string) => (
    <label className="flex flex-col gap-1.5 text-[14px] text-fg-2">
      {name}
      <Input
        {...BY_HAND}
        size="lg"
        value={draft.why}
        readOnly={closed}
        maxLength={1000}
        onValueChange={(text) => change({ why: text })}
        onKeyDown={onEnter}
      />
    </label>
  );

  const body = () => {
    switch (answer.by) {
      case "write":
        return (
          <>
            {!!answer.mustUse.length && (
              <ul aria-label="Use all of these" className="flex flex-wrap gap-x-4 gap-y-1.5">
                {uses(item, draft.texts.join("\n")).map(({ name, used }) => (
                  <li
                    key={name}
                    className={`flex min-w-0 items-center gap-1.5 text-[14px] ${used ? "text-success" : "text-fg-2"}`}
                  >
                    {used ? <CheckCircleIcon size={18} weight="fill" /> : <CircleIcon size={18} />}
                    <span className="min-w-0 break-words">{name}</span>
                    <span className="sr-only">{used ? "used" : "not used yet"}</span>
                  </li>
                ))}
              </ul>
            )}
            {answer.fields.map((name, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <label htmlFor={`${label}-${i}`} className="text-[14px] text-fg-2">
                  {name}
                </label>
                {answer.long ? (
                  <Textarea
                    {...BY_HAND}
                    id={`${label}-${i}`}
                    value={draft.texts[i] ?? ""}
                    readOnly={closed}
                    onValueChange={(text) => field(i, text)}
                    minRows={5}
                    maxRows={16}
                    maxLength={6000}
                    textareaClassName="text-[17px]!"
                  />
                ) : (
                  <Input
                    {...BY_HAND}
                    id={`${label}-${i}`}
                    size="lg"
                    inputClassName="text-[17px]!"
                    value={draft.texts[i] ?? ""}
                    readOnly={closed}
                    maxLength={1000}
                    onValueChange={(text) => field(i, text)}
                    onKeyDown={onEnter}
                  />
                )}
              </div>
            ))}
          </>
        );
      case "fix":
        return (
          <>
            {!closed && (
              <p className="text-[14px] text-fg-2">
                {draft.part === null
                  ? "Tap the wrong part to change it."
                  : "Type over it. Wrong part? Tap another one."}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[20px] leading-8">
              {answer.parts.map((part, i) =>
                draft.part === i + 1 ? (
                  <div
                    key={i}
                    className="max-w-full"
                    style={{ width: `${Math.max(5, draft.texts[0]!.length + 2.5)}em` }}
                  >
                    <Input
                      {...BY_HAND}
                      aria-label="Your correction"
                      autoFocus={!outcome}
                      size="lg"
                      className="h-11!"
                      inputClassName="text-[20px]!"
                      value={draft.texts[0]}
                      readOnly={closed}
                      maxLength={1000}
                      onValueChange={(text) => field(0, text)}
                      onKeyDown={onEnter}
                    />
                  </div>
                ) : (
                  <button
                    key={i}
                    type="button"
                    disabled={closed}
                    onClick={() => change({ part: i + 1, texts: [part] })}
                    className="min-h-11 max-w-full rounded-lg border border-dashed border-fg-3 px-2 text-left break-words outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid disabled:border-transparent disabled:hover:bg-transparent"
                  >
                    {part}
                  </button>
                ),
              )}
            </div>
            {draft.part !== null && why("Why? A few words are enough")}
          </>
        );
      case "pick":
        return (
          <>
            <RadioCardGroup
              aria-label={item.task}
              value={draft.option}
              onValueChange={(option) => !closed && change({ option })}
            >
              {answer.options.map((option) => (
                <RadioCard
                  key={option}
                  value={option}
                  disabled={closed && option !== draft.option}
                  title={<span className="text-[17px] whitespace-normal">{option}</span>}
                />
              ))}
            </RadioCardGroup>
            {why("Why this one? A few words are enough")}
          </>
        );
      case "talk":
        return (
          <Talk
            who={answer.who}
            lines={answer.lines}
            said={draft.lines}
            closed={closed}
            onSay={(line) => change({ lines: [...draft.lines, line] })}
            onUndo={() => change({ lines: draft.lines.slice(0, -1) })}
          />
        );
      case "draw":
        return (
          <DrawPad
            ink={draft.ink}
            onInk={(ink) => change({ ink })}
            brush={draft.brush}
            onBrush={(brush) => change({ brush })}
            model={model}
            hasGuide={draft.guide && !settled}
            onGuide={(guide) => change({ guide, helped: draft.helped || guide })}
            onWatch={() => !settled && change({ helped: true })}
            watch={settled && !!outcome.verdict && outcome.verdict !== "correct" && shown}
            marked={settled && !!answer.character}
            locked={closed}
          />
        );
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h4 className="text-[18px] leading-7 font-medium break-words">{item.task}</h4>
        {picture && (
          <img
            src={picture}
            alt=""
            className="max-h-72 w-full rounded-xl bg-white object-contain p-2"
          />
        )}
        {item.text && (
          <p className="text-[22px] leading-9 break-words whitespace-pre-wrap">{item.text}</p>
        )}
        {item.hint && <p className="text-[14px] leading-5 text-fg-2">{item.hint}</p>}
      </div>
      {body()}
      {failed && <Callout tone="danger">{failed}</Callout>}
      {!closed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            disabled={!ready || isSame || locked || sending}
            onClick={check}
          >
            {sending ? "Checking" : "Check"}
          </Button>
          {!outcome && (
            <Button
              disabled={locked || sending}
              onClick={() => {
                setShown(true);
                void give({ by: "skip" });
              }}
            >
              I don't know
            </Button>
          )}
          {locked && <span className="text-[14px] text-fg-2">Ready when the agent is done.</span>}
        </div>
      )}
      <div ref={verdictAt} aria-live="polite" className="scroll-mb-(--dock)">
        {settled && (
          <Verdict
            outcome={outcome}
            solution={item.solution}
            judging={judging}
            isLast={isLast}
            today={today}
            shown={shown}
            onShow={() => setShown(true)}
            onAgain={
              startsOver && !judging
                ? () => {
                    change({ ink: [], lines: [], guide: false, helped: false, again: true });
                    setShown(false);
                  }
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}

function Verdict({
  outcome: { verdict, why, better, source, back },
  solution,
  judging,
  isLast,
  today,
  shown,
  onShow,
  onAgain,
}: {
  outcome: Outcome;
  solution: string;
  judging: boolean;
  isLast: boolean;
  today: string;
  shown: boolean;
  onShow: () => void;
  onAgain?: () => void;
}) {
  const tone = verdict && TONE[verdict];
  const color =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : "text-info";
  return (
    <div className="flex flex-col gap-2 border-t border-line-2 pt-4">
      <p className={`text-[18px] leading-6 font-medium ${color}`}>
        {!verdict
          ? judging
            ? "The agent reads it now"
            : isLast
              ? "Saved for the agent"
              : "Saved. The agent reads it after the last exercise"
          : verdict === "skipped"
            ? "No problem. Here it is"
            : VERDICTS[verdict]}
      </p>
      {why.map((line) => (
        <p key={line} className="text-[16px] leading-6 break-words">
          {line}
        </p>
      ))}
      {better && (
        <p className="text-[16px] leading-6 break-words">
          <span className="text-fg-2">Better: </span>
          {better}
        </p>
      )}
      {shown && verdict && !why.includes(solution) && (
        <p className="text-[16px] leading-6 break-words">
          <span className="text-fg-2">One right answer: </span>
          {solution}
        </p>
      )}
      {source && (
        <a
          href={source}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start text-[14px] underline underline-offset-4"
        >
          {`Checked on ${new URL(source).hostname}`}
        </a>
      )}
      {back && <p className="text-[14px] leading-5 text-fg-2">{backText(back, today)}</p>}
      <div className="flex flex-wrap gap-2 pt-1 empty:hidden">
        {onAgain && <Button onClick={onAgain}>Try again</Button>}
        {(verdict === "not yet" || verdict === "acceptable") &&
          !shown &&
          !why.includes(solution) && <Button onClick={onShow}>Show the answer</Button>}
      </div>
    </div>
  );
}

/** The other one speaks, the user answers, and nothing is corrected until the end. */
function Talk({
  who,
  lines,
  said,
  closed,
  onSay,
  onUndo,
}: {
  who: string;
  lines: string[];
  said: string[];
  closed: boolean;
  onSay: (line: string) => void;
  onUndo: () => void;
}) {
  const [line, setLine] = useState("");
  const field = useId();
  const say = () => {
    if (!line.trim()) return;
    onSay(line.trim());
    setLine("");
  };
  const bubble = "max-w-[88%] rounded-2xl px-4 py-2.5 text-[17px] leading-7 break-words";
  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {lines.slice(0, said.length + 1).map((theirs, i) => (
          <li key={i} className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1">
              <span className="text-[13px] text-fg-2">{who}</span>
              <p className={`${bubble} self-start bg-page`}>{theirs}</p>
            </div>
            {said[i] !== undefined && (
              <p className={`${bubble} self-end bg-line-2`}>
                <span className="sr-only">You: </span>
                {said[i]}
              </p>
            )}
          </li>
        ))}
      </ul>
      {!closed && said.length < lines.length && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={field} className="text-[14px] text-fg-2">
            Your answer
          </label>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <Input
                {...BY_HAND}
                id={field}
                size="lg"
                inputClassName="text-[17px]!"
                value={line}
                maxLength={1000}
                onValueChange={setLine}
                onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && say()}
              />
            </div>
            <Button size="lg" disabled={!line.trim()} onClick={say}>
              Say it
            </Button>
          </div>
        </div>
      )}
      {!closed && !!said.length && (
        <Button size="sm" variant="ghost" className="self-start" onClick={onUndo}>
          Take back my last answer
        </Button>
      )}
    </>
  );
}

const known = new Map<string, string[]>();
/** How a character is written, once the server has told. */
function useStrokes(character?: string): string[] | undefined {
  const [, setLoaded] = useState(0);
  const strokes = character ? known.get(character) : undefined;
  useEffect(() => {
    if (!character || known.has(character)) return;
    let current = true;
    api.strokes(character).then(
      (paths) => {
        known.set(character, paths);
        return current && setLoaded((n) => n + 1);
      },
      // The check runs on the server, so without the guide it still works.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [character]);
  return strokes;
}
