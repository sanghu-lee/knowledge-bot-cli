// In-memory keyword index + deterministic search.
//
// No embeddings, no vector DB — just tokenization, keyword matching, and a
// simple, fully deterministic score. Identical records + question always yield
// identical ordering. Ties break by sourcePath, then sessionId, then the
// record's original index in the input array.
//
// A NormalizedRecord is { source, sessionId, role, text, sourcePath }.

const DEFAULT_TOP_N = 5;

// Lowercase, then split on anything that is not a letter, digit, or CJK char.
// Keeping CJK code points lets Korean/Chinese/Japanese words tokenize instead
// of being stripped to nothing.
function tokenize(text) {
  if (typeof text !== 'string') return [];
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

// True if a token contains a CJK code point. CJK text is agglutinative and
// written without spaces between stem and particle/ending, so exact-token
// matching misses obvious hits (query "구현" vs token "구현했지").
const CJK = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;
function isCjk(token) {
  return CJK.test(token);
}

// Does a query term match a record token?
//   - ASCII terms must match exactly (preserves deterministic keyword scoring;
//     avoids "do" spuriously matching "docker").
//   - CJK terms (length >= 2) also match by shared prefix in either direction,
//     so "구현" matches "구현했지" and "인증을" matches "인증".
function termMatches(queryTerm, token) {
  if (queryTerm === token) return true;
  if (queryTerm.length >= 2 && isCjk(queryTerm) && isCjk(token)) {
    return token.startsWith(queryTerm) || queryTerm.startsWith(token);
  }
  return false;
}

/**
 * Search normalized records for the ones most relevant to a question.
 *
 * @param {Array<{source,sessionId,role,text,sourcePath}>} records
 * @param {string} question
 * @param {number} [topN=5]
 * @returns {Array<{record, score, matchedTerms}>} top-N, score descending,
 *   ties broken by sourcePath, then sessionId, then original index.
 */
export function search(records, question, topN = DEFAULT_TOP_N) {
  if (!Array.isArray(records)) return [];
  if (typeof question !== 'string' || question.trim() === '') return [];

  const queryTerms = [...new Set(tokenize(question))];
  if (queryTerms.length === 0) return [];

  // Build the in-memory index: one entry per record that actually has text.
  // Records with no text are excluded from the index entirely.
  const index = [];
  records.forEach((record, originalIndex) => {
    const tokens = tokenize(record && record.text);
    if (tokens.length === 0) return;
    const counts = new Map();
    for (const token of tokens) {
      counts.set(token, (counts.get(token) || 0) + 1);
    }
    index.push({ record, originalIndex, counts });
  });

  // Score each indexed record against the query.
  const scored = [];
  for (const entry of index) {
    const matchedTerms = [];
    let score = 0;
    for (const term of queryTerms) {
      // Count hits: exact matches are an O(1) Map lookup; CJK terms also sum
      // any prefix-related tokens (handles particles/endings without a stemmer).
      let hits = entry.counts.get(term) || 0;
      // Report the shared stem (shorter of query term / record token) as the
      // matched term, so an agglutinated query "인증을" surfaces as "인증".
      let matchedTerm = hits > 0 ? term : null;
      if (term.length >= 2 && isCjk(term)) {
        for (const [token, count] of entry.counts) {
          if (token !== term && termMatches(term, token)) {
            hits += count;
            const stem = token.length < term.length ? token : term;
            if (matchedTerm === null || stem.length < matchedTerm.length) matchedTerm = stem;
          }
        }
      }
      if (hits > 0) {
        matchedTerms.push(matchedTerm);
        // Distinct-term coverage dominates; raw frequency is a minor tiebreaker
        // so a record matching more query terms always outranks one matching
        // fewer, regardless of repetition.
        score += 1 + hits / 1000;
      }
    }
    if (matchedTerms.length === 0) continue;
    scored.push({ entry, score, matchedTerms });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aPath = a.entry.record.sourcePath ?? '';
    const bPath = b.entry.record.sourcePath ?? '';
    if (aPath !== bPath) return aPath < bPath ? -1 : 1;
    const aSession = a.entry.record.sessionId ?? '';
    const bSession = b.entry.record.sessionId ?? '';
    if (aSession !== bSession) return aSession < bSession ? -1 : 1;
    return a.entry.originalIndex - b.entry.originalIndex;
  });

  return scored.slice(0, topN).map((s) => ({
    record: s.entry.record,
    score: s.score,
    matchedTerms: s.matchedTerms,
  }));
}

export default search;
