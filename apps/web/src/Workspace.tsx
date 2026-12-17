import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type Meta, type ProjectView } from './api';
import { toast } from './ui';
import { IdeaStage } from './stages/IdeaStage';
import { ModelStage } from './stages/ModelStage';
import { InterviewStage } from './stages/InterviewStage';
import { ConflictsStage } from './stages/ConflictsStage';
import { SpecStage } from './stages/SpecStage';
import { VerifyStage } from './stages/VerifyStage';

export type StageKey = 'idea' | 'model' | 'interview' | 'conflicts' | 'spec' | 'verify';
const STAGES: { key: StageKey; n: string; name: string; sub: string; planned?: boolean }[] = [
  { key: 'idea', n: '01', name: 'Idea', sub: 'Describe it, four quick settings' },
  { key: 'model', n: '02', name: 'Model', sub: 'Who uses it, what it stores' },
  { key: 'interview', n: '03', name: 'Interview', sub: 'Most important questions first' },
  { key: 'conflicts', n: '04', name: 'Conflicts', sub: 'Answers that contradict' },
  { key: 'spec', n: '05', name: 'Spec', sub: 'SRS, policy, build prompt' },
  { key: 'verify', n: '06', name: 'Verify', sub: 'Access tests from the policy', planned: true }
];

const reachable = (p: ProjectView, k: string) =>
  k === 'idea' ? true : k === 'model' ? p.ideaValid.ok : k === 'interview' || k === 'conflicts' ? p.modelConfirmed : k === 'spec' || k === 'verify' ? p.modelConfirmed && p.isSample : false;

export function Workspace({ id, meta, onExit }: { id: string; meta: Meta; onExit: () => void }) {
  const [p, setP] = useState<ProjectView | null>(null);
  const [stage, setStage] = useState<StageKey>('idea');
  const [jump, setJump] = useState<string | null>(null);

  useEffect(() => {
    api.project(id).then(v => { setP(v); setStage(v.stage === 1 ? 'idea' : v.stage === 2 ? (v.model.roles.length ? 'model' : 'idea') : 'interview'); })
      .catch(e => { toast(e.message); onExit(); });
  }, [id]);

  useEffect(() => {
    const c = document.getElementById('crumb');
    if (c) c.textContent = p ? '~/' + (p.name || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-') : '';
    return () => { if (c) c.textContent = ''; };
  }, [p?.name]);

  if (!p) return <p className="dim">Loading project…</p>;
  const slot = document.getElementById('steps-slot');
  const idx = STAGES.findIndex(s => s.key === stage);
  const go = (k: StageKey) => { if (reachable(p, k)) { setJump(null); setStage(k); scrollTo({ top: 0 }); } };

  return (
    <>
      {slot && createPortal(
        <nav className="steps" aria-label="Stages">
          {STAGES.map((s, i) => (
            <button key={s.key} className={`step ${s.key === stage ? 'on' : i < idx ? 'done' : ''}`} 
              disabled={!reachable(p, s.key)} onClick={() => go(s.key)}
              title={(s.key === 'spec' || s.key === 'verify') && !p.isSample ? 'Shown for the three sample projects in this release' : s.sub}>
              <b>{i < idx ? '✓' : s.n}</b>{s.name}{s.planned && <span className="pl">planned</span>}{(s.key === 'spec' || s.key === 'verify') && !p.isSample && !s.planned && <span className="pl">samples</span>}
            </button>
          ))}
        </nav>, slot)}
      {stage === 'idea' && <IdeaStage p={p} meta={meta} onChange={setP} onNext={() => setStage('model')} />}
      {stage === 'model' && <ModelStage p={p} meta={meta} onChange={setP} onBack={() => setStage('idea')} onNext={() => setStage('interview')} />}
      {stage === 'interview' && <InterviewStage p={p} meta={meta} jump={jump} onConflicts={() => { setJump(null); setStage('conflicts'); scrollTo({ top: 0 }); }} />}
      {stage === 'spec' && <SpecStage p={p} onConflicts={() => go('conflicts')} onInterview={() => go('interview')} onVerify={() => go('verify')} />}
      {stage === 'verify' && <VerifyStage p={p} onSpec={() => go('spec')} />}
      {stage === 'conflicts' && <ConflictsStage p={p} onSpec={() => go('spec')} onFix={qid => { setJump(qid ?? '__review'); setStage('interview'); scrollTo({ top: 0 }); }} onInterview={() => { setJump(null); setStage('interview'); scrollTo({ top: 0 }); }} />}
    </>
  );
}
