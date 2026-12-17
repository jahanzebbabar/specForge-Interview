// M5 Decision derivation, review matrix, overrides, progress and methodology
// gating. Every role x entity x action cell is derived from the interview
// answers; the creator reviews the matrix and may override any cell.
import { buildInterview, isAnswered, lowestRole } from './interview.js';
import { CRUD } from './model.js';
import { effectiveLevel } from './settings.js';
import type { Answers, DecisionValue, Decisions, DomainModel, ProjectState, Question } from './types.js';

export const SCOPES = ['none', 'own', 'tenant', 'all'] as const;
export type Scope = typeof SCOPES[number];

const answerOf = (answers: Answers, id: string) => (isAnswered(answers[id]) ? answers[id].value : undefined);

/** Which interview question decides a fine-grained cell ("go to question" in review). */
export function interviewSource(cellId: string): string | null {
  const [k, a, b, c] = cellId.split(':');
  if (k === 'OBJ') return c === 'read' ? `SEE:${a}` : c === 'update' ? `CHANGE:${a}` : c === 'create' ? `CREATE:${b}` : `DELETE:${b}`;
  const map: Record<string, string> = {
    FLOW: `ACT:${b}:${c}`, FLDW: `LOCKED:${b}`, FLDR: `PRIVATE:${b}`, TEN: 'ORGS', PUB: `LINK:${a}`,
    PRIV: 'INVITE', DEF: 'JOIN', ATTR: `FINAL:${b}`, SOD: `TWO:${a}:${b}`, REV: 'REMOVE', ADM: 'ADMIN2'
  };
  return map[k] ?? null;
}

/** All cells a model has, whether decided yet or not. */
export function allCells(model: DomainModel, settings: ProjectState['settings']): string[] {
  const cells: string[] = [];
  for (const r of model.roles) {
    for (const e of model.entities) {
      for (const a of CRUD) cells.push(`OBJ:${r.id}:${e.id}:${a}`);
      for (const act of e.actions) cells.push(`FLOW:${r.id}:${e.id}:${act}`);
    }
  }
  if (settings.tenancy === 'multi') for (const e of model.entities) cells.push(`TEN:${e.id}`);
  return cells;
}

/**
 * Turns interview answers (plus matrix overrides) into one decision per cell.
 * Cells whose deciding question is unanswered stay undecided (absent).
 */
export function deriveDecisions(s: ProjectState): Decisions {
  const { model, settings, answers, overrides } = s;
  const A = (id: string) => answerOf(answers, id);
  const multi = settings.tenancy === 'multi';
  const org: Scope = multi ? 'tenant' : 'all';
  const has = (id: string, r: string): boolean | undefined => { const v = A(id); return Array.isArray(v) ? v.includes(r) : undefined; };
  const d: Decisions = {};
  const set = (id: string, value: DecisionValue | undefined) => {
    if (value !== undefined) d[id] = { value, by: 'derived', questionId: interviewSource(id) };
  };
  const adminIds = model.roles.filter(r => r.kind === 'admin').map(r => r.id);
  for (const r of model.roles) {
    const see = A(`SEE:${r.id}`), change = A(`CHANGE:${r.id}`);
    const read: Scope | undefined = see === 'org' ? org : see === 'own' ? 'own' : undefined;
    const update: Scope | undefined = change === 'none' ? 'none' : change === 'own' ? 'own' : change === 'same' ? read : undefined;
    for (const e of model.entities) {
      set(`OBJ:${r.id}:${e.id}:read`, read);
      set(`OBJ:${r.id}:${e.id}:update`, update);
      const cr = has(`CREATE:${e.id}`, r.id);
      set(`OBJ:${r.id}:${e.id}:create`, cr === undefined ? undefined : cr ? (see === 'own' ? 'own' : org) : 'none');
      const del = has(`DELETE:${e.id}`, r.id);
      set(`OBJ:${r.id}:${e.id}:delete`, del === undefined ? undefined : del ? (update && update !== 'none' ? update : read || 'own') : 'none');
      for (const act of e.actions) {
        const x = has(`ACT:${e.id}:${act}`, r.id);
        set(`FLOW:${r.id}:${e.id}:${act}`, x === undefined ? undefined : x ? (read || 'own') : 'none');
      }
      const prot = e.fields.filter(f => f.protected).map(f => f.name);
      if (prot.length && update && update !== 'none') {
        const x = has(`LOCKED:${e.id}`, r.id);
        if (x !== undefined) set(`FLDW:${r.id}:${e.id}`, x ? prot : ['__none']);
      }
      const sens = e.fields.filter(f => f.sensitive).map(f => f.name);
      if (sens.length && read) {
        const x = has(`PRIVATE:${e.id}`, r.id);
        if (x !== undefined) set(`FLDR:${r.id}:${e.id}`, x ? sens : ['__none']);
      }
      const fin = A(`FINAL:${e.id}`);
      if (typeof fin === 'string' && update && update !== 'none') set(`ATTR:${r.id}:${e.id}`, fin);
    }
    // Nobody but an admin may grant an admin role (AC-PRIV, NIST AC-6(1)).
    const inv = has('INVITE', r.id);
    if (inv !== undefined) set(`PRIV:${r.id}`, inv ? model.roles.filter(x => r.kind === 'admin' || !adminIds.includes(x.id)).map(x => x.id) : ['__none']);
  }
  for (const e of model.entities) {
    const orgs = A('ORGS');
    if (multi && orgs) set(`TEN:${e.id}`, orgs === 'some' && ((A('ORGS_WHICH') as string[] | undefined) || []).includes(e.id) ? 'yes' : 'no');
    const link = A(`LINK:${e.id}`);
    if (typeof link === 'string') set(`PUB:${e.id}`, link);
    for (const act of e.actions) { const two = A(`TWO:${e.id}:${act}`); if (typeof two === 'string') set(`SOD:${e.id}:${act}`, two); }
  }
  const join = A('JOIN');
  if (typeof join === 'string') set('DEF', join === 'lowest' ? (lowestRole(model)?.id ?? 'none') : 'none');
  const rem = A('REMOVE'); if (typeof rem === 'string') set('REV', rem);
  const adm = A('ADMIN2'); if (typeof adm === 'string') set('ADM', adm);
  for (const [id, v] of Object.entries(overrides || {}))
    if (v != null) d[id] = { value: v, by: 'override', questionId: interviewSource(id) };
  return d;
}

