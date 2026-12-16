// Draws a line of text as outlines, so the SVG needs no font. Plain Node, no dependencies.
// font: 'J' Jersey 10 Regular, 'R' Rubik Regular, 'M' Rubik Medium. x, y: top left of the text box in design-notes.md.
// shortcut: printable ASCII only and no kerning (under 1 px off here), use a real font library if names need accents.
import { readFileSync } from 'node:fs';

const { fonts } = JSON.parse(readFileSync(new URL('./glyphs.json', import.meta.url), 'utf8'));
const glyph = (font, c) => {
  const g = fonts[font].glyphs[c];
  if (!g) throw new Error(`No outline for "${c}"`);
  return g;
};

export const textWidth = (s, font, size) => ([...s].reduce((w, c) => w + glyph(font, c)[0], 0) * size) / 1000;

export function text(s, x, y, font, size, fill, lineHeight = (fonts[font].lineHeight * size) / 1000) {
  const { ascent, lineHeight: natural } = fonts[font];
  const baseline = y + (lineHeight - (natural * size) / 1000) / 2 + (ascent * size) / 1000;
  let at = 0, out = '';
  for (const c of s) {
    const [advance, d] = glyph(font, c);
    if (d) out += `<path transform="translate(${at})" d="${d}"/>`;
    at += advance;
  }
  return `<g fill="${fill}" transform="translate(${x} ${+baseline.toFixed(2)}) scale(${size / 1000})">${out}</g>`;
}
