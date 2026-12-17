import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import * as C from '../src/index.js';
import type { ProjectState, Question } from '../src/index.js';

const fromSample = (key: string, patch: Partial<C.Settings> = {}): ProjectState => {
  const s = C.SAMPLES.find(x => x.key === key)!;
  return { settings: { ...s.settings, ...patch }, model: C.normaliseModel(s.model), answers: {}, overrides: {} };
};
/** Answers every in-scope question with its first option until the interview is stable. */
const answerAll = (st: ProjectState, pick: (q: Question) => string | string[] = q => (q.kind === 'one' ? q.options[0].v : [q.options[0].v])) => {
  for (let i = 0; i < 10; i++) {
    let changed = false;
    for (const q of C.buildInterview(st)) if (q.inScope && !st.answers[q.id]) { st.answers[q.id] = { value: pick(q), source: 'user' }; changed = true; }
    if (!changed) break;
  }
  return st;
};

describe('M4 catalogue', () => {
  it('TC-06 shipped catalogue is valid and every rule cites ASVS, CWE and NIST', () => {
    expect(C.validateCatalogue(C.CATALOGUE)).toEqual([]);
    for (const r of C.RULES) { expect(r.asvs.length).toBeGreaterThan(0); expect(r.cwe.length).toBeGreaterThan(0); expect(r.nist.length).toBeGreaterThan(0); }
  });
  it('TC-06 a new question can be added as data and a broken one is rejected', () => {
    const cat = structuredClone(C.CATALOGUE);
    cat.questions.push({ ...cat.questions[0], key: 'EXTRA', text: 'Is {org} ok?' });
    expect(C.validateCatalogue(cat)).toEqual([]);
    cat.questions.push({ ...cat.questions[0], key: 'BAD', rules: ['NOPE'], text: '{nope}' });
    const errs = C.validateCatalogue(cat);
    expect(errs.some(e => e.includes('unknown rule NOPE'))).toBe(true);
    expect(errs.some(e => e.includes('unknown placeholder {nope}'))).toBe(true);
  });
  it('every control a rule cites resolves to a title in the controls table', () => {
    for (const r of C.RULES) for (const n of r.nist) expect(C.controlById(n)?.title).toBeTruthy();
  });
});

describe('M1/M2 settings and idea', () => {
  it('TC-01 defaults are valid; unknown keys and values are rejected', () => {
    expect(C.validateSettings(C.DEFAULT_SETTINGS).ok).toBe(true);
    expect(C.validateSettings({ ...C.DEFAULT_SETTINGS, level: 4 }).ok).toBe(false);
    expect(C.validateSettings({ ...C.DEFAULT_SETTINGS, isAdmin: true }).ok).toBe(false);
  });
  it('TC-03 idea length is 20 to 5000 characters', () => {
    expect(C.validateIdea('too short').ok).toBe(false);
    expect(C.validateIdea('x'.repeat(20)).ok).toBe(true);
    expect(C.validateIdea('x'.repeat(5001)).ok).toBe(false);
  });
});

describe('M3 model', () => {
  it('TC-04 offline extractor drafts roles and entities', () => {
    const m = C.heuristicDecompose(C.SAMPLES[0].idea);
    expect(m.roles.length).toBeGreaterThanOrEqual(3);
    expect(m.entities.length).toBeGreaterThanOrEqual(3);
  });
  it('TC-05 invalid LLM output is rejected', () => {
    expect(C.validateDecomposition(null).ok).toBe(false);
    expect(C.validateDecomposition([]).ok).toBe(false);
    expect(C.validateDecomposition({ roles: [], entities: [{ name: 'x' }] }).ok).toBe(false);
    expect(C.validateDecomposition({ roles: [{ name: 'A' }], entities: [{ name: 'B' }] }).ok).toBe(true);
  });
  it('X-01 normaliser removes duplicates, dangling parents, cycles and unknown owners', () => {
    const m = C.normaliseModel({
      roles: [{ name: 'Client' }, { name: 'client' }],
      entities: [{ name: 'A', parent: 'B' }, { name: 'B', parent: 'A' }, { name: 'C', parent: 'Z', ownedBy: 'Ghost' }, { name: 'a' }]
    });
    expect(m.roles).toHaveLength(1);
    expect(m.entities).toHaveLength(3);
    expect(m.entities.find(e => e.id === 'c')!.parent).toBeNull();
    expect(m.entities.find(e => e.id === 'c')!.ownedBy).toBeNull();
    expect(m.entities.filter(e => e.parent).length).toBeLessThan(2);
    expect(C.normaliseModel(m)).toEqual(m);
  });
  it('model validation flags anomalies that change the interview', () => {
    const st = fromSample('rentdesk');
    const codes = C.validateModel(st.model, st.settings).map(i => i.code);
    expect(codes).toContain('UNMARKED_PROTECTED');
    expect(C.validateModel(C.normaliseModel({}), st.settings).filter(i => i.severity === 'error')).toHaveLength(2);
  });
});

