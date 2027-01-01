import { SignOutIcon } from "@phosphor-icons/react/dist/csr/SignOut";
import type { Fact, Space } from "../../shared/types.ts";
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
import { Button } from "@/components/ui/button";
import { api } from "./api.ts";

const checkFact = (text: string) => {
  if (!text) return "Write something, or use Remove.";
  return text.length > MAX_FACT ? `Keep it under ${MAX_FACT} characters.` : null;
};

export function ProfilePanel({
  space,
  facts,
  open,
  onOpenChange,
  onChange,
  onError,
  onSignOut,
}: {
  space: Space;
  facts: Fact[];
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
