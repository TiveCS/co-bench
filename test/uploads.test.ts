import { expect, test } from "bun:test";
import { join } from "node:path";
import { readUpload } from "../server/uploads.ts";

const file = (name: string, ...parts: BlobPart[]) => new File(parts, name);
const textOf = async (f: File) => {
  const upload = await readUpload(f);
  return upload.kind === "text" ? upload.text : upload.kind;
};
const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("shrinks a large photo, keeps its shape, and trusts content over the name", async () => {
  const large = await new Bun.Image(pixel).resize(4000, 1000).png().blob();
  expect(await readUpload(file("photo.txt", large))).toMatchObject({
    kind: "image",
    width: 2000,
    height: 500,
  });
  expect(await readUpload(file("small.png", pixel))).toMatchObject({ width: 1, height: 1 });
});

test("reads Word files and Japanese text in old encodings", async () => {
  const word = await Bun.file(join(import.meta.dir, "fixtures/note.docx")).bytes();
  expect(await textOf(file("note.docx", word))).toBe("Hands start as **boxes**\n\n手の描き方");
  expect(await textOf(file("sjis.txt", new Uint8Array([0x8e, 0xe8])))).toBe("手");
  expect(await textOf(file("utf16.txt", new Uint8Array([0xff, 0xfe, 0x4b, 0x62])))).toBe("手");
  expect(await textOf(file("app.ts", "const a = 1;"))).toBe("const a = 1;");
});

test("says so when a text file is cut", async () => {
  expect(await textOf(file("long.txt", "a".repeat(150_000)))).toEndWith("so say so.]");
});

test("knows sound and video by their content", async () => {
  const typeOf = async (name: string) => {
    const bytes = await Bun.file(join(import.meta.dir, "fixtures", name)).bytes();
    const upload = await readUpload(file("recording", bytes));
    return upload.kind === "recording" ? upload.mime : upload.kind;
  };
  expect(await typeOf("tone.mp3")).toBe("audio/mpeg");
  expect(await typeOf("tone.m4a")).toBe("audio/m4a");
  expect(await typeOf("clip.mp4")).toBe("video/mp4");
  expect(await typeOf("tone.webm")).toBe("audio/webm");
  const large = file("talk.mp3", "ID3", new Uint8Array(14_000_000));
  expect(readUpload(large)).rejects.toThrow("talk.mp3 is larger than 14 MB");
});

test("refuses what it cannot read, by name", async () => {
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]);
  for (const bad of [
    file("empty.txt"),
    file("things.zip", zip),
    file("broken.docx", zip),
    file("app.exe", new Uint8Array([0x4d, 0x5a, 0, 0xff])),
  ])
    expect(readUpload(bad)).rejects.toThrow(bad.name);
});
