// Stage 3: the interview, then "the full picture" once every question is settled.
// Same layout and wording as the MVS prototype.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { isAnswered, type Question } from '@specforge/core';
import { api, type InterviewView, type Meta, type ProjectView } from '../api';
import { toast } from '../ui';
import { FullPicture } from './FullPicture';

const label = (q: Question, v: string) => (v === '__none' ? q.none ?? 'None of them' : q.options.find(o => o.v === v)?.label ?? v);
function answerText(q: Question, a: InterviewView['answers'][string] | undefined) {
  if (!a) return '';
  if (a.deferred && !isAnswered(a)) return 'Later';
  if (Array.isArray(a.value)) { const v = a.value.filter(x => x !== '__none'); return v.length ? v.map(x => label(q, x)).join(', ') : q.none ?? 'None'; }
  return typeof a.value === 'string' ? label(q, a.value) : '';
}

export function InterviewStage({ p, meta, jump, onConflicts }: { p: ProjectView; meta: Meta; jump: string | null; onConflicts: () => void }) {
  const [iv, setIv] = useState<InterviewView | null>(null);
  const [qid, setQid] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [explain, setExplain] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const settled = (v: InterviewView, q: Question) => isAnswered(v.answers[q.id]) || !!v.answers[q.id]?.deferred;
  const inS = useMemo(() => iv?.questions.filter(q => q.inScope) ?? [], [iv]);

  useEffect(() => {
    api.interview(p.id).then(v => {
      setIv(v);
      const target = jump && v.questions.find(q => q.inScope && q.id === jump);
      if (jump === '__review') { setQid(null); setReview(true); }
      else if (target) { setQid(target.id); setReview(false); }
      else { const open = v.questions.find(q => q.inScope && !settled(v, q)); setQid(open?.id ?? null); setReview(!open); }
    }).catch(e => toast(e.message));
  }, [p.id, jump]);

  const q = inS.find(x => x.id === qid) ?? null;
  const advance = (v: InterviewView, fromId: string) => {
    const qs = v.questions.filter(x => x.inScope);
    const i = qs.findIndex(x => x.id === fromId);
    const next = qs.slice(i + 1).find(x => !settled(v, x)) ?? qs.find(x => !settled(v, x));
    setQid(next?.id ?? null);
    if (!next) { setReview(true); scrollTo({ top: 0 }); }
  };

  const save = useCallback(async (value: string | string[], move: boolean) => {
    if (!q || busy) return;
    setBusy(true);
    try { const v = await api.answer(p.id, q.id, value); setIv(v); if (move) advance(v, q.id); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  }, [q, busy, p.id]);

  const pick = (v: string) => {
    if (!q || !iv) return;
    if (q.kind === 'one') return save(v, true);
    const a = iv.answers[q.id]?.value;
    let cur = Array.isArray(a) ? [...a] : [];
    if (v === '__none') cur = cur.includes('__none') ? [] : ['__none'];
    else { cur = cur.filter(x => x !== '__none'); cur = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]; }
    if (cur.length) save(cur, false);
    else api.clear(p.id, q.id).then(setIv).catch(e => toast(e.message));
  };
  const defer = async () => {
    if (!q) return;
    try { const v = await api.defer(p.id, q.id); setIv(v); advance(v, q.id); } catch (e) { toast((e as Error).message); }
  };
  const askExplain = async () => {
    if (!q) return;
    if (explain[q.id] && explain[q.id] !== '…') return setExplain(x => { const y = { ...x }; delete y[q.id]; return y; });
    setExplain(x => ({ ...x, [q.id]: '…' }));
    try { const r = await api.explain(p.id, q.id); setExplain(x => ({ ...x, [q.id]: r.text })); }
    catch { setExplain(x => ({ ...x, [q.id]: 'Explanation unavailable right now.' })); }
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (review || !q || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (tag === 'BUTTON' && e.key === 'Enter') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        const n = Number(e.key);
        if (n === 0 && q.kind === 'many') { e.preventDefault(); pick('__none'); }
        else if (n >= 1 && n <= q.options.length) { e.preventDefault(); pick(q.options[n - 1].v); }
      } else if (e.key === 'Enter' && q.kind === 'many' && iv && isAnswered(iv.answers[q.id])) { e.preventDefault(); advance(iv, q.id); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (!iv) return <p className="dim">Building your interview…</p>;
  const done = inS.filter(x => settled(iv, x)).length;
  if (review || !q) return <FullPicture p={p} iv={iv} onBack={() => { setReview(false); setQid(inS.find(x => !settled(iv, x))?.id ?? inS[0]?.id ?? null); scrollTo({ top: 0 }); }} onConflicts={onConflicts} />;

  const idx = inS.indexOf(q) + 1;
  const tier = iv.tiers.find(t => t.id === q.tier);
  const a = iv.answers[q.id];
  const sel = (v: string) => (Array.isArray(a?.value) ? a!.value.includes(v) : a?.value === v);
  const prev = inS[idx - 2];
  const exp = explain[q.id];

  return (
    <div className="mvs">
      <div className="row sp" style={{ alignItems: 'end' }}>
        <div>
          <h2>{done === 0 ? "Let's start with what matters most." : done < inS.length / 2 ? <>Good. <span className="g">Keep going.</span></> : 'Nearly there.'}</h2>
          <p className="lead">{inS.length} questions instead of a grid of every person against every record. I fill in the rest from your answers, and you check the full picture at the end.</p>
        </div>
        <span className="note mono">{done}/{inS.length} answered</span>
      </div>

      <div className="tiers">
        {iv.tiers.map(t => {
          const tq = inS.filter(x => x.tier === t.id), td = tq.filter(x => settled(iv, x)).length;
          return (
            <div key={t.id} className={`tier ${t.id === q.tier ? 'on' : ''} ${tq.length && td === tq.length ? 'done' : ''} ${tq.length ? '' : 'off'}`}>
              <strong>{t.name}<i>{tq.length ? `${td}/${tq.length}` : 'not needed'}</i></strong>
              <div className="bar2"><u style={{ width: `${tq.length ? Math.round((100 * td) / tq.length) : 0}%` }} /></div>
            </div>
          );
        })}
      </div>

      <div className="iv">
        <div className="ask qcard" aria-live="polite">
          <div className="who"><span className="dot">S</span>SpecForge · {tier?.name.toLowerCase()} · question {idx} of {inS.length}</div>
          <h3>{q.text}</h3>
          <p className="why">{q.why}</p>
          {q.kind === 'many' && <p className="note" style={{ marginTop: 10 }}>Pick all that apply.</p>}
          <div className="answers" role={q.kind === 'one' ? 'radiogroup' : 'group'} aria-label={q.text}>
            {q.options.map((o, i) => (
              <button key={o.v} className={`ans ${sel(o.v) ? 'on' : ''}`} disabled={busy} role={q.kind === 'one' ? 'radio' : 'checkbox'} aria-checked={sel(o.v)} onClick={() => pick(o.v)}>
                <kbd>{q.kind === 'many' && sel(o.v) ? '✓' : i + 1}</kbd><span>{o.label}</span>
              </button>
            ))}
            {q.kind === 'many' && (
              <button className={`ans none ${sel('__none') ? 'on' : ''}`} disabled={busy} role="checkbox" aria-checked={sel('__none')} onClick={() => pick('__none')}>
                <kbd>{sel('__none') ? '✓' : 0}</kbd><span>{q.none ?? 'None of them'}</span>
              </button>
            )}
          </div>
          {exp && <div className="exp">{exp === '…' ? <span className="spin" /> : exp}</div>}
          <div className="foot">
            {prev && <button className="btn ghost small" onClick={() => setQid(prev.id)}>← Back</button>}
            {q.kind === 'many' && <button className="btn small" disabled={!isAnswered(a)} onClick={() => advance(iv, q.id)}>Continue →</button>}
            {iv.canDefer && !isAnswered(a) && <button className="linkb" onClick={defer}>Ask me in a later sprint</button>}
            <span style={{ flex: 1 }} />
            {meta.llm && <button className="linkb" onClick={askExplain}>Explain this</button>}
            <button className="linkb" onClick={() => { setReview(true); scrollTo({ top: 0 }); }}>See the full picture</button>
          </div>
        </div>
        <aside className="log">
          <div className="label">Your answers</div>
          {done === 0 && <p className="empty">Nothing yet.</p>}
          {iv.tiers.map(t => {
            const items = inS.filter(x => x.tier === t.id && (settled(iv, x) || x.id === q.id));
            if (!items.length) return null;
            return (
              <Fragment key={t.id}>
                <h4>{t.name}</h4>
                {items.map(x => {
                  const ax = iv.answers[x.id];
                  return (
                    <button key={x.id} className={`li ${x.id === q.id ? 'cur' : ''} ${ax?.deferred && !isAnswered(ax) ? 'skip' : ''}`} onClick={() => setQid(x.id)}>
                      {x.text}{x.id === q.id && !settled(iv, x) ? null : <b>{answerText(x, ax)}</b>}
                    </button>
                  );
                })}
              </Fragment>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
