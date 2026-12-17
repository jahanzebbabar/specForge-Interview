import { useEffect, useState, type ReactNode } from 'react';
import { controlById, ruleById } from '@specforge/core';

export const Logo = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#17171a" /><path d="M9 21l7-11 7 11" fill="none" stroke="#ff6b4a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="16" cy="22" r="2" fill="#f2f2f0" /></svg>
);

let toastTimer: number | undefined;
export function toast(msg: string) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2400);
}

const tagClass = (t: string) => (t.startsWith('ASVS') ? 'asvs' : t.startsWith('API') ? 'api' : t.startsWith('CWE') ? 'cwe' : 'nist');

/** Resolves a question tag ("ASVS 8.2.2", "NIST AC-3", "CWE-639", "API1:2023") to its catalogue entry. */
export function describeTag(t: string) {
  const id = t.startsWith('NIST ') ? t.slice(5) : t;
  return controlById(id);
}

export function Tags({ tags, compact }: { tags: string[]; compact?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = compact ? tags.filter(t => t.startsWith('ASVS') || t.startsWith('NIST')).slice(0, 4) : tags;
  const c = open ? describeTag(open) : undefined;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 6 }}>
        {shown.map(t => (
          <button key={t} type="button" className={`tag ${tagClass(t)}`} onClick={() => setOpen(open === t ? null : t)} aria-expanded={open === t}>{t}</button>
        ))}
        {compact && tags.length > shown.length && <span className="dim mono" style={{ fontSize: 12 }}>+{tags.length - shown.length}</span>}
      </div>
      {open && c && (
        <div className="popover"><strong>{open} · {c.title}</strong>{c.text && <span>{c.text}</span>}</div>
      )}
    </div>
  );
}

export function RuleLine({ id }: { id: string }) {
  const r = ruleById(id);
  if (!r) return null;
  return <span><b>{r.id}</b> {r.title}</span>;
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: readonly { v: T; name: string; tech: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map(o => (
        <button type="button" role="radio" aria-checked={o.v === value} key={String(o.v)} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>
          <strong>{o.name}</strong><span>{o.tech}</span>
        </button>
      ))}
    </div>
  );
}

export function Busy({ on, children }: { on: boolean; children: ReactNode }) {
  return <>{on ? <span className="dim">Working…</span> : children}</>;
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
