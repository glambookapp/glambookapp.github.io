import { useMemo, useState } from 'react';
import { store } from '../lib/store';
import { fmtDate, fmtTime, leaveBy, todayStr } from '../lib/dates';
import { bookingStatus, balanceFor, eventsFor, findClashes, holdExpired, inr, itemsTotal, paidFor, paymentsFor } from '../lib/logic';
import { PAY_MODES, type Booking, type LineItem, type Payment } from '../lib/types';
import { BackLink, CheckIcon, Chips, Empty, Field, go, Head, Item, KV, Label, openExternal, parseAmount, Sheet, TopBar, useAction, useDB, waLink, WhatsAppIcon } from './kit';
import { EventEditor, makeEvents, type DraftEvent } from './NewBooking';
import { SyncBanner } from './SyncBanner';

export function BookingDetail({ id }: { id: string }) {
  const db = useDB();
  const b = db.bookings.find((x) => x.id === id);
  const [sheet, setSheet] = useState<null | { kind: 'event'; ev: DraftEvent; isNew: boolean } | { kind: 'pay' } | { kind: 'items' } | { kind: 'notes' }>(null);
  const { busy, run } = useAction();
  const today = todayStr();
  const evs = b ? eventsFor(db, b.id) : [];
  const clashes = useMemo(() => (b ? findClashes(db, evs) : new Map()), [db, b, evs]);

  if (!b || b.deleted_at)
    return (
      <div className="app">
        <div className="scroll">
          <TopBar left={<BackLink label="Back" />} />
          <Empty>This booking was deleted or isn’t on this phone yet.</Empty>
        </div>
      </div>
    );

  const c = db.clients.find((x) => x.id === b.client_id);
  const first = c?.name.split(' ')[0] ?? 'there';
  const pays = paymentsFor(db, b.id);
  const paid = paidFor(db, b.id);
  const due = balanceFor(db, b);
  const st = bookingStatus(db, b, today);
  const biz = store.settings?.business_name || 'us';
  const when = evs.length === 0 ? '' : evs.length === 1 ? `${fmtDate(evs[0].date, 'day')} at ${fmtTime(evs[0].start_time)}` : `${fmtDate(evs[0].date, 'dm')} to ${fmtDate(evs[evs.length - 1].date, 'dm')}`;
  const next = evs.find((e) => e.date >= today);

  const setStatus = (status: Booking['status'], extra: Partial<Booking> = {}, msg = 'Updated') => run(() => store.save('bookings', { id: b.id, status, ...extra }), msg);

  const stages: [string, string, boolean][] = [
    ['Enquiry', fmtDate(b.created_at.slice(0, 10), 'dm'), true],
    ['Dates held', b.status === 'enquiry' ? 'Not yet' : b.status === 'held' ? (holdExpired(b) ? 'Hold expired' : `Until ${b.hold_until ? new Date(b.hold_until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`) : 'Yes', b.status !== 'enquiry'],
    ['Advance received', paid > 0 ? `${inr(paid)} so far` : 'Waiting', paid > 0],
    ['Fully paid', due > 0 ? `${inr(due)} left` : 'Yes', paid > 0 && due <= 0],
    ['Done', b.status === 'completed' ? 'Completed' : evs.length ? `After ${fmtDate(evs[evs.length - 1].date, 'dm')}` : '', b.status === 'completed'],
  ];

  const msgs: [string, string][] = [];
  if (b.status === 'confirmed' || b.status === 'completed') msgs.push(['Confirmation', `Hi ${first}, your booking with ${biz} is confirmed for ${when}. Paid so far ${inr(paid)}${due > 0 ? `, balance ${inr(due)}` : ''}. Thank you!`]);
  if (next) msgs.push(['Reminder', `Hi ${first}, a reminder about your ${next.name.toLowerCase()} on ${fmtDate(next.date, 'day')} at ${fmtTime(next.start_time)}${next.venue ? `, ${next.venue}` : ''}. Please have clean, moisturised skin and no makeup on. See you!`]);
  if (due > 0 && (b.status === 'confirmed' || b.status === 'completed')) msgs.push(['Payment', `Hi ${first}, gentle reminder: the balance of ${inr(due)} for your booking is pending. ${store.settings?.upi_id ? `You can pay by UPI to ${store.settings.upi_id}.` : ''} Thank you!`]);
  if (b.status === 'held') msgs.push(['Ask for advance', `Hi ${first}, I’m holding ${when} for you. Please send the advance to confirm the booking.`]);

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar left={<BackLink label="Back" />} right={b.status !== 'enquiry' && b.status !== 'cancelled' ? <a className="linkbtn" href={'#/invoice/' + b.id}>Invoice</a> : undefined} />
        <Head eyebrow={<span className={st.tone}>{`${b.category} · ${st.text}`}</span>} title={c?.name ?? 'Client'} sub={`${b.title || b.category} · ${inr(b.total)}`} />
        {c && (
          <div className="btnrow two">
            <a className="btn outline" href={'#/client/' + c.id}>
              Client profile
            </a>
            <button className="btn outline" disabled={!c.phone} onClick={() => openExternal(waLink(c.phone, `Hi ${first}, `))}>
              WhatsApp
            </button>
          </div>
        )}
        {c?.allergy && (
          <div className="note">
            <span className="bar" />
            <span>
              <span className="k">ALLERGY</span>
              <br />
              <span style={{ fontSize: 14 }}>{c.allergy}</span>
            </span>
          </div>
        )}

        <Label aside={b.status !== 'cancelled' ? <button className="tlink" onClick={() => setSheet({ kind: 'event', ev: { ...makeEvents(b.category, 1, evs.length ? evs[evs.length - 1].date : today)[0], start_time: '' }, isNew: true })}>+ Event</button> : undefined}>Events</Label>
        {evs.length === 0 && <Empty>No events yet.</Empty>}
        {evs.map((e) => {
          const clash = clashes.get(e.id);
          const lb = leaveBy(e.date, e.start_time, e.travel_min);
          return (
            <Item
              key={e.id}
              name={e.name}
              status={b.status === 'cancelled' ? '' : clash ? 'Clash' : e.date < today ? 'Done' : 'Available'}
              tone={clash ? 'red' : e.date < today ? 'grey' : 'green'}
              line={`${fmtDate(e.date, 'day')} · ${fmtTime(e.start_time)}`}
              line2={[e.venue, e.travel_min ? `leave by ${fmtTime(lb.time)}` : ''].filter(Boolean).join(' · ')}
              links={clash ? <span className="line2 red">Clashes with {db.clients.find((x) => x.id === clash.otherBooking?.client_id)?.name ?? 'another booking'} at {fmtTime(clash.other.start_time)}</span> : undefined}
              onClick={b.status === 'cancelled' ? undefined : () => setSheet({ kind: 'event', ev: { id: e.id, name: e.name, date: e.date, start_time: e.start_time, duration_min: e.duration_min, travel_min: e.travel_min, venue: e.venue }, isNew: false })}
            />
          );
        })}

        <Label aside={<button className="tlink" onClick={() => setSheet({ kind: 'items' })}>Edit</button>}>Services</Label>
        {b.items.map((it, i) => (
          <KV key={i} k={`${it.name}${it.qty > 1 ? ` × ${it.qty}` : ''}`} v={inr(it.price * it.qty)} />
        ))}
        <KV k="Total" v={inr(b.total)} strong />

        <Label aside={b.status !== 'cancelled' && b.status !== 'enquiry' ? <button className="tlink" onClick={() => setSheet({ kind: 'pay' })}>+ Payment</button> : undefined}>Payments</Label>
        {pays.length === 0 && <Empty>No payments yet.</Empty>}
        {pays.map((p) => (
          <PaymentRow key={p.id} p={p} />
        ))}
        {pays.length > 0 && <KV k="Balance" v={inr(due)} tone={due > 0 ? 'red' : 'green'} strong />}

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

        <div className="btnrow">
          {b.status === 'enquiry' && (
            <button className="btn" disabled={busy} onClick={() => setStatus('held', { hold_until: new Date(Date.now() + (store.settings?.hold_hours ?? 48) * 3600_000).toISOString() }, 'Dates held')}>
              Hold the dates
            </button>
          )}
          {b.status === 'held' && (
            <>
              <button className="btn" onClick={() => setSheet({ kind: 'pay' })}>
                Record advance &amp; confirm
              </button>
              <button className="btn outline" disabled={busy} onClick={() => setStatus('held', { hold_until: new Date(Math.max(Date.now(), b.hold_until ? new Date(b.hold_until).getTime() : 0) + 24 * 3600_000).toISOString() }, 'Hold extended by 24 hours')}>
                Extend hold by 1 day
              </button>
            </>
          )}
          {b.status === 'confirmed' && evs.length > 0 && evs[evs.length - 1].date <= today && (
            <button className="btn" disabled={busy} onClick={() => setStatus('completed', {}, 'Marked as completed')}>
              Mark as completed
            </button>
          )}
          {b.status === 'cancelled' && (
            <button className="btn" disabled={busy} onClick={() => setStatus(paid > 0 ? 'confirmed' : 'held', { hold_until: paid > 0 ? null : new Date(Date.now() + 24 * 3600_000).toISOString() }, 'Booking restored')}>
              Restore booking
            </button>
          )}
        </div>

        {msgs.length > 0 && c?.phone && b.status !== 'cancelled' && (
          <>
            <Label>Send on WhatsApp</Label>
            {msgs.map(([k, text]) => (
              <button key={k} className="item" style={{ cursor: 'pointer' }} onClick={() => openExternal(waLink(c.phone, text))}>
                <span className="bar green" />
                <span className="body">
                  <span className="row1">
                    <span className="name">{k}</span>
                    <span className="status green" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                      <WhatsAppIcon />
                    </span>
                  </span>
                  <span className="line2">{text}</span>
                </span>
              </button>
            ))}
          </>
        )}

        <Label aside={<button className="tlink" onClick={() => setSheet({ kind: 'notes' })}>Edit</button>}>Notes</Label>
        <p style={{ marginTop: 10, fontSize: 14, whiteSpace: 'pre-wrap', color: b.notes ? undefined : 'var(--grey)' }}>{b.notes || 'No notes.'}</p>

        {b.status !== 'cancelled' && (
          <div className="btnrow" style={{ marginTop: 30 }}>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() => {
                if (confirm(`Cancel ${c?.name ?? 'this'} booking? Its dates will be freed. Payments stay on record.`)) setStatus('cancelled', {}, 'Booking cancelled');
              }}
            >
              Cancel booking
            </button>
          </div>
        )}
      </div>

      {sheet?.kind === 'event' && <EventSheet booking={b} ev={sheet.ev} isNew={sheet.isNew} onClose={() => setSheet(null)} canRemove={evs.length > 1} />}
      {sheet?.kind === 'pay' && <PaymentSheet booking={b} due={due} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'items' && <ItemsSheet booking={b} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'notes' && <NotesSheet booking={b} onClose={() => setSheet(null)} />}
    </div>
  );
}

