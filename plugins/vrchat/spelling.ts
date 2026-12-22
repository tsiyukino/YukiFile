/**
 * Whether a file's name says an avatar's name.
 *
 * Names inside packages run together: `PaperLantern_MoonlitParlor_Toffee_v1.2`,
 * `しなの用`, `ForMirelle`. Looking for one string inside another finds `Sio` in
 * `Version`, and splitting at spaces finds nothing, so a name is cut where a
 * reader would cut it -- at punctuation, at a capital, between letters and
 * digits, where the script changes -- and an avatar is named only by whole
 * pieces.
 *
 * Japanese writes `桔梗用` with no gap, so a name in those scripts is looked for
 * inside the text and held to what stands on either side of it instead.
 */

const PIECES =
  /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{Script=Han}+|[\p{Script=Hiragana}ー]+|[\p{Script=Katakana}ー]+|\p{N}+|\p{L}+/gu;

const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** What may follow a one-character name for it to be the name: 用, 対応, 専用. */
const AFTER_ONE_KANJI = /^(?:$|[^\p{Script=Han}]|用|対|専)/u;

/** Forms of address, which do not make a name a different one. */
const ADDRESS = /^(?:ちゃん|くん|さん)/;

/** One spelling for the full-width and half-width forms of the same text. */
function plain(text: string): string {
  return text.normalize("NFKC");
}

/** A name reduced to what two spellings of it share. */
export function squeezed(name: string): string {
  return plain(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}ー]+/gu, "");
}

/** The pieces a reader would see in a name, lowercase. */
export function piecesOf(text: string): string[] {
  return (plain(text).match(PIECES) ?? []).map((piece) => piece.toLowerCase());
}

/** Whether consecutive pieces of the text, put together, are the name. */
function saysInPieces(pieces: readonly string[], name: string): boolean {
  for (let from = 0; from < pieces.length; from += 1) {
    let joined = "";
    for (let to = from; to < pieces.length && joined.length < name.length; to += 1) joined += pieces[to];
    if (joined === name) return true;
  }
  return false;
}

/** The script a character is written in, as far as a name's edge goes. */
function scriptOf(character: string | undefined): string {
  if (character === undefined) return "";
  if (/[\p{Script=Katakana}ー]/u.test(character)) return "katakana";
  if (/\p{Script=Hiragana}/u.test(character)) return "hiragana";
  if (/\p{Script=Han}/u.test(character)) return "han";
  if (/\p{L}/u.test(character)) return "letters";
  return "";
}

/** Whether a Japanese name stands in the text as a name rather than inside another word. */
function saysInJapanese(text: string, name: string): boolean {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    const before = scriptOf(text[at - 1]);
    const rest = text.slice(at + name.length);
    const first = scriptOf(name[0]);
    const last = scriptOf(name[name.length - 1]);
    if ([...name].length === 1) {
      if (before !== "han" && AFTER_ONE_KANJI.test(rest)) return true;
    } else if (last === "han") {
      // Two kanji and up are distinctive enough to stand against another.
      return true;
    } else if (before !== first && (scriptOf(rest[0]) !== last || ADDRESS.test(rest))) {
      return true;
    }
  }
  return false;
}

/** A text prepared once, to be asked about many names. */
export interface Readable {
  readonly pieces: readonly string[];
  readonly text: string;
}

export function readable(text: string): Readable {
  return { pieces: piecesOf(text), text: plain(text).toLowerCase() };
}

/** What separates the words of a name written in several: `イサナイ・ヌク`. */
const BETWEEN = /[\s・_-]+/gu;

/** Whether the text says the name, by any one spelling of it. */
export function says(text: Readable, spelling: string): boolean {
  const name = squeezed(spelling);
  if (name === "") return false;
  if (!JAPANESE.test(name)) return saysInPieces(text.pieces, name);
  // Only a name written in several words is looked for across the gaps:
  // `シオ・マヌカ` is two names, and closing it up would hide both.
  const several = plain(spelling).trim().search(BETWEEN) !== -1;
  return saysInJapanese(several ? text.text.replace(BETWEEN, "") : text.text, name);
}
