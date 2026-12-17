// Claude gateway contract, with a fake Anthropic client (no network, no key).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SAMPLES, buildInterview, normaliseModel } from '@specforge/core';
import { claudeGateway, DECOMPOSITION_JSON_SCHEMA } from '../src/llm.js';

const fake = (reply: { text?: string; stop_reason?: string; throws?: Error }) => {
  const seen: any[] = [];
  const client = { beta: { messages: { create: async (req: any) => { seen.push(req); if (reply.throws) throw reply.throws; return { stop_reason: reply.stop_reason ?? 'end_turn', content: [{ type: 'text', text: reply.text ?? '' }] }; } } } };
  return { client: client as any, seen };
};
const good = JSON.stringify({
  appName: 'Desk', tenant: { name: 'Company' },
  roles: [{ name: 'Owner', kind: 'admin', description: '' }, { name: 'Client', kind: 'external', description: '' }],
  entities: [{ name: 'Invoice', description: '', parent: null, ownedBy: 'Client', shareable: false, hasStatus: true, fields: [{ name: 'status', sensitive: false, protected: true }], actions: ['mark_paid'] }]
});

describe('Claude gateway', () => {
  it('sends structured-output, fallback and system settings, and accepts valid JSON', async () => {
    const f = fake({ text: good });
    const r = await claudeGateway({ model: 'claude-opus-5-5', timeoutMs: 1000, client: f.client }).decompose('An invoicing portal for companies and clients', DEFAULT_SETTINGS);
    expect(r.source).toBe('claude');
    expect(r.model.entities[0].ownedBy).toBe('client');
    const req = f.seen[0];
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.output_config.format).toEqual({ type: 'json_schema', schema: DECOMPOSITION_JSON_SCHEMA });
    expect(req.fallbacks).toBe('default');
    expect(req.system).toMatch(/never decide who may do what/i);
    expect(req.messages[0].content).toContain('<product_idea>');
  });
  it.each([
    ['non-JSON', { text: 'Sure! Here is the model' }],
    ['schema mismatch', { text: JSON.stringify({ roles: 'admin' }) }],
    ['refusal', { text: '', stop_reason: 'refusal' }],
    ['truncated', { text: good.slice(0, 50), stop_reason: 'max_tokens' }],
    ['network error', { throws: new Error('timeout') }]
  ])('falls back to the offline extractor on %s', async (_n, reply) => {
    const f = fake(reply as any);
    const r = await claudeGateway({ model: 'm', timeoutMs: 1000, client: f.client }).decompose('A clinic where patients book appointments with doctors.', DEFAULT_SETTINGS);
    expect(r.source).toBe('offline');
    expect(r.note).toMatch(/Claude was unavailable/);
    expect(r.model.roles.length).toBeGreaterThan(0);
  });
  it('explain sends the question as data and forbids recommendations', async () => {
    const f = fake({ text: 'This asks whether...' });
    const s = SAMPLES[1];
    const q = buildInterview({ settings: s.settings, model: normaliseModel(s.model), answers: {}, overrides: {} })[0];
    const text = await claudeGateway({ model: 'm', timeoutMs: 1000, client: f.client }).explain(q);
    expect(text).toBe('This asks whether...');
    expect(f.seen[0].system).toMatch(/Never recommend/);
    expect(f.seen[0].messages[0].content).toContain(`<question>${q.text}</question>`);
  });
});
