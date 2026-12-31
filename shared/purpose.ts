import { z } from "zod";

/** One exercise can train many things, so it says which one it is for this time. */
export const PurposeInput = z.object({
  trains: z.string().min(1).max(60).describe("The one skill it is for this time"),
  usedFor: z
    .string()
    .min(1)
    .max(140)
    .describe("Where the user needs that skill in the real thing they want to make or do"),
  ignore: z
    .string()
    .max(100)
    .optional()
    .describe("What may look wrong this time, because it is not what this trains"),
});
export type Purpose = z.infer<typeof PurposeInput>;

export const purposeText = ({ trains, usedFor, ignore }: Purpose) =>
  [`Trains: ${trains}`, `You need it for: ${usedFor}`, ignore && `Don't worry about: ${ignore}`]
    .filter(Boolean)
    .join("\n");
