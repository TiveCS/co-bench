import { AtIcon } from "@phosphor-icons/react/dist/csr/At";
import { BriefcaseIcon } from "@phosphor-icons/react/dist/csr/Briefcase";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { ExamIcon } from "@phosphor-icons/react/dist/csr/Exam";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { ListNumbersIcon } from "@phosphor-icons/react/dist/csr/ListNumbers";
import { QuotesIcon } from "@phosphor-icons/react/dist/csr/Quotes";
import { createContext, use, useRef, useState } from "react";
import { MAX_PASSAGE, type Source, type Subject } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { CommandPalette } from "@/components/ui/command-palette";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import { useToast } from "@/components/ui/toast";
import {
  SelectionToolbar,
  SelectionToolbarButton,
  useSelectionToolbar,
} from "@/components/ui/selection-toolbar";
import { api } from "./api.ts";

// "Ask about this": things the user points at become tags in the prompt box, beside the files.

const KINDS: Record<Subject["kind"], { name: string; Icon: typeof AtIcon }> = {
  source: { name: "Source", Icon: FileTextIcon },
  picture: { name: "Picture", Icon: ImageIcon },
  step: { name: "Step", Icon: ListNumbersIcon },
  text: { name: "Passage", Icon: QuotesIcon },
  job: { name: "Job", Icon: BriefcaseIcon },
  answers: { name: "Exercises", Icon: ExamIcon },
  self: { name: "Your own view", Icon: EyeIcon },
};

type Tag = PromptAttachment & { about: Subject };
const isTag = (a: PromptAttachment): a is Tag => "about" in a;

const previewOf = (spaceId: string, { sourceId, picture }: Subject) =>
  sourceId !== null && picture !== null
    ? api.picture(spaceId, sourceId, picture || undefined)
    : undefined;

export function tagOf(spaceId: string, about: Subject): Tag {
  const { name, Icon } = KINDS[about.kind];
  return {
    // The same thing never becomes two tags.
    id: `about:${JSON.stringify([about.kind, about.sourceId, about.picture, about.self?.taskId ?? about.text])}`,
    name: about.title,
    size: 0,
    type: "",
    detail: name,
    icon: <Icon size={16} />,
    preview: previewOf(spaceId, about),
    about,
  };
}
export const subjectsOf = (attachments: PromptAttachment[]) =>
  attachments.filter(isTag).map((a) => a.about);

export const sourceSubject = (source: Source): Subject => ({
  kind: "source",
  title: source.title.slice(0, 200),
  sourceId: source.id,
  picture: source.hasImage ? source.versions.length : null,
  text: "",
});

/** Adds to the prompt box and shows it. Null where there is no prompt box. */
export const AskAbout = createContext<((subjects: Subject[]) => void) | null>(null);

/** Closes what is around the button first, because the prompt box is behind it. */
export function AskAboutFrom({
  onLeave,
  children,
}: {
  onLeave: () => void;
  children: React.ReactNode;
}) {
  const ask = use(AskAbout);
  return (
    <AskAbout
      value={
        ask &&
        ((subjects) => {
          onLeave();
          ask(subjects);
        })
      }
    >
      {children}
    </AskAbout>
  );
}

export function AskAboutButton({
  subjects,
  label = "Ask about this",
  ...rest
}: { subjects: Subject[]; label?: string } & Omit<
  React.ComponentProps<typeof Button>,
  "children" | "onClick"
>) {
  const ask = use(AskAbout);
  if (!ask) return null;
  return (
    <Button leadingIcon={<ChatCircleTextIcon size={16} />} {...rest} onClick={() => ask(subjects)}>
      {label}
    </Button>
  );
}

/** Text in here can be highlighted to ask about it. */
export function AskSelection({
  source,
  className,
  children,
}: {
  /** Where the text comes from. Left out for the conversation. */
  source?: Source;
  className?: string;
  children: React.ReactNode;
}) {
  const ask = use(AskAbout);
  const text = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={text} className={className}>
        {children}
      </div>
      {ask && (
        <>
          {/* An open panel takes no presses outside itself, so the button has to be in it. */}
          {source && <div ref={setHost} />}
          {(!source || host) && (
            <SelectionToolbar target={text} label="Highlighted text" container={host}>
              <AskSelected source={source} />
            </SelectionToolbar>
          )}
        </>
      )}
    </>
  );
}

function AskSelected({ source }: { source?: Source }) {
  const ask = use(AskAbout);
  const { text } = useSelectionToolbar();
  const toast = useToast();
  return (
    <SelectionToolbarButton
      label="Ask about this"
      showLabel
      icon={<ChatCircleTextIcon size={16} />}
      className="text-[14px]"
      onClick={() => {
        const selection = window.getSelection();
        const from = selection?.anchorNode?.parentElement;
        const page = Number(from?.closest<HTMLElement>("[data-page]")?.dataset.page) || null;
        const passage = text.trim();
        selection?.removeAllRanges();
        if (passage.length > MAX_PASSAGE)
          toast.add({
            title: `Only the first ${MAX_PASSAGE.toLocaleString()} characters are used`,
            description: "Highlight less, or ask about the whole source.",
          });
        ask?.([
          {
            kind: "text",
            title: passage.replaceAll(/\s+/g, " ").slice(0, 80),
            sourceId: source?.id ?? null,
            picture: page,
            text: passage.slice(0, MAX_PASSAGE),
          },
        ]);
      }}
    />
  );
}

/** What a sent question was about. A press opens where it comes from. */
export function SentSubjects({
  spaceId,
  about,
  open,
}: {
  spaceId: string;
  about: Subject[];
  /** Undefined when it is no longer in the library. */
  open: (subject: Subject) => (() => void) | undefined;
}) {
  if (!about.length) return null;
  return (
    <ul aria-label="Asked about" className="flex max-w-[85%] flex-wrap justify-end gap-2 self-end">
      {about.map((subject) => {
        const { id, icon, detail, preview, name } = tagOf(spaceId, subject);
        const onOpen = open(subject);
        const inside = (
          <>
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-fg/[0.06] text-fg-2">
              {preview ? <img src={preview} alt="" className="size-full object-cover" /> : icon}
            </span>
            <span className="flex min-w-0 flex-col text-left">
              <span className="truncate text-[14px] leading-5 font-medium">{name}</span>
              <span className="text-[13px] leading-4 text-fg-2">{detail}</span>
            </span>
          </>
        );
        const look =
          "flex h-12 max-w-60 items-center gap-2.5 rounded-xl border border-line-2 bg-raised ps-1.5 pe-3";
        return (
          <li key={id} className="max-w-full min-w-0">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className={`${look} max-w-full outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid`}
              >
                {inside}
              </button>
            ) : (
              <span className={look}>{inside}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Opens with @ in the prompt box. */
export function SourcePalette({
  sources,
  open,
  onOpenChange,
  onPick,
  onLibrary,
}: {
  sources: Source[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (source: Source) => void;
  onLibrary: () => void;
}) {
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      hotkey={false}
      recentLimit={0}
      label="Sources"
      placeholder="Which source do you want to ask about?"
      groups={[
        {
          heading: "Your library",
          items: sources.map((source) => ({
            id: source.id,
            label: source.title,
            hint: source.folder ?? undefined,
            keywords: source.labels,
            icon: <FileTextIcon size={16} />,
            onSelect: () => onPick(source),
          })),
        },
        {
          heading: "More",
          items: [
            {
              id: "co-bench:library",
              label: "Open the library",
              icon: <BooksIcon size={16} />,
              onSelect: onLibrary,
            },
          ],
        },
      ]}
    />
  );
}
