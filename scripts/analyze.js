// Reads data/bowlmania.json and writes data/analysis.json (standings, odds,
// what everyone needs, awards). Also keeps two small files that build up over
// the season and must be committed with the data:
//   data/history.json  win odds after each finished game (for "collapse of the day")
//   data/lines.json    each game's last pre-kickoff odds (ESPN drops odds after a game ends)
//
// Usage: npm run analyze [-- inputDir]   (defaults to data/)

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { analyze } from '../lib/analyze.js';
import { computeAwards } from '../lib/awards.js';
import { writeJsonIfChanged } from './write-if-changed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(ROOT, process.argv[2] ?? 'data');
const config = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
const data = JSON.parse(await readFile(path.join(dir, 'bowlmania.json'), 'utf8'));
const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(path.join(dir, file), 'utf8'));
  } catch {
    return fallback;
  }
};

const t0 = Date.now();
const result = analyze(data, {
  playoffPicks: config.playoffPicks,
  pointsPerGame: config.pointsPerGame,
  nicknames: config.nicknames,
});

// ---- pre-game odds: remember the latest line for each game until it kicks off ----
const lines = await readJson('lines.json', {});
for (const g of result.games) {
  if (g.status !== 'scheduled' || g.teams.some((t) => !t.key || t.lineProb == null)) continue;
  lines[g.id] = Object.fromEntries(g.teams.map((t) => [t.key, t.lineProb]));
}
await writeJsonIfChanged(path.join(dir, 'lines.json'), lines);

const picksVisible = data.entries.some((e) => e.picks.length > 0);
Object.assign(result, { picksVisible, lockDate: data.lockDate, group: data.group, season: data.season });

// ---- history: one snapshot per number of finished games ----
const history = await readJson('history.json', []);
const finals = result.games.filter((g) => g.winner);
if (picksVisible && (!history.length || history.at(-1).gamesFinal !== finals.length)) {
  history.push({
    at: result.dataFetchedAt,
    gamesFinal: finals.length,
    entries: Object.fromEntries(result.entries.map((e) => [e.id, { points: e.points, winProb: e.winProb, rank: e.rank }])),
  });
  await writeJsonIfChanged(path.join(dir, 'history.json'), history);
}

result.awards = picksVisible ? computeAwards(result, { history, pregame: lines }) : { hallOfShame: [], braggingRights: [], stats: {} };
// The site only needs the win-odds part of history.
result.history = history.map((h) => ({ at: h.at, gamesFinal: h.gamesFinal, winProb: Object.fromEntries(Object.entries(h.entries).map(([id, v]) => [id, v.winProb])) }));
const wrote = await writeJsonIfChanged(path.join(dir, 'analysis.json'), result);
if (!picksVisible) console.log('Picks are hidden until the contest locks; wrote a pre-lock analysis.');

console.log(`${wrote ? 'Wrote' : 'No changes to'} analysis.json (${result.method}, ${result.outcomesConsidered.toLocaleString()} outcomes, ${result.gamesRemaining} games left) in ${Date.now() - t0} ms`);
for (const e of [...result.entries].sort((a, b) => b.winProb - a.winProb)) {
  console.log(
    `  ${(e.winProb * 100).toFixed(1).padStart(5)}%  ${e.displayName.padEnd(18)} ${String(e.points).padStart(3)} pts  max ${e.maxPoints}  proj. finish ${e.expectedRank.toFixed(1)}  ${e.status}`
  );
}
const { hallOfShame, braggingRights } = result.awards;
if (hallOfShame.length + braggingRights.length) console.log(`Awards: ${hallOfShame.length} shame, ${braggingRights.length} bragging rights`);
for (const w of result.warnings) console.warn(`Warning: ${w}`);