describe('M5 interview', () => {
  it('TC-02 Level 1 asks no Level 2/3 questions in scope', () => {
    const l1 = answerAll(fromSample('rentdesk', { level: 1 }));
    expect(C.buildInterview(l1).filter(q => q.inScope).every(q => q.level === 1)).toBe(true);
    const l3 = answerAll(fromSample('rentdesk', { level: 3 }));
    expect(C.buildInterview(l3).filter(q => q.inScope).length).toBeGreaterThan(C.buildInterview(l1).filter(q => q.inScope).length);
  });
  it('TC-07 determinism: same inputs give byte-identical interviews (10 runs)', () => {
    const hashes = new Set<string>();
    for (let i = 0; i < 10; i++) hashes.add(createHash('sha256').update(JSON.stringify(C.buildInterview(answerAll(fromSample('rentdesk', { level: 3 }))))).digest('hex'));
    expect(hashes.size).toBe(1);
  });
  it('TC-08 every question traces to a rule, ASVS, CWE and NIST, with a reason', () => {
    for (const s of C.SAMPLES) for (const q of C.buildInterview(answerAll(fromSample(s.key, { level: 3, accessModel: 'ABAC' })))) {
      expect(q.rules.length).toBeGreaterThan(0);
      expect(q.tags.some(t => t.startsWith('ASVS '))).toBe(true);
      expect(q.tags.some(t => t.startsWith('CWE-'))).toBe(true);
      expect(q.tags.some(t => t.startsWith('NIST '))).toBe(true);
      expect(q.why.length).toBeGreaterThan(10);
      expect(q.text).not.toMatch(/\{\w+\}/);
    }
  });
  it('TC-10 building the interview never creates answers', () => {
    const st = fromSample('agency');
    C.buildInterview(st);
    expect(st.answers).toEqual({});
  });
  it('TC-11 agency sample asks about mark-paid, invites and the default role of joiners', () => {
    const ids = C.buildInterview(answerAll(fromSample('agency'))).map(q => q.id);
    expect(ids).toContain('ACT:invoice:mark_paid');
    expect(ids).toContain('INVITE');
    expect(ids).toContain('JOIN');
  });
  it('X-02 single-tenant projects get no tenant questions and no org scope', () => {
    const st = answerAll(fromSample('agency', { tenancy: 'single' }));
    const qs = C.buildInterview(st);
    expect(qs.some(q => q.key === 'ORGS')).toBe(false);
    expect(Object.keys(C.deriveDecisions(st)).some(k => k.startsWith('TEN:'))).toBe(false);
    expect(Object.values(C.deriveDecisions(st)).some(d => d.value === 'tenant')).toBe(false);
  });
  it('X-03 interview is prioritised: tiers ascending, cross-tenant first, risky actions before field details', () => {
    const qs = C.buildInterview(answerAll(fromSample('rentdesk', { level: 3 })));
    expect(qs[0].id).toBe('ORGS');
    for (let i = 1; i < qs.length; i++) expect(qs[i].tier).toBeGreaterThanOrEqual(qs[i - 1].tier);
    const t2 = qs.filter(q => q.tier === 2).map(q => q.rank);
    expect([...t2].sort((a, b) => a - b)).toEqual(t2);
    expect(qs.filter(q => q.kind === 'one').every(q => q.options.length <= 3)).toBe(true);
  });
  it('answers are validated against the question options', () => {
    const q = C.buildInterview(fromSample('agency')).find(x => x.key === 'INVITE')!;
    expect(C.validateAnswer(q, ['agency_owner']).ok).toBe(true);
    expect(C.validateAnswer(q, ['__none', 'client']).ok).toBe(false);
    expect(C.validateAnswer(q, ['root']).ok).toBe(false);
    expect(C.validateAnswer(q, 'agency_owner').ok).toBe(false);
  });
  it('CHANGE options narrow when the role can see only its own records', () => {
    const st = fromSample('agency');
    st.answers['SEE:client'] = { value: 'own', source: 'user' };
    expect(C.buildInterview(st).find(q => q.id === 'CHANGE:client')!.options.map(o => o.v)).toEqual(['none', 'own']);
  });
});

