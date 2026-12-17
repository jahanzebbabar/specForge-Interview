// Browser-only backend for static hosting (Vercel, GitHub Pages). Enabled with
// VITE_STANDALONE=1 at build time. It answers the same routes as apps/server,
// using the same deterministic core, and keeps projects in localStorage.
// Not a security boundary: it is a single-user demo of stages 1-3. The real
// deployment is the Express + PostgreSQL server (apps/server).
import * as C from '@specforge/core';

type Answer = C.Answer;
interface LocalProject {
  id: string; name: string; idea: string; settings: C.Settings; model: C.DomainModel;
  model_source: 'claude' | 'offline' | 'sample' | 'manual' | null;
  model_confirmed_at: string | null; catalogue_version: string; created_at: string; updated_at: string;
  answers: C.Answers; overrides: C.Overrides; audit: { kind: string; detail: unknown; at: string }[];
}
interface Store { user: { id: string; email: string; name: string } | null; projects: LocalProject[] }

const KEY = 'specforge.local.v1';
const now = () => new Date().toISOString();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)));

function load(): Store {
  try { const s = JSON.parse(localStorage.getItem(KEY) || ''); if (s && Array.isArray(s.projects)) return s; } catch { /* first visit */ }
  return { user: { id: uuid(), email: 'demo@specforge.local', name: 'Demo user' }, projects: [] };
}
function save(s: Store) { localStorage.setItem(KEY, JSON.stringify(s)); }

export class LocalError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (message: string, status = 400): never => { throw new LocalError(status, message); };

const stateOf = (p: LocalProject): C.ProjectState => ({ settings: p.settings, model: p.model, answers: p.answers, overrides: p.overrides });

