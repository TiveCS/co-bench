/** Two columns without gaps. Each card goes to the shorter one, so the newest stay near the top. */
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
  const left = { total: 0, items: [] as T[] };
  const right = { total: 0, items: [] as T[] };
  for (const item of items) {
    const shorter = left.total <= right.total ? left : right;
    shorter.items.push(item);
    shorter.total += height(item);
  }
  return (
    <div className="grid grid-cols-2 items-start gap-2">
      {[left, right].map((column, i) => (
        <div key={i} className="flex min-w-0 flex-col gap-2">
          {column.items.map((item) => (
            <div key={item.id}>{children(item)}</div>
          ))}
        </div>
      ))}
    </div>
  );
}
