import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineWinProb, impliedProb } from '../lib/probability.js';
import { tiebreakShares } from '../lib/tiebreak.js';
import { analyze } from '../lib/analyze.js';

// ---- tiny synthetic contest builder ----
let n = 0;
const team = (abbrev, ml = null, extra = {}) => ({
  outcomeId: `o${++n}`, teamId: extra.placeholder ? null : `t-${abbrev}`, abbrev, name: abbrev, shortName: abbrev,
  isPlaceholder: !!extra.placeholder, moneyline: ml, spread: null, score: null, homeAway: null,
});
const game = (id, a, b, { winner = null, bowl = id, date } = {}) => ({
  id, bowl, shortName: `${a.abbrev} @ ${b.abbrev}`, date: date ?? `2026-12-${10 + Number(id.replace(/\D/g, '') || 0)}T00:00:00Z`,
  status: winner ? 'final' : 'scheduled', winnerOutcomeId: winner?.outcomeId ?? null, line: null, teams: [a, b],
});
const entry = (id, picks, tiebreak = null) => ({
  id, name: id, member: id, points: null, maxPoints: null, tiebreak,
  picks: Object.entries(picks).map(([gameId, t]) => ({ gameId, outcomeId: t.outcomeId })),
});

test('moneyline and spread conversions', () => {
  assert.ok(Math.abs(impliedProb(-298) - 0.7487) < 1e-3);
  const p = lineWinProb({ moneyline: 240 }, { moneyline: -298 });
  assert.ok(p > 0.27 && p < 0.29, `devigged underdog prob ${p}`);
  const s = lineWinProb({ spread: -7.5 }, { spread: 7.5 });
  assert.ok(s > 0.69 && s < 0.72, `7.5-pt favorite ${s}`);
  assert.equal(lineWinProb({}, {}), null);
});

test('tiebreaker: closest guess wins, split evenly without answers', () => {
  assert.deepEqual(tiebreakShares([40, 60], { actual: 55 }), [0, 1]);
  assert.deepEqual(tiebreakShares([null, null], { mean: 50 }), [0.5, 0.5]);
  const [a, b] = tiebreakShares([40, 60], { mean: 50 });
  assert.ok(Math.abs(a - 0.5) < 1e-9 && Math.abs(b - 0.5) < 1e-9);
  const [c, d] = tiebreakShares([45, 70], { mean: 50 });
  assert.ok(c > d);
});

test('exact enumeration matches a hand calculation', () => {
  // g1: X1 is a 75% favorite (-300/+300, no vig). g2: coin flip (no line).
  // A picked X1,X2; B picked Y1,Y2. Split picks -> 10-10 tie, no tiebreak answers -> 50/50.
  // A = P(X1,X2) + 0.5 * P(split) = 0.375 + 0.5 * 0.5 = 0.625
  const x1 = team('X1', -300), y1 = team('Y1', 300), x2 = team('X2'), y2 = team('Y2');
  const data = {
    games: [game('g1', x1, y1), game('g2', x2, y2)],
    entries: [entry('A', { g1: x1, g2: x2 }), entry('B', { g1: y1, g2: y2 })],
  };
  const r = analyze(data);
  assert.equal(r.method, 'exact');
  const [A, B] = r.entries;
  assert.ok(Math.abs(A.winProb - 0.625) < 1e-9, `A ${A.winProb}`);
  assert.ok(Math.abs(B.winProb - 0.375) < 1e-9, `B ${B.winProb}`);
  assert.ok(Math.abs(A.tieProb - 0.5) < 1e-9);
  // If X1 wins: A wins outright on X2 (0.5) or ties on Y2 (0.5 * 0.5) = 0.75.
  // If Y1 wins: A can only tie on X2 = 0.25. Swing = 0.5.
  assert.equal(A.keyGames[0].gameId, 'g1');
  assert.ok(Math.abs(A.keyGames[0].swing - 0.5) < 1e-9);
  assert.equal(A.keyGames[0].rootFor, 't-X1');

  // Same picks in a game -> it doesn't matter to anyone.
  const same = analyze({ ...data, entries: [entry('A', { g1: x1, g2: x2 }), entry('B', { g1: y1, g2: x2 })] });
  assert.deepEqual(same.entries[0].keyGames.map((k) => k.gameId), ['g1']);
});

