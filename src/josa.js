// Korean particles that depend on how the word before them ends.

/** Whether a word, as it is read aloud, ends in a consonant. Primes and stars are left out: D′ takes the particles of D. */
export function endsInConsonant(word) {
  const last = String(word ?? '').normalize('NFKC').replace(/[^\p{L}\p{N}]+$/u, '').at(-1) ?? '', code = last.codePointAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 > 0;
  return /[LMNR013678]/i.test(last);
}
/** The word with the particle for its ending: withJosa('D', '과', '와') === 'D와'. */
export const withJosa = (word, consonant, vowel) => `${word}${endsInConsonant(word) ? consonant : vowel}`;
/** "D와 S", "D, S와 F". */
export const listed = words => words.length < 2 ? words.join('') : `${withJosa(words.slice(0, -1).join(', '), '과', '와')} ${words.at(-1)}`;
