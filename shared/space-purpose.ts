/** What a space is for. The user picks it, and it decides how the agent works there. */
export const SPACE_PURPOSES = [
  "learn",
  "research",
  "decide",
  "build",
  "create",
  "general",
] as const;
export type SpacePurpose = (typeof SPACE_PURPOSES)[number];

/** How each purpose looks to the user. `starts` are first questions they can tap. */
export const PURPOSE_TEXT: Record<
  SpacePurpose,
  { name: string; what: string; example: string; title: string; starts: string[] }
> = {
  learn: {
    name: "Learn",
    what: "Get better at something by practicing",
    example: "Drawing",
    title: "What are you stuck on?",
    starts: ["Find good beginner sources", "What should I learn first?"],
  },
  research: {
    name: "Research",
    what: "Find out what is true, with sources",
    example: "Coffee shops in my city",
    title: "What do you want to find out?",
    starts: ["What should I find out first?"],
  },
  decide: {
    name: "Decide",
    what: "Choose between options",
    example: "My next laptop",
    title: "What are you choosing?",
    starts: ["Which options do I have?"],
  },
  build: {
    name: "Build",
    what: "Finish a project, step by step",
    example: "My own website",
    title: "What do you want to finish?",
    starts: ["What should I do first?"],
  },
  create: {
    name: "Create",
    what: "Write or design something for people",
    example: "My travel videos",
    title: "What are you making?",
    starts: ["Give me three ideas to start from"],
  },
  general: {
    name: "General",
    what: "Anything else, or a bit of everything",
    example: "Home",
    title: "What do you need?",
    starts: [],
  },
};
