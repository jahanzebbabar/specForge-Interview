// Shared types for the SpecForge domain core.

export type AccessModel = 'RBAC' | 'ABAC' | 'ReBAC';
export type Methodology = 'waterfall' | 'agile' | 'lean';
export type Tenancy = 'multi' | 'single';
export type AsvsLevel = 1 | 2 | 3;

export interface Settings {
  accessModel: AccessModel;
  methodology: Methodology;
  tenancy: Tenancy;
  level: AsvsLevel;
}

export type RoleKind = 'admin' | 'staff' | 'external';

export interface Role {
  id: string;
  name: string;
  kind: RoleKind;
  description: string;
}

export interface Field {
  name: string;
  sensitive: boolean;
  protected: boolean;
}

export interface Entity {
  id: string;
  name: string;
  description: string;
  parent: string | null;
  ownedBy: string | null;
  shareable: boolean;
  hasStatus: boolean;
  fields: Field[];
  actions: string[];
}

export interface DomainModel {
  appName: string;
  tenant: string | null;
  roles: Role[];
  entities: Entity[];
}

export type AnswerValue = string | string[];

export interface Answer {
  value: AnswerValue | null;
  deferred?: boolean;
  /** Always 'user'. The LLM gateway has no write path to answers (NFR-03). */
  source: 'user';
  at?: string;
}

export type Answers = Record<string, Answer>;

/** A cell value: a scope for CRUD/flows, a field list for field rules, yes/no for flags. */
export type DecisionValue = string | string[];

export interface Decision {
  value: DecisionValue;
  by: 'derived' | 'override';
  /** Interview question that decided this cell (null for pure overrides of undecided cells). */
  questionId: string | null;
}

export type Decisions = Record<string, Decision>;
export type Overrides = Record<string, DecisionValue | null>;

export interface ProjectState {
  settings: Settings;
  model: DomainModel;
  answers: Answers;
  overrides: Overrides;
}

export interface Option {
  v: string;
  label: string;
}

export interface Question {
  /** Stable id: key plus the cell it is about, e.g. "SEE:tenant" or "ACT:invoice:mark_paid". */
  id: string;
  key: string;
  tier: number;
  level: number;
  rank: number;
  kind: 'one' | 'many';
  rules: string[];
  role?: string;
  entity?: string;
  action?: string;
  text: string;
  why: string;
  options: Option[];
  none?: string;
  /** Standards tags derived from the rules: "ASVS 8.2.2", "API1:2023", "CWE-639", "NIST AC-3". */
  tags: string[];
  inScope: boolean;
}