function PaymentRow({ p }: { p: Payment }) {
  const { run } = useAction();
  return (
    <div className="kv">
      <span>
        {fmtDate(p.paid_on, 'dm')} · {p.mode}
        {p.note ? ` · ${p.note}` : ''}{' '}
        <button className="tlink grey" style={{ minHeight: 0, padding: 0, marginLeft: 6 }} onClick={() => confirm(`Remove this ${inr(p.amount)} payment?`) && run(() => store.remove('payments', p.id), 'Payment removed')}>
          Remove
        </button>
      </span>
      <span className="green">{inr(p.amount)}</span>
    </div>
  );
}

function EventSheet({ booking, ev, isNew, onClose, canRemove }: { booking: Booking; ev: DraftEvent; isNew: boolean; onClose: () => void; canRemove: boolean }) {
  const db = useDB();
  const [e, setE] = useState(ev);
  const { busy, run } = useAction();
  const clash = findClashes(db, [{ ...e, booking_id: booking.id }]).get(e.id);
  const clashText = clash ? `Clashes with ${db.clients.find((x) => x.id === clash.otherBooking?.client_id)?.name ?? 'another booking'}, ${fmtTime(clash.other.start_time)}` : '';
  return (
    <Sheet
      title={isNew ? 'Add event' : 'Edit event'}
      onClose={onClose}
      footer={
        <>
          <button className="btn block" disabled={busy} onClick={() => run(async () => { await store.save('events', { ...e, booking_id: booking.id }); onClose(); }, 'Event saved')}>
            Save event
          </button>
          {!isNew && canRemove && (
            <button className="btn danger block" disabled={busy} onClick={() => confirm(`Remove ${e.name}?`) && run(async () => { await store.remove('events', e.id); onClose(); }, 'Event removed')}>
              Remove event
            </button>
          )}
        </>
      }
    >
      <EventEditor ev={e} onChange={setE} clashText={clashText} index={0} />
    </Sheet>
  );
}

