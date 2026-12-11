// All ESPN network access lives in this file. These endpoints are unofficial
// and undocumented. If ESPN changes something, this is the file to fix.
//
// Two sources:
//  1. "Gambit": the API behind ESPN's pick'em games (Bowl Mania, Tournament Challenge, ...)
//     https://gambit-api.fantasy.espn.com/apis/v1/challenges/{challengeKey}
//  2. The public site scoreboard API, for live scores, final results, and betting lines
//     https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard

const GAMBIT = 'https://gambit-api.fantasy.espn.com/apis/v1/challenges';
const SCOREBOARD =
  'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard';

async function getJson(url, { retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
}

/** The whole contest: every game ("proposition") with both teams, pick counts, and correct outcomes. */
export const fetchChallenge = (challengeKey) =>
  getJson(`${GAMBIT}/${challengeKey}?platform=chui&view=chui_default`);

/** A group: its settings plus a summary of each entry (name, score, rank). No picks. Returns up to 50 entries. */
export const fetchGroup = (challengeKey, groupId) =>
  getJson(`${GAMBIT}/${challengeKey}/groups/${groupId}?platform=chui&view=chui_default_group`);

/** One entry with its picks. Picks only appear after the contest locks. */
export const fetchEntry = (challengeKey, entryId) =>
  getJson(`${GAMBIT}/${challengeKey}/entries/${entryId}?platform=chui&view=chui_default`);

/**
 * Every postseason game for a season (bowls + CFP), with status, scores, and DraftKings lines.
 * Note: a date *range* (dates=YYYYMMDD-YYYYMMDD) spanning New Year's returns HTTP 400,
 * but seasontype=3 returns the whole bowl season in one call.
 */
export const fetchScoreboard = (season) =>
  getJson(`${SCOREBOARD}?dates=${season}&seasontype=3&week=1&limit=300`);

/** Limit concurrent requests so we're polite to ESPN. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
