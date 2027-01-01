import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ListBulletsIcon } from "@phosphor-icons/react/dist/csr/ListBullets";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchField } from "@/components/ui/search-field";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TableOfContents, type TocItem, useHeadings } from "@/components/ui/toc";
import type { Turn } from "../../shared/types.ts";
import { dayKey, dayTitle } from "./time.ts";

type Chapter = { id: string; title: string; day: string };

/** Fewer than this is quicker to scroll than to read. */
const WORTH_A_LIST = 3;
/** From here on, a search is quicker than the list. */
const WORTH_A_SEARCH = 12;
/** A very long chat shows the lines around the one being read. */
const MOST_LINES = 24;
const MOST_HITS = 50;
const OFFSET = 16;
const HEADINGS = ".reading :is(h2, h3)[id]";
const DAY = "day-";

const titleOf = (turn: Turn) =>
  turn.repeat?.title ||
  turn.question ||
  turn.workers.map((w) => w.title).join(", ") ||
  turn.attachments.map((a) => a.name).join(", ") ||
  turn.about.map((a) => a.title).join(", ");

/** What makes a question in the chat a chapter. */
export const chapterOf = (turn: Turn) => ({
  id: `turn-${turn.id}`,
  "data-chapter": titleOf(turn).slice(0, 200),
  "data-day": turn.startedAt ? dayKey(turn.startedAt) : undefined,
});

/** Where a day starts. It takes no room, and the day in the list leads to it. */
export const DayStart = ({ turn, before }: { turn: Turn; before?: Turn }) => {
  const day = turn.startedAt && dayKey(turn.startedAt);
  if (!day || (before?.startedAt && dayKey(before.startedAt) === day)) return null;
  return <span id={DAY + day} className="absolute" />;
};

const headingsIn = (el: ParentNode): TocItem[] =>
  [...el.querySelectorAll<HTMLElement>(HEADINGS)].map((h) => ({
    id: h.id,
    title: h.textContent.trim(),
    level: 3,
  }));

/** The last one that starts above the line. They are in order, so a chat of thousands needs few looks. */
function lastAbove(sections: HTMLElement[], line: number) {
  let low = 0;
  let high = sections.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sections[middle]!.getBoundingClientRect().top <= line) low = middle + 1;
    else high = middle;
  }
  return sections[Math.max(0, low - 1)];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function useChapters(scroller: React.RefObject<HTMLElement | null>) {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isLong, setIsLong] = useState(false);
  const [away, setAway] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  // A jump passes other chapters on its way. Without a wait, they would all unfold and fold again.
  const [open, setOpen] = useState<{ id: string; parts: TocItem[] } | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let sections: HTMLElement[] = [];
    let changed = true;
    let frame = 0;
    let rest: ReturnType<typeof setTimeout>;
    const look = () => {
      frame = 0;
      if (changed) {
        changed = false;
        sections = [...el.querySelectorAll<HTMLElement>("[data-chapter]")];
        const next = sections.map((s) => ({
          id: s.id,
          title: s.dataset.chapter!,
          day: s.dataset.day ?? "",
        }));
        // An answer that is being written changes many times a second, and the chapters do not.
        setChapters((now) => (same(now, next) ? now : next));
        setIsLong(sections.length + el.querySelectorAll(HEADINGS).length > WORTH_A_LIST);
      }
      const at = lastAbove(sections, el.getBoundingClientRect().top + OFFSET + 1);
      setReading(at?.id ?? null);
      setAway(el.scrollHeight - el.clientHeight - el.scrollTop > 80);
      clearTimeout(rest);
      rest = setTimeout(() => {
        const next = at ? { id: at.id, parts: headingsIn(at) } : null;
        setOpen((now) => (same(now, next) ? now : next));
      }, 200);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(look);
    };
    schedule();
    const changes = new MutationObserver(() => {
      changed = true;
      schedule();
    });
    // The prompt box is in here too, and it changes with every key.
    changes.observe(el.querySelector("main") ?? el, { childList: true, subtree: true });
    const size = new ResizeObserver(schedule);
    size.observe(el);
    el.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(rest);
      changes.disconnect();
      size.disconnect();
      el.removeEventListener("scroll", schedule);
    };
  }, [scroller]);
  return { chapters, isLong, away, reading, open };
}

/** Only the day and the question being read are unfolded, so a chat of months stays short here. */
function listOf(chapters: Chapter[], open: { id: string; parts: TocItem[] } | null): TocItem[] {
  const days = Map.groupBy(chapters, (c) => c.day);
  const openDay = chapters.find((c) => c.id === open?.id)?.day;
  return [...days].flatMap(([day, inDay]) => {
    const isOpen = days.size === 1 || day === openDay;
    const count = inDay.length === 1 ? "1 question" : `${inDay.length} questions`;
    return [
      ...(days.size > 1 && day
        ? [
            {
              id: DAY + day,
              title: isOpen ? dayTitle(day) : `${dayTitle(day)}, ${count}`,
              level: 1,
            },
          ]
        : []),
      ...(isOpen
        ? inDay.flatMap(({ id, title }) => [
            { id, title, level: 2 },
            ...(id === open?.id ? open.parts : []),
          ])
        : []),
    ];
  });
}