function PaymentSheet({ booking, due, onClose }: { booking: Booking; due: number; onClose: () => void }) {
  const isAdvance = booking.status === 'held';
  const [amount, setAmount] = useState(String(isAdvance ? Math.round((booking.total * (store.settings?.advance_pct ?? 40)) / 100 / 100) * 100 || '' : due || ''));
  const [mode, setMode] = useState('UPI');
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState(isAdvance ? 'Advance' : due > 0 ? 'Balance' : '');
  const { busy, run } = useAction();
  const save = () =>
    run(async () => {
      const amt = parseAmount(amount);
      if (!(amt > 0)) throw new Error('Enter an amount more than ₹0.');
      if (amt > due + 0.001 && !confirm(`${inr(amt)} is more than the ${inr(due)} left. Save anyway?`)) return;
      const changes: any[] = [{ table: 'payments', row: { booking_id: booking.id, amount: amt, mode, paid_on: date, note } }];
      if (booking.status === 'held' || booking.status === 'enquiry') changes.push({ table: 'bookings', row: { id: booking.id, status: 'confirmed', hold_until: null } });
      await store.saveMany(changes);
      onClose();
    }, isAdvance ? 'Advance recorded. Booking confirmed.' : 'Payment recorded');
  return (
    <Sheet
      title={isAdvance ? 'Record advance' : 'Record payment'}
      onClose={onClose}
      footer={
        <button className="btn block" disabled={busy} onClick={save}>
          Save {inr(parseAmount(amount) || 0)}
        </button>
      }
    >
      <Field label="Amount (₹)" hint={due > 0 ? `${inr(due)} left to pay` : undefined}>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
      </Field>
      <div className="field">
        <span>Paid by</span>
      </div>
      <Chips options={PAY_MODES} value={mode} onChange={setMode} />
      <div className="grid2">
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

function ItemsSheet({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [items, setItems] = useState<(LineItem & { priceText: string })[]>(booking.items.map((it) => ({ ...it, priceText: String(it.price) })));
  const { busy, run } = useAction();
  const clean = items.map((it) => ({ name: it.name.trim(), detail: it.detail ?? '', price: parseAmount(it.priceText), qty: Math.max(1, Math.round(it.qty || 1)) }));
  const total = itemsTotal(clean.filter((it) => it.price >= 0));
  const save = () =>
    run(async () => {
      if (clean.some((it) => !it.name)) throw new Error('Each service needs a name.');
      if (clean.some((it) => !(it.price >= 0))) throw new Error('Check the prices.');
      await store.save('bookings', { id: booking.id, items: clean, total });
      onClose();
    }, 'Services updated');
  return (
    <Sheet
      title="Services & prices"
      onClose={onClose}
      footer={
        <button className="btn block" disabled={busy} onClick={save}>
          Save · total {inr(total)}
        </button>
      }
    >
      {items.map((it, i) => (
        <div key={i} style={{ borderBottom: '1px solid var(--line2)', paddingBottom: 12 }}>
          <Field label={`Service ${i + 1}`}>
            <input value={it.name} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          </Field>
          <div className="grid2">
            <Field label="Price (₹)">
              <input inputMode="decimal" value={it.priceText} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, priceText: e.target.value } : x)))} />
            </Field>
            <Field label="Qty">
              <input inputMode="numeric" value={String(it.qty)} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value.replace(/\D/g, '')) || 1 } : x)))} />
            </Field>
          </div>
          {items.length > 1 && (
            <button className="tlink grey" onClick={() => setItems(items.filter((_, j) => j !== i))}>
              Remove
            </button>
          )}
        </div>
      ))}
      <button className="btn dashed block" style={{ marginTop: 14 }} onClick={() => setItems([...items, { name: '', price: 0, qty: 1, priceText: '' }])}>
        + Add service
      </button>
    </Sheet>
  );
}

function NotesSheet({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [notes, setNotes] = useState(booking.notes);
  const { busy, run } = useAction();
  return (
    <Sheet
      title="Notes"
      onClose={onClose}
      footer={
        <button className="btn block" disabled={busy} onClick={() => run(async () => { await store.save('bookings', { id: booking.id, notes }); onClose(); }, 'Saved')}>
          Save notes
        </button>
      }
    >
      <Field label="Notes">
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 160 }} autoFocus />
      </Field>
    </Sheet>
  );
}
