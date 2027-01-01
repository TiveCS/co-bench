import { readFileSync } from "node:fs";
import {
  even,
  follow,
  type Ink,
  judgeWriting,
  type Spot,
  type Written,
} from "../shared/strokes.ts";

// How Japanese characters are written, from KanjiVG. See strokes/LICENSE.md.

let all: Map<string, string[]> | null = null;
/** Unpacked when the first character is asked for. It is 6 MB, so most days it is not in memory. */
const load = () =>
  (all ??= new Map(
    Object.entries(
      JSON.parse(
        new TextDecoder().decode(
          Bun.zstdDecompressSync(readFileSync(`${import.meta.dir}/strokes/kanjivg.json.zst`)),
        ),
      ) as Record<string, string[]>,
    ),
  ));

/** One path for each stroke, in order. Null when it is not a kanji or kana that KanjiVG has. */
export const strokesOf = (character: string): string[] | null => load().get(character) ?? null;

const lines = new Map<string, Spot[][]>();
const linesOf = (character: string, paths: string[]) => {
  const known = lines.get(character) ?? paths.map((p) => even(follow(p)));
  lines.set(character, known);
  return known;
};

export function checkWriting(character: string, ink: Ink[][]): Written {
  const paths = strokesOf(character);
  if (!paths) throw new Error(`Co-Bench does not know how ${character} is written.`);
  function* lookalikes() {
    for (const [other, its] of load())
      if (its.length === paths!.length) yield [other, linesOf(other, its)] as const;
  }
  return judgeWriting(character, ink, linesOf(character, paths), lookalikes());
}
