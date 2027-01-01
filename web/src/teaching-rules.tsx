import type { Teaching } from "../../shared/teaching.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";

export function TeachingRules({ teaching }: { teaching: Teaching }) {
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
