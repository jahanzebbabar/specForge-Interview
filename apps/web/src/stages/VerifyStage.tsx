// Stage 6 preview: the access tests the policy implies, as in the MVS prototype.
import { useEffect, useState } from 'react';
import { api, type ProjectView, type SpecView } from '../api';
import { toast } from '../ui';

const TARGET: Record<string, string> = { any: 'any record', 'other-user': "someone else's record", 'other-tenant': "another organisation's record", own: 'their own record' };

export function VerifyStage({ p, onSpec }: { p: ProjectView; onSpec: () => void }) {
  const [sv, setSv] = useState<SpecView | null>(null);
  useEffect(() => { api.spec(p.id).then(setSv).catch(e => toast(e.message)); }, [p.id]);
  if (!sv) return <p className="dim">Generating the tests…</p>;
  const m = p.model;
  const name = (id: string) => m.roles.find(r => r.id === id)?.name || m.entities.find(e => e.id === id)?.name || id;
  const tests = sv.policy.tests;
  return (
    <div className="mvs">
      <h2>The spec becomes the test. <span className="g">Planned for the full system.</span></h2>
      <p className="lead">Every rule implies an attempt that must fail. SpecForge already writes these attempts. In the full system they run against the built app with two organisations, an attacker and a victim, the way we tested the Bolt, Lovable and Claude builds.</p>
      <div className="banner warn">Running these against a live app is designed, not built yet. Generating them works now.</div>
      <div className="card" style={{ marginTop: 18 }}>
        <div className="row sp"><h3>{tests.length} attempts that must fail</h3><span className="note mono">first 60</span></div>
        <div className="scroll" style={{ marginTop: 12 }}>
          <table className="t">
            <thead><tr><th>Id</th><th>Who tries</th><th>To do</th><th>On</th><th>Must</th></tr></thead>
            <tbody>
              {tests.slice(0, 60).map(t => (
                <tr key={t.id}>
                  <td className="mono">{t.id}</td>
                  <td>{name(t.actor)}</td>
                  <td>{t.action === 'read' ? 'view' : t.action === 'update' ? (t.field ? 'change ' + t.field.replace(/_/g, ' ') + ' on' : 'edit') : t.action.replace(/_/g, ' ')} {name(t.entity).toLowerCase()}</td>
                  <td>{TARGET[t.target] || t.target}</td>
                  <td>{t.expect === 'deny' ? 'be refused' : 'leave it unchanged'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="row sp" style={{ marginTop: 24 }}><button className="btn ghost" onClick={onSpec}>← Spec</button><span /></div>
    </div>
  );
}
