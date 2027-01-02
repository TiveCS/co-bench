import { CheckSquareIcon } from "@phosphor-icons/react/dist/csr/CheckSquare";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AskAbout,
  AskAboutButton,
  AskAboutFrom,
  AskSelection,
  sourceSubject,
} from "./subjects.tsx";
import { ArticleIcon } from "@phosphor-icons/react/dist/csr/Article";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { FilePdfIcon } from "@phosphor-icons/react/dist/csr/FilePdf";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { FolderIcon } from "@phosphor-icons/react/dist/csr/Folder";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { ListNumbersIcon } from "@phosphor-icons/react/dist/csr/ListNumbers";
import { NotePencilIcon } from "@phosphor-icons/react/dist/csr/NotePencil";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { PlayCircleIcon } from "@phosphor-icons/react/dist/csr/PlayCircle";
import { ScalesIcon } from "@phosphor-icons/react/dist/csr/Scales";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { WaveformIcon } from "@phosphor-icons/react/dist/csr/Waveform";
import { FolderSimplePlusIcon } from "@phosphor-icons/react/dist/csr/FolderSimplePlus";
import { TagIcon } from "@phosphor-icons/react/dist/csr/Tag";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { use, useEffect, useRef, useState } from "react";
import type { KeptCard } from "../../shared/cards.ts";
import {
  type PcStatus,
  type Find,
  KEEP_DELETED_DAYS,
  MAX_SUBJECTS,
  type SearchHit,
  type Source,
  type Subject,
} from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { findSources } from "./find-sources.ts";
import { FetchAgainButton } from "./fetch-again.tsx";
import { PcLine } from "./pc-line.tsx";
import { Callout } from "@/components/ui/callout";
import { Combobox } from "@/components/ui/combobox";
import { EmptyState } from "@/components/ui/empty-state";
import { HighlightMatch } from "@/components/ui/highlight-match";
import { LightboxTrigger } from "@/components/ui/lightbox";
import {
  MorphDialog,
  MorphDialogContent,
  MorphDialogFade,
  MorphDialogImage,
  MorphDialogSubtitle,
  MorphDialogTitle,
  MorphDialogTrigger,
} from "@/components/ui/morph-dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { dayKey, dayTitle, timeText, timeTitle } from "./time.ts";
import { Versions, versionsText } from "./versions.tsx";
import { CalmSearch } from "./calm-search.tsx";
import { BackTitle } from "./back-title.tsx";
import { folderName, isInFolder, tidyFolder, topFolder } from "../../shared/folders.ts";
import { splitPages } from "../../shared/pdf-pages.ts";
import { type Adding, AddSources } from "./adding.tsx";
import { api } from "./api.ts";
import { CardView } from "./cards.tsx";
import { PageChapters } from "./chapters.tsx";
import { WhereButton } from "./go-to-source.tsx";
import { FolderPicker } from "./folder-picker.tsx";
import { Links, StillUnclearButton } from "./links.tsx";
import { Inbox } from "./inbox.tsx";
import { hasLabels, LabelEditor, LabelFilter } from "./label-filter.tsx";
import type { Claim } from "../../shared/claims.ts";
import { ClaimList, ClaimsBadge } from "./claims.tsx";
import { Markdown } from "./markdown.tsx";
import { LabelPicker } from "./label-filter.tsx";
import { useLeave } from "./go-anywhere.tsx";
import { HoldCards, Masonry } from "./masonry.tsx";
import { PictureCarousel, PictureViewer, type Shown } from "./pictures.tsx";

const KINDS = {
  page: { Icon: ArticleIcon, name: "Web page", open: "Open page", read: "Read saved copy" },
  video: { Icon: PlayCircleIcon, name: "Video", open: "Watch", read: "Read transcript" },
  note: { Icon: NotePencilIcon, name: "Note", open: "", read: "Open note" },
  image: {
    Icon: ImageIcon,
    name: "Your picture",
    open: "Open picture",
    read: "What the agent saw",
  },
  file: { Icon: FileTextIcon, name: "Your file", open: "Download", read: "Read saved copy" },
  pdf: { Icon: FilePdfIcon, name: "PDF", open: "Open PDF", read: "Read the text" },
  steps: { Icon: ListNumbersIcon, name: "Steps", open: "", read: "Open steps" },
  map: { Icon: PathIcon, name: "Map", open: "", read: "Open map" },
  comparison: { Icon: ScalesIcon, name: "Comparison", open: "", read: "Open comparison" },
};

/** A recording is a file that plays. */
const kindOf = (source: Source) =>
  source.mime
    ? {
        ...KINDS.file,
        ...(source.mime.startsWith("video/")
          ? { Icon: PlayCircleIcon, name: "Your video", open: "Play" }
          : { Icon: WaveformIcon, name: "Your recording", open: "Play" }),
        read: "What Gemini heard",
      }
    : KINDS[source.kind];

