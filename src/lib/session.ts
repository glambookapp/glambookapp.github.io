import type { SupabaseClient } from '@supabase/supabase-js';
import { getClient, supabaseRemote } from './remote';
import { store } from './store';
import { ensureSettings, seedDemo } from './seed';

export type Config = { mode: 'demo' } | { mode: 'cloud'; url: string; key: string };

const CFG = 'gb-config';
const LAST_USER = 'gb-last-user';

export function readConfig(): Config | null {
  try {
    const c = JSON.parse(localStorage.getItem(CFG) || 'null');
    if (c?.mode === 'demo') return c;
    if (c?.mode === 'cloud' && typeof c.url === 'string' && typeof c.key === 'string') return c;
  } catch {}
  return null;
}

export function writeConfig(c: Config | null) {
  try {
    if (c) localStorage.setItem(CFG, JSON.stringify(c));
    else localStorage.removeItem(CFG);
  } catch {
    throw new Error('This browser is blocking storage. Turn off private browsing and try again.');
  }
}

export function cleanUrl(u: string): string {
  let s = u.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//.test(s)) s = 'https://' + s;
  return s.replace(/\/rest\/v1$/, '');
}

export function client(): SupabaseClient | null {
  const c = readConfig();
  return c?.mode === 'cloud' ? getClient(c.url, c.key) : null;
}

export type Phase = 'setup' | 'login' | 'ready';

/**
 * The owner can pre-connect the app by putting the database address and public key in config.json
 * next to index.html. Then the artist only signs in: no setup screen.
 */
export async function loadSiteConfig(): Promise<Config | null> {
  try {
    const res = await fetch('./config.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const c = await res.json();
    const url = typeof c?.supabaseUrl === 'string' ? cleanUrl(c.supabaseUrl) : '';
    const key = typeof c?.supabaseAnonKey === 'string' ? c.supabaseAnonKey.trim() : '';
    const keyOk = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key) || /^sb_publishable_[\w-]{10,}$/.test(key);
    if (url.startsWith('https://') && keyOk) return { mode: 'cloud', url, key };
  } catch {}
  return null;
}

/** Starts the app. Never blocks on the internet: if offline, the last account's phone copy opens. */
export async function boot(): Promise<Phase> {
  let cfg = readConfig();
  if (!cfg) {
    cfg = await loadSiteConfig();
    if (!cfg) return 'setup';
    writeConfig(cfg);
  }
  if (cfg.mode === 'demo') {
    await store.open('demo', null);
    await seedDemo();
    return 'ready';
  }
  const sb = getClient(cfg.url, cfg.key);
  let userId: string | null = null;
  try {
    const { data } = await sb.auth.getSession();
    userId = data.session?.user?.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) {
    // Offline with an expired token: still open the saved copy so work can continue.
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_USER);
    } catch {}
    if (last && navigator.onLine === false) userId = last;
  }
  if (!userId) return 'login';
  await openCloud(userId);
  return 'ready';
}

export async function openCloud(userId: string) {
  const sb = client();
  if (!sb) throw new Error('Not connected');
  try {
    localStorage.setItem(LAST_USER, userId);
  } catch {}
  await store.open(userId, supabaseRemote(sb));
  await store.sync();
  if (store.status.state === 'idle') await ensureSettings();
}

export async function signIn(email: string, password: string) {
  const sb = client();
  if (!sb) throw new Error('Not connected');
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(friendlyAuth(error.message));
  await openCloud(data.user.id);
}

export async function signUp(email: string, password: string) {
  const sb = client();
  if (!sb) throw new Error('Not connected');
  const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
  if (error) throw new Error(friendlyAuth(error.message));
  if (!data.session) return 'confirm-email' as const;
  await openCloud(data.user!.id);
  return 'ok' as const;
}

export async function changePassword(newPassword: string) {
  const sb = client();
  if (!sb) throw new Error('Not connected');
  if (newPassword.length < 8) throw new Error('Use at least 8 characters.');
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) throw new Error(friendlyAuth(error.message));
}

/** Sends a "reset your password" email whose link opens this app. */
export async function sendPasswordReset(email: string) {
  const sb = client();
  if (!sb) throw new Error('Not connected');
  const redirectTo = location.origin + location.pathname;
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw new Error(friendlyAuth(error.message));
}

/** If the app was opened from a password-reset email, signs in with that link and returns true. */
export async function takeRecoveryLink(): Promise<boolean> {
  const h = location.hash.replace(/^#/, '');
  if (!/(^|&)type=recovery(&|$)/.test(h) || !/access_token=/.test(h)) return false;
  const p = new URLSearchParams(h);
  const sb = client() ?? (await loadSiteConfig().then((c) => (c ? (writeConfig(c), client()) : null)));
  history.replaceState(null, '', location.pathname + '#/');
  if (!sb) return false;
  try {
    const { error } = await sb.auth.setSession({ access_token: p.get('access_token') ?? '', refresh_token: p.get('refresh_token') ?? '' });
    if (error) throw error;
  } catch {
    throw new Error('That reset link has expired or was already used. On the sign-in screen, tap “Forgot password?” to get a new one.');
  }
  return true;
}

export async function signOut() {
  const sb = client();
  try {
    await sb?.auth.signOut();
  } catch {}
  try {
    localStorage.removeItem(LAST_USER);
  } catch {}
}

function friendlyAuth(msg: string): string {
  if (/invalid login/i.test(msg)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please open the confirmation email first, then sign in.';
  if (/signups not allowed|signup is disabled/i.test(msg)) return 'New sign-ups are turned off for this app.';
  if (/password should be/i.test(msg)) return 'Password must be at least 8 characters.';
  if (/same.*password|different from the old/i.test(msg)) return 'The new password must be different from the old one.';
  if (/rate limit|too many/i.test(msg)) return 'Too many tries. Please wait a few minutes.';
  if (/fetch|network|load failed/i.test(msg)) return 'No internet connection. Try again when you’re online.';
  return msg;
}

/** Checks the Supabase address and key before saving them. */
export async function testConnection(url: string, key: string): Promise<void> {
  const u = cleanUrl(url);
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in|net)$/i.test(u) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) {
    throw new Error('That doesn’t look like a Supabase project URL. It should look like https://abcd1234.supabase.co');
  }
  let res: Response;
  try {
    res = await fetch(`${u}/auth/v1/settings`, { headers: { apikey: key.trim() } });
  } catch {
    throw new Error('Couldn’t reach that address. Check the URL and your internet.');
  }
  if (res.status === 401 || res.status === 403) throw new Error('The project accepted the address but not the key. Copy the “anon public” key again.');
  if (!res.ok) throw new Error(`Supabase answered with an error (${res.status}).`);
}
