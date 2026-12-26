// Command ranking: substring beats subsequence; word starts, runs and recent use score higher.
function scoreMatch(q, text) {
  q = q.toLowerCase(); const t = text.toLowerCase();
  if (!q) return 0;
  const at = t.indexOf(q);
  if (at >= 0) return 1000 - at - t.length / 100;
  let i = 0, score = 0, last = -2;
  for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) {
    score += (j === 0 || /[\s/._-]/.test(t[j - 1]) ? 10 : 1) + (j === last + 1 ? 5 : 0); last = j; i++;
  }
  return i === q.length ? score - t.length / 100 : -Infinity;
}
function rankCommands(q, list, recent = []) {
  const boost = c => { const i = recent.indexOf(c[0]); return i < 0 ? 0 : 8 - i; };
  return list.map(c => ({ c, s: scoreMatch(q, c[0]) + boost(c) })).filter(x => x.s > -Infinity).sort((a, b) => b.s - a.s).map(x => x.c);
}
if (typeof module !== "undefined") module.exports = { rankCommands };
