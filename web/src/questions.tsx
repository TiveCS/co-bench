import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { useRef, useState } from "react";
import type { Card, CardOf } from "../../shared/cards.ts";
import type { Turn } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { CheckboxCard, CheckboxCardGroup } from "@/components/ui/checkbox-card";
import { PresenceSwap } from "@/components/ui/presence-swap";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import { pictureOf } from "./picture-of.ts";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";

/** Options and own words can go together. With neither, the question was skipped. */
type Answer = { picked: string[]; own: string };
type Progress = {
  answers: Answer[];
  /** What is chosen for the question on screen. */
  picked: string[];
  /** Files sent along the way. They go out with the last answer. */
  fileNames: string[];
  /** The turn the questions are open under. Any newer turn sets them aside. */
  openAt: string | null;
  dropped: boolean;
};

const key = (turnId: string) => `co-bench:questions:${turnId}`;
/** Files cannot be written to the browser's storage, so they last until the page is closed. */
const heldFiles = new Map<string, PromptAttachment[]>();

function load(turnId: string): Progress {
  const start = { answers: [], picked: [], fileNames: [], openAt: turnId, dropped: false };
  try {
    return { ...start, ...JSON.parse(localStorage.getItem(key(turnId)) ?? "{}") };
  } catch {
    return start;
  }
}

/** The page's own last option, for an answer in the user's words. The agent never sees it. */
const OWN = "co-bench:own";
const words = ({ picked, own }: Answer) =>
  [...picked.filter((name) => name !== OWN), own].filter(Boolean).join(", ") || "(skipped)";
const isQuestions = (card: Card): card is CardOf<"questions"> => card.kind === "questions";

/**
 * The newest questions that still wait for an answer. They outlive a reload, another space and
 * other messages, and every answer is collected first, so they cost one message to the agent.
 */
export function useQuestions(
  turns: Turn[],
  send: (text: string, attachments: PromptAttachment[]) => Promise<void>,
) {
  const at = turns.findLastIndex((t) => t.cards.some(isQuestions));
  const turn = turns[at];
  const newest = turns.at(-1);
  const card = turn?.cards.find(isQuestions);
  const [saved, setSaved] = useState<(Progress & { turnId: string }) | null>(null);
  const [sending, setSending] = useState(false);
  if (!turn || !card || !newest || newest.status === "running" || sending) return null;
  // Another tab may have answered them.
  const start = `${card.questions[0]!.text} `;
  if (turns.slice(at + 1).some((t) => t.question.startsWith(start))) return null;

  const now = saved?.turnId === turn.id ? saved : load(turn.id);
  const question = card.questions[now.answers.length];
  if (!question || now.dropped) return null;
  const change = (part: Partial<Progress>) => {
    const next = { ...now, ...part };
    localStorage.setItem(key(turn.id), JSON.stringify(next));
    setSaved({ ...next, turnId: turn.id });
  };
  const files = heldFiles.get(turn.id) ?? [];
  const hold = (more: PromptAttachment[]) => {
    const all = [...files, ...more];
    heldFiles.set(turn.id, all);
    return all;
  };

  return {
    question,
    number: now.answers.length + 1,
    total: card.questions.length,
    picked: now.picked,
    files: files.map((f) => f.name),
    lostFiles: now.fileNames.filter((name) => !files.some((f) => f.name === name)),
    isOpen: now.openAt === newest.id,
    onPick: (picked: string[]) => change({ picked }),
    onOpen: (open: boolean) => change({ openAt: open ? newest.id : null }),
    onDrop: () => change({ dropped: true }),
    /** Returns the user's own words, so they can change them. */
    onBack: () => {
      const last = now.answers.at(-1)!;
      change({ answers: now.answers.slice(0, -1), picked: last.picked });
      return last.own;
    },
    onHold: (more: PromptAttachment[]) => change({ fileNames: hold(more).map((f) => f.name) }),
    onAnswer: async (answer: Answer, more: PromptAttachment[] = []) => {
      const answers = [...now.answers, answer];
      const all = hold(more);
      if (answers.length < card.questions.length)
        return change({ answers, picked: [], fileNames: all.map((f) => f.name) });
      setSending(true);
      try {
        await send(card.questions.map((q, i) => `${q.text} ${words(answers[i]!)}`).join("\n"), all);
        localStorage.removeItem(key(turn.id));
        heldFiles.delete(turn.id);
      } finally {
        // When it could not be sent, the last question is back with everything still in it.
        setSending(false);
      }
    },
  };
}

