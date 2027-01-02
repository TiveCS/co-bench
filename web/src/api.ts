import type { SourceLink } from "../../shared/links.ts";
import type { Reply } from "../../shared/exercises.ts";
import type { PlanEdit } from "../../shared/plans.ts";
import type { Edit, NewColumn } from "../../shared/tables.ts";
import type { Claim } from "../../shared/claims.ts";
import type { KeptCard } from "../../shared/cards.ts";
import type { JobStatus, Vacancy } from "../../shared/jobs.ts";
import type { Schedule, ScheduleInput } from "../../shared/schedule.ts";
import type {
  Added,
  Attachment,
  Choice,
  Fact,
  Find,
  GeminiStatus,
  PlanLimit,
  LoginStatus,
  Market,
  ModelTotal,
  SearchHit,
  SkillList,
  SkillText,
  Session,
  Source,
  Subject,
  Space,
  SpaceEvent,
  SpaceSummary,
  SpaceView,
  StorageStatus,
  Turn,
  WorkerSettings,
  TranscriptLanguage,
} from "../../shared/types.ts";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import type { SpacePurpose } from "../../shared/space-purpose.ts";

/** Set by the page. Runs when the server no longer knows this browser. */
export const access = { onSignedOut: () => {} };

async function send(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init).catch(() => {
    throw new Error(
      "Co-Bench cannot be reached. Check your connection, or start it with bun start.",
    );
  });
  if (res.status === 401) access.onSignedOut();
  return res;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await send(
    `/api${path}`,
    body === undefined
      ? undefined
      : {
          method: "POST",
          ...(body instanceof FormData
            ? { body }
            : {
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              }),
        },
  );
  if (!res.ok)
    throw new Error(
      ((await res.json().catch(() => null)) as { error?: string } | null)?.error ??
        "Co-Bench did not answer.",
    );
  return res.status === 204 ? (undefined as T) : res.json();
}

const sourcePath = (s: Source) => `/spaces/${s.spaceId}/sources/${s.id}`;

