import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// yt-dlp reads YouTube the way a browser does, so no key or paid service is needed.
const INSTALL =
  "yt-dlp is not installed on this computer. The user can add it with: winget install yt-dlp";

async function ytDlp(args: string[], seconds: number) {
  const run = Bun.spawn(["yt-dlp", "--ignore-config", ...args], {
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
  const { out, problems, failed } = await ytDlp(
    ["--flat-playlist", "--dump-single-json", "--", `ytsearch12:${query}`],
    40,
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

/** What is said in a video, or why that could not be read. */
export async function readTranscript(
  id: string,
): Promise<{ text: string | null; missing?: string }> {
  if (!Bun.which("yt-dlp")) return { text: null, missing: INSTALL };
  const dir = await mkdtemp(join(tmpdir(), "co-bench-"));
  try {
    const { problems } = await ytDlp(
      [
        "--no-playlist",
        "--skip-download",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        "en,ja,en-orig,ja-orig",
        "--sub-format",
        "vtt",
        "-o",
        join(dir, "video"),
        "--",
        `https://www.youtube.com/watch?v=${id}`,
      ],
      60,
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith(".vtt"));
    // "-orig" is the language that is actually spoken in the video.
    const best = files.find((f) => f.includes("-orig")) ?? files[0];
    const text = best && transcript(await Bun.file(join(dir, best)).text());
    if (text) return { text };
    return {
      text: null,
      missing: refused(problems) ? REFUSED : "This video has no English or Japanese captions.",
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
