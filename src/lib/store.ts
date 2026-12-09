import { createStore, getMany, setMany, del, type UseStore } from 'idb-keyval';
import { emptyDB, TABLES, type DB, type Row, type TableName, type Settings } from './types';
import { classify, type Remote } from './remote';
import { isDateStr, isTimeStr } from './dates';
import { num } from './logic';

export interface Op {
  opId: string;
  table: TableName;
  row: Row;
  tries: number;
  error?: string;
}

export type SyncState = 'local' | 'idle' | 'syncing' | 'offline' | 'error' | 'auth';
export interface SyncStatus {
  state: SyncState;
  lastSync: string | null;
  message: string;
}

export class ValidationError extends Error {}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Fallback for very old browsers.
  const b = new Uint8Array(16);
  (typeof crypto !== 'undefined' ? crypto : (globalThis as any).crypto).getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Brings any row (from the server, a backup or the screen) into the exact shape the app expects. */
export function normalize(table: TableName, r: any): Row {
  const row: any = { ...r };
  row.deleted_at = r.deleted_at ?? null;
  switch (table) {
    case 'packages':
      row.price = num(r.price);
      row.events_count = Math.max(1, Math.round(num(r.events_count) || 1));
      row.sort = num(r.sort);
      row.is_addon = !!r.is_addon;
      row.per_person = !!r.per_person;
      break;
    case 'bookings': {
      let items = r.items;
      if (typeof items === 'string') {
        try {
          items = JSON.parse(items);
        } catch {
          items = [];
        }
      }
      row.items = Array.isArray(items) ? items.map((it: any) => ({ name: String(it?.name ?? ''), detail: it?.detail ? String(it.detail) : '', price: num(it?.price), qty: num(it?.qty) || 1 })) : [];
      row.total = num(r.total);
      row.invoice_no = r.invoice_no == null ? null : num(r.invoice_no);
      row.hold_until = r.hold_until ?? null;
      break;
    }
    case 'events':
      row.start_time = typeof r.start_time === 'string' ? r.start_time.slice(0, 5) : '10:00';
      row.duration_min = num(r.duration_min) || 120;
      row.travel_min = num(r.travel_min);
      break;
    case 'payments':
    case 'expenses':
      row.amount = num(r.amount);
      break;
    case 'settings':
      row.hold_hours = num(r.hold_hours) || 48;
      row.advance_pct = num(r.advance_pct);
      row.next_invoice_no = Math.max(1, num(r.next_invoice_no) || 1);
      break;
  }
  return row as Row;
}

/** Stops bad data before it is saved, so the server never has to reject it later. */
export function validate(table: TableName, r: any): void {
  const need = (cond: boolean, msg: string) => {
    if (!cond) throw new ValidationError(msg);
  };
  need(typeof r.id === 'string' && r.id.length >= 8, 'Missing id');
  switch (table) {
    case 'clients':
      need(!!String(r.name ?? '').trim(), 'Please enter the client’s name');
      break;
    case 'packages':
      need(!!String(r.name ?? '').trim(), 'Please enter a package name');
      need(num(r.price) >= 0, 'Price can’t be negative');
      break;
    case 'bookings':
      need(!!r.client_id, 'Please choose a client');
      need(num(r.total) >= 0, 'Total can’t be negative');
      need(['enquiry', 'held', 'confirmed', 'completed', 'cancelled'].includes(r.status), 'Unknown booking status');
      break;
    case 'events':
      need(!!r.booking_id, 'Event is missing its booking');
      need(isDateStr(r.date), 'Please choose a date for each event');
      need(isTimeStr(r.start_time), 'Please choose a time for each event');
      need(num(r.duration_min) >= 15 && num(r.duration_min) <= 1440, 'Event length must be between 15 minutes and 24 hours');
      need(num(r.travel_min) >= 0 && num(r.travel_min) <= 600, 'Travel time must be under 10 hours');
      break;
    case 'payments':
      need(num(r.amount) > 0, 'Amount must be more than ₹0');
      need(isDateStr(r.paid_on), 'Please choose the payment date');
      need(!!r.booking_id, 'Payment is missing its booking');
      break;
    case 'expenses':
      need(num(r.amount) > 0, 'Amount must be more than ₹0');
      need(isDateStr(r.spent_on), 'Please choose the date');
      break;
    case 'settings':
      need(num(r.hold_hours) >= 1 && num(r.hold_hours) <= 720, 'Hold time must be 1 to 720 hours');
      need(num(r.advance_pct) >= 0 && num(r.advance_pct) <= 100, 'Advance must be 0 to 100%');
      break;
  }
}

type Listener = () => void;

export class Store {
  db: DB = emptyDB();
  outbox: Op[] = [];
  cursors: Partial<Record<TableName, string>> = {};
  status: SyncStatus = { state: 'local', lastSync: null, message: '' };
  remote: Remote | null = null;
  ready = false;
  version = 0;

