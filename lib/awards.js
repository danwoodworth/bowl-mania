// Hall of Shame / Bragging Rights: playful stats recalculated after every game.
// Input is data/analysis.json plus win-odds history and saved pre-game odds.

const TZ = 'America/Chicago';
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso)); // YYYY-MM-DD
const pct = (p) => `${Math.round(p * 100)}%`;

/**
 * @param analysis  output of analyze()
 * @param history   data/history.json (win-odds snapshot after each finished game)
 * @param pregame   { gameId: { teamKey: winProb } } odds saved before kickoff
 */
export function computeAwards(analysis, { history = [], pregame = {} } = {}) {
  const { games, entries, teams, settings } = analysis;
  const ppg = settings.pointsPerGame;
  const name = Object.fromEntries(entries.map((e) => [e.id, e.displayName ?? e.name]));
  const team = (k) => teams[k]?.name ?? teams[k]?.abbrev ?? k;
  const finals = games.filter((g) => g.winner).sort((a, b) => a.date.localeCompare(b.date));
  const gameById = Object.fromEntries(games.map((g) => [g.id, g]));
  const pickOf = (e, gameId) => e.picks.find((p) => p.gameId === gameId);
  const probOf = (gameId, teamKey) => pregame[gameId]?.[teamKey] ?? null;

  const shame = [];
  const brag = [];
  const stats = Object.fromEntries(entries.map((e) => [e.id, { upsetsCalled: 0, upsetsFallenFor: 0, loneWolfWins: 0, loneWolfLosses: 0, badBeats: 0 }]));
  if (finals.length === 0) return { hallOfShame: shame, braggingRights: brag, stats, afterGames: 0 };

  // ---------- streaks ----------
  for (const e of entries) {
    let longestW = { n: 0 }, longestL = { n: 0 }, cur = { type: null, n: 0, from: null };
    for (const g of finals) {
      const r = pickOf(e, g.id)?.result;
      if (r !== 'win' && r !== 'loss') continue;
      if (cur.type === r) cur.n++;
      else cur = { type: r, n: 1, from: g.id };
      if (r === 'win' && cur.n > longestW.n) longestW = { ...cur, to: g.id };
      if (r === 'loss' && cur.n > longestL.n) longestL = { ...cur, to: g.id };
    }
    Object.assign(stats[e.id], { currentStreak: { type: cur.type, n: cur.n }, longestWinStreak: longestW.n, longestLossStreak: longestL.n });
  }
  const top = (key, min) => leaders(entries, (e) => stats[e.id][key], min);

  const iceCold = top('longestLossStreak', 3);
  if (iceCold) shame.push(award('ice-cold', '🥶', 'Ice Cold', iceCold.ids, `${iceCold.value} misses in a row`, iceCold.value, { name }));
  const frozen = leaders(entries, (e) => (stats[e.id].currentStreak.type === 'loss' ? stats[e.id].currentStreak.n : 0), 3);
  if (frozen) shame.push(award('still-frozen', '🧊', 'Active Cold Streak', frozen.ids, `${frozen.value} straight misses and counting`, frozen.value, { name }));

  const onFire = top('longestWinStreak', 3);
  if (onFire) brag.push(award('on-fire', '🔥', 'Hot Hand', onFire.ids, `${onFire.value} straight correct picks`, onFire.value, { name }));
  const stillHot = leaders(entries, (e) => (stats[e.id].currentStreak.type === 'win' ? stats[e.id].currentStreak.n : 0), 3);
  if (stillHot) brag.push(award('still-hot', '♨️', 'Active Hot Streak', stillHot.ids, `${stillHot.value} straight and counting`, stillHot.value, { name }));

  // ---------- upsets ----------
  let worstUpset = null, bestCall = null;
  for (const g of finals) {
    for (const e of entries) {
      const p = pickOf(e, g.id);
      if (!p?.team || (p.result !== 'win' && p.result !== 'loss')) continue;
      const prob = probOf(g.id, p.team);
      if (prob == null) continue;
      if (p.result === 'loss' && prob >= 0.6) {
        stats[e.id].upsetsFallenFor++;
        if (!worstUpset || prob > worstUpset.prob) worstUpset = { prob, ids: [e.id], g, team: p.team };
        else if (prob === worstUpset.prob && worstUpset.g.id === g.id) worstUpset.ids.push(e.id);
      }
      if (p.result === 'win' && prob <= 0.4) {
        stats[e.id].upsetsCalled++;
        // It's only a bold call if no more than half the family made it.
        if (entries.filter((o) => pickOf(o, g.id)?.team === p.team).length > entries.length / 2) continue;
        if (!bestCall || prob < bestCall.prob) bestCall = { prob, ids: [e.id], g, team: p.team };
        else if (prob === bestCall.prob && bestCall.g.id === g.id) bestCall.ids.push(e.id);
      }
    }
  }
  if (worstUpset)
    shame.push(award('fell-for-it', '🪤', 'Fell for It', worstUpset.ids, `Took ${team(worstUpset.team)} (${pct(worstUpset.prob)} favorite) in the ${shortBowl(worstUpset.g)}. They lost.`, worstUpset.prob, { name, team: team(worstUpset.team), bowl: shortBowl(worstUpset.g), gameId: worstUpset.g.id }));
  if (bestCall)
    brag.push(award('called-it', '🔮', 'Called the Upset', bestCall.ids, `Took ${team(bestCall.team)} (${pct(bestCall.prob)} to win) in the ${shortBowl(bestCall.g)}. They won.`, bestCall.prob, { name, team: team(bestCall.team), bowl: shortBowl(bestCall.g), gameId: bestCall.g.id }));
  const whisperer = top('upsetsCalled', 2);
  if (whisperer) brag.push(award('upset-whisperer', '🐶', 'Underdog Whisperer', whisperer.ids, `${whisperer.value} underdogs picked correctly`, whisperer.value, { name }));

  // ---------- lone wolf: picked against everyone else ----------
  let wolfLoss = null, wolfWin = null;
  if (entries.length >= 3) {
    for (const g of finals) {
      const picks = entries.map((e) => [e, pickOf(e, g.id)]).filter(([, p]) => p?.team);
      for (const [e, p] of picks) {
        const others = picks.filter(([o]) => o !== e);
        if (others.length < 2 || others.some(([, q]) => q.team === p.team)) continue;
        const prob = probOf(g.id, p.team) ?? 0.5;
        if (p.result === 'loss') {
          stats[e.id].loneWolfLosses++;
          if (!wolfLoss || prob > wolfLoss.prob || (prob === wolfLoss.prob && g.date > wolfLoss.g.date)) wolfLoss = { ids: [e.id], g, team: p.team, prob };
        } else if (p.result === 'win') {
          stats[e.id].loneWolfWins++;
          if (!wolfWin || prob < wolfWin.prob) wolfWin = { ids: [e.id], g, team: p.team, prob };
        }
      }
    }
  }
  if (wolfLoss) shame.push(award('lone-wolf-loss', '🐺', 'Lone Wolf, Lone Loss', wolfLoss.ids, `Only one to take ${team(wolfLoss.team)} in the ${shortBowl(wolfLoss.g)}. Everyone else was right.`, wolfLoss.prob, { name, team: team(wolfLoss.team), bowl: shortBowl(wolfLoss.g), gameId: wolfLoss.g.id }));
  if (wolfWin) brag.push(award('lone-wolf-win', '🐺', 'Lone Wolf Howls', wolfWin.ids, `Only one to take ${team(wolfWin.team)} in the ${shortBowl(wolfWin.g)}. Nailed it.`, wolfWin.prob, { name, team: team(wolfWin.team), bowl: shortBowl(wolfWin.g), gameId: wolfWin.g.id }));

  // ---------- bad beats: lost a pick by 3 points or fewer ----------
  let badBeat = null;
  for (const g of finals) {
    const [a, b] = g.teams;
    if (a.score == null || b.score == null) continue;
    const margin = Math.abs(a.score - b.score);
    if (margin > 3) continue;
    const losers = entries.filter((e) => pickOf(e, g.id)?.result === 'loss');
    losers.forEach((e) => stats[e.id].badBeats++);
    if (losers.length && (!badBeat || margin < badBeat.margin || (margin === badBeat.margin && g.date > badBeat.g.date)))
      badBeat = { ids: losers.map((e) => e.id), g, margin, team: pickOf(losers[0], g.id).team };
  }
  if (badBeat) shame.push(award('bad-beat', '😩', 'Bad Beat', badBeat.ids, `${team(badBeat.team)} lost the ${shortBowl(badBeat.g)} by ${badBeat.margin}.`, badBeat.margin, { name, team: team(badBeat.team), bowl: shortBowl(badBeat.g), gameId: badBeat.g.id, margin: badBeat.margin }));

  // ---------- the Chalk Bot: an imaginary entry that always took the Vegas favorite ----------
  const botGames = finals.filter((g) => pregame[g.id]);
  if (botGames.length >= 3) {
    const botPts = botGames.reduce((s, g) => {
      const [fav] = Object.entries(pregame[g.id]).sort((x, y) => y[1] - x[1]);
      return s + (fav[0] === g.winner ? ppg : 0);
    }, 0);
    const ptsOn = (e) => botGames.reduce((s, g) => s + (pickOf(e, g.id)?.result === 'win' ? ppg : 0), 0);
    for (const e of entries) stats[e.id].vsChalkBot = ptsOn(e) - botPts;
    const behind = entries.filter((e) => stats[e.id].vsChalkBot < 0).map((e) => e.id);
    const ahead = entries.filter((e) => stats[e.id].vsChalkBot > 0).map((e) => e.id);
    if (behind.length) shame.push(award('lost-to-robot', '🤖', 'Losing to a Robot', behind, `The Chalk Bot (always picks the Vegas favorite) has ${botPts} pts on these games`, botPts, { name, botPts }));
    if (ahead.length) brag.push(award('beat-the-bookies', '💰', 'Beating Vegas', ahead, `Ahead of the Chalk Bot, which always picks the Vegas favorite (${botPts} pts)`, botPts, { name, botPts }));
  }

  // ---------- points left on the table ----------
  const perfect = finals.length * ppg;
  const left = leaders(entries, (e) => perfect - e.points, 1);
  if (left) shame.push(award('left-on-table', '🍽️', 'Points Left on the Table', left.ids, `${left.value} of a possible ${perfect} pts missed so far`, left.value, { name, perfect }));

  // ---------- perfect game day ----------
  const byDay = groupBy(finals, (g) => dayOf(g.date));
  const days = [...byDay.keys()].sort();
  for (const e of entries) {
    const recs = days.map((d) => {
      const rs = byDay.get(d).map((g) => pickOf(e, g.id)?.result);
      return { day: d, w: rs.filter((r) => r === 'win').length, n: rs.length };
    });
    const full = recs.filter((r) => r.n >= 3);
    stats[e.id].bestDay = full.length ? full.reduce((a, b) => (b.w / b.n > a.w / a.n ? b : a)) : null;
    stats[e.id].worstDay = full.length ? full.reduce((a, b) => (b.w / b.n < a.w / a.n ? b : a)) : null;
  }
  const lastDay = days.at(-1);
  const lastDayGames = byDay.get(lastDay);
  if (lastDayGames.length >= 3 && lastDayGames.every((g) => g.winner)) {
    const perfectIds = entries.filter((e) => lastDayGames.every((g) => pickOf(e, g.id)?.result === 'win')).map((e) => e.id);
    if (perfectIds.length) brag.push(award('perfect-day', '💯', 'Perfect Day', perfectIds, `${lastDayGames.length}-for-${lastDayGames.length} on ${fmtDay(lastDay)}`, lastDayGames.length, { name, day: fmtDay(lastDay) }));
    const zeroIds = entries.filter((e) => lastDayGames.every((g) => pickOf(e, g.id)?.result === 'loss')).map((e) => e.id);
    if (zeroIds.length) shame.push(award('donut-day', '🍩', 'Donut Day', zeroIds, `0-for-${lastDayGames.length} on ${fmtDay(lastDay)}`, lastDayGames.length, { name, day: fmtDay(lastDay) }));
  }

  // ---------- collapse / rise of the day (from win-odds history) ----------
  const swing = dailySwing(history, lastDay);
  if (swing) {
    const drop = leaders(entries, (e) => swing.before[e.id] - swing.after[e.id], 0.1);
    if (drop) shame.push(award('collapse', '📉', 'Collapse of the Day', drop.ids, `Win odds ${pct(swing.before[drop.ids[0]])} → ${pct(swing.after[drop.ids[0]])} on ${fmtDay(lastDay)}`, drop.value, { name, from: pct(swing.before[drop.ids[0]]), to: pct(swing.after[drop.ids[0]]), day: fmtDay(lastDay) }));
    const rise = leaders(entries, (e) => swing.after[e.id] - swing.before[e.id], 0.1);
    if (rise) brag.push(award('rocket', '🚀', 'Rocket of the Day', rise.ids, `Win odds ${pct(swing.before[rise.ids[0]])} → ${pct(swing.after[rise.ids[0]])} on ${fmtDay(lastDay)}`, rise.value, { name, from: pct(swing.before[rise.ids[0]]), to: pct(swing.after[rise.ids[0]]), day: fmtDay(lastDay) }));
  }

  return { hallOfShame: shame, braggingRights: brag, stats, afterGames: finals.length, lastGameId: finals.at(-1).id };

  function shortBowl(g) {
    return bowlName(gameById[g.id] ?? g);
  }
}

