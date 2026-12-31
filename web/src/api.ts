import type {
  Fact,
  LoginStatus,
  ModelTotal,
  SearchHit,
  Source,
  Space,
  SpaceView,
  Turn,
} from "../../shared/types.ts";

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    `/api${path}`,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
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
  login: () => call<LoginStatus>("/login"),
  usage: () => call<ModelTotal[]>("/usage"),
  spaces: () => call<Space[]>("/spaces"),
  createSpace: (name: string) => call<Space>("/spaces", { name }),
  space: (id: string) => call<SpaceView>(`/spaces/${id}`),
  ask: (id: string, question: string) => call<Turn>(`/spaces/${id}/ask`, { question }),
  stop: (id: string) => call<void>(`/spaces/${id}/stop`, {}),
  saveFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts`, fact),
  removeFact: (id: string, fact: Fact) => call<void>(`/spaces/${id}/facts/remove`, fact),
  search: (id: string, query: string) =>
    call<SearchHit[]>(`/spaces/${id}/search?q=${encodeURIComponent(query)}`),
  text: async (s: Source) => {
    const res = await fetch(`/api${sourcePath(s)}/text`);
    if (!res.ok) throw new Error("The saved copy could not be opened.");
    return res.text();
  },
  image: (s: Source) => `/api${sourcePath(s)}/image`,
  /** Calls back with every change to the space's running turn. Returns the way to stop. */
  watch: (id: string, onTurn: (turn: Turn) => void, onConnect: () => void) => {
    const events = new EventSource(`/api/spaces/${id}/events`);
    events.addEventListener("open", onConnect);
    events.addEventListener("message", (e) => onTurn(JSON.parse(e.data)));
    return () => events.close();
  },
};