function view(p: LocalProject) {
  const s = stateOf(p);
  return {
    id: p.id, name: p.name, idea: p.idea, settings: p.settings, model: p.model,
    modelSource: p.model_source, modelConfirmed: !!p.model_confirmed_at, catalogueVersion: p.catalogue_version,
    createdAt: p.created_at, updatedAt: p.updated_at,
    ideaValid: C.validateIdea(p.idea),
    modelIssues: C.validateModel(p.model, p.settings),
    canConfirm: C.canConfirm(p.model, p.settings),
    progress: p.model_confirmed_at ? C.progress(s) : null,
    stage: !C.validateIdea(p.idea).ok ? 1 : !p.model_confirmed_at ? 2 : 3,
    isSample: C.isSampleProject(p)
  };
}
function interviewView(p: LocalProject) {
  const s = stateOf(p);
  const questions = C.buildInterview(s);
  return { questions, answers: p.answers, tiers: C.TIERS, progress: C.progress(s, questions), gate: C.interviewGate(s), canDefer: C.canDefer(s), effectiveLevel: C.effectiveLevel(p.settings) };
}
function reviewView(p: LocalProject) {
  const s = stateOf(p);
  const decisions = C.deriveDecisions(s);
  const flags = Object.entries(decisions).filter(([k]) => !k.startsWith('OBJ:') && !k.startsWith('FLOW:')).map(([cell, d]) => ({ cell, ...d }));
  return { matrix: C.reviewMatrix(s), flags, undecided: C.undecidedCells(s), gate: C.interviewGate(s), overrides: p.overrides };
}
export function exportDoc(p: LocalProject) {
  const s = stateOf(p);
  const questions = C.buildInterview(s);
  const decisions = C.deriveDecisions(s);
  return {
    format: 'specforge-decisions', catalogueVersion: p.catalogue_version, exportedAt: now(),
    project: { id: p.id, name: p.name, idea: p.idea, settings: p.settings, model: p.model, modelSource: p.model_source },
    interview: questions.map(q => ({ id: q.id, tier: q.tier, rules: q.rules, tags: q.tags, text: q.text, inScope: q.inScope, answer: p.answers[q.id] ?? null })),
    decisions: Object.entries(decisions).map(([cell, d]) => ({ cell, ...d, rules: d.questionId ? questions.find(q => q.id === d.questionId)?.rules ?? [] : [] })),
    conflicts: C.findConflicts(s), baseline: C.BASELINE, gate: C.interviewGate(s)
  };
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
function settingsOf(v: unknown): C.Settings | undefined {
  if (v === undefined) return undefined;
  const r = C.validateSettings(v);
  if (!r.ok) fail(r.errors.join('; '));
  return (r as { ok: true; settings: C.Settings }).settings;
}

/** Handles one API call in the browser. Mirrors apps/server/src/routes.ts. */
export async function localCall(method: string, path: string, body?: any): Promise<unknown> {
  const s = load();
  const m = path.match(/^\/projects\/([^/]+)(?:\/(.+))?$/);
  const seg = m?.[2] ?? '';
  const audit = (p: LocalProject, kind: string, detail: unknown = {}) => { p.audit.unshift({ kind, detail, at: now() }); p.audit.length = Math.min(p.audit.length, 200); };
  const touch = (p: LocalProject) => { p.updated_at = now(); save(s); };

  if (method === 'GET' && path === '/meta') return {
    catalogueVersion: C.CATALOGUE_VERSION, coreVersion: C.CORE_VERSION, llm: false,
    settings: C.SETTINGS, defaults: C.DEFAULT_SETTINGS, tiers: C.TIERS, ideaMin: C.IDEA_MIN, ideaMax: C.IDEA_MAX,
    samples: C.SAMPLES.map(x => ({ key: x.key, label: x.label, idea: x.idea, settings: x.settings }))
  };
  if (method === 'GET' && path === '/catalogue') return C.CATALOGUE;
  if (method === 'GET' && path === '/auth/me') { if (!s.user) fail('Not signed in.', 401); save(s); return s.user; }
  if (method === 'POST' && (path === '/auth/login' || path === '/auth/register')) {
    const email = String(body?.email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Enter a valid email.');
    s.user = { id: s.user?.id ?? uuid(), email, name: String(body?.name ?? '') || email.split('@')[0] };
    save(s); return s.user;
  }
  if (method === 'POST' && path === '/auth/logout') { s.user = null; save(s); return { ok: true }; }

  if (!s.user) fail('Not signed in.', 401);

  if (path === '/projects' && method === 'GET') {
    return [...s.projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(p => ({
      id: p.id, name: p.name, idea: p.idea, settings: p.settings, model_confirmed_at: p.model_confirmed_at, updated_at: p.updated_at,
      answered: Object.values(p.answers).filter(a => a.value != null).length
    }));
  }
  if (path === '/projects' && method === 'POST') {
    const sample = body?.sample ? C.SAMPLES.find(x => x.key === body.sample) : undefined;
    if (body?.sample && !sample) fail('Unknown sample.');
    const t = now();
    const p: LocalProject = {
      id: uuid(), name: str(body?.name, 80) ?? (sample ? C.normaliseModel(sample.model).appName : ''),
      idea: sample?.idea ?? str(body?.idea, 5000) ?? '', settings: sample?.settings ?? settingsOf(body?.settings) ?? C.DEFAULT_SETTINGS,
      model: C.normaliseModel({}), model_source: null, model_confirmed_at: null, catalogue_version: C.CATALOGUE_VERSION,
      created_at: t, updated_at: t, answers: {}, overrides: {}, audit: []
    };
    audit(p, 'project.created', { sample: body?.sample ?? null });
    s.projects.push(p); save(s); return view(p);
  }
  if (!m) fail('Not found.', 404);

  const p = s.projects.find(x => x.id === m![1]) ?? fail('Project not found.', 404);
  const needConfirmed = () => { if (!p.model_confirmed_at) fail('Confirm the model before the interview.', 409); };

  if (seg === '' && method === 'GET') return view(p);
  if (seg === '' && method === 'PATCH') {
    if (body?.name !== undefined) p.name = str(body.name, 80) ?? fail('name: too long');
    if (body?.idea !== undefined) p.idea = str(body.idea, 5000) ?? fail('idea: too long');
    if (body?.settings !== undefined) { audit(p, 'settings.changed', { from: p.settings, to: body.settings }); p.settings = settingsOf(body.settings)!; }
    touch(p); return view(p);
  }
  if (seg === '' && method === 'DELETE') { s.projects = s.projects.filter(x => x.id !== p.id); save(s); return { ok: true }; }

  if (seg === 'decompose' && method === 'POST') {
    const iv = C.validateIdea(p.idea);
    if (!iv.ok) fail(iv.reason, 409);
    const mode = body?.mode ?? 'claude';
    const sample = C.SAMPLES.find(x => x.idea === p.idea);
    let note: string | null = null;
    if (mode === 'sample') {
      if (!sample) fail('This idea is not one of the reviewed samples.', 409);
      p.model = C.normaliseModel(sample!.model); p.model_source = 'sample';
    } else {
      p.model = C.heuristicDecompose(p.idea); p.model_source = 'offline';
      if (mode === 'claude') note = 'This is the browser demo, so Claude is off. The model was drafted by keyword matching.';
    }
    p.model_confirmed_at = null; p.name = p.name || p.model.appName;
    audit(p, 'model.drafted', { source: p.model_source }); touch(p);
    return { ...view(p), note };
  }
  if (seg === 'model' && method === 'PUT') {
    p.model = C.normaliseModel({ ...body, tenant: body?.tenant ? { name: body.tenant } : null });
    p.model_source = p.model_source ?? 'manual'; p.model_confirmed_at = null; touch(p); return view(p);
  }
  if (seg === 'model/confirm' && method === 'POST') {
    if (!C.validateIdea(p.idea).ok) fail('Describe the idea first.', 409);
    if (!C.canConfirm(p.model, p.settings)) fail('Fix the errors in the model first.', 409);
    p.model_confirmed_at = now(); audit(p, 'model.confirmed'); touch(p); return view(p);
  }
  if (seg === 'interview' && method === 'GET') { needConfirmed(); return interviewView(p); }
  const ans = seg.match(/^answers\/(.+)$/);
  if (ans) {
    needConfirmed();
    const qid = decodeURIComponent(ans[1]);
    if (method === 'DELETE') { delete p.answers[qid]; audit(p, 'answer.cleared', { questionId: qid }); touch(p); return interviewView(p); }
    const q = C.buildInterview(stateOf(p)).find(x => x.id === qid) ?? fail('That question is not part of this interview.', 404);
    if (body?.deferred === true) {
      if (!C.canDefer(stateOf(p))) fail('Only Agile projects can park a question for a later sprint.', 409);
      p.answers[qid] = { value: null, deferred: true, source: 'user', at: now() } as Answer;
    } else {
      const v = C.validateAnswer(q, body?.value);
      if (!v.ok) fail(v.error);
      p.answers[qid] = { value: (v as { ok: true; value: string | string[] }).value, deferred: false, source: 'user', at: now() } as Answer;
    }
    audit(p, 'answer.set', { questionId: qid }); touch(p); return interviewView(p);
  }
  if (seg.startsWith('explain/')) { needConfirmed(); fail('Explanations need Claude, which is off in this browser demo.', 503); }
  if (seg === 'review' && method === 'GET') { needConfirmed(); return reviewView(p); }
  const ov = seg.match(/^overrides\/(.+)$/);
  if (ov && method === 'PUT') {
    needConfirmed();
    const cell = decodeURIComponent(ov[1]);
    const value = body?.value ?? null;
    const err = C.validateOverride(p.model, p.settings, cell, value);
    if (err) fail(err);
    if (value === null) delete p.overrides[cell]; else p.overrides[cell] = value;
    audit(p, value === null ? 'override.cleared' : 'override.set', { cell, value }); touch(p); return reviewView(p);
  }
  if (seg === 'conflicts' && method === 'GET') { needConfirmed(); return { conflicts: C.findConflicts(stateOf(p)), progress: C.progress(stateOf(p)) }; }
  if (seg === 'spec' && method === 'GET') {
    needConfirmed();
    const sp = { ...stateOf(p), idea: p.idea };
    if (!C.isSampleProject(sp)) fail('Spec and Verify are shown for the three sample projects in this release.', 409);
    return { readiness: C.exportReadiness(sp), srs: C.buildSRS(sp), policy: C.buildPolicy(sp), prompt: C.buildPrompt(sp), conflicts: C.findConflicts(sp).length };
  }
  if (seg === 'export' && method === 'GET') { needConfirmed(); return exportDoc(p); }
  if (seg === 'audit' && method === 'GET') return p.audit;
  return fail('Not found.', 404);
}

/** Export link for static hosting: a data URL built from the stored project. */
export function localExportUrl(id: string): string {
  const p = load().projects.find(x => x.id === id);
  if (!p || !p.model_confirmed_at) return '#';
  return 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportDoc(p), null, 2));
}
