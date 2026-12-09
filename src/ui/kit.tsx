import React, { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { store } from '../lib/store';
import type { DB } from '../lib/types';
import type { Tone } from '../lib/logic';

export function useDB(): DB {
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  return store.db;
}

export function useStoreVersion() {
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}

export function useHashPath(): string[] {
  const read = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/').filter(Boolean);
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return path;
}

export function go(path: string) {
  location.hash = '#/' + path.replace(/^\/+/, '');
}

export function back(fallback = '') {
  if (history.length > 1) history.back();
  else go(fallback);
}

// ---------- toasts ----------
type ToastMsg = { text: string; err?: boolean; id: number };
let toastSet: ((t: ToastMsg | null) => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function toast(text: string, err = false) {
  if (!toastSet) return;
  toastSet({ text, err, id: Date.now() });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastSet?.(null), err ? 5000 : 2600);
}
export function ToastHost() {
  const [t, setT] = useState<ToastMsg | null>(null);
  useEffect(() => {
    toastSet = setT;
    return () => {
      toastSet = null;
    };
  }, []);
  return t ? (
    <div className={'toast' + (t.err ? ' err' : '')} role="status" aria-live="polite">
      {t.text}
    </div>
  ) : null;
}

/** Runs an action, shows any error as a toast instead of crashing, and stops double taps. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown> | unknown, ok?: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
      return true;
    } catch (e) {
      toast((e as Error)?.message || 'Something went wrong', true);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

// ---------- layout ----------
export function Nav({ active }: { active: 'today' | 'diary' | 'clients' | 'money' }) {
  const items: [string, string, typeof active][] = [
    ['', 'TODAY', 'today'],
    ['diary', 'DIARY', 'diary'],
    ['clients', 'CLIENTS', 'clients'],
    ['money', 'MONEY', 'money'],
  ];
  return (
    <nav className="nav" aria-label="Main">
      {items.map(([href, label, key]) => (
        <a key={key} href={'#/' + href} aria-current={active === key ? 'page' : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export function TopBar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <div className="topbar">
      <div>{left}</div>
      <div>{right}</div>
    </div>
  );
}

export function BackLink({ label, to }: { label: string; to?: string }) {
  return (
    <button className="linkbtn plain" style={{ marginLeft: -4 }} onClick={() => (to !== undefined ? go(to) : back())}>
      <Chevron dir="left" />
      {label}
    </button>
  );
}

export function Head({ eyebrow, title, sub, big, eyebrowTone }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; big?: boolean; eyebrowTone?: Tone }) {
  return (
    <div style={{ marginTop: 12 }}>
      {eyebrow && <div className={'eyebrow' + (eyebrowTone ? ' ' + eyebrowTone : '')}>{eyebrow}</div>}
      <h1 className={'h1' + (big ? ' big' : '')}>{title}</h1>
      {sub && <p className="sub">{sub}</p>}
    </div>
  );
}

export function Label({ children, aside, mt }: { children: ReactNode; aside?: ReactNode; mt?: number }) {
  return (
    <h2 className="label" style={mt !== undefined ? { marginTop: mt } : undefined}>
      <span>{children}</span>
      {aside && <span className="aside">{aside}</span>}
    </h2>
  );
}

export function Item({ name, status, tone, line, line2, links, onClick, bar }: { name: ReactNode; status?: ReactNode; tone?: Tone; line?: ReactNode; line2?: ReactNode; links?: ReactNode; onClick?: () => void; bar?: Tone }) {
  const inner = (
    <>
      <span className={'bar ' + (bar ?? tone ?? 'grey')} />
      <span className="body">
        <span className="row1">
          <span className="name">{name}</span>
          {status && <span className={'status ' + (tone ?? 'grey')}>{status}</span>}
        </span>
        {line && <span className="line">{line}</span>}
        {line2 && <span className="line2">{line2}</span>}
        {links && (
          <span className="links" onClick={(e) => e.stopPropagation()}>
            {links}
          </span>
        )}
      </span>
    </>
  );
  return onClick ? (
    <div className="item" role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => (e.key === 'Enter' ? onClick() : undefined)} style={{ cursor: 'pointer' }}>
      {inner}
    </div>
  ) : (
    <div className="item">{inner}</div>
  );
}

export function KV({ k, v, tone, strong }: { k: ReactNode; v: ReactNode; tone?: Tone; strong?: boolean }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <span className={(tone ?? '') + (strong ? ' strong' : '')}>{v}</span>
    </div>
  );
}

export function Chips<T extends string>({ options, value, onChange, label }: { options: readonly T[] | T[]; value: T | T[]; onChange: (v: T) => void; label?: string }) {
  const sel = Array.isArray(value) ? value : [value];
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" className="chip" aria-pressed={sel.includes(o)} onClick={() => onChange(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>
        {label} {hint && <span className="hint">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sh-head">
          <b>{title}</b>
          <button className="linkbtn plain" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="sh-body">{children}</div>
        {footer && <div className="sh-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Chevron({ dir = 'right' }: { dir?: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d={dir === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
    </svg>
  );
}

export function WhatsAppIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** WhatsApp link for an Indian or international number. */
export function waLink(phone: string, text: string): string {
  let d = (phone || '').replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  if (d.length === 11 && d.startsWith('0')) d = '91' + d.slice(1);
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function telLink(phone: string): string {
  const d = (phone || '').replace(/[^\d+]/g, '');
  return d ? `tel:${d.length === 10 ? '+91' + d : d}` : '';
}

export function fmtPhone(phone: string): string {
  const d = (phone || '').replace(/\D/g, '');
  if (d.length === 10) return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return phone;
}

export function openExternal(url: string) {
  // In a home-screen app, opening in a new window hands the link to WhatsApp / Phone.
  const w = window.open(url, '_blank');
  if (!w) location.href = url;
}

export function parseAmount(s: string): number {
  const n = Number(String(s).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export const Fragment = React.Fragment;
