import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { z } from "zod";
import type { Market, MarketSkill, Skill, SkillText } from "../shared/types.ts";

export class SkillError extends Error {}

/** Skills reach Claude as one plugin with this name, so each is called `co-bench:<name>`. */
export const PLUGIN = "co-bench";
const BUILT_IN = join(import.meta.dir, "skills");
const MB = 1_000_000;
const MAX_FILES = 300;
const MAX_SKILL = 5 * MB;
const MAX_TEXT = 40_000;
const SCRIPT = /\.(py|sh|js|mjs|cjs|ts|rb|ps1|bat)$/i;

const Saved = z.object({
  skills: z.record(
    z.string(),
    z.object({
      from: z.enum(["co-bench", "you", "market"]),
      url: z.string().nullable(),
      enabled: z.boolean(),
    }),
  ),
  markets: z.array(z.string()),
});
type Saved = z.infer<typeof Saved>;

/** Downloads one GitHub repository as a .tar.gz file. */
export type Fetcher = (repo: string, ref: string) => Promise<Uint8Array>;

export const fromGitHub: Fetcher = async (repo, ref) => {
  const res = await fetch(
    `https://codeload.github.com/${repo}/tar.gz/${ref.split("/").map(encodeURIComponent).join("/")}`,
    { signal: AbortSignal.timeout(60_000) },
  ).catch(() => {
    throw new SkillError("GitHub could not be reached.");
  });
  if (res.status === 404) throw new SkillError(`${repo} is not a public repository on GitHub.`);
  if (!res.ok || !res.body) throw new SkillError(`GitHub answered with error ${res.status}.`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > 80 * MB) throw new SkillError(`${repo} is too large to open here.`);
    parts.push(part);
  }
  return Buffer.concat(parts);
};

type Place = { repo: string; ref: string; path: string };

/** Takes `owner/repo` or a GitHub address, which may point at a branch and a folder. */
export function readPlace(text: string): Place {
  const [, owner, name, ref = "HEAD", path = ""] =
    /^(?:https?:\/\/(?:www\.)?github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.*?))?)?\/?$/.exec(
      text.trim(),
    ) ?? [];
  if (!owner || !name || /^\.+$/.test(name))
    throw new SkillError("Use a GitHub link, or a name like anthropics/skills.");
  return { repo: `${owner}/${name}`, ref: decodeURIComponent(ref), path: decodeURI(path) };
}

const showPlace = ({ repo, ref, path }: Place) =>
  ref === "HEAD" && !path
    ? repo
    : `https://github.com/${repo}/tree/${encodeURIComponent(ref)}${path && `/${encodeURI(path)}`}`;

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-$/, "");

type Parsed = { name: string; description: string; userOnly: boolean; body: string };

export function readSkill(text: string, fallbackName: string): Parsed {
  const [whole, head = ""] = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) ?? [
    "",
  ];
  const line = (key: string) => new RegExp(`^${key}:[ \\t]*(.+)$`, "m").exec(head)?.[1]?.trim();
  let fields: Record<string, unknown> = {};
  try {
    fields = Object(Bun.YAML.parse(head));
  } catch {
    // Many published skills have a colon in the description, which YAML does not allow.
    fields = { name: line("name"), description: line("description") };
  }
  const body = text.slice(whole.length).trim();
  const string = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    name: slug(string(fields.name)) || slug(fallbackName),
    description: (string(fields.description) || body.split("\n")[0]!).slice(0, 1024),
    userOnly: fields["disable-model-invocation"] === true,
    body,
  };
}

