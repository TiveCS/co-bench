import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import type { Pause, Queue as QueueState, Waiting } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { FlipItem, FlipList } from "@/components/ui/flip-list";
import { IconButton } from "@/components/ui/icon-button";
import { type PromptAttachment, PromptInput } from "@/components/ui/prompt-input";
import { api } from "./api.ts";
import { subjectsOf, tagOf } from "./subjects.tsx";
import { SkillIcon, skillTitle } from "./skills.tsx";

const WHY: Record<Pause, string> = {
  stopped: "Paused, because you stopped the answer.",
  failed: "Paused, because the last answer did not work.",
  asked: "Paused until you answer the questions above.",
  restarted: "Paused, because Co-Bench was started again.",
};
/** The server lets go of a prompt after 90 seconds without this. */
const STILL_EDITING = 30_000;

const editKey = (id: string) => `co-bench:edit:${id}`;

/** The prompts that are sent one by one after the running answer. */
export function Queue({
  spaceId,
  queue: { waiting, paused },
  busy,
  onCancel,
  onError,
}: {
  spaceId: string;
  queue: QueueState;
  busy: boolean;
  onCancel: (prompt: Waiting) => void;
  onError: (error: unknown) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  if (!waiting.length) return null;
  return (
    <section
      aria-label="Waiting prompts"
      className="flex flex-col gap-2 rounded-2xl border border-line-2 bg-page p-2"
    >
      <div className="flex min-h-8 items-center justify-between gap-3 ps-1">
        <output className="text-[14px] text-fg-2">
          {paused && !busy ? WHY[paused] : `${waiting.length} waiting`}
        </output>
        {paused && !busy && (
          <Button size="sm" onClick={() => void api.goOn(spaceId).catch(onError)}>
            Continue
          </Button>
        )}
      </div>
      <FlipList className="flex max-h-[36dvh] flex-col gap-1.5 overflow-y-auto">
        {waiting.map((prompt) => (
          <FlipItem key={prompt.id} className="shrink-0">
            {editing === prompt.id ? (
              <Editor
                spaceId={spaceId}
                prompt={prompt}
                onClose={() => setEditing(null)}
                onError={onError}
              />
            ) : (
              <Row
                spaceId={spaceId}
                prompt={prompt}
                onEdit={() => setEditing(prompt.id)}
                onCancel={() => onCancel(prompt)}
              />
            )}
          </FlipItem>
        ))}
      </FlipList>
    </section>
  );
}

function Row({
  spaceId,
  prompt: { question, attachments, about, skill },
  onEdit,
  onCancel,
}: {
  spaceId: string;
  prompt: Waiting;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const name =
    question ||
    attachments[0]?.name ||
    about.map((a) => a.title).join(", ") ||
    (skill ? skillTitle(skill) : "");
  const files = attachments.filter((a) => !a.image);
  const others = [
    ...(files.length
      ? files.map((a) => a.name)
      : attachments.length > 3
        ? [`${attachments.length} pictures`]
        : []),
    ...about.map((a) => `About ${a.title}`),
  ];
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line-2 bg-raised py-1.5 ps-3 pe-1.5">
      {skill && (
        <span title={skillTitle(skill)} className="shrink-0 text-fg-2">
          <SkillIcon name={skill} />
        </span>
      )}
      {attachments
        .filter((a) => a.image)
        .slice(0, 3)
        .map((a) => (
          <img
            key={a.id}
            src={api.file(spaceId, a.id)}
            alt={a.name}
            className="size-8 shrink-0 rounded-md object-cover object-[50%_20%]"
          />
        ))}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[15px] leading-5 break-words">{name}</span>
        {question && !!others.length && (
          <span className="block truncate text-[13px] text-fg-2">{others.join(", ")}</span>
        )}
      </span>
      <IconButton label={`Edit: ${name.slice(0, 60)}`} onClick={onEdit}>
        <PencilSimpleIcon size={16} />
      </IconButton>
      <IconButton label={`Cancel: ${name.slice(0, 60)}`} onClick={onCancel}>
        <XIcon size={16} />
      </IconButton>
    </div>
  );
}

function Editor({
  spaceId,
  prompt,
  onClose,
  onError,
}: {
  spaceId: string;
  prompt: Waiting;
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  const key = editKey(prompt.id);
  // What was typed outlives a reload.
  const [text, setText] = useState(() => localStorage.getItem(key) ?? prompt.question);
  const [files, setFiles] = useState<PromptAttachment[]>(() => [
    ...prompt.attachments.map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      type: a.image ? "image/webp" : "",
      preview: a.image ? api.file(spaceId, a.id) : undefined,
    })),
    ...prompt.about.map((about) => tagOf(spaceId, about)),
  ]);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    const hold = () => void api.hold(spaceId, prompt.id, true).catch(() => {});
    hold();
    const timer = setInterval(hold, STILL_EDITING);
    return () => {
      clearInterval(timer);
      void api.hold(spaceId, prompt.id, false).catch(() => {});
    };
  }, [spaceId, prompt.id]);
  const change = (next: string) => {
    localStorage.setItem(key, next);
    setText(next);
  };
  const close = () => {
    localStorage.removeItem(key);
    onClose();
  };
  const save = async (question: string, attachments: PromptAttachment[]) => {
    setSaving(true);
    try {
      await api.editWaiting(
        spaceId,
        prompt.id,
        question,
        attachments.filter((a) => !a.detail),
        subjectsOf(attachments),
      );
      close();
    } catch (e) {
      onError(e);
      // The box empties itself when it sends.
      change(question);
      setFiles(attachments);
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col items-end gap-1.5 p-0.5">
      <PromptInput
        className="w-full"
        label="Edit the waiting prompt"
        sendLabel="Save"
        sendIcon={<CheckIcon size={16} weight="bold" />}
        value={text}
        onValueChange={change}
        attachments={files}
        onAttachmentsChange={setFiles}
        allowEmpty={!!prompt.skill}
        disabled={saving}
        minRows={1}
        textareaRef={box}
        onSend={(m) => void save(m.text, m.attachments)}
      />
      <Button variant="ghost" size="sm" onClick={close}>
        Keep it as it was
      </Button>
    </div>
  );
}
