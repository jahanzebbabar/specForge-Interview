// M5 Interview builder. Questions are instantiated from the catalogue's
// templates over the confirmed model. Deterministic: the same model, settings,
// answers and catalogue version always give the same questions in the same
// order (NFR-01). The builder never fills in an answer (NFR-03).
import { CATALOGUE, RISKY, sourceTags, type QuestionTemplate, type TemplateOption, type When } from './catalogue.js';
import { effectiveLevel } from './settings.js';
import { actPhrase, article, fill, lc, listWords, human, plural } from './text.js';
import type { Answers, DomainModel, Entity, Option, ProjectState, Question, Role } from './types.js';

interface Cell { role?: Role; entity?: Entity; action?: string; scopeIndex: number }

export const isAnswered = (a: Answers[string] | undefined): boolean =>
  !!a && (Array.isArray(a.value) ? a.value.length > 0 : a.value != null && a.value !== '');

const answerOf = (answers: Answers, id: string) => (isAnswered(answers[id]) ? answers[id].value : undefined);

/** The least-privileged role new accounts could default to: the first outside role, else the last role. */
export function lowestRole(model: DomainModel): Role | undefined {
  return model.roles.find(r => r.kind === 'external') ?? model.roles[model.roles.length - 1];
}

/** Roles that can change something, according to the CHANGE answers so far. */
export function editorRoles(model: DomainModel, answers: Answers): Role[] {
  return model.roles.filter(r => { const v = answerOf(answers, `CHANGE:${r.id}`); return v !== undefined && v !== 'none'; });
}

function cellsFor(t: QuestionTemplate, model: DomainModel): Cell[] {
  switch (t.expand) {
    case 'global': return [{ scopeIndex: 1e6 }];
    case 'role': return model.roles.map((role, i) => ({ role, scopeIndex: i }));
    case 'entity': return model.entities.map((entity, i) => ({ entity, scopeIndex: i }));
    case 'entityAction': return model.entities.flatMap((entity, i) => entity.actions.map((action, j) => ({ entity, action, scopeIndex: i * 100 + j })));
  }
}

function matches(w: When | undefined, s: ProjectState, c: Cell): boolean {
  if (!w) return true;
  const { settings, model, answers } = s;
  if (w.tenancy && settings.tenancy !== w.tenancy) return false;
  if (w.accessModel && settings.accessModel !== w.accessModel) return false;
  if (w.answer && answerOf(answers, w.answer.key) !== w.answer.equals) return false;
  if (w.hasAdminRole && !model.roles.some(r => r.kind === 'admin')) return false;
  if (w.hasExternalRole && !model.roles.some(r => r.kind === 'external')) return false;
  if (w.action === 'risky' && !(c.action && RISKY.test(c.action))) return false;
  if (w.anyEditor && !editorRoles(model, answers).length) return false;
  if (w.entityHas) {
    const e = c.entity;
    if (!e) return false;
    if (w.entityHas === 'protectedFields' && !e.fields.some(f => f.protected)) return false;
    if (w.entityHas === 'sensitiveFields' && !e.fields.some(f => f.sensitive)) return false;
    if (w.entityHas === 'shareable' && !e.shareable) return false;
    if (w.entityHas === 'status' && !e.hasStatus) return false;
  }
  return true;
}

function vars(s: ProjectState, c: Cell): Record<string, string> {
  const org = s.model.tenant || 'organisation';
  const low = lowestRole(s.model);
  const v: Record<string, string> = { org, orgs: plural(org), aLowestRole: low ? article(low.name) : 'the lowest role' };
  if (c.role) { v.role = c.role.name; v.aRole = article(c.role.name); }
  if (c.entity) {
    const n = lc(c.entity.name);
    v.entity = n; v.aEntity = article(n); v.entities = plural(n);
    v.protectedFields = listWords(c.entity.fields.filter(f => f.protected).map(f => human(f.name)));
    v.sensitiveFields = listWords(c.entity.fields.filter(f => f.sensitive).map(f => human(f.name)));
    if (c.action) v.actPhrase = actPhrase(c.action, article(n));
  }
  return v;
}

