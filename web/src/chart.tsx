import { useEffect, useRef, useState } from "react";
import {
  type Bar,
  barsOf,
  type Chart,
  type Column,
  dayText,
  numberText,
  type Point,
  pointsOf,
  type Row,
  type Table,
} from "../../shared/tables.ts";

/** One number, by a choice or over days. stealth.pm has no charts. */
export function TableChart({
  table,
  rows,
  chart,
}: {
  table: Pick<Table, "columns">;
  rows: Row[];
  chart: Chart;
}) {
  const number = table.columns.find((c) => c.id === chart.number);
  const by = table.columns.find((c) => c.id === chart.by);
  if (!number || !by)
    return <p className="text-[15px] leading-6 text-fg-2">Its column is gone from the table.</p>;
  const isLine = by.kind === "day";
  const points = isLine ? pointsOf(table, rows, chart) : [];
  const bars = isLine ? [] : barsOf(rows, chart);
  const name = isLine ? `${number.name} over time` : `${number.name}, average by ${by.name}`;
  return (
    <figure aria-label={name} className="flex min-w-0 flex-col gap-3">
      <figcaption className="text-[16px] leading-6 font-medium break-words">{name}</figcaption>
      {isLine && points.length ? (
        <Line points={points} unit={number.unit} />
      ) : bars.length ? (
        <Bars bars={bars} number={number} />
      ) : (
        <p className="text-[15px] leading-6 text-fg-2">
          {`No row has both ${number.name} and ${by.name} yet.`}
        </p>
      )}
    </figure>
  );
}

const MOST_BARS = 12;

function Bars({ bars, number }: { bars: Bar[]; number: Column }) {
  const most = Math.max(...bars.map((b) => Math.abs(b.average)), 0) || 1;
  const more = bars.length - MOST_BARS;
  return (
    <ul className="flex flex-col gap-3">
      {bars.slice(0, MOST_BARS).map(({ name, average, rows }) => (
        <li
          key={name}
          className="grid grid-cols-1 gap-x-3 gap-y-1 @md:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] @md:items-center"
        >
          <span className="text-[14px] leading-5 break-words [overflow-wrap:anywhere] @md:text-end">
            {name}
          </span>
          <span className="flex items-center gap-2">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span
                aria-hidden
                className={`h-5 min-w-0.5 shrink-0 rounded-e-sm ${average < 0 ? "bg-warning" : "bg-info"}`}
                // Every bar leaves the same room for its number, so their lengths can be compared.
                style={{ width: `calc((100% - 6.5rem) * ${Math.abs(average) / most})` }}
              />
              <span className="min-w-0 text-[14px] leading-5 break-words tabular-nums">
                {numberText(round(average), number.unit)}
              </span>
            </span>
            <span className="w-14 shrink-0 text-end text-[13px] text-fg-2">
              {`${rows} ${rows === 1 ? "row" : "rows"}`}
            </span>
          </span>
        </li>
      ))}
      {more > 0 && <li className="text-[14px] text-fg-2">{`And ${more} more.`}</li>}
    </ul>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;
const HEIGHT = 220;
const TOP = 12;
const BOTTOM = 26;
const RIGHT = 14;
const LEFT = 44;

/** Round steps for the lines behind the chart. */
function ticks(low: number, high: number): number[] {
  const span = high - low || Math.abs(high) || 1;
  const rough = span / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const first = Math.floor(low / step) * step;
  const out: number[] = [];
  for (let v = first; out.length < 8; v += step) {
    out.push(Number(v.toPrecision(12)));
    if (v >= high) break;
  }
  return out;
}
const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function Line({ points, unit }: { points: Point[]; unit: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const values = points.map((p) => p.value);
  const lines = ticks(Math.min(0, ...values), Math.max(...values));
  const low = lines[0]!;
  const high = lines.at(-1)!;
  const days = points.map((p) => Date.parse(p.day));
  const first = days[0]!;
  const span = days.at(-1)! - first;
  const x = (i: number) =>
    span ? LEFT + ((width - LEFT - RIGHT) * (days[i]! - first)) / span : (LEFT + width) / 2;
  const y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - (v - low) / (high - low || 1));
  const near = (clientX: number) => {
    const from = clientX - box.current!.getBoundingClientRect().left;
    setAt(
      points.reduce(
        (best, _, i) => (Math.abs(x(i) - from) < Math.abs(x(best) - from) ? i : best),
        0,
      ),
    );
  };
  const said = points[Math.min(at ?? points.length - 1, points.length - 1)]!;
  return (
    <div className="flex flex-col gap-2">
      <output className="block min-h-5 text-[14px] leading-5 break-words [overflow-wrap:anywhere]">
        <strong className="font-medium tabular-nums">{numberText(said.value, unit)}</strong>
        <span className="text-fg-2">{` · ${dayText(said.day)} · ${said.name}`}</span>
      </output>
      <div ref={box} className="relative w-full min-w-0 overflow-hidden">
        {/* The arrow keys go from day to day. */}
        <input
          type="range"
          className="peer sr-only"
          aria-label="Day"
          min={0}
          max={points.length - 1}
          value={Math.min(at ?? points.length - 1, points.length - 1)}
          aria-valuetext={`${dayText(said.day)}: ${numberText(said.value, unit)}`}
          onChange={(e) => setAt(Number(e.target.value))}
        />
        {!!width && (
          <svg
            width={width}
            height={HEIGHT}
            aria-hidden
            className="block touch-pan-y rounded-md peer-focus-visible:outline-1 peer-focus-visible:outline-fg-3 peer-focus-visible:-outline-offset-1 peer-focus-visible:outline-solid"
            onPointerMove={(e) => near(e.clientX)}
            onPointerDown={(e) => near(e.clientX)}
          >
            {lines.map((v) => (
              <g key={v}>
                <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} className="stroke-line-2" />
                <text
                  x={LEFT - 8}
                  y={y(v) + 4}
                  textAnchor="end"
                  className="fill-fg-2 text-[12px] tabular-nums"
                >
                  {short.format(v)}
                </text>
              </g>
            ))}
            <polyline
              points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")}
              fill="none"
              strokeWidth={2}
              strokeLinejoin="round"
              className="stroke-info"
            />
            {(points.length <= 60 || at !== null) &&
              points.map(
                (p, i) =>
                  (points.length <= 60 || i === at) && (
                    <circle
                      // The same day can be there twice.
                      // oxlint-disable-next-line react/no-array-index-key
                      key={i}
                      cx={x(i)}
                      cy={y(p.value)}
                      r={i === at ? 6 : 4}
                      strokeWidth={2}
                      className="fill-info stroke-raised"
                    />
                  ),
              )}
            <text x={LEFT} y={HEIGHT - 6} className="fill-fg-2 text-[12px]">
              {dayText(points[0]!.day)}
            </text>
            {!!span && (
              <text
                x={width - RIGHT}
                y={HEIGHT - 6}
                textAnchor="end"
                className="fill-fg-2 text-[12px]"
              >
                {dayText(points.at(-1)!.day)}
              </text>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
