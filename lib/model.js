// Turns data/bowlmania.json into a model the simulator can run:
// game dependencies (playoff bracket), what each entry's pick means, and points so far.
import { lineWinProb } from './probability.js';

/**
 * How playoff picks on undecided slots are scored:
 *  - "bracket": a pick on "Rose Bowl Winner" means *the team you picked to win the Rose Bowl*.
 *    If that team is knocked out earlier, the pick can't score.
 *  - "slot": a pick on "Rose Bowl Winner" scores if whoever fills that slot wins.
 */
export function buildModel(data, { playoffPicks = 'bracket', pointsPerGame = 10 } = {}) {
  const mode = playoffPicks;
  const warnings = [];
  const teams = {}; // key -> display info

  const games = data.games.map((g, gi) => {
    const winSlot = g.winnerOutcomeId ? g.teams.findIndex((t) => t.outcomeId === g.winnerOutcomeId) : -1;
    return {
      index: gi,
      id: g.id,
      bowl: g.bowl,
      shortName: g.shortName,
      date: g.date,
      status: g.status,
      statusDetail: g.statusDetail,
      final: winSlot >= 0,
      winSlot: winSlot >= 0 ? winSlot : null,
      raw: g,
      slots: g.teams.map((t, s) => {
        if (!t.isPlaceholder && t.teamId) {
          teams[t.teamId] = { abbrev: t.abbrev, name: t.shortName || t.name, logo: t.logo, color: t.color, record: t.record };
        }
        return {
          outcomeId: t.outcomeId,
          team: t.isPlaceholder ? null : t.teamId,
          label: t.abbrev || t.name,
          names: [t.abbrev, t.name, t.shortName].filter(Boolean),
          placeholder: !!t.isPlaceholder,
          feeder: null,
          fallbackKey: `${g.id}:${s}`,
        };
      }),
    };
  });

  // ---- bracket links: which earlier game feeds each slot ----
  for (const g of games) {
    for (const sl of g.slots) {
      if (sl.placeholder) {
        sl.feeder = findFeederByLabel(games, g.index, sl.label);
        if (sl.feeder == null) warnings.push(`Couldn't find the game that feeds "${sl.label}" in ${g.bowl}.`);
      } else {
        // A real team that already played an earlier game got here by winning it (playoff progression).
        for (let j = g.index - 1; j >= 0; j--) {
          if (games[j].slots.some((o) => o.team === sl.team)) {
            sl.feeder = j;
            break;
          }
        }
      }
    }
    for (const t of g.slots) if (t.placeholder) teams[t.fallbackKey] = { abbrev: t.label, name: t.label, placeholder: true };
  }

  // ---- static win probability for each game whose matchup is set ----
  for (const g of games) {
    const [a, b] = g.raw.teams;
    const set = g.slots.every((s) => s.team != null);
    let p0 = null;
    if (set && g.status === 'live' && g.raw.liveHomeWinPct != null) {
      const h = g.raw.liveHomeWinPct;
      p0 = a.homeAway === 'home' ? h : 1 - h;
    } else if (set) {
      p0 = lineWinProb(a, b);
    }
    g.p0 = p0; // null => 50/50
    g.probSource = p0 == null ? 'none' : g.status === 'live' && g.raw.liveHomeWinPct != null ? 'live' : a.moneyline != null && b.moneyline != null ? 'moneyline' : 'spread';
  }

  // ---- results so far ----
  const winTeam = new Array(games.length).fill(null);
  const winSlot = new Array(games.length).fill(null);
  const teamOf = (gi, s) => {
    const sl = games[gi].slots[s];
    return sl.team ?? (sl.feeder != null ? winTeam[sl.feeder] : null) ?? sl.fallbackKey;
  };
  for (const g of games) {
    if (!g.final) continue;
    winSlot[g.index] = g.winSlot;
    winTeam[g.index] = teamOf(g.index, g.winSlot);
  }
  const remaining = games.filter((g) => !g.final).map((g) => g.index);

  // Teams that could still win each game (for max possible points in bracket mode).
  const possible = games.map(() => null);
  for (const g of games) {
    possible[g.index] = g.final
      ? new Set([winTeam[g.index]])
      : new Set(g.slots.flatMap((sl) => (sl.team != null ? [sl.team] : sl.feeder != null ? [...possible[sl.feeder]] : [sl.fallbackKey])));
  }

  // ---- tiebreaker ----
  const titleGame = games.find((g) => /national championship/i.test(g.bowl)) ?? games[games.length - 1];
  const overUnders = data.games.map((g) => g.line?.overUnder).filter((x) => x != null);
  const tiebreak = {
    gameId: titleGame?.id,
    mean: titleGame?.raw.line?.overUnder ?? (overUnders.length ? overUnders.reduce((a, b) => a + b, 0) / overUnders.length : 52),
    actual: titleGame?.final ? titleGame.raw.teams.reduce((s, t) => s + (t.score ?? 0), 0) : null,
  };

  // ---- entries: what each pick means ----
  const entries = data.entries.map((e) => {
    const pickByGame = new Map(e.picks.map((p) => [p.gameId, p.outcomeId]));
    const pickSlot = (gi) => {
      const o = pickByGame.get(games[gi].id);
      const s = o == null ? -1 : games[gi].slots.findIndex((sl) => sl.outcomeId === o);
      return s < 0 ? null : s;
    };
    const resolveTeam = (gi) => {
      const s = pickSlot(gi);
      if (s == null) return null;
      const sl = games[gi].slots[s];
      return sl.feeder != null ? resolveTeam(sl.feeder) : (sl.team ?? sl.fallbackKey);
    };
    const keys = games.map((g) => (mode === 'slot' ? pickSlot(g.index) : resolveTeam(g.index)));
    // What to *show* as this entry's pick: the actual team when we can name it.
    const pickTeams = games.map((g) => resolveTeam(g.index));

    let points = 0, correct = 0, wrong = 0, pending = 0, maxExtra = 0;
    for (const g of games) {
      const k = keys[g.index];
      if (g.final) {
        const hit = k != null && k === (mode === 'slot' ? winSlot[g.index] : winTeam[g.index]);
        if (hit) { points += pointsPerGame; correct++; } else wrong++;
      } else {
        pending++;
        if (k != null && (mode === 'slot' || possible[g.index].has(k))) maxExtra += pointsPerGame;
      }
    }
    return {
      id: e.id,
      name: e.name,
      member: e.member,
      keys,
      pickTeams,
      tiebreakGuess: parseTiebreak(e.tiebreak),
      points,
      correct,
      wrong,
      pending,
      maxPoints: points + maxExtra,
      espn: { points: e.points, maxPoints: e.maxPoints, rank: e.rank },
      picksMade: e.picks.length,
    };
  });

  // ---- sanity checks against ESPN's own numbers ----
  if (entries.some((e) => e.picksMade > 0)) {
    for (const e of entries) {
      if (e.espn.points != null && e.espn.points !== e.points)
        warnings.push(`${e.name}: we compute ${e.points} pts, ESPN says ${e.espn.points}.`);
      if (e.espn.maxPoints != null && e.espn.maxPoints !== e.maxPoints)
        warnings.push(`${e.name}: we compute max ${e.maxPoints}, ESPN says ${e.espn.maxPoints}. (Try playoffPicks="${mode === 'slot' ? 'bracket' : 'slot'}"?)`);
    }
  }

  return { mode, pointsPerGame, games, entries, teams, winTeam, winSlot, remaining, teamOf, tiebreak, warnings };
}

