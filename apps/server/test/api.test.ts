// API integration tests against a real PostgreSQL database.
// TEST_DATABASE_URL defaults to postgres://specforge:specforge@localhost:5432/specforge_test
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Question } from '@specforge/core';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDb, migrate } from '../src/db.js';
import { offlineGateway, type LlmGateway } from '../src/llm.js';

const url = process.env.TEST_DATABASE_URL || 'postgres://specforge:specforge@localhost:5432/specforge_test';
const db = createDb(url);
const cfg = { ...loadConfig({}), databaseUrl: url, cookieSecure: false };

// A stub LLM that records calls, so tests can prove the LLM never writes answers.
const calls: string[] = [];
const stubLlm: LlmGateway = {
  available: true,
  async decompose(idea) {
    calls.push('decompose');
    if (idea.includes('BROKEN')) return offlineGateway().decompose(idea, {} as any).then(r => ({ ...r, note: 'fell back' }));
    return {
      source: 'claude',
      model: {
        appName: 'Stub', tenant: 'Agency',
        roles: [{ id: 'owner', name: 'Owner', kind: 'admin', description: '' }, { id: 'client', name: 'Client', kind: 'external', description: '' }],
        entities: [{ id: 'invoice', name: 'Invoice', description: '', parent: null, ownedBy: 'client', shareable: false, hasStatus: true, fields: [{ name: 'status', sensitive: false, protected: true }], actions: ['mark_paid'] }]
      }
    };
  },
  async explain(q) { calls.push('explain'); return `Explains: ${q.text}`; }
};

const app = createApp(db, cfg, stubLlm);
const H = { 'x-specforge': '1' };

async function signUp(email: string) {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/register').set(H).send({ email, password: 'correct horse battery', name: 'T' });
  expect(r.status).toBe(201);
  return agent;
}

let alice: ReturnType<typeof request.agent>, mallory: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO public;');
  await migrate(db);
  alice = await signUp('alice@example.com');
  mallory = await signUp('mallory@example.com');
});
afterAll(async () => { await db.end(); });

