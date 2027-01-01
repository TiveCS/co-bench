// Checks handwriting against how a character is written: how many strokes, in which order, in which direction, and
// their shape. Everything is in the square of KanjiVG, 109 wide. No model is asked.

/** A place, and how hard the pen pressed there. Null for a mouse or a finger. The last number is the time in ms. */
export type Ink = [x: number, y: number, pressure: number | null, at: number];
export type Spot = [x: number, y: number];
export const PAD = 109;
export const MAX_STROKES = 60;

const SPOTS = 24;
/** Average distance from where the stroke belongs, in units of the square. */
const PLACE = { loose: 6, wrong: 13 };
/** How far the form of one stroke is off, as a share of its length. */
const FORM = { loose: 0.1, wrong: 0.2 };

/** How much better another order has to fit before it counts as the one that was drawn. */
const SWAPPED = 0.5;

type At = readonly [number, number, ...unknown[]];
const apart = (a: At, b: At) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0) / (numbers.length || 1);

/** The same number of places on every stroke, equally far from each other. */
export function even(line: readonly At[], count = SPOTS): Spot[] {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1]! + apart(line[i - 1]!, line[i]!));
  const length = along.at(-1)!;
  const spot = (p: At): Spot => [p[0], p[1]];
  if (!length) return Array.from({ length: count }, () => spot(line[0]!));
  let next = 1;
  return Array.from({ length: count }, (_, i) => {
    const want = (length * i) / (count - 1);
    while (next < line.length - 1 && along[next]! < want) next++;
    const [from, to] = [line[next - 1]!, line[next]!];
    const share = (want - along[next - 1]!) / (along[next]! - along[next - 1]! || 1);
    return [from[0]! + (to[0]! - from[0]!) * share, from[1]! + (to[1]! - from[1]!) * share];
  });
}

/** Follows an SVG path made of M, C and S, which is all that KanjiVG uses. */
export function follow(path: string): Spot[] {
  const line: Spot[] = [];
  let [x, y] = [0, 0];
  let bend: Spot = [0, 0];
  for (const [, command, rest] of path.matchAll(/([MmCcSs])([^MmCcSs]*)/g)) {
    const n = (rest!.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const own = command === command!.toLowerCase();
    const to = (i: number): Spot => [n[i]! + (own ? x : 0), n[i + 1]! + (own ? y : 0)];
    if (/m/i.test(command!)) {
      [x, y] = to(0);
      line.push([x, y]);
      continue;
    }
    const size = /s/i.test(command!) ? 4 : 6;
    for (let i = 0; i + size <= n.length; i += size) {
      const from: Spot = [x, y];
      const a: Spot = size === 6 ? to(i) : [2 * x - bend[0], 2 * y - bend[1]];
      const b = to(i + size - 4);
      const end = to(i + size - 2);
      for (let step = 1; step <= 12; step++) {
        const t = step / 12;
        const u = 1 - t;
        const at = (k: 0 | 1) =>
          u ** 3 * from[k] + 3 * u * u * t * a[k] + 3 * u * t * t * b[k] + t ** 3 * end[k];
        line.push([at(0), at(1)]);
      }
      bend = b;
      [x, y] = end;
    }
  }
  return line;
}

const lengthOf = (line: Spot[]) =>
  line.reduce((sum, p, i) => (i ? sum + apart(line[i - 1]!, p) : 0), 0);
const distance = (a: Spot[], b: Spot[]) => mean(a.map((p, i) => apart(p, b[i]!)));
const middle = (line: Spot[]): Spot => [mean(line.map((p) => p[0])), mean(line.map((p) => p[1]))];
const moved = (line: Spot[], by: Spot): Spot[] => line.map(([x, y]) => [x + by[0], y + by[1]]);

/** Small or off-center writing is fine, so the whole drawing is laid over the character first. */
function fit(drawn: Spot[][], onto: Spot[][]): Spot[][] {
  const frame = (strokes: Spot[][]) => {
    const all = strokes.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const [left, top, right, bottom] = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    ];
    return {
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      size: Math.max(right - left, bottom - top),
    };
  };
  const [from, to] = [frame(drawn), frame(onto)];
  const scale = to.size / (from.size || 1);
  return drawn.map((line) =>
    line.map(([x, y]) => [(x - from.x) * scale + to.x, (y - from.y) * scale + to.y]),
  );
}

type Match = { place: number; form: number; backwards: boolean };
function compare(stroke: Spot[], target: Spot[]): Match {
  const turned = stroke.toReversed();
  const [as, back] = [distance(stroke, target), distance(turned, target)];
  const backwards = back < as * 0.7;
  const best = backwards ? turned : stroke;
  const [a, b] = [middle(best), middle(target)];
  return {
    place: Math.min(as, back),
    form:
      distance(moved(best, [b[0] - a[0], b[1] - a[1]]), target) / Math.max(12, lengthOf(target)),
    backwards,
  };
}
const costOf = ({ place, form }: Match) => place / PLACE.wrong + form / FORM.wrong;
const isWrong = (m: Match) => m.place > PLACE.wrong || m.form > FORM.wrong;
const isLoose = (m: Match) => m.place > PLACE.loose || m.form > FORM.loose;

