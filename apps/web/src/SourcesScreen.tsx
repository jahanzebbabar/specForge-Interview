import { BASELINE, CATALOGUE, CATALOGUE_VERSION, RULES, controlById } from '@specforge/core';

const ref = (id: string) => { const c = controlById(id); return c ? `${id} ${c.title}` : id; };

export function SourcesScreen() {
  return (
    <div className="stack" style={{ gap: 22 }}>
      <section className="hero">
        <h2>Where every question comes from <span className="g">catalogue {CATALOGUE_VERSION}</span></h2>
        <p className="lead">SpecForge does not invent rules. Each question instantiates a rule, and each rule cites OWASP ASVS 5.0, the OWASP API Security Top 10 (2023), MITRE CWE and NIST SP 800-53 Rev 5.</p>
      </section>
      <div className="card scroll">
        <table className="src">
          <thead><tr><th>Rule</th><th>Questions</th><th>OWASP ASVS 5.0</th><th>API Top 10</th><th>CWE</th><th>NIST SP 800-53 r5</th></tr></thead>
          <tbody>
            {RULES.map(r => (
              <tr key={r.id}>
                <td><strong>{r.id}</strong><br /><span className="note">{r.title}</span><br /><span className="hint">{r.summary}</span></td>
                <td className="mono">{CATALOGUE.questions.filter(q => q.rules.includes(r.id)).map(q => q.key).join(', ')}</td>
                <td>{r.asvs.map(a => <div key={a}>{ref('ASVS ' + a)}</div>)}</td>
                <td>{r.api.map(a => <div key={a}>{ref(a)}</div>)}</td>
                <td>{r.cwe.map(a => <div key={a}>{ref('CWE-' + a)}</div>)}</td>
                <td>{r.nist.map(a => <div key={a}>{ref(a)}</div>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card stack">
        <h3>Baseline requirements (always in the spec, never asked)</h3>
        {BASELINE.map(b => <p key={b.id} className="note"><strong>{b.id}</strong> {b.text} <span className="mono dim" style={{ fontSize: 12 }}>{[...b.asvs.map(a => 'ASVS ' + a), ...b.nist].join(' · ')}</span></p>)}
      </div>
    </div>
  );
}