test('Monte Carlo agrees with exact enumeration', () => {
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const games = [];
  for (let i = 0; i < 16; i++) {
    const ml = Math.round(100 + rand() * 400);
    games.push(game(`g${i}`, team(`A${i}`, -ml), team(`B${i}`, ml - 20)));
  }
  const entries = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) =>
    entry(id, Object.fromEntries(games.map((g) => [g.id, g.teams[rand() < 0.7 ? 0 : 1]])), Math.round(40 + rand() * 30))
  );
  const data = { games, entries };
  const exact = analyze(data, {}, { exactThreshold: 20 });
  const mc = analyze(data, {}, { exactThreshold: 0, sims: 50000 });
  assert.equal(exact.method, 'exact');
  assert.equal(mc.method, 'monte-carlo');
  exact.entries.forEach((e, i) => {
    assert.ok(Math.abs(e.winProb - mc.entries[i].winProb) < 0.015, `${e.id}: exact ${e.winProb} vs mc ${mc.entries[i].winProb}`);
  });
  const total = exact.entries.reduce((s, e) => s + e.winProb, 0);
  assert.ok(Math.abs(total - 1) < 1e-3, `win probs sum to ${total}`); // each is rounded to 4 decimals
});

test('elimination: out of reach, and only-a-tie', () => {
  const g = [0, 1, 2].map((i) => [team(`H${i}`), team(`L${i}`)]);
  const games = [game('g0', ...g[0], { winner: g[0][0] }), game('g1', ...g[1], { winner: g[1][0] }), game('g2', ...g[2])];
  const data = {
    games,
    entries: [
      entry('leader', { g0: g[0][0], g1: g[1][0], g2: g[2][0] }), // 20 pts
      entry('tieonly', { g0: g[0][0], g1: g[1][1], g2: g[2][1] }), // 10 pts, can reach 20
      entry('out', { g0: g[0][1], g1: g[1][1], g2: g[2][1] }), // 0 pts, max 10
    ],
  };
  const r = analyze(data);
  const by = Object.fromEntries(r.entries.map((e) => [e.id, e]));
  assert.equal(by.leader.status, 'alive');
  assert.equal(by.tieonly.status, 'tiebreak');
  assert.equal(by.out.status, 'eliminated');
  assert.equal(by.out.winProb, 0);
  assert.equal(by.out.maxPoints, 10);
});

test('playoff picks: bracket vs slot scoring', () => {
  // Round 1: AAA vs BBB (BBB already won). Quarterfinal: "AAA/BBB" slot vs CCC.
  const a = team('AAA'), b = team('BBB'), slot = team('AAA/BBB', null, { placeholder: true }), c = team('CCC');
  const games = [game('g1', a, b, { winner: b }), game('g2', slot, c)];
  // Entry picked AAA in round 1 and the "AAA/BBB" slot to win the quarterfinal.
  const data = { games, entries: [entry('E', { g1: a, g2: slot }), entry('F', { g1: b, g2: c })] };

  const bracket = analyze(data, { playoffPicks: 'bracket' });
  const E = bracket.entries[0];
  assert.equal(E.picks[1].team, 't-AAA'); // the pick means "AAA wins the quarterfinal"
  assert.equal(E.picks[1].result, 'dead');
  assert.equal(E.maxPoints, 0);
  assert.equal(E.status, 'eliminated');

  const slotMode = analyze(data, { playoffPicks: 'slot' });
  const E2 = slotMode.entries[0];
  assert.equal(E2.maxPoints, 10); // scores if BBB (whoever filled the slot) wins
  assert.equal(E2.status, 'tiebreak');
});

test('winning paths are listed when few games remain', () => {
  const t = [0, 1, 2].map((i) => [team(`W${i}`, -150), team(`Z${i}`, 130)]);
  const games = t.map((pair, i) => game(`g${i}`, ...pair));
  const data = {
    games,
    entries: [
      entry('A', { g0: t[0][0], g1: t[1][0], g2: t[2][0] }, 50),
      entry('B', { g0: t[0][1], g1: t[1][0], g2: t[2][1] }, 55),
    ],
  };
  const r = analyze(data);
  const B = r.entries[1];
  // B needs both g0 and g2 (g1 is irrelevant: same pick) -> one scenario, no tiebreak needed.
  assert.ok(B.paths);
  const outright = B.paths.scenarios.filter((s) => !s.needsTiebreak);
  assert.equal(outright.length, 1);
  assert.deepEqual(outright[0].conditions.map((c) => c.label), ['Z0', 'Z2']);
});