export function Questions({
  question,
  number,
  total,
  picked,
  files,
  lostFiles,
  isOpen,
  onPick: pick,
  onOpen,
  onDrop,
  typed,
  onType,
  onNext,
  onSkip,
  onBack,
  onPhoto,
  spaceId,
}: Omit<NonNullable<ReturnType<typeof useQuestions>>, "onBack"> & {
  /** Something is written in the prompt box, which counts as an answer too. */
  typed: boolean;
  /** Puts the cursor in the prompt box. */
  onType: () => void;
  onNext: () => void;
  onSkip: () => void;
  onBack: () => void;
  /** Answers with pictures of the user's own work. */
  onPhoto: (files: File[]) => void;
  spaceId: string;
}) {
  const onPick = (names: string[]) => {
    pick(names);
    if (names.includes(OWN) && !picked.includes(OWN)) onType();
  };
  const withPictures = question.options.some((o) => o.drawing || o.sourceId);
  const layout = withPictures
    ? "h-full flex-col [&>span:last-child]:w-full [&>span:last-child]:flex-none"
    : undefined;
  const below = (option: CardOf<"questions">["questions"][number]["options"][number]) => {
    const src = pictureOf(spaceId, option);
    return (
      (src || option.hint) && (
        <span className="block text-[14px]">
          {src && (
            <img
              src={src}
              alt=""
              className="my-1.5 h-28 w-full rounded-lg bg-white object-contain p-1"
            />
          )}
          {option.hint}
        </span>
      )
    );
  };
  const photo = useRef<HTMLInputElement>(null);
  const own = {
    value: OWN,
    className: layout,
    title: <span className="text-[16px] whitespace-normal">Type my own answer</span>,
    description: <span className="text-[14px]">In the box at the bottom</span>,
  };
  if (!isOpen)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => onOpen(true)}>
          {`Back to the questions, ${total - number + 1} left`}
        </Button>
        <Button variant="ghost" onClick={onDrop}>
          Forget them
        </Button>
      </div>
    );
  return (
    <section aria-label="Questions" className="flex flex-col gap-4">
      <PresenceSwap value={number}>
        <div className="flex flex-col gap-4">
          <div>
            {total > 1 && (
              <p className="text-[14px] text-fg-2">
                Question {number} of {total}
              </p>
            )}
            <h3 className="text-[20px] leading-7 font-medium">{question.text}</h3>
            <p className="text-[14px] text-fg-2">
              {question.several ? "Pick all that fit" : "Pick one"}
            </p>
          </div>
          {question.several ? (
            <CheckboxCardGroup
              aria-label={question.text}
              columns={withPictures ? 2 : 1}
              value={picked}
              onValueChange={onPick}
            >
              {question.options.map((option) => (
                <CheckboxCard
                  key={option.name}
                  value={option.name}
                  className={layout}
                  title={<span className="text-[16px] whitespace-normal">{option.name}</span>}
                  badge={question.pick?.includes(option.name) ? "My pick" : undefined}
                  description={below(option) || undefined}
                />
              ))}
              <CheckboxCard {...own} />
            </CheckboxCardGroup>
          ) : (
            <RadioCardGroup
              aria-label={question.text}
              className={withPictures ? "grid-cols-2" : undefined}
              value={picked[0] ?? ""}
              onValueChange={(name) => onPick([name])}
            >
              {question.options.map((option) => (
                <RadioCard
                  key={option.name}
                  value={option.name}
                  className={layout}
                  title={<span className="text-[16px] whitespace-normal">{option.name}</span>}
                  badge={question.pick?.includes(option.name) ? "My pick" : undefined}
                  description={below(option) || undefined}
                />
              ))}
              <RadioCard {...own} />
            </RadioCardGroup>
          )}
        </div>
      </PresenceSwap>
      {!!files.length && (
        <p className="text-[14px] text-fg-2">
          {files.length === 1 ? "1 file goes" : `${files.length} files go`} with your answers
        </p>
      )}
      {!!lostFiles.length && (
        <p className="text-[14px] text-warning">
          Attach {lostFiles.join(", ")} again. It was lost when the page closed.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!picked.some((name) => name !== OWN) && !typed}
          trailingIcon={<ArrowRightIcon size={16} />}
          onClick={onNext}
        >
          {number === total ? "Send" : "Next"}
        </Button>
        {question.photo && (
          <>
            <Button leadingIcon={<CameraIcon size={16} />} onClick={() => photo.current?.click()}>
              Show a photo instead
            </Button>
            <input
              ref={photo}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-label="A photo of your own work"
              onChange={(e) => {
                const photos = [...(e.target.files ?? [])];
                e.target.value = "";
                if (photos.length) onPhoto(photos);
              }}
            />
          </>
        )}
        {number > 1 && (
          <Button variant="ghost" leadingIcon={<ArrowLeftIcon size={16} />} onClick={onBack}>
            Back
          </Button>
        )}
        <Button variant="ghost" onClick={onSkip}>
          Skip
        </Button>
        <Button variant="ghost" onClick={() => onOpen(false)}>
          Ask something else
        </Button>
      </div>
    </section>
  );
}
