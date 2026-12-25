/**
 * Bytes as the text somebody wrote.
 *
 * A shop's readme is often in whatever its writer's Windows was set to, which
 * for this kind of library is Shift_JIS as often as not, and nothing in the
 * file says so. Each likely encoding is tried; those the bytes cannot be are
 * out, and among the rest the one that reads most like writing wins.
 */

export interface Text {
  readonly text: string;
  readonly encoding: string;
}

/** Tried in this order; an earlier one wins a tie. */
const LIKELY = ["utf-8", "shift_jis", "gb18030", "euc-kr"] as const;

/** How much a text reads like writing, a point or so for each character that would be there on purpose. */
export function reads(text: string): number {
  let points = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) continue;
    // Kana and the marks that go with it: nothing else decodes to a run of it.
    if (code >= 0x3000 && code <= 0x30ff) points += 2;
    else if (code >= 0x4e00 && code <= 0x9fff) points += 1;
    else if (code >= 0xac00 && code <= 0xd7a3) points += 1;
    // Half-width kana is what Chinese read as Shift_JIS turns into, and
    // rare ideographs what Japanese read as GB18030 does.
    else if (code >= 0xff61 && code <= 0xff9f) points -= 3;
    else if ((code >= 0xe000 && code <= 0xf8ff) || code === 0xfffd) points -= 5;
    else if (code >= 0x3400 && code <= 0x4dbf) points -= 2;
  }
  return points;
}

function decoded(bytes: Uint8Array, encoding: string): string | undefined {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Cut the last few bytes until the rest decodes: a cut file ends in half a character. */
function trimmed(bytes: Uint8Array, encoding: string, cut: boolean): string | undefined {
  for (let short = 0; short <= (cut ? 3 : 0); short += 1) {
    const text = decoded(bytes.subarray(0, bytes.length - short), encoding);
    if (text !== undefined) return text;
  }
  return undefined;
}

/** `cut` says there was more of the file than this. */
export function textOf(bytes: Uint8Array, cut = false): Text {
  const [a, b, c] = bytes;
  if (a === 0xff && b === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes), encoding: "utf-16le" };
  if (a === 0xfe && b === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes), encoding: "utf-16be" };
  const unicode = trimmed(bytes, "utf-8", cut);
  if (unicode !== undefined || (a === 0xef && b === 0xbb && c === 0xbf)) {
    return { text: unicode ?? new TextDecoder().decode(bytes), encoding: "utf-8" };
  }
  let best: (Text & { readonly points: number }) | undefined;
  for (const encoding of LIKELY) {
    const text = trimmed(bytes, encoding, cut);
    if (text === undefined) continue;
    const points = reads(text);
    if (!best || points > best.points) best = { text, encoding, points };
  }
  return best ? { text: best.text, encoding: best.encoding } : { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
}

/** Read up to `most` bytes from a URL. A log can be gigabytes, and the screen shows a page. */
export async function readSome(url: string, most: number): Promise<{ readonly bytes: Uint8Array; readonly cut: boolean }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const reader = response.body?.getReader();
  if (!reader) {
    const all = new Uint8Array(await response.arrayBuffer());
    return { bytes: all.subarray(0, most), cut: all.length > most };
  }
  const parts: Uint8Array[] = [];
  let held = 0;
  while (held <= most) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    held += value.length;
  }
  void reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(held);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return { bytes: bytes.subarray(0, most), cut: held > most };
}