/** The pairing that costs least in total (the Hungarian method). Gives the column of each row. */
export function pair(cost: number[][]): number[] {
  const n = cost.length;
  const [u, v] = [Array.from({ length: n + 1 }, () => 0), Array.from({ length: n + 1 }, () => 0)];
  const [row, way] = [
    Array.from({ length: n + 1 }, () => 0),
    Array.from({ length: n + 1 }, () => 0),
  ];
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    let col = 0;
    const least = Array.from({ length: n + 1 }, () => Infinity);
    const used = Array.from({ length: n + 1 }, () => false);
    do {
      used[col] = true;
      let [step, next] = [Infinity, 0];
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const now = cost[row[col]! - 1]![j - 1]! - u[row[col]!]! - v[j]!;
        if (now < least[j]!) [least[j], way[j]] = [now, col];
        if (least[j]! < step) [step, next] = [least[j]!, j];
      }
      for (let j = 0; j <= n; j++)
        if (used[j]) [u[row[j]!], v[j]] = [u[row[j]!]! + step, v[j]! - step];
        else least[j]! -= step;
      col = next;
    } while (row[col]);
    while (col) [row[col], col] = [row[way[col]!]!, way[col]!];
  }
  const found = Array.from({ length: n }, () => 0);
  for (let j = 1; j <= n; j++) found[row[j]! - 1] = j - 1;
  return found;
}

export type Written = { verdict: "correct" | "acceptable" | "not yet"; why: string[] };

const list = (numbers: number[]) =>
  numbers.length > 1 ? `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}` : `${numbers[0]}`;
const strokes = (numbers: number[]) =>
  `${numbers.length > 1 ? "Strokes" : "Stroke"} ${list(numbers)}`;

/** How unlike the drawing is from a character, with its strokes in the order they were drawn. */
const unlike = (drawn: Spot[][], target: Spot[][]) => {
  const laid = fit(drawn, target);
  return mean(target.map((t, i) => costOf(compare(laid[i]!, t))));
};

/**
 * `target` is how the character is written. `lookalikes` are other characters with as many strokes, so that a neat 土
 * does not pass for a 士.
 */
export function judgeWriting(
  character: string,
  ink: Ink[][],
  target: Spot[][],
  lookalikes: Iterable<readonly [string, Spot[][]]> = [],
): Written {
  const n = target.length;
  if (ink.length !== n)
    return {
      verdict: "not yet",
      why: [
        `You used ${ink.length} ${ink.length === 1 ? "stroke" : "strokes"}. ${character} has ${n}.`,
      ],
    };
  const drawn = ink.map((line) => even(line));
  const laid = fit(drawn, target);
  const matches = laid.map((stroke) => target.map((t) => compare(stroke, t)));
  // Short strokes that lie side by side fit each other's place too, so another order has to fit clearly better.
  const cost = matches.map((m) => m.map(costOf));
  const asDrawn = matches.map((_, i) => i);
  const best = pair(cost);
  const total = (order: number[]) => order.reduce((sum, to, i) => sum + cost[i]![to]!, 0);
  const place = total(asDrawn) - total(best) > SWAPPED ? best : asDrawn;
  const found = place.map((to, i) => matches[i]![to]!);
  const wrong = place.filter((_, i) => isWrong(found[i]!)).map((to) => to + 1);

  let [closest, score] = [
    character,
    unlike(
      place.map((_, i) => drawn[place.indexOf(i)]!),
      target,
    ),
  ];
  if (score > 0.25)
    for (const [other, its] of lookalikes) {
      const own = other === character ? Infinity : unlike(drawn, its);
      if (own < score * 0.6) [closest, score] = [other, own];
    }
  if (closest !== character)
    return { verdict: "not yet", why: [`This looks more like ${closest} than ${character}.`] };
  if (wrong.length > Math.max(2, n / 3))
    return { verdict: "not yet", why: [`This does not look like ${character} yet.`] };
  if (wrong.length)
    return {
      verdict: "not yet",
      why: [
        `${strokes(wrong.toSorted((a, b) => a - b))} ${wrong.length > 1 ? "have" : "has"} the wrong shape or place.`,
      ],
    };
  const why: string[] = [];
  const first = place.findIndex((to, i) => to !== i);
  if (first >= 0)
    why.push(`Order: your stroke ${first + 1} should be stroke ${place[first]! + 1}.`);
  const backwards = found.flatMap((m, i) => (m.backwards ? [i + 1] : []));
  if (backwards.length)
    why.push(`Direction: you drew ${strokes(backwards).toLowerCase()} backwards.`);
  if (why.length) return { verdict: "not yet", why: ["The shape is readable.", ...why] };
  const loose = found.flatMap((m, i) => (isLoose(m) ? [i + 1] : []));
  if (loose.length)
    return {
      verdict: "acceptable",
      why: [
        "The order and direction are right.",
        `${strokes(loose)} ${loose.length > 1 ? "are" : "is"} a bit off. Compare ${loose.length > 1 ? "them" : "it"} with the guide.`,
      ],
    };
  return {
    verdict: "correct",
    why: [
      n === 1
        ? "The right shape and direction."
        : `All ${n} strokes, in the right order and direction.`,
    ],
  };
}