/** "College Football Playoff Quarterfinal at the Goodyear Cotton Bowl Classic" -> "Cotton Bowl (CFP quarterfinal)" */
export function bowlName(g) {
  const b = g.bowl.replace(/\s+(Presented|Powered) by .*$/i, '');
  const cfp = b.match(/(Rose|Sugar|Orange|Cotton|Fiesta|Peach) Bowl/);
  if (/national championship/i.test(b)) return 'National Championship';
  if (/first round/i.test(b)) return `CFP first round (${g.shortName})`;
  if (/playoff/i.test(b) && cfp) return `${cfp[0]} (CFP ${/semifinal/i.test(b) ? 'semifinal' : 'quarterfinal'})`;
  return b;
}

// Win odds at the end of the previous game day vs. the end of `day`.
function dailySwing(history, day) {
  if (history.length < 2) return null;
  const at = (s) => dayOf(s.at);
  const endOfDay = history.filter((s) => at(s) <= day).at(-1);
  const before = history.filter((s) => at(s) < day).at(-1) ?? history[0];
  if (!endOfDay || endOfDay === before) return null;
  const pick = (snap) => Object.fromEntries(Object.entries(snap.entries).map(([id, v]) => [id, v.winProb]));
  return { before: pick(before), after: pick(endOfDay) };
}

