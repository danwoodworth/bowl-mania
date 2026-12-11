import { team, pct, nameOf, gameName, fmtTime, entries, analysis } from './data.js';

export function Logo({ k, size = 24 }) {
  const t = team(k);
  if (t.logo) return <img className="logo" src={t.logo} alt="" width={size} height={size} loading="lazy" />;
  return (
    <span className="logo placeholder" style={{ width: size, height: size }} aria-hidden>
      ?
    </span>
  );
}

export function TeamName({ k, label }) {
  return (
    <span className="team-name">
      <Logo k={k} size={20} />
      {label ?? team(k).abbrev}
    </span>
  );
}

export function Bar({ value, tone = 'accent' }) {
  return (
    <span className="bar" aria-hidden>
      <span className={`fill ${tone}`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}

export function PersonLink({ id, children }) {
  return <a href={`#/p/${encodeURIComponent(id)}`}>{children ?? nameOf(id)}</a>;
}

export function Change({ change }) {
  if (!change || Math.abs(change.delta) < 0.005) return null;
  const up = change.delta > 0;
  return (
    <span className={`change ${up ? 'up' : 'down'}`} title={`since ${change.since}`}>
      {up ? '▲' : '▼'}
      {Math.round(Math.abs(change.delta) * 100)}
    </span>
  );
}

/** One game: both teams, odds or score, and who in the family picked each side. */
export function GameCard({ g }) {
  const status = g.status === 'final' || g.winner ? 'Final' : g.status === 'live' ? g.statusDetail ?? 'Live' : fmtTime(g.date);
  return (
    <div className={`game ${g.status}`}>
      <div className="game-head">
        <span className="bowl">{gameName(g)}</span>
        <span className={`status ${g.status}`}>{status}</span>
      </div>
      {g.teams.map((t, s) => {
        // Undecided playoff slot ("BOIS/TEX"): anyone who didn't pick the other side picked a team for this slot.
        const other = g.teams[1 - s].key;
        const pickers = entries.filter((e) => {
          const p = g.picks[e.id];
          if (p == null) return false;
          return t.key ? p === t.key : p !== other;
        });
        const showTeam = !t.key;
        const won = g.winner && g.winner === t.key;
        const lost = g.winner && g.winner !== t.key;
        return (
          <div key={s} className={`side ${won ? 'won' : ''} ${lost ? 'lost' : ''}`}>
            <div className="side-team">
              <TeamName k={t.key} label={t.label} />
              {t.score != null && g.status !== 'scheduled' ? (
                <strong className="score">{t.score}</strong>
              ) : t.winProb != null ? (
                <span className="odds">{pct(t.winProb)}</span>
              ) : null}
            </div>
            {analysis.picksVisible && (
              <div className="pickers">
                {pickers.length ? (
                  pickers
                    .map((e) => (
                      <PersonLink key={e.id} id={e.id}>
                        {nameOf(e.id)}
                        {showTeam && <span className="muted"> ({team(g.picks[e.id]).abbrev})</span>}
                      </PersonLink>
                    ))
                    .reduce((acc, x, i) => (i ? [...acc, ', ', x] : [x]), [])
                ) : (
                  <span className="muted">nobody</span>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** "Root for X in the Y Bowl: 54% if they win, 12% if not." */
export function KeyGame({ k }) {
  const g = analysis.games.find((x) => x.id === k.gameId);
  const best = k.outcomes[0];
  const worst = k.outcomes.at(-1);
  const where = k.more > 0 ? 'to keep winning in the playoff' : `in the ${gameName(g)}`;
  return (
    <li className="key-game">
      <TeamName k={best.team} /> {where}
      <div className="muted small">
        {k.more > 0 && `${gameName(g)}: `}
        {pct(best.winProbIf)} if they win, {pct(worst.winProbIf)} if {k.outcomes.length > 2 ? 'not' : team(worst.team).abbrev}
      </div>
    </li>
  );
}

export const STATUS_CLASS = { eliminated: 'chip out', tiebreak: 'chip warn', champion: 'chip gold' };
