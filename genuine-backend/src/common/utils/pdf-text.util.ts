/**
 * Text measuring for our generated PDFs (standard Times-Roman font, house style 12pt / 1.5).
 * Wrapping by real glyph widths instead of a character-count guess keeps every word inside its
 * table cell: no text running into the next column and no needless mid-word breaks.
 */

// Adobe Times-Roman AFM advance widths (1/1000 em) for printable ASCII 32..126.
// prettier-ignore
const TIMES_ROMAN_WIDTHS = [
  250, 333, 408, 500, 500, 833, 778, 333, 333, 333, 500, 564, 250, 333, 250, 278, // space..'/'
  500, 500, 500, 500, 500, 500, 500, 500, 500, 500, // 0-9
  278, 278, 564, 564, 564, 444, 921, // : ; < = > ? @
  722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556,
  611, 722, 722, 944, 722, 722, 611, // A-Z
  333, 278, 333, 469, 500, 333, // [ \ ] ^ _ `
  444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389,
  278, 500, 500, 722, 500, 500, 444, // a-z
  480, 200, 480, 541, // { | } ~
];
export const TIMES_ROMAN_GLYPH_COUNT = TIMES_ROMAN_WIDTHS.length;

export function textWidth(text: string, fontSize: number) {
  let units = 0;
  for (const char of text) {
    const code = char.charCodeAt(0);
    units += code >= 32 && code <= 126 ? TIMES_ROMAN_WIDTHS[code - 32] : 500;
  }
  return (units * fontSize) / 1000;
}

/** Break text into lines no wider than `maxWidth` points; over-long words are split by width. */
export function wrapByWidth(text: string, maxWidth: number, fontSize: number): string[] {
  const width = Math.max(maxWidth, fontSize);
  const lines: string[] = [];
  let line = '';
  const push = (piece: string) => {
    const candidate = line ? `${line} ${piece}` : piece;
    if (line && textWidth(candidate, fontSize) > width) {
      lines.push(line);
      line = piece;
    } else line = candidate;
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (textWidth(word, fontSize) <= width) {
      push(word);
      continue;
    }
    let chunk = '';
    for (const char of word) {
      if (chunk && textWidth(chunk + char, fontSize) > width) {
        push(chunk);
        chunk = char;
      } else chunk += char;
    }
    if (chunk) push(chunk);
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}
