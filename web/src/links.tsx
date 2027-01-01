import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { QuestionIcon } from "@phosphor-icons/react/dist/csr/Question";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { use, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { IconButton } from "@/components/ui/icon-button";
import { isFact, LINK_NAMES, type SourceLink } from "../../shared/links.ts";
import type { Source } from "../../shared/types.ts";
import { api } from "./api.ts";
import { FromHere } from "./go-to-source.tsx";
import { sourceSubject } from "./subjects.tsx";

/** The built-in skill that finds out what the user does not understand. */
const STILL_UNCLEAR = "still-unclear";

/** For when a source is not clear. The agent finds out why, since a beginner often cannot say it. */
export function StillUnclearButton({ source, onLeave }: { source: Source; onLeave: () => void }) {
  const here = use(FromHere);
  return (
    here && (
      <Button
        leadingIcon={<QuestionIcon size={16} />}
        onClick={() => {
          onLeave();
          here.onAsk("This is still unclear to me.", [sourceSubject(source)], STILL_UNCLEAR);
        }}
      >
        Still unclear
      </Button>
    )
  );
}

/** What goes with the open source, each with what it gives that this one does not. */
export function Links({
  source,
  onOpen,
  onLeave,
}: {
  source: Source;
  onOpen: (source: Source) => void;
  onLeave: () => void;
}) {
  const here = use(FromHere);
  const spaceId = here?.spaceId;
  const [links, setLinks] = useState<(SourceLink & { removed?: boolean })[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!spaceId) return;
    let current = true;
    api.links(spaceId, source.id).then(
      (found) => current && setLinks(found),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [spaceId, source.id]);
  if (!here || !source.here) return null;
  if (failed) return <Callout tone="danger">What goes with this could not be loaded.</Callout>;
  if (!links) return null;
  const ask = (question: string) => {
    onLeave();
    here.onAsk(question, [sourceSubject(source)]);
  };
  const remove = async (link: SourceLink, removed: boolean) => {
    try {
      await api.removeLink(here.spaceId, source.id, link.source.id, removed);
      setLinks(links.map((l) => (l.source.id === link.source.id ? { ...l, removed } : l)));
    } catch {
      setFailed(true);
    }
  };
  return (
    <section aria-label="Goes with this" className="flex w-full min-w-0 flex-col gap-3">
      <h3 className="text-[17px] font-medium">Goes with this</h3>
      {!links.length && (
        <p className="text-[15px] leading-5 text-fg-2">
          Nothing yet. The agent can look which of your saved sources explain the same, or come
          before this.
        </p>
      )}
      {!!links.length && (
        <ul className="flex flex-col gap-3">
          {links.map((link, i) => (
            <li key={link.source.id} className="flex min-w-0 flex-col gap-1.5">
              {link.side !== links[i - 1]?.side && (
                <h4 className="text-[14px] font-medium text-fg-2">{LINK_NAMES[link.side]}</h4>
              )}
              {link.removed ? (
                <p className="flex flex-wrap items-center gap-2 text-[14px] text-fg-2">
                  Link removed.
                  <Button size="sm" onClick={() => void remove(link, false)}>
                    Undo
                  </Button>
                </p>
              ) : (
                <div className="flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpen(link.source)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-line-2 bg-raised p-2 text-left transition-colors outline-none hover:bg-hover focus-visible:border-fg"
                  >
                    {link.source.hasImage && (
                      <img
                        src={api.image(link.source)}
                        alt=""
                        className={`size-14 shrink-0 rounded-lg bg-white ${link.source.cardId ? "object-contain" : "object-cover"}`}
                      />
                    )}
                    <span className="min-w-0 flex-1 px-1 [overflow-wrap:anywhere]">
                      <span className="line-clamp-2 text-[15px] leading-5 font-medium">
                        {link.source.title}
                      </span>
                      <span className="mt-0.5 block text-[14px] leading-5 text-fg-2">
                        {link.reason}
                      </span>
                    </span>
                  </button>
                  {!isFact(link.side) && (
                    <IconButton
                      label={`Remove the link to ${link.source.title}`}
                      onClick={() => void remove(link, true)}
                    >
                      <XIcon size={16} />
                    </IconButton>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {!links.length && (
          <Button
            onClick={() =>
              ask("Which of my saved sources go with this one? Read them and link them.")
            }
          >
            Look in my library
          </Button>
        )}
        <Button
          leadingIcon={<MagnifyingGlassIcon size={16} />}
          onClick={() => ask("Find another source that explains this more clearly.")}
        >
          Find another one
        </Button>
      </div>
    </section>
  );
}
