// Builds data/analysis.json: standings, win odds, projected finish, and
// "what each person needs", from the fetched data.
import { buildModel } from './model.js';
import { simulate } from './engine.js';
import { compressScenarios, mustHaves } from './paths.js';

const MAX_KEY_GAMES = 10;
const MAX_SCENARIOS = 12;

export function analyze(data, settings = {}, simOptions = {}) {
  const model = buildModel(data, settings);
  const sim = simulate(model, simOptions);
  const { games, entries, remaining: R, teams } = model;
  const done = R.length === 0;
  const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

  // ---- standings ----
  const leaderPoints = Math.max(...entries.map((e) => e.points));
  const sortedPts = entries.map((e) => e.points).sort((a, b) => b - a);

  // ---- per-game summary (used by every page) ----
  const gameOut = games.map((g) => {
    const p0 = g.final ? null : (g.p0 ?? (g.slots.every((s) => s.team) ? 0.5 : null));
    return {
      id: g.id,
      bowl: g.bowl,
      shortName: g.shortName,
      date: g.date,
      status: g.status,
      statusDetail: g.statusDetail,
      probSource: g.probSource,
      winner: g.final ? model.winTeam[g.index] : null,
      teams: g.slots.map((sl, s) => ({
        key: g.final || sl.team ? model.teamOf(g.index, s) : null,
        label: sl.team ? teams[sl.team]?.abbrev : sl.label,
        score: g.raw.teams[s].score,
        winProb: p0 == null ? null : round(s === 0 ? p0 : 1 - p0, 3),
        // Odds from the betting line (not live in-game odds); saved before kickoff for the awards.
        lineProb: g.p0 == null || g.probSource === 'live' ? null : round(s === 0 ? g.p0 : 1 - g.p0, 3),
      })),
      picks: Object.fromEntries(entries.map((e) => [e.id, e.pickTeams[g.index]])),
    };
  });

  // Render a pattern over the remaining games as readable conditions.
  const describe = (pattern) => {
    const wt = model.winTeam.slice();
    const out = [];
    R.forEach((gi, i) => {
      const s = pattern[i];
      if (s === '*') return;
      const sl = games[gi].slots[s];
      const team = sl.team ?? (sl.feeder != null ? wt[sl.feeder] : null);
      wt[gi] = team;
      out.push({ gameId: games[gi].id, team, label: team ? teams[team]?.abbrev : sl.label });
    });
    return out;
  };

  const entryOut = entries.map((e, ei) => {
    const rankDist = sim.rankDist[ei];
    const expectedRank = rankDist.reduce((s, p, r) => s + p * (r + 1), 0);
    const mostLikely = rankDist.indexOf(Math.max(...rankDist)) + 1;
    const status = done ? (sim.winShare[ei] > 0 ? 'champion' : 'eliminated') : sim.status[ei];

    // Which results swing this person's odds the most.
    const minP = sim.method === 'exact' ? 1e-9 : 0.01;
    const keyGames = [];
    for (const gi of R) {
      const opts = [...sim.cond.get(gi)].filter(([, c]) => c.p >= minP).map(([team, c]) => ({
        team,
        label: teams[team]?.abbrev ?? team,
        chance: round(c.p, 3),
        winProbIf: round(c.share[ei] / c.p),
      }));
      if (opts.length < 2) continue;
      opts.sort((a, b) => b.winProbIf - a.winProbIf);
      const swing = opts[0].winProbIf - opts[opts.length - 1].winProbIf;
      if (swing < 0.005) continue;
      keyGames.push({ gameId: games[gi].id, rootFor: opts[0].team, swing: round(swing), outcomes: opts });
    }
    keyGames.sort((a, b) => b.swing - a.swing);

    let paths = null;
    if (sim.paths && status !== 'eliminated') {
      const leaves = sim.paths[ei];
      // Outright wins and tiebreaker-only wins are listed separately so each scenario is unambiguous.
      const scenarios = [
        ...compressScenarios(leaves.filter((l) => !l.tie)).map((s) => ({ ...s, needsTiebreak: false })),
        ...compressScenarios(leaves.filter((l) => l.tie)).map((s) => ({ ...s, needsTiebreak: true })),
      ].sort((a, b) => a.needsTiebreak - b.needsTiebreak || b.prob - a.prob);
      paths = {
        mustHave: describe(mustHaves(leaves)),
        scenarioCount: scenarios.length,
        scenarios: scenarios.slice(0, MAX_SCENARIOS).map((s) => ({
          prob: round(s.prob),
          needsTiebreak: s.needsTiebreak,
          conditions: describe(s.pattern),
        })),
      };
    }

    return {
      id: e.id,
      name: e.name,
      displayName: settings.nicknames?.[e.name] ?? settings.nicknames?.[e.id] ?? cleanName(e.name),
      member: e.member,
      points: e.points,
      correct: e.correct,
      wrong: e.wrong,
      pending: e.pending,
      rank: 1 + sortedPts.findIndex((p) => p === e.points),
      behind: leaderPoints - e.points,
      maxPoints: e.maxPoints,
      tiebreakGuess: e.tiebreakGuess,
      winProb: round(sim.winShare[ei]),
      tieProb: round(sim.tieProb[ei]),
      status, // alive | tiebreak (can only tie for 1st) | eliminated | champion
      expectedPoints: round(sim.expPoints[ei], 1),
      expectedRank: round(expectedRank, 2),
      mostLikelyFinish: mostLikely,
      rankDist: rankDist.map((p) => round(p)),
      keyGames: keyGames.slice(0, MAX_KEY_GAMES),
      paths,
      picks: games.map((g) => {
        const k = e.keys[g.index];
        const team = e.pickTeams[g.index];
        let result = 'pending';
        if (k == null) result = 'none';
        else if (g.final) result = k === (model.mode === 'slot' ? model.winSlot[g.index] : model.winTeam[g.index]) ? 'win' : 'loss';
        else if (e.maxPoints != null && model.mode === 'bracket' && !isPossible(model, g.index, k)) result = 'dead';
        return { gameId: g.id, team, result };
      }),
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    dataFetchedAt: data.fetchedAt,
    method: sim.method,
    outcomesConsidered: sim.sims,
    gamesRemaining: R.length,
    gamesFinal: games.length - R.length,
    settings: { playoffPicks: model.mode, pointsPerGame: model.pointsPerGame },
    warnings: model.warnings,
    tiebreak: model.tiebreak,
    teams,
    games: gameOut,
    entries: entryOut,
  };
}

// "Daniel's 1st Entry" -> "Daniel"
const cleanName = (n) => n.replace(/['’]s \d+(st|nd|rd|th) Entry$/i, '').trim() || n;

function isPossible(model, gi, key) {
  const g = model.games[gi];
  const can = (gj, k) => {
    const gg = model.games[gj];
    if (gg.final) return model.winTeam[gj] === k;
    return gg.slots.some((sl) => (sl.team != null ? sl.team === k : sl.feeder != null ? can(sl.feeder, k) : sl.fallbackKey === k));
  };
  return can(g.index, key);
}
