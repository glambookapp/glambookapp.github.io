-- GlamBook database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run more than once.


-- Every table has: id (made on the phone so offline saves work), owner (the signed-in artist),
-- updated_at (set by the server, used for syncing) and deleted_at (nothing is ever hard-deleted).

create table if not exists public.settings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  business_name text not null default 'My Makeup Studio',
  tagline text default '',
  phone text default '',
  upi_id text default '',
  instagram text default '',
  city text default '',
  hold_hours int not null default 48 check (hold_hours between 1 and 720),
  advance_pct int not null default 40 check (advance_pct between 0 and 100),
  next_invoice_no int not null default 1 check (next_invoice_no > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.packages (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  category text not null default 'Bridal',
  description text default '',
  price numeric(12,2) not null default 0 check (price >= 0),
  events_count int not null default 1 check (events_count between 1 and 10),
  is_addon boolean not null default false,
  per_person boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  phone text default '',
  city text default '',
  source text default '',
  skin_type text default '',
  shade text default '',
  likes text default '',
  allergy text default '',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id),
  category text not null default 'Bridal',
  title text not null default '',
  status text not null default 'held' check (status in ('enquiry','held','confirmed','completed','cancelled')),
  items jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null default 0 check (total >= 0),
  hold_until timestamptz,
  invoice_no int,
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  booking_id uuid not null references public.bookings(id),
  name text not null default 'Event',
  date date not null,
  start_time time not null,
  duration_min int not null default 120 check (duration_min between 15 and 1440),
  travel_min int not null default 0 check (travel_min between 0 and 600),
  venue text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  booking_id uuid not null references public.bookings(id),
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'UPI',
  paid_on date not null default current_date,
  note text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  category text not null default 'Products',
  spent_on date not null default current_date,
  note text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Server sets updated_at on every insert/update, so syncing never depends on the phone's clock.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  new.owner := coalesce(auth.uid(), new.owner);
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings','packages','clients','bookings','events','payments','expenses'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_owner on public.%I', t, t);
    execute format('create policy %I_owner on public.%I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t, t);
    execute format('create index if not exists %I_sync on public.%I (owner, updated_at)', t, t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

create index if not exists events_date on public.events (owner, date);
create index if not exists bookings_client on public.bookings (client_id);
create index if not exists payments_booking on public.payments (booking_id);

-- Nothing can be hard-deleted from the app: rows are only marked deleted_at.
revoke delete on all tables in schema public from authenticated, anon;
