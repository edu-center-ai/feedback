// Text matching for Vietnamese and English. SQLite only folds ASCII, so "Điểm
// danh" never matched "điểm danh" or "diem danh"; titles are compared here instead.

// Lowercase, without accents, đ as d.
export function fold(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}

// How many of the newest posts or articles a search reads.
export const SCAN_LIMIT = 2000;

const words = (s: string): string[] => s.match(/[\p{L}\p{N}]+/gu) ?? [];

// Words that say nothing about the subject. Compared before folding: "on" is
// one, "ôn" (to review) is not.
const STOP_WORDS = new Set(
  ("a am an and are as at be but by can could do does doing for from get has have how if in into is it its me my no not of off on or our out own so the then there this that to us we what when where which who why will with would you your " +
    "ai bạn bằng bị các cái cần cho có của cũng đã đang để được gì hay khi không là làm một muốn nào này nếu như những ở ra rất sẽ theo thì tôi và vào vẫn với").split(" "),
);

const wordsOf = (text: string) => words(text.toLowerCase().normalize("NFC"));

// Search words as typed, lowercased, at most `max`. A query of only stop words falls back
// to its longest word so "how" still searches for something.
export function searchTerms(q: string, max = 6): string[] {
  const all = wordsOf(q);
  const useful = [...new Set(all.filter((w) => w.length >= 2 && !STOP_WORDS.has(w)))];
  if (useful.length) return useful.slice(0, max);
  const longest = all.sort((a, b) => b.length - a.length)[0];
  return longest ? [longest] : [];
}

// Vietnamese syllables are short, so a term matches the start of a word, never
// its middle, and one or two letters must be the whole word. Accents count only
// when both sides have them: "bang" finds "bảng", but "bằng" does not.
export function matcher(terms: string[]) {
  const starts = (word: string, term: string) => (term.length > 2 ? word.startsWith(term) : word === term);
  const wanted = terms.map((raw) => ({ raw, plain: fold(raw) }));
  return (text: string) => {
    const have = wordsOf(text).map((raw) => ({ raw, plain: fold(raw) }));
    return wanted.map((t) => have.some((w) => starts(w.plain, t.plain) && (t.raw === t.plain || w.raw === w.plain || starts(w.raw, t.raw))));
  };
}

// Titles sharing words with `q`, best first. One shared syllable is chance in
// Vietnamese ("học" is everywhere), so a longer query needs two.
export function rankTitles<T extends { title: string; voteCount: number }>(rows: T[], q: string, limit: number): (T & { shared: number })[] {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const match = matcher(terms);
  return rows
    .map((r) => ({ ...r, shared: match(r.title).filter(Boolean).length }))
    .filter((r) => r.shared >= Math.min(2, terms.length))
    .sort((a, b) => b.shared - a.shared || b.voteCount - a.voteCount)
    .slice(0, limit);
}
