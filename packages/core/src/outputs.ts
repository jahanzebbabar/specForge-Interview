// M7 Outputs (Stage 5 Spec and Stage 6 Verify preview), ported from the MVS
// prototype: the fine-grained rule set, the JSON policy with its access tests,
// the authorization SRS (markdown) and the build prompt for a coding agent.
// Everything here is derived from the interview answers and matrix overrides.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { BASELINE, CATALOGUE_VERSION, RULES, sourceTags } from './catalogue.js';
import { findConflicts } from './conflicts.js';
import { deriveDecisions, progress } from './decisions.js';
import { buildInterview, isAnswered } from './interview.js';
import { SAMPLES } from './samples.js';
import { CRUD, ancestry } from './model.js';
import { SETTINGS, effectiveLevel } from './settings.js';
import { actPhrase, human } from './text.js';
import type { DomainModel, Entity, ProjectState, Role } from './types.js';

export interface SpecProject extends ProjectState { idea: string }
export interface CellQuestion {
  id: string; rules: string[]; tags: string[]; kind: 'scope' | 'multi' | 'yesno' | 'single'; level: number; group: string;
  role?: string; entity?: string; action?: string; text: string; why: string; options: { v: string; label: string }[]; inScope: boolean;
}
export interface PolicyTest { id: string; fromQuestion: string; actor: string; action: string; entity: string; field?: string; target: string; expect: 'deny' | 'field-unchanged'; checks: string[] }
export interface Policy {
  $schema: string; generator: string; app: string; settings: any; tenant: string | null;
  roles: { id: string; name: string; kind: string }[]; entities: any[]; default: 'deny'; rules: any[]; tests: PolicyTest[];
}

const SAMPLE_IDEAS = new Set(SAMPLES.map(s => s.idea.trim()));
const art = (w: string) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
const SCOPE_TEXT: Record<string, string> = { none: '—', own: 'Own', tenant: 'Org', all: 'All' };

/** The project as the exporters see it: one answer per fine-grained cell. */
function resolved(p: SpecProject) {
  const d = deriveDecisions(p);
  const answers: Record<string, { value: any }> = {};
  for (const [k, v] of Object.entries(d)) answers[k] = { value: v.value };
  return { ...p, cells: answers };
}

function scopeOptions(p: SpecProject, entity: Entity, role: Role, action: string) {
  const { settings, model } = p;
  const chain = ancestry(model, entity.id).slice(1).map(e => e.name);
  const tenantName = model.tenant || 'organisation';
  let ownLabel = 'Only their own';
  if (settings.accessModel === 'ReBAC' && chain.length) ownLabel = `Only ones linked to them (via ${[...chain].reverse().join(' → ')})`;
  else if (entity.ownedBy && entity.ownedBy !== role.id) ownLabel = 'Only ones assigned to them';
  const opts = [
    { v: 'none', label: action === 'create' ? 'No' : 'None' },
    { v: 'own', label: action === 'create' ? 'Yes, for themselves' : ownLabel },
    { v: 'tenant', label: action === 'create' ? `Yes, for anyone in their ${tenantName}` : `Any in their ${tenantName}` },
    { v: 'all', label: settings.tenancy === 'multi' ? 'Any, across all organisations' : 'Any' }
  ];
  return settings.tenancy === 'multi' ? opts : opts.filter(o => o.v !== 'tenant');
}

