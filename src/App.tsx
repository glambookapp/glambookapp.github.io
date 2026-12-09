import React, { useCallback, useEffect, useState } from 'react';
import { boot, takeRecoveryLink, type Phase } from './lib/session';
import { store } from './lib/store';
import { Login, NewPassword, Setup } from './ui/Auth';
import { Today } from './ui/Today';
import { Diary } from './ui/Diary';
import { Clients, ClientDetail } from './ui/Clients';
import { NewBooking } from './ui/NewBooking';
import { BookingDetail } from './ui/BookingDetail';
import { Money } from './ui/Money';
import { Invoice } from './ui/Invoice';
import { Settings } from './ui/Settings';
import { go, ToastHost, useHashPath, toast } from './ui/kit';

/** If any screen fails, show a calm message instead of a blank app. Data is never affected. */
class Guard extends React.Component<{ children: React.ReactNode; resetKey: string }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidCatch(err: Error) {
    try {
      localStorage.setItem('gb-last-error', JSON.stringify({ at: new Date().toISOString(), message: String(err?.message), stack: String(err?.stack).slice(0, 2000), hash: location.hash }));
    } catch {}
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null });
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="app">
        <div className="scroll">
          <div className="eyebrow" style={{ marginTop: 40 }}>
            Something went wrong
          </div>
          <h1 className="h1">This screen couldn’t open</h1>
          <p className="sub">Your bookings are safe. Go back to Today, or reload the app.</p>
          <div className="btnrow two">
            <button className="btn" onClick={() => { this.setState({ err: null }); go(''); }}>
              Go to Today
            </button>
            <button className="btn outline" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export function App() {
  const [phase, setPhase] = useState<Phase | 'loading' | 'failed' | 'recovery'>('loading');
  const [bootErr, setBootErr] = useState('');
  const path = useHashPath();

  const start = useCallback(() => {
    setPhase('loading');
    takeRecoveryLink()
      .then((rec) => (rec ? 'recovery' : boot()))
      .then(setPhase)
      .catch((e) => {
        setBootErr(String(e?.message ?? e));
        setPhase('failed');
      });
  }, []);

  useEffect(start, [start]);

  // A password-reset link can also arrive while the app is already open.
  useEffect(() => {
    const onHash = () => /(^#|&)type=recovery(&|$)/.test(location.hash) && start();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [start]);

  // Keep the online copy fresh: when the app comes back, when the internet returns, and every minute.
  useEffect(() => {
    if (phase !== 'ready') return;
    const kick = () => store.scheduleSync(200);
    const onVis = () => document.visibilityState === 'visible' && kick();
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(() => document.visibilityState === 'visible' && kick(), 60_000);
    return () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t);
    };
  }, [phase]);

  // Last line of defence: an unexpected error shows a message, the app keeps running.
  useEffect(() => {
    const onErr = (e: ErrorEvent | PromiseRejectionEvent) => {
      const msg = 'reason' in e ? (e.reason as Error)?.message : e.message;
      if (msg && !/ResizeObserver|Script error/i.test(msg)) toast('Something went wrong, but your data is safe.', true);
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onErr);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onErr);
    };
  }, []);

  if (phase === 'loading')
    return (
      <div className="app">
        <div className="scroll" style={{ justifyContent: 'center', alignItems: 'center' }}>
          <span className="eyebrow">Loading</span>
        </div>
      </div>
    );
  if (phase === 'failed')
    return (
      <div className="app">
        <div className="scroll">
          <h1 className="h1" style={{ marginTop: 40 }}>The app couldn’t start</h1>
          <p className="sub">{bootErr}</p>
          <div className="btnrow">
            <button className="btn" onClick={start}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  if (phase === 'setup') return <Setup onDone={start} />;
  if (phase === 'recovery') return <NewPassword onDone={start} />;
  if (phase === 'login' || path[0] === 'login')
    return (
      <Login
        onDone={() => {
          if (path[0] === 'login') go('');
          start();
        }}
        onReset={() => {
          localStorage.removeItem('gb-config');
          start();
        }}
      />
    );

  const [p0, p1] = path;
  let screen: React.ReactNode;
  switch (p0) {
    case undefined:
      screen = <Today />;
      break;
    case 'diary':
      screen = <Diary />;
      break;
    case 'clients':
      screen = <Clients openNew={p1 === 'new'} key={p1 ?? 'list'} />;
      break;
    case 'client':
      screen = <ClientDetail id={p1} key={p1} />;
      break;
    case 'new':
      screen = <NewBooking key={location.hash} />;
      break;
    case 'booking':
      screen = <BookingDetail id={p1} key={p1} />;
      break;
    case 'money':
      screen = <Money />;
      break;
    case 'invoice':
      screen = <Invoice id={p1} key={p1} />;
      break;
    case 'settings':
      screen = <Settings onSignedOut={start} />;
      break;
    default:
      screen = <Today />;
  }
  return (
    <>
      <Guard resetKey={path.join('/')}>{screen}</Guard>
      <ToastHost />
    </>
  );
}
