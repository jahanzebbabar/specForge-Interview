import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAnswered, type Question } from '@specforge/core';
import { api, type InterviewView, type Meta, type ProjectView } from '../api';
import { Tags, toast } from '../ui';

const label = (q: Question, v: string) => (v === '__none' ? q.none ?? 'None' : q.options.find(o => o.v === v)?.label ?? v);
export const answerText = (q: Question, value: unknown) =>
  Array.isArray(value) ? value.map(v => label(q, v)).join(', ') : typeof value === 'string' ? label(q, value) : '';

export function InterviewStage({ p, meta, onReview, onModel }: { p: ProjectView; meta: Meta; onReview: () => void; onModel: () => void }) {
  const [iv, setIv] = useState<InterviewView | null>(null);
  const [qid, setQid] = useState<string | null>(null);
  const [multi, setMulti] = useState<string[]>([]);
  const [explain, setExplain] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const inScope = useMemo(() => iv?.questions.filter(q => q.inScope) ?? [], [iv]);
  const outOfScope = useMemo(() => iv?.questions.filter(q => !q.inScope) ?? [], [iv]);
  const settled = (q: Question, v: InterviewView) => isAnswered(v.answers[q.id]) || !!v.answers[q.id]?.deferred;
  const firstOpen = (v: InterviewView, after?: string) => {
    const qs = v.questions.filter(q => q.inScope);
    const i = after ? qs.findIndex(q => q.id === after) : -1;
    return [...qs.slice(i + 1), ...qs.slice(0, i + 1)].find(q => !settled(q, v))?.id ?? null;
  };

  useEffect(() => {
    api.interview(p.id).then(v => { setIv(v); setQid(firstOpen(v)); }).catch(e => toast(e.message));
  }, [p.id]);

  const q = inScope.find(x => x.id === qid) ?? null;
  useEffect(() => {
    if (!q || !iv) return;
    const v = iv.answers[q.id]?.value;
    setMulti(Array.isArray(v) ? v : []);
  }, [qid, iv]);

  const submit = useCallback(async (value: string | string[]) => {
    if (!q || busy) return;
    setBusy(true);
    try {
      const v = await api.answer(p.id, q.id, value);
      setIv(v);
      setQid(firstOpen(v, q.id));
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  }, [q, busy, p.id]);

  const defer = async () => {
    if (!q) return;
    try { const v = await api.defer(p.id, q.id); setIv(v); setQid(firstOpen(v, q.id)); toast('Parked for a later sprint.'); }
    catch (e) { toast((e as Error).message); }
  };
  const askExplain = async () => {
    if (!q) return;
    setExplain(x => ({ ...x, [q.id]: 'Asking Claude…' }));
    try { const r = await api.explain(p.id, q.id); setExplain(x => ({ ...x, [q.id]: r.text })); }
    catch (e) { setExplain(x => ({ ...x, [q.id]: (e as Error).message })); }
  };
  const toggle = (v: string) => setMulti(m => (v === '__none' ? (m.includes('__none') ? [] : ['__none']) : m.includes(v) ? m.filter(x => x !== v) : [...m.filter(x => x !== '__none'), v]));

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!q || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'INPUT' || e.metaKey || e.ctrlKey) return;
      const opts = [...q.options.map(o => o.v), ...(q.none ? ['__none'] : [])];
      const n = Number(e.key);
      if (n >= 1 && n <= opts.length) { e.preventDefault(); q.kind === 'one' ? submit(opts[n - 1]) : toggle(opts[n - 1]); }
      else if (e.key === 'Enter' && q.kind === 'many' && multi.length) { e.preventDefault(); submit(multi); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const i = inScope.findIndex(x => x.id === q.id);
        const t = inScope[i + (e.key === 'ArrowRight' ? 1 : -1)];
        if (t) setQid(t.id);
      }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [q, multi, inScope, submit]);

  if (!iv) return <p className="dim">Building your interview…</p>;
  const tierOf = q?.tier ?? 0;
  const done = iv.progress.open === 0;

  return (
    <div className="stack" style={{ gap: 22 }}>
      <section className="hero" style={{ paddingBottom: 6 }}>
        <div className="row sp">
          <h2>Interview <span className="g">{iv.progress.answered} of {iv.progress.total} answered{iv.progress.deferred ? ` · ${iv.progress.deferred} parked` : ''}</span></h2>
          <div className="row"><button className="btn ghost sm" onClick={onModel}>Edit model</button><button className="btn sm" onClick={onReview}>See the full picture</button></div>
        </div>
        <div className="tiers">
          {iv.tiers.filter(t => iv.progress.byTier[t.id]).map(t => {
            const b = iv.progress.byTier[t.id];
            return (
              <button key={t.id} className={`tier ${t.id === tierOf ? 'on' : ''}`} onClick={() => setQid(inScope.find(x => x.tier === t.id && !settled(x, iv))?.id ?? inScope.find(x => x.tier === t.id)!.id)}>
                <strong>{t.name}</strong><span>{b.answered}/{b.total} · {t.blurb}</span>
                <div className="bar-p"><i style={{ width: `${(100 * b.answered) / b.total}%` }} /></div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
        <div className="stack">
          {q ? (
            <div className="card qcard" aria-live="polite">
              <div className="row sp">
                <span className="mono dim" style={{ fontSize: 12 }}>{iv.tiers.find(t => t.id === q.tier)?.name} · {q.id}</span>
                {isAnswered(iv.answers[q.id]) && <button className="btn ghost sm" onClick={async () => { const v = await api.clear(p.id, q.id); setIv(v); }}>Clear answer</button>}
              </div>
              <div className="qtext">{q.text}</div>
              <p className="why">{q.why}</p>
              <div className="opts" role={q.kind === 'one' ? 'radiogroup' : 'group'} aria-label={q.text}>
                {[...q.options, ...(q.none ? [{ v: '__none', label: q.none }] : [])].map((o, i) => {
                  const cur = iv.answers[q.id]?.value;
                  const on = q.kind === 'one' ? cur === o.v : multi.includes(o.v);
                  return (
                    <button key={o.v} className={`opt ${on ? 'on' : ''}`} disabled={busy} role={q.kind === 'one' ? 'radio' : 'checkbox'} aria-checked={on}
                      onClick={() => (q.kind === 'one' ? submit(o.v) : toggle(o.v))}>
                      <kbd>{i + 1}</kbd><span>{o.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="row sp">
                <div className="row">
                  {q.kind === 'many' && <button className="btn pri" disabled={!multi.length || busy} onClick={() => submit(multi)}>Save answer <span className="mono" style={{ fontSize: 12, opacity: .7 }}>↵</span></button>}
                  {iv.canDefer && !isAnswered(iv.answers[q.id]) && <button className="btn ghost" onClick={defer}>Ask me in a later sprint</button>}
                </div>
                {meta.llm && <button className="btn ghost sm" onClick={askExplain}>Explain this</button>}
              </div>
              {explain[q.id] && <div className="explain">{explain[q.id]}<div className="hint" style={{ marginTop: 6 }}>Claude explains; it does not suggest an answer.</div></div>}
              <div className="stack" style={{ gap: 6 }}>
                <span className="hint">Why this is asked · standards it comes from (click a tag)</span>
                <Tags tags={q.tags} />
              </div>
            </div>
          ) : (
            <div className="card stack">
              <h3>{done ? 'Interview complete' : 'Pick a question'}</h3>
              {done && <p className="note">Every question in scope is settled. SpecForge has derived a decision for every person, thing and action from your answers. Review them, and change any you disagree with.</p>}
              {iv.gate.reason && <p className={iv.gate.ok ? 'warn' : 'err'}>{iv.gate.reason}</p>}
              <div className="row"><button className="btn pri" onClick={onReview}>Review every decision</button></div>
            </div>
          )}
          {!done && iv.gate.reason && <p className="hint">{iv.gate.reason}</p>}
        </div>

        <div className="card stack">
          <h3>Questions</h3>
          <div className="history">
            {inScope.map(x => {
              const a = iv.answers[x.id];
              const st = isAnswered(a) ? 'a' : a?.deferred ? 'd' : '';
              return (
                <button key={x.id} className={`hitem ${x.id === qid ? 'on' : ''}`} onClick={() => setQid(x.id)}>
                  <i className={st}>{st === 'a' ? '✓' : st === 'd' ? '⏸' : '○'}</i>
                  <span>{x.text}{isAnswered(a) && <span className="dim"> · {answerText(x, a!.value)}</span>}</span>
                </button>
              );
            })}
          </div>
          {outOfScope.length > 0 && (
            <details>
              <summary className="note">{outOfScope.length} questions above {p.settings.methodology === 'lean' ? 'the Lean MVP cap (Level 1): recorded as accepted risk' : `your sensitivity level (Level ${iv.effectiveLevel})`}</summary>
              <ul className="note">{outOfScope.map(x => <li key={x.id}>{x.text}</li>)}</ul>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
