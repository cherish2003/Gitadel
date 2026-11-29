/** Subsequence fuzzy score for file paths; higher is better, -1 when the query does not match. */
export function fuzzyScore(query: string, text: string): number {
  const base = text.lastIndexOf('/') + 1;
  // contiguous matches win, especially inside the file name
  const sub = text.lastIndexOf(query);
  if (sub >= 0) return 100 + query.length * 4 + (sub >= base ? 40 : 0) + (sub === base ? 20 : 0) - text.length * 0.02;
  let qi = 0;
  let score = 0;
  let run = 0;
  for (let i = 0; i < text.length && qi < query.length; i++) {
    if (text.charCodeAt(i) === query.charCodeAt(qi)) {
      run++;
      const boundary = i === base || text[i - 1] === '/' || text[i - 1] === '.' || text[i - 1] === '_' || text[i - 1] === '-';
      score += 1 + run * 2 + (i >= base ? 3 : 0) + (boundary ? 4 : 0);
      qi++;
    } else run = 0;
  }
  if (qi < query.length) return -1;
  return score - text.length * 0.02;
}
