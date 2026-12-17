import { useEffect, useState } from 'react';
import type { DomainModel } from '@specforge/core';
import { api, type MatrixCell, type ProjectView, type ReviewView } from '../api';
import { toast } from '../ui';

const SCOPE: Record<string, string> = { none: 'No', own: 'Own', tenant: 'Org', all: 'All' };
const SCOPE_LONG: Record<string, string> = { none: 'Not allowed', own: 'Only their own / assigned', tenant: 'Anything in their organisation', all: 'Anything, everywhere' };

function flagText(cell: string, value: string | string[], m: DomainModel): [string, string] {
  const [k, a, b, c] = cell.split(':');
  const role = (id: string) => m.roles.find(r => r.id === id)?.name ?? id;
  const ent = (id: string) => m.entities.find(e => e.id === id)?.name ?? id;
  const list = (v: string | string[], f: (x: string) => string = x => x.replace(/_/g, ' ')) => (Array.isArray(v) ? (v[0] === '__none' ? 'nothing' : v.map(f).join(', ')) : v);
  switch (k) {
    case 'TEN': return [`${ent(a)} · other organisations`, value === 'yes' ? 'Shared across organisations (deliberate)' : 'Never visible to another organisation'];
    case 'PRIV': return [`${role(a)} · can grant roles`, list(value, role)];
    case 'DEF': return ['New accounts (invite or sign-up)', value === 'none' ? 'No access until a role is set' : `Start as ${role(String(value))}`];
    case 'FLDW': return [`${role(a)} · locked fields of ${ent(b)}`, `May change: ${list(value)}`];
    case 'FLDR': return [`${role(a)} · private fields of ${ent(b)}`, `May see: ${list(value)}`];
    case 'PUB': return [`${ent(a)} · shared links`, value === 'yes' ? 'Open by revocable link' : 'No public access'];
    case 'ATTR': return [`${role(a)} · final ${ent(b)}`, value === 'no' ? 'Locked once final' : 'Still editable when final'];
    case 'SOD': return [`${ent(a)} · ${b.replace(/_/g, ' ')}`, value === 'yes' ? 'Needs a second person' : 'One person is enough'];
    case 'REV': return ['Removing people', value === 'yes' ? 'Access ends immediately' : 'At next sign-in'];
    case 'ADM': return ['Admin actions', value === 'yes' ? 'Re-authenticate first' : 'No extra step'];
    default: return [cell, String(value)] as [string, string];
  }
}

export function ReviewStage({ p, onInterview }: { p: ProjectView; onInterview: () => void }) {
  const [rv, setRv] = useState<ReviewView | null>(null);
  useEffect(() => { api.review(p.id).then(setRv).catch(e => toast(e.message)); }, [p.id]);
  if (!rv) return <p className="dim">Deriving decisions…</p>;

  const m = p.model;
  const scopes = p.settings.tenancy === 'multi' ? ['none', 'own', 'tenant', 'all'] : ['none', 'own', 'all'];
  const set = async (c: MatrixCell, v: string) => {
    try { setRv(await api.override(p.id, c.cell, v === '__reset' ? null : v)); toast(v === '__reset' ? 'Back to the derived decision.' : 'Saved as your own decision.'); }
    catch (e) { toast((e as Error).message); }
  };
  const nOver = Object.keys(rv.overrides).length;

  return (
    <div className="stack" style={{ gap: 22 }}>
      <section className="hero" style={{ paddingBottom: 6 }}>
        <div className="row sp">
          <h2>The full picture <span className="g">derived from your answers</span></h2>
          <div className="row">
            <button className="btn ghost sm" onClick={onInterview}>Back to interview</button>
            <a className="btn sm" href={api.exportUrl(p.id)} download={`${(p.name || 'specforge').replace(/\W+/g, '-')}-decisions.json`}>Export decisions (JSON)</a>
          </div>
        </div>
        <p className="lead">Every person, thing and action now has a decision. Anything you change here is recorded as your own decision, outlined in orange, and kept even if you change an interview answer later.</p>
        <div className="row">
          <span className={rv.undecided.length ? 'warn' : 'ok'}>{rv.undecided.length ? `${rv.undecided.length} cells still undecided (their questions are open or parked)` : 'Every cell is decided'}</span>
          <span className="dim">·</span><span className="note">{nOver} changed by you</span>
          {rv.gate.reason && <><span className="dim">·</span><span className={rv.gate.ok ? 'note' : 'err'}>{rv.gate.reason}</span></>}
        </div>
        <div className="legend">{scopes.map(s => <span key={s}><b className={`sc-${s}`}>{SCOPE[s]}</b> {SCOPE_LONG[s]}</span>)}</div>
      </section>

      {rv.matrix.map(t => {
        const e = m.entities.find(x => x.id === t.entity)!;
        return (
          <div className="card stack" key={t.entity}>
            <div className="row sp"><h3>{e.name}</h3><span className="hint">{e.ownedBy ? `owned by ${m.roles.find(r => r.id === e.ownedBy)?.name}` : ''}{e.parent ? ` · belongs to ${m.entities.find(x => x.id === e.parent)?.name}` : ''}</span></div>
            <div className="scroll">
              <table className="mx">
                <thead><tr><th>Role</th>{t.actions.map(a => <th key={a}>{a === 'read' ? 'view' : a === 'update' ? 'edit' : a.replace(/_/g, ' ')}</th>)}</tr></thead>
                <tbody>
                  {t.rows.map(r => (
                    <tr key={r.role}>
                      <td>{m.roles.find(x => x.id === r.role)?.name}</td>
                      {r.cells.map(c => {
                        const v = typeof c.value === 'string' ? c.value : '';
                        return (
                          <td key={c.cell}>
                            <select aria-label={`${r.role} ${c.action} ${t.entity}`} title={c.questionId ? `Decided by question ${c.questionId}` : ''}
                              className={`${c.by === 'override' ? 'ovr' : ''} ${!v ? 'und' : ''} sc-${v}`} value={v || ''} onChange={x => set(c, x.target.value)}>
                              {!v && <option value="" disabled>?</option>}
                              {scopes.map(s => <option key={s} value={s}>{SCOPE[s]}</option>)}
                              {c.by === 'override' && <option value="__reset">↺ derived</option>}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      <div className="card stack">
        <h3>Other decisions</h3>
        <p className="note">Organisation boundaries, roles, field rules, links and hardening. Change these by changing the interview answer.</p>
        <div className="flags">
          {rv.flags.map(f => {
            const [what, val] = flagText(f.cell, f.value, m);
            return <div className="flag" key={f.cell}><span>{what}</span><span className="note">{val}</span><span className="mono dim" style={{ fontSize: 12 }}>{f.questionId}</span></div>;
          })}
        </div>
      </div>
      <p className="hint">Next stages (conflict checks, the SRS and policy export, and verification against the built app) take these decisions as input.</p>
    </div>
  );
}
