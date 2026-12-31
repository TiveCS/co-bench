import { SignOutIcon } from "@phosphor-icons/react/dist/csr/SignOut";
import type { Fact, Space } from "../../shared/types.ts";
import type { Teaching } from "../../shared/teaching.ts";
import { MAX_FACT } from "../../shared/types.ts";
import { EmptyState } from "@/components/ui/empty-state";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { TwoStepConfirm } from "@/components/ui/two-step-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "./api.ts";

const checkFact = (text: string) => {
  if (!text) return "Write something, or use Remove.";
  return text.length > MAX_FACT ? `Keep it under ${MAX_FACT} characters.` : null;
};

function TeachingRules({ teaching }: { teaching: Teaching }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 text-[15px] font-medium">
        How {teaching.subject} is taught here
        <Badge>{teaching.ready ? "Ready made" : "Researched for you"}</Badge>
      </h3>
      <p className="text-[14px] text-fg-2">
        Want it differently? Tell the agent. What you ask for comes first.
      </p>
      <KeyValueList className="text-[15px]" labelWidth={128}>
        {teaching.rules.map(({ name, text, source }) => (
          <KeyValue key={name} label={name} truncate="none">
            <span className="flex flex-col items-start gap-1.5">
              {text}
              {source?.url ? (
                <Button
                  size="sm"
                  className="max-w-full"
                  render={
                    <a
                      href={source.url}
                      aria-label={source.title}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <span className="truncate">{source.title}</span>
                </Button>
              ) : source ? (
                <span className="text-fg-2">{source.title}</span>
              ) : (
                <Badge tone="warning">No source</Badge>
              )}
            </span>
          </KeyValue>
        ))}
      </KeyValueList>
    </section>
  );
}

export function ProfilePanel({
  space,
  facts,
  teaching,
  open,
  onOpenChange,
  onChange,
  onError,
  onSignOut,
}: {
  space: Space;
  facts: Fact[];
  /** Null when the space is not for learning, or has no rules of its own yet. */
  teaching: Teaching | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: () => void;
  onError: (error: unknown) => void;
  onSignOut?: () => void;
}) {
  const groups = [
    { title: "Every space knows", facts: facts.filter((f) => f.everywhere) },
    { title: `Only ${space.name} knows`, facts: facts.filter((f) => !f.everywhere) },
  ].filter((g) => g.facts.length);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={480} maxWidth={720} resizable>
        <SheetHeader>
          <SheetTitle>About you</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-8 pb-6">
            {!groups.length && (
              <EmptyState
                variant="first-use"
                heading="Nothing here yet"
                description="Tell any space about yourself once. What matters is kept here."
              />
            )}
            {groups.map((group) => (
              <section key={group.title} className="flex flex-col gap-2">
                <h3 className="text-[15px] font-medium">{group.title}</h3>
                <KeyValueList className="text-[15px]" labelWidth={104}>
                  {group.facts.map((fact) => (
                    <KeyValue
                      key={fact.topic}
                      label={fact.topic}
                      truncate="none"
                      editValue={fact.text}
                      validate={checkFact}
                      onSave={async (text) => {
                        await api.saveFact(space.id, { ...fact, text });
                        onChange();
                      }}
                    >
                      {fact.text}
                      <TwoStepConfirm
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${fact.topic}`}
                        confirmLabel="Remove it?"
                        confirmedLabel="Removed"
                        className="ms-1 opacity-0 group-hover/kv:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                        onConfirm={() =>
                          void api.removeFact(space.id, fact).then(onChange, onError)
                        }
                      >
                        Remove
                      </TwoStepConfirm>
                    </KeyValue>
                  ))}
                </KeyValueList>
              </section>
            ))}
            {teaching && <TeachingRules teaching={teaching} />}
          </div>
        </SheetBody>
        {onSignOut && (
          <SheetFooter>
            <Button leadingIcon={<SignOutIcon size={16} />} onClick={onSignOut}>
              Sign out on this device
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
