// M6 Conflict detection. Checks the derived decisions (answers plus matrix
// overrides) against each other and against the rule catalogue: writes wider
// than reads, cross-organisation scopes, self-approval, mass assignment,
// privilege escalation, orphaned data and public links to sensitive fields.
import { deriveDecisions, interviewSource } from './decisions.js';
import { CRUD } from './model.js';
import { actPhrase, article, human, plural } from './text.js';
import type { ProjectState } from './types.js';

export type Severity = 'high' | 'medium' | 'low';
export interface Conflict {
  severity: Severity; code: string; text: string; fix: string;
  /** Cells involved; the first one decides where "Fix it" goes. */
  cells: string[];
  /** Interview question to revisit, if the first cell came from one. */
  questionId: string | null;
  /** Catalogue rule the conflict breaks. */
  rule: string;
}

const RANK: Record<string, number> = { none: 0, own: 1, tenant: 2, all: 3 };
const RISKY = /approve|refund|mark|transfer|assign|verify|grade/;
const MONEY_OR_CONTROL = /status|owner|role|price|amount|total|paid/;

export function findConflicts(s: ProjectState): Conflict[] {
  const { model, settings } = s;
  const d = deriveDecisions(s);
  const val = (id: string) => d[id]?.value;
  const out: Conflict[] = [];
  const add = (severity: Severity, code: string, rule: string, text: string, cells: string[], fix: string) =>
    out.push({ severity, code, rule, text, cells, fix, questionId: d[cells[0]]?.by === 'override' ? null : interviewSource(cells[0]) });
  const lc = (x: string) => x.toLowerCase();

  for (const e of model.entities) {
    if (settings.tenancy === 'multi' && val(`TEN:${e.id}`) === 'yes')
      add('high', 'C-TENANT', 'AC-TEN', `${plural(e.name)} can be seen across organisations. That is only right if this data is truly meant to be shared.`, [`TEN:${e.id}`], 'Keep it private to each organisation unless sharing is the point.');

    for (const r of model.roles) {
      const sc = (a: string) => val(`OBJ:${r.id}:${e.id}:${a}`) as string | undefined;
      const read = sc('read');
      for (const a of ['update', 'delete']) {
        const w = sc(a);
        if (read !== undefined && w !== undefined && RANK[w] > RANK[read])
          add('medium', 'C-WRITE-WITHOUT-READ', 'AC-OBJ', `${r.name} can ${a === 'update' ? 'edit' : a} ${plural(lc(e.name))} they are not allowed to see.`, [`OBJ:${r.id}:${e.id}:${a}`, `OBJ:${r.id}:${e.id}:read`], `Limit ${a === 'update' ? 'editing' : 'deleting'} to what they can see.`);
      }
      if (settings.tenancy === 'multi' && r.kind !== 'admin') {
        for (const a of CRUD) if (sc(a) === 'all')
          add('high', 'C-GLOBAL-SCOPE', 'AC-TEN', `${r.name} can ${a === 'read' ? 'see' : a === 'update' ? 'edit' : a} ${plural(lc(e.name))} in every organisation, not just their own.`, [`OBJ:${r.id}:${e.id}:${a}`], 'Limit it to their own organisation unless they are your own platform staff.');
      }
      if (e.parent && read !== undefined) {
        const pr = val(`OBJ:${r.id}:${e.parent}:read`) as string | undefined;
        const pName = model.entities.find(x => x.id === e.parent)?.name ?? '';
        if (pr !== undefined && RANK[read] > RANK[pr])
          add('medium', 'C-CHAIN', 'AC-OBJ', `${r.name} can see more ${plural(lc(e.name))} than the ${plural(lc(pName))} they belong to.`, [`OBJ:${r.id}:${e.id}:read`, `OBJ:${r.id}:${e.parent}:read`], 'Usually what is inside something follows the same access as the thing itself.');
      }
      for (const act of e.actions) {
        const f = val(`FLOW:${r.id}:${e.id}:${act}`);
        if (r.kind === 'external' && (f === 'own' || f === 'tenant' || f === 'all') && RISKY.test(act))
          add('high', 'C-SELF-APPROVAL', 'AC-FLOW', `${r.name} can ${actPhrase(act, article(lc(e.name)))}${f === 'own' ? ', even one about themselves' : ''}. An outside customer approving or settling their own records is how fraud happens.`, [`FLOW:${r.id}:${e.id}:${act}`], 'Let only staff do this.');
      }
      const fw = val(`FLDW:${r.id}:${e.id}`);
      if (Array.isArray(fw) && r.kind === 'external' && fw.some(x => MONEY_OR_CONTROL.test(x)))
        add('high', 'C-MASS-ASSIGN', 'AC-FLD-W', `${r.name} can change ${article(lc(e.name))}'s ${fw.filter(x => x !== '__none').map(human).join(', ')}.`, [`FLDW:${r.id}:${e.id}`], 'Outside customers should not set status, ownership or money fields.');
    }
    const reach = (a: string) => model.roles.some(r => (val(`OBJ:${r.id}:${e.id}:${a}`) ?? 'none') !== 'none');
    const decided = (a: string) => model.roles.every(r => val(`OBJ:${r.id}:${e.id}:${a}`) !== undefined);
    for (const a of ['create', 'read']) if (model.roles.length && decided(a) && !reach(a))
      add('low', 'C-ORPHAN', 'AC-OBJ', `Nobody can ${a === 'read' ? 'see' : a} ${plural(lc(e.name))}, so they cannot be used.`, model.roles.map(r => `OBJ:${r.id}:${e.id}:${a}`), 'Give at least one role this, or remove it from the model.');
    if (val(`PUB:${e.id}`) === 'yes' && e.fields.some(f => f.sensitive))
      add('medium', 'C-PUBLIC-SENSITIVE', 'AC-PUB', `${plural(e.name)} can be opened from a shared link and hold private fields (${e.fields.filter(f => f.sensitive).map(f => human(f.name)).join(', ')}).`, [`PUB:${e.id}`], 'Make sure the shared view leaves those fields out.');
  }
  const admins = model.roles.filter(x => x.kind === 'admin').map(x => x.id);
  for (const r of model.roles) {
    const g = val(`PRIV:${r.id}`);
    if (!Array.isArray(g)) continue;
    if (r.kind === 'external' && g.some(x => x !== '__none'))
      add('high', 'C-EXTERNAL-GRANTS', 'AC-PRIV', `${r.name}, an outside customer, can invite people and hand out roles.`, [`PRIV:${r.id}`], 'Let only staff or admins invite people.');
    if (r.kind !== 'admin' && g.some(x => admins.includes(x)))
      add('high', 'C-ESCALATION', 'AC-PRIV', `${r.name} can make someone an admin, including a friend or a second account of their own.`, [`PRIV:${r.id}`], 'Only admins should create admins.');
  }
  const sev: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => sev[a.severity] - sev[b.severity]);
}
