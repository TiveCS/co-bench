import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PenNibIcon } from "@phosphor-icons/react/dist/csr/PenNib";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MAX_LINES } from "../../shared/exercises.ts";
import { follow, type Ink, PAD } from "../../shared/strokes.ts";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { type Look, paintStroke, STROKE_COLORS } from "./ink.ts";

/** A hand that rests beside the pen does not draw, also right after the pen left. */
const HAND_RESTS = 1_500;
const apart = (a: Ink, b: Ink) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const asInk = (path: string): Ink[] => follow(path).map(([x, y], i) => [x, y, null, i]);

/**
 * A square to draw in, with a pen, a finger or a mouse. It keeps each stroke in order, with the pressure of the pen.
 * stealth.pm has no such component.
 */
export function DrawPad({
  ink,
  onInk,
  brush,
  onBrush,
  model,
  hasGuide,
  onGuide,
  onWatch,
  watch = false,
  marked,
  locked,
}: {
  ink: Ink[][];
  onInk: (ink: Ink[][]) => void;
  brush: boolean;
  onBrush: (brush: boolean) => void;
  /** How it is written, one path for each stroke. Left out for a free drawing. */
  model?: string[];
  hasGuide: boolean;
  onGuide: (on: boolean) => void;
  /** They watched how it is written. */
  onWatch: () => void;
  /** Shows how it is written as soon as this turns on. */
  watch?: boolean;
  /** Colors and numbers the strokes, over the guide. */
  marked: boolean;
  locked: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The strokes that are done. They are painted once, and not again for each move of the pen. */
  const done = useRef<HTMLCanvasElement | null>(null);
  const live = useRef<{ id: number; line: Ink[] } | null>(null);
  const penLeft = useRef(-Infinity);
  const playing = useRef(0);
  const [size, setSize] = useState(0);
  const [pen, setPen] = useState<"pressure" | "flat" | null>(null);

  const colorOf = (name: string) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const look = (i: number): Look => ({
    brush,
    color: colorOf(marked ? STROKE_COLORS[i % STROKE_COLORS.length]! : "--fg"),
    width: model ? 3.4 : 1.2,
  });
  const clear = (on: HTMLCanvasElement) => {
    const ctx = on.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.scale(size / PAD, size / PAD);
    return ctx;
  };
  const show = (over?: (ctx: CanvasRenderingContext2D) => void) => {
    if (!canvas.current || !done.current || !size) return;
    const ctx = clear(canvas.current);
    ctx.drawImage(done.current, 0, 0, PAD, PAD);
    over?.(ctx);
  };
  const paintModel = (ctx: CanvasRenderingContext2D) => {
    ctx.globalAlpha = 0.32;
    for (const path of model ?? [])
      paintStroke(ctx, asInk(path), { brush: false, color: colorOf("--fg-2"), width: 5 });
    ctx.globalAlpha = 1;
  };
  const paintAll = useEffectEvent(() => {
    if (!size) return;
    done.current ??= document.createElement("canvas");
    if (done.current.width !== size) done.current.width = done.current.height = size;
    const ctx = clear(done.current);
    if (model) {
      ctx.strokeStyle = colorOf("--line-2");
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 2.5]);
      ctx.beginPath();
      ctx.moveTo(PAD / 2, 3);
      ctx.lineTo(PAD / 2, PAD - 3);
      ctx.moveTo(3, PAD / 2);
      ctx.lineTo(PAD - 3, PAD / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (hasGuide || marked) paintModel(ctx);
    }
    ink.forEach((line, i) => paintStroke(ctx, line, look(i)));
    if (marked && model)
      ink.forEach(([from], i) => {
        if (!from) return;
        ctx.font = '600 7px "Geist Variable", sans-serif';
        const [x, y] = [
          Math.max(2, Math.min(PAD - 7, from[0] - 6)),
          Math.max(7, Math.min(PAD - 2, from[1] - 3)),
        ];
        ctx.strokeStyle = colorOf("--page");
        ctx.lineWidth = 1.6;
        ctx.strokeText(String(i + 1), x, y);
        ctx.fillStyle = look(i).color;
        ctx.fillText(String(i + 1), x, y);
      });
    show();
  });
  useEffect(() => {
    playing.current++;
    paintAll();
  }, [ink, brush, hasGuide, marked, size, model]);

  useEffect(() => {
    const box = canvas.current!;
    const seen = new ResizeObserver(() => {
      const next = Math.round(box.clientWidth * (window.devicePixelRatio || 1));
      // Setting the size empties a canvas, so it is only set when it changed.
      if (next && box.width !== next) box.width = box.height = next;
      setSize(next);
    });
    seen.observe(box);
    return () => seen.disconnect();
  }, []);
  useEffect(() => () => void playing.current++, []);

  /** Writes the strokes one after the other, and then shows what was there before. */
  const play = (lines: Ink[][], lookOf: (i: number) => Look) => {
    const run = ++playing.current;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lengths = lines.map((line) =>
      line.reduce((sum, p, i) => sum + (i ? apart(p, line[i - 1]!) : 0), 0),
    );
    // A long drawing plays faster, so it never takes more than about 12 seconds.
    const each = Math.min(9, 12_000 / (lengths.reduce((a, b) => a + b, 0) || 1));
    const rest = Math.min(250, 6_000 / lines.length);
    const starts = lengths.reduce<number[]>(
      (all, long) => [...all, all.at(-1)! + (still ? 0 : Math.max(120, long * each)) + rest],
      [0],
    );
    let began: number | null = null;
    const frame = (now: number) => {
      if (run !== playing.current || !canvas.current || !size) return;
      began ??= now;
      const at = now - began;
      if (at > starts.at(-1)! + 900) return show();
      const ctx = clear(canvas.current);
      paintModel(ctx);
      lines.forEach((line, i) => {
        if (at < starts[i]!) return;
        const share = (at - starts[i]!) / (starts[i + 1]! - rest - starts[i]! || 1);
        let left = share * lengths[i]!;
        const end = line.findIndex((p, j) => j > 0 && (left -= apart(p, line[j - 1]!)) < 0);
        paintStroke(ctx, end < 0 ? line : line.slice(0, end), lookOf(i));
      });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  };
  const playModel = () =>
    model &&
    play(model.map(asInk), (i) => ({
      brush: false,
      color: colorOf(STROKE_COLORS[i % STROKE_COLORS.length]!),
      width: 4.2,
    }));
  const playOnce = useEffectEvent(playModel);
  useEffect(() => {
    if (watch && model && size) playOnce();
  }, [watch, model, size]);

  const pointOf = (e: PointerEvent): Ink => {
    const box = canvas.current!.getBoundingClientRect();
    return [
      ((e.clientX - box.left) / box.width) * PAD,
      ((e.clientY - box.top) / box.height) * PAD,
      // A pen that feels nothing always says 0.5.
      e.pointerType === "pen" && e.pressure > 0 && e.pressure !== 0.5 ? e.pressure : null,
      e.timeStamp,
    ];
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === "pen") penLeft.current = e.timeStamp;
    else if (e.pointerType === "touch" && e.timeStamp - penLeft.current < HAND_RESTS) return;
    if (locked || live.current || e.button || ink.length >= MAX_LINES) return;
    e.preventDefault();
    playing.current++;
    canvas.current!.setPointerCapture(e.pointerId);
    live.current = { id: e.pointerId, line: [pointOf(e.nativeEvent)] };
    show((ctx) => paintStroke(ctx, live.current!.line, look(ink.length)));
  };
  const onMove = (e: React.PointerEvent) => {
    if (live.current?.id !== e.pointerId) return;
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const one of all.length ? all : [e.nativeEvent]) live.current.line.push(pointOf(one));
    show((ctx) => paintStroke(ctx, live.current!.line, look(ink.length)));
  };
  const onUp = (e: React.PointerEvent) => {
    if (live.current?.id !== e.pointerId) return;
    const { line } = live.current;
    live.current = null;
    if (e.pointerType === "pen") {
      penLeft.current = e.timeStamp;
      setPen(line.some((p) => p[2] !== null) ? "pressure" : "flat");
    }
    onInk([...ink, line]);
  };

  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        aria-label="What you draw with"
        className="self-start"
        value={brush ? "brush" : "pen"}
        onValueChange={(next) => onBrush(next === "brush")}
      >
        <SegmentedControlItem value="brush" icon={<PaintBrushIcon size={16} />}>
          Brush
        </SegmentedControlItem>
        <SegmentedControlItem value="pen" icon={<PenNibIcon size={16} />}>
          Thin pen
        </SegmentedControlItem>
      </SegmentedControl>
      <canvas
        ref={canvas}
        aria-label={`Square to draw in, ${ink.length} ${ink.length === 1 ? "stroke" : "strokes"}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        className={`aspect-square w-full max-w-[420px] touch-none self-center rounded-xl border border-line-2 bg-page select-none ${locked ? "" : "cursor-crosshair"}`}
      />
      <div className="flex flex-wrap gap-2">
        {!locked && (
          <>
            <Button
              leadingIcon={<ArrowCounterClockwiseIcon size={16} />}
              disabled={!ink.length}
              onClick={() => onInk(ink.slice(0, -1))}
            >
              Undo
            </Button>
            <Button
              leadingIcon={<TrashIcon size={16} />}
              disabled={!ink.length}
              onClick={() => onInk([])}
            >
              Clear
            </Button>
          </>
        )}
        {model ? (
          <>
            {!marked && (
              <Button
                aria-pressed={hasGuide}
                variant={hasGuide ? "primary" : "secondary"}
                onClick={() => onGuide(!hasGuide)}
              >
                Guide
              </Button>
            )}
            <Button
              leadingIcon={<PlayIcon size={16} />}
              onClick={() => {
                onWatch();
                playModel();
              }}
            >
              How it is written
            </Button>
          </>
        ) : (
          <Button
            leadingIcon={<PlayIcon size={16} />}
            disabled={!ink.length}
            onClick={() => play(ink, look)}
          >
            Replay
          </Button>
        )}
      </div>
      {/* Below the pad, so the pad does not move while you draw. */}
      {pen && (
        <output className="text-[14px] text-fg-2">
          {pen === "pressure"
            ? "Pen found, with pressure."
            : "Pen found, but no pressure. Turn on Windows Ink in your tablet's settings."}
        </output>
      )}
      {ink.length >= MAX_LINES && (
        <output className="text-[14px] text-warning">
          {`The pad is full at ${MAX_LINES} strokes. Undo some to go on.`}
        </output>
      )}
    </div>
  );
}
