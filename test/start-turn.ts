import type { Store } from "../server/store.ts";
import type { Upload } from "../server/uploads.ts";

export function startTurn(
  store: Store,
  space: string,
  question: string,
  attachments: Upload[] = [],
) {
  const choice = { model: null, effort: null };
  const id = store.addWaiting(space, { question, attachments, about: [], skill: null, choice });
  return store.startWaiting(space, id).turn;
}
