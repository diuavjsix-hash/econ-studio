// The one source of default drawing colors. Documents store the resolved hex value,
// so changing this palette affects new objects only. UI chrome colors live in
// src/ui/tokens.css; drawing colors live here because they are saved in JSON.
// Each ink keeps at least 3:1 contrast on the white sheet (WCAG 1.4.11).

export const INK = Object.freeze({
  black: '#16181d',
  blue: '#1259e0',
  red: '#d02f2f',
  green: '#13803c',
  orange: '#c96a00',
  plum: '#7445a8',
  teal: '#17808a',
  gray: '#858c99',
});

/** A new line, curve or text is black, like a textbook figure, until a color is chosen; the next one then takes that color. */
export const DEFAULT_STROKE = INK.black;
/** Sums use a separate cycle so a sum rarely shares its sources' color. */
export const SUM_CYCLE = Object.freeze([INK.orange, INK.plum, INK.teal, INK.red]);

/** Region fills; the names are the accessible labels of the swatches. */
export const FILL_PALETTE = Object.freeze([
  [INK.blue, '파랑'], [INK.red, '빨강'], [INK.green, '초록'],
  [INK.orange, '주황'], [INK.plum, '보라'], [INK.teal, '청록'],
].map(entry => Object.freeze(entry)));

/** Colors offered for a selected shape, set or multi-selection; the names label the swatches. */
export const STROKE_PALETTE = Object.freeze([
  [INK.black, '검정'], [INK.blue, '파랑'], [INK.red, '빨강'], [INK.green, '초록'], [INK.orange, '주황'], [INK.gray, '회색'],
].map(entry => Object.freeze(entry)));

/** Defaults by object role; new object kinds add a role here instead of a literal. */
export const ROLE_COLORS = Object.freeze({
  point: INK.black,
  ruler: INK.gray,
  group: INK.gray,
  // Fallback for a free curve without a stored color.
  sketch: INK.teal,
  // Family colors describe the families; a new curve takes the color in use instead.
  descending: INK.blue,
  ascending: INK.red,
  ppc: INK.green,
  hyperbola: INK.teal,
  cobbDouglas: INK.plum,
  substitutes: INK.green,
  complements: INK.orange,
  quasilinear: INK.teal,
});

export const sumColor = index => SUM_CYCLE[((index % SUM_CYCLE.length) + SUM_CYCLE.length) % SUM_CYCLE.length];
