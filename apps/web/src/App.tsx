import { useEffect, useState } from 'react';
import { api, ApiError, type Meta, type User, STANDALONE } from './api';
import { Logo } from './ui';
import { AuthScreen } from './AuthScreen';
import { ProjectsScreen } from './ProjectsScreen';
import { Workspace } from './Workspace';
import { SourcesScreen } from './SourcesScreen';

type Route = { name: 'projects' } | { name: 'project'; id: string } | { name: 'sources' };

const parseHash = (): Route => {
  const h = location.hash.slice(1);
  if (h.startsWith('/p/')) return { name: 'project', id: h.slice(3) };
  if (h === '/sources') return { name: 'sources' };
  return { name: 'projects' };
};

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [route, setRoute] = useState<Route>(parseHash);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.meta().then(setMeta).catch(e => setErr(e.message));
    api.me().then(setUser).catch(e => (e instanceof ApiError && e.status === 401 ? setUser(null) : setErr(e.message)));
    const on = () => setRoute(parseHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  const go = (r: string) => { location.hash = r; };

  if (err) return <div className="wrap"><p className="err" style={{ marginTop: 40 }}>Cannot reach the SpecForge server: {err}</p></div>;
  if (user === undefined || !meta) return <div className="wrap"><p className="dim" style={{ marginTop: 40 }}>Loading…</p></div>;
  if (!user) return <AuthScreen onUser={setUser} />;

  return (
    <>
      <header className="top">
        <div className="wrap bar">
          <button className="brand" onClick={() => go('/')}><Logo />SpecForge</button>
          <span className="crumb" id="crumb"></span>
          <button className="btn ghost sm" onClick={() => go('/sources')}>Standards</button>
          {STANDALONE && <span className="badge offline" title="Runs entirely in your browser; projects are saved in this browser only. Claude is off.">Browser demo</span>}
          <span className="note">{user.email}</span>
          <button className="btn ghost sm" onClick={async () => { await api.logout(); setUser(null); go('/'); }}>Sign out</button>
        </div>
        <div className="wrap" id="steps-slot" />
      </header>
      <main className="wrap">
        {route.name === 'projects' && <ProjectsScreen meta={meta} onOpen={id => go('/p/' + id)} />}
        {route.name === 'project' && <Workspace key={route.id} id={route.id} meta={meta} onExit={() => go('/')} />}
        {route.name === 'sources' && <SourcesScreen />}
      </main>
      <div className="toast" id="toast" role="status" aria-live="polite" />
    </>
  );
}
