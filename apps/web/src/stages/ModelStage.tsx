import { useEffect, useRef, useState } from 'react';
import { slug, type DomainModel, type Entity, type Role, type RoleKind } from '@specforge/core';
import { api, type Meta, type ModelIssue, type ProjectView } from '../api';
import { toast, useDebounced } from '../ui';
import { OwnershipGraph } from './Graph';

const KINDS: { v: RoleKind; label: string }[] = [{ v: 'admin', label: 'Admin' }, { v: 'staff', label: 'Staff' }, { v: 'external', label: 'Outside user' }];
const SOURCE: Record<string, string> = { claude: 'Drafted by Claude', offline: 'Drafted offline (keywords)', sample: 'Reviewed sample', manual: 'Written by you' };

export function ModelStage({ p, onChange, onBack, onNext }: { p: ProjectView; meta: Meta; onChange: (p: ProjectView) => void; onBack: () => void; onNext: () => void }) {
  const [m, setM] = useState<DomainModel>(p.model);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const debounced = useDebounced(m, 600);

  useEffect(() => {
    if (!dirty.current) return;
    dirty.current = false;
    api.saveModel(p.id, debounced).then(v => { onChange(v); }).catch(e => toast(e.message));
  }, [debounced]);

  const edit = (fn: (draft: DomainModel) => void) => {
    const next = structuredClone(m);
    fn(next);
    dirty.current = true;
    setM(next);
  };
  const renameRole = (r: Role, name: string) => edit(d => {
    const nid = slug(name);
    for (const e of d.entities) if (e.ownedBy === r.id) e.ownedBy = nid;
    const x = d.roles.find(y => y.id === r.id)!; x.name = name; x.id = nid;
  });
  const renameEntity = (e: Entity, name: string) => edit(d => {
    const nid = slug(name);
    for (const x of d.entities) if (x.parent === e.id) x.parent = nid;
    const x = d.entities.find(y => y.id === e.id)!; x.name = name; x.id = nid;
  });
  const fix = (i: ModelIssue) => edit(d => {
    const f = d.entities.find(e => e.id === i.entity)?.fields.find(x => x.name === i.field);
    if (f && i.code === 'UNMARKED_PROTECTED') f.protected = true;
    if (f && i.code === 'UNMARKED_SENSITIVE') f.sensitive = true;
  });

  const confirm = async () => {
    setBusy(true);
    try {
      if (dirty.current) { dirty.current = false; onChange(await api.saveModel(p.id, m)); }
      onChange(await api.confirm(p.id));
      onNext();
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };

  const errors = p.modelIssues.filter(i => i.severity === 'error');
  const warnings = p.modelIssues.filter(i => i.severity === 'warning');

  return (
    <div className="stack" style={{ gap: 24 }}>
      <section className="hero">
        <div className="row sp">
          <h2>Who uses it, and what it stores</h2>
          {p.modelSource && <span className={`badge ${p.modelSource}`}>{SOURCE[p.modelSource]}</span>}
        </div>
        <p className="lead">Fix anything that is wrong. Names, owners and locked or private fields decide which questions you are asked next. Nothing here grants anyone access yet.</p>
      </section>

      {(errors.length > 0 || warnings.length > 0) && (
        <div className="card stack">
          <h3>Checks on your model <span className="dim mono" style={{ fontSize: 13 }}>{errors.length} to fix · {warnings.length} to consider</span></h3>
          <div className="issues">
            {[...errors, ...warnings].map((i, k) => (
              <div key={k} className={`issue ${i.severity}`}>
                <b>{i.severity === 'error' ? 'FIX' : 'CHECK'}</b>
                <span style={{ flex: 1 }}>{i.message}{i.ref && <span className="dim mono" style={{ fontSize: 12 }}> · {i.ref}</span>}</span>
                {(i.code === 'UNMARKED_PROTECTED' || i.code === 'UNMARKED_SENSITIVE') && <button className="btn sm" onClick={() => fix(i)}>Mark it</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid2">
        <div className="stack">
          <div className="card stack">
            <div className="row sp"><h3>App and organisation</h3></div>
            <div className="row" style={{ alignItems: 'end' }}>
              <label className="f" style={{ flex: 1 }}>App name<input type="text" value={m.appName} onChange={e => edit(d => { d.appName = e.target.value; })} /></label>
              {p.settings.tenancy === 'multi' && (
                <label className="f" style={{ flex: 1 }}>Each customer organisation is a…<input type="text" placeholder="Company, Clinic, Agency" value={m.tenant ?? ''} onChange={e => edit(d => { d.tenant = e.target.value || null; })} /></label>
              )}
            </div>
          </div>

          <div className="card stack">
            <div className="row sp"><h3>People ({m.roles.length})</h3><button className="btn sm" disabled={m.roles.length >= 12} onClick={() => edit(d => { d.roles.push({ id: 'new_role_' + d.roles.length, name: 'New role ' + (d.roles.length + 1), kind: 'staff', description: '' }); })}>Add role</button></div>
            {m.roles.map((r, i) => (
              <div className="ed-role" key={i}>
                <input type="text" aria-label="Role name" value={r.name} onChange={e => renameRole(r, e.target.value)} />
                <select aria-label="Role kind" value={r.kind} onChange={e => edit(d => { d.roles.find(x => x.id === r.id)!.kind = e.target.value as RoleKind; })}>
                  {KINDS.map(k => <option key={k.v} value={k.v}>{k.label}</option>)}
                </select>
                <input type="text" aria-label="Role description" placeholder="What they do" value={r.description} onChange={e => edit(d => { d.roles.find(x => x.id === r.id)!.description = e.target.value; })} />
                <button className="xbtn" aria-label={`Remove ${r.name}`} onClick={() => edit(d => { d.roles = d.roles.filter(x => x.id !== r.id); for (const e of d.entities) if (e.ownedBy === r.id) e.ownedBy = null; })}>×</button>
              </div>
            ))}
          </div>

          <div className="card stack">
            <div className="row sp"><h3>Things it stores ({m.entities.length})</h3><button className="btn sm" disabled={m.entities.length >= 20} onClick={() => edit(d => { d.entities.push({ id: 'new_thing_' + d.entities.length, name: 'New thing ' + (d.entities.length + 1), description: '', parent: null, ownedBy: null, shareable: false, hasStatus: false, fields: [], actions: [] }); })}>Add thing</button></div>
            {m.entities.map((e, i) => <EntityEditor key={i} e={e} m={m} edit={edit} rename={n => renameEntity(e, n)} />)}
          </div>
        </div>

        <div className="stack sticky">
          <div className="card stack">
            <h3>Ownership</h3>
            <p className="note">Who each record belongs to. This chain is how "only their own" is checked later.</p>
            <OwnershipGraph model={m} />
          </div>
          <div className="card stack">
            <h3>Ready?</h3>
            <p className="note">Confirming builds your interview from this model. You can come back and change it; the interview will update.</p>
            <div className="row">
              <button className="btn" onClick={onBack}>Back to idea</button>
              <button className="btn pri" disabled={busy || !p.canConfirm} onClick={confirm}>{busy ? 'Saving…' : p.modelConfirmed ? 'Continue to interview' : 'Confirm model'}</button>
            </div>
            {!p.canConfirm && <p className="err">Fix the items marked FIX first.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function EntityEditor({ e, m, edit, rename }: { e: Entity; m: DomainModel; edit: (fn: (d: DomainModel) => void) => void; rename: (n: string) => void }) {
  const [field, setField] = useState('');
  const [action, setAction] = useState('');
  const E = (d: DomainModel) => d.entities.find(x => x.id === e.id)!;
  return (
    <div className="ed-ent">
      <div className="head">
        <label className="f">Name<input type="text" value={e.name} onChange={x => rename(x.target.value)} /></label>
        <label className="f">Belongs to
          <select value={e.parent ?? ''} onChange={x => edit(d => { E(d).parent = x.target.value || null; })}>
            <option value="">{m.tenant || 'The organisation'}</option>
            {m.entities.filter(x => x.id !== e.id).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="f">Each record is owned by
          <select value={e.ownedBy ?? ''} onChange={x => edit(d => { E(d).ownedBy = x.target.value || null; })}>
            <option value="">Nobody in particular</option>
            {m.roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <button className="xbtn" aria-label={`Remove ${e.name}`} onClick={() => edit(d => { d.entities = d.entities.filter(x => x.id !== e.id); for (const x of d.entities) if (x.parent === e.id) x.parent = null; })}>×</button>
      </div>
      <div className="row">
        <label className={`tog ${e.shareable ? 'on' : ''}`}><input type="checkbox" checked={e.shareable} onChange={x => edit(d => { E(d).shareable = x.target.checked; })} />Can be shared by link</label>
        <label className={`tog ${e.hasStatus ? 'on' : ''}`}><input type="checkbox" checked={e.hasStatus} onChange={x => edit(d => { E(d).hasStatus = x.target.checked; })} />Has a status</label>
      </div>
      <div className="fields">
        {e.fields.map(f => (
          <div className="frow" key={f.name}>
            <span className="mono">{f.name}</span>
            <label className={`tog ${f.protected ? 'on' : ''}`} title="Users must not set this freely"><input type="checkbox" checked={f.protected} onChange={x => edit(d => { E(d).fields.find(y => y.name === f.name)!.protected = x.target.checked; })} />locked</label>
            <label className={`tog ${f.sensitive ? 'on' : ''}`} title="Private data not everyone may see"><input type="checkbox" checked={f.sensitive} onChange={x => edit(d => { E(d).fields.find(y => y.name === f.name)!.sensitive = x.target.checked; })} />private</label>
            <button className="xbtn" aria-label={`Remove field ${f.name}`} onClick={() => edit(d => { E(d).fields = E(d).fields.filter(y => y.name !== f.name); })}>×</button>
          </div>
        ))}
        <form className="row" onSubmit={x => { x.preventDefault(); const n = slug(field); if (n && !e.fields.some(f => f.name === n)) edit(d => { E(d).fields.push({ name: n, protected: false, sensitive: false }); }); setField(''); }}>
          <input type="text" aria-label={`New field for ${e.name}`} placeholder="Add a field, e.g. due_date" value={field} onChange={x => setField(x.target.value)} style={{ flex: 1 }} />
          <button className="btn sm">Add field</button>
        </form>
      </div>
      <div className="row">
        <span className="note">Actions:</span>
        {e.actions.map(a => <span key={a} className="chip">{a.replace(/_/g, ' ')}<button className="xbtn" style={{ fontSize: 14, padding: 0 }} aria-label={`Remove action ${a}`} onClick={() => edit(d => { E(d).actions = E(d).actions.filter(y => y !== a); })}>×</button></span>)}
        <form className="row" onSubmit={x => { x.preventDefault(); const n = slug(action); if (n && !['create', 'read', 'update', 'delete'].includes(n) && !e.actions.includes(n)) edit(d => { E(d).actions.push(n); }); setAction(''); }}>
          <input type="text" aria-label={`New action for ${e.name}`} placeholder="approve, mark_paid…" value={action} onChange={x => setAction(x.target.value)} style={{ width: 170 }} />
          <button className="btn sm">Add</button>
        </form>
      </div>
    </div>
  );
}
