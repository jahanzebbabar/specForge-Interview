// Small, deterministic text helpers used to phrase questions.

export const slug = (s: unknown): string =>
  String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export const titleCase = (s: unknown): string =>
  String(s ?? '').trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

export const article = (w: string): string => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;

export const human = (a: string): string => a.replace(/_/g, ' ');

export const plural = (n: string): string =>
  /[^aeiou]y$/i.test(n) ? n.slice(0, -1) + 'ies' : /(s|x|ch|sh)$/i.test(n) ? n + 'es' : n + 's';

export const lc = (s: string): string => s.toLowerCase();

/** "mark_paid" + "an invoice" -> "mark an invoice as paid"; "approve" -> "approve an invoice". */
export const actPhrase = (act: string, noun: string): string =>
  /^mark_/.test(act) ? `mark ${noun} as ${human(act.slice(5))}` : `${human(act)} ${noun}`;

export const listWords = (a: string[]): string =>
  a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];

export const stem = (w: string): string =>
  /ies$/.test(w) ? w.slice(0, -3) + 'y'
    : /(sses|ches|shes|xes)$/.test(w) ? w.slice(0, -2)
    : /ss$/.test(w) ? w
    : w.replace(/s$/, '');

/** Fills {placeholders}; unknown placeholders are left visible so tests catch them. */
export const fill = (tpl: string, vars: Record<string, string>): string =>
  tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
