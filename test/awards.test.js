import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../lib/analyze.js';
import { computeAwards, bowlName } from '../lib/awards.js';

let n = 0;
const team = (abbrev) => ({ outcomeId: `o${++n}`, teamId: `t-${abbrev}`, abbrev, name: abbrev, shortName: abbrev, isPlaceholder: false, moneyline: null, spread: null, score: null });
const mk = (count) => {
  const games = Array.from({ length: count }, (_, i) => {
    const fav = team(`F${i}`), dog = team(`D${i}`);
    return { id: `g${i}`, bowl: `Game ${i} Bowl`, shortName: `D${i} @ F${i}`, date: `2026-12-${String(15 + i).padStart(2, '0')}T18:00:00Z`, status: 'scheduled', winnerOutcomeId: null, line: null, teams: [fav, dog] };
  });
  return games;
};
const play = (g, winnerSlot, scores = [30, 20]) => {
  g.status = 'final';
  g.winnerOutcomeId = g.teams[winnerSlot].outcomeId;
  g.teams[0].score = winnerSlot === 0 ? scores[0] : scores[1];
  g.teams[1].score = winnerSlot === 0 ? scores[1] : scores[0];
};
const entry = (id, games, slots) => ({ id, name: id, member: id, points: null, maxPoints: null, picks: games.map((g, i) => ({ gameId: g.id, outcomeId: g.teams[slots[i]].outcomeId })) });

test('streaks, upsets, lone wolves, bad beats, chalk bot', () => {
  const games = mk(6);
  // Favorites (slot 0) win games 0-3; underdog wins game 4 by 2 points. Game 5 unplayed.
  [0, 1, 2, 3].forEach((i) => play(games[i], 0));
  play(games[4], 1, [24, 22]);
  const data = {
    games,
    entries: [
      entry('Chalky', games, [0, 0, 0, 0, 0, 0]), // 4-1, fell for the upset
      entry('Rebel', games, [1, 1, 1, 1, 1, 1]), // 1-4: four straight misses, then calls the upset
      entry('Wolfy', games, [0, 0, 0, 0, 1, 0]), // 5-0: also calls the upset (with Rebel, so not a lone wolf)
      entry('Mid', games, [0, 1, 0, 0, 0, 0]),
    ],
  };
  const a = analyze(data);
  const pregame = Object.fromEntries(games.map((g) => [g.id, { [`t-F${g.id.slice(1)}`]: 0.8, [`t-D${g.id.slice(1)}`]: 0.2 }]));
  const { hallOfShame, braggingRights, stats } = computeAwards(a, { pregame });
  const get = (list, id) => list.find((x) => x.id === id);

  assert.equal(stats.Rebel.longestLossStreak, 4);
  assert.deepEqual(get(hallOfShame, 'ice-cold').entryIds, ['Rebel']);
  assert.deepEqual(get(braggingRights, 'on-fire').entryIds, ['Wolfy']);
  assert.deepEqual(get(braggingRights, 'still-hot').entryIds, ['Wolfy']);

  // Game 4: 80% favorite lost. Chalky and Mid fell for it.
  assert.deepEqual(get(hallOfShame, 'fell-for-it').entryIds.sort(), ['Chalky', 'Mid']);
  assert.deepEqual(get(braggingRights, 'called-it').entryIds.sort(), ['Rebel', 'Wolfy']);

  // Game 1: Rebel and Mid both took D1, so neither is a lone wolf there.
  // Games 0, 2, 3: Rebel alone on the underdog and lost.
  assert.deepEqual(get(hallOfShame, 'lone-wolf-loss').entryIds, ['Rebel']);
  assert.equal(get(braggingRights, 'lone-wolf-win'), undefined);

  assert.deepEqual(get(hallOfShame, 'bad-beat').entryIds.sort(), ['Chalky', 'Mid']);
  assert.equal(stats.Chalky.vsChalkBot, 0);
  assert.equal(stats.Wolfy.vsChalkBot, 10);
  assert.deepEqual(get(braggingRights, 'beat-the-bookies').entryIds, ['Wolfy']);
  assert.deepEqual(get(hallOfShame, 'lost-to-robot').entryIds.sort(), ['Mid', 'Rebel']);

  // Blurbs exist, start with a capital, and are stable between runs.
  const again = computeAwards(a, { pregame });
  for (const x of [...hallOfShame, ...braggingRights]) {
    assert.match(x.blurb, /^[A-Z0-9"]/);
    assert.equal(x.blurb, [...again.hallOfShame, ...again.braggingRights].find((y) => y.id === x.id).blurb);
  }
});

test('collapse and rocket of the day use win-odds history', () => {
  const games = mk(3);
  play(games[0], 0);
  const data = { games, entries: [entry('A', games, [0, 0, 0]), entry('B', games, [1, 1, 1])] };
  const a = analyze(data);
  const history = [
    { at: '2026-12-14T23:00:00Z', gamesFinal: 0, entries: { A: { winProb: 0.3 }, B: { winProb: 0.7 } } },
    { at: '2026-12-15T23:00:00Z', gamesFinal: 1, entries: { A: { winProb: 0.65 }, B: { winProb: 0.35 } } },
  ];
  const { hallOfShame, braggingRights } = computeAwards(a, { history });
  assert.deepEqual(hallOfShame.find((x) => x.id === 'collapse').entryIds, ['B']);
  assert.deepEqual(braggingRights.find((x) => x.id === 'rocket').entryIds, ['A']);
});

test('no awards before any game is played', () => {
  const games = mk(2);
  const a = analyze({ games, entries: [entry('A', games, [0, 0]), entry('B', games, [1, 1])] });
  const r = computeAwards(a);
  assert.equal(r.hallOfShame.length + r.braggingRights.length, 0);
});

test('bowl names are shortened sensibly', () => {
  assert.equal(bowlName({ bowl: 'College Football Playoff Quarterfinal at the Goodyear Cotton Bowl Classic' }), 'Cotton Bowl (CFP quarterfinal)');
  assert.equal(bowlName({ bowl: 'College Football Playoff Semifinal at the Capital One Orange Bowl' }), 'Orange Bowl (CFP semifinal)');
  assert.equal(bowlName({ bowl: 'College Football Playoff National Championship Presented by AT&T' }), 'National Championship');
  assert.equal(bowlName({ bowl: 'CFP First Round Game', shortName: 'IU @ BYU' }), 'CFP first round (IU @ BYU)');
  assert.equal(bowlName({ bowl: 'AWM New Orleans Bowl' }), 'AWM New Orleans Bowl');
});
