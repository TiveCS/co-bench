import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { Stuck } from "../../shared/roadmap.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";

const ANSWERS = [
  { label: "Too hard", says: "This task is too hard for me" },
  { label: "No time", says: "I had no time for this task" },
  { label: "Too easy", says: "This task is too easy for me" },
];

/** Asks about a task that stays open. It only asks, because a quiet week can also be a busy one. */
export function StuckQuestion({
  stuck: { task, days },
  onAsk,
  onDone,
  onClose,
}: {
  stuck: Stuck;
  onAsk: (question: string) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  return (
    <section aria-label="Are you stuck?" className="relative">
      <Callout title={<span className="block pr-9">Still on "{task.title}"?</span>}>
        <p>You ticked nothing for {days} days. What fits best?</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {ANSWERS.map(({ label, says }) => (
            <Button key={label} onClick={() => onAsk(`${says}: ${task.title}`)}>
              {label}
            </Button>
          ))}
          <Button onClick={onDone}>I did it</Button>
        </div>
      </Callout>
      <div className="absolute top-1 right-1">
        <Button variant="ghost" aria-label="Do not ask about this task again" onClick={onClose}>
          <XIcon size={16} />
        </Button>
      </div>
    </section>
  );
}
