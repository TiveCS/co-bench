import type { SearchHit } from "../../shared/types.ts";
import { api } from "./api.ts";

/** A slow picture or font must not hold back what was found. */
const PATIENCE = 600;

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

/**
 * Searches, and gives the hits once their pictures and letters are there. They take the place of a whole list at once, so
 * without this every picture is empty for a moment, which looks like a blink.
 */
export async function findSources(spaceId: string | null, query: string): Promise<SearchHit[]> {
  const hits = await api.search(spaceId, query);
  const pictures = hits
    .filter(({ source }) => source.hasImage)
    .map(({ source }) => {
      const picture = new Image();
      picture.src = api.image(source);
      return picture.decode();
    });
  const words = hits.map(({ source, excerpt }) => source.title + excerpt).join("");
  const letters = JAPANESE.test(words)
    ? [document.fonts.load('14px "Noto Sans JP Variable"', words)]
    : [];
  await Promise.race([
    Promise.allSettled<unknown>([...pictures, ...letters]),
    new Promise((done) => setTimeout(done, PATIENCE)),
  ]);
  return hits;
}
