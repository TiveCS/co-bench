import { MAX_LINES, MAX_POINTS } from "../../shared/exercises.ts";
import { type Ink, PAD } from "../../shared/strokes.ts";

// Turns strokes into a picture, on the page and for the agent.

/** One after the other, so strokes that touch stay apart. */
export const STROKE_COLORS = ["--info", "--success", "--warning", "--danger", "--fg"];
const WIDEST = 3.9;
const SWEEP = 22;
const apart = (a: Ink, b: Ink) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (low: number, n: number, high: number) => Math.max(low, Math.min(high, n));

/** How far the brush is pressed down at each point. Without a pen that feels it, a slow stroke is a wide one. */
function widths(line: Ink[]): number[] {
  const last = line.length - 1;
  const felt = line.some((p) => p[2] !== null);
  const speed = (a: Ink, b: Ink) => apart(a, b) / Math.max(4, b[3] - a[3]);
  let all = line.map((p, i) =>
    felt
      ? WIDEST * (0.12 + 0.95 * (p[2] ?? 0.5) ** 0.75)
      : WIDEST *
        between(
          0.5,
          1.02 - 1.6 * speed(line[Math.max(0, i - 2)]!, line[Math.min(last, i + 2)]!),
          0.95,
        ),
  );
  for (let round = 0; round < 4; round++)
    all = all.map((w, i) => (all[Math.max(0, i - 1)]! + w * 2 + all[Math.min(last, i + 1)]!) / 4);
  // A quick end leaves the paper, so it gets thin.
  if (!felt && speed(line[Math.max(0, last - 3)]!, line[last]!) > 0.12)
    for (let i = last, left = 0; i > 0 && left < SWEEP; i--) {
      all[i]! *= Math.max(0.06, left / SWEEP);
      left += apart(line[i]!, line[i - 1]!);
    }
  return all;
}

export type Look = { brush: boolean; color: string; width: number };

/** Draws one stroke. The context has to be scaled to the pad's own 109 by 109. */
export function paintStroke(
  ctx: CanvasRenderingContext2D,
  drawn: Ink[],
  { brush, color, width }: Look,
) {
  ctx.fillStyle = ctx.strokeStyle = color;
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const line = drawn.filter((p, i) => !i || apart(p, drawn[i - 1]!) > 0.05);
  const [first] = line;
  if (!first) return;
  if (line.length === 1) return dot(first[0], first[1], brush ? WIDEST * 0.6 : width / 2);
  if (!brush) {
    ctx.lineWidth = width;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [x, y] of line) ctx.lineTo(x, y);
    return ctx.stroke();
  }
  const half = widths(line);
  line.forEach((b, i) => {
    dot(b[0], b[1], half[i]!);
    const a = line[i - 1];
    if (!a) return;
    const long = apart(a, b) || 1;
    const [nx, ny] = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long];
    const [r, s] = [half[i - 1]!, half[i]!];
    ctx.beginPath();
    ctx.moveTo(a[0] + nx * r, a[1] + ny * r);
    ctx.lineTo(b[0] + nx * s, b[1] + ny * s);
    ctx.lineTo(b[0] - nx * s, b[1] - ny * s);
    ctx.lineTo(a[0] - nx * r, a[1] - ny * r);
    ctx.fill();
  });
}

const PICTURE = 768;
/** Black on white, which is how the agent sees a drawing best. */
export async function pictureFile(ink: Ink[][], brush: boolean, name: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PICTURE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, PICTURE, PICTURE);
  ctx.scale(PICTURE / PAD, PICTURE / PAD);
  for (const line of ink) paintStroke(ctx, line, { brush, color: "#000", width: 1 });
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("This browser could not make a picture of your drawing.");
  return new File([blob], name, { type: "image/png" });
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** Small enough to keep and to send. Leaves out points that lie close to the one before. */
export function lighter(ink: Ink[][]): Ink[][] {
  const start = ink[0]?.[0]?.[3] ?? 0;
  for (let gap = 0.3; ; gap *= 1.5) {
    let n = 0;
    const thin = ink.slice(0, MAX_LINES).map((line) => {
      const kept: Ink[] = [];
      line.forEach((p, i) => {
        if (kept.length && i < line.length - 1 && apart(kept.at(-1)!, p) < gap) return;
        kept.push([
          round(between(-20, p[0], 130), 1),
          round(between(-20, p[1], 130), 1),
          p[2] === null ? null : round(p[2], 2),
          Math.max(0, Math.round(p[3] - start)),
        ]);
      });
      n += kept.length;
      return kept;
    });
    if (n <= MAX_POINTS) return thin;
  }
}
