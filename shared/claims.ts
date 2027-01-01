import { z } from "zod";

/** What a fresh reader found when it held a claim against the page it links to. */
export const FOUND = {
  yes: "Found on the page",
  partly: "Only partly on the page",
  no: "Not found on the page",
  unread: "Could not be checked",
} as const;
export type Found = keyof typeof FOUND;

export type Claim = {
  /** The agent names it by this when it checks a better wording. */
  n: number;
  text: string;
  /** Null for the user's own files and notes. */
  url: string | null;
  /** Null when the page is not in the library. */
  sourceId: string | null;
  page: string;
  found: Found;
  /** Words from the page, letter for letter. Empty when there are none to show. */
  words: string;
  /** What is missing or different. Empty when everything is there. */
  why: string;
};

export const MAX_CLAIMS = 20;

export const ClaimsInput = {
  claims: z
    .array(
      z.object({
        text: z
          .string()
          .min(1)
          .max(400)
          .describe("The claim as you will write it, with its numbers and limits. One fact each"),
        source: z
          .string()
          .min(1)
          .describe("The id of the saved source it comes from, or the address of the page"),
        near: z
          .string()
          .max(200)
          .optional()
          .describe(
            "A few words that stand at that place, in the page's own language. Helps on a long page, and is needed when the page is in another language",
          ),
        replaces: z
          .number()
          .int()
          .optional()
          .describe("The number of an earlier claim that this is a better wording or source for"),
      }),
    )
    .min(1)
    .max(MAX_CLAIMS),
};
export type ClaimInput = z.infer<z.ZodObject<typeof ClaimsInput>>["claims"][number];

/** The address, opened at the words themselves in browsers that can. */
export function linkTo({ url, words }: Pick<Claim, "url" | "words">): string | null {
  if (!url || !words || url.includes("#") || /youtu\.?be/.test(url)) return url;
  const start = words
    .replaceAll(/[*_`#]+/g, "")
    .trim()
    .slice(0, 300);
  return `${url}#:~:text=${encodeURIComponent(start).replaceAll("-", "%2D")}`;
}
