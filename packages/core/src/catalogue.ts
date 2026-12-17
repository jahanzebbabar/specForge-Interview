// M4 Rule catalogue. The catalogue is data (catalogue.json): standards, controls,
// rules and question templates. Adding or changing a question is a data change,
// validated here before use (FR-13, FR-14, TC-06).
import raw from './catalogue.json' with { type: 'json' };

export interface ControlRef { std: string; title: string; text?: string; level?: number }
export interface Rule {
  id: string; title: string; level: number; summary: string; note?: string;
  asvs: string[]; api: string[]; cwe: number[]; nist: string[];
}
export interface BaselineItem { id: string; text: string; asvs: string[]; api?: string[]; cwe: number[]; nist: string[] }
export interface TemplateOption { v: string; label: string; labelSingle?: string }
export interface When {
  tenancy?: 'multi' | 'single';
  accessModel?: string;
  answer?: { key: string; equals: string };
  entityHas?: 'protectedFields' | 'sensitiveFields' | 'shareable' | 'status';
  anyEditor?: boolean;
  action?: 'risky';
  hasAdminRole?: boolean;
  hasExternalRole?: boolean;
}
export interface QuestionTemplate {
  key: string; tier: number; rank: number; level: number; rules: string[];
  kind: 'one' | 'many';
  expand: 'global' | 'role' | 'entity' | 'entityAction';
  when?: When;
  text: string; why: string; whyRisky?: string;
  options?: TemplateOption[];
  optionsWhen?: { answerOfSameRole: string; equals: string; options: TemplateOption[] }[];
  optionSource?: 'roles' | 'entities' | 'editorRoles';
  none?: string;
  decides: string;
}
export interface Tier { id: number; name: string; blurb: string }
export interface Catalogue {
  format: string; version: string;
  standards: Record<string, { name: string; edition: string; url: string }>;
  controls: Record<string, ControlRef>;
  rules: Rule[];
  baseline: BaselineItem[];
  settings: Record<string, Record<string, { refs: string[]; shapes: string }>>;
  tiers: Tier[];
  questions: QuestionTemplate[];
  riskyActionPattern: string;
}

const EXPANDS = ['global', 'role', 'entity', 'entityAction'];
const PLACEHOLDERS = ['org', 'orgs', 'aRole', 'role', 'aEntity', 'entity', 'entities', 'actPhrase', 'protectedFields', 'sensitiveFields', 'aLowestRole'];

/** Validates a catalogue object. Returns a list of problems; empty means valid. */
export function validateCatalogue(c: Catalogue): string[] {
  const errs: string[] = [];
  if (c.format !== 'specforge-catalogue') errs.push('format must be "specforge-catalogue"');
  if (!c.version) errs.push('version is required');
  const ruleIds = new Set<string>();
  for (const r of c.rules) {
    if (ruleIds.has(r.id)) errs.push(`duplicate rule ${r.id}`);
    ruleIds.add(r.id);
    if (!r.asvs.length) errs.push(`rule ${r.id} cites no ASVS requirement`);
    if (!r.cwe.length) errs.push(`rule ${r.id} cites no CWE`);
    if (!r.nist.length) errs.push(`rule ${r.id} cites no NIST control`);
    if (![1, 2, 3].includes(r.level)) errs.push(`rule ${r.id} has invalid level`);
    for (const a of r.asvs) if (!c.controls['ASVS ' + a]) errs.push(`rule ${r.id}: ASVS ${a} missing from controls`);
    for (const a of r.api) if (!c.controls[a]) errs.push(`rule ${r.id}: ${a} missing from controls`);
    for (const w of r.cwe) if (!c.controls['CWE-' + w]) errs.push(`rule ${r.id}: CWE-${w} missing from controls`);
    for (const n of r.nist) if (!c.controls[n]) errs.push(`rule ${r.id}: ${n} missing from controls`);
  }
  for (const b of c.baseline) {
    for (const a of b.asvs) if (!c.controls['ASVS ' + a]) errs.push(`baseline ${b.id}: ASVS ${a} missing from controls`);
    for (const n of b.nist) if (!c.controls[n]) errs.push(`baseline ${b.id}: ${n} missing from controls`);
  }
  const keys = new Set<string>();
  const tiers = new Set(c.tiers.map(t => t.id));
  for (const q of c.questions) {
    if (keys.has(q.key)) errs.push(`duplicate question key ${q.key}`);
    keys.add(q.key);
    if (!/^[A-Z][A-Z0-9_]*$/.test(q.key)) errs.push(`question key ${q.key} must be UPPER_SNAKE`);
    if (!tiers.has(q.tier)) errs.push(`question ${q.key}: unknown tier ${q.tier}`);
    if (!EXPANDS.includes(q.expand)) errs.push(`question ${q.key}: unknown expand ${q.expand}`);
    if (!q.rules.length) errs.push(`question ${q.key} traces to no rule`);
    for (const r of q.rules) if (!ruleIds.has(r)) errs.push(`question ${q.key}: unknown rule ${r}`);
    if (!q.options?.length && !q.optionSource) errs.push(`question ${q.key} has no options`);
    if (!q.why) errs.push(`question ${q.key} has no reason`);
    if (!q.decides) errs.push(`question ${q.key} does not say what it decides`);
    for (const m of (q.text + ' ' + (q.options || []).map(o => o.label).join(' ')).matchAll(/\{(\w+)\}/g))
      if (!PLACEHOLDERS.includes(m[1])) errs.push(`question ${q.key}: unknown placeholder {${m[1]}}`);
    const minLevel = Math.min(...q.rules.map(r => c.rules.find(x => x.id === r)?.level ?? 1));
    if (q.level < minLevel) errs.push(`question ${q.key} is asked below its rule's level`);
  }
  try { new RegExp(c.riskyActionPattern); } catch { errs.push('riskyActionPattern is not a valid regex'); }
  return errs;
}

export const CATALOGUE = raw as unknown as Catalogue;
const problems = validateCatalogue(CATALOGUE);
if (problems.length) throw new Error('Invalid SpecForge catalogue:\n' + problems.join('\n'));

export const CATALOGUE_VERSION = CATALOGUE.version;
export const RULES = CATALOGUE.rules;
export const BASELINE = CATALOGUE.baseline;
export const TIERS = CATALOGUE.tiers;
export const RISKY = new RegExp(CATALOGUE.riskyActionPattern);
export const ruleById = (id: string): Rule | undefined => RULES.find(r => r.id === id);
export const controlById = (id: string): ControlRef | undefined => CATALOGUE.controls[id];

/** Standards tags for a set of rules, in a stable order: ASVS, API, CWE, NIST. */
export function sourceTags(ruleIds: string[]): string[] {
  const asvs = new Set<string>(), api = new Set<string>(), cwe = new Set<string>(), nist = new Set<string>();
  for (const id of ruleIds) {
    const r = ruleById(id);
    if (!r) continue;
    r.asvs.forEach(x => asvs.add('ASVS ' + x));
    r.api.forEach(x => api.add(x));
    r.cwe.forEach(x => cwe.add('CWE-' + x));
    r.nist.forEach(x => nist.add('NIST ' + x));
  }
  return [...asvs, ...api, ...cwe, ...nist];
}
