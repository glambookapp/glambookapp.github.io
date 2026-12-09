import { useMemo, useState } from 'react';
import { store, uid } from '../lib/store';
import { addDays, fmtDate, fmtTime, isDateStr, isTimeStr, leaveBy, todayStr } from '../lib/dates';
import { findClashes, inr, itemsTotal, live, suggestedAdvance } from '../lib/logic';
import { PAY_MODES, type Client, type LineItem, type TableName } from '../lib/types';
import { Avatar, CheckIcon, Chips, Field, fmtPhone, go, Head, Icon, Label, openExternal, parseAmount, useAction, useDB, waLink } from './kit';

export interface DraftEvent {
  id: string;
  name: string;
  date: string;
  start_time: string;
  duration_min: number;
  travel_min: number;
  venue: string;
}

const BRIDAL_EVENTS = ['Haldi', 'Mehendi', 'Wedding', 'Reception', 'Sangeet', 'Cocktail'];
const DEFAULT_DURATION: Record<string, number> = { Bridal: 180, Engagement: 150, Party: 90, Shoot: 120, Other: 120 };

function query(): URLSearchParams {
  return new URLSearchParams(location.hash.split('?')[1] ?? '');
}

export function makeEvents(category: string, count: number, startDate: string, existing: DraftEvent[] = []): DraftEvent[] {
  const out: DraftEvent[] = [];
  for (let i = 0; i < Math.max(1, count); i++) {
    if (existing[i]) {
      out.push(existing[i]);
      continue;
    }
    out.push({
      id: uid(),
      name: category === 'Bridal' && count > 1 ? BRIDAL_EVENTS[i] ?? `Event ${i + 1}` : category === 'Other' ? 'Appointment' : category,
      date: startDate ? addDays(startDate, i) : '',
      start_time: '',
      duration_min: DEFAULT_DURATION[category] ?? 120,
      travel_min: 30,
      venue: '',
    });
  }
  return out;
}

const TIMES = ['04:00', '05:00', '06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'];

