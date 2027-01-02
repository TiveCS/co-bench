import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TranscriptLanguage } from "../shared/types.ts";
import { pcPort, reachesYouTube } from "./pc.ts";

// yt-dlp reads YouTube the way a browser does, so no key or paid service is needed.
const INSTALL =
  "yt-dlp is not installed on this computer. It can be added with: winget install yt-dlp";

/** The PC lets only www.youtube.com through, and the video itself is not needed. */
const through = (port: number) => [
  "--proxy",
  `socks5h://127.0.0.1:${port}`,
  "--extractor-args",
  "youtube:skip=hls,dash",
];

async function ytDlp(args: string[], seconds: number, pc: number | null) {
  const run = Bun.spawn(["yt-dlp", "--ignore-config", ...(pc ? through(pc) : []), ...args], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: seconds * 1000,
  });
  const [out, problems] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ]);
  return { out, problems, failed: run.exitCode !== 0 };
}

/** YouTube turns programs away for a while when they ask for too much. */
const refused = (problems: string) => /429|not a bot/i.test(problems);
const REFUSED =
  "YouTube refuses requests from this computer for now. It usually works again later.";

export type Video = {
  url: string;
  title: string;
  channel: string | null;
  length: string | null;
  views: number | null;
  about: string | null;
};

type Entry = {
  id: string;
  title: string;
  channel?: string | null;
  duration?: number | null;
  view_count?: number | null;
  description?: string | null;
};

const clock = (seconds: number) => {
  const [h, m, s] = [seconds / 3600, (seconds % 3600) / 60, seconds % 60].map(Math.floor);
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m!)}:${two(s!)}` : `${m}:${two(s!)}`;
};

export const videosFrom = (json: string): Video[] =>
  (JSON.parse(json) as { entries: Entry[] }).entries
    // A search can also return channels, which have longer ids.
    .filter((e) => /^[\w-]{11}$/.test(e.id))
    .map((e) => ({
      url: `https://www.youtube.com/watch?v=${e.id}`,
      title: e.title,
      channel: e.channel ?? null,
      length: e.duration ? clock(e.duration) : null,
      views: e.view_count ?? null,
      about: e.description ?? null,
    }));

export async function findVideos(query: string): Promise<Video[]> {
  if (!Bun.which("yt-dlp"))
    throw new Error(`${INSTALL}. Until then, use WebSearch with site:youtube.com in the query.`);
  const port = pcPort(process.env);
  const { out, problems, failed } = await ytDlp(
    ["--flat-playlist", "--dump-single-json", "--", `ytsearch12:${query}`],
    40,
    port && (await reachesYouTube(port)) ? port : null,
  );
  if (failed || !out.trim())
    throw new Error(
      `${refused(problems) ? REFUSED : "The YouTube search did not work."} Use WebSearch with site:youtube.com in the query instead.`,
    );
  return videosFrom(out);
}

/** Subtitles as plain text with a time mark about every half minute, so the agent can say where to start watching. */
export function transcript(vtt: string): string {
  const lines: string[] = [];
  let previous = "";
  let lastMark = -30;
  let time = 0;
  for (const raw of vtt.split(/\r?\n/)) {
    const cue = raw.match(/^(?:(\d+):)?(\d\d):(\d\d)\.\d+ -->/);
    if (cue) {
      time = Number(cue[1] ?? 0) * 3600 + Number(cue[2]) * 60 + Number(cue[3]);
      continue;
    }
    const line = raw
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .trim();
    // Automatic subtitles repeat the previous line while the next one appears.
    if (!line || line === previous || /^(WEBVTT|Kind:|Language:|NOTE)/.test(line)) continue;
    if (time - lastMark >= 30) {
      lines.push(`\n\n[${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}]`);
      lastMark = time;
    }
    lines.push(line);
    previous = line;
  }
  return lines.join(" ").trim();
}

/** "en" for "en-US" and "en-orig". */
const base = (language: string) => language.split("-")[0]!;

