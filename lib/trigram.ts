// JS port of pg_trgm similarity / word_similarity (used by demo mode; Postgres does the real work in Supabase mode).
function trigramsOfWord(word: string): Set<string> {
  const padded = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  return out;
}
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) for (const t of trigramsOfWord(w)) out.add(t);
  return out;
}
export function similarity(a: string, b: string): number {
  const ta = trigrams(a), tb = trigrams(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}
/** Max similarity between the query and any contiguous run of words in the text (close to pg_trgm word_similarity). */
export function wordSimilarity(query: string, text: string): number {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tq = trigrams(query);
  if (!tq.size || !words.length) return 0;
  let best = 0;
  for (let i = 0; i < words.length; i++) {
    for (let j = i; j < Math.min(words.length, i + 4); j++) {
      const tw = trigrams(words.slice(i, j + 1).join(" "));
      let shared = 0;
      for (const t of tq) if (tw.has(t)) shared++;
      best = Math.max(best, shared / tq.size);
    }
  }
  return best;
}
