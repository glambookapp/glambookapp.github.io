import './setup';
import { beforeEach, describe, expect, it } from 'vitest';
import { Store, normalize } from '../../src/lib/store';
import { RemoteError, type Remote } from '../../src/lib/remote';
import type { Row, TableName } from '../../src/lib/types';

/** A pretend server that can be switched offline or made to refuse rows. */
class FakeServer implements Remote {
  rows = new Map<string, Row & { _t: TableName }>();
  offline = false;
  refuse: ((t: TableName, r: Row) => string | null) | null = null;
  clock = 0;
  calls: string[] = [];
  async upsert(table: TableName, row: Row) {
    this.calls.push(`${table}:${row.id}`);
    if (this.offline) throw new TypeError('Load failed'); // Safari's offline error
    const why = this.refuse?.(table, row);
    if (why) throw new RemoteError('rejected', why);
    if (table === 'events' && !this.rows.has((row as any).booking_id)) throw new RemoteError('rejected', 'foreign key violation');
    const saved = { ...row, updated_at: new Date(Date.UTC(2026, 0, 1) + ++this.clock).toISOString(), _t: table } as any;
    this.rows.set(row.id, saved);
    const { _t, ...out } = saved;
    return out;
  }
  async since(table: TableName, cursor: string | null) {
    if (this.offline) throw new TypeError('Failed to fetch');
    return [...this.rows.values()].filter((r) => r._t === table && (!cursor || r.updated_at > cursor)).map(({ _t, ...r }) => r as Row);
  }
}

let n = 0;
async function fresh(server: FakeServer, ns = 'u' + ++n) {
  const s = new Store();
  await s.open(ns, server);
  return { s, ns };
}

describe('saving and syncing', () => {
  let server: FakeServer;
  beforeEach(() => {
    server = new FakeServer();
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  });

  it('keeps changes made offline and uploads them in order when back online', async () => {
    const { s } = await fresh(server);
    server.offline = true;
    const c = await s.save('clients', { name: 'Meera' });
    const b = await s.save('bookings', { client_id: c.id, status: 'held', items: [], total: 5000 } as any);
    await s.save('events', { booking_id: b.id, date: '2026-12-07', start_time: '10:00', duration_min: 60, travel_min: 0 } as any);
    await s.sync();
    expect(s.status.state).toBe('offline');
    expect(s.outbox.length).toBe(3);
    server.offline = false;
    await s.sync();
    expect(s.status.state).toBe('idle');
    expect(s.outbox.length).toBe(0);
    expect(server.calls.filter((x) => !x.startsWith('x')).slice(-3).map((x) => x.split(':')[0])).toEqual(['clients', 'bookings', 'events']);
  });

  it('survives the app being closed before upload (outbox is on the phone)', async () => {
    const { s, ns } = await fresh(server);
    server.offline = true;
    await s.save('clients', { name: 'Riya' });
    // "Kill" the app and reopen
    const s2 = new Store();
    await s2.open(ns, server);
    expect(s2.db.clients.map((c) => c.name)).toEqual(['Riya']);
    expect(s2.outbox.length).toBe(1);
    server.offline = false;
    await s2.sync();
    expect(s2.outbox.length).toBe(0);
    expect([...server.rows.values()].some((r) => (r as any).name === 'Riya')).toBe(true);
  });

  it('never drops a change the server refuses; it waits for the artist to decide', async () => {
    const { s } = await fresh(server);
    server.refuse = (t, r) => ((r as any).name === 'Bad' ? 'check constraint' : null);
    await s.save('clients', { name: 'Bad' });
    await s.save('clients', { name: 'Good' });
    await s.sync();
    expect(s.status.state).toBe('error');
    expect(s.outbox.length).toBe(2);
    expect(s.outbox[0].error).toContain('check constraint');
    server.refuse = null;
    await s.retry();
    expect(s.outbox.length).toBe(0);
    expect(s.status.state).toBe('idle');
  });

  it('rejects invalid data before saving', async () => {
    const { s } = await fresh(server);
    await expect(s.save('clients', { name: '   ' })).rejects.toThrow(/name/);
    await expect(s.save('payments', { booking_id: 'b', amount: 0, paid_on: '2026-12-07' } as any)).rejects.toThrow(/more than/);
    await expect(s.save('events', { booking_id: 'b', date: '2026-02-30', start_time: '10:00', duration_min: 60, travel_min: 0 } as any)).rejects.toThrow(/date/);
    expect(s.outbox.length).toBe(0);
  });

  it('does not let older server data overwrite a newer change waiting to upload', async () => {
    const { s } = await fresh(server);
    const c = await s.save('clients', { name: 'Ananya' });
    await s.sync();
    server.offline = true;
    await s.save('clients', { id: c.id, name: 'Ananya Shah' });
    server.offline = false;
    // Simulate a pull that happens before the flush
    await s.pull();
    expect(s.find('clients', c.id)!.name).toBe('Ananya Shah');
    await s.sync();
    expect((server.rows.get(c.id) as any).name).toBe('Ananya Shah');
  });

  it('pulls changes made on another phone', async () => {
    const a = await fresh(server);
    const b = await fresh(server);
    await a.s.save('clients', { name: 'From phone A' });
    await a.s.sync();
    await b.s.sync();
    expect(b.s.db.clients.map((c) => c.name)).toEqual(['From phone A']);
  });

  it('soft-deletes instead of erasing', async () => {
    const { s } = await fresh(server);
    const c = await s.save('clients', { name: 'Temp' });
    await s.remove('clients', c.id);
    expect(s.find('clients', c.id)!.deleted_at).toBeTruthy();
  });

  it('normalises rows from the server', () => {
    const r: any = normalize('events', { id: 'x', start_time: '05:00:00', duration_min: '150', travel_min: null, created_at: '', updated_at: '' });
    expect(r.start_time).toBe('05:00');
    expect(r.duration_min).toBe(150);
    expect(r.travel_min).toBe(0);
    const b: any = normalize('bookings', { id: 'y', items: '[{"name":"A","price":"100","qty":2}]', total: '200.00', created_at: '', updated_at: '' });
    expect(b.items).toEqual([{ name: 'A', detail: '', price: 100, qty: 2 }]);
    expect(b.total).toBe(200);
  });
});
