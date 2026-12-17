// Typed client for the SpecForge API. Same-origin, cookie session, custom
// header on every request (the server rejects state changes without it).
import type { Answers, DomainModel, Policy, Overrides, Question, Settings, Tier } from '@specforge/core';

import { LocalError, localCall, localExportUrl } from './local';

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Static hosting build (Vercel): the core runs in the browser, data in localStorage. */
export const STANDALONE = import.meta.env.VITE_STANDALONE === '1';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (STANDALONE) {
    try { return JSON.parse(JSON.stringify(await localCall(method, path, body))) as T; }
    catch (e) { throw e instanceof LocalError ? new ApiError(e.status, e.message) : e; }
  }
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: { 'x-specforge': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  return data as T;
}

export interface User { id: string; email: string; name: string }
export interface ModelIssue { severity: 'error' | 'warning'; code: string; message: string; role?: string; entity?: string; field?: string; ref?: string }
export interface Progress { total: number; answered: number; deferred: number; open: number; byTier: Record<number, { total: number; answered: number }>; outOfScope: number }
export interface Gate { ok: boolean; reason: string; acceptedRisk: string[] }
export interface ProjectView {
  id: string; name: string; idea: string; settings: Settings; model: DomainModel;
  modelSource: 'claude' | 'offline' | 'sample' | 'manual' | null; modelConfirmed: boolean; catalogueVersion: string;
  createdAt: string; updatedAt: string; ideaValid: { ok: boolean; reason: string };
  modelIssues: ModelIssue[]; canConfirm: boolean; progress: Progress | null; stage: 1 | 2 | 3; isSample: boolean; note?: string | null;
}
export interface ProjectSummary { id: string; name: string; idea: string; settings: Settings; model_confirmed_at: string | null; updated_at: string; answered: number }
export interface Meta {
  catalogueVersion: string; coreVersion: string; llm: boolean; tiers: Tier[]; ideaMin: number; ideaMax: number;
  samples: { key: string; label: string; idea: string; settings: Settings }[];
}
export interface InterviewView { questions: Question[]; answers: Answers; tiers: Tier[]; progress: Progress; gate: Gate; canDefer: boolean; effectiveLevel: number }
export interface MatrixCell { cell: string; action: string; value: string | string[] | null; by: 'derived' | 'override' | null; questionId: string | null }
export interface ReviewView {
  matrix: { entity: string; actions: string[]; rows: { role: string; cells: MatrixCell[] }[] }[];
  flags: { cell: string; value: string | string[]; by: string; questionId: string | null }[];
  undecided: string[]; gate: Gate; overrides: Overrides;
}

export interface ConflictItem { severity: 'high' | 'medium' | 'low'; code: string; text: string; fix: string; cells: string[]; questionId: string | null; rule: string }
export interface ConflictsView { conflicts: ConflictItem[]; progress: Progress }

export interface SpecView { readiness: { ok: boolean; reason: string }; srs: string; policy: Policy; prompt: string; conflicts: number }

export const api = {
  meta: () => call<Meta>('GET', '/meta'),
  me: () => call<User>('GET', '/auth/me'),
  register: (email: string, password: string, name: string) => call<User>('POST', '/auth/register', { email, password, name }),
  login: (email: string, password: string) => call<User>('POST', '/auth/login', { email, password }),
  logout: () => call<{ ok: true }>('POST', '/auth/logout'),
  projects: () => call<ProjectSummary[]>('GET', '/projects'),
  create: (body: { sample?: string; idea?: string; settings?: Settings; name?: string }) => call<ProjectView>('POST', '/projects', body),
  project: (id: string) => call<ProjectView>('GET', `/projects/${id}`),
  patch: (id: string, body: { name?: string; idea?: string; settings?: Settings }) => call<ProjectView>('PATCH', `/projects/${id}`, body),
  remove: (id: string) => call<{ ok: true }>('DELETE', `/projects/${id}`),
  decompose: (id: string, mode: 'claude' | 'offline' | 'sample') => call<ProjectView>('POST', `/projects/${id}/decompose`, { mode }),
  saveModel: (id: string, model: unknown) => call<ProjectView>('PUT', `/projects/${id}/model`, model),
  confirm: (id: string) => call<ProjectView>('POST', `/projects/${id}/model/confirm`),
  interview: (id: string) => call<InterviewView>('GET', `/projects/${id}/interview`),
  answer: (id: string, qid: string, value: string | string[]) => call<InterviewView>('PUT', `/projects/${id}/answers/${encodeURIComponent(qid)}`, { value }),
  defer: (id: string, qid: string) => call<InterviewView>('PUT', `/projects/${id}/answers/${encodeURIComponent(qid)}`, { deferred: true }),
  clear: (id: string, qid: string) => call<InterviewView>('DELETE', `/projects/${id}/answers/${encodeURIComponent(qid)}`),
  explain: (id: string, qid: string) => call<{ text: string }>('POST', `/projects/${id}/explain/${encodeURIComponent(qid)}`),
  review: (id: string) => call<ReviewView>('GET', `/projects/${id}/review`),
  override: (id: string, cell: string, value: string | null) => call<ReviewView>('PUT', `/projects/${id}/overrides/${encodeURIComponent(cell)}`, { value }),
  conflicts: (id: string) => call<ConflictsView>('GET', `/projects/${id}/conflicts`),
  spec: (id: string) => call<SpecView>('GET', `/projects/${id}/spec`),
  exportUrl: (id: string) => (STANDALONE ? localExportUrl(id) : `/api/projects/${id}/export`)
};