describe('M5 decisions, review and gating', () => {
  it('TC-09 every cell is decided once the interview is complete', () => {
    for (const s of C.SAMPLES) expect(C.undecidedCells(answerAll(fromSample(s.key)))).toEqual([]);
  });
  it('TC-16 the interview asks far fewer questions than there are cells', () => {
    for (const s of C.SAMPLES) {
      const st = answerAll(fromSample(s.key));
      const n = C.progress(st).total, cells = C.allCells(st.model, st.settings).length;
      expect(n).toBeLessThan(cells * 0.5);
    }
  });
  it('TC-17 generation for 15 entities x 6 roles x 6 actions is fast', () => {
    const model = C.normaliseModel({
      tenant: 'Org', roles: Array.from({ length: 6 }, (_, i) => ({ name: 'Role ' + i, kind: i ? 'staff' : 'admin' })),
      entities: Array.from({ length: 15 }, (_, i) => ({ name: 'Thing ' + i, shareable: true, hasStatus: true, fields: [{ name: 'status', protected: true }, { name: 'secret', sensitive: true }], actions: ['approve', 'pay', 'export', 'archive', 'sign', 'close'] }))
    });
    const t = performance.now();
    const st = answerAll({ settings: { ...C.DEFAULT_SETTINGS, level: 3, accessModel: 'ABAC' }, model, answers: {}, overrides: {} });
    C.deriveDecisions(st);
    expect(performance.now() - t).toBeLessThan(1500);
  });
  it('the Bolt defect is decidable: a client can be refused "mark paid" on their own invoice', () => {
    const st = fromSample('agency');
    answerAll(st, q => (q.key === 'ACT' ? ['agency_owner'] : q.kind === 'one' ? q.options[0].v : [q.options[0].v]));
    expect(C.deriveDecisions(st)['FLOW:client:invoice:mark_paid'].value).toBe('none');
  });
  it('no non-admin role can ever be granted the power to hand out admin', () => {
    const st = answerAll(fromSample('agency'), q => (q.key === 'INVITE' ? q.options.map(o => o.v) : q.kind === 'one' ? q.options[0].v : [q.options[0].v]));
    const d = C.deriveDecisions(st);
    expect(d['PRIV:team_member'].value).not.toContain('agency_owner');
    expect(d['PRIV:agency_owner'].value).toContain('agency_owner');
  });
  it('overrides win over derived cells and are validated', () => {
    const st = answerAll(fromSample('agency'));
    expect(C.validateOverride(st.model, st.settings, 'OBJ:client:invoice:read', 'own')).toBeNull();
    expect(C.validateOverride(st.model, st.settings, 'OBJ:client:invoice:read', 'root')).toBeTruthy();
    expect(C.validateOverride(st.model, st.settings, 'PRIV:client', 'own')).toBeTruthy();
    st.overrides['OBJ:client:invoice:read'] = 'own';
    const cell = C.reviewMatrix(st).find(m => m.entity === 'invoice')!.rows.find(r => r.role === 'client')!.cells.find(c => c.action === 'read')!;
    expect(cell).toMatchObject({ value: 'own', by: 'override', questionId: 'SEE:client' });
  });
  it('TC-23 methodology gating: Waterfall blocks deferral, Agile allows it, Lean caps at Level 1', () => {
    const wf = answerAll(fromSample('agency', { methodology: 'waterfall' }));
    wf.answers['INVITE'] = { value: null, deferred: true, source: 'user' };
    expect(C.interviewGate(wf).ok).toBe(false);
    expect(C.canDefer(wf)).toBe(false);
    const ag = answerAll(fromSample('agency', { methodology: 'agile' }));
    ag.answers['INVITE'] = { value: null, deferred: true, source: 'user' };
    expect(C.interviewGate(ag).ok).toBe(true);
    const lean = answerAll(fromSample('clinic', { methodology: 'lean', level: 3 }));
    const g = C.interviewGate(lean);
    expect(g.ok).toBe(true);
    expect(g.acceptedRisk.length).toBeGreaterThan(0);
  });
});

