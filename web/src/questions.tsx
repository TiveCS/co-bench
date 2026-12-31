import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { useState } from "react";
import type { Card, CardOf } from "../../shared/cards.ts";
import type { Turn } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { CheckboxCard, CheckboxCardGroup } from "@/components/ui/checkbox-card";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";

type Progress = {
  answers: string[];
  /** What is chosen for the question on screen. */
  picked: string[];
  /** Files sent along the way. They go out with the last answer. */
  files: PromptAttachment[];
  /** The user wants to ask something else first. */
  away: boolean;
};
const START: Progress = { answers: [], picked: [], files: [], away: false };

/**
 * The questions under the newest answer. The prompt box answers them too, so they live above both.
 * Every answer is collected first, so they cost one message to the agent and not one each.
 */
export function useQuestions(
  turn: Turn | undefined,
  onDone: (answers: string, files: PromptAttachment[]) => void,
) {
  const [saved, setSaved] = useState({ turnId: "", ...START });
  const card = turn?.status === "running" ? undefined : turn?.cards.find(isQuestions);
  const now: Progress = saved.turnId === turn?.id ? saved : START;
  const question = card?.questions[now.answers.length];
  if (!turn || !card || !question) return null;

  const change = (part: Partial<Progress>) => setSaved({ ...now, ...part, turnId: turn.id });
  const answer = (text: string, files: PromptAttachment[] = []) => {
    const answers = [...now.answers, text];
    const all = [...now.files, ...files];
    change({ answers, picked: [], files: all });
    if (answers.length === card.questions.length)
      onDone(card.questions.map((q, i) => `${q.text} ${answers[i]}`).join("\n"), all);
  };
  return {
    ...now,
    question,
    total: card.questions.length,
    onPick: (picked: string[]) => change({ picked }),
    onAnswer: answer,
    onAway: (away: boolean) => change({ away }),
    /** From the prompt box. A file alone waits for the answer it belongs to. */
    onType: (text: string, files: PromptAttachment[]) =>
      text
        ? answer([...(question.several ? now.picked : []), text].join(", "), files)
        : change({ files: [...now.files, ...files] }),
  };
}

const isQuestions = (card: Card): card is CardOf<"questions"> => card.kind === "questions";

export function Questions({
  question,
  total,
  answers,
  picked,
  files,
  away,
  onPick,
  onAnswer,
  onAway,
}: NonNullable<ReturnType<typeof useQuestions>>) {
  if (away)
    return (
      <Button className="self-start" onClick={() => onAway(false)}>
        Back to the questions
      </Button>
    );
  return (
    <section aria-label="Questions" className="flex flex-col gap-4">
      <div>
        {total > 1 && (
          <p className="text-[14px] text-fg-2">
            Question {answers.length + 1} of {total}
          </p>
        )}
        <h3 className="text-[20px] leading-7 font-medium">{question.text}</h3>
        <p className="text-[14px] text-fg-2">
          {question.several
            ? "Pick all that fit, or type your own below"
            : "Pick one, or type your own below"}
        </p>
      </div>
      {question.several ? (
        <CheckboxCardGroup
          key={answers.length}
          aria-label={question.text}
          columns={1}
          value={picked}
          onValueChange={onPick}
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
          onValueChange={(name) => onPick([name])}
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
      {!!files.length && (
        <p className="text-[14px] text-fg-2">
          {files.length === 1 ? "1 file goes" : `${files.length} files go`} with your answers
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!picked.length}
          trailingIcon={<ArrowRightIcon size={16} />}
          onClick={() => onAnswer(picked.join(", "))}
        >
          {answers.length + 1 === total ? "Send" : "Next"}
        </Button>
        <Button variant="ghost" onClick={() => onAnswer("(skipped)")}>
          Skip
        </Button>
        <Button variant="ghost" onClick={() => onAway(true)}>
          Ask something else
        </Button>
      </div>
    </section>
  );
}