  private ns = '';
  private idb: UseStore | null = null;
  private listeners = new Set<Listener>();
  private flushing: Promise<void> | null = null;
  private pulling = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private storageWarned = false;
  storageError = '';

  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;

  emit() {
    this.version++;
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    });
  }

  /** Opens the on-phone copy for this account ("demo" or the artist's user id). */
  async open(ns: string, remote: Remote | null) {
    this.ns = ns;
    this.remote = remote;
    this.idb = typeof indexedDB !== 'undefined' ? createStore('glambook', 'kv') : null;
    const [db, outbox, cursors, lastSync] = await this.readKeys(['db', 'outbox', 'cursors', 'lastSync']);
    this.db = emptyDB();
    if (db && typeof db === 'object') for (const t of TABLES) if (Array.isArray(db[t])) this.db[t] = db[t].map((r: any) => normalize(t, r)) as any;
    this.outbox = Array.isArray(outbox) ? outbox : [];
    this.cursors = cursors && typeof cursors === 'object' ? cursors : {};
    // Re-apply anything not yet confirmed by the server, in case the app closed mid-save.
    for (const op of this.outbox) this.put(op.table, normalize(op.table, op.row));
    this.status = { state: remote ? 'idle' : 'local', lastSync: lastSync ?? null, message: '' };
    this.ready = true;
    this.emit();
  }

  private key(k: string) {
    return `gb:${this.ns}:${k}`;
  }

  private async readKeys(keys: string[]): Promise<any[]> {
    const full = keys.map((k) => this.key(k));
    if (this.idb) {
      try {
        const vals = await getMany(full, this.idb);
        // If IndexedDB is empty but an older localStorage copy exists, use it.
        return vals.map((v, i) => v ?? this.lsGet(full[i]));
      } catch (e) {
        console.warn('IndexedDB read failed, using localStorage', e);
      }
    }
    return full.map((k) => this.lsGet(k));
  }

  private lsGet(k: string) {
    try {
      const s = localStorage.getItem(k);
      return s ? JSON.parse(s) : undefined;
    } catch {
      return undefined;
    }
  }

  /** Writes the phone copy. The outbox is written first: it is what protects unsynced changes. */
  private async persist() {
    const entries: [string, unknown][] = [
      [this.key('outbox'), this.outbox],
      [this.key('db'), this.db],
      [this.key('cursors'), this.cursors],
      [this.key('lastSync'), this.status.lastSync],
    ];
    let ok = false;
    if (this.idb) {
      try {
        await setMany(entries, this.idb);
        ok = true;
      } catch (e) {
        console.warn('IndexedDB write failed', e);
      }
    }
    // Keep a second copy of the outbox in localStorage: small, and survives an IndexedDB failure.
    try {
      localStorage.setItem(this.key('outbox'), JSON.stringify(this.outbox));
      if (!ok) {
        localStorage.setItem(this.key('db'), JSON.stringify(this.db));
        localStorage.setItem(this.key('cursors'), JSON.stringify(this.cursors));
        ok = true;
      }
    } catch (e) {
      console.warn('localStorage write failed', e);
    }
    if (!ok) {
      this.storageError = 'This phone is not letting the app save. Free up storage, and don’t use private browsing.';
      if (!this.storageWarned) {
        this.storageWarned = true;
        this.emit();
      }
      if (!this.remote) throw new Error(this.storageError);
    } else if (this.storageError) {
      this.storageError = '';
      this.emit();
    }
  }

  private put(table: TableName, row: Row) {
    const list = this.db[table] as Row[];
    const i = list.findIndex((r) => r.id === row.id);
    if (i >= 0) list[i] = row;
    else list.push(row);
    (this.db as any)[table] = [...list];
  }

  find<T extends TableName>(table: T, id: string): DB[T][number] | undefined {
    return (this.db[table] as Row[]).find((r) => r.id === id) as DB[T][number] | undefined;
  }

  get settings(): Settings | undefined {
    return [...this.db.settings].filter((s) => !s.deleted_at).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
  }

  /** Saves several rows together. Everything is validated first, so it is all-or-nothing. */
  async saveMany(changes: { table: TableName; row: Partial<Row> & Record<string, any> }[]): Promise<Row[]> {
    const now = new Date().toISOString();
    const full = changes.map(({ table, row }) => {
      const existing = row.id ? this.find(table, row.id) : undefined;
      const merged = normalize(table, {
        ...(existing ?? {}),
        ...row,
        id: row.id ?? existing?.id ?? uid(),
        created_at: existing?.created_at ?? row.created_at ?? now,
        updated_at: now,
        deleted_at: row.deleted_at !== undefined ? row.deleted_at : existing?.deleted_at ?? null,
      });
      validate(table, merged);
      return { table, row: merged };
    });
    for (const { table, row } of full) {
      this.put(table, row);
      if (this.remote) this.outbox.push({ opId: uid(), table, row, tries: 0 });
    }
    await this.persist();
    this.emit();
    this.scheduleSync(300);
    return full.map((f) => f.row);
  }

  async save<T extends TableName>(table: T, row: Partial<DB[T][number]> & Record<string, any>): Promise<DB[T][number]> {
    const [r] = await this.saveMany([{ table, row }]);
    return r as DB[T][number];
  }

  /** Nothing is ever erased: rows are marked deleted and can be restored from a backup. */
  async remove(table: TableName, id: string) {
    return this.save(table, { id, deleted_at: new Date().toISOString() } as any);
  }

  hasPending(table: TableName, id: string) {
    return this.outbox.some((o) => o.table === table && o.row.id === id);
  }

  scheduleSync(ms = 0) {
    if (!this.remote) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sync().catch((e) => console.warn(e));
    }, ms);
  }

  private setStatus(s: Partial<SyncStatus>) {
    this.status = { ...this.status, ...s };
    this.emit();
  }

  /** Sends saved changes to the server one by one, in order. A failed change stays queued. */
  flush(): Promise<void> {
    if (!this.remote) return Promise.resolve();
    if (this.flushing) return this.flushing;
    const remote = this.remote;
    this.flushing = (async () => {
      while (this.outbox.length) {
        const op = this.outbox[0];
        try {
          const server = normalize(op.table, await remote.upsert(op.table, op.row));
          this.outbox.shift();
          // Only take the server's copy if nothing newer for this row is still waiting.
          if (!this.hasPending(op.table, op.row.id)) this.put(op.table, server);
          await this.persist();
        } catch (err) {
          const e = classify(err);
          if (e.kind === 'network') this.setStatus({ state: 'offline', message: 'Offline. Changes are saved on this phone and will upload automatically.' });
          else if (e.kind === 'auth') this.setStatus({ state: 'auth', message: 'Please sign in again to upload your changes.' });
          else {
            op.error = e.message;
            op.tries++;
            await this.persist();
            this.setStatus({ state: 'error', message: `A change couldn’t be uploaded: ${e.message}` });
          }
          return;
        }
      }
    })().finally(() => {
      this.flushing = null;
      this.emit();
    });
    return this.flushing;
  }

  /** Downloads anything changed on the server (for example from another phone). */
  async pull() {
    if (!this.remote || this.pulling) return;
    this.pulling = true;
    try {
      for (const t of TABLES) {
        const rows = await this.remote.since(t, this.cursors[t] ?? null);
        let max = this.cursors[t] ?? '';
        for (const r of rows) {
          if (r.updated_at > max) max = r.updated_at;
          if (this.hasPending(t, r.id)) continue;
          this.put(t, normalize(t, r));
        }
        if (max) this.cursors[t] = max;
      }
      await this.persist();
    } finally {
      this.pulling = false;
    }
  }

  async sync() {
    if (!this.remote) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline', message: 'Offline. Changes are saved on this phone and will upload automatically.' });
      return;
    }
    this.setStatus({ state: 'syncing', message: '' });
    await this.flush();
    if (this.status.state !== 'syncing') return; // flush hit a problem and set the status
    try {
      await this.pull();
      this.status.lastSync = new Date().toISOString();
      await this.persist();
      this.setStatus({ state: this.outbox.length ? 'syncing' : 'idle', message: '' });
      if (this.outbox.length) this.scheduleSync(500);
    } catch (err) {
      const e = classify(err);
      this.setStatus({
        state: e.kind === 'network' ? 'offline' : e.kind === 'auth' ? 'auth' : 'error',
        message: e.kind === 'network' ? 'Offline. Showing the copy saved on this phone.' : e.message,
      });
    }
  }

  /** Lets the artist skip one change the server keeps refusing (after seeing why). */
  async discardFailed() {
    const op = this.outbox[0];
    if (!op?.error) return;
    this.outbox.shift();
    await this.persist();
    this.setStatus({ state: 'idle', message: '' });
    this.scheduleSync(0);
  }

  async retry() {
    const op = this.outbox[0];
    if (op) delete op.error;
    this.setStatus({ state: 'idle', message: '' });
    await this.sync();
  }

  /** Removes the on-phone copy for this account (used when leaving demo mode). */
  async wipeLocal() {
    const keys = ['db', 'outbox', 'cursors', 'lastSync'].map((k) => this.key(k));
    for (const k of keys) {
      try {
        if (this.idb) await del(k, this.idb);
      } catch {}
      try {
        localStorage.removeItem(k);
      } catch {}
    }
    this.db = emptyDB();
    this.outbox = [];
    this.cursors = {};
    this.emit();
  }
}

export const store = new Store();