/** The spoken language, or "NA", and the languages that a person wrote captions in. yt-dlp prints both on a line of their own. */
function about(out: string): { spoken: string; written: string[] } {
  const [language = "", captions = ""] = out.trim().split("\n");
  return {
    spoken: base(language),
    written: captions.startsWith("{") ? Object.keys(JSON.parse(captions) as object) : [],
  };
}

const NAMES = { en: "English", ja: "Japanese" };

export type Said = {
  text: string | null;
  /** Why there is no text. */
  missing?: string;
  /** Set when it goes through the user's PC and is worth another try: the PC is off, YouTube refuses, or it broke. */
  later?: "away" | "refused" | "failed";
};

/**
 * What is said in a video, or why that could not be read. Without a language, it takes the spoken one, and another when
 * that is not there. With one, the user chose it and waits for it, so it takes no other and gives up sooner.
 */
export async function readTranscript(id: string, language?: TranscriptLanguage): Promise<Said> {
  const pc = pcPort(process.env);
  if (!Bun.which("yt-dlp")) return { text: null, missing: INSTALL };
  if (pc && !(await reachesYouTube(pc)))
    return {
      text: null,
      missing: "The PC that fetches transcripts is not connected.",
      later: "away",
    };
  const dir = await mkdtemp(join(tmpdir(), "co-bench-"));
  try {
    const get = (name: string, ...which: string[]) =>
      ytDlp(
        [
          "--no-playlist",
          "--skip-download",
          ...which,
          "--sub-format",
          "vtt",
          "-o",
          join(dir, name),
          "--",
          `https://www.youtube.com/watch?v=${id}`,
        ],
        language ? 25 : 60,
        pc,
      );
    /** The saved captions in the wanted language, or else any. Sorted, because a folder lists its files in no fixed order. */
    const saved = async (name: string, wanted: string, orAny: boolean) => {
      const files = (await readdir(dir)).filter((f) => f.startsWith(name) && f.endsWith(".vtt"));
      const file =
        files.find((f) => base(f.split(".")[1]!) === wanted) ?? (orAny && files.toSorted()[0]);
      return file ? transcript(await Bun.file(join(dir, file)).text()) : "";
    };
    // "-orig" is what is heard: the spoken language, and also every voice that was dubbed in later. Plain "en" or "ja"
    // can be a translation that YouTube makes on the spot, and it refuses those to programs.
    const { out, problems, failed } = await get(
      "automatic",
      "--write-auto-subs",
      "--sub-langs",
      "en-orig,ja-orig",
      "--no-simulate",
      "--print",
      "%(language)s",
      "--print",
      "%(subtitles)j",
    );
    const { spoken, written } = about(out);
    const chosen = language === "en" || language === "ja" ? language : null;
    const wanted = chosen ?? spoken;
    let text = await saved("automatic", wanted, !language);
    if (!failed) {
      // A person hears better than a program. What they wrote in the wanted language comes first, and another
      // language only when there is nothing else.
      const byPerson = written.find((l) => base(l) === wanted);
      if (byPerson || (!text && !language)) {
        await get("written", "--write-subs", "--sub-langs", byPerson ?? "en.*,ja.*");
        text = (await saved("written", wanted, !language)) || text;
      }
    }
    if (text) return { text };
    if (refused(problems))
      return { text: null, missing: REFUSED, ...(pc && { later: "refused" as const }) };
    if (failed) {
      console.error(`The transcript of ${id} did not come: ${problems.trim().slice(-500)}`);
      return {
        text: null,
        missing:
          problems.match(/^ERROR: (.{1,300})/m)?.[1] ?? "The transcript could not be fetched.",
        ...(pc && { later: "failed" as const }),
      };
    }
    return {
      text: null,
      missing: chosen
        ? `This video has no ${NAMES[chosen]} captions, except a translation by YouTube, which cannot be fetched.`
        : "This video has no English or Japanese captions.",
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
