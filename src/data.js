// Everything the pages need from data/analysis.json (bundled at build time).
import analysis from '@data/analysis.json';
import { bowlName } from '../lib/awards.js';

export { analysis };

export const entries = analysis.entries;
export const entryById = Object.fromEntries(entries.map((e) => [e.id, e]));
export const gameById = Object.fromEntries(analysis.games.map((g) => [g.id, g]));
export const nameOf = (id) => entryById[id]?.displayName ?? entryById[id]?.name ?? '?';
export const team = (key) => analysis.teams[key] ?? { abbrev: key ?? 'TBD', name: key ?? 'TBD', placeholder: true };
export const gameName = (g) => bowlName(g);
export const stats = (id) => analysis.awards?.stats?.[id] ?? {};

// Projected finish as a 1..N order by average finishing position (mode would give several "1st"s).
const byExpected = [...entries].sort((a, b) => a.expectedRank - b.expectedRank || b.winProb - a.winProb);
export const projectedPlace = Object.fromEntries(byExpected.map((e, i) => [e.id, i + 1]));

/**
 * Key games with repeats folded: rooting for UGA in the quarterfinal, semifinal, and title game
 * becomes one line ("UGA to win it all"). Keeps the highest-swing game for each team.
 */
export function rootingList(keyGames, max = 5) {
  const out = [];
  for (const k of keyGames) {
    const same = out.find((x) => x.rootFor === k.rootFor);
    if (same) same.more++;
    else out.push({ ...k, more: 0 });
  }
  return out.slice(0, max);
}

export const byWinProb =[...entries].sort((a, b) => b.winProb - a.winProb || b.points - a.points);
export const byStanding = [...entries].sort((a, b) => b.points - a.points || b.winProb - a.winProb);

export function pct(p) {
  if (p == null) return '–';
  if (p <= 0) return '0%';
  if (p >= 1) return '100%';
  if (p < 0.005) return '<1%';
  if (p > 0.995) return '>99%';
  return `${Math.round(p * 100)}%`;
}

const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
export const fmtDay = (iso) => dayFmt.format(new Date(iso));
export const fmtTime = (iso) => timeFmt.format(new Date(iso));
export const localDay = (iso) => new Date(iso).toLocaleDateString('en-CA'); // YYYY-MM-DD in viewer's zone

export function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hr ago`;
  return fmtDay(iso);
}

/** Change in win odds since the end of the previous game day, from history snapshots. */
export function oddsChange(entryId) {
  const h = analysis.history ?? [];
  if (h.length < 2) return null;
  const lastDay = localDay(h.at(-1).at);
  const prev = [...h].reverse().find((s) => localDay(s.at) < lastDay);
  if (!prev) return null;
  const now = entryById[entryId].winProb;
  return { delta: now - (prev.winProb[entryId] ?? 0), since: fmtDay(prev.at) };
}

/** Games to show on the home page: live now, else today's, else the next game day. */
export function spotlightGames() {
  const games = [...analysis.games].sort((a, b) => a.date.localeCompare(b.date));
  const live = games.filter((g) => g.status === 'live');
  if (live.length) return { label: 'Live now', games: live };
  const today = localDay(new Date().toISOString());
  const todays = games.filter((g) => localDay(g.date) === today);
  if (todays.length) return { label: 'Today', games: todays };
  const next = games.find((g) => g.status === 'scheduled' && !g.winner);
  if (!next) return null;
  const d = localDay(next.date);
  return { label: `Next up · ${fmtDay(next.date)}`, games: games.filter((g) => localDay(g.date) === d) };
}

export const STATUS_LABEL = {
  alive: null,
  tiebreak: 'Needs a tiebreaker',
  eliminated: 'Eliminated',
  champion: 'Champion',
};
