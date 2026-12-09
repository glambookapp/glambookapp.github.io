import { useMemo, useState } from 'react';
import { store, uid } from '../lib/store';
import { addDays, fmtDate, fmtTime, isDateStr, isTimeStr, leaveBy, todayStr } from '../lib/dates';
import { findClashes, inr, itemsTotal, live, suggestedAdvance } from '../lib/logic';
import { CATEGORIES, PAY_MODES, SOURCES, type Client, type LineItem, type TableName } from '../lib/types';
import { CheckIcon, Chips, Field, fmtPhone, go, Head, Label, openExternal, parseAmount, useAction, useDB, waLink, WhatsAppIcon } from './kit';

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

export function NewBooking() {
  const db = useDB();
  const q = useMemo(query, []);
  const settings = store.settings;
  const [step, setStep] = useState(1);
  const [err, setErr] = useState('');
  const { busy, run } = useAction();

  // Step 1
  const [clientId, setClientId] = useState<string>(q.get('client') ?? '');
  const [newClient, setNewClient] = useState<{ name: string; phone: string } | null>(null);
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  // Step 2
  const [category, setCategory] = useState('Bridal');
  const [pkgId, setPkgId] = useState<string>('');
  const [custom, setCustom] = useState({ name: '', price: '' });
  const [addons, setAddons] = useState<Record<string, number>>({});
  // Step 3
  const [events, setEvents] = useState<DraftEvent[]>([]);
  // Step 4
  const [advPct, setAdvPct] = useState<string>(String(settings?.advance_pct ?? 40) + '%');
  const [advance, setAdvance] = useState<string>('');
  const [mode, setMode] = useState('UPI');
  const [notes, setNotes] = useState('');
  // Done
  const [done, setDone] = useState<{ bookingId: string; status: 'confirmed' | 'held' | 'enquiry'; message: string; phone: string } | null>(null);
  const draftBookingId = useMemo(uid, []);

  const clients = live(db.clients).sort((a, b) => (a.created_at > b.created_at ? -1 : 1));
  const client: Pick<Client, 'name' | 'phone'> | undefined = newClient ?? clients.find((c) => c.id === clientId);
  const packages = live(db.packages).filter((p) => !p.is_addon).sort((a, b) => a.sort - b.sort);
  const addonList = live(db.packages).filter((p) => p.is_addon).sort((a, b) => a.sort - b.sort);
  const pkgsForCat = packages.filter((p) => p.category === category);
  const pkg = packages.find((p) => p.id === pkgId);

  const items: LineItem[] = useMemo(() => {
    const out: LineItem[] = [];
    if (pkgId === 'custom') {
      const price = parseAmount(custom.price);
      if (custom.name.trim() || price > 0) out.push({ name: custom.name.trim() || category, price: price > 0 ? price : 0, qty: 1 });
    } else if (pkg) out.push({ name: pkg.name, detail: pkg.description, price: pkg.price, qty: 1 });
    for (const a of addonList) {
      const n = addons[a.id] ?? 0;
      if (n > 0) out.push({ name: a.name, detail: a.description, price: a.price, qty: n });
    }
    return out;
  }, [pkgId, pkg, custom, addons, addonList, category]);
  const total = itemsTotal(items);

  const clashes = useMemo(() => findClashes(db, events.filter((e) => isDateStr(e.date) && isTimeStr(e.start_time)).map((e) => ({ ...e, booking_id: draftBookingId }))), [db, events, draftBookingId]);

  const pctValue = advPct === 'Custom' ? null : Number(advPct.replace('%', ''));
  const advanceAmt = pctValue === null ? parseAmount(advance || '0') : suggestedAdvance(total, pctValue);

  const next = () => {
    setErr('');
    if (step === 1) {
      if (!client || !client.name.trim()) return setErr('Choose a client or add a new one.');
      if (newClient) {
        const digits = newClient.phone.replace(/\D/g, '').slice(-10);
        const dup = digits.length === 10 ? clients.find((c) => c.phone.replace(/\D/g, '').slice(-10) === digits) : undefined;
        if (dup) {
          if (confirm(`${dup.name} already has the number ${fmtPhone(dup.phone)}. Use her existing profile?`)) {
            setClientId(dup.id);
            setNewClient(null);
          } else return;
        }
      }
    }
    if (step === 2) {
      if (!items.length) return setErr('Choose a package, or enter a custom service and price.');
      if (pkgId === 'custom' && !(parseAmount(custom.price) >= 0)) return setErr('Enter a valid price.');
      const count = pkgId === 'custom' ? 1 : pkg?.events_count ?? 1;
      const startDate = q.get('date') && isDateStr(q.get('date')) ? q.get('date')! : '';
      setEvents((ev) => (ev.length ? ev : makeEvents(category, count, startDate)));
    }
    if (step === 3) {
      if (!events.length) return setErr('Add at least one event.');
      const bad = events.find((e) => !isDateStr(e.date) || !isTimeStr(e.start_time));
      if (bad) return setErr(`Choose a date and time for ${bad.name || 'each event'}.`);
      const past = events.find((e) => e.date < todayStr());
      if (past && !confirm(`${past.name} is on a date that has already passed. Continue?`)) return;
      if (advPct !== 'Custom') setAdvance('');
    }
    setStep(step + 1);
    document.querySelector('.scroll')?.scrollTo(0, 0);
  };

  const confirmBooking = (asEnquiry = false) =>
    run(async () => {
      setErr('');
      if (!client) throw new Error('Choose a client first.');
      if (!asEnquiry && clashes.size && !confirm('One or more events clash with another booking. Book anyway?')) return;
      if (!asEnquiry && !(advanceAmt >= 0)) throw new Error('Enter a valid advance amount.');
      if (advanceAmt > total) throw new Error('The advance is more than the total.');
      const changes: { table: TableName; row: any }[] = [];
      let cid = clientId;
      if (newClient) {
        cid = uid();
        changes.push({ table: 'clients', row: { id: cid, name: newClient.name.trim(), phone: newClient.phone.trim(), source } });
      } else if (source && !clients.find((c) => c.id === cid)?.source) {
        changes.push({ table: 'clients', row: { id: cid, source } });
      }
      const status = asEnquiry ? 'enquiry' : advanceAmt > 0 ? 'confirmed' : 'held';
      const holdHours = settings?.hold_hours ?? 48;
      const title = pkgId === 'custom' ? custom.name.trim() || category : events.length > 1 ? `${category === 'Bridal' ? 'Wedding' : category}, ${events.length} events` : events[0]?.name || category;
      changes.push({
        table: 'bookings',
        row: { id: draftBookingId, client_id: cid, category, title, status, items, total, hold_until: status === 'held' ? new Date(Date.now() + holdHours * 3600_000).toISOString() : null, invoice_no: null, notes },
      });
      for (const e of events) changes.push({ table: 'events', row: { ...e, booking_id: draftBookingId } });
      if (!asEnquiry && advanceAmt > 0) changes.push({ table: 'payments', row: { booking_id: draftBookingId, amount: advanceAmt, mode, paid_on: todayStr(), note: 'Advance' } });
      await store.saveMany(changes);

      const firstName = client.name.trim().split(' ')[0];
      const d1 = events[0]?.date;
      const d2 = events[events.length - 1]?.date;
      const when = d1 === d2 ? `${fmtDate(d1, 'day')} at ${fmtTime(events[0].start_time)}` : `${fmtDate(d1, 'dm')} to ${fmtDate(d2, 'dm')}`;
      const biz = settings?.business_name || 'us';
      const message =
        status === 'confirmed'
          ? `Hi ${firstName}, your ${title.toLowerCase()} booking with ${biz} is confirmed for ${when}. Advance of ${inr(advanceAmt)} received, thank you! Balance ${inr(total - advanceAmt)}.`
          : status === 'held'
            ? `Hi ${firstName}, I’ve held ${when} for your ${title.toLowerCase()} (${inr(total)}). Please send the advance within ${holdHours} hours to confirm the booking.`
            : `Hi ${firstName}, thank you for your enquiry about ${when}. The ${title.toLowerCase()} is ${inr(total)}. Shall I hold the date for you?`;
      setDone({ bookingId: draftBookingId, status, message, phone: client.phone });
    });

  if (done) return <Done done={done} />;

  const stepTitles = ['Who is the booking for?', `What is ${client?.name.split(' ')[0] || 'she'} booking?`, 'When and where?', 'Take the advance'];
  const eyebrows = ['Client', 'Service', 'Dates & place', 'Advance'];

  return (
    <div className="app">
      <div className="scroll">
        <div className="topbar">
          <button className="linkbtn plain" onClick={() => (confirm('Leave without saving this booking?') ? go('') : null)}>
            Cancel
          </button>
          <span style={{ fontSize: 13, color: 'var(--grey)' }}>Step {step} of 4</span>
        </div>
        <div className="progress" aria-hidden="true">
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={i <= step ? 'on' : ''} />
          ))}
        </div>
        <Head eyebrow={eyebrows[step - 1]} title={stepTitles[step - 1]} sub={step === 3 ? 'Each event is checked against your diary. Leave-by time includes travel.' : undefined} />

        {step === 1 && (
          <>
            {!newClient ? (
              <>
                <div className="search" style={{ marginTop: 16 }}>
                  <input type="search" aria-label="Find a client" placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <Label>{search ? 'Matches' : 'Recent clients'}</Label>
                {clients
                  .filter((c) => !search || c.name.toLowerCase().includes(search.toLowerCase()) || (search.replace(/\D/g, '').length >= 3 && c.phone.replace(/\D/g, '').includes(search.replace(/\D/g, ''))))
                  .slice(0, search ? 20 : 6)
                  .map((c) => (
                    <label className="radio" key={c.id}>
                      <input type="radio" name="client" checked={clientId === c.id} onChange={() => setClientId(c.id)} />
                      <span className="body">
                        <span className="main">{c.name}</span>
                        <span className="det">{[fmtPhone(c.phone), c.city, c.source].filter(Boolean).join(' · ')}</span>
                      </span>
                    </label>
                  ))}
                <button className="btn dashed block" style={{ marginTop: 14 }} onClick={() => setNewClient({ name: search && !/\d/.test(search) ? search : '', phone: /\d{5,}/.test(search) ? search : '' })}>
                  + Add new client
                </button>
              </>
            ) : (
              <>
                <Field label="Client’s name">
                  <input value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} autoFocus />
                </Field>
                <Field label="Phone (WhatsApp)">
                  <input type="tel" inputMode="tel" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} placeholder="98250 12345" />
                </Field>
                <button className="tlink" style={{ marginTop: 10 }} onClick={() => setNewClient(null)}>
                  Choose an existing client instead
                </button>
              </>
            )}
            <Label>How did they find you?</Label>
            <Chips options={SOURCES} value={source} onChange={(v) => setSource(source === v ? '' : v)} label="Source" />
          </>
        )}

        {step === 2 && (
          <>
            <Chips
              options={CATEGORIES}
              value={category}
              onChange={(v) => {
                setCategory(v);
                setPkgId('');
                setEvents([]);
              }}
              label="Type"
            />
            <Label>Package</Label>
            {pkgsForCat.map((p) => (
              <label className="radio" key={p.id}>
                <input type="radio" name="pkg" checked={pkgId === p.id} onChange={() => { setPkgId(p.id); setEvents([]); }} />
                <span className="body">
                  <span className="main">{p.name}</span>
                  {p.description && <span className="det">{p.description}</span>}
                </span>
                <span className="price">{inr(p.price)}</span>
              </label>
            ))}
            <label className="radio">
              <input type="radio" name="pkg" checked={pkgId === 'custom'} onChange={() => { setPkgId('custom'); setEvents([]); }} />
              <span className="body">
                <span className="main">Custom price</span>
                <span className="det">Type your own service and price</span>
              </span>
            </label>
            {pkgId === 'custom' && (
              <div className="grid2">
                <Field label="Service">
                  <input value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder={category} />
                </Field>
                <Field label="Price (₹)">
                  <input inputMode="decimal" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} placeholder="0" />
                </Field>
              </div>
            )}
            {addonList.length > 0 && <Label>Add-ons</Label>}
            {addonList.map((a) =>
              a.per_person ? (
                <div className="radio" key={a.id}>
                  <span className="body">
                    <span className="main">{a.name}</span>
                    <span className="det">{inr(a.price)} per person</span>
                  </span>
                  <div className="stepper">
                    <button type="button" aria-label={`One less: ${a.name}`} onClick={() => setAddons({ ...addons, [a.id]: Math.max(0, (addons[a.id] ?? 0) - 1) })}>
                      −
                    </button>
                    <span>{addons[a.id] ?? 0}</span>
                    <button type="button" aria-label={`One more: ${a.name}`} onClick={() => setAddons({ ...addons, [a.id]: Math.min(20, (addons[a.id] ?? 0) + 1) })}>
                      +
                    </button>
                  </div>
                </div>
              ) : (
                <label className="radio" key={a.id}>
                  <input type="checkbox" checked={(addons[a.id] ?? 0) > 0} onChange={(e) => setAddons({ ...addons, [a.id]: e.target.checked ? 1 : 0 })} />
                  <span className="body">
                    <span className="main">{a.name}</span>
                    {a.description && <span className="det">{a.description}</span>}
                  </span>
                  <span className="price">{inr(a.price)}</span>
                </label>
              ),
            )}
          </>
        )}

        {step === 3 && (
          <>
            <Label aside={`${events.length} event${events.length === 1 ? '' : 's'}`}>Events</Label>
            {events.map((e, i) => (
              <EventEditor
                key={e.id}
                ev={e}
                clashText={clashes.get(e.id) ? `Clashes with ${db.clients.find((c) => c.id === clashes.get(e.id)!.otherBooking?.client_id)?.name ?? 'another booking'}, ${fmtTime(clashes.get(e.id)!.other.start_time)}` : ''}
                onChange={(ne) => setEvents(events.map((x) => (x.id === e.id ? ne : x)))}
                onRemove={events.length > 1 ? () => setEvents(events.filter((x) => x.id !== e.id)) : undefined}
                index={i}
              />
            ))}
            <button className="btn dashed block" style={{ marginTop: 12 }} onClick={() => setEvents([...events, ...makeEvents(category, 1, events.length ? addDays(events[events.length - 1].date || todayStr(), 1) : '').map((x) => ({ ...x, name: category === 'Bridal' ? BRIDAL_EVENTS[events.length] ?? 'Event' : x.name }))])}>
              + Add event
            </button>
          </>
        )}

        {step === 4 && client && (
          <>
            <Label>Summary</Label>
            <div className="kv">
              <span>Client</span>
              <span>{client.name}</span>
            </div>
            {items.map((it, i) => (
              <div className="kv" key={i}>
                <span>
                  {it.name}
                  {it.qty > 1 ? ` × ${it.qty}` : ''}
                </span>
                <span>{inr(it.price * it.qty)}</span>
              </div>
            ))}
            <div className="kv">
              <span>Dates</span>
              <span>{events.length > 1 ? `${fmtDate(events[0].date, 'dm')} to ${fmtDate(events[events.length - 1].date)}` : events[0] ? `${fmtDate(events[0].date, 'day')}, ${fmtTime(events[0].start_time)}` : ''}</span>
            </div>
            <div className="kv">
              <span>Total</span>
              <span className="strong">{inr(total)}</span>
            </div>
            <Label>Advance amount</Label>
            <Chips options={['25%', '40%', '50%', 'Custom']} value={advPct} onChange={(v) => { setAdvPct(v); if (v === 'Custom') setAdvance(String(advanceAmt || '')); }} label="Advance" />
            <label className="search" style={{ marginTop: 10, borderColor: 'var(--ink)' }}>
              <span style={{ fontSize: 22, fontWeight: 600 }}>₹</span>
              <input aria-label="Advance amount" inputMode="decimal" style={{ fontSize: 22, fontWeight: 600 }} value={advPct === 'Custom' ? advance : String(advanceAmt)} onChange={(e) => { setAdvPct('Custom'); setAdvance(e.target.value); }} />
              <span style={{ fontSize: 12, color: 'var(--grey)', whiteSpace: 'nowrap' }}>Balance {inr(Math.max(0, total - (advanceAmt || 0)))}</span>
            </label>
            <Chips options={PAY_MODES} value={mode} onChange={setMode} label="Paid by" />
            <p className="sub" style={{ fontSize: 13 }}>
              No advance yet? Enter 0. The dates are held for {settings?.hold_hours ?? 48} hours, then shown as “Hold expired”.
            </p>
            <Field label="Notes (optional)">
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to remember" />
            </Field>
            <button className="tlink grey" style={{ marginTop: 10 }} disabled={busy} onClick={() => confirmBooking(true)}>
              Save as enquiry only (don’t hold the dates)
            </button>
          </>
        )}
        {err && (
          <p className="formerr" role="alert">
            {err}
          </p>
        )}
      </div>
      <div className="footer">
        {step >= 2 && (
          <div className="total">
            <span className={step === 3 && clashes.size ? 'red strong' : 'grey'} style={{ fontSize: 13 }}>
              {step === 3 && clashes.size ? `${clashes.size} clash${clashes.size > 1 ? 'es' : ''} to resolve` : step === 4 ? `Advance ${inr(advanceAmt || 0)}` : 'Total so far'}
            </span>
            <b>{inr(total)}</b>
          </div>
        )}
        <div className={'btnrow ' + (step > 1 ? 'onetwo' : '')} style={{ marginTop: 0 }}>
          {step > 1 && (
            <button className="btn outline" onClick={() => { setErr(''); setStep(step - 1); }}>
              Back
            </button>
          )}
          {step < 4 ? (
            <button className="btn" onClick={next}>
              {['Next: service', 'Next: dates', 'Next: advance'][step - 1]}
            </button>
          ) : (
            <button className="btn" disabled={busy} onClick={() => confirmBooking(false)}>
              {busy ? 'Saving…' : advanceAmt > 0 ? 'Confirm booking' : 'Hold the dates'}
            </button>
          )}
        </div>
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
          <button className="btn" onClick={() => openExternal(waLink(done.phone, done.message))}>
            <WhatsAppIcon />
            Send on WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
