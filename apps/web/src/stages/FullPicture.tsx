// "Here's the full picture": every person against every record, filled in
// from the interview answers; any cell can be changed (recorded as an override).
import { useEffect, useState } from 'react';
import { actPhrase, isAnswered } from '@specforge/core';
import { api, type InterviewView, type MatrixCell, type ProjectView, type ReviewView } from '../api';
import { toast } from '../ui';

const SCOPE_LABEL: Record<string, string> = { none: 'No', own: 'Their own', tenant: 'Whole org', all: 'Everything' };
const COLS: [string, string][] = [['read', 'View'], ['update', 'Edit'], ['create', 'Create'], ['delete', 'Delete']];

export function FullPicture({ p, iv, onBack, onConflicts }: { p: ProjectView; iv: InterviewView; onBack: () => void; onConflicts: () => void }) {
  const [rv, setRv] = useState<ReviewView | null>(null);
  useEffect(() => { api.review(p.id).then(setRv).catch(e => toast(e.message)); }, [p.id, iv]);

  const m = p.model;
  const multi = p.settings.tenancy === 'multi';
  const scopes = multi ? ['none', 'own', 'tenant', 'all'] : ['none', 'own', 'all'];
  const inS = iv.questions.filter(q => q.inScope);
  const deferred = inS.filter(q => iv.answers[q.id]?.deferred && !isAnswered(iv.answers[q.id])).length;
  const left = inS.filter(q => !isAnswered(iv.answers[q.id])).length;

  const set = async (c: MatrixCell, v: string) => {
    try { setRv(await api.override(p.id, c.cell, v)); toast('Saved as your decision.'); }
    catch (e) { toast((e as Error).message); }
  };

  return (
    <div className="mvs">
      <div className="row sp" style={{ alignItems: 'end' }}>
        <div>
          <h2>Here's the full picture. <span className="g">Change any cell that's wrong.</span></h2>
          <p className="lead">Every person against every record, filled in from your answers. Cells you change are outlined and recorded in the spec as your decision.</p>
        </div>
        <div className="row"><button className="btn ghost" onClick={onBack}>← Back to questions</button><button className="btn" onClick={onConflicts}>Check for conflicts →</button></div>
      </div>
      {left
        ? <div className="banner warn">{left - deferred} question{left - deferred === 1 ? '' : 's'} still open{deferred ? `, ${deferred} parked for later` : ''}. Undecided cells show "Not decided". <button className="linkb" onClick={onBack}>Answer them</button></div>
        : <div className="banner okb">Every question answered. Nothing is undecided.</div>}
      {!rv ? <p className="note" style={{ marginTop: 20 }}>Filling in the grid…</p> : (
        <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
          <div>
            {rv.matrix.map(em => {
              const e = m.entities.find(x => x.id === em.entity)!;
              const parent = e.parent ? m.entities.find(x => x.id === e.parent)?.name : null;
              return (
                <div key={em.entity} className="card ent">
                  <div className="row sp"><h3>{e.name}</h3><span className="note mono">{parent ? `belongs to ${parent}` : ''}</span></div>
                  <div className="scroll" style={{ marginTop: 10 }}>
                    <table className="mx">
                      <thead><tr><th>Who</th>{COLS.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
                      <tbody>
                        {em.rows.map(row => {
                          const r = m.roles.find(x => x.id === row.role)!;
                          return (
                            <tr key={row.role}>
                              <td>{r.name}</td>
                              {COLS.map(([a, l]) => {
                                const c = row.cells.find(x => x.action === a)!;
                                const v = typeof c.value === 'string' ? c.value : '';
                                return (
                                  <td key={a}>
                                    <select className={`${c.by === 'override' ? 'ov' : ''} ${v === 'none' ? 'no' : ''}`} aria-label={`${r.name} ${l} ${e.name}`} value={v} onChange={ev => set(c, ev.target.value)}>
                                      {!v && <option value="">Not decided</option>}
                                      {scopes.map(s => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
                                    </select>
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
          <div>
            <div className="card">
              <h3>Sensitive actions</h3>
              <div className="scroll" style={{ marginTop: 10 }}>
                <table className="t"><tbody>
                  {rv.matrix.flatMap(em => {
                    const e = m.entities.find(x => x.id === em.entity)!;
                    return e.actions.map(act => {
                      const who = em.rows.filter(row => { const c = row.cells.find(x => x.action === act); return (c?.value ?? 'none') !== 'none'; })
                        .map(row => m.roles.find(r => r.id === row.role)!.name);
                      return <tr key={e.id + act}><td>{actPhrase(act, e.name.toLowerCase())}</td><td>{who.length ? who.join(', ') : <span className="note">Nobody</span>}</td></tr>;
                    });
                  })}
                  {!m.entities.some(e => e.actions.length) && <tr><td className="note">No special actions in this model.</td></tr>}
                </tbody></table>
              </div>
              <p className="note" style={{ marginTop: 10 }}>Change these in the interview.</p>
            </div>
            <div className="card" style={{ marginTop: 16 }}>
              <h3>What the labels mean</h3>
              <p className="note" style={{ marginTop: 8, color: 'var(--mute)' }}>
                <b>Their own</b>: only records that belong or are assigned to them. {multi && <><b>Whole org</b>: anything in their own {m.tenant || 'organisation'}. </>}<b>Everything</b>: {multi ? 'across all organisations, which is rarely right.' : 'all records.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
