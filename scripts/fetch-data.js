// Pulls the Bowl Mania contest, your group's entries and picks, and live
// results and lines, then writes one clean file: data/bowlmania.json.
// Raw ESPN responses go to data/raw/ for debugging (gitignored).
//
// Usage: npm run fetch
// Overrides: GROUP_ID=... MAX_ENTRIES=5 npm run fetch

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fetchChallenge, fetchGroup, fetchEntry, fetchScoreboard, mapLimit } from './espn.js';
import { writeJsonIfChanged } from './write-if-changed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
const groupId = process.env.GROUP_ID || config.groupId;
const maxEntries = Number(process.env.MAX_ENTRIES) || Infinity;
const { challengeKey, season } = config;

if (!groupId || groupId.startsWith('REPLACE')) {
  console.error('Set "groupId" in config.json (the UUID in your group page URL), or pass GROUP_ID=...');
  process.exit(1);
}

// Gambit scoring format IDs. These are inferred from pick percentages, not documented by ESPN:
// format 3 players heavily pick big underdogs (so it's Spread), format 1 has the most players.
const SCORING_FORMATS = { 1: 'standard', 2: 'confidence', 3: 'spread' };

const mapping = (obj, type) => obj?.mappings?.find((m) => m.type === type)?.value ?? null;
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// ---------- fetch ----------
console.log(`Fetching ${challengeKey}, group ${groupId}...`);
const [challenge, group, scoreboard] = await Promise.all([
  fetchChallenge(challengeKey),
  fetchGroup(challengeKey, groupId),
  fetchScoreboard(season),
]);

const groupEntries = (group.entries ?? []).slice(0, maxEntries);
if (group.size > (group.entries ?? []).length && maxEntries === Infinity) {
  console.warn(`Warning: group has ${group.size} entries but ESPN returned ${group.entries.length}.`);
}
const rawEntries = await mapLimit(groupEntries, 4, (e) => fetchEntry(challengeKey, e.id));

// ---------- normalize games ----------
const eventsById = new Map(scoreboard.events.map((e) => [e.id, e]));

function normalizeGame(prop) {
  const eventId = mapping(prop, 'EVENT_ID');
  const event = eventsById.get(eventId);
  const comp = event?.competitions?.[0];
  const odds = comp?.odds?.[0];

  const teams = prop.possibleOutcomes
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((o) => {
      // Unplayed CFP slots ("Rose Bowl Winner", "IOWA/TEN") use negative placeholder IDs.
      const rawTeamId = mapping(o, 'COMPETITOR_ID');
      const teamId = rawTeamId && Number(rawTeamId) > 0 ? rawTeamId : null;
      const homeAway = (o.subType || '').toLowerCase() || null; // "home" | "away"
      // Prefer matching on team ID; fall back to home/away for placeholder CFP slots.
      const competitor =
        comp?.competitors?.find((c) => teamId && c.team?.id === teamId) ??
        comp?.competitors?.find((c) => c.homeAway === homeAway);
      const side = competitor?.homeAway ?? homeAway;
      const mlFromScoreboard = odds?.moneyline?.[side]?.close?.odds;
      return {
        outcomeId: o.id,
        teamId: teamId ?? (Number(competitor?.team?.id) > 0 ? competitor.team.id : null),
        abbrev: o.abbrev || competitor?.team?.abbreviation || null,
        name: o.description || o.name,
        shortName: o.name,
        record: o.additionalInfo || null,
        homeAway: side,
        logo: mapping(o, 'IMAGE_PRIMARY'),
        color: mapping(o, 'COLOR_PRIMARY'),
        isPlaceholder: !teamId, // e.g. "Rose Bowl Winner" before the CFP quarterfinal is played
        score: num(competitor?.score),
        moneyline: num(mlFromScoreboard) ?? num(mapping(o, 'BETTING_LINE')),
        // Spread from this team's point of view (negative = favored).
        spread:
          odds?.spread == null || !side
            ? null
            : side === 'home'
              ? odds.spread
              : -odds.spread,
        pickPct: Object.fromEntries(
          (o.choiceCounters ?? []).map((c) => [SCORING_FORMATS[c.scoringFormatId] ?? c.scoringFormatId, round(c.percentage, 4)])
        ),
      };
    });

  const statusState = event?.status?.type?.state; // pre | in | post
  const correct = prop.correctOutcomes ?? [];
  const winnerFromScoreboard = comp?.competitors?.find((c) => c.winner);
  const winnerOutcomeId =
    correct[0] ??
    (winnerFromScoreboard ? teams.find((t) => t.teamId === winnerFromScoreboard.team.id)?.outcomeId : null) ??
    null;

  return {
    id: prop.id,
    eventId,
    bowl: prop.description,
    shortName: prop.name,
    date: new Date(prop.date).toISOString(),
    displayOrder: prop.displayOrder,
    status: winnerOutcomeId ? 'final' : statusState === 'in' ? 'live' : statusState === 'post' ? 'final' : 'scheduled',
    statusDetail: event?.status?.type?.shortDetail ?? null,
    // ESPN's in-game win probability for the home team, when a game is live.
    liveHomeWinPct: statusState === 'in' ? num(comp?.situation?.lastPlay?.probability?.homeWinPercentage) : null,
    winnerOutcomeId,
    lockedForPicks: prop.status !== 'OPEN',
    line: odds
      ? { provider: odds.provider?.name ?? null, details: odds.details ?? null, overUnder: odds.overUnder ?? null }
      : null,
    teams,
  };
}

