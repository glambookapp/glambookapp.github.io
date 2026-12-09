import { store, uid } from './store';
import { addDays, todayStr } from './dates';
import type { TableName } from './types';

export const DEFAULT_PACKAGES = [
  { name: 'Bridal, all events', category: 'Bridal', description: 'Haldi, mehendi, wedding, reception', price: 65000, events_count: 4 },
  { name: 'Wedding day, HD', category: 'Bridal', description: 'Makeup, hair, draping', price: 25000, events_count: 1 },
  { name: 'Wedding day, airbrush', category: 'Bridal', description: 'Makeup, hair, draping', price: 32000, events_count: 1 },
  { name: 'Engagement', category: 'Engagement', description: 'Airbrush makeup and hair', price: 10000, events_count: 1 },
  { name: 'Party glam', category: 'Party', description: 'Makeup and hair', price: 4500, events_count: 1 },
  { name: 'Photoshoot', category: 'Shoot', description: 'Look for camera, touch-ups', price: 6000, events_count: 1 },
  { name: 'Family makeup', category: 'Add-on', description: 'Per person', price: 3000, is_addon: true, per_person: true },
  { name: 'Early start fee', category: 'Add-on', description: 'Ready before 5:00 am', price: 2000, is_addon: true },
  { name: 'Lenses and premium lashes', category: 'Add-on', description: '', price: 1500, is_addon: true },
  { name: 'Saree draping', category: 'Add-on', description: '', price: 1000, is_addon: true },
];

export async function ensureSettings(businessName = 'My Makeup Studio') {
  if (store.settings) return;
  await store.saveMany([
    {
      table: 'settings',
      row: { business_name: businessName, tagline: 'Bridal & party makeup', phone: '', upi_id: '', instagram: '', city: '', hold_hours: 48, advance_pct: 40, next_invoice_no: 1 },
    },
    ...(store.db.packages.length ? [] : DEFAULT_PACKAGES.map((p, i) => ({ table: 'packages' as TableName, row: { is_addon: false, per_person: false, events_count: 1, ...p, sort: i } }))),
  ]);
}

/** Realistic sample data for trying the app, with dates around today. */
export async function seedDemo() {
  if (store.db.clients.length) return;
  await ensureSettings('Glam by Priya');
  const t = todayStr();
  const C = { ananya: uid(), riya: uid(), sana: uid(), kavya: uid(), meera: uid() };
  const B = { ananya: uid(), riya: uid(), sana: uid(), kavya: uid() };
  const hold = new Date(Date.now() + 30 * 3600_000).toISOString();
  const rows: { table: TableName; row: any }[] = [
    { table: 'clients', row: { id: C.ananya, name: 'Ananya Shah', phone: '9825000001', city: 'Vapi', source: 'Instagram', skin_type: 'Combination, oily T-zone', shade: 'NC35 mixed with NC40', likes: 'Soft glam, nude lip', allergy: 'Reacts to latex sponges. Use fragrance-free primer.' } },
    { table: 'clients', row: { id: C.riya, name: 'Riya Mehta', phone: '9898900002', city: 'Valsad', source: 'Referral' } },
    { table: 'clients', row: { id: C.sana, name: 'Sana Patel', phone: '9909000003', city: 'Vapi', source: 'WhatsApp' } },
    { table: 'clients', row: { id: C.kavya, name: 'Kavya Desai', phone: '9727700004', city: 'Daman', source: 'Instagram' } },
    { table: 'clients', row: { id: C.meera, name: 'Meera Joshi', phone: '9925500005', city: 'Navsari', source: 'Instagram', notes: 'Asked about a January wedding' } },

    { table: 'bookings', row: { id: B.ananya, client_id: C.ananya, category: 'Bridal', title: 'Wedding, 4 events', status: 'confirmed', total: 65000, items: [{ name: 'Bridal, all events', detail: 'Haldi, mehendi, wedding, reception', price: 65000, qty: 1 }] } },
    { table: 'bookings', row: { id: B.riya, client_id: C.riya, category: 'Party', title: 'Party glam', status: 'confirmed', total: 4500, items: [{ name: 'Party glam', detail: 'Makeup and hair', price: 4500, qty: 1 }] } },
    { table: 'bookings', row: { id: B.sana, client_id: C.sana, category: 'Engagement', title: 'Engagement', status: 'confirmed', total: 10000, items: [{ name: 'Airbrush makeup', detail: 'HD base, lashes, touch-up kit', price: 7000, qty: 1 }, { name: 'Hairstyling', detail: 'Soft curls with fresh flowers', price: 2000, qty: 1 }, { name: 'Saree draping', detail: 'Pleats pinned and set', price: 1000, qty: 1 }] } },
    { table: 'bookings', row: { id: B.kavya, client_id: C.kavya, category: 'Party', title: 'Sangeet', status: 'held', hold_until: hold, total: 8000, items: [{ name: 'Party glam', price: 8000, qty: 1 }] } },

    { table: 'events', row: { booking_id: B.ananya, name: 'Haldi', date: t, start_time: '05:00', duration_min: 150, travel_min: 40, venue: 'Hotel Fortune, Vapi' } },
    { table: 'events', row: { booking_id: B.ananya, name: 'Mehendi', date: addDays(t, 3), start_time: '15:00', duration_min: 120, travel_min: 40, venue: 'Bride’s home, Vapi' } },
    { table: 'events', row: { booking_id: B.ananya, name: 'Wedding', date: addDays(t, 4), start_time: '04:00', duration_min: 180, travel_min: 45, venue: 'Royal Lawns, Valsad' } },
    { table: 'events', row: { booking_id: B.ananya, name: 'Reception', date: addDays(t, 6), start_time: '17:00', duration_min: 120, travel_min: 30, venue: 'Hotel Fortune, Vapi' } },
    { table: 'events', row: { booking_id: B.riya, name: 'Party', date: t, start_time: '11:30', duration_min: 90, travel_min: 45, venue: 'Her home, Valsad' } },
    { table: 'events', row: { booking_id: B.sana, name: 'Engagement', date: t, start_time: '18:00', duration_min: 120, travel_min: 0, venue: 'Studio' } },
    { table: 'events', row: { booking_id: B.kavya, name: 'Sangeet', date: addDays(t, 5), start_time: '16:00', duration_min: 120, travel_min: 60, venue: 'Daman' } },

    { table: 'payments', row: { booking_id: B.ananya, amount: 33000, mode: 'UPI', paid_on: addDays(t, -20), note: 'Advance' } },
    { table: 'payments', row: { booking_id: B.riya, amount: 4500, mode: 'Cash', paid_on: addDays(t, -3), note: 'Full payment' } },
    { table: 'payments', row: { booking_id: B.sana, amount: 4000, mode: 'UPI', paid_on: addDays(t, -17), note: 'Advance' } },

    { table: 'expenses', row: { amount: 12500, category: 'Products', spent_on: addDays(t, -6), note: 'Foundations, lashes' } },
    { table: 'expenses', row: { amount: 2200, category: 'Travel', spent_on: addDays(t, -2), note: 'Cab to Valsad' } },
  ];
  await store.saveMany(rows);
}
