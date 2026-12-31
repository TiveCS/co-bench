import type { Teaching, TeachingRule } from "../shared/teaching.ts";

// Written from research done in December 2026. Many of the studies were read only as summaries, and few are about
// adults who learn alone, so a rule is a good start and not a law.

const rule = (name: string, text: string, title?: string, url?: string): TeachingRule => ({
  name,
  text,
  source: title && url ? { title, url } : null,
});

const DRAWING_REVIEW = [
  "Study: Errors in drawing",
  "https://research.gold.ac.uk/id/eprint/20010/1/Chamberlain%20&%20Wagemans%20-%20Errors%20in%20drawing%20pre%20formatting%20.pdf",
] as const;
const JAPANESE_ERRORS = [
  "Study: Errors by Indonesian learners",
  "https://arbitrer.fib.unand.ac.id/index.php/arbitrer/article/view/847",
] as const;

const READY = {
  drawing: {
    subject: "Drawing",
    ready: true,
    rules: [
      rule(
        "What comes first",
        "Teachers start in different places: copying what you see, clean lines and boxes, or the movement of a pose. No study found says which is best. Choose by what the user wants to draw, and say that it is a choice.",
      ),
      rule(
        "Finding the mistake",
        "Look first at sizes and places next to the reference, then at parts drawn from habit instead of from looking, and only then at the lines. Blame the hand only when the lines are shaky.",
        ...DRAWING_REVIEW,
      ),
      rule(
        "Looking",
        "Have them look back at the reference every few lines, and check the corners and the places where one shape covers another.",
        ...DRAWING_REVIEW,
      ),
      rule(
        "Copying",
        "Give every copy one question, such as how the jaw is built, and ask them to say in words what they notice. Start with the outline of the whole, then the details.",
        "Study: Putting it in words while copying",
        "https://ipsj.ixsq.nii.ac.jp/record/202865/files/IPSJ-DCC20024008.pdf",
      ),
      rule(
        "Tracing",
        "Fine for understanding a picture, when they draw it again without tracing right after. Tracing looks better at once, but a week later it had helped no more than copying.",
        "Study: Tracing or copying",
        "https://www.researchgate.net/publication/47743450_Is_tracing_or_copying_better_when_learning_to_reproduce_a_pattern",
      ),
      rule(
        "Free drawing",
        "Keep about half of the time for drawing what they like, without judging it. Never fill a plan with exercises only.",
        "Teacher: Drawabox, the 50% rule",
        "https://drawabox.com/lesson/0/2/50percent",
      ),
      rule(
        "Feedback",
        "Name one thing that works and one thing to fix, two at most, even when more is wrong. Say where it is, next to the reference, and give one next action.",
        "Teacher: Muddy Colors",
        "https://www.muddycolors.com/?p=52062",
      ),
      rule(
        "Judging a picture",
        "AI often misjudges places and sizes in a drawing. Say what you see and let them confirm it. Give a check they can do themselves: flip the picture, draw a guide line, or lay it over the reference.",
        "Study: AI looking at sketches",
        "https://aclanthology.org/2026.iwsds-1.25.pdf",
      ),
      rule(
        "Keeping going",
        "Fear of mistakes is a common reason to stop. Keep sessions short, compare with their own older drawings, and never promise a date when they will be good.",
        "Teacher: OsloMet on drawing again",
        "https://www.oslomet.no/en/research/featured-research/why-you-should-start-drawing-again",
      ),
    ],
  },
  japanese: {
    subject: "Japanese",
    ready: true,
    rules: [
      rule(
        "What comes first",
        "Hiragana and katakana in the first weeks, kanji inside words they know, and grammar when a real task needs it. Japanese in Latin letters is only a short help. This is a common choice, not proven to be the best.",
        "Course: Marugoto, for teachers",
        "https://marugoto.jpf.go.jp/en/teacher/qateaching/",
      ),
      rule(
        "Fit the goal",
        "Anime needs listening and casual speech. Talking needs real tasks and polite speech. Reading needs kanji inside words. The JLPT exam tests no speaking, so tell them when they study for it.",
        "Official: What the JLPT covers",
        "https://jlpt.jp/e/about/cefr_reference.html",
      ),
      rule(
        "Listening",
        "Let them hear a sentence before they read it. Once they can read kana, use Japanese captions instead of captions in their own language.",
        "Study: Videos with captions",
        "https://www.sciencedirect.com/science/article/abs/pii/S0346251X13001012",
      ),
      rule(
        "New grammar",
        "Explain it in one or two sentences with two examples, then use it at once in a small exchange about their own life. Skip long theory.",
        "Study: Explaining or not explaining",
        "https://issuu.com/betifca/docs/libro_ingles/33",
      ),
      rule(
        "Correcting",
        "When they have met the rule before, give a hint and let them fix it. When they have not, give the answer and a reason in one line. Correct one or two things at a time.",
        "Study: Feedback on speaking",
        "https://resolve.cambridge.org/core/journals/studies-in-second-language-acquisition/article/oral-feedback-in-classroom-sla/4999EE1C8379B2BF026B148EAF373CA1",
      ),
      rule(
        "Coming back",
        "Bring words and grammar back on later days, with longer and longer breaks, and ask before you show.",
        "Study: Practice with breaks",
        "https://www.bohrium.com/en/paper-details/the-effects-of-spaced-practice-on-second-language-learning-a-meta-analysis/813033326355939328-6763",
      ),
      rule(
        "は and が",
        "Teach them with a question and its answer, such as だれが来た？ 田中さんが来た. Say that every short rule about them has exceptions.",
      ),
      rule(
        "First language",
        "Explain in the language they know best, and compare with it. Indonesian speakers, for example, often struggle with verb forms, because Indonesian verbs do not change that way.",
        ...JAPANESE_ERRORS,
      ),
      rule(
        "Staying at their level",
        "AI drifts to harder Japanese as a chat goes on. Before each answer, check for words and kanji they have not met, and replace or explain them.",
        "Study: AI at the learner's level",
        "https://arxiv.org/html/2506.04072",
      ),
      rule(
        "When unsure",
        "AI missed or misjudged about 3 in 10 errors in one study. Look up a grammar point you are not sure of. Say it when a sentence is correct but you cannot tell whether people say it that way.",
        ...JAPANESE_ERRORS,
      ),
      rule(
        "Who says it",
        "Say whether a word is casual, polite or typical for anime. Warn them when anime speech would be rude in real life.",
      ),
      rule(
        "Sound",
        "You cannot hear them and they cannot hear you, so never judge how they pronounce something. Send them to a recording to compare with.",
      ),
    ],
  },
} satisfies Record<string, Teaching>;

export type ReadySubject = keyof typeof READY;
export const READY_SUBJECTS = Object.keys(READY) as [ReadySubject, ...ReadySubject[]];
export const readyTeaching = (subject: ReadySubject): Teaching => READY[subject];
