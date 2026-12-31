import type { CardOf } from "../../shared/cards.ts";

/** How far each part is from the start, by the longest route. A link that leads back does not count. */
export function depths({ parts, links }: Pick<CardOf<"map">, "parts" | "links">) {
  const order: string[] = [];
  const open = new Set<string>();
  const forward: typeof links = [];
  const visit = (id: string) => {
    open.add(id);
    for (const link of links) {
      if (link.from !== id || open.has(link.to)) continue;
      forward.push(link);
      if (!order.includes(link.to)) visit(link.to);
    }
    open.delete(id);
    order.unshift(id);
  };
  for (const { id } of parts) if (!order.includes(id)) visit(id);
  const depth = new Map(parts.map((p) => [p.id, 0]));
  for (const id of order)
    for (const { from, to } of forward)
      if (from === id) depth.set(to, Math.max(depth.get(to)!, depth.get(id)! + 1));
  return depth;
}
