import { ArticleIcon } from "@phosphor-icons/react/dist/csr/Article";
import { NotePencilIcon } from "@phosphor-icons/react/dist/csr/NotePencil";
import { PlayCircleIcon } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { useEffect, useState } from "react";
import type { SearchHit, Source } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { HighlightMatch } from "@/components/ui/highlight-match";
import {
  MorphDialog,
  MorphDialogContent,
  MorphDialogFade,
  MorphDialogImage,
  MorphDialogSubtitle,
  MorphDialogTitle,
  MorphDialogTrigger,
} from "@/components/ui/morph-dialog";
import { SearchField } from "@/components/ui/search-field";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "./api.ts";
import { Markdown } from "./markdown.tsx";

const KINDS = {
  page: { Icon: ArticleIcon, name: "Web page", open: "Open page", read: "Read saved copy" },
  video: { Icon: PlayCircleIcon, name: "Video", open: "Watch", read: "Read transcript" },
  note: { Icon: NotePencilIcon, name: "Note", open: "", read: "Open note" },
};

function Subtitle({ source }: { source: Source }) {
  const { Icon, name } = KINDS[source.kind];
  return (
    <>
      <Icon size={16} className="me-1.5 inline-block align-[-3px]" aria-hidden />
      {[name, ...source.labels].join(" · ")}
    </>
  );
}

export function SourceCard({
  source,
  onRead,
}: {
  source: Source;
  onRead: (source: Source) => void;
}) {
  const [open, setOpen] = useState(false);
  const image = source.hasImage && (
    <MorphDialogImage aspect="8 / 5">
      <img src={api.image(source)} alt="" className="size-full object-cover" />
    </MorphDialogImage>
  );
  return (
    <MorphDialog open={open} onOpenChange={setOpen}>
      <MorphDialogTrigger className="w-full">
        {image}
        <span className="relative block px-2 pt-2.5 pb-2">
          <MorphDialogTitle className="text-[16px] leading-5 font-medium">
            {source.title}
          </MorphDialogTitle>
          <MorphDialogSubtitle className="mt-1 text-[14px] text-fg-2">
            <Subtitle source={source} />
          </MorphDialogSubtitle>
        </span>
      </MorphDialogTrigger>
      <MorphDialogContent width={520}>
        {image}
        <div className="flex flex-col gap-3 p-4">
          <div>
            <MorphDialogTitle className="text-[22px] leading-7 font-medium">
              {source.title}
            </MorphDialogTitle>
            <MorphDialogSubtitle className="text-[15px] text-fg-2">
              <Subtitle source={source} />
            </MorphDialogSubtitle>
          </div>
          <MorphDialogFade className="flex flex-col items-start gap-4">
            <p className="text-[17px] leading-6">{source.reason}</p>
            {!source.hasCopy && (
              <Callout tone="note">
                No transcript was available, so the agent has not checked what is inside.
              </Callout>
            )}
            <div className="flex flex-wrap gap-2">
              {source.url && (
                <Button
                  variant="primary"
                  onClick={() => window.open(source.url!, "_blank", "noopener")}
                >
                  {KINDS[source.kind].open}
                </Button>
              )}
              {source.hasCopy && (
                <Button
                  variant={source.url ? "secondary" : "primary"}
                  onClick={() => {
                    setOpen(false);
                    onRead(source);
                  }}
                >
                  {KINDS[source.kind].read}
                </Button>
              )}
            </div>
          </MorphDialogFade>
        </div>
      </MorphDialogContent>
    </MorphDialog>
  );
}

export function Library({
  spaceId,
  sources,
  open,
  onOpenChange,
  onRead,
  onAsk,
}: {
  spaceId: string;
  sources: Source[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRead: (source: Source) => void;
  onAsk: (question: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    api.search(spaceId, wanted).then(
      (found) => current && setHits(found),
      () => current && setHits([]),
    );
    return () => {
      current = false;
    };
  }, [spaceId, wanted, sources]);

  const shown: SearchHit[] =
    wanted && hits ? hits : sources.map((source) => ({ source, excerpt: "" }));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={520} maxWidth={760} resizable>
        <SheetHeader>
          <SheetTitle>Library</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-4 pb-6">
            <SearchField
              value={query}
              onValueChange={setQuery}
              shortcut={false}
              size="lg"
              aria-label="Search the library"
              placeholder="Search titles and what is inside"
            />
            <div className="grid grid-cols-2 gap-2">
              {shown.map(({ source, excerpt }) => (
                <div key={source.id} className="flex flex-col gap-1">
                  <SourceCard source={source} onRead={onRead} />
                  {excerpt && (
                    <p className="px-3 pb-2 text-[14px] leading-5 text-fg-2">
                      <HighlightMatch text={excerpt} query={wanted} />
                    </p>
                  )}
                </div>
              ))}
            </div>
            {!shown.length &&
              (wanted ? (
                <EmptyState
                  variant="no-results"
                  heading={`Nothing saved about “${wanted}”`}
                  description="The agent can look for it on the web."
                >
                  <Button
                    variant="primary"
                    onClick={() => {
                      onOpenChange(false);
                      onAsk(`Find sources about ${wanted}`);
                    }}
                  >
                    Ask the agent to find it
                  </Button>
                </EmptyState>
              ) : (
                <EmptyState
                  variant="first-use"
                  heading="Nothing saved yet"
                  description="Ask for something and the best sources land here."
                />
              ))}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

export function SavedCopy({ source, onClose }: { source: Source | null; onClose: () => void }) {
  return (
    <Sheet open={!!source} onOpenChange={(open) => !open && onClose()}>
      <SheetContent defaultWidth={640} maxWidth={900} resizable>
        <SheetHeader>
          <SheetTitle>{source?.title}</SheetTitle>
        </SheetHeader>
        <SheetBody>{source && <SavedText key={source.id} source={source} />}</SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function SavedText({ source }: { source: Source }) {
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    api.text(source).then(
      (t) => current && setText(t),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [source]);
  if (failed) return <Callout tone="danger">The saved copy could not be opened.</Callout>;
  return (
    <div className="pb-8">
      <Markdown text={text} />
    </div>
  );
}
