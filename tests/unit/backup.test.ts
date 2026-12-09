import './setup';
import { describe, expect, it } from 'vitest';
import { store } from '../../src/lib/store';
import { backupJson, bookingsCsv, restoreBackup } from '../../src/lib/backup';
import { seedDemo } from '../../src/lib/seed';

describe('backup', () => {
  it('round-trips everything through a backup file', async () => {
    await store.open('backup-test', null);
    await seedDemo();
    const json = backupJson(store.db);
    const counts = Object.fromEntries(Object.entries(store.db).map(([k, v]) => [k, (v as any[]).length]));
    await store.wipeLocal();
    await store.open('backup-test-2', null);
    const r = await restoreBackup(json);
    expect(r.added).toBe(Object.values(counts).reduce((a, b) => a + b, 0));
    for (const [k, n] of Object.entries(counts)) expect((store.db as any)[k].length).toBe(n);
    // Restoring again changes nothing
    const r2 = await restoreBackup(json);
    expect(r2.added + r2.updated).toBe(0);
  });
  it('refuses files that are not backups', async () => {
    await expect(restoreBackup('{"hello":1}')).rejects.toThrow(/not a GlamBook backup/);
    await expect(restoreBackup('not json')).rejects.toThrow(/not a GlamBook backup/);
  });
  it('makes spreadsheet-safe CSV', () => {
    const db: any = { ...store.db, clients: [{ id: 'c', name: '=HYPERLINK("x")', phone: '1', deleted_at: null }], bookings: [{ id: 'b', client_id: 'c', title: 'T', category: 'Party', status: 'confirmed', total: 1, items: [], deleted_at: null, created_at: '', updated_at: '' }], events: [], payments: [] };
    const csv = bookingsCsv(db);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
