import type { Booking, DB, EventRow, Payment } from './types';
import { absMinutes, monthKey, timeToMin, todayStr } from './dates';

export const live = <T extends { deleted_at: string | null }>(rows: T[]): T[] => rows.filter((r) => !r.deleted_at);

export function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Round to paise so sums never show 0.30000000004. */
export function money(n: number): number {
  return Math.round(num(n) * 100) / 100;
}

export function inr(n: number): string {
  const v = money(n);
  const neg = v < 0;
  const [int, dec] = Math.abs(v).toFixed(2).split('.');
  // Indian grouping: 1,23,45,678
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return `${neg ? '−' : ''}₹${grouped}${dec === '00' ? '' : '.' + dec}`;
}

export function itemsTotal(items: { price: number; qty: number }[]): number {
  return money(items.reduce((s, it) => s + num(it.price) * Math.max(0, num(it.qty)), 0));
}

export function paidFor(db: DB, bookingId: string): number {
  return money(live(db.payments).filter((p) => p.booking_id === bookingId).reduce((s, p) => s + num(p.amount), 0));
}

/** What is left to pay on this booking's bill, whatever its stage. */
export function balanceFor(db: DB, b: Booking): number {
  if (b.status === 'cancelled') return 0;
  return money(Math.max(0, num(b.total) - paidFor(db, b.id)));
}

/** Money actually owed: only for confirmed or completed bookings (held dates aren't owed yet). */
export function dueFor(db: DB, b: Booking): number {
  if (b.status !== 'confirmed' && b.status !== 'completed') return 0;
  return balanceFor(db, b);
}

export function eventsFor(db: DB, bookingId: string): EventRow[] {
  return live(db.events)
    .filter((e) => e.booking_id === bookingId)
    .sort((a, b) => absMinutes(a.date, a.start_time) - absMinutes(b.date, b.start_time));
}

export function paymentsFor(db: DB, bookingId: string): Payment[] {
  return live(db.payments)
    .filter((p) => p.booking_id === bookingId)
    .sort((a, b) => (a.paid_on < b.paid_on ? -1 : a.paid_on > b.paid_on ? 1 : a.created_at < b.created_at ? -1 : 1));
}

export function firstDate(db: DB, bookingId: string): string | null {
  const ev = eventsFor(db, bookingId);
  return ev.length ? ev[0].date : null;
}

export function lastDate(db: DB, bookingId: string): string | null {
  const ev = eventsFor(db, bookingId);
  return ev.length ? ev[ev.length - 1].date : null;
}

export function isActive(b: Booking): boolean {
  return !b.deleted_at && b.status !== 'cancelled';
}

export function holdExpired(b: Booking, now: Date = new Date()): boolean {
  return b.status === 'held' && !!b.hold_until && new Date(b.hold_until).getTime() < now.getTime();
}

export type Tone = 'green' | 'red' | 'grey';
export interface StatusLabel {
  text: string;
  tone: Tone;
}

export function bookingStatus(db: DB, b: Booking, today: string = todayStr(), now: Date = new Date()): StatusLabel {
  if (b.status === 'cancelled') return { text: 'Cancelled', tone: 'grey' };
  if (b.status === 'enquiry') return { text: 'Enquiry', tone: 'grey' };
  if (b.status === 'held') return holdExpired(b, now) ? { text: 'Hold expired', tone: 'red' } : { text: 'Dates held', tone: 'grey' };
  const paid = paidFor(db, b.id);
  const due = dueFor(db, b);
  if (due <= 0) return { text: b.status === 'completed' ? 'Completed' : 'Fully paid', tone: 'green' };
  const last = lastDate(db, b.id);
  if (b.status === 'completed' || (last && last <= today)) return { text: `${inr(due)} due`, tone: 'red' };
  if (paid > 0) return { text: 'Advance paid', tone: 'green' };
  return { text: 'Confirmed', tone: 'green' };
}

export interface Clash {
  event: EventRow;
  other: EventRow;
  otherBooking: Booking | undefined;
}

/** Window an event blocks in the diary: from leaving home to finishing. */
function window(e: Pick<EventRow, 'date' | 'start_time' | 'duration_min' | 'travel_min'>): [number, number] {
  const start = absMinutes(e.date, e.start_time);
  return [start - Math.max(0, num(e.travel_min)), start + Math.max(15, num(e.duration_min))];
}

/**
 * Finds clashes between the given (possibly unsaved) events and every other live event
 * from bookings that are not cancelled. Events from the same booking never clash with each other.
 */
export function findClashes(db: DB, candidates: (Pick<EventRow, 'id' | 'booking_id' | 'date' | 'start_time' | 'duration_min' | 'travel_min'> & Partial<EventRow>)[]): Map<string, Clash> {
  const active = new Map(db.bookings.filter(isActive).map((b) => [b.id, b]));
  const others = live(db.events).filter((e) => active.has(e.booking_id));
  const out = new Map<string, Clash>();
  for (const c of candidates) {
    if (!c.date || !c.start_time) continue;
    const [a1, a2] = window(c);
    for (const o of others) {
      if (o.id === c.id || o.booking_id === c.booking_id) continue;
      const [b1, b2] = window(o);
      if (a1 < b2 && b1 < a2) {
        out.set(c.id, { event: c as EventRow, other: o, otherBooking: active.get(o.booking_id) });
        break;
      }
    }
  }
  return out;
}

export interface MonthSummary {
  received: number;
  spent: number;
  kept: number;
}

export function monthSummary(db: DB, ym: string): MonthSummary {
  const activeIds = new Set(live(db.bookings).map((b) => b.id));
  const received = money(
    live(db.payments)
      .filter((p) => monthKey(p.paid_on) === ym && activeIds.has(p.booking_id))
      .reduce((s, p) => s + num(p.amount), 0),
  );
  const spent = money(live(db.expenses).filter((e) => monthKey(e.spent_on) === ym).reduce((s, e) => s + num(e.amount), 0));
  return { received, spent, kept: money(received - spent) };
}

export function totalToCollect(db: DB): number {
  return money(live(db.bookings).reduce((s, b) => s + dueFor(db, b), 0));
}

/** Bookings with money still to collect, soonest event first. */
export function toCollect(db: DB): { booking: Booking; due: number; first: string | null }[] {
  return live(db.bookings)
    .map((b) => ({ booking: b, due: dueFor(db, b), first: firstDate(db, b.id) }))
    .filter((x) => x.due > 0)
    .sort((a, b) => (a.first ?? '9999') < (b.first ?? '9999') ? -1 : 1);
}

export function eventsOn(db: DB, date: string): EventRow[] {
  const active = new Set(db.bookings.filter(isActive).map((b) => b.id));
  return live(db.events)
    .filter((e) => e.date === date && active.has(e.booking_id))
    .sort((a, b) => timeToMin(a.start_time) - timeToMin(b.start_time));
}

export function suggestedAdvance(total: number, pct: number): number {
  // Round to the nearest ₹100, which is how advances are usually asked for.
  return Math.round((num(total) * num(pct)) / 100 / 100) * 100;
}
