import { expect, test } from "bun:test";
import { assertPublic, decode, extract } from "../server/reader.ts";
import { transcript, videosFrom } from "../server/youtube.ts";

test("keeps the article and drops the menu", () => {
  const paragraph =
    "<p>Draw a flat box for the palm, then add four short boxes for the fingers, and check the proportions against your own hand.</p>";
  const html = `<html><head><title>Hands</title><meta property="og:image" content="/hand.png"></head><body><nav><a href="/x">Buy brushes</a></nav><article><h2>Palm</h2>${paragraph.repeat(6)}<p>See <a href="/fingers">fingers</a> next, which explains the joints and how far each one bends.</p></article></body></html>`;
  const { text, image } = extract(html, new URL("https://example.com/lessons/hands"));
  expect(text).toContain("## Palm");
  expect(text).toContain("[fingers](https://example.com/fingers)");
  expect(text).not.toContain("Buy brushes");
  expect(image).toBe("https://example.com/hand.png");
});

test("reads older Japanese pages", () => {
  const shiftJis = Uint8Array.from([0x93, 0xfa, 0x96, 0x7b]); // 日本
  expect(decode(shiftJis, "text/html; charset=Shift_JIS")).toBe("日本");
  const meta = new TextEncoder().encode('<meta charset="shift_jis">');
  expect(decode(Uint8Array.from([...meta, ...shiftJis]), "text/html")).toEndWith("日本");
});

test("subtitles lose their repeats and keep time marks", () => {
  const vtt =
    "WEBVTT\nKind: captions\n\n00:00:01.000 --> 00:00:03.000\nStart with<00:00:02.000><c> a box</c>\n\n00:00:03.000 --> 00:00:05.000\nStart with a box\nfor the palm\n\n00:02:10.000 --> 00:02:12.000\nAdd fingers";
  expect(transcript(vtt)).toBe("[0:01] Start with a box for the palm \n\n[2:10] Add fingers");
});

test.each([
  "http://127.0.0.1:4747/",
  "http://localhost/",
  "http://192.168.1.1/",
  "http://[::1]/",
  "http://[::ffff:127.0.0.1]/",
  "file:///etc/passwd",
])("refuses %s", async (url) => {
  await expect(assertPublic(new URL(url))).rejects.toThrow();
});

test("allows a public address", async () => {
  await assertPublic(new URL("https://93.184.216.34/"));
});

test("a YouTube search keeps videos, and leaves out channels", () => {
  const entries = [
    {
      id: "vUSWfeY7xAs",
      title: "Hands",
      channel: "A teacher",
      duration: 600,
      view_count: 9,
      description: "Short",
    },
    { id: "UCnzCSbvTWDvty7Hr9Ind4ow", title: "A channel" },
    { id: "cZl_fey61xw", title: "Long", duration: 3725 },
  ];
  expect(videosFrom(JSON.stringify({ entries }))).toEqual([
    {
      url: "https://www.youtube.com/watch?v=vUSWfeY7xAs",
      title: "Hands",
      channel: "A teacher",
      length: "10:00",
      views: 9,
      about: "Short",
    },
    {
      url: "https://www.youtube.com/watch?v=cZl_fey61xw",
      title: "Long",
      channel: null,
      length: "1:02:05",
      views: null,
      about: null,
    },
  ]);
});
