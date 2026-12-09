import { useState } from 'react';
import { store } from '../lib/store';
import { addMonths, fmtDate, monthKey, monthLabel, relativeDay, todayStr } from '../lib/dates';
import { inr, live, monthSummary, paidFor, toCollect, totalToCollect } from '../lib/logic';
import { EXPENSE_CATEGORIES } from '../lib/types';
import { Chevron, Chips, Empty, Field, go, Head, Item, KV, Label, Nav, openExternal, parseAmount, Sheet, TopBar, useAction, useDB, waLink } from './kit';
import { SyncBanner } from './SyncBanner';

export function Money() {
  const db = useDB();
  const today = todayStr();
  const [ym, setYm] = useState(monthKey(today));
  const [tab, setTab] = useState<'collect' | 'received' | 'spent'>('collect');
  const [adding, setAdding] = useState(false);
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
  const tabLabel = { collect: `To collect · ${inr(totalToCollect(db))}`, received: 'Received', spent: 'Spent' } as const;
  const { run } = useAction();

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar
          left={<span className="title">Money</span>}
          right={
            <button className="linkbtn" onClick={() => setAdding(true)}>
              + Expense
            </button>
          }
        />
        <Head eyebrow={`Kept in ${month}`} title={inr(sum.kept)} sub="Received minus what you spent on products, travel and help." />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
          <button className="iconbtn" aria-label="Previous month" style={{ marginLeft: -12 }} onClick={() => setYm(addMonths(ym, -1))}>
            <Chevron dir="left" />
          </button>
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            {month} {ym.slice(0, 4)}
          </span>
          <button className="iconbtn" aria-label="Next month" style={{ marginRight: -12 }} onClick={() => setYm(addMonths(ym, 1))}>
            <Chevron />
          </button>
        </div>
        <KV k="Received" v={`+ ${inr(sum.received)}`} tone="green" />
        <KV k="Spent" v={`− ${inr(sum.spent)}`} />

        <div className="chips" style={{ marginTop: 18 }}>
          {(['collect', 'received', 'spent'] as const).map((t) => (
            <button key={t} className="chip" aria-pressed={tab === t} onClick={() => setTab(t)}>
              {tabLabel[t]}
            </button>
          ))}
        </div>

        {tab === 'collect' && (
          <>
            {collect.length === 0 && holds.length === 0 && <Empty>Nothing to collect. Everyone has paid.</Empty>}
            {collect.map(({ booking: b, due, first }) => {
              const c = clients.get(b.client_id);
              const late = first && first <= today;
              return (
                <Item
                  key={b.id}
                  name={c?.name ?? 'Client'}
                  status={first ? (late ? (first === today ? 'Due today' : 'Overdue') : `Due ${relativeDay(first, today)}`) : 'Due'}
                  tone="red"
                  line={`${inr(due)} · ${b.title || b.category}`}
                  line2={`${inr(paidFor(db, b.id))} paid so far`}
                  onClick={() => go('booking/' + b.id)}
                  links={
                    <>
                      {c?.phone && (
                        <button className="tlink" onClick={() => openExternal(waLink(c.phone, `Hi ${c.name.split(' ')[0]}, gentle reminder: the balance of ${inr(due)} for your booking is pending.${store.settings?.upi_id ? ` UPI: ${store.settings.upi_id}` : ''} Thank you!`))}>
                          Remind on WhatsApp
                        </button>
                      )}
                      <a className="tlink" href={'#/invoice/' + b.id}>
                        Invoice
                      </a>
                    </>
                  }
                />
              );
            })}
            {holds.map((b) => (
              <Item key={b.id} name={clients.get(b.client_id)?.name ?? 'Client'} status="Dates held" tone="grey" line={`${inr(b.total)} · ${b.title || b.category}`} line2="No advance yet" onClick={() => go('booking/' + b.id)} />
            ))}
          </>
        )}

        {tab === 'received' && (
          <>
            {received.length === 0 && <Empty>No payments in {month}.</Empty>}
            {received.map((p) => {
              const b = bookings.get(p.booking_id);
              return <Item key={p.id} name={clients.get(b?.client_id ?? '')?.name ?? 'Client'} status={`+ ${inr(p.amount)}`} tone="green" line={`${fmtDate(p.paid_on, 'day')} · ${p.mode}${p.note ? ' · ' + p.note : ''}`} onClick={() => b && go('booking/' + b.id)} />;
            })}
          </>
        )}

        {tab === 'spent' && (
          <>
            {spent.length === 0 && <Empty>No expenses in {month}.</Empty>}
            {spent.map((e) => (
              <Item
                key={e.id}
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
      {adding && <ExpenseSheet onClose={() => setAdding(false)} />}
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