describe('accounts and sessions', () => {
  it('rejects duplicate emails, weak passwords and wrong passwords', async () => {
    expect((await request(app).post('/api/auth/register').set(H).send({ email: 'ALICE@example.com', password: 'correct horse battery' })).status).toBe(409);
    expect((await request(app).post('/api/auth/register').set(H).send({ email: 'bob@example.com', password: 'short' })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'alice@example.com', password: 'wrong password!' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').set(H).send({ email: 'nobody@example.com', password: 'wrong password!' })).status).toBe(401);
  });
  it('session cookie is HttpOnly and SameSite=Strict; only a hash is stored', async () => {
    const r = await request(app).post('/api/auth/login').set(H).send({ email: 'alice@example.com', password: 'correct horse battery' });
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const token = cookie.match(/sf_session=([^;]+)/)![1];
    const rows = (await db.query('SELECT token_hash FROM sessions')).rows;
    expect(rows.some(x => x.token_hash.toString('base64url') === token)).toBe(false);
  });
  it('logout invalidates the session server-side', async () => {
    const a = request.agent(app);
    await a.post('/api/auth/login').set(H).send({ email: 'alice@example.com', password: 'correct horse battery' });
    expect((await a.get('/api/auth/me')).status).toBe(200);
    await a.post('/api/auth/logout').set(H);
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });
  it('state-changing requests without the custom header are refused (CSRF)', async () => {
    expect((await alice.post('/api/projects').send({})).status).toBe(403);
  });
  it('projects require a session', async () => {
    expect((await request(app).get('/api/projects')).status).toBe(401);
  });
});

describe('stage 1-3 flow', () => {
  let id: string;
  it('creates a project from a sample and validates settings strictly', async () => {
    const r = await alice.post('/api/projects').set(H).send({ sample: 'agency' });
    expect(r.status).toBe(201);
    id = r.body.id;
    expect(r.body.stage).toBe(2);
    expect((await alice.patch(`/api/projects/${id}`).set(H).send({ settings: { accessModel: 'RBAC', methodology: 'agile', tenancy: 'multi', level: 9 } })).status).toBe(400);
    const p = await alice.patch(`/api/projects/${id}`).set(H).send({ settings: { accessModel: 'RBAC', methodology: 'agile', tenancy: 'multi', level: 2 } });
    expect(p.status).toBe(200);
    expect(p.body.settings.methodology).toBe('agile');
  });
  it('rejects mass assignment of server-owned fields', async () => {
    const r = await alice.patch(`/api/projects/${id}`).set(H).send({ owner_id: 'x', model_confirmed_at: '2026-01-01' });
    expect(r.status).toBe(400);
  });
  it('blocks the interview until the model is confirmed', async () => {
    expect((await alice.get(`/api/projects/${id}/interview`)).status).toBe(409);
  });
  it('drafts the model (sample path) and confirms it', async () => {
    const d = await alice.post(`/api/projects/${id}/decompose`).set(H).send({ mode: 'sample' });
    expect(d.status).toBe(200);
    expect(d.body.modelSource).toBe('sample');
    expect(d.body.modelConfirmed).toBe(false);
    const c = await alice.post(`/api/projects/${id}/model/confirm`).set(H);
    expect(c.status).toBe(200);
    expect(c.body.stage).toBe(3);
  });
  it('serves the interview with standards tags, and accepts only legal answers', async () => {
    const r = await alice.get(`/api/projects/${id}/interview`);
    expect(r.status).toBe(200);
    const qs: Question[] = r.body.questions;
    expect(qs[0].id).toBe('ORGS');
    expect(qs[0].tags).toContain('ASVS 8.4.1');
    expect(qs[0].tags).toContain('NIST AC-4');
    expect((await alice.put(`/api/projects/${id}/answers/ORGS`).set(H).send({ value: 'maybe' })).status).toBe(400);
    expect((await alice.put(`/api/projects/${id}/answers/NOPE`).set(H).send({ value: 'never' })).status).toBe(404);
    expect((await alice.put(`/api/projects/${id}/answers/ORGS`).set(H).send({ value: 'never', source: 'llm' })).status).toBe(400);
    const ok = await alice.put(`/api/projects/${id}/answers/ORGS`).set(H).send({ value: 'never' });
    expect(ok.status).toBe(200);
    expect(ok.body.answers.ORGS).toMatchObject({ value: 'never', source: 'user' });
  });
  it('completes the interview; every cell is decided and the gate opens', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await alice.get(`/api/projects/${id}/interview`);
      const open = (r.body.questions as Question[]).filter(q => q.inScope && !r.body.answers[q.id]);
      if (!open.length) break;
      for (const q of open) {
        const value = q.kind === 'one' ? q.options[0].v : q.key === 'ACT' ? ['agency_owner'] : [q.options[0].v];
        expect((await alice.put(`/api/projects/${id}/answers/${encodeURIComponent(q.id)}`).set(H).send({ value })).status).toBe(200);
      }
    }
    const rv = await alice.get(`/api/projects/${id}/review`);
    expect(rv.body.undecided).toEqual([]);
    expect(rv.body.gate.ok).toBe(true);
    const inv = rv.body.matrix.find((m: any) => m.entity === 'invoice');
    const client = inv.rows.find((x: any) => x.role === 'client');
    expect(client.cells.find((c: any) => c.action === 'mark_paid').value).toBe('none');
  });
  it('defers only under Agile', async () => {
    expect((await alice.put(`/api/projects/${id}/answers/INVITE`).set(H).send({ deferred: true })).status).toBe(200);
    await alice.patch(`/api/projects/${id}`).set(H).send({ settings: { accessModel: 'RBAC', methodology: 'waterfall', tenancy: 'multi', level: 2 } });
    expect((await alice.put(`/api/projects/${id}/answers/INVITE`).set(H).send({ deferred: true })).status).toBe(409);
    expect((await alice.get(`/api/projects/${id}/interview`)).body.gate.ok).toBe(false);
    await alice.put(`/api/projects/${id}/answers/INVITE`).set(H).send({ value: ['agency_owner'] });
  });
  it('overrides a matrix cell, records it as the creator\'s decision, and can clear it', async () => {
    const cell = 'OBJ:client:invoice:read';
    expect((await alice.put(`/api/projects/${id}/overrides/${encodeURIComponent(cell)}`).set(H).send({ value: 'root' })).status).toBe(400);
    expect((await alice.put(`/api/projects/${id}/overrides/${encodeURIComponent('PRIV:client')}`).set(H).send({ value: 'own' })).status).toBe(400);
    const r = await alice.put(`/api/projects/${id}/overrides/${encodeURIComponent(cell)}`).set(H).send({ value: 'none' });
    expect(r.status).toBe(200);
    const c = r.body.matrix.find((m: any) => m.entity === 'invoice').rows.find((x: any) => x.role === 'client').cells.find((x: any) => x.action === 'read');
    expect(c).toMatchObject({ value: 'none', by: 'override' });
    const cl = await alice.put(`/api/projects/${id}/overrides/${encodeURIComponent(cell)}`).set(H).send({ value: null });
    expect(cl.body.overrides[cell]).toBeUndefined();
  });
  it('lists conflicts for the confirmed model, serious first', async () => {
    const c = await alice.get(`/api/projects/${id}/conflicts`);
    expect(c.status).toBe(200);
    expect(Array.isArray(c.body.conflicts)).toBe(true);
    expect(c.body.progress.open).toBe(0);
    for (const x of c.body.conflicts) expect(['high', 'medium', 'low']).toContain(x.severity);
  });
  it('writes the spec, policy, prompt and access tests for a sample project', async () => {
    const r = await alice.get(`/api/projects/${id}/spec`);
    expect(r.status).toBe(200);
    expect(r.body.readiness.ok).toBe(true);
    expect(r.body.srs).toContain('Authorization Requirements Specification');
    expect(r.body.policy.default).toBe('deny');
    expect(r.body.policy.tests.length).toBeGreaterThan(0);
    expect(r.body.prompt).toMatch(/Deny by default/);
  });
  it('exports decisions with traceability and keeps an audit trail', async () => {
    const e = await alice.get(`/api/projects/${id}/export`);
    expect(e.body.format).toBe('specforge-decisions');
    expect(e.body.decisions.every((d: any) => d.questionId === null || d.rules.length > 0)).toBe(true);
    const a = await alice.get(`/api/projects/${id}/audit`);
    expect(a.body.some((x: any) => x.kind === 'answer.set')).toBe(true);
    expect(a.body.some((x: any) => x.kind === 'override.set')).toBe(true);
  });

  it('another user cannot read, change, answer or delete the project (BOLA, ASVS 8.2.2)', async () => {
    expect((await mallory.get(`/api/projects/${id}`)).status).toBe(404);
    expect((await mallory.get(`/api/projects/${id}/interview`)).status).toBe(404);
    expect((await mallory.patch(`/api/projects/${id}`).set(H).send({ name: 'pwned' })).status).toBe(404);
    expect((await mallory.put(`/api/projects/${id}/answers/ORGS`).set(H).send({ value: 'some' })).status).toBe(404);
    expect((await mallory.put(`/api/projects/${id}/overrides/${encodeURIComponent('OBJ:client:invoice:read')}`).set(H).send({ value: 'all' })).status).toBe(404);
    expect((await mallory.get(`/api/projects/${id}/export`)).status).toBe(404);
    expect((await mallory.get(`/api/projects/${id}/conflicts`)).status).toBe(404);
    expect((await mallory.get(`/api/projects/${id}/spec`)).status).toBe(404);
    expect((await mallory.delete(`/api/projects/${id}`).set(H)).status).toBe(404);
    expect((await mallory.get('/api/projects')).body).toEqual([]);
    expect((await alice.get(`/api/projects/${id}`)).body.name).not.toBe('pwned');
  });
});

