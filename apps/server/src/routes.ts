// HTTP API for stages 1-3: Idea, Model, Interview (+ Review).
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import * as C from '@specforge/core';
import { createSession, destroySession, dummyVerify, hashPassword, requireUser, verifyPassword } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { LlmGateway } from './llm.js';
import { audit, createProject, deleteProject, getProject, listProjects, stateOf, updateProject, type Project } from './projects.js';

// All bodies are parsed with strict schemas: unknown keys are rejected, so no
// field can be mass-assigned (ASVS 15.3.3).
const Email = z.string().trim().toLowerCase().email().max(254);
const Password = z.string().min(10, 'Use at least 10 characters.').max(200);
const SettingsSchema = z.object({
  accessModel: z.enum(['RBAC', 'ABAC', 'ReBAC']),
  methodology: z.enum(['waterfall', 'agile', 'lean']),
  tenancy: z.enum(['multi', 'single']),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)])
}).strict();
const ModelInput = z.object({
  appName: z.string().max(80),
  tenant: z.string().max(80).nullable(),
  roles: z.array(z.object({ id: z.string().max(80).optional(), name: z.string().max(80), kind: z.enum(['admin', 'staff', 'external']), description: z.string().max(200).default('') }).strict()).max(12),
  entities: z.array(z.object({
    id: z.string().max(80).optional(), name: z.string().max(80), description: z.string().max(200).default(''),
    parent: z.string().max(80).nullable(), ownedBy: z.string().max(80).nullable(),
    shareable: z.boolean(), hasStatus: z.boolean(),
    fields: z.array(z.object({ name: z.string().max(80), sensitive: z.boolean(), protected: z.boolean() }).strict()).max(20),
    actions: z.array(z.string().max(60)).max(10)
  }).strict()).max(20)
}).strict();

