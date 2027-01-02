import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import type { Source, Version } from "../../shared/types.ts";
import { api } from "./api.ts";
import { dayKey, spanText, timeTitle } from "./time.ts";

/** "Jan 1 to Jan 3 · 3 versions" */
export const versionsText = (versions: Version[]) =>
  `${spanText({ from: dayKey(versions[0]!.at), to: dayKey(versions.at(-1)!.at) })} · ${versions.length} versions`;

/** How one work grew, the newest first. A press shows that picture above. */
export function Versions({
  source,
  at,
  onPick,
}: {
  source: Source;
  /** The one that shows, counted from the newest. */
  at: number;
  onPick: (at: number) => void;
}) {
  const { versions } = source;
  const [out, setOut] = useState<Version[]>([]);
  const [failed, setFailed] = useState(false);
  const change = async (version: Version, on: boolean) => {
    setFailed(false);
    try {
      await api.setVersion(source, version.id, on);
      setOut((now) => [...now.filter((v) => v.id !== version.id), ...(on ? [] : [version])]);
    } catch {
      setFailed(true);
    }
  };
  if (!versions.length && !out.length) return null;
  return (
    <section aria-label="Versions" className="flex w-full min-w-0 flex-col gap-3">
      <h3 className="text-[17px] font-medium">Versions</h3>
      {failed && <Callout tone="danger">This could not be changed. Try again.</Callout>}
      {out.map((version) => (
        <p key={version.id} className="flex flex-wrap items-center gap-2 text-[14px] text-fg-2">
          Taken out. It is an item of its own now.
          <Button size="sm" onClick={() => void change(version, true)}>
            Undo
          </Button>
        </p>
      ))}
      <ol className="flex flex-col gap-2">
        {versions.toReversed().map((version, i) => (
          <li key={version.id} className="flex min-w-0 flex-col items-start gap-1">
            <button
              type="button"
              aria-label={`Show ${timeTitle(version.at)}. ${version.note}`}
              aria-current={i === at || undefined}
              onClick={() => onPick(i)}
              className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-line-2 bg-raised p-2 text-left transition-colors outline-none hover:bg-hover focus-visible:border-fg aria-current:border-fg-2"
            >
              <img
                src={api.picture(source.spaceId, version.id)}
                alt=""
                className="size-14 shrink-0 rounded-lg bg-white object-cover"
              />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="block text-[15px] leading-5 font-medium">
                  {timeTitle(version.at)}
                </span>
                <span className="mt-0.5 block text-[14px] leading-5 text-fg-2">{version.note}</span>
              </span>
            </button>
            {/* The first one carries the title, the labels and the links. */}
            {i === at && version.id !== source.id && (
              <Button size="sm" onClick={() => void change(version, false)}>
                Not the same work, take it out
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
