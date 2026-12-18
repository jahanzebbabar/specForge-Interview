import { useEffect, useState } from 'react';
import { api, type Meta, type ProjectSummary } from './api';
import { toast } from './ui';

/** Creates a project (blank or from a sample) and opens it. */
function useCreate(onOpen: (id: string) => void) {
  const [busy, setBusy] = useState(false);
  const create = async (sample?: string) => {
    setBusy(true);
    try { onOpen((await api.create(sample ? { sample } : {})).id); }
    catch (e) { toast((e as Error).message); setBusy(false); }
  };
  return { busy, create };
}

function ProjectList({ onOpen, limit, onAll }: { onOpen: (id: string) => void; limit?: number; onAll?: () => void }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  useEffect(() => { api.projects().then(setList).catch(e => toast(e.message)); }, []);

  const remove = async (p: ProjectSummary) => {
    if (!confirm(`Delete "${p.name || 'Untitled project'}" and all its answers?`)) return;
    await api.remove(p.id);
    setList(l => l!.filter(x => x.id !== p.id));
  };

  const shown = list && limit ? list.slice(0, limit) : list;
  return (
    <section className="stack">
      {limit && <div className="row sp">
        <h3>Recent projects</h3>
        {onAll && list && list.length > (limit ?? 0) && <button className="btn ghost sm" onClick={onAll}>See all {list.length} →</button>}
      </div>}
      {!shown ? <p className="dim">Loading…</p> : !shown.length ? <p className="note">No projects yet. Start one above, or try a sample.</p> : (
        <div className="plist">
          {shown.map(p => (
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
  );
}

const STEPS = [
  { t: 'Describe your app', d: 'A few sentences about what it does and who it is for.' },
  { t: 'Check the people and data', d: 'We suggest the types of users and the records your app keeps. Fix anything we got wrong.' },
  { t: 'Answer plain questions', d: 'Who can view, edit, create and delete each thing. The questions that matter most come first.' },
  { t: 'Get your access rules', d: 'Contradictions are flagged with a suggested fix, and you get rules ready to hand to your app builder.' }
];

export function HomeScreen({ meta, onOpen, onAll }: { meta: Meta; onOpen: (id: string) => void; onAll: () => void }) {
  const { busy, create } = useCreate(onOpen);
  return (
    <div className="home">
      <section className="home-hero">
        <span className="eyebrow">Permissions, planned before you build</span>
        <h1>Decide who can see and change what in your app. <span className="g">Before an AI builds it.</span></h1>
        <p className="lead">AI app builders do what you tell them. SpecForge helps you tell them who is allowed to do what, through a short interview about your users and your data.</p>
        <div className="cta">
          <button className="btn pri lg" disabled={busy} onClick={() => create()}>New project</button>
        </div>
        <div className="samples">
          <span className="note">Or explore a finished example:</span>
          <div className="row" style={{ justifyContent: 'center' }}>
            {meta.samples.map(s => <button key={s.key} className="chip" disabled={busy} onClick={() => create(s.key)}>{s.label}</button>)}
          </div>
        </div>
      </section>

      <section className="how" aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <ol className="steps4">
          {STEPS.map((s, i) => (
            <li key={s.t}>
              <span className="num">{String(i + 1).padStart(2, '0')}</span>
              <strong>{s.t}</strong>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
        <p className="trust">AI can suggest a starting point. Every rule is decided by you.</p>
      </section>

      <ProjectList onOpen={onOpen} limit={3} onAll={onAll} />
    </div>
  );
}

export function ProjectsScreen({ meta, onOpen }: { meta: Meta; onOpen: (id: string) => void }) {
  const { busy, create } = useCreate(onOpen);
  return (
    <div className="stack" style={{ gap: 28 }}>
      <section className="hero">
        <h2>Your projects</h2>
        <div className="row">
          <button className="btn pri" disabled={busy} onClick={() => create()}>New project</button>
          <span className="note">or start from an example:</span>
          {meta.samples.map(s => <button key={s.key} className="chip" disabled={busy} onClick={() => create(s.key)}>{s.label}</button>)}
        </div>
      </section>
      <ProjectList onOpen={onOpen} />
    </div>
  );
}