function options(t: QuestionTemplate, s: ProjectState, c: Cell, v: Record<string, string>): Option[] {
  const single = s.settings.tenancy === 'single';
  const lit = (list: TemplateOption[]) => list.map(o => ({ v: o.v, label: fill(single && o.labelSingle ? o.labelSingle : o.label, v) }));
  if (t.optionSource === 'roles') return s.model.roles.map(r => ({ v: r.id, label: r.name }));
  if (t.optionSource === 'editorRoles') return editorRoles(s.model, s.answers).map(r => ({ v: r.id, label: r.name }));
  if (t.optionSource === 'entities') return s.model.entities.map(e => ({ v: e.id, label: plural(e.name) }));
  for (const ow of t.optionsWhen || [])
    if (c.role && answerOf(s.answers, `${ow.answerOfSameRole}:${c.role.id}`) === ow.equals) return lit(ow.options);
  return lit(t.options || []);
}

function questionId(t: QuestionTemplate, c: Cell): string {
  return [t.key, c.role?.id, c.entity?.id, c.action].filter(Boolean).join(':');
}

/** Builds the prioritised interview for the current state of a project. */
export function buildInterview(s: ProjectState): Question[] {
  const lvl = effectiveLevel(s.settings);
  const out: (Question & { _t: number; _s: number })[] = [];
  CATALOGUE.questions.forEach((t, ti) => {
    for (const c of cellsFor(t, s.model)) {
      if (!matches(t.when, s, c)) continue;
      const v = vars(s, c);
      const opts = options(t, s, c, v);
      if (!opts.length) continue;
      const risky = !!c.action && RISKY.test(c.action);
      out.push({
        id: questionId(t, c), key: t.key, tier: t.tier, level: t.level,
        rank: t.key === 'ACT' && !risky ? 1 : t.rank,
        kind: t.kind, rules: t.rules,
        ...(c.role ? { role: c.role.id } : {}), ...(c.entity ? { entity: c.entity.id } : {}), ...(c.action ? { action: c.action } : {}),
        text: fill(t.text, v),
        why: risky && t.whyRisky ? t.whyRisky : t.why,
        options: opts,
        ...(t.none ? { none: t.none } : {}),
        tags: sourceTags(t.rules),
        inScope: t.level <= lvl,
        _t: ti, _s: c.scopeIndex
      });
    }
  });
  out.sort((a, b) => a.tier - b.tier || a.rank - b.rank || a._s - b._s || a._t - b._t);
  return out.map(({ _t, _s, ...q }) => q);
}

/** Checks that an answer is a legal choice for a question (server-side guard). */
export function validateAnswer(q: Question, value: unknown): { ok: true; value: string | string[] } | { ok: false; error: string } {
  const allowed = new Set(q.options.map(o => o.v));
  if (q.kind === 'one') {
    if (typeof value !== 'string' || !allowed.has(value)) return { ok: false, error: `Pick one of: ${[...allowed].join(', ')}` };
    return { ok: true, value };
  }
  if (!Array.isArray(value) || value.some(x => typeof x !== 'string')) return { ok: false, error: 'Expected a list of choices' };
  const v = value as string[];
  const none = v.includes('__none');
  if (none && v.length > 1) return { ok: false, error: '"None" cannot be combined with other choices' };
  if (none && !q.none) return { ok: false, error: 'This question has no "none" choice' };
  if (!none && !v.length) return { ok: false, error: 'Choose at least one option or "none"' };
  for (const x of v) if (x !== '__none' && !allowed.has(x)) return { ok: false, error: `Unknown choice ${x}` };
  return { ok: true, value: [...new Set(v)].sort((a, b) => q.options.findIndex(o => o.v === a) - q.options.findIndex(o => o.v === b)) };
}