/** The day comes first, because a narrow card cuts off the end. */
function Subtitle({ source, when }: { source: Source; when: string }) {
  const { Icon, name } = kindOf(source);
  const pages = source.pages && `${source.pages} ${source.pages === 1 ? "page" : "pages"}`;
  return (
    <>
      <Icon size={16} className="me-1.5 inline-block align-[-3px]" aria-hidden />
      {[
        ...(source.waiting ? ["Waiting for its transcript"] : []),
        source.versions.length ? versionsText(source.versions) : when,
        ...(source.waiting ? [] : [name]),
        ...(pages ? [pages] : []),
        ...source.labels,
        ...(source.from ? [`From ${source.from}`] : []),
      ].join(" · ")}
    </>
  );
}

export function opens(source: Source): string | null {
  if (source.kind === "pdf" || source.original) return api.original(source);
  if (source.url) return source.url;
  if (source.attachmentId && !source.versions.length)
    return api.file(source.spaceId, source.attachmentId);
  return source.kind === "image" ? api.image(source) : null;
}

const WAITING =
  "Its transcript is not here yet. Co-Bench fetches it through your PC by itself. The top of the library shows how far it is.";

/** Why the agent cannot search inside. A picture needs no reason. */
const NO_COPY: Partial<Record<Source["kind"], string>> = {
  video: "No transcript was available, so the agent has not checked what is inside.",
  page: "Only the link was saved, because the page could not be read.",
  pdf: "Its pages are pictures, so a search does not find the words in it. The agent can still look at the pages.",
};

export function SourceCard({
  source,
  onRead,
  onShelve,
  mover,
}: {
  source: Source;
  onRead: (source: Source) => void;
  /** Puts it in this library, or takes it out again. Left out where no library is open. */
  onShelve?: (source: Source, on: boolean) => void;
  /** The control that moves it to another folder, where moving makes sense. */
  mover?: React.ReactNode;
}) {
  const hold = use(HoldCards);
  const [open, setNow] = useState(false);
  const setOpen = (next: boolean) => {
    setNow(next);
    hold?.(next);
  };
  useLeave(() => open && setOpen(false));
  /** Opened again while it still closes, it would show what it knew before. */
  const [visit, setVisit] = useState(0);
  const [broken, setBroken] = useState(false);
  const image = source.hasImage && !broken && (
    <MorphDialogImage aspect="8 / 5">
      <img
        src={api.image(source)}
        alt=""
        // Firefox else shows a picture that is already there one moment later than its card.
        decoding="sync"
        onError={() => setBroken(true)}
        // What a card shows is often a drawing with words at its edge, so it is never cut off.
        className={`size-full ${source.cardId ? "bg-white object-contain" : `object-cover ${source.pages ? "object-top" : ""}`}`}
      />
    </MorphDialogImage>
  );
  return (
    <AskAboutFrom onLeave={() => setOpen(false)}>
      <MorphDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setVisit((n) => n + 1);
        }}
      >
        <MorphDialogTrigger className="w-full">
          {image}
          <span className="relative block px-2 pt-2.5 pb-2">
            <MorphDialogTitle className="line-clamp-2! text-[16px]! leading-5 font-medium whitespace-normal!">
              {source.title}
            </MorphDialogTitle>
            <MorphDialogSubtitle
              className={`mt-1 text-[14px] text-fg-2 ${source.waiting || source.versions.length ? "whitespace-normal!" : ""}`}
            >
              <Subtitle source={source} when={dayTitle(dayKey(source.savedAt))} />
            </MorphDialogSubtitle>
          </span>
        </MorphDialogTrigger>
        <SourceDialog
          source={source}
          visit={visit}
          onLeave={() => setOpen(false)}
          onRead={onRead}
          onShelve={onShelve}
          mover={mover}
        />
      </MorphDialog>
    </AskAboutFrom>
  );
}

/** A source opened from somewhere without a card. */
export function SourceWindow({
  source,
  onClose,
  onRead,
}: {
  /** Null when it is closed. */
  source: Source | null;
  onClose: () => void;
  onRead: (source: Source) => void;
}) {
  /** It still shows while it closes. */
  const [last, setLast] = useState(source);
  const [visit, setVisit] = useState(0);
  const [before, setBefore] = useState(source);
  if (source !== before) {
    setBefore(source);
    if (source) setLast(source);
    if (source && source.id !== before?.id) setVisit(visit + 1);
  }
  return (
    <AskAboutFrom onLeave={onClose}>
      <MorphDialog open={!!source} onOpenChange={(open) => !open && onClose()}>
        {last && <SourceDialog source={last} visit={visit} onLeave={onClose} onRead={onRead} />}
      </MorphDialog>
    </AskAboutFrom>
  );
}