const round = (n, d = 2) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);
const games = challenge.propositions.map(normalizeGame).sort((a, b) => a.date.localeCompare(b.date) || a.displayOrder - b.displayOrder);

// ---------- normalize entries ----------
let unknownPickShape = false;
function normalizePick(p) {
  // Shape inferred from other gambit games. Confirm after the lock (see raw/entries.json).
  const picked = p.pickedOutcomes?.[0] ?? {};
  if (!p.propositionId || !picked.outcomeId) unknownPickShape = true;
  return {
    gameId: p.propositionId ?? null,
    outcomeId: picked.outcomeId ?? null,
    confidence: num(p.confidenceScore ?? picked.confidenceScore ?? p.confidence ?? picked.confidence),
    result: picked.result ?? p.result ?? null,
  };
}

const entries = rawEntries.map((raw, i) => {
  const summary = groupEntries[i];
  const score = raw.score ?? summary.score ?? {};
  return {
    id: raw.id,
    name: raw.name,
    member: raw.member?.displayName ?? summary.member?.displayName ?? null,
    scoringFormat: SCORING_FORMATS[raw.scoringFormatId] ?? raw.scoringFormatId ?? null,
    points: score.overallScore ?? 0,
    maxPoints: score.possiblePointsMax ?? null,
    rank: score.rank ?? null,
    wins: score.record?.wins ?? 0,
    losses: score.record?.losses ?? 0,
    eliminated: score.eliminated ?? false,
    tiebreak: raw.tiebreakAnswers ?? raw.tiebreakers ?? null,
    picks: (raw.picks ?? []).map(normalizePick),
  };
});

const formats = [...new Set(entries.map((e) => e.scoringFormat))];
const picksVisible = entries.some((e) => e.picks.length > 0);

const out = {
  fetchedAt: new Date().toISOString(),
  season,
  challengeKey,
  lockDate: new Date(challenge.propositionLockDate).toISOString(),
  picksVisible,
  scoringFormat: formats.length === 1 ? formats[0] : formats,
  group: { id: groupId, name: group.groupSettings?.name ?? null, size: group.size ?? entries.length },
  games,
  entries,
};

// ---------- write ----------
await mkdir(path.join(ROOT, 'data/raw'), { recursive: true });
const changed = await writeJsonIfChanged(path.join(ROOT, 'data/bowlmania.json'), out);
await Promise.all([
  writeFile(path.join(ROOT, 'data/raw/challenge.json'), JSON.stringify(challenge, null, 2)),
  writeFile(path.join(ROOT, 'data/raw/group.json'), JSON.stringify(group, null, 2)),
  writeFile(path.join(ROOT, 'data/raw/entries.json'), JSON.stringify(rawEntries, null, 2)),
  writeFile(path.join(ROOT, 'data/raw/scoreboard.json'), JSON.stringify(scoreboard, null, 2)),
]);

const withLines = games.filter((g) => g.teams.some((t) => t.moneyline != null)).length;
console.log(
  `${changed ? 'Wrote' : 'No changes to'} data/bowlmania.json: ${games.length} games (${games.filter((g) => g.status === 'final').length} final, ${withLines} with lines), ` +
    `${entries.length} entries, format: ${out.scoringFormat}, picks visible: ${picksVisible}`
);
if (!picksVisible) console.log(`Picks are hidden until the contest locks (${new Date(out.lockDate).toLocaleString()}).`);
if (unknownPickShape) console.warn('Warning: some picks had an unexpected shape. Check data/raw/entries.json and update normalizePick().');
