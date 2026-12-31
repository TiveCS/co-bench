import { z } from "zod";

// How one subject is taught in one space. The general teaching rules cover whatever these leave out.

export const TeachingInput = {
  subject: z.string().min(1).max(40).describe("What is taught, such as Guitar"),
  rules: z
    .array(
      z.object({
        name: z.string().min(1).max(24).describe("One to three words, such as Correcting"),
        text: z
          .string()
          .min(1)
          .max(280)
          .describe("What to do when teaching this, in plain words the user can read too"),
        sourceId: z
          .string()
          .optional()
          .describe("The saved source it comes from. Without one, the user sees it is a guess"),
      }),
    )
    .min(4)
    .max(12),
};
export type TeachingPlan = z.infer<z.ZodObject<typeof TeachingInput>>;

/** `source` is null when nothing that was read supports the rule. */
export type TeachingRule = {
  name: string;
  text: string;
  source: { title: string; url: string | null } | null;
};
export type Teaching = {
  subject: string;
  /** Came with Co-Bench. The agent researched the others itself. */
  ready: boolean;
  rules: TeachingRule[];
};
