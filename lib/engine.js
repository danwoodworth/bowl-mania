// Plays out the remaining games, either every possible outcome (exact) or by
// Monte Carlo sampling, and tallies who wins, finishing positions, and which
// results matter to whom.
import { tiebreakShares } from './tiebreak.js';

export const DEFAULTS = {
  exactThreshold: 20, // enumerate all 2^n outcomes when n <= this
  sims: 50000, // Monte Carlo runs otherwise
  seed: 2026, // fixed seed so numbers don't wobble between runs when nothing changed
  pathGames: 10, // record exact winning paths when n <= this
};

export function simulate(model, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const { games, entries, remaining: R, pointsPerGame: ppg, mode } = model;
  const E = entries.length;
  const G = games.length;
  const exact = R.length <= opts.exactThreshold;
  const recordPaths = exact && R.length <= opts.pathGames;

  const winTeam = model.winTeam.slice();
  const winSlot = model.winSlot.slice();
  const base = Int32Array.from(entries.map((e) => e.points));
  const score = Int32Array.from(base);

  // For each game: pick key -> entries holding that pick.
  const byKey = games.map((g) => {
    const m = new Map();
    entries.forEach((e, ei) => {
      const k = e.keys[g.index];
      if (k == null) return;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(ei);
    });
    return m;
  });

  const teamOf = (gi, s) => {
    const sl = games[gi].slots[s];
    return sl.team ?? (sl.feeder != null ? winTeam[sl.feeder] : null) ?? sl.fallbackKey;
  };
  // Hypothetical matchups (e.g. a semifinal between two teams that haven't advanced yet) are 50/50.
  const prob0 = (gi) => games[gi].p0 ?? 0.5;

  const apply = (gi, sign) => {
    const list = byKey[gi].get(mode === 'slot' ? winSlot[gi] : winTeam[gi]);
    if (list) for (const ei of list) score[ei] += sign * ppg;
  };

  // ---- accumulators ----
  const winShare = new Float64Array(E);
  const tieProb = new Float64Array(E);
  const expPoints = new Float64Array(E);
  const rankDist = entries.map(() => new Float64Array(E));
  const cond = new Map(R.map((gi) => [gi, new Map()])); // gi -> teamKey -> { p, share[E] }
  const paths = entries.map(() => []);
  const tieMemo = new Map();
  const hist = new Int32Array(G + 2);
  const aboveAt = new Int32Array(G + 2);

  const leaf = (prob) => {
    let top = -1;
    for (let ei = 0; ei < E; ei++) if (score[ei] > top) top = score[ei];
    const tied = [];
    for (let ei = 0; ei < E; ei++) if (score[ei] === top) tied.push(ei);

    let shares;
    if (tied.length === 1) shares = [1];
    else {
      const key = tied.join(',');
      shares = tieMemo.get(key);
      if (!shares) {
        shares = tiebreakShares(tied.map((ei) => entries[ei].tiebreakGuess), model.tiebreak);
        tieMemo.set(key, shares);
      }
    }
    tied.forEach((ei, k) => {
      winShare[ei] += prob * shares[k];
      if (tied.length > 1) tieProb[ei] += prob;
    });

    // Finishing position: 1 + number of entries strictly ahead (ties share a place).
    hist.fill(0);
    for (let ei = 0; ei < E; ei++) hist[score[ei] / ppg]++;
    let above = 0;
    for (let v = G + 1; v >= 0; v--) { aboveAt[v] = above; above += hist[v]; }
    for (let ei = 0; ei < E; ei++) {
      expPoints[ei] += prob * score[ei];
      rankDist[ei][aboveAt[score[ei] / ppg]] += prob;
    }

    for (const gi of R) {
      const byTeam = cond.get(gi);
      let c = byTeam.get(winTeam[gi]);
      if (!c) byTeam.set(winTeam[gi], (c = { p: 0, share: new Float64Array(E) }));
      c.p += prob;
      tied.forEach((ei, k) => (c.share[ei] += prob * shares[k]));
    }

    if (recordPaths) {
      tied.forEach((ei, k) => {
        if (shares[k] > 0) paths[ei].push({ v: R.map((gi) => winSlot[gi]), prob, tie: tied.length > 1, share: shares[k] });
      });
    }
  };

  if (exact) {
    const dfs = (i, prob) => {
      if (i === R.length) return leaf(prob);
      const gi = R[i];
      const p0 = prob0(gi);
      for (let s = 0; s < 2; s++) {
        const pr = s === 0 ? p0 : 1 - p0;
        if (pr <= 0) continue;
        winSlot[gi] = s;
        winTeam[gi] = teamOf(gi, s);
        apply(gi, +1);
        dfs(i + 1, prob * pr);
        apply(gi, -1);
      }
      winSlot[gi] = null;
      winTeam[gi] = null;
    };
    dfs(0, 1);
  } else {
    const rng = mulberry32(opts.seed);
    const w = 1 / opts.sims;
    for (let n = 0; n < opts.sims; n++) {
      score.set(base);
      for (const gi of R) {
        const s = rng() < prob0(gi) ? 0 : 1;
        winSlot[gi] = s;
        winTeam[gi] = teamOf(gi, s);
        apply(gi, +1);
      }
      leaf(w);
    }
  }

  return {
    method: exact ? 'exact' : 'monte-carlo',
    sims: exact ? 2 ** R.length : opts.sims,
    winShare: Array.from(winShare),
    tieProb: Array.from(tieProb),
    expPoints: Array.from(expPoints),
    rankDist: rankDist.map((d) => Array.from(d)),
    cond,
    paths: recordPaths ? paths : null,
    status: entries.map((_, ei) => bestCaseStatus(model, ei)),
  };
}

