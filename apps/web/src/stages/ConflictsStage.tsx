// Stage 4: answers that contradict each other or the security rules.
import { useEffect, useState } from 'react';
import { api, type ConflictsView, type ProjectView } from '../api';
import { toast } from '../ui';

const SEV: Record<string, string> = { high: 'serious', medium: 'check', low: 'minor' };

export function ConflictsStage({ p, onFix, onInterview, onSpec }: { p: ProjectView; onFix: (questionId: string | null) => void; onInterview: () => void; onSpec: () => void }) {
  const [cv, setCv] = useState<ConflictsView | null>(null);
  useEffect(() => { api.conflicts(p.id).then(setCv).catch(e => toast(e.message)); }, [p.id]);
  if (!cv) return <p className="dim">Checking your answers…</p>;
  const c = cv.conflicts;
  const count = (s: string) => c.filter(x => x.severity === s).length;
  return (
    <div className="mvs">
      <h2>{c.length ? <>{c.length} thing{c.length > 1 ? 's' : ''} to look at <span className="g">before you build.</span></> : <>No contradictions. <span className="g">Your answers hold together.</span></>}</h2>
      <p className="lead">I check your answers against each other and against the security rules: people editing more than they can see, outside customers approving their own records, role hand-outs that let someone make themselves an admin, and data crossing between organisations.</p>
      <div className="stats">
        <div className={`stat ${count('high') ? 'hot' : ''}`}><b>{count('high')}</b><span>serious</span></div>
        <div className="stat"><b>{count('medium')}</b><span>worth a look</span></div>
        <div className="stat"><b>{count('low')}</b><span>minor</span></div>
        <div className="stat"><b>{cv.progress.open}</b><span>questions open</span></div>
      </div>
      <div className="stack" style={{ marginTop: 18, gap: 10 }}>
        {c.map((x, i) => (
          <div key={x.code + i} className="conf">
            <span className={`sev ${x.severity}`}>{SEV[x.severity]}</span>
            <div><p>{x.text}</p><p className="note" style={{ marginTop: 6 }}>Suggested fix: {x.fix}</p></div>
            <button className="btn ghost small" onClick={() => onFix(x.questionId)}>Fix it</button>
          </div>
        ))}
      </div>
      <div className="row sp" style={{ marginTop: 24 }}>
        <button className="btn ghost" onClick={onInterview}>← Interview</button>
        {p.isSample
          ? <button className="btn" onClick={onSpec}>Write the spec →</button>
          : <button className="btn" disabled title="Spec is shown for the three sample projects in this release">Write the spec → <span className="note" style={{ color: 'inherit' }}>(samples only)</span></button>}
      </div>
    </div>
  );
}
