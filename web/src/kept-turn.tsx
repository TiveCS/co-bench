import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Turn } from "../../shared/types.ts";

const sameItems = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((item, i) => Object.is(item, b[i]));

/**
 * One question with its answer. An answer that is being written changes many times a second, and a chat can hold
 * hundreds of older ones. They are drawn again only when they, or something in `uses`, changed.
 */
export const KeptTurn = memo(
  function KeptTurn({ children }: KeptTurnProps) {
    return children();
  },
  (before, now) =>
    !before.live && !now.live && before.turn === now.turn && sameItems(before.uses, now.uses),
);
type KeptTurnProps = {
  turn: Turn;
  /** The newest one also shows what is asked and picked, so it is always drawn again. */
  live: boolean;
  /** Everything besides the turn that `children` shows or that its buttons act on. */
  uses: readonly unknown[];
  children: () => React.ReactNode;
};

/** The turns that are not being written, as the same list for as long as nothing in it changes. */
export function useSettled(turns: Turn[]): Turn[] {
  const now = turns.filter((t) => t.status !== "running");
  const [settled, setSettled] = useState(now);
  if (sameItems(settled, now)) return settled;
  setSettled(now);
  return now;
}

/** Stays the same function, and always does what the newest one does. */
export function useSteady<A extends unknown[]>(act: (...args: A) => void): (...args: A) => void {
  const newest = useRef(act);
  useLayoutEffect(() => {
    newest.current = act;
  });
  return useCallback((...args: A) => newest.current(...args), []);
}
