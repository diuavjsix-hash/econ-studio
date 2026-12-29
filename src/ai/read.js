// The text an assistant answers with, as a description to draw from. The text is untrusted: whatever
// is around the JSON is dropped, and nothing in it is run.
import { ImportError } from '../import.js';

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const MAX_SHAPES = 200;
const MAX_TEXT = 1_000_000;

/** Where the JSON may be: the outermost {...} of each code block, the last one first, and then of the whole text. */
function jsonParts(text) {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(match => match[1]).reverse();
  return [...blocks, text].map(part => { const start = part.indexOf('{'), end = part.lastIndexOf('}'); return start >= 0 && end > start ? part.slice(start, end + 1) : null; }).filter(Boolean);
}
/** Rewrites what stands outside quotes; `change(json, i)` gives [text, next index] or null to keep the character. */
function outsideQuotes(json, change) {
  let result = '', quoted = false;
  for (let i = 0; i < json.length;) {
    if (quoted && json[i] === '\\') { result += json.slice(i, i + 2); i += 2; continue; }
    const other = quoted || json[i] === '"' ? null : change(json, i);
    if (other) { result += other[0]; i = other[1]; continue; }
    if (json[i] === '"') quoted = !quoted;
    result += json[i++];
  }
  return result;
}
const after = (index, length, json) => index < 0 ? json.length : index + length;
/** Slips that chat windows and assistants make: curly quotes, comments and a comma before a closing bracket. */
function repaired(json) {
  const plain = outsideQuotes(json.replace(/[“”„]/g, '"'), (text, i) => text.startsWith('//', i) ? ['', after(text.indexOf('\n', i), 0, text)]
    : text.startsWith('/*', i) ? ['', after(text.indexOf('*/', i), 2, text)] : null);
  return outsideQuotes(plain, (text, i) => text[i] === ',' && /^,\s*[}\]]/.test(text.slice(i, i + 200)) ? ['', i + 1] : null);
}

/** The JSON object in the text. Throws ImportError with a message for the user. */
export function readJson(text) {
  const parts = typeof text === 'string' && text.length <= MAX_TEXT ? jsonParts(text) : [];
  if (!parts.length) throw new ImportError('그림 내용이 없습니다. AI의 답을 그대로 붙여 넣어 주세요.');
  for (const part of parts) for (const read of [part => part, repaired]) {
    try { const value = JSON.parse(read(part)); if (isObject(value)) return value; } catch { /* The next reading may succeed. */ }
  }
  throw new ImportError('답이 중간에 잘렸거나 형식이 맞지 않습니다. AI의 답 전체를 복사해 주세요.');
}

/** Small letters and digits that Unicode has below and above the line. */
const BELOW = Object.fromEntries([...'0123456789aehijklmnoprstuvx'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'][i]]));
const ABOVE = Object.fromEntries([...'0123456789ABDEGHIJKLMNOPRTUVWabcdefghijklmnoprstuvwxyzCFSXYZ'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᶜᶠˢˣʸᶻ'][i]]));
const small = (letters, table) => [...letters].every(c => Object.hasOwn(table, c)) ? [...letters].map(c => table[c]).join('') : null;
const HANGUL = /^\p{Script=Hangul}/u;
/** $ signs around a formula, as in LaTeX. Those of money stay: R$, $/€, ($25,000, $35,000). */
const FORMULA = /(?<![\p{Script=Latin}\p{Script=Greek}\p{N}$])\$(?![\s)\]/.,])([^$]*[^\s({\[/,=+−–-])\$(?![\p{Script=Latin}\p{Script=Greek}\p{N}$])/gu;
/**
 * A name as the sheet shows it: Q_1 and Q_{1} become Q₁, x^A becomes xᴬ, Q^* becomes Q*, and $ signs around a
 * formula go. A subscript that has no small letters below the line stays as it is typed in the app, P_C: above
 * the line it would read as a superscript, which many books use for something else (P_C¹). Korean is written on.
 */
export function plainName(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(FORMULA, '$1').replace(/\^\{?([*′'])\}?/g, '$1').replace(/'/g, '′')
    .replace(/_(?:\{([^{}]+)\}|([\p{L}\d]+))/gu, (whole, group, run) => small(group ?? run, BELOW) ?? (HANGUL.test(group ?? run) ? '' : '_') + (group ?? run))
    .replace(/\^(?:\{([^{}]+)\}|(\d+|\p{L}))/gu, (whole, group, one) => small(group ?? one, ABOVE) ?? group ?? one)
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}
