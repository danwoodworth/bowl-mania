import { analysis, byWinProb, pct, gameById, gameName, rootingList, STATUS_LABEL } from '../data.js';
import { PersonLink, KeyGame, TeamName, STATUS_CLASS } from '../components.jsx';

export default function Needs() {
  if (!analysis.picksVisible) return <p className="empty">Nothing to need yet. Picks unlock at the contest lock.</p>;
  if (analysis.gamesRemaining === 0) return <p className="empty">It's over! Check the standings for the champion.</p>;

  const alive = byWinProb.filter((e) => e.status !== 'eliminated');
  const out = byWinProb.filter((e) => e.status === 'eliminated');

  return (
    <>
      <p className="intro">The games that matter most to each person, and once few enough games are left, exactly what has to happen.</p>
      {alive.map((e) => (
        <section key={e.id} className="card">
          <div className="card-head">
            <h3>
              <PersonLink id={e.id} />
            </h3>
            <span className="big">{pct(e.winProb)}</span>
          </div>
          {STATUS_LABEL[e.status] && <span className={STATUS_CLASS[e.status]}>{STATUS_LABEL[e.status]}</span>}
          <NeedsDetail e={e} />
        </section>
      ))}
      {out.length > 0 && (
        <section className="card dim">
          <h3>Mathematically eliminated</h3>
          <p>
            {out.map((e, i) => (
              <span key={e.id}>
                {i > 0 && ', '}
                <PersonLink id={e.id} />
              </span>
            ))}
            . Still playing for pride (and the Hall of Shame).
          </p>
        </section>
      )}
    </>
  );
}

export function NeedsDetail({ e }) {
  const p = e.paths;
  return (
    <>
      {p?.mustHave?.length > 0 && (
        <div className="must">
          <div className="label">Must happen</div>
          <ul className="conds">
            {p.mustHave.map((c) => (
              <Cond key={c.gameId} c={c} />
            ))}
          </ul>
        </div>
      )}
      {p?.scenarios?.length > 0 && (
        <details className="paths">
          <summary>
            {p.scenarioCount} way{p.scenarioCount === 1 ? '' : 's'} to win
          </summary>
          <ol>
            {p.scenarios.map((s, i) => (
              <li key={i}>
                <span className="muted">{pct(s.prob)}</span>{' '}
                {s.conditions.length === 0 ? 'Any result' : s.conditions.map((c) => `${c.label} (${gameName(gameById[c.gameId])})`).join(' + ')}
                {s.needsTiebreak && <span className="chip warn">tiebreaker</span>}
              </li>
            ))}
          </ol>
          {p.scenarioCount > p.scenarios.length && <p className="fine">Showing the {p.scenarios.length} likeliest.</p>}
          <p className="fine">Scenarios can overlap, so the percentages won't add up to the total.</p>
        </details>
      )}
      {e.keyGames.length > 0 && (
        <>
          <div className="label">Root for</div>
          <ul className="key-games">
            {rootingList(e.keyGames).map((k) => (
              <KeyGame key={k.gameId} k={k} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Cond({ c }) {
  return (
    <li>
      {c.team ? <TeamName k={c.team} /> : <strong>{c.label}</strong>}
      <span className="muted"> win the {gameName(gameById[c.gameId])}</span>
    </li>
  );
}
