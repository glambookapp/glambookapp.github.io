import { describe, expect, it } from 'vitest';
import { emptyDB, type Booking, type DB, type EventRow } from '../../src/lib/types';
import * as L from '../../src/lib/logic';

const base = { created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null };
function booking(id: string, extra: Partial<Booking> = {}): Booking {
  return { ...base, id, client_id: 'c', category: 'Bridal', title: 'x', status: 'confirmed', items: [], total: 10000, hold_until: null, invoice_no: null, notes: '', ...extra };
}
function ev(id: string, booking_id: string, date: string, start_time: string, duration_min = 120, travel_min = 0): EventRow {
  return { ...base, id, booking_id, name: 'E', date, start_time, duration_min, travel_min, venue: '' };
}

describe('money', () => {
  it('formats rupees the Indian way', () => {
    expect(L.inr(0)).toBe('₹0');
    expect(L.inr(4500)).toBe('₹4,500');
    expect(L.inr(106300)).toBe('₹1,06,300');
    expect(L.inr(12345678.5)).toBe('₹1,23,45,678.50');
    expect(L.inr(-200)).toBe('−₹200');
  });
  it('sums without floating-point drift', () => {
    expect(L.itemsTotal([{ price: 0.1, qty: 1 }, { price: 0.2, qty: 1 }])).toBe(0.3);
    expect(L.itemsTotal([{ price: 3000, qty: 2 }, { price: 65000, qty: 1 }, { price: 2000, qty: 1 }])).toBe(73000);
  });
  it('works out due, ignoring cancelled bookings and deleted payments', () => {
    const db: DB = emptyDB();
    db.bookings = [booking('b1'), booking('b2', { status: 'cancelled' })];
    db.payments = [
      { ...base, id: 'p1', booking_id: 'b1', amount: 4000, mode: 'UPI', paid_on: '2026-12-01', note: '' },
      { ...base, id: 'p2', booking_id: 'b1', amount: 9999, mode: 'UPI', paid_on: '2026-12-01', note: '', deleted_at: '2026-12-02' },
    ];
    expect(L.dueFor(db, db.bookings[0])).toBe(6000);
    expect(L.dueFor(db, db.bookings[1])).toBe(0);
    expect(L.totalToCollect(db)).toBe(6000);
    const held = booking('h', { status: 'held' });
    db.bookings.push(held);
    expect(L.dueFor(db, held)).toBe(0); // held dates aren't owed money
    expect(L.balanceFor(db, held)).toBe(10000); // but the bill still shows the full balance
    expect(L.totalToCollect(db)).toBe(6000);
    expect(L.monthSummary(db, '2026-12')).toEqual({ received: 4000, spent: 0, kept: 4000 });
  });
  it('suggests advances rounded to ₹100', () => {
    expect(L.suggestedAdvance(73000, 40)).toBe(29200);
    expect(L.suggestedAdvance(4550, 25)).toBe(1100);
  });
});

describe('clashes', () => {
  const db: DB = emptyDB();
  db.bookings = [booking('a'), booking('b'), booking('x', { status: 'cancelled' })];
  db.events = [ev('a1', 'a', '2026-12-07', '05:00', 150, 40), ev('x1', 'x', '2026-12-07', '12:00', 120)];

  it('flags overlap including travel time', () => {
    const c = L.findClashes(db, [ev('n', 'b', '2026-12-07', '07:00', 60)]);
    expect(c.get('n')?.other.id).toBe('a1');
    // a1 blocks 4:20 to 7:30; starting 7:30 is fine
    expect(L.findClashes(db, [ev('n', 'b', '2026-12-07', '07:30', 60)]).size).toBe(0);
    // travel of 30 min for a 7:45 start means leaving 7:15: clash
    expect(L.findClashes(db, [ev('n', 'b', '2026-12-07', '07:45', 60, 30)]).size).toBe(1);
  });
  it('ignores cancelled bookings and the same booking', () => {
    expect(L.findClashes(db, [ev('n', 'b', '2026-12-07', '12:30', 60)]).size).toBe(0);
    expect(L.findClashes(db, [ev('n', 'a', '2026-12-07', '05:30', 60)]).size).toBe(0);
  });
  it('catches clashes that cross midnight', () => {
    const db2: DB = emptyDB();
    db2.bookings = [booking('a'), booking('b')];
    db2.events = [ev('late', 'a', '2026-12-06', '23:00', 120)];
    expect(L.findClashes(db2, [ev('n', 'b', '2026-12-07', '00:30', 60)]).size).toBe(1);
    expect(L.findClashes(db2, [ev('n', 'b', '2026-12-07', '01:00', 60)]).size).toBe(0);
  });
});

describe('status', () => {
  it('labels each stage', () => {
    const db: DB = emptyDB();
    const now = new Date('2026-12-07T10:00:00Z');
    db.bookings = [
      booking('held', { status: 'held', hold_until: '2026-12-08T10:00:00Z' }),
      booking('exp', { status: 'held', hold_until: '2026-12-06T10:00:00Z' }),
      booking('due', {}),
    ];
    db.events = [ev('e', 'due', '2026-12-07', '10:00')];
    expect(L.bookingStatus(db, db.bookings[0], '2026-12-07', now).text).toBe('Dates held');
    expect(L.bookingStatus(db, db.bookings[1], '2026-12-07', now)).toEqual({ text: 'Hold expired', tone: 'red' });
    expect(L.bookingStatus(db, db.bookings[2], '2026-12-07', now)).toEqual({ text: '₹10,000 due', tone: 'red' });
    expect(L.bookingStatus(db, db.bookings[2], '2026-12-01', now).text).toBe('Confirmed');
  });
});
