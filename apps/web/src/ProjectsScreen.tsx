import { useEffect, useState } from 'react';
import { api, type Meta, type ProjectSummary } from './api';
import { toast } from './ui';

export function ProjectsScreen({ meta, onOpen }: { meta: Meta; onOpen: (id: string) => void }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.projects().then(setList).catch(e => toast(e.message)); }, []);

  const create = async (sample?: string) => {
    setBusy(true);
    try { onOpen((await api.create(sample ? { sample } : {})).id); }
    catch (e) { toast((e as Error).message); setBusy(false); }
  };
  const remove = async (p: ProjectSummary) => {
    if (!confirm(`Delete "${p.name || 'Untitled project'}" and all its answers?`)) return;
    await api.remove(p.id);
    setList(l => l!.filter(x => x.id !== p.id));
  };

  return (
    <div className="stack" style={{ gap: 28 }}>
      <section className="hero">
        <h1>Your idea in. <span className="g">Access rules you can verify, out.</span></h1>
        <p className="lead">Describe the product, confirm who uses it and what it stores, then answer a short interview about who may do what. Every question traces to OWASP ASVS, the OWASP API Top 10, MITRE CWE and NIST SP 800-53. You answer; Claude never does.</p>
        <div className="row">
          <button className="btn pri" disabled={busy} onClick={() => create()}>New project</button>
          <span className="note">or start from a sample:</span>
          {meta.samples.map(s => <button key={s.key} className="chip" disabled={busy} onClick={() => create(s.key)}>{s.label}</button>)}
        </div>
      </section>
      <section className="stack">
        <h3>Your projects</h3>
        {!list ? <p className="dim">Loading…</p> : !list.length ? <p className="note">No projects yet.</p> : (
          <div className="plist">
            {list.map(p => (
              <div key={p.id} className="pcard">
                <div className="row sp"><strong>{p.name || 'Untitled project'}</strong><button className="xbtn" aria-label="Delete project" onClick={() => remove(p)}>×</button></div>
                <p>{p.idea || 'No idea written yet.'}</p>
                <div className="row sp">
                  <span className="hint">{p.model_confirmed_at ? `${p.answered} answers` : 'Model not confirmed'} · {new Date(p.updated_at).toLocaleDateString()}</span>
                  <button className="btn sm" onClick={() => onOpen(p.id)}>Open</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
