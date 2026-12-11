// Turning betting lines into win probabilities.

// Standard deviation of college football margins vs. the spread. Fitted on the 2026
// bowl lines: with 14, spread-based odds match moneyline-based odds within ~2 points.
export const SPREAD_SIGMA = 14;

/** American moneyline -> implied probability (still includes the bookmaker's cut). */
export function impliedProb(ml) {
  if (ml == null || Number.isNaN(ml) || ml === 0) return null;
  return ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100);
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1e-7). */
export function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * Probability that team A beats team B, from their lines.
 * Moneyline first (with the bookmaker's cut removed), then spread, else null.
 * `spread` is from that team's point of view (negative = favored).
 */
export function lineWinProb(a, b) {
  const pa = impliedProb(a?.moneyline);
  const pb = impliedProb(b?.moneyline);
  if (pa != null && pb != null) return pa / (pa + pb);
  if (a?.spread != null) return normalCdf(-a.spread / SPREAD_SIGMA);
  if (b?.spread != null) return 1 - normalCdf(-b.spread / SPREAD_SIGMA);
  return null;
}
