import { useEffect, useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { store } from '../lib/store';
import { fmtDate, fmtTime, todayStr } from '../lib/dates';
import { balanceFor, eventsFor, inr, paidFor, paymentsFor } from '../lib/logic';
import { BackLink, Empty, fmtPhone, openExternal, TopBar, useAction, useDB, waLink, WhatsAppIcon } from './kit';

export function upiLink(upi: string, name: string, amount: number, note: string): string {
  const p = new URLSearchParams({ pa: upi.trim(), pn: name.slice(0, 50), am: amount.toFixed(2), cu: 'INR', tn: note.slice(0, 50) });
  return `upi://pay?${p.toString()}`;
}

function QR({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return (
    <div className="qr">
      <svg role="img" aria-label="UPI QR code" viewBox={`0 0 ${svg.n} ${svg.n}`} shapeRendering="crispEdges">
        <path fill="#121212" d={svg.d} />
      </svg>
    </div>
  );
}

export function Invoice({ id }: { id: string }) {
  const db = useDB();
  const b = db.bookings.find((x) => x.id === id);
  const s = store.settings;
  const { run } = useAction();

  // Give the booking an invoice number the first time its invoice is opened.
  useEffect(() => {
    if (!b || b.invoice_no || !s || b.status === 'cancelled' || b.status === 'enquiry') return;
    const n = s.next_invoice_no || 1;
    run(() =>
      store.saveMany([
        { table: 'bookings', row: { id: b.id, invoice_no: n } },
        { table: 'settings', row: { id: s.id, next_invoice_no: n + 1 } },
      ]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b?.id, b?.invoice_no, s?.id]);

  if (!b || b.deleted_at)
    return (
      <div className="app">
        <div className="scroll">
          <TopBar left={<BackLink label="Back" />} />
          <Empty>Booking not found.</Empty>
        </div>
      </div>
    );

  const c = db.clients.find((x) => x.id === b.client_id);
  const evs = eventsFor(db, b.id);
  const pays = paymentsFor(db, b.id);
  const paid = paidFor(db, b.id);
  const due = balanceFor(db, b);
  const today = todayStr();
  const first = evs[0];
  const pct = b.total > 0 ? Math.min(100, Math.round((paid / b.total) * 100)) : 0;
  const invNo = b.invoice_no ? String(b.invoice_no).padStart(3, '0') : '…';
  const tag = due <= 0 ? { t: 'PAID', cls: 'green' } : first && first.date <= today ? { t: first.date === today ? 'DUE TODAY' : 'OVERDUE', cls: 'red' } : { t: 'BALANCE DUE', cls: 'red' };
  const upi = s?.upi_id?.trim();
  const shareText = `${s?.business_name ?? ''}\nInvoice ${invNo} for ${c?.name ?? ''}\n\n${b.items.map((it) => `${it.name}${it.qty > 1 ? ' × ' + it.qty : ''}: ${inr(it.price * it.qty)}`).join('\n')}\nTotal: ${inr(b.total)}\nPaid: ${inr(paid)}\n${due > 0 ? `Balance due: ${inr(due)}` : 'Fully paid. Thank you!'}${due > 0 && upi ? `\n\nPay by UPI: ${upi}` : ''}`;

  return (
    <div className="app">
      <div className="scroll paper">
        <TopBar left={<BackLink label="Booking" />} right={<a className="linkbtn" href={'#/settings'}>Business details</a>} />
        <div className="inv">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 600, letterSpacing: -0.4, lineHeight: 1.1 }}>{s?.business_name || 'Your studio name'}</div>
              <div style={{ fontSize: 12, color: 'var(--grey)', marginTop: 2 }}>{[s?.tagline, s?.city].filter(Boolean).join(' · ')}</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--grey)' }}>Invoice {invNo}</span>
              <span className={'tag ' + tag.cls}>{tag.t}</span>
            </div>
          </div>
          <div className="meta">
            <div>
              <span className="k">BILLED TO</span>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{c?.name}</span>
              <span style={{ fontSize: 12, color: 'var(--grey)' }}>{fmtPhone(c?.phone ?? '')}</span>
            </div>
            <div>
              <span className="k">{evs.length > 1 ? 'EVENTS' : 'EVENT'}</span>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{b.title || b.category}</span>
              <span style={{ fontSize: 12, color: 'var(--grey)' }}>{first ? (evs.length > 1 ? `${fmtDate(first.date, 'dm')} to ${fmtDate(evs[evs.length - 1].date)}` : `${fmtDate(first.date)} · ${fmtTime(first.start_time)}`) : ''}</span>
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            {b.items.map((it, i) => (
              <div className="line-item" key={i}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>
                    {it.name}
                    {it.qty > 1 ? ` × ${it.qty}` : ''}
                  </div>
                  {it.detail && <div style={{ fontSize: 12, color: 'var(--grey)' }}>{it.detail}</div>}
                </div>
                <span style={{ fontSize: 14, fontWeight: 500 }}>{inr(it.price * it.qty)}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 6, paddingTop: 10, borderTop: '1px solid var(--ink)', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: 'var(--grey)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Total</span>
              <span style={{ color: 'var(--ink)' }}>{inr(b.total)}</span>
            </div>
            {pays.map((p) => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  {p.note || 'Payment'} · {p.mode}, {fmtDate(p.paid_on, 'dm')}
                </span>
                <span className="green">− {inr(p.amount)}</span>
              </div>
            ))}
          </div>
          <div className="due">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1.4 }}>{due > 0 ? 'BALANCE DUE' : 'PAID IN FULL'}</span>
              <b className={due > 0 ? 'red' : 'green'}>{inr(due)}</b>
            </div>
            <div className="meter">
              <i style={{ width: pct + '%' }} />
            </div>
            <span style={{ fontSize: 12, color: 'var(--grey)' }}>{due > 0 ? `${pct}% paid · please clear the balance before the event` : 'Thank you!'}</span>
          </div>
          {due > 0 && upi && (
            <div style={{ marginTop: 14, display: 'flex', gap: 14, alignItems: 'center' }}>
              <QR text={upiLink(upi, s?.business_name ?? '', due, `Invoice ${invNo}`)} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: 14, fontWeight: 600 }}>Scan &amp; pay {inr(due)}</span>
                <span style={{ fontSize: 12, color: 'var(--grey)' }}>GPay, PhonePe, Paytm or any UPI app</span>
                <span style={{ fontSize: 12 }}>UPI: {upi}</span>
              </div>
            </div>
          )}
          {due > 0 && !upi && (
            <p className="noprint" style={{ marginTop: 14, fontSize: 12, color: 'var(--grey)' }}>
              Add your UPI ID in <a className="tlink" href="#/settings">Settings</a> to show a payment QR code here.
            </p>
          )}
          {(s?.phone || s?.instagram) && (
            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px dashed #d6d6d6', display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--grey)' }}>
              <span>{s?.phone ? fmtPhone(s.phone) : ''}</span>
              <span>{s?.instagram ? '@' + s.instagram.replace(/^@/, '') : ''}</span>
            </div>
          )}
        </div>
      </div>
      <div className="footer">
        <div className="btnrow onetwo" style={{ marginTop: 0 }}>
          <button className="btn outline" onClick={() => window.print()}>
            PDF / Print
          </button>
          <button className="btn" onClick={() => openExternal(waLink(c?.phone ?? '', shareText))}>
            <WhatsAppIcon />
            Send on WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
