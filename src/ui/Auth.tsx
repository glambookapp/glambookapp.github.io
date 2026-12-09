import { useState } from 'react';
import { changePassword, cleanUrl, readConfig, sendPasswordReset, signIn, signUp, testConnection, writeConfig } from '../lib/session';
import { Field, Head } from './kit';

export function Setup({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('https://erphvmomsriijbamzowh.supabase.co');
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setErr('');
    setBusy(true);
    try {
      await testConnection(url, key);
      writeConfig({ mode: 'cloud', url: cleanUrl(url), key: key.trim() });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <div className="scroll">
        <Head eyebrow="Welcome" title="Set up your studio app" sub="Connect your own secure database so your bookings are backed up online and safe if your phone is lost." />
        <Field label="Supabase project URL" hint="already filled in">
          <input inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://abcd1234.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field label="Anon public key" hint="Supabase › Settings › API Keys">
          <textarea autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="eyJhbGciOi…" value={key} onChange={(e) => setKey(e.target.value)} style={{ minHeight: 96, fontSize: 13 }} />
        </Field>
        {err && <p className="formerr">{err}</p>}
        <div className="btnrow">
          <button className="btn block" disabled={busy || !url || !key} onClick={connect}>
            {busy ? 'Checking…' : 'Connect'}
          </button>
        </div>
        <div className="label" style={{ marginTop: 30 }}>
          Just looking?
        </div>
        <p className="sub">Try the app with sample bookings. Sample data stays on this phone only.</p>
        <div className="btnrow">
          <button
            className="btn outline block"
            onClick={() => {
              writeConfig({ mode: 'demo' });
              onDone();
            }}
          >
            Try with sample data
          </button>
        </div>
      </div>
    </div>
  );
}

export function Login({ onDone, onReset }: { onDone: () => void; onReset: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const cfg = readConfig();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setInfo('');
    if (mode === 'up' && pw.length < 8) return setErr('Use at least 8 characters for the password.');
    setBusy(true);
    try {
      if (mode === 'in') {
        await signIn(email, pw);
        onDone();
      } else {
        const r = await signUp(email, pw);
        if (r === 'confirm-email') {
          setInfo('Account created. Open the email from Supabase to confirm it, then sign in here.');
          setMode('in');
        } else onDone();
      }
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <form className="scroll" onSubmit={submit}>
        <Head eyebrow={mode === 'in' ? 'Sign in' : 'First time'} title={mode === 'in' ? 'Welcome back' : 'Create your account'} sub={mode === 'up' ? 'Only you will use this login. After this, turn off new sign-ups in Supabase (see the guide).' : undefined} />
        <Field label="Email">
          <input type="email" autoComplete="username" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={mode === 'up' ? 8 : undefined} />
        </Field>
        {err && <p className="formerr">{err}</p>}
        {info && <p className="sub green">{info}</p>}
        <div className="btnrow">
          <button className="btn block" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
        </div>
        {mode === 'in' && (
          <button
            type="button"
            className="tlink grey"
            style={{ marginTop: 10 }}
            disabled={busy}
            onClick={async () => {
              setErr('');
              setInfo('');
              if (!/\S+@\S+\.\S+/.test(email)) return setErr('Type your email above first, then tap “Forgot password?”.');
              setBusy(true);
              try {
                await sendPasswordReset(email);
                setInfo('Check your email for a “Reset password” link. Open it on this phone to choose a new password.');
              } catch (e2) {
                setErr((e2 as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Forgot password?
          </button>
        )}
        <div className="btnrow">
          <button type="button" className="linkbtn" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
            {mode === 'in' ? 'First time? Create the account' : 'Already have an account? Sign in'}
          </button>
        </div>
        <p className="sub" style={{ marginTop: 28, fontSize: 12 }}>
          Connected to {cfg?.mode === 'cloud' ? cfg.url.replace(/^https?:\/\//, '') : 'nothing yet'}.{' '}
          <button type="button" className="tlink grey" onClick={onReset}>
            Change
          </button>
        </p>
      </form>
    </div>
  );
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (pw.length < 8) return setErr('Use at least 8 characters.');
    if (pw !== pw2) return setErr('The two passwords don’t match.');
    setBusy(true);
    try {
      await changePassword(pw);
      onDone();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="app">
      <form className="scroll" onSubmit={submit}>
        <Head eyebrow="Reset password" title="Choose a new password" />
        <Field label="New password">
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} />
        </Field>
        <Field label="Type it again">
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={8} />
        </Field>
        {err && <p className="formerr">{err}</p>}
        <div className="btnrow">
          <button className="btn block" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </button>
        </div>
      </form>
    </div>
  );
}
