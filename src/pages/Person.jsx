import { analysis, entryById, gameById, gameName, team, pct, fmtDay, stats, oddsChange, STATUS_LABEL } from '../data.js';
import { TeamName, Change, STATUS_CLASS } from '../components.jsx';
import { NeedsDetail } from './Needs.jsx';

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
const RESULT = { win: '✓', loss: '✗', pending: '•', dead: '✗', none: '–' };

export default function Person({ id }) {
  const e = entryById[id];
  if (!e) return <p className="empty">Couldn't find that person. <a href="#/">Back to standings</a></p>;
  const s = stats(id);
  const awards = [...(analysis.awards?.hallOfShame ?? []), ...(analysis.awards?.braggingRights ?? [])].filter((a) => a.entryIds.includes(id));
  const picks = e.picks.map((p) => ({ ...p, g: gameById[p.gameId] })).sort((a, b) => a.g.date.localeCompare(b.g.date));
  const n = analysis.entries.length;

  return (
    <>
      <section className="person-head">
        <h2>{e.displayName}</h2>
        {e.displayName !== e.name && <div className="muted">{e.name}</div>}
        {STATUS_LABEL[e.status] && <span className={STATUS_CLASS[e.status]}>{STATUS_LABEL[e.status]}</span>}
      </section>

      <section className="stat-grid">
        <Stat label="Points" value={e.points} sub={`${e.correct}–${e.wrong}`} />
        <Stat label="Place" value={ordinal(e.rank)} sub={e.behind ? `${e.behind} back` : 'leading'} />
        <Stat label="Win chance" value={pct(e.winProb)} sub={<Change change={oddsChange(id)} />} />
        <Stat label="Max possible" value={e.maxPoints} sub={`${e.pending} to play`} />
      </section>

      {analysis.picksVisible && analysis.gamesRemaining > 0 && (
        <section>
          <h3>Projected finish</h3>
          <div className="finish">
            {e.rankDist.slice(0, n).map((p, i) => (
              <div key={i} className="finish-col" title={`${ordinal(i + 1)}: ${pct(p)}`}>
                <span className="finish-bar" style={{ height: `${Math.max(2, p * 100)}%` }} />
                <span className="finish-label">{ordinal(i + 1)}</span>
                <span className="finish-pct">{pct(p)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {awards.length > 0 && (
        <section>
          <h3>Trophy case</h3>
          {awards.map((a) => (
            <div key={a.id} className="award small">
              <span className="emoji">{a.emoji}</span>
              <div>
                <strong>{a.title}</strong>
                <div className="muted">{a.detail}</div>
              </div>
            </div>
          ))}
        </section>
      )}

      {s.currentStreak && (
        <section className="facts">
          <h3>By the numbers</h3>
          <ul>
            {s.currentStreak.n >= 2 && (
              <li>
                Current streak: {s.currentStreak.n} {s.currentStreak.type === 'win' ? 'right' : 'wrong'} in a row
              </li>
            )}
            <li>
              Best streak: {s.longestWinStreak} right · worst: {s.longestLossStreak} wrong
            </li>
            <li>
              Upsets called: {s.upsetsCalled} · favorites that burned them: {s.upsetsFallenFor}
            </li>
            {s.vsChalkBot != null && (
              <li>
                vs. the Chalk Bot (always picks the favorite): {s.vsChalkBot > 0 ? '+' : ''}
                {s.vsChalkBot} pts
              </li>
            )}
            {s.bestDay && (
              <li>
                Best day: {s.bestDay.w}/{s.bestDay.n} on {fmtDay(`${s.bestDay.day}T12:00:00`)} · worst: {s.worstDay.w}/{s.worstDay.n}
              </li>
            )}
          </ul>
        </section>
      )}

      {analysis.picksVisible && analysis.gamesRemaining > 0 && e.status !== 'eliminated' && (
        <section className="card">
          <h3>What {e.displayName} needs</h3>
          <NeedsDetail e={e} />
        </section>
      )}

      {analysis.picksVisible && (
        <section>
          <h3>Picks</h3>
          <ul className="picks">
            {picks.map(({ g, team: k, result }) => {
              const opp = g.teams.find((t) => t.key && t.key !== k);
              return (
                <li key={g.id} className={`pick ${result}`}>
                  <span className="res" aria-label={result}>
                    {RESULT[result]}
                  </span>
                  <div className="pick-main">
                    <div>{k ? <TeamName k={k} /> : <span className="muted">no pick</span>}</div>
                    <div className="muted small">
                      {gameName(g)} · {fmtDay(g.date)}
                      {opp && ` · vs ${team(opp.key).abbrev}`}
                      {result === 'dead' && ' · knocked out earlier'}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}