/** Entries with the highest value (ties included), if it reaches `min`. */
function leaders(entries, valueOf, min) {
  let best = -Infinity, ids = [];
  for (const e of entries) {
    const v = valueOf(e);
    if (v == null || Number.isNaN(v)) continue;
    if (v > best + 1e-9) { best = v; ids = [e.id]; } else if (Math.abs(v - best) <= 1e-9) ids.push(e.id);
  }
  return best >= min ? { value: best, ids } : null;
}

function groupBy(arr, fn) {
  const m = new Map();
  for (const x of arr) {
    const k = fn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// ---------- blurbs ----------
const list = (names) => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`);
// "Todd and Mom", "everyone except Mom", "the whole family", "Todd, Mom, and 3 others"
function joinNames(ids, nameById) {
  const all = Object.keys(nameById);
  const names = ids.map((i) => nameById[i]);
  if (all.length >= 3 && ids.length === all.length) return 'the whole family';
  const rest = all.filter((i) => !ids.includes(i)).map((i) => nameById[i]);
  if (all.length >= 4 && ids.length > all.length / 2 && rest.length <= 2) return `everyone except ${list(rest)}`;
  if (names.length > 3) return `${names.slice(0, 2).join(', ')}, and ${names.length - 2} others`;
  return list(names);
}

const BLURBS = {
  'ice-cold': [
    (c) => `${c.who} once missed ${c.value} straight. Thoughts and prayers.`,
    (c) => `${c.value} in a row wrong. ${c.who} ${c.s('is', 'are')} now legally a coin flip's little sibling.`,
    (c) => `${c.who} went ${c.value} straight without a right answer. Somewhere, a magic 8-ball is laughing.`,
  ],
  'still-frozen': [
    (c) => `${c.who} ${c.s('has', 'have')} missed ${c.value} straight and the streak is still alive. Someone check in.`,
    (c) => `${c.value} misses and counting for ${c.who}. Have you tried picking the other team?`,
    (c) => `Current status for ${c.who}: ${c.value} straight misses. The thermostat is set to "glacier."`,
  ],
  'on-fire': [
    (c) => `${c.who} strung together ${c.value} straight. Do not let ${c.s('them', 'them')} near a casino.`,
    (c) => `${c.value} in a row for ${c.who}. Peak "I told you so" energy.`,
  ],
  'still-hot': [
    (c) => `${c.who} ${c.s('is', 'are')} ${c.value} for ${c.value} lately. Somebody get the fire extinguisher.`,
    (c) => `${c.value} straight and counting. ${c.who} would like you all to know ${c.s('they', 'they')} "had a feeling."`,
  ],
  'fell-for-it': [
    (c) => `${c.who} trusted ${c.team} as a ${c.pct} favorite. ${c.team} did not return the favor.`,
    (c) => `${c.team} had a ${c.pct} chance and ${c.who} said "lock it in." It was not locked.`,
    (c) => `"${c.team} can't lose," said ${c.who}, shortly before ${c.team} lost.`,
  ],
  'called-it': [
    (c) => `${c.who} took ${c.team} at ${c.pct} odds. Expect to hear about this at Thanksgiving.`,
    (c) => `Only ${c.pct} to win and ${c.who} saw it coming. Insufferable, but correct.`,
  ],
  'upset-whisperer': [
    (c) => `${c.who} ${c.s('has', 'have')} called ${c.value} upsets. Underdogs everywhere send their regards.`,
    (c) => `${c.value} underdogs, ${c.value} wins. ${c.who} ${c.s('speaks', 'speak')} fluent upset.`,
  ],
  'lone-wolf-loss': [
    (c) => `${c.who} stood alone with ${c.team}. ${c.team} also stood alone, on the losing side.`,
    (c) => `Everybody else zigged. ${c.who} zagged. The zag did not work.`,
  ],
  'lone-wolf-win': [
    (c) => `Nobody else believed in ${c.team}. ${c.who} did. ${c.who} would like an apology.`,
    (c) => `${c.who} went against the whole family on ${c.team} and was right. Unbearable.`,
  ],
  'bad-beat': [
    (c) => `${c.team} lost by ${c.margin}. ${c.who} ${c.s('is', 'are')} still staring at the TV.`,
    (c) => `So close. ${c.team} came up ${c.margin} short and so did ${c.who}.`,
  ],
  'lost-to-robot': [
    (c) => `A robot that just picks the favorite is beating ${c.who}. The robot is not even trying.`,
    (c) => `The Chalk Bot has no feelings, no strategy, and more points than ${c.who}.`,
  ],
  'beat-the-bookies': [
    (c) => `${c.who} ${c.s('is', 'are')} out-picking Vegas. Book a flight before the luck runs out.`,
    (c) => `${c.who} ${c.s('is', 'are')} beating the Chalk Bot. Humanity thanks you.`,
  ],
  'left-on-table': [
    (c) => `${c.who} ${c.s('has', 'have')} left ${c.value} points on the table. That table is getting crowded.`,
    (c) => `${c.value} points missed so far by ${c.who}. They're not lost, just... somewhere else.`,
  ],
  'perfect-day': [
    (c) => `${c.who} went a perfect ${c.value}-for-${c.value} on ${c.day}. Frame it.`,
    (c) => `Flawless on ${c.day}. ${c.who} ${c.s('is', 'are')} accepting compliments.`,
  ],
  'donut-day': [
    (c) => `${c.who} went 0-for-${c.value} on ${c.day}. At least it's consistent.`,
    (c) => `A big round zero on ${c.day} for ${c.who}. Mmm, donuts.`,
  ],
  collapse: [
    (c) => `${c.who} went from ${c.from} to ${c.to} on ${c.day}. That's not a dip, that's a cliff.`,
    (c) => `${c.day} was rough: ${c.who} slid from ${c.from} to ${c.to}. Hugs available on request.`,
  ],
  rocket: [
    (c) => `${c.who} jumped from ${c.from} to ${c.to} on ${c.day}. Buckle up.`,
    (c) => `${c.from} → ${c.to}. ${c.who} had a ${c.day} to remember.`,
  ],
};

function award(id, emoji, title, ids, detail, value, ctx) {
  const names = ids.map((i) => ctx.name[i]);
  const who = joinNames(ids, ctx.name);
  const collective = /^(everyone|the whole family)/.test(who); // "everyone has", not "everyone have"
  const c = {
    ...ctx,
    value,
    who,
    s: (one, many) => (ids.length === 1 || collective ? one : many),
    pct: typeof value === 'number' && value <= 1 && value > 0 ? pct(value) : undefined,
  };
  const options = BLURBS[id];
  // Stable choice: the same award for the same people and value always gets the same line.
  const text = options[hash(`${id}|${ids.join(',')}|${value}`) % options.length](c);
  const blurb = text[0].toUpperCase() + text.slice(1);
  return { id, emoji, title, entryIds: ids, names, detail, value, blurb, gameId: ctx.gameId ?? null };
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