export const api = {
  session: () => call<Session>("/session"),
  signIn: (password: string) => call<void>("/session", { password }),
  signOut: () => call<void>("/session/end", {}),
  login: () => call<LoginStatus>("/login"),
  gemini: () => call<GeminiStatus>("/gemini"),
  geminiLimits: () => call<PlanLimit[] | null>("/gemini/limits"),
  /** Gives the same link again while a sign-in is open. */
  startGeminiSignIn: () => call<{ link: string }>("/gemini/sign-in", {}),
  finishGeminiSignIn: (code: string) => call<GeminiStatus>("/gemini/sign-in/code", { code }),
  signOutOfGemini: () => call<GeminiStatus>("/gemini/sign-out", {}),
  usage: () => call<ModelTotal[]>("/usage"),
  storage: () => call<StorageStatus>("/storage"),
  spaces: () => call<Space[]>("/spaces"),
  createSpace: (name: string, purpose: SpacePurpose) => call<Space>("/spaces", { name, purpose }),
  setPurpose: (id: string, purpose: SpacePurpose) =>
    call<void>(`/spaces/${id}/purpose`, { purpose }),
  deletedSpaces: () => call<Space[]>("/spaces/deleted"),
  deleteSpace: (id: string) => call<void>(`/spaces/${id}/delete`, {}),
  restoreSpace: (id: string) => call<void>(`/spaces/${id}/restore`, {}),
  space: (id: string) => call<SpaceView>(`/spaces/${id}`),
  /** Gives the message that holds the exercise, with what came of it. */
  answer: (id: string, card: string, at: number, reply: Reply) =>
    call<Turn>(`/spaces/${id}/exercises/${encodeURIComponent(card)}/${at}`, reply),
  strokes: (character: string) => call<string[]>(`/strokes/${encodeURIComponent(character)}`),
  stopPractice: (id: string, skill: string) => call<void>(`/spaces/${id}/practice/stop`, { skill }),
  /** Returns null when the prompt waits behind a running answer. */
  ask: (
    id: string,
    question: string,
    files: File[],
    about: Subject[],
    { model, effort }: Choice,
    skill: string | null,
  ) => {
    const form = new FormData();
    form.set("question", question);
    form.set("about", JSON.stringify(about));
    if (model) form.set("model", model);
    if (effort) form.set("effort", effort);
    if (skill) form.set("skill", skill);
    for (const file of files) form.append("files", file);
    return call<Turn | null>(`/spaces/${id}/ask`, form);
  },
  /** Attachments without a file are the ones that were there before. */
  editWaiting: (
    id: string,
    prompt: string,
    question: string,
    files: PromptAttachment[],
    about: Subject[],
  ) => {
    const form = new FormData();
    form.set("id", prompt);
    form.set("question", question);
    form.set("about", JSON.stringify(about));
    for (const { id: file, file: added } of files)
      if (added) form.append("files", added);
      else form.append("keep", file);
    return call<void>(`/spaces/${id}/queue/edit`, form);
  },
  cancelWaiting: (id: string, prompt: string, canceled: boolean) =>
    call<void>(`/spaces/${id}/queue/cancel`, { id: prompt, canceled }),
  hold: (id: string, prompt: string, on: boolean) =>
    call<void>(`/spaces/${id}/queue/hold`, { id: prompt, on }),
  goOn: (id: string) => call<void>(`/spaces/${id}/queue/continue`, {}),
  /** Everything that waits in this space goes to this model too. */
  handOver: (id: string, choice: Choice) => call<void>(`/spaces/${id}/hand-over`, choice),
  worker: (id: string, worker: string, action: "stop" | "retry" | "tell" | "dismiss") =>
    call<void>(`/spaces/${id}/workers/${worker}/${action}`, {}),
  workerReport: (id: string, worker: string) =>
    call<{ brief: string; report: string | null }>(`/spaces/${id}/workers/${worker}/report`),
  setWorkers: (settings: WorkerSettings) => call<void>("/workers", settings),
  skills: () => call<SkillList>("/skills"),
  skillText: (name: string) => call<SkillText>(`/skills/${name}/text`),
  writeSkill: (skill: SkillText, isNew: boolean) => call<SkillList>("/skills", { ...skill, isNew }),
  enableSkill: (name: string, enabled: boolean) =>
    call<SkillList>("/skills/enable", { name, enabled }),
  removeSkill: (name: string) => call<SkillList>("/skills/remove", { name }),
  addSkill: (place: string, path: string) => call<SkillList>("/skills/add", { place, path }),
  market: (place: string) => call<Market>(`/market?place=${encodeURIComponent(place)}`),
  addMarket: (place: string) => call<SkillList>("/markets/add", { place }),
  removeMarket: (place: string) => call<SkillList>("/markets/remove", { place }),
  attachment: (turn: Turn, a: Attachment) => `/api/spaces/${turn.spaceId}/attachments/${a.id}`,
  /** The files of an earlier question, to send them again. */
  files: (turn: Turn) =>
    Promise.all(
      turn.attachments.map(async (a) => {
        const res = await send(api.attachment(turn, a));
        if (!res.ok) throw new Error(`${a.name} could not be opened again.`);
        return new File([await res.blob()], a.name);
      }),
    ),
  stop: (id: string) => call<void>(`/spaces/${id}/stop`, {}),
  saveFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts`, fact),
  removeFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts/remove`, fact),
  /** Schedules mean the time on the user's own clock. */
  setZone: () => call<void>("/zone", { zone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  addTable: (id: string, name: string, columns: NewColumn[]) =>
    call<{ id: string }>(`/spaces/${id}/tables`, { name, columns }),
  /** Answers with what takes it back. */
  editTable: (id: string, table: string, edits: Edit[]) =>
    call<{ id: string }>(`/spaces/${id}/tables/${table}/edit`, { edits }),
  table: (id: string, table: string, action: "delete" | "restore" | "seen") =>
    call<{ id: null }>(`/spaces/${id}/tables/${table}/${action}`, {}),
  undoTable: (id: string, changes: string[]) =>
    call<{ id: null }>(`/spaces/${id}/tables/undo`, { changes }),
  decideJob: (id: string, job: Vacancy, status: JobStatus, note: string | null) =>
    call<void>(`/spaces/${id}/jobs`, { id: job.id, status, note }),
  schedule: (id: string, s: Schedule, action: "run" | "delete") =>
    call<void>(`/spaces/${id}/schedules/${s.id}/${action}`, {}),
  addSchedule: (
    id: string,
    { title, brief, when, background, ...rest }: ScheduleInput & Partial<Schedule>,
    choice: Choice,
  ) =>
    call<void>(`/spaces/${id}/schedules`, {
      title,
      brief,
      when,
      background,
      skill: rest.skill,
      paused: rest.paused,
      choice,
    }),
  changeSchedule: (
    id: string,
    s: Schedule,
    change: Partial<ScheduleInput & { paused: boolean; choice: Choice }>,
  ) => call<void>(`/spaces/${id}/schedules/${s.id}/change`, change),
  setRules: (id: string, rules: string) => call<void>(`/spaces/${id}/rules`, { rules }),
  seen: (id: string) => call<void>(`/spaces/${id}/seen`, {}),
  overview: () => call<SpaceSummary[]>("/overview"),
  /** Without a space, this looks through all of them. */
  search: (id: string | null, query: string) =>
    call<SearchHit[]>(`${id ? `/spaces/${id}` : ""}/search?q=${encodeURIComponent(query)}`),
  /** Reports how much has left, which fetch cannot. */
  addFile: (
    id: string,
    file: File,
    ctx: { signal: AbortSignal; onProgress: (sent: number) => void; onProcessing: () => void },
  ) =>
    new Promise<Added>((resolve, reject) => {
      const form = new FormData();
      form.set("file", file);
      const req = new XMLHttpRequest();
      req.open("POST", `/api/spaces/${id}/add/file`);
      req.responseType = "json";
      req.upload.addEventListener("progress", (e) => ctx.onProgress(e.loaded));
      req.upload.addEventListener("load", () => ctx.onProcessing());
      req.addEventListener("load", () => {
        if (req.status === 200) return resolve(req.response as Added);
        if (req.status === 401) access.onSignedOut();
        const said = (req.response as { error?: string } | null)?.error;
        reject(
          new Error(
            req.status === 413
              ? "The web server in front of Co-Bench refuses files this large. Raise its upload limit."
              : (said ?? "Co-Bench did not answer."),
          ),
        );
      });
      req.addEventListener("error", () => reject(new Error("The connection was lost. Try again.")));
      ctx.signal.addEventListener("abort", () => req.abort());
      req.send(form);
    }),
  addLink: (id: string, url: string) => call<Added>(`/spaces/${id}/add/link`, { url }),
  move: (id: string, sources: Source[], folder: string | null) =>
    call<void>(`/spaces/${id}/move`, { ids: sources.map((s) => s.id), folder }),
  label: (id: string, sources: Source[], label: string, on: boolean) =>
    call<void>(`/spaces/${id}/labels`, { ids: sources.map((s) => s.id), label, on }),
  /** Puts sources in this space's library, or takes them out again. */
  shelve: (id: string, sources: Source[], on: boolean) =>
    call<void>(`/spaces/${id}/shelf`, { ids: sources.map((s) => s.id), on }),
  tick: (id: string, task: string, done: boolean) =>
    call<void>(`/spaces/${id}/plans/tick`, { id: task, done }),
  /** Co-Bench does not ask again whether the user is stuck on this task. */
  stopAsking: (id: string, task: string) => call<void>(`/spaces/${id}/plans/asked`, { id: task }),
  addPlan: (id: string, goal: string) => call<{ id: string }>(`/spaces/${id}/plans`, { goal }),
  editPlan: (id: string, plan: string, edits: PlanEdit[]) =>
    call<{ id: string }>(`/spaces/${id}/plans/${plan}/edit`, { edits }),
  plan: (id: string, plan: string, action: "delete" | "restore") =>
    call<void>(`/spaces/${id}/plans/${plan}/${action}`, {}),
  settlePlan: (id: string, plan: string, use: "new" | "old") =>
    call<void>(`/spaces/${id}/plans/${plan}/settle`, { use }),
  tryTranscripts: () => call<void>("/transcripts/try", {}),
  saveFind: (id: string, find: Find) => call<void>(`/spaces/${id}/inbox/${find.id}/save`, {}),
  dismissFinds: (id: string, finds: Find[], dismissed: boolean) =>
    call<void>(`/spaces/${id}/inbox/dismiss`, { ids: finds.map((f) => f.id), dismissed }),
  keepCard: (turn: Turn, at: number) =>
    call<void>(`/spaces/${turn.spaceId}/cards/${turn.id}:${at}/keep`, {}),
  card: (s: Source) => call<KeptCard>(`${sourcePath(s)}/card`),
  links: (spaceId: string, sourceId: string) =>
    call<SourceLink[]>(`/spaces/${spaceId}/sources/${sourceId}/links`),
  removeLink: (spaceId: string, sourceId: string, other: string, removed: boolean) =>
    call<void>(`/spaces/${spaceId}/sources/${sourceId}/links`, { other, removed }),
  setVersion: async (s: Source, version: string, on: boolean) => {
    const res = await send(`/api${sourcePath(s)}/versions/${version}`, {
      method: on ? "PUT" : "DELETE",
    });
    if (!res.ok) throw new Error("This could not be changed.");
  },
  claims: (s: Source) => call<Claim[]>(`${sourcePath(s)}/claims`),
  fetchTranscript: (s: Source, language: TranscriptLanguage) =>
    call<void>(`${sourcePath(s)}/transcript`, { language }),
  text: async (s: Source) => {
    const res = await send(`/api${sourcePath(s)}/text`);
    if (!res.ok) throw new Error("The saved copy could not be opened.");
    return res.text();
  },
  file: (spaceId: string, attachment: string) => `/api/spaces/${spaceId}/attachments/${attachment}`,
  original: (s: Source) => `/api${sourcePath(s)}/original`,
  /** The agent can put a newer card in place of a kept one. Then its picture changes, and so must the address. */
  image: (s: Pick<Source, "id" | "spaceId" | "cardId" | "versions">) =>
    api.picture(s.spaceId, s.versions.at(-1)?.id ?? s.id) +
    (s.cardId ? `?card=${encodeURIComponent(s.cardId)}` : ""),
  picture: (spaceId: string, sourceId: string, number?: number) =>
    number
      ? `/api/spaces/${spaceId}/sources/${sourceId}/pictures/${number}`
      : `/api/spaces/${spaceId}/sources/${sourceId}/image`,
  /** Calls back with every change to the space's running turn and its queue. Returns the way to stop. */
  watch: (
    id: string,
    onEvent: (event: SpaceEvent) => void,
    onConnection: (on: boolean) => void,
  ) => {
    let events: EventSource;
    let again: Timer;
    const connect = () => {
      events = new EventSource(`/api/spaces/${id}/events`);
      events.addEventListener("open", () => onConnection(true));
      events.addEventListener("message", (e) => onEvent(JSON.parse(e.data)));
      events.addEventListener("error", () => {
        onConnection(false);
        // The browser tries again by itself, except after an error page, such as from the web server in front.
        if (events.readyState !== EventSource.CLOSED) return;
        again = setTimeout(connect, 3000);
        void api.session().then(
          ({ signedIn }) => signedIn || access.onSignedOut(),
          () => {},
        );
      });
    };
    connect();
    return () => {
      clearTimeout(again);
      events.close();
    };
  },
};

/** What to tell the user when a call failed. */
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";
