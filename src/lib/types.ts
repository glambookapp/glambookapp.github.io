export interface Row {
  id: string;
  owner?: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Settings extends Row {
  business_name: string;
  tagline: string;
  phone: string;
  upi_id: string;
  instagram: string;
  city: string;
  hold_hours: number;
  advance_pct: number;
  next_invoice_no: number;
}

export interface Package extends Row {
  name: string;
  category: string;
  description: string;
  price: number;
  events_count: number;
  is_addon: boolean;
  per_person: boolean;
  sort: number;
}

export interface Client extends Row {
  name: string;
  phone: string;
  city: string;
  source: string;
  skin_type: string;
  shade: string;
  likes: string;
  allergy: string;
  notes: string;
}

export type BookingStatus = 'enquiry' | 'held' | 'confirmed' | 'completed' | 'cancelled';

export interface LineItem {
  name: string;
  detail?: string;
  price: number;
  qty: number;
}

export interface Booking extends Row {
  client_id: string;
  category: string;
  title: string;
  status: BookingStatus;
  items: LineItem[];
  total: number;
  hold_until: string | null;
  invoice_no: number | null;
  notes: string;
}

export interface EventRow extends Row {
  booking_id: string;
  name: string;
  date: string; // YYYY-MM-DD, local
  start_time: string; // HH:MM (24h)
  duration_min: number;
  travel_min: number;
  venue: string;
}

export interface Payment extends Row {
  booking_id: string;
  amount: number;
  mode: string;
  paid_on: string; // YYYY-MM-DD
  note: string;
}

export interface Expense extends Row {
  amount: number;
  category: string;
  spent_on: string;
  note: string;
}

export interface DB {
  settings: Settings[];
  packages: Package[];
  clients: Client[];
  bookings: Booking[];
  events: EventRow[];
  payments: Payment[];
  expenses: Expense[];
}

export type TableName = keyof DB;
export const TABLES: TableName[] = ['settings', 'packages', 'clients', 'bookings', 'events', 'payments', 'expenses'];

export function emptyDB(): DB {
  return { settings: [], packages: [], clients: [], bookings: [], events: [], payments: [], expenses: [] };
}

export const CATEGORIES = ['Bridal', 'Engagement', 'Party', 'Shoot', 'Other'];
export const SOURCES = ['Instagram', 'WhatsApp', 'Referral', 'Walk-in', 'Other'];
export const PAY_MODES = ['UPI', 'Cash', 'Bank transfer'];
export const EXPENSE_CATEGORIES = ['Products', 'Travel', 'Assistant', 'Studio', 'Other'];