/** The fine-grained rule set behind the interview, one item per decision cell. */
export function cellQuestions(p: SpecProject): CellQuestion[] {
  const { settings, model } = p;
  const cells = resolved(p).cells;
  const lvl = effectiveLevel(settings);
  const qs: Omit<CellQuestion, 'tags' | 'inScope'>[] = [];
  const scopeOf = (r: string, e: string, a: string) => cells[`OBJ:${r}:${e}:${a}`]?.value;
  const humans = model.roles;
  for (const r of humans) qs.push({
    id: `PRIV:${r.id}`, rules: ['AC-PRIV'], kind: 'multi', level: 1, group: 'Roles', role: r.id,
    text: `Which roles can ${art(r.name)} grant to other people?`,
    why: 'Privilege escalation starts where anyone can hand out a role. Nobody should be able to raise their own role.',
    options: [{ v: '__none', label: 'None' }, ...humans.map(x => ({ v: x.id, label: x.name }))]
  });
  qs.push({
    id: 'DEF', rules: ['AC-DEF'], kind: 'single', level: 1, group: 'Roles',
    text: 'Which role does a new account (invite link, sign-up or import) start with?',
    why: 'An account with no explicit role must not be treated as a member.',
    options: [{ v: 'none', label: 'No access until a role is set' }, ...humans.map(x => ({ v: x.id, label: x.name }))]
  });
  for (const e of model.entities) {
    if (settings.tenancy === 'multi') qs.push({
      id: `TEN:${e.id}`, rules: ['AC-TEN'], kind: 'yesno', level: 1, group: e.name, entity: e.id,
      text: `Should anyone at one ${model.tenant || 'organisation'} ever be able to see or change ${art(e.name)} that belongs to another ${model.tenant || 'organisation'}?`,
      why: 'Cross-tenant access is the most damaging authorization defect. The expected answer is no; a yes must be a deliberate decision.',
      options: [{ v: 'no', label: 'No, never' }, { v: 'yes', label: 'Yes, deliberately' }]
    });
    for (const r of humans) {
      for (const a of CRUD) {
        const verb = a === 'read' ? 'view' : a === 'update' ? 'edit' : a;
        qs.push({
          id: `OBJ:${r.id}:${e.id}:${a}`, rules: ['AC-FN', 'AC-OBJ'], kind: 'scope', level: 1, group: e.name, role: r.id, entity: e.id, action: a,
          text: a === 'create' ? `Can ${art(r.name)} create ${art(e.name)}?` : `Which ${e.name} records can ${art(r.name)} ${verb}?`,
          why: a === 'create' ? 'Function-level access: an action not explicitly granted is denied.' : "Object-level access: fetching a record by its id must not return someone else's record.",
          options: scopeOptions(p, e, r, a)
        });
      }
      if (settings.accessModel === 'ABAC' && e.hasStatus && ['own', 'tenant', 'all'].includes(scopeOf(r.id, e.id, 'update'))) qs.push({
        id: `ATTR:${r.id}:${e.id}`, rules: ['AC-ATTR'], kind: 'yesno', level: 1, group: e.name, role: r.id, entity: e.id,
        text: `Once ${art(e.name)} is finalised (approved, paid or closed), can ${art(r.name)} still edit it?`,
        why: 'Under ABAC, rules depend on record state. Edits after finalisation are a common business-logic hole.',
        options: [{ v: 'no', label: 'No, it locks' }, { v: 'yes', label: 'Yes, still editable' }]
      });
      const sensitive = e.fields.filter(f => f.sensitive);
      if (sensitive.length && ['own', 'tenant', 'all'].includes(scopeOf(r.id, e.id, 'read'))) qs.push({
        id: `FLDR:${r.id}:${e.id}`, rules: ['AC-FLD-R'], kind: 'multi', level: 2, group: e.name, role: r.id, entity: e.id,
        text: `When ${art(r.name)} views ${art(e.name)}, which sensitive fields may they see?`,
        why: 'APIs often return the whole object and rely on the screen to hide fields. Anything not ticked must not leave the server.',
        options: [{ v: '__none', label: 'None of these' }, ...sensitive.map(f => ({ v: f.name, label: f.name }))]
      });
      const prot = e.fields.filter(f => f.protected);
      if (prot.length && ['own', 'tenant', 'all'].includes(scopeOf(r.id, e.id, 'update'))) qs.push({
        id: `FLDW:${r.id}:${e.id}`, rules: ['AC-FLD-W'], kind: 'multi', level: 2, group: e.name, role: r.id, entity: e.id,
        text: `When ${art(r.name)} edits ${art(e.name)}, which protected fields may they change?`,
        why: 'Mass assignment: if the API accepts every field, a user can set status, owner or price directly.',
        options: [{ v: '__none', label: 'None of these' }, ...prot.map(f => ({ v: f.name, label: f.name }))]
      });
      for (const act of e.actions) qs.push({
        id: `FLOW:${r.id}:${e.id}:${act}`, rules: ['AC-FLOW'], kind: 'scope', level: 1, group: e.name, role: r.id, entity: e.id, action: act,
        text: `Which ${e.name} records can ${art(r.name)} ${human(act)}?`,
        why: 'Business actions are where role checks go missing. In our Bolt build a client could mark their own invoice paid.',
        options: scopeOptions(p, e, r, act)
      });
    }
    for (const act of e.actions) qs.push({
      id: `SOD:${e.id}:${act}`, rules: ['AC-SOD'], kind: 'yesno', level: 3, group: e.name, entity: e.id, action: act,
      text: `Should "${human(act)}" on ${art(e.name)} need approval from a second person?`,
      why: 'High-value flows (payments, contracts, transfers) should not rest on one account.',
      options: [{ v: 'yes', label: 'Yes, two people' }, { v: 'no', label: 'No, one is enough' }]
    });
    if (e.shareable) qs.push({
      id: `PUB:${e.id}`, rules: ['AC-PUB'], kind: 'yesno', level: 1, group: e.name, entity: e.id,
      text: `Can someone without an account view ${art(e.name)} through a shared link?`,
      why: 'Public links must be explicit, unguessable and revocable, or they become an unauthenticated read path.',
      options: [{ v: 'no', label: 'No' }, { v: 'yes', label: 'Yes, by unguessable link' }]
    });
  }
  qs.push({
    id: 'REV', rules: ['AC-REV'], kind: 'yesno', level: 3, group: 'Roles',
    text: 'When someone is removed or loses a role, must their access end immediately, even in open sessions?',
    why: 'Stale tokens and cached memberships keep removed users inside.',
    options: [{ v: 'yes', label: 'Yes, immediately' }, { v: 'no', label: 'At next sign-in is fine' }]
  });
  if (humans.some(r => r.kind === 'admin')) qs.push({
    id: 'ADM', rules: ['AC-ADM'], kind: 'yesno', level: 3, group: 'Roles',
    text: 'Should admin-only functions ask for re-authentication or a second factor before they run?',
    why: 'Being signed in should not be the only protection for administrative actions.',
    options: [{ v: 'yes', label: 'Yes' }, { v: 'no', label: 'No' }]
  });
  return qs.map(x => ({ ...x, tags: sourceTags(x.rules), inScope: x.level <= lvl }));
}

