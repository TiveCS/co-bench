const latin = (bytes: Buffer, from: number, length: number) =>
  bytes.toString("latin1", from, from + length);

/** What kind of sound or video a file is, from its content. Null for anything else, or what Gemini does not take. */
export function recordingType(file: Uint8Array): string | null {
  const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const start = latin(bytes, 0, 4);
  const inside = latin(bytes, 8, 4);
  if (start.startsWith("ID3")) return "audio/mpeg";
  if (start === "fLaC") return "audio/flac";
  if (start === "OggS") return "audio/ogg";
  if (start === "RIFF" && inside === "WAVE") return "audio/wav";
  if (start === "FORM" && inside.startsWith("AIF")) return "audio/aiff";
  if (bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0) return "audio/aac";
  if (bytes[0] === 0xff && (bytes[1]! & 0xe6) === 0xe2) return "audio/mpeg";
  if (latin(bytes, 4, 4) === "ftyp") return inMp4(bytes, inside);
  if (bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) return inWebm(bytes);
  return null;
}

/** A phone saves sound and video in the same kind of file. Each track inside says which one it is. */
function inMp4(bytes: Buffer, brand: string): string | null {
  const tracks = new Set<string>();
  for (let at = bytes.indexOf("hdlr"); at > 0; at = bytes.indexOf("hdlr", at + 4))
    tracks.add(latin(bytes, at + 12, 4));
  if (tracks.has("vide"))
    return brand.startsWith("qt")
      ? "video/quicktime"
      : brand.startsWith("3g")
        ? "video/3gpp"
        : "video/mp4";
  return tracks.has("soun") ? "audio/m4a" : null;
}

function inWebm(bytes: Buffer): string | null {
  const head = latin(bytes, 0, 100_000);
  if (!head.slice(0, 100).includes("webm")) return null;
  return /V_(VP|AV1)/.test(head) ? "video/webm" : "audio/webm";
}