function SourceDialog({
  source,
  visit,
  mover,
  ...rest
}: {
  source: Source;
  /** Another number for each time it opens. */
  visit: number;
  onLeave: () => void;
} & Pick<React.ComponentProps<typeof SourceCard>, "onRead" | "onShelve" | "mover">) {
  /** Linked sources opened from here, one after the other. */
  const [path, setPath] = useState<Source[]>([]);
  const [seen, setSeen] = useState(visit);
  if (seen !== visit) {
    setSeen(visit);
    setPath([]);
  }
  const at = path.at(-1) ?? source;
  return (
    <MorphDialogContent width={picturesOf(at).length ? 1040 : 620}>
      <SourceDetails
        key={`${at.id} ${visit}`}
        source={at}
        back={path.length ? (path.at(-2) ?? source) : null}
        onBack={() => setPath(path.slice(0, -1))}
        onOpen={(next) => setPath([...path, next])}
        mover={at === source ? mover : undefined}
        {...rest}
      />
    </MorphDialogContent>
  );
}

/** One source in full, inside the open card. A linked source takes the place of the one before. */
function SourceDetails({
  source,
  back,
  onBack,
  onOpen,
  onLeave,
  onRead,
  onShelve,
  mover,
}: {
  source: Source;
  /** The source it was opened from. */
  back: Source | null;
  onBack: () => void;
  onOpen: (source: Source) => void;
  onLeave: () => void;
} & Pick<React.ComponentProps<typeof SourceCard>, "onRead" | "onShelve" | "mover">) {
  const link = opens(source);
  const pictures = picturesOf(source);
  const { versions } = source;
  const [picked, setPicked] = useState(0);
  // A new version shows at once, and one that is taken out leaves its place to the newest.
  const [count, setCount] = useState(-1);
  if (count !== versions.length) {
    setCount(versions.length);
    setPicked(0);
  }
  const ofTheirs = source.kind === "image";
  /** The shape of the user's own picture, so a tall drawing gets a tall place. */
  const [shape, setShape] = useState(1);
  const top = useRef<HTMLDivElement>(null);
  // The one before was scrolled down to its links.
  useEffect(() => {
    if (back) top.current?.scrollIntoView({ block: "start" });
  }, [back]);
  return (
    <div
      ref={top}
      // On a PC the picture stays on the left while the rest scrolls.
      className={
        pictures.length ? "md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] md:gap-x-2" : ""
      }
    >
      {back && (
        <div className="col-span-full p-2 pr-11">
          <Button
            variant="ghost"
            className="max-w-full min-w-0"
            leadingIcon={<ArrowLeftIcon size={16} />}
            onClick={onBack}
          >
            <span className="block truncate">{`Back to ${back.title}`}</span>
          </Button>
        </div>
      )}
      {!!pictures.length && (
        <div
          className="[--shape:8/5] md:sticky md:top-2 md:self-start md:data-tall:[--shape:var(--tall)]"
          data-tall={ofTheirs || !!source.pages || undefined}
          style={{ "--tall": source.pages ? 0.75 : shape } as React.CSSProperties}
          onLoadCapture={({ target }) => {
            if (ofTheirs && target instanceof HTMLImageElement && target.naturalHeight)
              setShape(Math.min(1.6, Math.max(0.8, target.naturalWidth / target.naturalHeight)));
          }}
        >
          <MorphDialogImage aspect="var(--shape)">
            <PictureCarousel
              label={`Pictures of ${source.title}`}
              pictures={pictures}
              cover={
                source.hasImage && !source.pages && !source.cardId && !versions.length
                  ? `object-cover ${ofTheirs ? "bg-white md:object-contain!" : ""}`
                  : undefined
              }
              {...(versions.length && {
                at: picked,
                onAt: setPicked,
              })}
            />
          </MorphDialogImage>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-3 p-4">
        <div>
          {/* Without a picture or a way back above it, the title shares its line with the close button. */}
          <MorphDialogTitle
            className={`text-[22px] leading-7 font-medium ${back ? "" : pictures.length ? "md:pr-6" : "pr-6"}`}
          >
            {source.title}
          </MorphDialogTitle>
          <MorphDialogSubtitle className="text-[15px] leading-5! whitespace-normal! text-fg-2">
            <Subtitle source={source} when={`Saved ${timeText(source.savedAt)}`} />
          </MorphDialogSubtitle>
        </div>
        <MorphDialogFade className="flex flex-col items-start gap-4">
          <p className="text-[17px] leading-6">{source.reason}</p>
          {!source.hasCopy && NO_COPY[source.kind] && (
            <Callout tone="note">{source.waiting ? WAITING : NO_COPY[source.kind]}</Callout>
          )}
          <div className="flex flex-wrap gap-2">
            {link && (
              <Button variant="primary" onClick={() => window.open(link, "_blank", "noopener")}>
                {kindOf(source).open}
              </Button>
            )}
            {source.hasCopy && (
              <Button
                variant={link ? "secondary" : "primary"}
                onClick={() => {
                  onLeave();
                  onRead(source);
                }}
              >
                {kindOf(source).read}
              </Button>
            )}
            <AskAboutButton size="md" subjects={[sourceSubject(source)]} />
            <StillUnclearButton source={source} onLeave={onLeave} />
            {source.kind === "video" && source.url && <FetchAgainButton source={source} />}
            {onShelve && (
              <Button
                variant={source.here ? "ghost" : "secondary"}
                leadingIcon={source.here && !source.from && <TrashIcon size={16} />}
                onClick={() => {
                  onLeave();
                  onShelve(source, !source.here);
                }}
              >
                {!source.here
                  ? "Add to this library"
                  : source.from
                    ? "Take out of this library"
                    : "Delete"}
              </Button>
            )}
          </div>
          {source.here && <Versions source={source} at={picked} onPick={setPicked} />}
          {source.here && (mover ?? <WhereButton source={source} onGo={onLeave} />)}
          <Links source={source} onOpen={onOpen} onLeave={onLeave} />
        </MorphDialogFade>
      </div>
    </div>
  );
}

/** Everything there is to see of a source: its cover and the pictures inside, or the pages of a PDF. */
function picturesOf(source: Source): Shown[] {
  const about = (picture: number, title: string): Subject => ({
    kind: "picture",
    title: title.slice(0, 200),
    sourceId: source.id,
    picture,
    text: "",
  });
  if (source.pages)
    return Array.from({ length: source.pages }, (_, i) => ({
      src: api.picture(source.spaceId, source.id, i + 1),
      alt: `Page ${i + 1} of ${source.title}`,
      about: about(i + 1, `Page ${i + 1}, ${source.title}`),
    }));
  if (source.versions.length)
    return source.versions
      .map(({ id, at, note }, i) => ({
        src: api.picture(source.spaceId, id),
        alt: `${source.title}, ${timeText(at)}`,
        caption: `${timeTitle(at)}. ${note}`,
        about: about(i + 1, `${source.title.slice(0, 150)}, ${timeText(at)}`),
      }))
      .toReversed();
  return [
    ...(source.hasImage
      ? [
          {
            src: api.image(source),
            alt: source.title,
            about:
              source.kind === "image" ? sourceSubject(source) : about(0, `Cover, ${source.title}`),
          },
        ]
      : []),
    ...source.pictures.map(({ caption, width, height }, i) => ({
      src: api.picture(source.spaceId, source.id, i + 1),
      alt: caption || `Picture ${i + 1}`,
      caption,
      about: about(
        i + 1,
        `${caption.slice(0, 100) || `Picture ${i + 1}`}, ${source.title.slice(0, 150)}`,
      ),
      width,
      height,
    })),
  ];
}

function FolderCard({
  name,
  sources,
  onOpen,
}: {
  name: string;
  sources: Source[];
  onOpen: () => void;
}) {
  const covers = sources.filter((s) => s.hasImage).slice(0, 4);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-col rounded-xl border border-line bg-raised p-1 text-left transition-colors outline-none hover:border-line-2 hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
    >
      {!!covers.length && (
        <span
          className={`grid aspect-[8/5] gap-0.5 overflow-hidden rounded-lg ${covers.length > 1 ? "grid-cols-2" : ""}`}
        >
          {covers.map((s) => (
            <img
              key={s.id}
              src={api.image(s)}
              alt=""
              decoding="sync"
              className="size-full min-h-0 bg-white object-cover"
            />
          ))}
        </span>
      )}
      <span className="flex items-center gap-2 px-2 pt-2.5 pb-2 text-[16px] leading-5 font-medium">
        <FolderIcon size={18} className="shrink-0 text-fg-2" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="text-[14px] font-normal text-fg-2 tabular">{sources.length}</span>
      </span>
    </button>
  );
}

const bringIntoView = (el: HTMLElement | null) => {
  // The panel slides in and the cards find their places first.
  const wait = setTimeout(() => el?.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
  return () => clearTimeout(wait);
};

const ALL_TYPES = "All types";

export type LibraryView = "library" | "inbox" | "add";

export function Library({
  spaceId,
  sources,
  deleted,
  inbox,
  view,
  onView,
  adding,
  onLink,
  onSaveFind,
  onDismiss,
  onRead,
  onShelve,
  onMove,
  onLabel,
  onAsk,
  target,
  pc,
}: {
  spaceId: string;
  sources: Source[];
  deleted: Source[];
  inbox: Find[];
  /** What the panel shows. Null when it is closed. */
  view: LibraryView | null;
  onView: (view: LibraryView | null) => void;
  adding: Adding;
  onLink: (link: string) => Promise<void>;
  onSaveFind: (find: Find) => Promise<void>;
  onDismiss: (finds: Find[]) => void;
  onRead: (source: Source) => void;
  onShelve: (sources: Source[], on: boolean) => void;
  onMove: (sources: Source[], folder: string | null) => void;
  onLabel: (sources: Source[], label: string, on: boolean) => void;
  onAsk: (question: string) => void;
  /** The source to open the library at. Each press is a new one. */
  target: { id: string } | null;
  pc: PcStatus | null;
}) {
  const room = Math.round(window.innerWidth * (window.innerWidth < 768 ? 1 : 0.85));
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    if (!wanted) return;
    let current = true;
    findSources(spaceId, wanted).then(
      (found) => current && setHits(found),
      () => current && setHits([]),
    );
    return () => {
      current = false;
    };
  }, [spaceId, wanted, sources]);

  // Files dragged over the open library bring up the place to drop them.
  useEffect(() => {
    if (view !== "library") return;
    const show = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && onView("add");
    window.addEventListener("dragenter", show);
    return () => window.removeEventListener("dragenter", show);
  }, [view, onView]);

  const [opened, setOpened] = useState<string | null>(null);
  const [bin, setBin] = useState(false);
  const ask = use(AskAbout);
  /** What is ticked, or null when the user is not selecting. It stays while they search and open folders. */
  const [ticked, setTicked] = useState<Source[] | null>(null);
  const names = [...new Set(sources.flatMap((s) => s.folder ?? []))];
  // The agent can empty the open folder at any time. Then the one around it opens, if that is still there.
  const folder = opened
    ? [opened, topFolder(opened)].find((f) => names.some((name) => isInFolder(name, f)))
    : undefined;
  const inside = folder ? sources.filter((s) => isInFolder(s.folder, folder)) : sources;
  /** The folders to open from here, each with everything in it. */
  const folders = [
    ...Map.groupBy(
      inside.filter((s) => s.folder !== null && s.folder !== folder),
      (s) => (folder ? s.folder! : topFolder(s.folder!)),
    ),
  ].map(([id, held]) => ({ id, inside: held }));
  const [picked, setPicked] = useState<string[]>([]);
  const [type, setType] = useState<string | null>(null);
  // Whatever was open, searched or ticked before would hide the source to go to.
  const [went, setWent] = useState(target);
  if (target !== went) {
    setWent(target);
    const source = target && sources.find((s) => s.id === target.id);
    if (source) {
      setOpened(source.folder);
      setQuery("");
      setPicked([]);
      setType(null);
      setTicked(null);
    }
  }
  // A search always looks through every folder.
  const searching = !!wanted && !!hits;
  const scope = searching ? hits : inside.map((source) => ({ source, excerpt: "" }));
  // A label can disappear when the agent changes it.
  const labels = picked.filter((l) =>
    [...sources, ...scope.map((hit) => hit.source)].some((s) => s.labels.includes(l)),
  );
  const types = Map.groupBy(
    scope.map((hit) => hit.source).filter((s) => hasLabels(s, labels)),
    (s) => kindOf(s).name,
  );
  // The picked one stays in the list when a search leaves nothing of it, so it can be changed.
  const typeItems = [
    { value: ALL_TYPES, label: ALL_TYPES, hint: undefined },
    ...[...new Set([...types.keys(), ...(type ? [type] : [])])].toSorted().map((name) => ({
      value: name,
      label: name,
      hint: types.get(name)?.length ?? 0,
    })),
  ];
  const ofType = (source: Source) => !type || kindOf(source).name === type;
  const filters = [...labels, ...(type ? [type] : [])];
  const clear = () => {
    setPicked([]);
    setType(null);
  };
  // Without a search or a filter, sources in other folders stay in their folders.
  const browsing = !searching && !filters.length;
  const shown = scope
    .filter(({ source }) =>
      browsing ? source.folder === (folder ?? null) : hasLabels(source, labels) && ofType(source),
    )
    .map((hit) => ({ id: hit.source.id, ...hit }));
  const places = [...new Set(names.flatMap((name) => [topFolder(name), name]))].toSorted();
  // What was ticked can change or go away while the user selects.
  const chosen = (ticked ?? []).flatMap(({ id, here }) =>
    here ? (sources.find((s) => s.id === id) ?? []) : (ticked!.find((s) => s.id === id) ?? []),
  );
  const mine = chosen.filter((s) => s.here);
  /** Everything the user can see or open from here. */
  const reachable = browsing ? inside : shown.map((hit) => hit.source);
  const rest = reachable.filter((s) => !chosen.some((c) => c.id === s.id));
  const allLabels = [...new Set(sources.flatMap((s) => s.labels))];
  const results = (found: typeof shown) => (
    <Masonry items={found} height={(hit) => (hit.source.hasImage ? 3 : 1)}>
      {({ source, excerpt }) => (
        <div
          // It comes into view once it is there, also when the library was closed.
          ref={browsing && source.id === target?.id ? bringIntoView : undefined}
          data-target={(browsing && source.id === target?.id) || undefined}
          className="flex flex-col gap-1 rounded-xl data-target:ring-2 data-target:ring-info data-target:ring-offset-4 data-target:ring-offset-raised"
        >
          <Tickable
            source={source}
            ticked={ticked}
            onTick={(on) =>
              setTicked((now) =>
                on ? [...(now ?? []), source] : (now ?? []).filter((s) => s.id !== source.id),
              )
            }
          >
            <SourceCard
              source={source}
              onRead={onRead}
              onShelve={(s, on) => onShelve([s], on)}
              mover={
                <>
                  <LabelEditor
                    source={source}
                    labels={allLabels}
                    onLabel={(label, on) => onLabel([source], label, on)}
                  />
                  <Combobox
                    label="Folder"
                    noun="folders"
                    placeholder="Pick or name a folder"
                    className="w-full"
                    options={places.map((name) => ({ value: name, label: name }))}
                    value={source.folder}
                    onValueChange={(to) => onMove([source], to)}
                    onCreate={(written) => {
                      const name = tidyFolder(written) ?? written;
                      return { value: name, label: name };
                    }}
                  />
                  <p className="-mt-2 text-[14px] text-fg-2">
                    For a folder inside another, type “Lessons/Hands”.
                  </p>
                </>
              }
            />
          </Tickable>
          {!browsing && source.folder && source.here && <WhereButton source={source} />}
          {excerpt && (
            <p className="px-3 pb-2 text-[14px] leading-5 text-fg-2">
              <HighlightMatch text={excerpt} query={wanted} />
            </p>
          )}
        </div>
      )}
    </Masonry>
  );
  return (
    <Sheet open={view !== null} onOpenChange={(open) => !open && onView(null)}>
      {/* On a PC there is always a strip beside it to press, which closes it. */}
      <SheetContent
        defaultWidth={Math.min(1100, room)}
        maxWidth={Math.min(1400, room)}
        className="md:max-w-[85%]"
        resizable
      >
        <SheetHeader>
          <SheetTitle>Library</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {view === "inbox" ? (
            <Inbox
              finds={inbox}
              onBack={() => onView("library")}
              onSave={onSaveFind}
              onDismiss={onDismiss}
            />
          ) : view === "add" ? (
            <AddSources adding={adding} onLink={onLink} onBack={() => onView("library")} />
          ) : (
            <div className="flex flex-col gap-4 pb-6">
              <div className="flex items-center gap-2">
                <CalmSearch
                  value={query}
                  onValueChange={setQuery}
                  shortcut={false}
                  size="lg"
                  aria-label="Search the library"
                  placeholder="Search titles and what is inside"
                  className="min-w-0 flex-1"
                />
                <Button
                  variant="primary"
                  size="lg"
                  leadingIcon={<PlusIcon size={16} />}
                  onClick={() => onView("add")}
                >
                  Add
                </Button>
              </div>
              {pc && sources.some((s) => s.waiting) && <PcLine status={pc} />}
              <LabelFilter
                sources={scope.map((hit) => hit.source).filter(ofType)}
                picked={labels}
                showsFolders={!searching}
                onPick={setPicked}
              />
              <div className="flex flex-wrap gap-2 empty:hidden">
                {browsing && !folder && !!inbox.length && (
                  <Button
                    variant="secondary"
                    leadingIcon={<TrayIcon size={16} />}
                    onClick={() => onView("inbox")}
                  >
                    {`Inbox, ${inbox.length}`}
                  </Button>
                )}
                {(typeItems.length > 2 || type) && (
                  <div className="w-36">
                    <Select
                      items={typeItems}
                      value={type ?? ALL_TYPES}
                      onValueChange={(next) => setType(next === ALL_TYPES ? null : next)}
                    >
                      <SelectTrigger aria-label="Type" />
                      <SelectPopup alignItemWithTrigger={false}>
                        {typeItems.map(({ value, label, hint }) => (
                          <SelectItem key={value} value={value} hint={hint}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                )}
                {!ticked && !!sources.length && (
                  <Button leadingIcon={<CheckSquareIcon size={16} />} onClick={() => setTicked([])}>
                    Select several
                  </Button>
                )}
              </div>
              {!searching && folder && (
                <h3 className="flex min-w-0">
                  <BackTitle
                    to={
                      folder === topFolder(folder) ? "All folders" : `Back to ${topFolder(folder)}`
                    }
                    onBack={() =>
                      setOpened(folder === topFolder(folder) ? null : topFolder(folder))
                    }
                  >
                    {folder}
                  </BackTitle>
                </h3>
              )}
              {browsing && !!folders.length && (
                <Masonry items={folders} height={(f) => (f.inside.some((s) => s.hasImage) ? 3 : 1)}>
                  {(f) => (
                    <FolderCard
                      name={folderName(f.id)}
                      sources={f.inside}
                      onOpen={() => setOpened(f.id)}
                    />
                  )}
                </Masonry>
              )}
              {results(shown.filter((hit) => hit.source.here))}
              {shown.some((hit) => !hit.source.here) && (
                <section aria-label="In your other spaces" className="flex flex-col gap-3">
                  <h3 className="text-[17px] font-medium">In your other spaces</h3>
                  {results(shown.filter((hit) => !hit.source.here))}
                </section>
              )}
              {!shown.length && !!filters.length && (
                <EmptyState
                  variant="no-results"
                  heading={`Nothing here with ${filters.join(" and ")}`}
                >
                  <Button onClick={clear}>Clear filters</Button>
                </EmptyState>
              )}
              {!shown.length &&
                !filters.length &&
                (searching || !sources.length) &&
                (wanted ? (
                  <EmptyState
                    variant="no-results"
                    heading={`Nothing saved about “${wanted}”`}
                    description="The agent can look for it on the web."
                  >
                    <Button
                      variant="primary"
                      onClick={() => {
                        onView(null);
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
                    description="Ask for something and the best sources land here, or add your own."
                  >
                    <Button onClick={() => onView("add")}>Add files or a link</Button>
                  </EmptyState>
                ))}
              {browsing && !folder && !!deleted.length && (
                <section className="flex flex-col gap-2 border-t border-line pt-4">
                  <Button
                    variant="ghost"
                    className="self-start"
                    aria-expanded={bin}
                    leadingIcon={<TrashIcon size={16} />}
                    onClick={() => setBin(!bin)}
                  >
                    {`Recently deleted, ${deleted.length}`}
                  </Button>
                  {bin && (
                    <>
                      <p className="px-2.5 text-[14px] text-fg-2">
                        Gone for good after {KEEP_DELETED_DAYS} days.
                      </p>
                      <ul>
                        {deleted.map((source) => (
                          <li key={source.id} className="flex items-center gap-3 px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 truncate text-[15px]">
                              {source.title}
                            </span>
                            <Button
                              aria-label={`Restore ${source.title}`}
                              onClick={() => onShelve([source], true)}
                            >
                              Restore
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              )}
              {ticked && (
                <div
                  role="toolbar"
                  aria-label="Selected sources"
                  className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-2 rounded-xl border border-line-2 bg-raised p-2 shadow-pop"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <output className="me-auto px-1.5 text-[14px] text-fg-2">
                      {chosen.length ? `${chosen.length} selected` : "Tap the ones you want"}
                    </output>
                    {!!rest.length && (
                      <Button onClick={() => setTicked([...chosen, ...rest])}>
                        {`Select all ${chosen.length + rest.length}`}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => setTicked(null)}>
                      Done
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <LabelPicker
                      sources={mine}
                      labels={allLabels}
                      onLabel={(label, on) => onLabel(mine, label, on)}
                    >
                      <Button
                        aria-label="Labels"
                        leadingIcon={<TagIcon size={16} />}
                        disabled={!mine.length}
                      >
                        Labels
                      </Button>
                    </LabelPicker>
                    <FolderPicker folders={places} onPick={(to) => onMove(mine, to)}>
                      <Button
                        aria-label="Move to a folder"
                        leadingIcon={<FolderSimplePlusIcon size={16} />}
                        disabled={!mine.length}
                      >
                        Move
                      </Button>
                    </FolderPicker>
                    <Button
                      leadingIcon={<TrashIcon size={16} />}
                      disabled={!mine.length}
                      onClick={() => {
                        setTicked(chosen.filter((s) => !s.here));
                        onShelve(mine, false);
                      }}
                    >
                      Delete
                    </Button>
                    {ask && (
                      <Button
                        variant="primary"
                        disabled={!chosen.length || chosen.length > MAX_SUBJECTS}
                        onClick={() => {
                          setTicked(null);
                          ask(chosen.map(sourceSubject));
                        }}
                      >
                        Ask about these
                      </Button>
                    )}
                  </div>
                  {chosen.length > MAX_SUBJECTS && (
                    <p className="px-1.5 text-[14px] text-fg-2">
                      You can ask about up to {MAX_SUBJECTS} at once.
                    </p>
                  )}
                  {mine.length < chosen.length && (
                    <p className="px-1.5 text-[14px] text-fg-2">
                      Labels, moving and deleting count only for the {mine.length} in this space’s
                      library.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** While the user selects, a press ticks the card and does not open it. */
function Tickable({
  source,
  ticked,
  onTick,
  children,
}: {
  source: Source;
  ticked: Source[] | null;
  onTick: (on: boolean) => void;
  children: React.ReactNode;
}) {
  const on = !!ticked?.some((s) => s.id === source.id);
  return (
    <div className="relative">
      <div inert={!!ticked}>{children}</div>
      {ticked && (
        <div className={`absolute inset-0 rounded-xl ${on ? "ring-2 ring-fg" : ""}`}>
          <Checkbox
            label={<span className="sr-only">{source.title}</span>}
            checked={on}
            onCheckedChange={onTick}
            className="size-full cursor-pointer p-3"
          />
        </div>
      )}
    </div>
  );
}

export function SavedCopy({ source, onClose }: { source: Source | null; onClose: () => void }) {
  const text = useRef<HTMLDivElement>(null);
  return (
    <Sheet open={!!source} onOpenChange={(open) => !open && onClose()}>
      <SheetContent defaultWidth={640} maxWidth={900} resizable>
        <SheetHeader>
          <SheetTitle>{source?.title}</SheetTitle>
          <PageChapters key={source?.id} text={text} />
        </SheetHeader>
        <SheetBody data-scroller>
          {source && (
            <AskAboutFrom onLeave={onClose}>
              <div ref={text}>
                <SavedText key={source.id} source={source} />
              </div>
            </AskAboutFrom>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** The words of one page, with the page itself a tap away. */
function PdfPage({ page, text, about }: { page: number; text: string; about?: Subject }) {
  const [seen, setSeen] = useState(false);
  return (
    <section
      aria-label={`Page ${page}`}
      data-page={page}
      className="flex flex-col gap-3 border-b border-line py-5 [contain-intrinsic-size:auto_400px] [content-visibility:auto] first:pt-0 last:border-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="me-auto text-[15px] font-medium text-fg-2">Page {page}</h3>
        {about && <AskAboutButton subjects={[about]} label="Ask about it" />}
        <Button aria-expanded={seen} onClick={() => setSeen(!seen)}>
          {seen ? "Hide the page" : "See the page"}
        </Button>
      </div>
      {seen && (
        <LightboxTrigger
          index={page - 1}
          className="min-h-40 w-full border border-line-2 bg-white"
          imgClassName="h-auto"
        />
      )}
      <p className="text-[16px] leading-7 whitespace-pre-line">
        {text || "This page has no text, only pictures."}
      </p>
    </section>
  );
}

function SavedText({ source }: { source: Source }) {
  const [saved, setSaved] = useState<string | KeptCard | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    (source.cardId ? api.card(source) : api.text(source)).then(
      (found) => current && setSaved(found),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [source]);
  if (failed) return <Callout tone="danger">The saved copy could not be opened.</Callout>;
  if (saved === null) return null;
  const inside = picturesOf(source).slice(source.hasImage && !source.pages ? 1 : 0);
  const pages = source.kind === "pdf" && typeof saved === "string" ? splitPages(saved) : [];
  return (
    <div className="pb-8">
      <AskAboutButton className="mb-5" subjects={[sourceSubject(source)]} />
      <AskSelection source={source}>
        {inside.length > 1 && (
          <div className="mb-6 aspect-[8/5] overflow-hidden rounded-xl border border-line-2">
            <PictureCarousel label={`Pictures of ${source.title}`} pictures={inside} />
          </div>
        )}
        {typeof saved === "string" && pages.length ? (
          <PictureViewer pictures={inside}>
            {pages.map(({ page, text }) => (
              <PdfPage key={page} page={page} text={text} about={inside[page - 1]?.about} />
            ))}
          </PictureViewer>
        ) : typeof saved === "string" ? (
          <PageText
            pictures={inside}
            // The text names its pictures by number. They come from the library, also when the page is gone.
            text={saved.replaceAll(
              /\]\(picture:(\d+)\)/g,
              (_, number) => `](${api.picture(source.spaceId, source.id, Number(number))})`,
            )}
          />
        ) : (
          <CardView id={source.cardId!} card={saved} spaceId={source.spaceId} />
        )}
      </AskSelection>
      {source.kind === "note" && <NoteClaims source={source} />}
    </div>
  );
}

/** What was held against its page when this note was written. */
function NoteClaims({ source }: { source: Source }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  useEffect(() => {
    let current = true;
    // The note is worth reading without them.
    api.claims(source).then(
      (found) => current && setClaims(found),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [source]);
  if (!claims.length) return null;
  return (
    <section
      aria-label="Checked claims"
      className="mt-8 flex flex-col gap-4 border-t border-line pt-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[17px] font-medium">Checked claims</h3>
        <ClaimsBadge claims={claims} />
      </div>
      <ClaimList claims={claims} />
    </section>
  );
}

/** The text of a saved page. A tap on a picture in it opens that one large. */
function PageText({ text, pictures }: { text: string; pictures: Shown[] }) {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <PictureViewer
      pictures={pictures}
      index={at}
      onIndexChange={setAt}
      open={open}
      onOpenChange={setOpen}
    >
      <div
        role="presentation"
        className={pictures.length ? "[&_img]:cursor-zoom-in" : undefined}
        // Only a shortcut. The same pictures are buttons where the source opens.
        onClick={({ target }) => {
          if (!(target instanceof HTMLImageElement)) return;
          const found = pictures.findIndex((p) => p.src === target.getAttribute("src"));
          if (found < 0) return;
          setAt(found);
          setOpen(true);
        }}
      >
        <Markdown plain text={text} />
      </div>
    </PictureViewer>
  );
}