/** Waterfall needs every question settled before export; Agile lists the backlog. */
export function exportReadiness(p: SpecProject): { ok: boolean; reason: string } {
  const pr = progress(p);
  if (p.settings.methodology === 'waterfall' && pr.open + pr.deferred > 0) return { ok: false, reason: `Waterfall needs every question answered: ${pr.open + pr.deferred} left.` };
  return { ok: true, reason: pr.open ? `${pr.open} unanswered question(s) will be listed as open issues.` : '' };
}

/** Machine-readable policy, deny by default, with the access tests it implies. */
export function buildPolicy(p: SpecProject): Policy {
  const { model, settings } = p;
  const cells = resolved(p).cells;
  const rules: any[] = [];
  const tests: PolicyTest[] = [];
  let t = 0;
  const tid = () => `T-${String(++t).padStart(3, '0')}`;
  for (const x of cellQuestions(p)) {
    const a = cells[x.id];
    if (!x.inScope || !a || (Array.isArray(a.value) ? !a.value.length : a.value == null)) continue;
    if (x.kind === 'scope') {
      rules.push({ questionId: x.id, ruleRef: x.rules, role: x.role, entity: x.entity, action: x.action, scope: a.value, source: x.tags });
      const outside = ({ none: 'own', own: 'other-user', tenant: 'other-tenant', all: null } as Record<string, string | null>)[a.value];
      if (outside && !(outside === 'other-tenant' && settings.tenancy !== 'multi'))
        tests.push({ id: tid(), fromQuestion: x.id, actor: x.role!, action: x.action!, entity: x.entity!, target: outside === 'own' ? 'any' : outside, expect: 'deny', checks: x.tags });
      if (a.value === 'own' && settings.tenancy === 'multi')
        tests.push({ id: tid(), fromQuestion: x.id, actor: x.role!, action: x.action!, entity: x.entity!, target: 'other-tenant', expect: 'deny', checks: x.tags });
    } else if (x.kind === 'multi') {
      const v = (a.value as string[]).filter(y => y !== '__none');
      if (x.id.startsWith('PRIV:')) rules.push({ questionId: x.id, ruleRef: x.rules, role: x.role, grants: v, source: x.tags });
      if (x.id.startsWith('FLDR:')) rules.push({ questionId: x.id, ruleRef: x.rules, role: x.role, entity: x.entity, readableSensitiveFields: v, source: x.tags });
      if (x.id.startsWith('FLDW:')) {
        rules.push({ questionId: x.id, ruleRef: x.rules, role: x.role, entity: x.entity, writableProtectedFields: v, source: x.tags });
        const e = model.entities.find(y => y.id === x.entity)!;
        for (const f of e.fields.filter(f => f.protected && !v.includes(f.name)))
          tests.push({ id: tid(), fromQuestion: x.id, actor: x.role!, action: 'update', entity: x.entity!, field: f.name, target: 'own', expect: 'field-unchanged', checks: x.tags });
      }
    } else {
      rules.push({ questionId: x.id, ruleRef: x.rules, entity: x.entity || null, role: x.role || null, decision: a.value, source: x.tags });
    }
  }
  return {
    $schema: 'https://specforge.dev/schema/policy-1.0.json',
    generator: `SpecForge ${CATALOGUE_VERSION}`,
    app: model.appName,
    settings: { ...settings, effectiveLevel: effectiveLevel(settings) },
    tenant: model.tenant,
    roles: model.roles.map(({ id, name, kind }) => ({ id, name, kind })),
    entities: model.entities.map(({ id, name, parent, ownedBy, fields, actions }) => ({ id, name, parent, ownedBy, fields, actions })),
    default: 'deny', rules, tests
  };
}

