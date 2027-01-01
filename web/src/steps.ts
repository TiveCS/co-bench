import type { StepKind } from "../../shared/types.ts";

export const STEP: Record<StepKind, string> = {
  library: "Looking in your library",
  web: "Searching the web",
  videos: "Looking for videos",
  open: "Opening a page",
  read: "Reading",
  save: "Saving",
  remember: "Remembering",
  organize: "Tidying your library",
  delete: "Deleting",
  inbox: "Leaving more in your inbox",
  roadmap: "Updating your roadmap",
  purpose: "Changing what this space is for",
  teaching: "Learning how to teach this",
  skill: "Using a skill",
  worker: "Handing it to a worker",
  jobs: "Updating your jobs",
  schedule: "Setting when it repeats",
  summary: "Continuing from a short summary",
  listen: "Gemini listens to your file",
  shorten: "Shortening the earlier conversation",
};
