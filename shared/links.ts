import type { Source } from "./types.ts";

/** What the agent can say about two sources. Each reads another way from the other side. */
export const LINK_KINDS = ["first", "steps", "same", "reference"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** How a link reads on the source that is open. The last two are facts, worked out from saved cards. */
export type LinkSide =
  "before" | "after" | "steps" | "why" | "same" | "reference" | "work" | "madeFrom" | "usedIn";

/** In the order they are shown. */
export const LINK_NAMES: Record<LinkSide, string> = {
  reference: "Reference for this",
  work: "Your work from this",
  before: "Read this first",
  steps: "Steps for this",
  why: "Explains why",
  same: "Explains the same",
  after: "Go on with",
  madeFrom: "Made from",
  usedIn: "Used in",
};
export const LINK_SIDES = Object.keys(LINK_NAMES) as LinkSide[];

/** For each kind, how it reads on the first source and on the second one. */
export const SIDES: Record<LinkKind, [LinkSide, LinkSide]> = {
  first: ["after", "before"],
  steps: ["why", "steps"],
  same: ["same", "same"],
  reference: ["reference", "work"],
};

export const isFact = (side: LinkSide) => side === "madeFrom" || side === "usedIn";

/** Another source, seen from the one that is open. */
export type SourceLink = { side: LinkSide; source: Source; reason: string };
