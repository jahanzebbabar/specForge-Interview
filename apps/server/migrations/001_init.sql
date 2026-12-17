-- SpecForge schema v1: accounts, sessions, projects, answers, overrides, audit.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
  name          text NOT NULL DEFAULT '' CHECK (length(name) <= 80),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Reference tokens: only the SHA-256 of the random token is stored (ASVS 7.2.3).
CREATE TABLE sessions (
  token_hash   bytea PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE projects (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name               text NOT NULL DEFAULT '' CHECK (length(name) <= 80),
  idea               text NOT NULL DEFAULT '' CHECK (length(idea) <= 5000),
  settings           jsonb NOT NULL,
  model              jsonb NOT NULL,
  model_source       text CHECK (model_source IN ('claude', 'offline', 'sample', 'manual')),
  model_confirmed_at timestamptz,
  catalogue_version  text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX projects_owner_idx ON projects(owner_id, updated_at DESC);

-- Answers are only ever written by the creator through the API (source = 'user').
CREATE TABLE answers (
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  question_id text NOT NULL CHECK (length(question_id) <= 200),
  value       jsonb,
  deferred    boolean NOT NULL DEFAULT false,
  source      text NOT NULL DEFAULT 'user' CHECK (source = 'user'),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, question_id)
);

CREATE TABLE overrides (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  cell_id    text NOT NULL CHECK (length(cell_id) <= 200),
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, cell_id)
);

-- Who decided what, when (traceability, NIST AU-2 / AU-10 style evidence).
CREATE TABLE audit_events (
  id         bigserial PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  kind       text NOT NULL,
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_project_idx ON audit_events(project_id, id);
