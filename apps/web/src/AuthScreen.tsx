import { useState, type FormEvent } from 'react';
import { api, type User } from './api';
import { Logo } from './ui';

export function AuthScreen({ onUser }: { onUser: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onUser(mode === 'login' ? await api.login(email, password) : await api.register(email, password, name)); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="wrap">
      <form className="card stack auth" onSubmit={submit}>
        <div className="brand"><Logo />SpecForge</div>
        <h2>{mode === 'login' ? 'Sign in' : 'Create your account'}</h2>
        <p className="note">Turn a product idea into access rules you can verify. Every rule traces to OWASP and NIST.</p>
        {mode === 'register' && <label className="f">Name<input type="text" value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>}
        <label className="f">Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" /></label>
        <label className="f">Password<input type="password" required minLength={mode === 'register' ? 10 : 1} value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode === 'register' && <span className="hint">At least 10 characters.</span>}
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="btn ghost" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
