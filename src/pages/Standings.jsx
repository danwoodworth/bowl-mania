import { analysis, byStanding, pct, oddsChange, spotlightGames, projectedPlace, STATUS_LABEL, stats } from '../data.js';
import { Bar, PersonLink, Change, GameCard, STATUS_CLASS } from '../components.jsx';

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;

export default function Standings() {
  const spot = spotlightGames();
  const leaderOdds = [...analysis.entries].sort((a, b) => b.winProb - a.winProb)[0];

  return (
    <>
      {analysis.picksVisible && leaderOdds && (
        <section className="hero">
          <div className="hero-label">{analysis.gamesRemaining === 0 ? 'Champion' : 'Favorite to win'}</div>
          <div className="hero-name">
            <PersonLink id={leaderOdds.id} />
          </div>
          <div className="hero-sub">
            {analysis.gamesRemaining === 0 ? `${leaderOdds.points} points` : `${pct(leaderOdds.winProb)} chance`}
          </div>
        </section>
      )}

      <section>
        <h2>Standings</h2>
        <ol className="standings">
          {byStanding.map((e) => {
            const s = stats(e.id);
            const streak = s.currentStreak?.n >= 3 ? (s.currentStreak.type === 'win' ? `🔥${s.currentStreak.n}` : `🥶${s.currentStreak.n}`) : null;
            return (
              <li key={e.id} className={e.status === 'eliminated' ? 'dim' : ''}>
                <span className="rank">{e.rank}</span>
                <div className="who">
                  <div className="name-line">
                    <PersonLink id={e.id} />
                    {streak && <span className="streak">{streak}</span>}
                    {analysis.picksVisible && STATUS_LABEL[e.status] && <span className={STATUS_CLASS[e.status]}>{STATUS_LABEL[e.status]}</span>}
                  </div>
                  <div className="sub">
                    {e.correct}–{e.wrong} · max {e.maxPoints}
                    {analysis.gamesRemaining > 0 && <> · proj. {ordinal(projectedPlace[e.id])}</>}
                  </div>
                </div>
                <div className="pts">
                  <strong>{e.points}</strong>
                  <span className="muted">{e.behind ? `−${e.behind}` : 'pts'}</span>
                </div>
                <div className="odds-col">
                  <div>
                    <strong>{pct(e.winProb)}</strong> <Change change={oddsChange(e.id)} />
                  </div>
                  <Bar value={e.winProb} tone={e.status === 'eliminated' ? 'muted' : 'accent'} />
                </div>
              </li>
            );
          })}
        </ol>
        <p className="fine">
          Win chances use Vegas odds for each game ({analysis.method === 'exact'
            ? `every one of the ${analysis.outcomesConsidered.toLocaleString()} possible outcomes checked`
            : `${analysis.outcomesConsidered.toLocaleString()} simulated seasons`}
          ). Ties go to the closest title-game total points guess.
        </p>
      </section>

      {spot && (
        <section>
          <h2>{spot.label}</h2>
          {spot.games.map((g) => (
            <GameCard key={g.id} g={g} />
          ))}
        </section>
      )}
    </>
  );
}
