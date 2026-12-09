import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Row, TableName } from './types';

export type RemoteErrorKind = 'network' | 'auth' | 'rejected';

export class RemoteError extends Error {
  kind: RemoteErrorKind;
  constructor(kind: RemoteErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface Remote {
  upsert(table: TableName, row: Row): Promise<Row>;
  since(table: TableName, cursor: string | null): Promise<Row[]>;
}

/** Classifies any error from Supabase or fetch. Network problems are always retried, never dropped. */
export function classify(err: unknown): RemoteError {
  if (err instanceof RemoteError) return err;
  const e = err as { message?: string; code?: string; status?: number; name?: string } | null;
  const msg = String(e?.message ?? err ?? 'Unknown error');
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (offline || e?.name === 'AbortError' || /failed to fetch|load failed|network|timeout|timed out|fetch|ECONN|ENOTFOUND|aborted/i.test(msg)) {
    return new RemoteError('network', 'No internet connection');
  }
  if (e?.status === 401 || e?.code === 'PGRST301' || /jwt|not authenticated|invalid claim|refresh token/i.test(msg)) {
    return new RemoteError('auth', 'Please sign in again');
  }
  if (e?.status && e.status >= 500) return new RemoteError('network', 'The server is busy, will retry');
  if (/does not exist|schema cache|could not find the table/i.test(msg)) {
    return new RemoteError('rejected', 'Your database isn’t set up yet. Run the setup script (schema.sql) in Supabase, then tap Try again.');
  }
  return new RemoteError('rejected', msg);
}

const TIMEOUT_MS = 20_000;

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const outer = init?.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

let client: SupabaseClient | null = null;
let clientKey = '';

export function getClient(url: string, anonKey: string): SupabaseClient {
  const key = url + '|' + anonKey;
  if (!client || clientKey !== key) {
    client = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'gb-auth' },
      global: { fetch: fetchWithTimeout },
    });
    clientKey = key;
  }
  return client;
}

const PAGE = 1000;

export function supabaseRemote(sb: SupabaseClient): Remote {
  return {
    async upsert(table, row) {
      const payload: Record<string, unknown> = { ...row };
      delete payload.owner; // the server fills in the signed-in artist
      let res;
      try {
        res = await sb.from(table).upsert(payload, { onConflict: 'id' }).select().single();
      } catch (err) {
        throw classify(err);
      }
      if (res.error) throw classify({ ...res.error, status: res.status });
      return res.data as Row;
    },
    async since(table, cursor) {
      const out: Row[] = [];
      let from = cursor;
      for (let guard = 0; guard < 200; guard++) {
        let q = sb.from(table).select('*').order('updated_at', { ascending: true }).limit(PAGE);
        if (from) q = q.gt('updated_at', from);
        let res;
        try {
          res = await q;
        } catch (err) {
          throw classify(err);
        }
        if (res.error) throw classify({ ...res.error, status: res.status });
        const rows = (res.data ?? []) as Row[];
        out.push(...rows);
        if (rows.length < PAGE) break;
        from = rows[rows.length - 1].updated_at;
      }
      return out;
    },
  };
}