const bad = (res: Response, error: string, status = 400) => void res.status(status).json({ error });
const parse = <T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null => {
  const r = schema.safeParse(body);
  if (!r.success) { bad(res, r.error.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ')); return null; }
  return r.data;
};

/** Computed view of a project, everything derived by the deterministic core. */
function view(p: Project) {
  const s = stateOf(p);
  const issues = C.validateModel(p.model, p.settings);
  return {
    id: p.id, name: p.name, idea: p.idea, settings: p.settings, model: p.model,
    modelSource: p.model_source, modelConfirmed: !!p.model_confirmed_at, catalogueVersion: p.catalogue_version,
    createdAt: p.created_at, updatedAt: p.updated_at,
    ideaValid: C.validateIdea(p.idea),
    modelIssues: issues,
    canConfirm: C.canConfirm(p.model, p.settings),
    progress: p.model_confirmed_at ? C.progress(s) : null,
    stage: !C.validateIdea(p.idea).ok ? 1 : !p.model_confirmed_at ? 2 : 3,
    isSample: C.isSampleProject(p)
  };
}

export function apiRouter(db: Db, cfg: Config, llm: LlmGateway): Router {
  const r = Router();
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } });
  const llmLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: req => req.user?.id ?? 'anon', message: { error: 'Too many Claude requests. Wait a minute.' } });

  /* ------------------------------------------------------------ meta */
  r.get('/health', async (_req, res) => { await db.query('SELECT 1'); res.json({ ok: true }); });
  r.get('/meta', (_req, res) => res.json({
    catalogueVersion: C.CATALOGUE_VERSION, coreVersion: C.CORE_VERSION, llm: llm.available,
    settings: C.SETTINGS, defaults: C.DEFAULT_SETTINGS, tiers: C.TIERS, ideaMin: C.IDEA_MIN, ideaMax: C.IDEA_MAX,
    samples: C.SAMPLES.map(s => ({ key: s.key, label: s.label, idea: s.idea, settings: s.settings }))
  }));
  r.get('/catalogue', (_req, res) => res.json(C.CATALOGUE));

  /* ------------------------------------------------------------ auth */
  r.post('/auth/register', authLimiter, async (req, res) => {
    const b = parse(z.object({ email: Email, password: Password, name: z.string().trim().max(80).default('') }).strict(), req.body, res);
    if (!b) return;
    const hash = await hashPassword(b.password);
    const ins = await db.query<{ id: string }>('INSERT INTO users(email, name, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id', [b.email, b.name, hash]);
    if (!ins.rows[0]) return bad(res, 'That email already has an account. Sign in instead.', 409);
    await createSession(db, cfg, res, ins.rows[0].id);
    res.status(201).json({ id: ins.rows[0].id, email: b.email, name: b.name });
  });
  r.post('/auth/login', authLimiter, async (req, res) => {
    const b = parse(z.object({ email: Email, password: z.string().max(200) }).strict(), req.body, res);
    if (!b) return;
    const u = (await db.query<{ id: string; name: string; password_hash: string }>('SELECT id, name, password_hash FROM users WHERE email = $1', [b.email])).rows[0];
    if (!u) { await dummyVerify(b.password); return bad(res, 'Email or password is wrong.', 401); }
    if (!(await verifyPassword(b.password, u.password_hash))) return bad(res, 'Email or password is wrong.', 401);
    await createSession(db, cfg, res, u.id);
    res.json({ id: u.id, email: b.email, name: u.name });
  });
  r.post('/auth/logout', async (req, res) => { await destroySession(db, req, res); res.json({ ok: true }); });
  r.get('/auth/me', (req, res) => (req.user ? res.json(req.user) : bad(res, 'Not signed in.', 401)));

  /* ------------------------------------------------------- projects */
  r.use('/projects', requireUser);

  const load = async (req: Request, res: Response): Promise<Project | null> => {
    const p = await getProject(db, req.user!.id, String(req.params.id));
    if (!p) bad(res, 'Project not found.', 404);
    return p;
  };
  const needConfirmed = (p: Project, res: Response) => {
    if (!p.model_confirmed_at) { bad(res, 'Confirm the model before the interview.', 409); return false; }
    return true;
  };

  r.get('/projects', async (req, res) => res.json(await listProjects(db, req.user!.id)));

  r.post('/projects', async (req, res) => {
    const b = parse(z.object({ name: z.string().trim().max(80).optional(), idea: z.string().max(5000).optional(), settings: SettingsSchema.optional(), sample: z.string().max(40).optional() }).strict(), req.body, res);
    if (!b) return;
    const sample = b.sample ? C.SAMPLES.find(s => s.key === b.sample) : undefined;
    if (b.sample && !sample) return bad(res, 'Unknown sample.');
    const id = await createProject(db, req.user!.id, {
      name: b.name ?? (sample ? C.normaliseModel(sample.model).appName : ''),
      idea: sample?.idea ?? b.idea ?? '',
      settings: sample?.settings ?? b.settings ?? C.DEFAULT_SETTINGS
    });
    await audit(db, id, req.user!.id, 'project.created', { sample: b.sample ?? null });
    res.status(201).json(view((await getProject(db, req.user!.id, id))!));
  });

  r.get('/projects/:id', async (req, res) => { const p = await load(req, res); if (p) res.json(view(p)); });

  r.patch('/projects/:id', async (req, res) => {
    const p = await load(req, res); if (!p) return;
    const b = parse(z.object({ name: z.string().trim().max(80).optional(), idea: z.string().max(5000).optional(), settings: SettingsSchema.optional() }).strict(), req.body, res);
    if (!b) return;
    await updateProject(db, p.id, req.user!.id, b);
    if (b.settings) await audit(db, p.id, req.user!.id, 'settings.changed', { from: p.settings, to: b.settings });
    res.json(view((await getProject(db, req.user!.id, p.id))!));
  });

  r.delete('/projects/:id', async (req, res) => {
    const ok = await deleteProject(db, String(req.params.id), req.user!.id);
    return ok ? res.json({ ok: true }) : bad(res, 'Project not found.', 404);
  });

  /* ------------------------------------------------- stage 2: model */
  r.post('/projects/:id/decompose', llmLimiter, async (req, res) => {
    const p = await load(req, res); if (!p) return;
    const b = parse(z.object({ mode: z.enum(['claude', 'offline', 'sample']).default('claude') }).strict(), req.body ?? {}, res);
    if (!b) return;
    const iv = C.validateIdea(p.idea);
    if (!iv.ok) return bad(res, iv.reason, 409);
    let model: C.DomainModel, source: 'claude' | 'offline' | 'sample', note: string | undefined;
    const sample = C.SAMPLES.find(s => s.idea === p.idea);
    if (b.mode === 'sample') {
      if (!sample) return bad(res, 'This idea is not one of the reviewed samples.', 409);
      model = C.normaliseModel(sample.model); source = 'sample';
    } else if (b.mode === 'offline' || !llm.available) {
      model = C.heuristicDecompose(p.idea); source = 'offline';
      if (b.mode === 'claude') note = 'Claude is not configured on this server; drafted by keyword matching.';
    } else {
      ({ model, source, note } = await llm.decompose(p.idea, p.settings));
    }
    await updateProject(db, p.id, req.user!.id, { model, model_source: source, confirmed: false, name: p.name || model.appName });
    await audit(db, p.id, req.user!.id, 'model.drafted', { source, roles: model.roles.length, entities: model.entities.length });
    res.json({ ...view((await getProject(db, req.user!.id, p.id))!), note: note ?? null });
  });

  r.put('/projects/:id/model', async (req, res) => {
    const p = await load(req, res); if (!p) return;
    const b = parse(ModelInput, req.body, res);
    if (!b) return;
    const model = C.normaliseModel({ ...b, tenant: b.tenant ? { name: b.tenant } : null });
    await updateProject(db, p.id, req.user!.id, { model, model_source: p.model_source ?? 'manual', confirmed: false });
    res.json(view((await getProject(db, req.user!.id, p.id))!));
  });

  r.post('/projects/:id/model/confirm', async (req, res) => {
    const p = await load(req, res); if (!p) return;
    if (!C.validateIdea(p.idea).ok) return bad(res, 'Describe the idea first.', 409);
    if (!C.canConfirm(p.model, p.settings)) return bad(res, 'Fix the errors in the model first.', 409);
    await updateProject(db, p.id, req.user!.id, { confirmed: true });
    await audit(db, p.id, req.user!.id, 'model.confirmed', { roles: p.model.roles.map(r => r.id), entities: p.model.entities.map(e => e.id) });
    res.json(view((await getProject(db, req.user!.id, p.id))!));
  });

  /* --------------------------------------------- stage 3: interview */
  const interviewView = (p: Project) => {
    const s = stateOf(p);
    const questions = C.buildInterview(s);
    return {
      questions, answers: p.answers, tiers: C.TIERS,
      progress: C.progress(s, questions), gate: C.interviewGate(s), canDefer: C.canDefer(s),
      effectiveLevel: C.effectiveLevel(p.settings)
    };
  };

  r.get('/projects/:id/interview', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    res.json(interviewView(p));
  });

  r.put('/projects/:id/answers/:qid', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const qid = String(req.params.qid);
    const q = C.buildInterview(stateOf(p)).find(x => x.id === qid);
    if (!q) return bad(res, 'That question is not part of this interview.', 404);
    const b = parse(z.union([
      z.object({ value: z.union([z.string().max(80), z.array(z.string().max(80)).max(30)]) }).strict(),
      z.object({ deferred: z.literal(true) }).strict()
    ]), req.body, res);
    if (!b) return;
    if ('deferred' in b) {
      if (!C.canDefer(stateOf(p))) return bad(res, 'Only Agile projects can park a question for a later sprint.', 409);
      await db.query(`INSERT INTO answers(project_id, question_id, value, deferred) VALUES ($1, $2, NULL, true)
                      ON CONFLICT (project_id, question_id) DO UPDATE SET value = NULL, deferred = true, updated_at = now()`, [p.id, qid]);
      await audit(db, p.id, req.user!.id, 'answer.deferred', { questionId: qid });
    } else {
      const v = C.validateAnswer(q, b.value);
      if (!v.ok) return bad(res, v.error);
      await db.query(`INSERT INTO answers(project_id, question_id, value, deferred) VALUES ($1, $2, $3, false)
                      ON CONFLICT (project_id, question_id) DO UPDATE SET value = EXCLUDED.value, deferred = false, updated_at = now()`, [p.id, qid, JSON.stringify(v.value)]);
      await audit(db, p.id, req.user!.id, 'answer.set', { questionId: qid, value: v.value, previous: p.answers[qid]?.value ?? null, rules: q.rules });
    }
    await updateProject(db, p.id, req.user!.id, {});
    res.json(interviewView((await getProject(db, req.user!.id, p.id))!));
  });

  r.delete('/projects/:id/answers/:qid', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    await db.query('DELETE FROM answers WHERE project_id = $1 AND question_id = $2', [p.id, String(req.params.qid)]);
    await audit(db, p.id, req.user!.id, 'answer.cleared', { questionId: String(req.params.qid) });
    res.json(interviewView((await getProject(db, req.user!.id, p.id))!));
  });

  r.post('/projects/:id/explain/:qid', llmLimiter, async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const q = C.buildInterview(stateOf(p)).find(x => x.id === String(req.params.qid));
    if (!q) return bad(res, 'That question is not part of this interview.', 404);
    if (!llm.available) return bad(res, 'Explanations need Claude, which is not configured on this server.', 503);
    try { res.json({ text: await llm.explain(q) }); }
    catch (e) { bad(res, (e as Error).message, 502); }
  });

  /* ------------------------------------------------ stage 3: review */
  const reviewView = (p: Project) => {
    const s = stateOf(p);
    const decisions = C.deriveDecisions(s);
    const flags = Object.entries(decisions).filter(([k]) => !k.startsWith('OBJ:') && !k.startsWith('FLOW:')).map(([cell, d]) => ({ cell, ...d }));
    return { matrix: C.reviewMatrix(s), flags, undecided: C.undecidedCells(s), gate: C.interviewGate(s), overrides: p.overrides };
  };

  r.get('/projects/:id/review', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    res.json(reviewView(p));
  });

  r.put('/projects/:id/overrides/:cell', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const cell = String(req.params.cell);
    const b = parse(z.object({ value: z.string().max(20).nullable() }).strict(), req.body, res);
    if (!b) return;
    const err = C.validateOverride(p.model, p.settings, cell, b.value);
    if (err) return bad(res, err);
    if (b.value === null) await db.query('DELETE FROM overrides WHERE project_id = $1 AND cell_id = $2', [p.id, cell]);
    else await db.query(`INSERT INTO overrides(project_id, cell_id, value) VALUES ($1, $2, $3)
                         ON CONFLICT (project_id, cell_id) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [p.id, cell, JSON.stringify(b.value)]);
    await audit(db, p.id, req.user!.id, b.value === null ? 'override.cleared' : 'override.set', { cell, value: b.value, derived: C.deriveDecisions({ ...stateOf(p), overrides: {} })[cell]?.value ?? null });
    res.json(reviewView((await getProject(db, req.user!.id, p.id))!));
  });

  /* --------------------------------------------- stage 4: conflicts */
  r.get('/projects/:id/conflicts', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const s = stateOf(p);
    res.json({ conflicts: C.findConflicts(s), progress: C.progress(s) });
  });

  /* ------------------------------ stages 5-6: spec and verify (samples) */
  r.get('/projects/:id/spec', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const sp = { ...stateOf(p), idea: p.idea };
    if (!C.isSampleProject(sp)) return bad(res, 'Spec and Verify are shown for the three sample projects in this release.', 409);
    const policy = C.buildPolicy(sp);
    res.json({ readiness: C.exportReadiness(sp), srs: C.buildSRS(sp), policy, prompt: C.buildPrompt(sp), conflicts: C.findConflicts(sp).length });
  });

  /** Traceable hand-off for later stages (conflicts, spec, verify). */
  r.get('/projects/:id/export', async (req, res) => {
    const p = await load(req, res); if (!p || !needConfirmed(p, res)) return;
    const s = stateOf(p);
    const questions = C.buildInterview(s);
    const decisions = C.deriveDecisions(s);
    res.json({
      format: 'specforge-decisions', catalogueVersion: p.catalogue_version, exportedAt: new Date().toISOString(),
      project: { id: p.id, name: p.name, idea: p.idea, settings: p.settings, model: p.model, modelSource: p.model_source },
      interview: questions.map(q => ({ id: q.id, tier: q.tier, rules: q.rules, tags: q.tags, text: q.text, inScope: q.inScope, answer: p.answers[q.id] ?? null })),
      decisions: Object.entries(decisions).map(([cell, d]) => ({ cell, ...d, rules: d.questionId ? questions.find(q => q.id === d.questionId)?.rules ?? [] : [] })),
      conflicts: C.findConflicts(s),
      baseline: C.BASELINE,
      gate: C.interviewGate(s)
    });
  });

  r.get('/projects/:id/audit', async (req, res) => {
    const p = await load(req, res); if (!p) return;
    const rows = await db.query('SELECT kind, detail, at FROM audit_events WHERE project_id = $1 ORDER BY id DESC LIMIT 200', [p.id]);
    res.json(rows.rows);
  });

  return r;
}
