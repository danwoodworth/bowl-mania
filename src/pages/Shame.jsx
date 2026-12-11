import { analysis } from '../data.js';
import { PersonLink } from '../components.jsx';

export default function Shame() {
  const { hallOfShame = [], braggingRights = [] } = analysis.awards ?? {};
  if (!hallOfShame.length && !braggingRights.length)
    return <p className="empty">No shame yet. Give it a game or two. 😈</p>;

  return (
    <>
      <section>
        <h2>🤡 Hall of Shame</h2>
        {hallOfShame.map((a) => (
          <Award key={a.id} a={a} />
        ))}
      </section>
      <section>
        <h2>👑 Bragging Rights</h2>
        {braggingRights.length ? braggingRights.map((a) => <Award key={a.id} a={a} />) : <p className="muted">Nobody has earned any yet.</p>}
      </section>
      <p className="fine">Updated after every game.</p>
    </>
  );
}

function Award({ a }) {
  return (
    <article className="award">
      <span className="emoji" aria-hidden>
        {a.emoji}
      </span>
      <div>
        <div className="award-title">{a.title}</div>
        <p className="blurb">{a.blurb}</p>
        <div className="muted small">
          {a.entryIds.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <PersonLink id={id} />
            </span>
          ))}{' '}
          · {a.detail}
        </div>
      </div>
    </article>
  );
}