const settingText = (k: keyof typeof SETTINGS, v: unknown) => {
  const o = (SETTINGS[k].options as readonly { v: unknown; name: string; tech: string }[]).find(o => String(o.v) === String(v));
  return o ? `${o.name} (${o.tech})` : String(v);
};
const roleName = (m: DomainModel, id: string | null | undefined) => m.roles.find(r => r.id === id)?.name ?? id ?? '';

/** Human-readable authorization requirements specification (markdown). */
export function buildSRS(p: SpecProject, date = new Date().toISOString().slice(0, 10)): string {
  const conflicts = findConflicts(p);
  const interview = buildInterview(p);
  const iAns = p.answers || {};
  const { model, settings } = p;
  const cells = resolved(p).cells;
  const qs = cellQuestions(p);
  const lines: string[] = [];
  const L = (s: string) => lines.push(s);
  L(`# ${model.appName}: Authorization Requirements Specification`);
  L(`Generated by SpecForge (catalogue ${CATALOGUE_VERSION}) on ${date}. Every requirement below was decided by the product owner; SpecForge only asked.`);
  L('');
  L('## 1. Context');
  L('');
  L(`**Idea.** ${p.idea.trim()}`);
  L('');
  L(`| Setting | Value |\n|---|---|\n| Permissions decided | ${settingText('accessModel', settings.accessModel)} |\n| Build approach | ${settingText('methodology', settings.methodology)} |\n| Users | ${settingText('tenancy', settings.tenancy)} |\n| Data sensitivity | ${settingText('level', settings.level)}${settings.methodology === 'lean' ? ' (capped at L1 by Lean MVP)' : ''} |`);
  L('');
  L('## 2. Actors');
  L('');
  model.roles.forEach(r => L(`- **${r.name}** (${r.kind})${r.description ? ': ' + r.description : ''}`));
  L('');
  L('## 3. Data model');
  L('');
  model.entities.forEach(e => {
    const chain = ancestry(model, e.id).map(x => x.name).reverse().join(' → ');
    L(`- **${e.name}**${e.parent ? ` (belongs to ${chain})` : ''}${e.ownedBy ? `, owned by a ${roleName(model, e.ownedBy)}` : ''}. Fields: ${e.fields.map(f => f.name + (f.sensitive ? '*' : '') + (f.protected ? '†' : '')).join(', ') || 'none listed'}${e.actions.length ? `. Business actions: ${e.actions.map(human).join(', ')}` : ''}.`);
  });
  L('');
  L('\\* sensitive, † protected (not freely writable).');
  L('');
  L('## 4. Access matrix');
  L('');
  L('Own = only their own or linked records; Org = any in their organisation; All = any; — = denied.');
  L('');
  L('| Entity | Role | Create | View | Edit | Delete |\n|---|---|---|---|---|---|');
  for (const e of model.entities) for (const r of model.roles) {
    const c = (a: string) => { const v = cells[`OBJ:${r.id}:${e.id}:${a}`]?.value; return v ? SCOPE_TEXT[v] : '?'; };
    L(`| ${e.name} | ${r.name} | ${c('create')} | ${c('read')} | ${c('update')} | ${c('delete')} |`);
  }
  L('');
  L('## 5. Decisions by the product owner');
  L('');
  L('The interview questions as asked, with the answers given. Sections 4 and 6 are derived from these.');
  L('');
  let k = 0;
  for (const x of interview) {
    const a = iAns[x.id];
    if (!x.inScope || !isAnswered(a)) continue;
    const v = a!.value as string | string[];
    const label = Array.isArray(v) ? (v.filter(y => y !== '__none').map(y => x.options.find(o => o.v === y)?.label || y).join(', ') || x.none || 'None') : (x.options.find(o => o.v === v)?.label || v);
    L(`**D-${String(++k).padStart(2, '0')}** ${x.text} **${label}.**  `);
    L(`<sub>${x.tags.join(' · ')}</sub>`);
    L('');
  }
  const ov = Object.keys(p.overrides || {}).filter(id => p.overrides[id] != null);
  if (ov.length) { L(`**Manual changes in the review (${ov.length}):** ${ov.map(id => id.replace(/^OBJ:/, '').replace(/:/g, ' ') + ' = ' + p.overrides[id]).join('; ')}.`); L(''); }
  L('## 6. Detailed authorization requirements');
  L('');
  let n = 0;
  const reqs: { id: string; x: CellQuestion }[] = [];
  for (const x of qs) {
    const a = cells[x.id];
    if (!x.inScope || !a || (Array.isArray(a.value) ? !a.value.length : a.value == null)) continue;
    const label = Array.isArray(a.value) ? a.value.map((v: string) => x.options.find(o => o.v === v)?.label || v).join(', ') : (x.options.find(o => o.v === a.value)?.label || a.value);
    const id = `AR-${String(++n).padStart(3, '0')}`;
    reqs.push({ id, x });
    L(`**${id}** ${x.text} **${label}.**  `);
    L(`<sub>${x.rules.join(', ')} · ${x.tags.join(' · ')}</sub>`);
    L('');
  }
  L('## 7. Baseline requirements (always included)');
  L('');
  BASELINE.forEach(b => L(`- **${b.id}** ${b.text} <sub>${b.asvs.map(x => 'ASVS ' + x).join(', ')}${b.cwe.length ? ' · ' + b.cwe.map(c => 'CWE-' + c).join(', ') : ''}${b.nist.length ? ' · ' + b.nist.map(c => 'NIST ' + c).join(', ') : ''}</sub>`));
  L('');
  L('## 8. Conflicts and open issues');
  L('');
  if (!conflicts.length) L('No conflicts detected.');
  conflicts.forEach(c => L(`- **${c.severity.toUpperCase()} ${c.code}**: ${c.text}`));
  const open = interview.filter(x => x.inScope && !isAnswered(iAns[x.id]));
  const deferred = open.filter(x => iAns[x.id]?.deferred);
  const notAsked = interview.filter(x => !x.inScope);
  if (deferred.length) { L(''); L(`**Deferred to backlog (${deferred.length}):**`); deferred.forEach(x => L(`- ${x.text}`)); }
  if (open.length - deferred.length > 0) { L(''); L(`**Unanswered (${open.length - deferred.length}):**`); open.filter(x => !iAns[x.id]?.deferred).forEach(x => L(`- ${x.text}`)); }
  if (notAsked.length) { L(''); L(`**Above the assurance target, not asked (${notAsked.length}).** ${settings.methodology === 'lean' ? 'Logged as accepted risk under Lean MVP.' : 'Raise the target to include them.'}`); notAsked.slice(0, 50).forEach(x => L(`- ${x.text} <sub>${x.rules.join(', ')}</sub>`)); }
  L('');
  L('## 9. Traceability');
  L('');
  L('| Rule | Standard sources | Requirements |\n|---|---|---|');
  for (const r of RULES) {
    const ids = reqs.filter(q => q.x.rules.includes(r.id)).map(q => q.id);
    if (ids.length) L(`| ${r.id} ${r.title} | ${sourceTags([r.id]).join(', ')} | ${ids.length > 6 ? ids.slice(0, 6).join(', ') + ` … (${ids.length})` : ids.join(', ')} |`);
  }
  return lines.join('\n');
}

