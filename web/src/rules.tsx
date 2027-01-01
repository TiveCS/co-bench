import { useState } from "react";
import type { Teaching } from "../../shared/teaching.ts";
import { MAX_RULES, type Space } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { TeachingRules } from "./teaching-rules.tsx";

/** How the agent works in this space: what the user wrote, and what it teaches by. */
export function RulesPanel({
  space,
  rules,
  teaching,
  open,
  onOpenChange,
  onSave,
}: {
  space: Space;
  rules: string;
  /** Null when the space is not for learning, or has no rules of its own yet. */
  teaching: Teaching | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (rules: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={480} maxWidth={720} resizable>
        <SheetHeader>
          <SheetTitle>Rules</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-8 pb-6">
            {/* The agent can change them too, and then this starts again from what is kept. */}
            <OwnRules key={rules} space={space} rules={rules} onSave={onSave} />
            {teaching && <TeachingRules teaching={teaching} />}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function OwnRules({
  space,
  rules,
  onSave,
}: {
  space: Space;
  rules: string;
  onSave: (rules: string) => void;
}) {
  const [text, setText] = useState(rules);
  const changed = text.trim() !== rules;
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-[15px] font-medium">{`How the agent works in ${space.name}`}</h3>
      <p className="text-[14px] leading-5 text-fg-2">
        One rule on each line. You can also tell the agent in the chat: “From now on, …”.
      </p>
      <Textarea
        aria-label="Your rules"
        value={text}
        onValueChange={setText}
        minRows={4}
        maxRows={16}
        limit={MAX_RULES}
        placeholder={"Show code in Python\nAnswer in Indonesian\nAlways end with one thing to try"}
      />
      <div className="flex gap-2">
        <Button
          variant="primary"
          disabled={!changed || text.length > MAX_RULES}
          onClick={() => onSave(text.trim())}
        >
          Save
        </Button>
        {changed && <Button onClick={() => setText(rules)}>Undo changes</Button>}
      </div>
    </section>
  );
}
