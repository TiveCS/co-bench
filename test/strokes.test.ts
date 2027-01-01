import { expect, test } from "bun:test";
import { checkWriting, strokesOf } from "../server/strokes.ts";
import { even, follow, type Ink } from "../shared/strokes.ts";

let seed = 7;
const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
const about = (n: number) => (random() + random() + random() - 1.5) * n;

/** A character as a hand would write it: smaller, slanted, and each stroke a bit off. */
const hand = (character: string, mess: number): Ink[][] => {
  const size = 0.6 + random() * 0.3;
  const slant = about(0.07 * mess);
  return strokesOf(character)!.map((path) => {
    const [dx, dy, turn] = [about(2.5 * mess), about(2.5 * mess), about(0.08 * mess)];
    const line = even(follow(path), 16);
    const [cx, cy] = line[8]!;
    return line.map(([x, y], i): Ink => {
      const tx = cx + (x - cx) - (y - cy) * turn + dx;
      const ty = cy + (y - cy) + (x - cx) * turn + dy;
      return [tx * size + ty * slant + 12, ty * size + 12, null, i * 8];
    });
  });
};
const verdict = (character: string, ink: Ink[][]) => checkWriting(character, ink).verdict;
const SAMPLE = [..."あきさなぬふむれをアクシソツネホ一右左友本口目食飲会語電曜鬱"];

test("normal handwriting passes, whatever its size and place", () => {
  for (const c of SAMPLE) expect([c, verdict(c, hand(c, 0))]).toEqual([c, "correct"]);
  for (const c of SAMPLE) expect([c, verdict(c, hand(c, 1))]).not.toEqual([c, "not yet"]);
});

test("a readable character in the wrong order or direction is not yet right", () => {
  for (const c of SAMPLE) {
    const ink = hand(c, 0.8);
    for (let i = 0; i + 1 < ink.length; i++) {
      const swapped = ink.with(i, ink[i + 1]!).with(i + 1, ink[i]!);
      expect([c, i, verdict(c, swapped)]).toEqual([c, i, "not yet"]);
    }
    for (let i = 0; i < ink.length; i++)
      expect([c, i, verdict(c, ink.with(i, ink[i]!.toReversed()))]).toEqual([c, i, "not yet"]);
  }
  const right = hand("右", 0);
  expect(checkWriting("右", [right[1]!, right[0]!, ...right.slice(2)]).why.join(" ")).toContain(
    "your stroke 1 should be stroke 2",
  );
  expect(checkWriting("右", right.with(1, right[1]!.toReversed())).why.join(" ")).toContain(
    "stroke 2 backwards",
  );
});

test("a look-alike or a missing stroke is caught and named", () => {
  expect(checkWriting("土", hand("士", 0.5)).why.join(" ")).toContain("more like 士 than 土");
  expect(checkWriting("右", hand("左", 0.5)).why.join(" ")).toContain("more like 左 than 右");
  expect(checkWriting("右", hand("右", 0).slice(1)).why).toEqual(["You used 4 strokes. 右 has 5."]);
});

test("a dot, a scribble or a stroke of one point never breaks the check", () => {
  const point: Ink[] = [[50, 50, null, 0]];
  expect(verdict("一", [point])).toBe("not yet");
  expect(verdict("二", [point, point])).toBe("not yet");
  expect(strokesOf("A")).toBeNull();
});
