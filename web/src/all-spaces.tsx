import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { ExamIcon } from "@phosphor-icons/react/dist/csr/Exam";
import { RepeatIcon } from "@phosphor-icons/react/dist/csr/Repeat";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useEffect, useState } from "react";
import { PURPOSE_TEXT } from "../../shared/space-purpose.ts";
import type { SearchHit, Source, Space, SpaceSummary } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { HighlightMatch } from "@/components/ui/highlight-match";
import { IconButton } from "@/components/ui/icon-button";
import {
  InteractiveCard,
  InteractiveCardAction,
  InteractiveCardLink,
} from "@/components/ui/interactive-card";
import { ProgressBar } from "@/components/ui/progress-bar";
import { RelativeTime } from "@/components/ui/relative-time";
import { SearchField } from "@/components/ui/search-field";
import { api } from "./api.ts";
import { todayHere } from "./plans.tsx";
import { comingUp, doneShare } from "../../shared/plans.ts";
import { SavedCopy, SourceCard } from "./sources.tsx";

const FOLDERS_SHOWN = 6;
/** How often the page looks again, so it shows when an answer or a worker is done. */
const LOOK_AGAIN = 5000;

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What every space holds and how far it is, with one search through all of them. */
export function AllSpaces({
  onOpen,
  onLibrary,
  onCreate,
  onBack,
}: {
  onOpen: (space: Space) => void;
  onLibrary: (space: Space) => void;
  onCreate: () => void;
  onBack: () => void;
}) {
  const [spaces, setSpaces] = useState<SpaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [reading, setReading] = useState<Source | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    const look = async () => {
      if (document.hidden) return;
      try {
        setSpaces(await api.overview());
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    };
    void look();
    const again = setInterval(() => void look(), LOOK_AGAIN);
    return () => clearInterval(again);
  }, []);

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    api.search(null, wanted).then(
      (found) => current && setHits(found),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [wanted]);

  const total = spaces?.reduce((sum, s) => sum + s.sources, 0) ?? 0;
  return (
    <div className="flex h-dvh flex-col bg-page text-fg">
      <header className="flex items-center gap-2 px-4 py-3">
        <IconButton label="Back" tooltipSide="bottom" onClick={onBack}>
          <ArrowLeftIcon size={18} />
        </IconButton>
        <h1 className="min-w-0 flex-1 text-[17px] font-medium">All spaces</h1>
        <Button variant="secondary" leadingIcon={<PlusIcon size={16} />} onClick={onCreate}>
          New space
        </Button>
      </header>
      <main className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pb-8">
        <div className="mx-auto flex max-w-[1080px] flex-col gap-5 pt-2">
          <SearchField
            value={query}
            onValueChange={(text) => {
              setQuery(text);
              if (!text.trim()) setHits(null);
            }}
            shortcut={false}
            size="lg"
            aria-label="Search every library"
            placeholder="Search every library"
            className="w-full max-w-[520px]"
          />
          {error && <Callout tone="danger">{error}</Callout>}
          {wanted && hits ? (
            hits.length ? (
              <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {hits.map(({ source, excerpt }) => (
                  <div key={source.id} className="flex min-w-0 flex-col gap-1">
                    <SourceCard source={source} onRead={setReading} />
                    {excerpt && (
                      <p className="px-3 pb-2 text-[14px] leading-5 text-fg-2">
                        <HighlightMatch text={excerpt} query={wanted} />
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                variant="no-results"
                heading={`Nothing saved about “${wanted}”`}
                description="No space has it yet."
              />
            )
          ) : (
            spaces && (
              <>
                <p className="text-[14px] text-fg-2">
                  {plural(spaces.length, "space")}, {plural(total, "source")}
                </p>
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {spaces.map((s) => (
                    <li key={s.space.id} className="flex min-w-0 *:flex-1">
                      <SpaceCard
                        {...s}
                        onOpen={() => onOpen(s.space)}
                        onLibrary={() => onLibrary(s.space)}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
        </div>
      </main>
      <SavedCopy source={reading} onClose={() => setReading(null)} />
    </div>
  );
}

function SpaceCard({
  space,
  sources,
  folders,
  covers,
  inbox,
  plans,
  usedAt,
  unseen,
  due,
  answering,
  workers,
  onOpen,
  onLibrary,
}: SpaceSummary & { onOpen: () => void; onLibrary: () => void }) {
  const more = folders.length - FOLDERS_SHOWN;
  const plan = plans.find((p) => !p.draft);
  const today = todayHere();
  const late = comingUp(plans, today).filter((t) => t.days < 0).length;
  return (
    <InteractiveCard className="gap-3 p-4">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-[17px] leading-6 font-medium break-words">
          <InteractiveCardLink
            render={
              <button type="button" className="text-left">
                {space.name}
              </button>
            }
            onClick={onOpen}
          >
            {space.name}
          </InteractiveCardLink>
        </h2>
        <Badge>{PURPOSE_TEXT[space.purpose].name}</Badge>
      </div>
      <p className="-mt-2 text-[14px] text-fg-2">
        {answering || workers ? (
          <span className="text-info">
            {[answering && "Answering now", workers && `${plural(workers, "worker")} running`]
              .filter(Boolean)
              .join(", ")}
          </span>
        ) : usedAt ? (
          <>
            Used <RelativeTime date={usedAt} />
          </>
        ) : (
          "Not used yet"
        )}
      </p>
      {!!unseen.length && (
        <p className="flex items-start gap-1.5 text-[14px] leading-5 text-info">
          <RepeatIcon size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">{`New: ${unseen.join(", ")}`}</span>
        </p>
      )}
      {!!due && (
        <p className="flex items-start gap-1.5 text-[14px] leading-5 text-info">
          <ExamIcon size={16} className="mt-0.5 shrink-0" aria-hidden />
          {`${due} to practice`}
        </p>
      )}
      {!!covers.length && (
        <div className="grid grid-cols-4 gap-1 overflow-hidden rounded-lg">
          {covers.map((cover) => (
            <img
              key={cover.id}
              src={api.image(cover)}
              alt=""
              className="aspect-[4/3] w-full bg-white object-cover not-data-arrived:bg-hover"
            />
          ))}
        </div>
      )}
      {!!folders.length && (
        <ul aria-label="Folders" className="flex flex-wrap gap-1.5">
          {folders.slice(0, FOLDERS_SHOWN).map(({ name, sources: inside }) => (
            <li key={name} className="max-w-full min-w-0">
              <Badge variant="outline" className="max-w-full">
                <span className="truncate">{name}</span> {inside}
              </Badge>
            </li>
          ))}
          {more > 0 && <li className="text-[13px] text-fg-2">{`and ${more} more`}</li>}
        </ul>
      )}
      {plan && <ProgressBar label={plan.goal} value={doneShare(plan)} size="sm" />}
      {!!late && (
        <p className="text-[14px] text-danger">
          {late === 1 ? "1 task is late" : `${late} tasks are late`}
        </p>
      )}
      {plans.some((p) => p.draft) && (
        <p className="text-[14px] text-warning">A plan waits for your yes</p>
      )}
      <InteractiveCardAction className="mt-auto self-start">
        <Button
          variant="secondary"
          leadingIcon={<BooksIcon size={16} />}
          aria-label={`Library of ${space.name}, ${sources}`}
          onClick={onLibrary}
        >
          {`Library, ${sources}`}
          {!!inbox && <span className="text-fg-2">{`, ${inbox} in the inbox`}</span>}
        </Button>
      </InteractiveCardAction>
    </InteractiveCard>
  );
}