/** Validates an override for a matrix cell: only scope cells can be overridden from the matrix. */
export function validateOverride(model: DomainModel, settings: ProjectState['settings'], cellId: string, value: unknown): string | null {
  const cells = new Set(allCells(model, settings).filter(c => c.startsWith('OBJ:') || c.startsWith('FLOW:')));
  if (!cells.has(cellId)) return 'Unknown or non-overridable cell';
  if (value === null) return null;
  const allowed: string[] = settings.tenancy === 'multi' ? [...SCOPES] : SCOPES.filter(s => s !== 'tenant');
  if (typeof value !== 'string' || !allowed.includes(value)) return `Scope must be one of ${allowed.join(', ')}`;
  return null;
}

export interface MatrixRow { role: string; cells: { cell: string; action: string; value: DecisionValue | null; by: 'derived' | 'override' | null; questionId: string | null }[] }
export interface EntityMatrix { entity: string; actions: string[]; rows: MatrixRow[] }

/** The review matrix: one table per entity, rows = roles, columns = CRUD + business actions. */
export function reviewMatrix(s: ProjectState): EntityMatrix[] {
  const d = deriveDecisions(s);
  return s.model.entities.map(e => {
    const actions = [...CRUD, ...e.actions];
    return {
      entity: e.id, actions,
      rows: s.model.roles.map(r => ({
        role: r.id,
        cells: actions.map(a => {
          const cell = (CRUD as readonly string[]).includes(a) ? `OBJ:${r.id}:${e.id}:${a}` : `FLOW:${r.id}:${e.id}:${a}`;
          const x = d[cell];
          return { cell, action: a, value: x?.value ?? null, by: x?.by ?? null, questionId: x?.questionId ?? interviewSource(cell) };
        })
      }))
    };
  });
}

export interface Progress { total: number; answered: number; deferred: number; open: number; byTier: Record<number, { total: number; answered: number }>; outOfScope: number }

/** A question is settled when answered, or deferred (Agile only). */
export function progress(s: ProjectState, qs: Question[] = buildInterview(s)): Progress {
  const inScope = qs.filter(q => q.inScope);
  const byTier: Progress['byTier'] = {};
  let answered = 0, deferred = 0;
  for (const q of inScope) {
    byTier[q.tier] ||= { total: 0, answered: 0 };
    byTier[q.tier].total++;
    if (isAnswered(s.answers[q.id])) { answered++; byTier[q.tier].answered++; }
    else if (s.answers[q.id]?.deferred) deferred++;
  }
  return { total: inScope.length, answered, deferred, open: inScope.length - answered - deferred, byTier, outOfScope: qs.length - inScope.length };
}

/** Methodology gate between the interview and the next stage. Never changes decisions. */
export function interviewGate(s: ProjectState): { ok: boolean; reason: string; acceptedRisk: string[] } {
  const qs = buildInterview(s);
  const p = progress(s, qs);
  const acceptedRisk = qs.filter(q => !q.inScope).map(q => q.id);
  if (p.open > 0) return { ok: false, reason: `${p.open} question${p.open === 1 ? '' : 's'} still open.`, acceptedRisk };
  if (s.settings.methodology === 'waterfall' && p.deferred > 0) return { ok: false, reason: 'Waterfall needs every question answered; nothing can be parked.', acceptedRisk };
  return { ok: true, reason: s.settings.methodology === 'lean' && acceptedRisk.length ? `${acceptedRisk.length} questions above Level 1 are recorded as accepted risk.` : '', acceptedRisk };
}

export const canDefer = (s: ProjectState): boolean => s.settings.methodology === 'agile';

/** Cells still undecided (their deciding question is open or deferred). */
export function undecidedCells(s: ProjectState): string[] {
  const d = deriveDecisions(s);
  return allCells(s.model, s.settings).filter(c => !d[c]);
}

export { effectiveLevel };
