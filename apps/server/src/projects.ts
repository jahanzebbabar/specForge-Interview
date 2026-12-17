// Project repository. Every query is scoped by owner_id: a project id alone
// never grants access (object-level authorization, ASVS 8.2.2 / NIST AC-3).
import {
  CATALOGUE_VERSION, DEFAULT_SETTINGS, normaliseModel,
  type Answers, type DomainModel, type Overrides, type ProjectState, type Settings
} from '@specforge/core';
import type { Db } from './db.js';

export interface ProjectRow {
  id: string; owner_id: string; name: string; idea: string;
  settings: Settings; model: DomainModel;
  model_source: 'claude' | 'offline' | 'sample' | 'manual' | null;
  model_confirmed_at: string | null; catalogue_version: string;
  created_at: string; updated_at: string;
}

export interface Project extends ProjectRow { answers: Answers; overrides: Overrides }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listProjects(db: Db, ownerId: string) {
  const r = await db.query(
    `SELECT p.id, p.name, p.idea, p.settings, p.model_confirmed_at, p.updated_at,
            (SELECT count(*)::int FROM answers a WHERE a.project_id = p.id AND a.value IS NOT NULL) AS answered
     FROM projects p WHERE p.owner_id = $1 ORDER BY p.updated_at DESC LIMIT 200`, [ownerId]);
  return r.rows;
}

export async function createProject(db: Db, ownerId: string, p: { name?: string; idea?: string; settings?: Settings; model?: DomainModel; modelSource?: ProjectRow['model_source'] }) {
  const r = await db.query<{ id: string }>(
    `INSERT INTO projects(owner_id, name, idea, settings, model, model_source, catalogue_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [ownerId, p.name ?? '', p.idea ?? '', JSON.stringify(p.settings ?? DEFAULT_SETTINGS), JSON.stringify(p.model ?? normaliseModel({})), p.modelSource ?? null, CATALOGUE_VERSION]);
  return r.rows[0].id;
}

/** Loads a project only if it belongs to ownerId; otherwise null (callers answer 404, never 403, to avoid id probing). */
export async function getProject(db: Db, ownerId: string, id: string): Promise<Project | null> {
  if (!UUID.test(id)) return null;
  const r = await db.query<ProjectRow>('SELECT * FROM projects WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  const row = r.rows[0];
  if (!row) return null;
  const [a, o] = await Promise.all([
    db.query<{ question_id: string; value: any; deferred: boolean; updated_at: Date }>('SELECT question_id, value, deferred, updated_at FROM answers WHERE project_id = $1', [id]),
    db.query<{ cell_id: string; value: any }>('SELECT cell_id, value FROM overrides WHERE project_id = $1', [id])
  ]);
  const answers: Answers = {};
  for (const x of a.rows) answers[x.question_id] = { value: x.value, deferred: x.deferred, source: 'user', at: x.updated_at.toISOString() };
  const overrides: Overrides = {};
  for (const x of o.rows) overrides[x.cell_id] = x.value;
  return { ...row, answers, overrides };
}

export const stateOf = (p: Project): ProjectState => ({ settings: p.settings, model: p.model, answers: p.answers, overrides: p.overrides });

export async function updateProject(db: Db, id: string, ownerId: string, patch: Partial<Pick<ProjectRow, 'name' | 'idea' | 'settings' | 'model' | 'model_source'>> & { confirmed?: boolean }) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.idea !== undefined) add('idea', patch.idea);
  if (patch.settings !== undefined) add('settings', JSON.stringify(patch.settings));
  if (patch.model !== undefined) add('model', JSON.stringify(patch.model));
  if (patch.model_source !== undefined) add('model_source', patch.model_source);
  if (patch.confirmed !== undefined) sets.push(`model_confirmed_at = ${patch.confirmed ? 'now()' : 'NULL'}`);
  sets.push('updated_at = now()');
  vals.push(id, ownerId);
  await db.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND owner_id = $${vals.length}`, vals);
}

export async function deleteProject(db: Db, id: string, ownerId: string) {
  const r = await db.query('DELETE FROM projects WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  return (r.rowCount ?? 0) > 0;
}

export async function audit(db: Db, projectId: string, userId: string, kind: string, detail: object = {}) {
  await db.query('INSERT INTO audit_events(project_id, user_id, kind, detail) VALUES ($1, $2, $3, $4)', [projectId, userId, kind, JSON.stringify(detail)]);
}