export function NewBooking() {
  const db = useDB();
  const q = useMemo(query, []);
  const settings = store.settings;
  const today = todayStr();
  const [err, setErr] = useState('');
  const { busy, run } = useAction();
  const draftBookingId = useMemo(uid, []);

  // 1. Who
  const [clientId, setClientId] = useState<string>(q.get('client') ?? '');
  const [newClient, setNewClient] = useState<{ name: string; phone: string } | null>(null);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  // 2. What
  const [pkgId, setPkgId] = useState<string>('');
  const [custom, setCustom] = useState({ name: '', price: '' });
  const [addons, setAddons] = useState<Record<string, number>>({});
  const [showAddons, setShowAddons] = useState(false);
  // 3. When
  const startDate = q.get('date') && isDateStr(q.get('date')) ? q.get('date')! : '';
  const [date, setDate] = useState(startDate);
  const [time, setTime] = useState('');
  const [travel, setTravel] = useState(30);
  const [venue, setVenue] = useState('');
  const [extraEvents, setExtraEvents] = useState<DraftEvent[] | null>(null); // for packages with several events
  // 4. Advance
  const [advChoice, setAdvChoice] = useState<string>('');
  const [advCustom, setAdvCustom] = useState('');
  const [mode, setMode] = useState('UPI');
  const [done, setDone] = useState<{ bookingId: string; status: 'confirmed' | 'held' | 'enquiry'; message: string; phone: string } | null>(null);

  const clients = live(db.clients).sort((a, b) => (a.updated_at > b.updated_at ? -1 : 1));
  const client: Pick<Client, 'name' | 'phone'> | undefined = newClient ?? clients.find((c) => c.id === clientId);
  const packages = live(db.packages).filter((p) => !p.is_addon).sort((a, b) => a.sort - b.sort);
  const addonList = live(db.packages).filter((p) => p.is_addon).sort((a, b) => a.sort - b.sort);
  const pkg = packages.find((p) => p.id === pkgId);
  const category = pkg?.category ?? 'Other';
  const eventsCount = pkgId === 'custom' ? 1 : pkg?.events_count ?? 1;
  const multi = eventsCount > 1;

  const items: LineItem[] = useMemo(() => {
    const out: LineItem[] = [];
    if (pkgId === 'custom') {
      const price = parseAmount(custom.price);
      if (custom.name.trim() || price > 0) out.push({ name: custom.name.trim() || 'Makeup', price: price > 0 ? price : 0, qty: 1 });
    } else if (pkg) out.push({ name: pkg.name, detail: pkg.description, price: pkg.price, qty: 1 });
    for (const a of addonList) {
      const n = addons[a.id] ?? 0;
      if (n > 0) out.push({ name: a.name, detail: a.description, price: a.price, qty: n });
    }
    return out;
  }, [pkgId, pkg, custom, addons, addonList]);
  const total = itemsTotal(items);

  // Events: one picked with the date strip, or several for multi-event packages
  const events: DraftEvent[] = useMemo(() => {
    if (multi && extraEvents) return extraEvents;
    if (!date || !time) return [];
    return [{ id: draftBookingId + '-e1', name: pkg?.category === 'Bridal' ? 'Wedding' : pkg?.name ?? (custom.name || 'Appointment'), date, start_time: time, duration_min: DEFAULT_DURATION[category] ?? 120, travel_min: travel, venue }];
  }, [multi, extraEvents, date, time, travel, venue, pkg, custom.name, category, draftBookingId]);

  const clashes = useMemo(() => findClashes(db, events.filter((e) => isDateStr(e.date) && isTimeStr(e.start_time)).map((e) => ({ ...e, booking_id: draftBookingId }))), [db, events, draftBookingId]);
  const pct = settings?.advance_pct ?? 40;
  const advOptions = total > 0 ? [`${pct}%|${inr(suggestedAdvance(total, pct))}`, `50%|${inr(suggestedAdvance(total, 50))}`, 'Full|' + inr(total), 'Other', 'Later'] : ['Other', 'Later'];
  const advanceAmt = advChoice.startsWith('Later') ? 0 : advChoice.startsWith('Other') ? parseAmount(advCustom || '0') : advChoice.startsWith('Full') ? total : advChoice ? suggestedAdvance(total, Number(advChoice.split('%')[0])) : 0;

  // Day strip: next 45 days, with dots on busy days
  const busyDays = new Set(live(db.events).filter((e) => db.bookings.find((b) => b.id === e.booking_id && b.status !== 'cancelled' && !b.deleted_at)).map((e) => e.date));
  const strip = Array.from({ length: 45 }, (_, i) => addDays(startDate && startDate < today ? startDate : today, i));

  const pickPackage = (id: string) => {
    setPkgId(id);
    const p = packages.find((x) => x.id === id);
    if (p && p.events_count > 1) setExtraEvents(makeEvents(p.category, p.events_count, date || '').map((e) => ({ ...e, start_time: '', travel_min: 30 })));
    else setExtraEvents(null);
  };

  const confirmBooking = () =>
    run(async () => {
      setErr('');
      if (!client || !client.name.trim()) throw new Error('Choose who the booking is for.');
      if (!items.length) throw new Error('Choose a service.');
      if (!events.length) throw new Error(multi ? 'Add a date and time for each event.' : 'Choose a date and time.');
      const bad = events.find((e) => !isDateStr(e.date) || !isTimeStr(e.start_time));
      if (bad) throw new Error(`Choose a date and time for ${bad.name}.`);
      if (!advChoice) throw new Error('Choose the advance received, or tap Later.');
      if (!(advanceAmt >= 0)) throw new Error('Enter a valid advance amount.');
      if (advanceAmt > total) throw new Error('The advance is more than the total.');
      if (clashes.size && !confirm('This clashes with another booking. Book anyway?')) return;
      const changes: { table: TableName; row: any }[] = [];
      let cid = clientId;
      if (newClient) {
        const digits = newClient.phone.replace(/\D/g, '').slice(-10);
        const dup = digits.length === 10 ? clients.find((c) => c.phone.replace(/\D/g, '').slice(-10) === digits) : undefined;
        if (dup && confirm(`${dup.name} already has this number. Use her profile?`)) cid = dup.id;
        else {
          cid = uid();
          changes.push({ table: 'clients', row: { id: cid, name: newClient.name.trim(), phone: newClient.phone.trim() } });
        }
      }
      const status = advanceAmt > 0 ? 'confirmed' : 'held';
      const holdHours = settings?.hold_hours ?? 48;
      const title = pkgId === 'custom' ? custom.name.trim() || 'Makeup' : events.length > 1 ? `${category === 'Bridal' ? 'Wedding' : category}, ${events.length} events` : pkg?.name ?? category;
      changes.push({
        table: 'bookings',
        row: { id: draftBookingId, client_id: cid, category, title, status, items, total, hold_until: status === 'held' ? new Date(Date.now() + holdHours * 3600_000).toISOString() : null, invoice_no: null, notes: '' },
      });
      for (const e of events) changes.push({ table: 'events', row: { ...e, id: e.id.includes('-e1') ? uid() : e.id, booking_id: draftBookingId } });
      if (advanceAmt > 0) changes.push({ table: 'payments', row: { booking_id: draftBookingId, amount: advanceAmt, mode, paid_on: todayStr(), note: 'Advance' } });
      await store.saveMany(changes);

      const firstName = client.name.trim().split(' ')[0];
      const d1 = events[0].date;
      const d2 = events[events.length - 1].date;
      const when = d1 === d2 ? `${fmtDate(d1, 'day')} at ${fmtTime(events[0].start_time)}` : `${fmtDate(d1, 'dm')} to ${fmtDate(d2, 'dm')}`;
      const biz = settings?.business_name || 'us';
      const message =
        status === 'confirmed'
          ? `Hi ${firstName}, your booking with ${biz} is confirmed for ${when}. Advance of ${inr(advanceAmt)} received, thank you! Balance ${inr(total - advanceAmt)}.`
          : `Hi ${firstName}, I’ve held ${when} for you (${inr(total)}). Please send the advance within ${holdHours} hours to confirm.`;
      setDone({ bookingId: draftBookingId, status, message, phone: client.phone });
    });

  if (done) return <Done done={done} />;

  const matches = search
    ? clients.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()) || (search.replace(/\D/g, '').length >= 3 && c.phone.replace(/\D/g, '').includes(search.replace(/\D/g, ''))))
    : clients;
  const clash = [...clashes.values()][0];
  const firstEv = events[0];
  const lb = firstEv && isDateStr(firstEv.date) && isTimeStr(firstEv.start_time) ? leaveBy(firstEv.date, firstEv.start_time, firstEv.travel_min) : null;
  const monthName = date ? fmtDate(date, 'short').split(' ').slice(1).join(' ') : fmtDate(today, 'short').split(' ').slice(1).join(' ');

  return (
    <div className="app">
      <div className="scroll">
        <div className="topbar" style={{ justifyContent: 'flex-start', gap: 12 }}>
          <button className="backbtn" aria-label="Cancel" onClick={() => (client || pkgId || date ? confirm('Leave without saving this booking?') && go('') : go(''))}>
            <Icon name="back" size={20} />
          </button>
          <div>
            <h1 style={{ fontSize: 17, fontWeight: 600 }}>New booking</h1>
            <div className="eyebrow" style={{ fontSize: 12 }}>4 quick taps</div>
          </div>
        </div>

        <h2 className="label">1. Who is it for?</h2>
        {!newClient && !searching && (
          <div className="chips row" style={{ gap: 4 }}>
            <button className="tile" style={{ width: 64, flexShrink: 0 }} onClick={() => setNewClient({ name: '', phone: '' })}>
              <i style={{ width: 52, height: 52, borderRadius: 26, border: '1.5px dashed var(--brand)', color: 'var(--brand)' }}>
                <Icon name="plus" size={22} />
              </i>
              New
            </button>
            <button className="tile" style={{ width: 64, flexShrink: 0 }} onClick={() => setSearching(true)}>
              <i style={{ width: 52, height: 52, borderRadius: 26, background: '#fff', boxShadow: 'var(--shadow)' }}>
                <Icon name="search" size={20} />
              </i>
              Search
            </button>
            {clients.slice(0, 12).map((c) => (
              <button key={c.id} className="tile" style={{ width: 64, flexShrink: 0, fontWeight: clientId === c.id ? 600 : 500 }} aria-pressed={clientId === c.id} onClick={() => setClientId(c.id)}>
                <span style={{ position: 'relative', display: 'inline-flex' }}>
                  <Avatar name={c.name} size={52} />
                  {clientId === c.id && (
                    <span style={{ position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, background: 'var(--green)', border: '2px solid #fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="check" size={11} color="#fff" stroke={3.4} />
                    </span>
                  )}
                </span>
                <span style={{ maxWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name.split(' ')[0]}</span>
              </button>
            ))}
          </div>
        )}
        {searching && !newClient && (
          <div className="card" style={{ padding: 10 }}>
            <div className="search">
              <Icon name="search" size={18} color="var(--grey)" />
              <input type="search" autoFocus aria-label="Search clients" placeholder="Name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 6 }}>
              {matches.slice(0, 30).map((c) => (
                <button
                  key={c.id}
                  style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: '8px 4px', border: 'none', background: clientId === c.id ? 'var(--brand-bg)' : 'none', borderRadius: 12, textAlign: 'left' }}
                  onClick={() => {
                    setClientId(c.id);
                    setSearching(false);
                    setSearch('');
                  }}
                >
                  <Avatar name={c.name} size={34} />
                  <span>
                    <b style={{ fontSize: 14, fontWeight: 600 }}>{c.name}</b>
                    <br />
                    <span style={{ fontSize: 12, color: 'var(--grey)' }}>{fmtPhone(c.phone)}</span>
                  </span>
                </button>
              ))}
              {matches.length === 0 && <p className="sub" style={{ padding: 8 }}>No match. Tap “New” to add her.</p>}
            </div>
            <button className="tlink" onClick={() => setSearching(false)}>
              Close search
            </button>
          </div>
        )}
        {newClient && (
          <div className="card">
            <div className="grid2" style={{ gap: '0 8px' }}>
              <Field label="Name">
                <input value={newClient.name} autoFocus onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} />
              </Field>
              <Field label="WhatsApp no.">
                <input type="tel" inputMode="tel" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} />
              </Field>
            </div>
            <button className="tlink" onClick={() => setNewClient(null)}>
              Pick an existing client instead
            </button>
          </div>
        )}

        <h2 className="label">2. What service?</h2>
        <div className="chips">
          {packages.map((p) => (
            <button key={p.id} className="chip" aria-pressed={pkgId === p.id} onClick={() => pickPackage(p.id)}>
              {p.name}
              <small>{inr(p.price)}</small>
            </button>
          ))}
          <button className="chip" aria-pressed={pkgId === 'custom'} onClick={() => pickPackage('custom')}>
            Custom
            <small>your price</small>
          </button>
          {addonList.length > 0 && (
            <button className="chip" aria-pressed={showAddons} onClick={() => setShowAddons(!showAddons)}>
              + Add-ons
              <small>{Object.values(addons).some((n) => n > 0) ? `${Object.values(addons).filter((n) => n > 0).length} added` : 'family, lashes…'}</small>
            </button>
          )}
        </div>
        {pkgId === 'custom' && (
          <div className="grid2" style={{ gap: '0 8px' }}>
            <Field label="Service">
              <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="Makeup" />
            </Field>
            <Field label="Price (₹)">
              <input inputMode="decimal" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} />
            </Field>
          </div>
        )}
        {showAddons && (
          <div className="kvs" style={{ marginTop: 10 }}>
            {addonList.map((a) => (
              <div className="radio" key={a.id}>
                <span className="body">
                  <span className="main">{a.name}</span>
                  <span className="det">
                    {inr(a.price)}
                    {a.per_person ? ' per person' : ''}
                  </span>
                </span>
                <div className="stepper">
                  <button type="button" aria-label={`One less: ${a.name}`} onClick={() => setAddons({ ...addons, [a.id]: Math.max(0, (addons[a.id] ?? 0) - 1) })}>
                    −
                  </button>
                  <span>{addons[a.id] ?? 0}</span>
                  <button type="button" aria-label={`One more: ${a.name}`} onClick={() => setAddons({ ...addons, [a.id]: Math.min(a.per_person ? 20 : 1, (addons[a.id] ?? 0) + 1) })}>
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <h2 className="label">
          <span>3. When?</span>
          {!multi && <span className="aside">{monthName}</span>}
        </h2>
        {multi && extraEvents ? (
          <>
            <p className="sub" style={{ marginTop: -4, marginBottom: 8 }}>
              This package has {extraEvents.length} events. Pick a date and time for each.
            </p>
            {extraEvents.map((e, i) => (
              <EventEditor
                key={e.id}
                ev={e}
                index={i}
                clashText={clashes.get(e.id) ? `Clashes with ${db.clients.find((c) => c.id === clashes.get(e.id)!.otherBooking?.client_id)?.name ?? 'another booking'} at ${fmtTime(clashes.get(e.id)!.other.start_time)}` : ''}
                onChange={(ne) => setExtraEvents(extraEvents.map((x) => (x.id === e.id ? ne : x)))}
                onRemove={extraEvents.length > 1 ? () => setExtraEvents(extraEvents.filter((x) => x.id !== e.id)) : undefined}
              />
            ))}
          </>
        ) : (
          <>
            <div className="days" role="group" aria-label="Date">
              {strip.map((d) => (
                <button key={d} className={'day outline' + (d === today ? ' today' : '')} aria-pressed={date === d} onClick={() => setDate(d)} aria-label={fmtDate(d, 'long')}>
                  <small>{fmtDate(d, 'day').split(' ')[0]}</small>
                  <b>{Number(d.slice(8))}</b>
                  <span className="dots">{busyDays.has(d) && <i style={{ background: 'var(--orange)' }} />}</span>
                </button>
              ))}
            </div>
            <div className="chips row" style={{ marginTop: 8 }} role="group" aria-label="Time">
              {TIMES.map((t) => (
                <button key={t} className="chip" aria-pressed={time === t} onClick={() => setTime(t)}>
                  {fmtTime(t).toUpperCase()}
                </button>
              ))}
              <label className="chip" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                Other
                <input type="time" aria-label="Other time" value={TIMES.includes(time) ? '' : time} onChange={(e) => setTime(e.target.value)} style={{ border: 'none', font: 'inherit', width: 90, background: 'transparent' }} />
              </label>
            </div>
            <div className="grid2" style={{ gap: '0 8px' }}>
              <Field label="Venue (optional)">
                <input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Home, hotel…" />
              </Field>
              <Field label="Travel time">
                <select value={travel} onChange={(e) => setTravel(Number(e.target.value))}>
                  {[0, 15, 30, 45, 60, 90, 120].map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? 'At studio' : m < 60 ? `${m} min` : `${m / 60} h${m % 60 ? ' 30m' : ''}`}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        )}
        {events.length > 0 && !multi && (
          <div className={'banner ' + (clash ? 'warn' : 'ok')} style={{ marginTop: 10 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name={clash ? 'alert' : 'check'} size={16} />
              {clash
                ? `Clashes with ${db.clients.find((c) => c.id === clash.otherBooking?.client_id)?.name ?? 'another booking'} at ${fmtTime(clash.other.start_time)}`
                : `You're free${lb && firstEv.travel_min ? ` · leave by ${fmtTime(lb.time)}${lb.date !== firstEv.date ? ' (night before)' : ''}` : ''}`}
            </span>
          </div>
        )}

        <h2 className="label">4. Advance received</h2>
        <Chips options={advOptions} value={advOptions.find((o) => o === advChoice) ?? ''} onChange={setAdvChoice} label="Advance" />
        {advChoice.startsWith('Other') && (
          <Field label="Advance amount (₹)">
            <input inputMode="decimal" value={advCustom} onChange={(e) => setAdvCustom(e.target.value)} autoFocus />
          </Field>
        )}
        {advanceAmt > 0 && (
          <div className="chips" style={{ marginTop: 10 }}>
            {PAY_MODES.map((m) => (
              <button key={m} className="chip" style={{ minHeight: 34, padding: '4px 12px' }} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m}
              </button>
            ))}
          </div>
        )}
        {advChoice.startsWith('Later') && <p className="sub">Dates are held for {settings?.hold_hours ?? 48} hours until the advance comes in.</p>}
        {err && (
          <p className="formerr" role="alert">
            {err}
          </p>
        )}
      </div>
      <div className="footer" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <div style={{ flexShrink: 0 }}>
          <div className="eyebrow" style={{ fontSize: 11 }}>Total</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{inr(total)}</div>
        </div>
        <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={confirmBooking}>
          {busy ? 'Saving…' : advanceAmt > 0 || !advChoice ? 'Confirm booking' : 'Hold the dates'}
        </button>
      </div>
    </div>
  );
}

export function EventEditor({ ev, onChange, onRemove, clashText, index }: { ev: DraftEvent; onChange: (e: DraftEvent) => void; onRemove?: () => void; clashText: string; index: number }) {
  const ready = isDateStr(ev.date) && isTimeStr(ev.start_time);
  const lb = ready ? leaveBy(ev.date, ev.start_time, ev.travel_min) : null;
  const tone = !ready ? 'grey' : clashText ? 'red' : 'green';
  return (
    <div className="item" style={{ alignItems: 'stretch' }}>
      <span className={'bar ' + tone} />
      <div className="body" style={{ gap: 0 }}>
        <div className="row1">
          <input aria-label={`Event ${index + 1} name`} value={ev.name} onChange={(e) => onChange({ ...ev, name: e.target.value })} style={{ fontSize: 16, fontWeight: 600, border: 'none', padding: 0, minWidth: 0, flex: 1, background: 'transparent' }} />
          <span className={'status ' + tone}>{!ready ? 'Pick date & time' : clashText ? 'Clash' : 'Available'}</span>
        </div>
        <div className="grid2">
          <Field label="Date">
            <input type="date" value={ev.date} onChange={(e) => onChange({ ...ev, date: e.target.value })} />
          </Field>
          <Field label="Start time">
            <input type="time" value={ev.start_time} onChange={(e) => onChange({ ...ev, start_time: e.target.value })} />
          </Field>
          <Field label="Takes">
            <select value={ev.duration_min} onChange={(e) => onChange({ ...ev, duration_min: Number(e.target.value) })}>
              {[60, 90, 120, 150, 180, 240, 300, 360].map((m) => (
                <option key={m} value={m}>
                  {m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60} hour${m > 60 ? 's' : ''}`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Travel">
            <select value={ev.travel_min} onChange={(e) => onChange({ ...ev, travel_min: Number(e.target.value) })}>
              {[0, 15, 30, 45, 60, 90, 120, 180].map((m) => (
                <option key={m} value={m}>
                  {m === 0 ? 'At studio' : m < 60 ? `${m} min` : `${m / 60} h${m % 60 ? ' ' + (m % 60) + 'm' : ''}`}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Venue">
          <input value={ev.venue} onChange={(e) => onChange({ ...ev, venue: e.target.value })} placeholder="Hotel, home or studio" />
        </Field>
        <span className="line2" style={{ marginTop: 8 }}>
          {lb && ev.travel_min ? `Leave by ${fmtTime(lb.time)}${lb.date !== ev.date ? ' (night before)' : ''}` : ''}
        </span>
        {clashText && (
          <span className="line2 red" style={{ marginTop: 2 }}>
            {clashText}. Change the time or date above.
          </span>
        )}
        {onRemove && (
          <button className="tlink grey" style={{ alignSelf: 'flex-start' }} onClick={onRemove}>
            Remove this event
          </button>
        )}
      </div>
    </div>
  );
}

function Done({ done }: { done: { bookingId: string; status: 'confirmed' | 'held' | 'enquiry'; message: string; phone: string } }) {
  const db = useDB();
  const b = db.bookings.find((x) => x.id === done.bookingId);
  const c = b && db.clients.find((x) => x.id === b.client_id);
  const firstName = c?.name.split(' ')[0] ?? 'Client';
  const stages: [string, string, boolean][] = [
    ['Enquiry', fmtDate(todayStr(), 'dm') + (c?.source ? ` · ${c.source}` : ''), true],
    ['Dates held', done.status === 'enquiry' ? 'Not yet' : 'In your diary', done.status !== 'enquiry'],
    ['Advance received', done.status === 'confirmed' ? 'Recorded today' : 'Waiting', done.status === 'confirmed'],
    ['Balance', 'Collect before or on the day', false],
    ['Done', 'After the last event', false],
  ];
  return (
    <div className="app">
      <div className="scroll">
        <div className="topbar">
          <span />
          <a className="linkbtn plain" href="#/">
            Close
          </a>
        </div>
        <Head eyebrow={done.status === 'confirmed' ? 'Booking confirmed' : done.status === 'held' ? 'Dates held' : 'Enquiry saved'} eyebrowTone={done.status === 'confirmed' ? 'green' : 'grey'} title={done.status === 'enquiry' ? `${firstName}’s enquiry is saved` : `${firstName}’s booking is in your diary`} />
        <Label>Where this booking stands</Label>
        <div className="stages">
          <span className="line" />
          {stages.map(([t, d, ok]) => (
            <div className={'stage' + (ok ? ' done' : '')} key={t}>
              <span className="dot">{ok && <CheckIcon />}</span>
              <span className="t">
                <b>{t}</b>
                <span>{d}</span>
              </span>
            </div>
          ))}
        </div>
        <Label mt={8}>Message to {firstName}</Label>
        <div className="msg">{done.message}</div>
      </div>
      <div className="footer">
        <div className="btnrow onetwo" style={{ marginTop: 0 }}>
          <a className="btn outline" href={'#/booking/' + done.bookingId}>
            Open booking
          </a>
          <button className="btn" style={{ background: 'var(--green)' }} onClick={() => openExternal(waLink(done.phone, done.message))}>
            <Icon name="chat" size={18} />
            Send on WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