/**
 * Can this entry still finish first? Exact, regardless of simulation method:
 * the entry's own picks all hitting is the best case against every rival at once,
 * since a game where you and a rival picked differently can only help you if your pick wins.
 * Games where the entry's pick is already impossible are tried both ways.
 */
export function bestCaseStatus(model, ei) {
  const { games, entries, remaining: R, pointsPerGame: ppg, mode } = model;
  const me = entries[ei];
  const winTeam = model.winTeam.slice();
  const winSlot = model.winSlot.slice();
  const score = entries.map((e) => e.points);
  const teamOf = (gi, s) => {
    const sl = games[gi].slots[s];
    return sl.team ?? (sl.feeder != null ? winTeam[sl.feeder] : null) ?? sl.fallbackKey;
  };
  const hits = (e, gi) => {
    const k = e.keys[gi];
    return k != null && k === (mode === 'slot' ? winSlot[gi] : winTeam[gi]);
  };
  let best = 'eliminated';
  let budget = 4096; // branches to explore for "impossible pick" games

  const dfs = (i) => {
    if (best === 'alive') return;
    if (i === R.length) {
      const others = Math.max(-Infinity, ...score.filter((_, j) => j !== ei));
      if (score[ei] > others) best = 'alive';
      else if (score[ei] === others) best = 'tiebreak';
      return;
    }
    const gi = R[i];
    const k = me.keys[gi];
    let choices;
    if (k != null && mode === 'slot') choices = [k];
    else if (k != null && k === teamOf(gi, 0)) choices = [0];
    else if (k != null && k === teamOf(gi, 1)) choices = [1];
    else choices = budget-- > 0 ? [0, 1] : [0];
    for (const s of choices) {
      winSlot[gi] = s;
      winTeam[gi] = teamOf(gi, s);
      const delta = entries.map((e) => (hits(e, gi) ? ppg : 0));
      delta.forEach((d, j) => (score[j] += d));
      dfs(i + 1);
      delta.forEach((d, j) => (score[j] -= d));
    }
  };
  dfs(0);
  return best;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