/** Writes only the harmless fields back. A skill can also ask for hooks and tools, which must not come along. */
const writeSkill = ({ name, description, userOnly, body }: Parsed) =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n${userOnly ? "disable-model-invocation: true\n" : ""}---\n\n${body}\n`;

const safePath = (path: string) =>
  // eslint-disable-next-line no-control-regex
  path.split("/").every((p) => p && !/^\.+$|[<>:"|?*\\\u0000-\u001f]|[. ]$/.test(p));

/** The skills this app knows, kept as one Claude Code plugin folder that the user can also open. */
export class Skills {
  readonly folder: string;
  #file: string;
  #saved: Saved;
  #fetcher: Fetcher;
  #opened = new Map<string, Promise<Map<string, File>>>();

  constructor(folder: string, fetcher: Fetcher = fromGitHub) {
    this.folder = folder;
    this.#fetcher = fetcher;
    this.#file = join(folder, "co-bench.json");
    mkdirSync(join(folder, ".claude-plugin"), { recursive: true });
    writeFileSync(
      join(folder, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: PLUGIN, version: "1.0.0" }),
    );
    this.#saved = existsSync(this.#file)
      ? Saved.parse(JSON.parse(readFileSync(this.#file, "utf8")))
      : { skills: {}, markets: ["anthropics/skills", "anthropics/claude-plugins-official"] };
    for (const name of readdirSync(BUILT_IN)) {
      cpSync(join(BUILT_IN, name), this.#path(name), { recursive: true });
      this.#saved.skills[name] = {
        from: "co-bench",
        url: null,
        enabled: this.#saved.skills[name]?.enabled ?? true,
      };
    }
    this.#save();
  }

  #path(name: string) {
    return join(this.folder, "skills", name);
  }

  #save() {
    writeFileSync(`${this.#file}.new`, JSON.stringify(this.#saved, null, 2));
    renameSync(`${this.#file}.new`, this.#file);
  }

  #files(name: string): string[] {
    const folder = this.#path(name);
    return readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => relative(folder, join(f.parentPath, f.name)).split(sep).join("/"))
      .toSorted();
  }

  #read(name: string) {
    return readSkill(readFileSync(join(this.#path(name), "SKILL.md"), "utf8"), name);
  }

  list(): Skill[] {
    return Object.entries(this.#saved.skills)
      .filter(([name]) => existsSync(join(this.#path(name), "SKILL.md")))
      .map(([name, saved]) => ({
        name,
        description: this.#read(name).description,
        ...saved,
        scripts: this.#files(name).some((f) => SCRIPT.test(f)),
      }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  }

  markets() {
    return this.#saved.markets;
  }

  enabled(): string[] {
    return this.list()
      .filter((s) => s.enabled)
      .map((s) => s.name);
  }

  text(name: string): SkillText | null {
    if (!Object.hasOwn(this.#saved.skills, name)) return null;
    const { description, body } = this.#read(name);
    return { name, description, instructions: body };
  }

  /** What the agent may open: text files inside a skill that is on. */
  readFile(name: string, path: string): string {
    const skill = name.replace(`${PLUGIN}:`, "");
    if (!this.enabled().includes(skill)) return "There is no skill with that name.";
    const files = this.#files(skill);
    const file = path.replace(/^\.\//, "");
    if (!files.includes(file)) return `No such file. This skill has: ${files.join(", ")}`;
    const bytes = readFileSync(join(this.#path(skill), file));
    if (bytes.includes(0)) return "This file is not text, so it cannot be read here.";
    const text = bytes.toString("utf8");
    return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n[Cut here]` : text;
  }

  enable(name: string, enabled: boolean) {
    const skill = Object.hasOwn(this.#saved.skills, name) && this.#saved.skills[name];
    if (!skill) throw new SkillError("That skill is no longer here.");
    skill.enabled = enabled;
    this.#save();
  }

  remove(name: string) {
    const skill = Object.hasOwn(this.#saved.skills, name) && this.#saved.skills[name];
    if (!skill) return;
    if (skill.from === "co-bench")
      throw new SkillError("This one comes with Co-Bench. Turn it off.");
    delete this.#saved.skills[name];
    this.#save();
    rmSync(this.#path(name), { recursive: true, force: true });
  }

  #claim(name: string, from: "you" | "market", url: string | null) {
    if (!name) throw new SkillError("Give the skill a name with letters or numbers.");
    const taken = Object.hasOwn(this.#saved.skills, name) ? this.#saved.skills[name] : undefined;
    if (taken && (taken.from !== from || taken.url !== url))
      throw new SkillError(`You already have a skill named ${name}. Remove that one first.`);
    return { from, url, enabled: taken?.enabled ?? true };
  }

  /** Saves a skill the user wrote. The same name updates it. */
  write(skill: SkillText, isNew: boolean) {
    const name = slug(skill.name);
    if (isNew && Object.hasOwn(this.#saved.skills, name))
      throw new SkillError(`You already have a skill named ${name}.`);
    const saved = this.#claim(name, "you", null);
    mkdirSync(this.#path(name), { recursive: true });
    writeFileSync(
      join(this.#path(name), "SKILL.md"),
      writeSkill({ ...skill, name, body: skill.instructions, userOnly: false }),
    );
    this.#saved.skills[name] = saved;
    this.#save();
  }

  /** A repository's files by path, without the folder GitHub wraps them in. */
  #open({ repo, ref }: Place): Promise<Map<string, File>> {
    const key = `${repo}@${ref}`;
    let files = this.#opened.get(key);
    if (!files) {
      files = this.#fetcher(repo, ref).then(async (bytes) => {
        const all = await new Bun.Archive(bytes).files();
        return new Map([...all].map(([path, file]) => [path.slice(path.indexOf("/") + 1), file]));
      });
      files.catch(() => this.#opened.delete(key));
      // Adding a skill follows looking at its marketplace, so the last download is worth keeping.
      this.#opened.clear();
      this.#opened.set(key, files);
    }
    return files;
  }

  async look(text: string, fresh = false): Promise<Market> {
    const place = readPlace(text);
    if (fresh) this.#opened.clear();
    const files = await this.#open(place);
    const inside = place.path ? `${place.path}/` : "";
    const paths = [...files.keys()].filter((p) => p.startsWith(inside));
    const skills = await Promise.all(
      paths
        .filter((p) => p.endsWith("/SKILL.md") || p === "SKILL.md")
        .filter((p) => files.get(p)!.size < 500_000)
        .map(async (p): Promise<MarketSkill> => {
          const folder = p === "SKILL.md" ? "" : dirname(p);
          const skill = readSkill(
            await files.get(p)!.text(),
            folder.split("/").at(-1) || place.repo.split("/")[1]!,
          );
          const url = this.#url(place, folder);
          return {
            path: folder,
            name: skill.name,
            description: skill.description,
            url,
            scripts: paths.some((f) => folder && f.startsWith(`${folder}/`) && SCRIPT.test(f)),
          };
        }),
    );
    // Some repositories keep a copy of each skill for every coding tool.
    const byName = new Map<string, MarketSkill>();
    for (const skill of skills.toSorted((a, b) => a.path.length - b.path.length)) {
      const same = byName.get(skill.name);
      if (!same) byName.set(skill.name, skill);
      else if (same.description !== skill.description) byName.set(skill.path, skill);
    }
    const plugins = inside ? [] : await this.#plugins(files);
    if (!skills.length && !plugins.length) throw new SkillError("No skills were found there.");
    return {
      place: showPlace(place),
      skills: [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name)),
      plugins,
    };
  }

  #url({ repo, ref }: Place, folder: string) {
    return `https://github.com/${repo}/tree/${encodeURIComponent(ref)}/${encodeURI(folder)}`;
  }

  /** Plugins that a marketplace lists but that live in another repository. */
  async #plugins(files: Map<string, File>): Promise<Market["plugins"]> {
    const file = files.get(".claude-plugin/marketplace.json");
    if (!file) return [];
    const list = MarketFile.safeParse(await file.json().catch(() => null));
    if (!list.success) return [];
    return list.data.plugins.flatMap(({ name, description, source }) => {
      if (typeof source === "string") return [];
      try {
        const place = readPlace(source.url ?? source.repo ?? "");
        const ref = source.sha ?? source.ref ?? place.ref;
        const path = (source.path ?? "").replace(/^\.?\/|\/$/g, "");
        return [{ name, description, place: showPlace({ ...place, ref, path }) }];
      } catch {
        return [];
      }
    });
  }

  /** Copies one skill's own folder and nothing else, so hooks, servers and agents of a plugin stay out. */
  async add(text: string, path: string) {
    const place = readPlace(text);
    const files = await this.#open(place);
    const main = files.get(path ? `${path}/SKILL.md` : "SKILL.md");
    if (!main) throw new SkillError("That skill is no longer there.");
    const skill = readSkill(await main.text(), path.split("/").at(-1) || place.repo.split("/")[1]!);
    const saved = this.#claim(skill.name, "market", this.#url(place, path));
    const own = path
      ? [...files]
          .filter(([p]) => p.startsWith(`${path}/`))
          .map(([p, f]) => [p.slice(path.length + 1), f] as const)
          .filter(([p]) => p !== "SKILL.md" && safePath(p))
      : [];
    if (own.length > MAX_FILES || own.reduce((sum, [, f]) => sum + f.size, 0) > MAX_SKILL)
      throw new SkillError("That skill is too large to add.");
    const folder = this.#path(skill.name);
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    await Promise.all(own.map(([p, f]) => Bun.write(join(folder, p), f)));
    writeFileSync(join(folder, "SKILL.md"), writeSkill(skill));
    this.#saved.skills[skill.name] = saved;
    this.#save();
  }

  keepMarket(place: string) {
    if (!this.#saved.markets.includes(place)) this.#saved.markets.push(place);
    this.#save();
  }

  dropMarket(place: string) {
    this.#saved.markets = this.#saved.markets.filter((m) => m !== place);
    this.#save();
  }
}

const MarketFile = z.object({
  plugins: z.array(
    z.object({
      name: z.string(),
      description: z.string().default(""),
      source: z.union([
        z.string(),
        z.object({
          url: z.string().optional(),
          repo: z.string().optional(),
          path: z.string().optional(),
          ref: z.string().optional(),
          sha: z.string().optional(),
        }),
      ]),
    }),
  ),
});
