// Runs the real schema.sql in Postgres (PGlite) with a stand-in for Supabase's auth,
// and checks that one artist can never see or change another artist's data.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const db = new PGlite();
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('PASS', m); };
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  insert into auth.users values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
`);
const sql = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
await db.exec(sql);
await db.exec(sql); // safe to run twice
ok(true, 'schema.sql runs, and runs again without errors');

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
async function as(user, q, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.sub', '${user}', false);`);
  try { return await db.query(q, params); } finally { await db.exec('reset role;'); }
}
await as(A, `insert into clients (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Ananya')`);
await as(B, `insert into clients (id, name) values ('bbbbbbbb-0000-4000-8000-000000000001', 'Other artist client')`);
const seenByA = await as(A, 'select name, owner from clients');
ok(seenByA.rows.length === 1 && seenByA.rows[0].name === 'Ananya' && seenByA.rows[0].owner === A, 'artist A sees only her own clients, owner set by server');

let blocked = false;
try { await as(B, `update clients set name = 'hacked' where id = 'aaaaaaaa-0000-4000-8000-000000000001'`); } catch { blocked = true; }
const still = await db.query(`select name from clients where id = 'aaaaaaaa-0000-4000-8000-000000000001'`);
ok(still.rows[0].name === 'Ananya', 'artist B cannot change artist A’s data');

let spoof = await as(B, `insert into clients (id, name, owner) values ('bbbbbbbb-0000-4000-8000-000000000002', 'spoof', '${A}') returning owner`).catch((e) => e);
ok(!(spoof?.rows?.[0]?.owner === A), 'cannot create rows pretending to be another artist');

let delBlocked = false;
try { await as(A, `delete from clients`); } catch { delBlocked = true; }
ok(delBlocked, 'hard deletes are blocked (only soft delete allowed)');

let anonBlocked = false;
try { await db.exec(`set role anon;`); await db.query('select * from clients'); } catch { anonBlocked = true; } finally { await db.exec('reset role;'); }
ok(anonBlocked, 'signed-out visitors cannot read anything');

let bad = false;
try { await as(A, `insert into payments (booking_id, amount) values ('aaaaaaaa-0000-4000-8000-000000000009', -5)`); } catch { bad = true; }
ok(bad, 'negative payments and broken links are rejected by the database');

const t1 = (await as(A, `update clients set name = 'Ananya Shah' where id = 'aaaaaaaa-0000-4000-8000-000000000001' returning updated_at`)).rows[0].updated_at;
const t2 = (await as(A, `update clients set name = 'Ananya S' , updated_at = '2000-01-01' where id = 'aaaaaaaa-0000-4000-8000-000000000001' returning updated_at`)).rows[0].updated_at;
ok(new Date(t2) >= new Date(t1), 'server sets updated_at (a phone with a wrong clock can’t break syncing)');

// The exact upsert the app sends
await as(A, `insert into bookings (id, client_id, status, items, total) values ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000001', 'confirmed', '[{"name":"x","price":1,"qty":1}]', 100)
             on conflict (id) do update set total = excluded.total`);
await as(A, `insert into events (booking_id, date, start_time) values ('aaaaaaaa-0000-4000-8000-0000000000b1', '2026-12-07', '05:00')`);
const ev = await as(A, `select start_time::text from events`);
ok(ev.rows[0].start_time === '05:00:00', 'bookings and events save correctly');
