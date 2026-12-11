// ESPN's tiebreaker: closest guess to total points in the national championship.
// Before that game is played we model the total as Normal(mean = over/under, sd).
import { normalCdf } from './probability.js';

export const TOTAL_POINTS_SD = 14;

/**
 * Split a tie for first among `guesses` (one per tied entry, null = no answer).
 * Returns each entry's share of the win (sums to 1).
 */
export function tiebreakShares(guesses, { mean, sd = TOTAL_POINTS_SD, actual = null }) {
  const n = guesses.length;
  const answered = guesses.map((g, i) => (g == null ? null : i)).filter((i) => i != null);
  if (answered.length === 0) return guesses.map(() => 1 / n);
  const shares = new Array(n).fill(0);

  if (actual != null) {
    const dist = answered.map((i) => Math.abs(guesses[i] - actual));
    const best = Math.min(...dist);
    const winners = answered.filter((_, k) => dist[k] === best);
    winners.forEach((i) => (shares[i] = 1 / winners.length));
    return shares;
  }

  // Each distinct guess "owns" the interval of totals closer to it than to any other guess.
  const values = [...new Set(answered.map((i) => guesses[i]))].sort((a, b) => a - b);
  values.forEach((v, k) => {
    const lo = k === 0 ? -Infinity : (values[k - 1] + v) / 2;
    const hi = k === values.length - 1 ? Infinity : (v + values[k + 1]) / 2;
    const p = normalCdf((hi - mean) / sd) - normalCdf((lo - mean) / sd);
    const owners = answered.filter((i) => guesses[i] === v);
    owners.forEach((i) => (shares[i] += p / owners.length));
  });
  return shares;
}