function findFeederByLabel(games, gi, label) {
  // "BOIS/TEX" -> the game between BOIS and TEX. ESPN's slot labels don't always use
  // the same abbreviations as the games ("IND/BYU" for IU vs BYU, "TEN" for TENN),
  // so also accept a match on the start of the team's name.
  if (label.includes('/')) {
    const parts = label.split('/').map((s) => s.trim().toLowerCase());
    const matches = (part, sl) =>
      sl.label.toLowerCase() === part || sl.names.some((n) => n.toLowerCase().startsWith(part));
    for (let j = gi - 1; j >= 0; j--) {
      const [a, b] = games[j].slots;
      if ((matches(parts[0], a) && matches(parts[1], b)) || (matches(parts[0], b) && matches(parts[1], a))) return j;
    }
  }
  // "Rose Bowl Winner" -> the latest earlier game whose name contains "Rose Bowl"
  const m = label.match(/^(.*?)\s+Winner$/i);
  if (m) {
    const name = m[1].toLowerCase();
    for (let j = gi - 1; j >= 0; j--) if (games[j].bowl.toLowerCase().includes(name)) return j;
  }
  return null;
}

// Tiebreak answer shape is unconfirmed until picks unlock; accept a few likely shapes.
function parseTiebreak(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number') return raw;
  const first = Array.isArray(raw) ? raw[0] : raw;
  const v = first?.answer ?? first?.value ?? first?.tiebreakAnswer ?? first;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
