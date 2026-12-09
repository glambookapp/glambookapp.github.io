import { useState } from 'react';
import { store } from '../lib/store';
import { addMonths, fmtDate, monthKey, monthLabel, relativeDay, todayStr } from '../lib/dates';
import { inr, live, monthSummary, paidFor, toCollect, totalToCollect } from '../lib/logic';
import { EXPENSE_CATEGORIES } from '../lib/types';
import { Avatar, Chevron, Chips, EyeButton, Field, go, HIDDEN_AMOUNT, Icon, Item, Nav, openExternal, parseAmount, Sheet, useAction, useDB, useHideAmounts, waLink } from './kit';
import { SyncBanner } from './SyncBanner';

export function Money() {
  const db = useDB();
  const today = todayStr();
  const [ym, setYm] = useState(monthKey(today));
  const [tab, setTab] = useState<'collect' | 'received' | 'spent'>('collect');
  const [adding, setAdding] = useState(() => location.hash.includes('expense=1'));
  const [hidden, toggle] = useHideAmounts();
  const sum = monthSummary(db, ym);
  const clients = new Map(db.clients.map((c) => [c.id, c]));
  const bookings = new Map(db.bookings.map((b) => [b.id, b]));
  const collect = toCollect(db);
  const holds = live(db.bookings).filter((b) => b.status === 'held');
  const received = live(db.payments)
    .filter((p) => monthKey(p.paid_on) === ym && bookings.get(p.booking_id) && !bookings.get(p.booking_id)!.deleted_at)
    .sort((a, b) => (a.paid_on > b.paid_on ? -1 : 1));
  const spent = live(db.expenses)
    .filter((e) => monthKey(e.spent_on) === ym)
    .sort((a, b) => (a.spent_on > b.spent_on ? -1 : 1));
  const { month } = monthLabel(ym);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
  const kept = months.map((m) => Math.max(0, monthSummary(db, m).kept));
  const maxKept = Math.max(1, ...kept);
  const money = (n: number) => (hidden ? HIDDEN_AMOUNT : inr(n));
  const { run } = useAction();

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <div className="topbar">
          <h1 className="h1">Money</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button className="iconbtn flat" style={{ width: 32 }} aria-label="Previous month" onClick={() => setYm(addMonths(ym, -1))}>
              <Chevron dir="left" />
            </button>
            <span style={{ fontSize: 13, fontWeight: 600, minWidth: 74, textAlign: 'center' }}>
              {month.slice(0, 3)} {ym.slice(0, 4)}
            </span>
            <button className="iconbtn flat" style={{ width: 32 }} aria-label="Next month" onClick={() => setYm(addMonths(ym, 1))}>
              <Chevron />
            </button>
          </div>
        </div>

        <div className="profit">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 12.5, opacity: 0.75 }}>Profit in {month}</div>
              <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>{money(sum.kept)}</div>
            </div>
            <EyeButton hidden={hidden} onToggle={toggle} />
          </div>
          <div className="bars" aria-hidden="true">
            {kept.map((k, i) => (
              <span key={months[i]} className={i === 5 ? 'on' : ''} style={{ height: `${Math.max(8, (k / maxKept) * 100)}%` }} />
            ))}
          </div>
          <div className="barlabels" aria-hidden="true">
            {months.map((m) => (
              <span key={m}>{monthLabel(m).month.slice(0, 3)}</span>
            ))}
          </div>
        </div>

        <div className="mtiles">
          <div className="mtile">
            <i style={{ background: 'var(--green-bg)' }}>
              <Icon name="wallet" size={17} color="var(--green)" />
            </i>
            <span>Received</span>
            <b className="green">{money(sum.received)}</b>
          </div>
          <div className="mtile">
            <i style={{ background: 'var(--orange-bg)' }}>
              <Icon name="clock" size={17} color="var(--orange)" />
            </i>
            <span>To collect</span>
            <b style={{ color: 'var(--orange)' }}>{money(totalToCollect(db))}</b>
          </div>
          <div className="mtile">
            <i style={{ background: 'var(--blue-bg)' }}>
              <Icon name="receipt" size={17} color="var(--blue)" />
            </i>
            <span>Spent</span>
            <b style={{ color: 'var(--blue)' }}>{money(sum.spent)}</b>
          </div>
        </div>

        <div className="seg" style={{ marginTop: 16 }} role="group" aria-label="Show">
          {(
            [
              ['collect', 'To collect'],
              ['received', 'Received'],
              ['spent', 'Spent'],
            ] as const
          ).map(([t, l]) => (
            <button key={t} style={{ flex: 1, padding: '8px 0', fontSize: 13 }} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {l}
            </button>
          ))}
        </div>
        <div style={{ height: 12 }} />

        {tab === 'collect' && (
          <>
            {collect.length === 0 && holds.length === 0 && <p className="empty">Nothing to collect. Everyone has paid.</p>}
            {collect.map(({ booking: b, due, first }) => {
              const c = clients.get(b.client_id);
              const late = first && first <= today;
              const paid = paidFor(db, b.id);
              return (
                <div key={b.id} className="card" style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer' }} onClick={() => go('booking/' + b.id)}>
                    <Avatar name={c?.name ?? '?'} size={42} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ fontSize: 14.5, fontWeight: 600 }}>{c?.name ?? 'Client'}</span>
                        <span style={{ fontSize: 15, fontWeight: 700 }}>{inr(due)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--grey)' }}>
                        <span>
                          {inr(paid)} of {inr(b.total)} paid
                        </span>
                        <span style={{ color: 'var(--orange)', fontWeight: 600 }}>{first ? (late ? (first === today ? 'Due today' : 'Overdue') : `Due ${relativeDay(first, today)}`) : 'Due'}</span>
                      </div>
                      <div className="meterbar">
                        <i style={{ width: `${b.total > 0 ? Math.min(100, (paid / b.total) * 100) : 0}%` }} />
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    {c?.phone && (
                      <button className="pillbtn green" style={{ flex: 1, justifyContent: 'center' }} onClick={() => openExternal(waLink(c.phone, `Hi ${c.name.split(' ')[0]}, gentle reminder: the balance of ${inr(due)} for your booking is pending.${store.settings?.upi_id ? ` UPI: ${store.settings.upi_id}` : ''} Thank you!`))}>
                        <Icon name="chat" size={15} />
                        Remind
                      </button>
                    )}
                    <a className="pillbtn pink" style={{ flex: 1, justifyContent: 'center' }} href={'#/invoice/' + b.id}>
                      <Icon name="invoice" size={15} />
                      Invoice
                    </a>
                    <a className="pillbtn plain" style={{ flex: 1, justifyContent: 'center' }} href={'#/booking/' + b.id}>
                      Mark paid
                    </a>
                  </div>
                </div>
              );
            })}
            {holds.map((b) => (
              <Item key={b.id} avatar={clients.get(b.client_id)?.name ?? '?'} name={clients.get(b.client_id)?.name ?? 'Client'} status="Dates held" tone="grey" line={`${inr(b.total)} · ${b.title || b.category} · no advance yet`} onClick={() => go('booking/' + b.id)} />
            ))}
          </>
        )}

        {tab === 'received' && (
          <>
            {received.length === 0 && <p className="empty">No payments in {month}.</p>}
            {received.map((p) => {
              const b = bookings.get(p.booking_id);
              const name = clients.get(b?.client_id ?? '')?.name ?? 'Client';
              return <Item key={p.id} avatar={name} name={name} status={`+ ${inr(p.amount)}`} tone="green" line={`${fmtDate(p.paid_on, 'day')} · ${p.mode}${p.note ? ' · ' + p.note : ''}`} onClick={() => b && go('booking/' + b.id)} />;
            })}
          </>
        )}

        {tab === 'spent' && (
          <>
            <button className="btn dashed block" style={{ marginBottom: 10 }} onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} stroke={2.6} /> Add expense
            </button>
            {spent.length === 0 && <p className="empty">No expenses in {month}.</p>}
            {spent.map((e) => (
              <Item
                key={e.id}
                lead={
                  <span className="timebox" style={{ background: 'var(--blue-bg)', padding: '9px 0' }}>
                    <Icon name="receipt" size={18} color="var(--blue)" />
                  </span>
                }
                name={e.category}
                status={`− ${inr(e.amount)}`}
                tone="grey"
                line={`${fmtDate(e.spent_on, 'day')}${e.note ? ' · ' + e.note : ''}`}
                links={
                  <button className="tlink grey" onClick={() => confirm(`Remove this ${inr(e.amount)} expense?`) && run(() => store.remove('expenses', e.id), 'Expense removed')}>
                    Remove
                  </button>
                }
              />
            ))}
          </>
        )}
      </div>
      <Nav active="money" />
      {adding && (
        <ExpenseSheet
          onClose={() => {
            setAdding(false);
            if (location.hash.includes('expense=1')) history.replaceState(null, '', location.pathname + '#/money');
          }}
        />
      )}
    </div>
  );
}

function ExpenseSheet({ onClose }: { onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Products');
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  return (
    <Sheet
      title="Add expense"
      onClose={onClose}
      footer={
        <button
          className="btn block"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const amt = parseAmount(amount);
              if (!(amt > 0)) throw new Error('Enter an amount more than ₹0.');
              await store.save('expenses', { amount: amt, category, spent_on: date, note });
              onClose();
            }, 'Expense saved')
          }
        >
          Save expense
        </button>
      }
    >
      <Field label="Amount (₹)">
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
      </Field>
      <div className="field">
        <span>What for</span>
      </div>
      <Chips options={EXPENSE_CATEGORIES} value={category} onChange={setCategory} />
      <div className="grid2">
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
        </Field>
      </div>
    </Sheet>
  );
}
