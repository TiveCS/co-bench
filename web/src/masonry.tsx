import { createContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const COLUMN = 250;
const MOST = 5;

/** A card tells when it opens. Until it closes no card changes column, because that would start it anew and close it. */
export const HoldCards = createContext<((open: boolean) => void) | null>(null);

/** Columns without gaps, at least two. Each card goes to the shortest one, so the newest stay near the top. */
export function Masonry<T extends { id: string }>({
  items,
  height,
  children,
}: {
  items: T[];
  /** A rough height, in any unit, to compare cards with. */
  height: (item: T) => number;
  children: (item: T) => React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(2);
  const [held, setHeld] = useState<{ count: number; places: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => setFits(Math.min(MOST, Math.max(2, Math.floor(el.clientWidth / COLUMN))));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const count = held?.count ?? fits;
  const columns = Array.from({ length: count }, () => ({ total: 0, items: [] as T[] }));
  for (const item of items) {
    const before = columns[held?.places.get(item.id) ?? -1];
    const column = before ?? columns.reduce((a, b) => (b.total < a.total ? b : a));
    column.items.push(item);
    column.total += height(item);
  }
  const now = useRef({ count, places: new Map<string, number>() });
  useEffect(() => {
    now.current = {
      count,
      places: new Map(
        columns.flatMap((column, i) => column.items.map(({ id }) => [id, i] as const)),
      ),
    };
  });
  const hold = useMemo(() => (open: boolean) => setHeld(open ? now.current : null), []);
  return (
    <HoldCards value={hold}>
      <div
        ref={box}
        className="grid items-start gap-2"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        {columns.map((column, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-2">
            {column.items.map((item) => (
              <div key={item.id}>{children(item)}</div>
            ))}
          </div>
        ))}
      </div>
    </HoldCards>
  );
}
