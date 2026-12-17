// Stage 5: the specification (SRS, JSON policy, build prompt), as in the MVS prototype.
// Shown for the reviewed sample projects in this release.
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { api, type ProjectView, type SpecView } from '../api';
import { toast } from '../ui';

/** Minimal markdown for the generated SRS: headings, tables, lists, bold, <sub>. */
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|<sub>(.*?)<\/sub>/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  const plain = (t: string) => t.replace(/\\\*/g, '*');
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(plain(s.slice(last, m.index)));
    out.push(m[1] !== undefined ? <strong key={k++}>{plain(m[1])}</strong> : <sub key={k++}>{m[2]}</sub>);
    last = re.lastIndex;
  }
  if (last < s.length) out.push(plain(s.slice(last)));
  return out;
}
export function Markdown({ src }: { src: string }) {
  const lines = src.split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('# ')) { out.push(<h1 key={k++}>{inline(l.slice(2))}</h1>); i++; }
    else if (l.startsWith('## ')) { out.push(<h2 key={k++}>{inline(l.slice(3))}</h2>); i++; }
    else if (l.startsWith('|')) {
      const rows: string[] = []; while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r: string) => r.split('|').slice(1, -1).map(c => c.trim());
      const [h, , ...b] = rows;
      out.push(<div className="scroll" key={k++}><table><thead><tr>{cells(h).map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
        <tbody>{b.map((r, j) => <tr key={j}>{cells(r).map((c, x) => <td key={x}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
    } else if (l.startsWith('- ')) {
      const items: string[] = []; while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2));
      out.push(<ul key={k++}>{items.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>);
    } else if (l.trim()) {
      const para = [l]; i++;
      while (i < lines.length && lines[i].trim() && !/^(#|\||- )/.test(lines[i])) para.push(lines[i++]);
      out.push(<p key={k++}>{para.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{inline(x.replace(/\s+$/, ''))}</Fragment>)}</p>);
    } else i++;
  }
  return <>{out}</>;
}

type Tab = 'srs' | 'policy' | 'prompt';
const TABS: [Tab, string][] = [['srs', 'Requirements spec'], ['policy', 'Access policy (JSON)'], ['prompt', 'Prompt for a coding agent']];
const FILES: Record<Tab, [string, string]> = { srs: ['authorization-srs.md', 'text/markdown'], policy: ['policy.json', 'application/json'], prompt: ['build-prompt.txt', 'text/plain'] };

export function SpecStage({ p, onConflicts, onInterview, onVerify }: { p: ProjectView; onConflicts: () => void; onInterview: () => void; onVerify: () => void }) {
  const [sv, setSv] = useState<SpecView | null>(null);
  const [tab, setTab] = useState<Tab>('srs');
  useEffect(() => { api.spec(p.id).then(setSv).catch(e => toast(e.message)); }, [p.id]);
  if (!sv) return <p className="dim">Writing the spec…</p>;
  const r = sv.readiness;
  const text = { srs: sv.srs, policy: JSON.stringify(sv.policy, null, 2), prompt: sv.prompt }[tab];
  const sources = new Set(sv.policy.rules.flatMap((x: { source: string[] }) => x.source)).size;
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Copy is not allowed here.'); } };
  const download = () => {
    const [name, type] = FILES[tab];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = `${(p.name || 'specforge').replace(/\W+/g, '-').toLowerCase()}-${name}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="mvs">
      <h2>{r.ok ? 'Your spec is ready.' : 'Almost there.'} <span className="g">Three documents, one set of answers.</span></h2>
      <p className="lead">A readable requirements spec, a machine-checkable policy that also generates access tests, and a prompt you can hand to a coding agent.</p>
      {r.ok ? (r.reason ? <div className="banner warn">{r.reason}</div> : null) : <div className="banner warn">{r.reason} <button className="linkb" onClick={onInterview}>Go to the interview</button></div>}
      <div className="stats">
        <div className="stat hot"><b>{sv.policy.rules.length}</b><span>rules in the policy</span></div>
        <div className="stat"><b>{sv.policy.tests.length}</b><span>access tests generated</span></div>
        <div className="stat"><b>{sv.conflicts}</b><span>open conflicts</span></div>
        <div className="stat"><b>{sources}</b><span>standard references</span></div>
      </div>
      <div className="tabs">
        {TABS.map(([k, l]) => <button key={k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
        <span style={{ flex: 1 }} />
        <button className="btn ghost small" disabled={!r.ok} onClick={copy}>Copy</button>
        <button className="btn small" disabled={!r.ok} onClick={download}>Download</button>
      </div>
      {tab === 'srs' ? <div className="doc"><Markdown src={sv.srs} /></div> : <pre className="out">{text}</pre>}
      <div className="row sp" style={{ marginTop: 24 }}>
        <button className="btn ghost" onClick={onConflicts}>← Conflicts</button>
        <button className="btn ghost" onClick={onVerify}>Preview: verify →</button>
      </div>
    </div>
  );
}
