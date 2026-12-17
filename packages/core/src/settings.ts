// M1 Project settings: the four "hyperparameters" of a project, asked in plain words.
import type { Settings } from './types.js';

export const SETTINGS = {
  methodology: {
    label: 'How will you build it?',
    options: [
      { v: 'waterfall', name: 'Plan it all first', tech: 'Waterfall', desc: 'Every question must be answered before the interview closes.' },
      { v: 'agile', name: 'In sprints', tech: 'Agile / Scrum', desc: 'You can park questions for a later sprint.' },
      { v: 'lean', name: 'Quick MVP', tech: 'Lean', desc: 'Only the essentials are asked; the rest is logged as a known risk.' }
    ]
  },
  tenancy: {
    label: 'Who will use it?',
    options: [
      { v: 'multi', name: 'Many organisations', tech: 'Multi-tenant', desc: 'Each one must only ever see its own data.' },
      { v: 'single', name: 'One organisation', tech: 'Single tenant', desc: 'Everyone belongs to the same organisation.' }
    ]
  },
  level: {
    label: 'How sensitive is the data?',
    options: [
      { v: 1, name: 'Everyday', tech: 'ASVS L1', desc: 'Basic protection.' },
      { v: 2, name: 'Business or personal', tech: 'ASVS L2', desc: 'Adds questions about private and locked fields.' },
      { v: 3, name: 'Money, health or legal', tech: 'ASVS L3', desc: 'Adds sign-off and hardening questions.' }
    ]
  },
  accessModel: {
    label: 'How are permissions decided?',
    options: [
      { v: 'RBAC', name: 'By role', tech: 'RBAC · NIST AC-3(7), INCITS 359', desc: 'What you can do depends on your role.' },
      { v: 'ABAC', name: 'By role and status', tech: 'ABAC · NIST AC-3(13), SP 800-162', desc: 'Also asks what happens once a record is final.' },
      { v: 'ReBAC', name: 'By what you are linked to', tech: 'ReBAC · Zanzibar', desc: 'Access follows ownership, e.g. building, unit, lease.' }
    ]
  }
} as const;

export type SettingKey = keyof typeof SETTINGS;

export const DEFAULT_SETTINGS: Settings = { accessModel: 'RBAC', methodology: 'agile', tenancy: 'multi', level: 2 };

/** Lean MVP caps the effective level at 1; everything above becomes accepted risk. */
export const effectiveLevel = (s: Settings): number => (s.methodology === 'lean' ? 1 : Number(s.level) || 1);

/** Returns a valid Settings object or the list of invalid keys. */
export function validateSettings(input: unknown): { ok: true; settings: Settings } | { ok: false; errors: string[] } {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const errors: string[] = [];
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(SETTINGS) as SettingKey[]) {
    const allowed = SETTINGS[k].options.map(o => o.v as unknown);
    const v = k === 'level' ? Number(s[k]) : s[k];
    if (!allowed.includes(v)) errors.push(k);
    out[k] = v;
  }
  for (const k of Object.keys(s)) if (!(k in SETTINGS)) errors.push(k);
  return errors.length ? { ok: false, errors } : { ok: true, settings: out as unknown as Settings };
}

export const IDEA_MIN = 20;
export const IDEA_MAX = 5000;

/** M2 Idea capture validation (FR-06, TC-03). */
export function validateIdea(text: unknown): { ok: boolean; reason: string } {
  const n = String(text ?? '').trim().length;
  if (n < IDEA_MIN) return { ok: false, reason: `Describe the idea in at least ${IDEA_MIN} characters.` };
  if (n > IDEA_MAX) return { ok: false, reason: `Keep the idea under ${IDEA_MAX} characters (now ${n}).` };
  return { ok: true, reason: '' };
}
