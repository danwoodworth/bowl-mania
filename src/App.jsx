import { useEffect, useState } from 'react';
import { analysis, ago, fmtDay, fmtTime } from './data.js';
import Standings from './pages/Standings.jsx';
import Needs from './pages/Needs.jsx';
import Person from './pages/Person.jsx';
import Shame from './pages/Shame.jsx';

// Tiny hash router: #/, #/needs, #/shame, #/p/<entryId>
function useRoute() {
  const get = () => window.location.hash.replace(/^#\/?/, '').split('/');
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => {
      setRoute(get());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

const TABS = [
  { path: '', label: 'Standings', icon: '🏆' },
  { path: 'needs', label: 'Needs', icon: '🙏' },
  { path: 'shame', label: 'Shame', icon: '🤡' },
];

export default function App() {
  const [page, id] = useRoute();
  const finals = analysis.gamesFinal;
  const total = analysis.games.length;

  let content;
  if (page === 'p' && id) content = <Person id={decodeURIComponent(id)} />;
  else if (page === 'needs') content = <Needs />;
  else if (page === 'shame') content = <Shame />;
  else content = <Standings />;

  return (
    <>
      <header className="top">
        <a href="#/" className="brand">
          🏈 <span>{analysis.group?.name ?? 'Bowl Mania'}</span>
        </a>
        <div className="meta">
          {finals}/{total} games final · updated {ago(analysis.dataFetchedAt)}
        </div>
      </header>

      {!analysis.picksVisible && (
        <div className="banner">
          Picks are hidden until the contest locks on {fmtDay(analysis.lockDate)} at {fmtTime(analysis.lockDate)}. Check back
          then!
        </div>
      )}

      <main>{content}</main>

      <nav className="tabs">
        {TABS.map((t) => (
          <a key={t.path} href={`#/${t.path}`} className={(page ?? '') === t.path || (t.path === '' && page === 'p') ? 'active' : ''}>
            <span aria-hidden>{t.icon}</span>
            {t.label}
          </a>
        ))}
      </nav>
    </>
  );
}