describe('LLM gateway boundaries', () => {
  it('Claude drafts the model but never writes an answer (NFR-03)', async () => {
    const r = await alice.post('/api/projects').set(H).send({ idea: 'An invoicing portal where agencies bill their clients and clients pay online.' });
    const d = await alice.post(`/api/projects/${r.body.id}/decompose`).set(H).send({ mode: 'claude' });
    expect(d.body.modelSource).toBe('claude');
    await alice.post(`/api/projects/${r.body.id}/model/confirm`).set(H);
    const before = calls.length;
    await alice.post(`/api/projects/${r.body.id}/explain/ORGS`).set(H);
    expect(calls.length).toBe(before + 1);
    const n = await db.query('SELECT count(*)::int AS n FROM answers WHERE project_id = $1', [r.body.id]);
    expect(n.rows[0].n).toBe(0);
  });
  it('falls back to the offline extractor and says so', async () => {
    const r = await alice.post('/api/projects').set(H).send({ idea: 'BROKEN: a clinic where patients book appointments with doctors.' });
    const d = await alice.post(`/api/projects/${r.body.id}/decompose`).set(H).send({ mode: 'claude' });
    expect(d.body.modelSource).toBe('offline');
    expect(d.body.note).toBeTruthy();
  });
  it('does not offer the spec for a new idea that is not a sample', async () => {
    const r = await alice.post('/api/projects').set(H).send({ idea: 'A booking app for gyms where trainers run classes and members book.' });
    await alice.post(`/api/projects/${r.body.id}/decompose`).set(H).send({ mode: 'offline' });
    await alice.post(`/api/projects/${r.body.id}/model/confirm`).set(H);
    expect((await alice.get(`/api/projects/${r.body.id}`)).body.isSample).toBe(false);
    expect((await alice.get(`/api/projects/${r.body.id}/spec`)).status).toBe(409);
  });
  it('refuses to decompose an idea that is too short', async () => {
    const r = await alice.post('/api/projects').set(H).send({ idea: 'tiny' });
    expect((await alice.post(`/api/projects/${r.body.id}/decompose`).set(H).send({ mode: 'offline' })).status).toBe(409);
  });
  it('rejects a model edit with unknown fields and normalises a valid one', async () => {
    const r = await alice.post('/api/projects').set(H).send({ idea: 'A booking app for gyms where trainers run classes and members book.' });
    const bad = await alice.put(`/api/projects/${r.body.id}/model`).set(H).send({ appName: 'X', tenant: null, roles: [], entities: [], isAdmin: true });
    expect(bad.status).toBe(400);
    const ok = await alice.put(`/api/projects/${r.body.id}/model`).set(H).send({
      appName: 'gym app', tenant: 'Gym',
      roles: [{ name: 'trainer', kind: 'staff', description: '' }, { name: 'Trainer', kind: 'staff', description: '' }],
      entities: [{ name: 'class', description: '', parent: 'ghost', ownedBy: null, shareable: false, hasStatus: false, fields: [], actions: ['book', 'read'] }]
    });
    expect(ok.status).toBe(200);
    expect(ok.body.model.roles).toHaveLength(1);
    expect(ok.body.model.entities[0].parent).toBeNull();
    expect(ok.body.model.entities[0].actions).toEqual(['book']);
  });
});
