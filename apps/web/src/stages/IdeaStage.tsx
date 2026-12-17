import { useEffect, useRef, useState } from 'react';
import { SETTINGS, type Settings } from '@specforge/core';
import { api, type Meta, type ProjectView } from '../api';
import { Seg, toast, useDebounced } from '../ui';

type K = keyof typeof SETTINGS;

export function IdeaStage({ p, meta, onChange, onNext }: { p: ProjectView; meta: Meta; onChange: (p: ProjectView) => void; onNext: () => void }) {
  const [idea, setIdea] = useState(p.idea);
  const [busy, setBusy] = useState<string | null>(null);
  const saved = useRef(p.idea);
  const debounced = useDebounced(idea, 500);

  useEffect(() => {
    if (debounced === saved.current) return;
    saved.current = debounced;
    api.patch(p.id, { idea: debounced }).then(onChange).catch(e => toast(e.message));
  }, [debounced]);

  const n = idea.trim().length;
  const valid = n >= meta.ideaMin && n <= meta.ideaMax;
  const sample = meta.samples.find(s => s.idea === idea);

  const setSetting = async (k: K, v: unknown) => {
    try { onChange(await api.patch(p.id, { settings: { ...p.settings, [k]: v } as Settings })); }
    catch (e) { toast((e as Error).message); }
  };
  const useSample = async (key: string) => {
    const s = meta.samples.find(x => x.key === key)!;
    setIdea(s.idea); saved.current = s.idea;
    try { onChange(await api.patch(p.id, { idea: s.idea, settings: s.settings, name: p.name || undefined })); }
    catch (e) { toast((e as Error).message); }
  };
  const map = async (mode: 'claude' | 'offline' | 'sample') => {
    setBusy(mode);
    try {
      if (idea !== saved.current) { saved.current = idea; await api.patch(p.id, { idea }); }
      const v = await api.decompose(p.id, mode);
      onChange(v);
      if (v.note) toast(v.note);
      onNext();
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(null); }
  };

  return (
    <div className="stack" style={{ gap: 24 }}>
      <section className="hero">
        <h2>What are you building? <span className="g">Plain words are fine.</span></h2>
        <p className="lead">Who uses it, what they handle, what they do with it. A paragraph is enough. SpecForge maps it into people and things next; you confirm that map before any question is asked.</p>
      </section>
      <div className="grid2">
        <div className="card stack">
          <div className="row sp"><h3>Your idea</h3><span className={`mono ${n > meta.ideaMax ? 'err' : 'dim'}`} style={{ fontSize: 13 }}>{n}/{meta.ideaMax}</span></div>
          <textarea id="idea" aria-label="Your idea" value={idea} maxLength={meta.ideaMax + 200} onChange={e => setIdea(e.target.value)}
            placeholder="A booking app for small clinics. Receptionists run the calendar, doctors write visit notes, patients book and cancel online…" />
          {!valid && n > 0 && <p className="hint">{n < meta.ideaMin ? `At least ${meta.ideaMin} characters.` : `Keep it under ${meta.ideaMax} characters.`}</p>}
          <div className="row"><span className="note">Try a sample:</span>{meta.samples.map(s => <button key={s.key} className="chip" onClick={() => useSample(s.key)}>{s.label}</button>)}</div>
          <div className="row" style={{ marginTop: 6 }}>
            {sample && <button className="btn pri" disabled={!valid || !!busy} onClick={() => map('sample')}>{busy === 'sample' ? 'Loading…' : 'Use the reviewed model'}</button>}
            <button className={`btn ${sample ? '' : 'pri'}`} disabled={!valid || !!busy || !meta.llm} onClick={() => map('claude')} title={meta.llm ? '' : 'Claude is not configured on this server'}>
              {busy === 'claude' ? 'Claude is mapping…' : 'Map it with Claude'}
            </button>
            <button className="btn" disabled={!valid || !!busy} onClick={() => map('offline')}>{busy === 'offline' ? 'Mapping…' : 'Map it offline'}</button>
          </div>
          <p className="hint">Claude only drafts the structure. It never decides who may do what.{!meta.llm && ' Claude is not configured on this server, so the offline extractor is used.'}</p>
        </div>
        <div className="card stack">
          <h3>Four quick settings</h3>
          {(Object.keys(SETTINGS) as K[]).map(k => {
            const s = SETTINGS[k];
            const cur = s.options.find(o => o.v === p.settings[k]);
            return (
              <div className="setq" key={k}>
                <div className="label">{s.label}</div>
                <Seg value={p.settings[k] as never} options={s.options as never} onChange={v => setSetting(k, v)} />
                <p className="hint">{cur?.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
