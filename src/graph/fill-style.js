import { FILL_PALETTE } from '../models/palette.js';
export const FILL_COLORS = FILL_PALETTE;
/** Letters a region's name may have. */
export const FILL_LABEL_LENGTH = 40;

/** How wide words are, in letter heights: Hangul is as wide as it is tall. */
const ems = text => [...text].reduce((sum, letter) => sum + (letter.codePointAt(0) >= 0x1100 ? 1 : 0.7), 0);
const LINE_HEIGHT = 1.15, SMALLEST = 8;
/**
 * The lines of a region's name and their size in a circle of `radius` pixels: one line, or as many as
 * its words allow when that lets the letters be larger.
 */
export function fillLabelLines(label, radius, largest) {
  const words = label.split(/\s+/).filter(Boolean);
  const fitted = lines => { const wide = Math.max(...lines.map(ems)); return lines.length === 1 ? Math.min(radius * 1.4, radius * 2 / wide) : radius * 2 / Math.hypot(wide, lines.length * LINE_HEIGHT); };
  let best = { lines: [label], size: fitted([label]) };
  for (let count = 2; count <= Math.min(3, words.length) && best.size < largest; count++) {
    // The narrowest way to break the words into this many lines.
    const breaks = (from, left) => left === 1 ? [[words.slice(from).join(' ')]]
      : Array.from({ length: words.length - from - left + 1 }, (_, i) => breaks(from + i + 1, left - 1).map(rest => [words.slice(from, from + i + 1).join(' '), ...rest])).flat();
    for (const lines of breaks(0, count)) { const size = fitted(lines); if (size > best.size + 0.5) best = { lines, size }; }
  }
  return { lines: best.lines, size: Math.min(largest, Math.max(SMALLEST, best.size)), lineHeight: LINE_HEIGHT };
}

export function alphabetLabel(index) {
  let label = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) label = String.fromCharCode(65 + (value - 1) % 26) + label;
  return label;
}

export function nextFillLabel(fills) {
  let highest = 0;
  for (const { label } of fills) {
    if (!/^[A-Z]{1,8}$/.test(label ?? '')) continue;
    const value = [...label].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0);
    highest = Math.max(highest, value);
  }
  return alphabetLabel(highest);
}

function generatedColor(index) {
  const hue = (index * 137.507764) % 360 / 60, chroma = 0.58, low = 0.23;
  const secondary = chroma * (1 - Math.abs(hue % 2 - 1));
  const rgb = [[chroma,secondary,0],[secondary,chroma,0],[0,chroma,secondary],[0,secondary,chroma],[secondary,0,chroma],[chroma,0,secondary]][Math.floor(hue)];
  return '#' + rgb.map(value => Math.round((value + low) * 255).toString(16).padStart(2, '0')).join('');
}

/** Avoid every color currently used in this graph, including manual overrides. */
export function nextFillColor(fills) {
  const used = new Set(fills.map(fill => fill.color.toLowerCase()));
  for (const [color] of FILL_COLORS) if (!used.has(color)) return color;
  for (let index = 0; ; index++) {
    const color = generatedColor(index);
    if (!used.has(color)) return color;
  }
}
