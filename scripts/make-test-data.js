// Makes fake-but-realistic data for testing before picks unlock:
// takes the real games from data/bowlmania.json, invents family entries with
// picks (weighted by how the public picked), and plays the first N games.
//
// Usage: npm run test-data -- [finalGames=30] [entries=8]
//        npm run analyze -- data/test

import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { lineWinProb } from '../lib/probability.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const finalCount = Number(process.argv[2] ?? 30);
const entryCount = Number(process.argv[3] ?? 8);
const real = JSON.parse(await readFile(path.join(ROOT, 'data/bowlmania.json'), 'utf8'));

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const NAMES = ['Grandpa Steve', 'Aunt Linda', 'Uncle Mike', 'Cousin Jess', 'Todd', 'Daniel', 'Mom', 'Nana', 'Big Ben', 'Little Ben', 'Sarah', 'Coach Ray'];

const data = structuredClone(real);
const entries = Array.from({ length: entryCount }, (_, i) => ({
  id: `test-${i}`,
  name: NAMES[i % NAMES.length],
  member: NAMES[i % NAMES.length],
  scoringFormat: 'standard',
  points: null,
  maxPoints: null,
  rank: null,
  tiebreak: 40 + Math.round(rand() * 30),
  picks: [],
}));

// Picks: favor the team the public favored, with some chaos.
for (const g of data.games) {
  const pct = g.teams[0].pickPct?.standard ?? 0.5;
  for (const e of entries) {
    const s = rand() < pct * 0.8 + 0.1 ? 0 : 1;
    e.picks.push({ gameId: g.id, outcomeId: g.teams[s].outcomeId, confidence: null, result: null });
  }
}

// Play the first N games using the betting odds (playoff slots stay placeholders,
// the model resolves them from earlier results).
data.games.slice(0, finalCount).forEach((g) => {
  const p0 = lineWinProb(g.teams[0], g.teams[1]) ?? 0.5;
  const s = rand() < p0 ? 0 : 1;
  g.winnerOutcomeId = g.teams[s].outcomeId;
  g.status = 'final';
  g.teams[s].score = 24 + Math.round(rand() * 20);
  g.teams[1 - s].score = g.teams[s].score - 1 - Math.round(rand() * 17);
});

data.entries = entries;
data.picksVisible = true;
data.group = { id: 'test', name: 'Test Family', size: entryCount };
// Pretend we fetched a few hours after the last game played.
const lastPlayed = data.games[finalCount - 1];
data.fetchedAt = lastPlayed ? new Date(Date.parse(lastPlayed.date) + 4 * 3600e3).toISOString() : data.fetchedAt;

// Start fresh at 0 games; otherwise keep history.json/lines.json so a season can be replayed step by step.
const dir = path.join(ROOT, 'data/test');
if (finalCount === 0) await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, 'bowlmania.json'), JSON.stringify(data, null, 2));
console.log(`Wrote data/test/bowlmania.json: ${entryCount} fake entries, ${finalCount} games played.`);