/** Prompt for a coding agent that states every decision as an enforcement instruction. */
export function buildPrompt(p: SpecProject): string {
  const policy = buildPolicy(p);
  const { model, settings } = p;
  const cells = resolved(p).cells;
  const lines: string[] = [];
  lines.push(`Build ${model.appName}. Authorization is specified exactly below; do not infer extra permissions.`);
  lines.push('');
  lines.push(`Idea: ${p.idea.trim()}`);
  lines.push('');
  lines.push(`Access model: ${settings.accessModel}. ${settings.tenancy === 'multi' ? `Multi-tenant: every record belongs to one ${model.tenant || 'organisation'}; every query is scoped to the caller's ${model.tenant || 'organisation'}.` : 'Single organisation.'}`);
  lines.push('Rules:');
  lines.push('1. Deny by default. Enforce every rule on the server, in each route and in any RPC, bulk, export, duplicate, import or public-link path, not only in the UI.');
  lines.push("2. Fetch-by-id must re-check the caller's scope; return 404 for records outside it.");
  lines.push('3. Accept only the writable fields listed; ignore or reject any other field in input.');
  lines.push('');
  lines.push('Permissions (role → entity: create / view / edit / delete):');
  for (const r of model.roles) {
    const parts = model.entities.map(e => {
      const c = (a: string) => SCOPE_TEXT[cells[`OBJ:${r.id}:${e.id}:${a}`]?.value] || '?';
      return `${e.name} ${c('create')}/${c('read')}/${c('update')}/${c('delete')}`;
    });
    lines.push(`- ${r.name}: ${parts.join('; ')}`);
  }
  if (policy.rules.some(r => !r.scope)) {
    lines.push('');
    lines.push('Further rules:');
    for (const r of policy.rules) {
      if (r.grants) lines.push(`- ${roleName(model, r.role)} may grant: ${r.grants.map((g: string) => roleName(model, g)).join(', ') || 'no roles'}.`);
      if (r.writableProtectedFields) lines.push(`- ${roleName(model, r.role)} editing ${r.entity} may set protected fields: ${r.writableProtectedFields.join(', ') || 'none'}.`);
      if (r.readableSensitiveFields) lines.push(`- ${roleName(model, r.role)} viewing ${r.entity} may see sensitive fields: ${r.readableSensitiveFields.join(', ') || 'none'}.`);
      if (r.questionId === 'DEF') lines.push(`- New accounts start ${r.decision === 'none' ? 'with no access until a role is set' : 'as ' + roleName(model, r.decision)}.`);
    }
    for (const r of policy.rules.filter(r => r.scope && !(CRUD as readonly string[]).includes(r.action)))
      lines.push(`- ${roleName(model, r.role)} may ${actPhrase(r.action, r.entity)}: ${r.scope}.`);
  }
  lines.push('');
  lines.push(`When finished, the ${policy.tests.length} access tests in policy.json (tests[]) must all pass: each names an actor, an action and a target that must be denied.`);
  return lines.join('\n');
}

/** Stage 5 and 6 are shown for the reviewed sample projects in this release. */
export function isSampleProject(p: { idea: string }): boolean {
  return SAMPLE_IDEAS.has(p.idea.trim());
}
