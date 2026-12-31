import type { KeptCard } from "../../shared/cards.ts";
import type {
  Attachment,
  Choice,
  Fact,
  Find,
  LoginStatus,
  Market,
  ModelTotal,
  SearchHit,
  SkillList,
  SkillText,
  Source,
  Space,
  SpaceView,
  StorageStatus,
  Turn,
} from "../../shared/types.ts";
import type { SpacePurpose } from "../../shared/space-purpose.ts";

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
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
  ).catch(() => {
    throw new Error("Co-Bench is not running. Start it again with bun start.");
  });
  if (!res.ok)
    throw new Error(
      ((await res.json().catch(() => null)) as { error?: string } | null)?.error ??
        "Co-Bench did not answer.",
    );
  return res.status === 204 ? (undefined as T) : res.json();
}

const sourcePath = (s: Source) => `/spaces/${s.spaceId}/sources/${s.id}`;

export const api = {
  login: () => call<LoginStatus>("/login"),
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
  ask: (
    id: string,
    question: string,
    files: File[],
    { model, effort }: Choice,
    skill: string | null,
  ) => {
    const form = new FormData();
    form.set("question", question);
    if (model) form.set("model", model);
    if (effort) form.set("effort", effort);
    if (skill) form.set("skill", skill);
    for (const file of files) form.append("files", file);
    return call<Turn>(`/spaces/${id}/ask`, form);
  },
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
        const res = await fetch(api.attachment(turn, a));
        if (!res.ok) throw new Error(`${a.name} could not be opened again.`);
        return new File([await res.blob()], a.name);
      }),
    ),
  stop: (id: string) => call<void>(`/spaces/${id}/stop`, {}),
  saveFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts`, fact),
  removeFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts/remove`, fact),
  search: (id: string, query: string) =>
    call<SearchHit[]>(`/spaces/${id}/search?q=${encodeURIComponent(query)}`),
  move: (id: string, s: Source, folder: string | null) =>
    call<void>(`/spaces/${id}/sources/${s.id}/move`, { folder }),
  /** Puts another space's source in this space's library, or takes it out again. */
  shelve: (id: string, s: Source, on: boolean) =>
    call<void>(`/spaces/${id}/sources/${s.id}/shelf`, { on }),
  tick: (id: string, task: string, done: boolean) =>
    call<void>(`/spaces/${id}/roadmap/tick`, { id: task, done }),
  settleRoadmap: (id: string, use: "new" | "old") =>
    call<void>(`/spaces/${id}/roadmap/settle`, { use }),
  saveFind: (id: string, find: Find) => call<void>(`/spaces/${id}/inbox/${find.id}/save`, {}),
  dismissFinds: (id: string, finds: Find[], dismissed: boolean) =>
    call<void>(`/spaces/${id}/inbox/dismiss`, { ids: finds.map((f) => f.id), dismissed }),
  keepCard: (turn: Turn, at: number) =>
    call<void>(`/spaces/${turn.spaceId}/cards/${turn.id}:${at}/keep`, {}),
  card: (s: Source) => call<KeptCard>(`${sourcePath(s)}/card`),
  text: async (s: Source) => {
    const res = await fetch(`/api${sourcePath(s)}/text`);
    if (!res.ok) throw new Error("The saved copy could not be opened.");
    return res.text();
  },
  file: (s: Source) => `/api/spaces/${s.spaceId}/attachments/${s.attachmentId}`,
  image: (s: Source) => api.picture(s.spaceId, s.id),
  picture: (spaceId: string, sourceId: string, number?: number) =>
    number
      ? `/api/spaces/${spaceId}/sources/${sourceId}/pictures/${number}`
      : `/api/spaces/${spaceId}/sources/${sourceId}/image`,
  /** Calls back with every change to the space's running turn. Returns the way to stop. */
  watch: (id: string, onTurn: (turn: Turn) => void, onConnection: (on: boolean) => void) => {
    const events = new EventSource(`/api/spaces/${id}/events`);
    events.addEventListener("open", () => onConnection(true));
    // The browser keeps trying to connect again by itself.
    events.addEventListener("error", () => onConnection(false));
    events.addEventListener("message", (e) => onTurn(JSON.parse(e.data)));
    return () => events.close();
  },
};