describe('M6 conflicts', () => {
  const allOpts = (q: Question) => (q.kind === 'one' ? q.options[0].v : q.options.map(o => o.v));
  it('a client allowed to mark their own invoice paid is a serious conflict that points back to its question (Bolt D-01)', () => {
    const st = answerAll(fromSample('agency'), allOpts);
    const c = C.findConflicts(st).filter(x => x.code === 'C-SELF-APPROVAL');
    expect(c.length).toBeGreaterThan(0);
    expect(c[0].severity).toBe('high');
    expect(c.some(x => x.questionId === 'ACT:invoice:mark_paid')).toBe(true);
    expect(c[0].rule).toBe('AC-FLOW');
  });
  it('a cell changed to "Everything" for a non-admin in a multi-tenant app is flagged, and the flag points to the grid', () => {
    const st = answerAll(fromSample('agency'));
    st.overrides['OBJ:team_member:project:read'] = 'all';
    const c = C.findConflicts(st).find(x => x.code === 'C-GLOBAL-SCOPE');
    expect(c).toMatchObject({ severity: 'high', questionId: null, cells: ['OBJ:team_member:project:read'] });
  });
  it('editing more than you can see is flagged; conflicts are sorted serious first', () => {
    const st = answerAll(fromSample('agency'));
    st.overrides['OBJ:client:project:read'] = 'none';
    st.overrides['OBJ:client:project:update'] = 'own';
    const all = C.findConflicts(st);
    expect(all.some(x => x.code === 'C-WRITE-WITHOUT-READ')).toBe(true);
    const order = { high: 0, medium: 1, low: 2 };
    expect(all.map(x => order[x.severity])).toEqual([...all.map(x => order[x.severity])].sort());
  });
  it('the default safe answers to the reviewed samples raise no serious conflict', () => {
    for (const k of ['rentdesk', 'agency', 'clinic']) {
      const st = answerAll(fromSample(k));
      expect(C.findConflicts(st).filter(x => x.severity === 'high')).toEqual([]);
    }
  });
});

describe('M7 outputs (spec and verify, sample projects)', () => {
  const full = (key: string) => ({ ...answerAll(fromSample(key)), idea: C.SAMPLES.find(s => s.key === key)!.idea });
  it('policy is deny-by-default and every rule traces to a question, a catalogue rule and its sources', () => {
    const pol = C.buildPolicy(full('agency'));
    expect(pol.default).toBe('deny');
    expect(pol.rules.length).toBeGreaterThan(20);
    for (const r of pol.rules) { expect(r.questionId).toBeTruthy(); expect(r.ruleRef.length).toBeGreaterThan(0); expect(r.source.some((t: string) => t.startsWith('NIST '))).toBe(true); }
  });
  it('every scope short of "all" yields an access test that must be refused', () => {
    const pol = C.buildPolicy(full('agency'));
    expect(pol.tests.length).toBeGreaterThan(20);
    expect(pol.tests.some(t => t.actor === 'client' && t.action === 'mark_paid' && t.expect === 'deny')).toBe(true);
    expect(new Set(pol.tests.map(t => t.id)).size).toBe(pol.tests.length);
  });
  it('the SRS lists each decided matrix cell once and the decisions of the product owner', () => {
    const p = full('rentdesk');
    const srs = C.buildSRS(p, '2026-12-17');
    const rows = srs.split('\n').filter(l => /^\| [^|]+ \| [^|]+ \| (Own|Org|All|—|\?) \|/.test(l));
    expect(rows.length).toBe(p.model.entities.length * p.model.roles.length);
    expect(srs).toContain('## 5. Decisions by the product owner');
    expect(srs).toContain('## 9. Traceability');
    expect(srs).not.toContain('| ? |');
  });
  it('the build prompt states deny-by-default and the number of tests', () => {
    const p = full('clinic');
    const pr = C.buildPrompt(p);
    expect(pr).toMatch(/Deny by default/);
    expect(pr).toContain(`${C.buildPolicy(p).tests.length} access tests`);
  });
  it('spec and verify are offered only for the reviewed samples; Waterfall blocks export until answered', () => {
    expect(C.isSampleProject({ idea: C.SAMPLES[0].idea })).toBe(true);
    expect(C.isSampleProject({ idea: 'A brand new idea for a gym booking app with trainers.' })).toBe(false);
    const wf = { ...fromSample('agency', { methodology: 'waterfall' }), idea: C.SAMPLES.find(s => s.key === 'agency')!.idea };
    expect(C.exportReadiness(wf).ok).toBe(false);
    expect(C.exportReadiness(full('agency')).ok).toBe(true);
  });
});
