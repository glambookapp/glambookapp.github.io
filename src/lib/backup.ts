import { TABLES, type DB, type TableName } from './types';
import { normalize, store, validate } from './store';
import { todayStr, fmtDate } from './dates';
import { bookingStatus, dueFor, eventsFor, paidFor } from './logic';

export function backupJson(db: DB): string {
  return JSON.stringify({ app: 'GlamBook', version: 1, exported_at: new Date().toISOString(), data: db }, null, 1);
}

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  // Neutralise spreadsheet formulas and quote everything.
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function bookingsCsv(db: DB): string {
  const clients = new Map(db.clients.map((c) => [c.id, c]));
  const head = ['Client', 'Phone', 'Booking', 'Category', 'Status', 'First event', 'Total', 'Paid', 'Due'];
  const rows = db.bookings
    .filter((b) => !b.deleted_at)
    .map((b) => {
      const c = clients.get(b.client_id);
      const ev = eventsFor(db, b.id);
      return [c?.name, c?.phone, b.title, b.category, bookingStatus(db, b).text, ev[0] ? fmtDate(ev[0].date) : '', b.total, paidFor(db, b.id), dueFor(db, b)];
    });
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/** Saves a file: the iPhone share sheet when available (Save to Files, WhatsApp, Mail), else a download. */
export async function saveFile(name: string, text: string, type: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], name, { type });
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: name });
      return 'shared';
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'cancelled';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

export async function exportBackup() {
  try {
    localStorage.setItem('gb-last-backup', new Date().toISOString());
  } catch {}
  return saveFile(`glambook-backup-${todayStr()}.json`, backupJson(store.db), 'application/json');
}

export async function exportCsv() {
  return saveFile(`glambook-bookings-${todayStr()}.csv`, '﻿' + bookingsCsv(store.db), 'text/csv');
}

export interface RestoreResult {
  added: number;
  updated: number;
  skipped: number;
}

/**
 * Restores a backup by merging it in: rows from the file are added, and rows that are newer
 * in the file replace older ones. Nothing currently in the app is removed.
 */
export async function restoreBackup(text: string): Promise<RestoreResult> {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not a GlamBook backup.');
  }
  const data = parsed?.data;
  if (parsed?.app !== 'GlamBook' || !data || typeof data !== 'object') throw new Error('That file is not a GlamBook backup.');
  const changes: { table: TableName; row: any }[] = [];
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0 };
  for (const t of TABLES) {
    if (!Array.isArray(data[t])) continue;
    for (const raw of data[t]) {
      try {
        const row = normalize(t, raw);
        validate(t, row);
        const cur = store.find(t, row.id);
        if (cur && cur.updated_at >= row.updated_at) {
          res.skipped++;
          continue;
        }
        cur ? res.updated++ : res.added++;
        const { owner, ...rest } = row as any;
        changes.push({ table: t, row: rest });
      } catch {
        res.skipped++;
      }
    }
  }
  // Parents before children so the server accepts them in order.
  for (let i = 0; i < changes.length; i += 200) await store.saveMany(changes.slice(i, i + 200));
  return res;
}

export function lastBackupDate(): string | null {
  try {
    return localStorage.getItem('gb-last-backup');
  } catch {
    return null;
  }
}