function ChapterList({
  chapters,
  open,
  scroller,
  onGo,
}: {
  chapters: Chapter[];
  open: { id: string; parts: TocItem[] } | null;
  scroller: React.RefObject<HTMLElement | null>;
  onGo?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<TocItem[] | null>(null);
  const search = (text: string) => {
    setQuery(text);
    const wanted = text.trim().toLowerCase();
    const all = [
      ...chapters.map(({ id, title }) => ({ id, title, level: 2 })),
      ...(wanted && scroller.current ? headingsIn(scroller.current) : []),
    ];
    // The newest is what you most likely look for.
    const found = all.filter((c) => c.title.toLowerCase().includes(wanted)).toReversed();
    setHits(wanted ? found.slice(0, MOST_HITS).map((c) => ({ ...c, level: 2 })) : null);
  };
  const items = hits ?? listOf(chapters, open);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {chapters.length >= WORTH_A_SEARCH && (
        <SearchField
          aria-label="Search the chapters"
          placeholder={`Search ${chapters.length} questions`}
          value={query}
          onValueChange={search}
          shortcut={false}
        />
      )}
      {items.length ? (
        <TableOfContents
          // A search starts at its first hit, and the full list at the place you are.
          key={hits ? query : ""}
          items={items}
          root={scroller}
          offset={OFFSET}
          updateHash={false}
          backToTop={false}
          follow={!hits}
          label={null}
          className="overflow-x-hidden overflow-y-auto overscroll-contain"
          onClick={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            // A day unfolds, and then you pick from it.
            if (link && !link.hash.startsWith(`#${DAY}`)) onGo?.();
          }}
        />
      ) : (
        <p className="text-[14px] text-fg-2">Nothing found.</p>
      )}
    </div>
  );
}

export function Chapters({
  scroller,
  above,
}: {
  scroller: React.RefObject<HTMLElement | null>;
  /** How high the prompt box is, in pixels. */
  above: number;
}) {
  const { chapters, isLong, away, reading, open } = useChapters(scroller);
  const [onPhone, setOnPhone] = useState(false);
  const at = chapters.findIndex((c) => c.id === reading);
  const from = Math.max(0, Math.min(at - MOST_LINES / 2, chapters.length - MOST_LINES));
  const lines = chapters.slice(from, from + MOST_LINES);
  const list = { chapters, open, scroller };
  return (
    <>
      {isLong && (
        <div className="absolute inset-y-0 left-2 z-10 flex items-center max-[820px]:hidden">
          <Popover>
            <PopoverTrigger
              variant="bare"
              openOnHover
              delay={80}
              closeDelay={200}
              aria-label="Chapters"
              className="group/lines flex-col items-start gap-0 rounded-md px-2 py-2"
            >
              {lines.map(({ id }) => (
                <span key={id} className="flex h-3 items-center">
                  <span
                    className={`h-0.5 rounded-full transition-[width,background-color] duration-150 ${
                      id === reading ? "w-5 bg-fg" : "w-3 bg-fg-4 group-hover/lines:bg-fg-3"
                    }`}
                  />
                </span>
              ))}
            </PopoverTrigger>
            <PopoverContent side="right" arrow={false} className="max-h-[min(70dvh,640px)]">
              <ChapterList {...list} />
            </PopoverContent>
          </Popover>
        </div>
      )}
      {away && (
        <div
          style={{ bottom: above + 8 }}
          className="pointer-events-none absolute inset-x-4 z-10 mx-auto flex max-w-[712px] justify-end gap-1.5 *:pointer-events-auto"
        >
          {isLong && (
            <Button
              size="sm"
              className="min-[821px]:hidden"
              leadingIcon={<ListBulletsIcon size={16} />}
              onClick={() => setOnPhone(true)}
            >
              Chapters
            </Button>
          )}
          <IconButton
            size="sm"
            variant="secondary"
            label="Go to the newest"
            onClick={() =>
              scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })
            }
          >
            <ArrowDownIcon />
          </IconButton>
        </div>
      )}
      <Sheet open={onPhone} onOpenChange={setOnPhone}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Chapters</SheetTitle>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col px-5 pb-5">
            <ChapterList {...list} onGo={() => setOnPhone(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** The headings of a saved page. */
export function PageChapters({ text }: { text: React.RefObject<HTMLElement | null> }) {
  const items = useHeadings(text, HEADINGS);
  const scroller = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  if (items.length < WORTH_A_LIST) return null;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        scroller.current = text.current?.closest<HTMLElement>("[data-scroller]") ?? null;
        setOpen(next);
      }}
    >
      <PopoverTrigger size="sm" className="mt-2 self-start text-[13px]">
        <ListBulletsIcon size={16} />
        Chapters
      </PopoverTrigger>
      <PopoverContent align="start" arrow={false} className="max-h-[min(60dvh,520px)]">
        <TableOfContents
          items={items}
          root={scroller}
          offset={OFFSET}
          updateHash={false}
          backToTop={false}
          label={null}
          className="overflow-x-hidden overflow-y-auto overscroll-contain"
          onClick={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
