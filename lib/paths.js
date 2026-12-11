// Compress a list of winning outcomes into readable scenarios.
// Each outcome is an array of winning slot indexes (0/1), one per remaining game.
// Outcomes that differ in only one game are merged into "either team" (*),
// repeatedly, the first step of the Quine-McCluskey method.

export function compressScenarios(leaves) {
  if (leaves.length === 0) return [];
  let terms = dedupe(leaves.map((l) => l.v.slice()));
  const n = terms[0].length;
  for (;;) {
    const used = new Set();
    const merged = [];
    for (let pos = 0; pos < n; pos++) {
      const buckets = new Map();
      terms.forEach((t, i) => {
        if (t[pos] === '*') return;
        const key = t.map((x, j) => (j === pos ? '_' : x)).join('');
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(i);
      });
      for (const idxs of buckets.values()) {
        if (idxs.length < 2) continue; // need both a 0 and a 1 at `pos`
        const t = terms[idxs[0]].slice();
        t[pos] = '*';
        merged.push(t);
        idxs.forEach((i) => used.add(i));
      }
    }
    if (merged.length === 0) break;
    terms = dedupe([...merged, ...terms.filter((_, i) => !used.has(i))]);
  }
  return terms.map((pattern) => {
    const covered = leaves.filter((l) => pattern.every((x, i) => x === '*' || x === l.v[i]));
    return { pattern, prob: covered.reduce((s, l) => s + l.prob * l.share, 0) };
  });
}

/** Games that go the same way in every winning outcome. */
export function mustHaves(leaves) {
  if (leaves.length === 0) return [];
  return leaves[0].v.map((x, i) => (leaves.every((l) => l.v[i] === x) ? x : '*'));
}

function dedupe(terms) {
  const seen = new Map();
  for (const t of terms) seen.set(t.join(''), t);
  return [...seen.values()];
}
