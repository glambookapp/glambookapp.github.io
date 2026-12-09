import { store } from '../lib/store';
import { fmtDate, fmtTime, leaveBy, monthKey, monthLabel, todayStr, addDays, relativeDay, toDayNumber } from '../lib/dates';
import { bookingStatus, eventsOn, holdExpired, inr, live, monthSummary, toCollect, totalToCollect } from '../lib/logic';
import { lastBackupDate } from '../lib/backup';
import { go, GearIcon, Head, Item, KV, Label, Nav, TopBar, useDB, Empty } from './kit';
import { SyncBanner } from './SyncBanner';

export function Today() {
  const db = useDB();
  const s = store.settings;
  const today = todayStr();
  const evs = eventsOn(db, today);
  const tomorrow = eventsOn(db, addDays(today, 1));
  const clients = new Map(db.clients.map((c) => [c.id, c]));
  const bookings = new Map(db.bookings.map((b) => [b.id, b]));
  const sum = monthSummary(db, monthKey(today));
  const expiredHolds = live(db.bookings).filter((b) => holdExpired(b));
  const overdue = toCollect(db).filter((x) => x.first && x.first < today);
  const lastBackup = lastBackupDate();
  const needBackup = store.remote === null && (!lastBackup || toDayNumber(today) - toDayNumber(lastBackup.slice(0, 10)) > 7);

  const first = evs[0];
  const sub = first
    ? (() => {
        const lb = leaveBy(first.date, first.start_time, first.travel_min);
        return `First one at ${fmtTime(first.start_time)}.${first.travel_min ? ` Leave by ${fmtTime(lb.time)}${lb.date !== first.date ? ' the night before' : ''}.` : ''}`;
      })()
    : tomorrow.length
      ? `Nothing today. ${tomorrow.length} tomorrow, first at ${fmtTime(tomorrow[0].start_time)}.`
      : 'Nothing booked today.';

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar
          left={<span className="title">{s?.business_name || 'My studio'}</span>}
          right={
            <button className="iconbtn" aria-label="Settings" onClick={() => go('settings')} style={{ marginRight: -10 }}>
              <GearIcon />
              {(expiredHolds.length > 0 || needBackup) && <span className="dot" />}
            </button>
          }
        />
        <Head eyebrow={`Today · ${fmtDate(today, 'day')}`} title={evs.length === 0 ? 'A free day' : `${evs.length} appointment${evs.length > 1 ? 's' : ''} today`} sub={sub} />
        <div className="btnrow three">
          <a className="btn" href="#/new">
            + New booking
          </a>
          <a className="btn outline" href="#/clients/new">
            + Client
          </a>
          <a className="btn outline" href="#/money">
            Money
          </a>
        </div>

        <Label>Schedule</Label>
        {evs.length === 0 && <Empty>No appointments today.</Empty>}
        {evs.map((e) => {
          const b = bookings.get(e.booking_id);
          const c = b && clients.get(b.client_id);
          const st = b ? bookingStatus(db, b, today) : { text: '', tone: 'grey' as const };
          const lb = leaveBy(e.date, e.start_time, e.travel_min);
          return (
            <Item
              key={e.id}
              name={c?.name ?? 'Client'}
              status={st.text}
              tone={st.tone}
              line={`${fmtTime(e.start_time)} · ${e.name}${b?.title && b.title !== e.name ? ', ' + b.title : ''}`}
              line2={[e.venue, e.travel_min ? `leave by ${fmtTime(lb.time)}` : ''].filter(Boolean).join(' · ')}
              onClick={() => b && go('booking/' + b.id)}
            />
          );
        })}

        {(expiredHolds.length > 0 || overdue.length > 0) && <Label>Needs attention</Label>}
        {expiredHolds.map((b) => (
          <Item key={b.id} name={clients.get(b.client_id)?.name ?? 'Client'} status="Hold expired" tone="red" line={`${b.title || b.category} · no advance yet`} line2="Confirm with an advance, or cancel to free the dates" onClick={() => go('booking/' + b.id)} />
        ))}
        {overdue.map(({ booking: b, due, first: f }) => (
          <Item key={b.id} name={clients.get(b.client_id)?.name ?? 'Client'} status={`${inr(due)} due`} tone="red" line={`${b.title || b.category} · ${f ? relativeDay(f, today) : ''}`} onClick={() => go('booking/' + b.id)} />
        ))}

        <Label>{monthLabel(monthKey(today)).month} so far</Label>
        <KV k="Received" v={inr(sum.received)} tone="green" strong />
        <KV k="To collect" v={inr(totalToCollect(db))} tone="red" strong />
        {needBackup && (
          <p className="sub" style={{ marginTop: 14 }}>
            Sample mode keeps data on this phone only.{' '}
            <a className="tlink" href="#/settings">
              Back up now
            </a>
          </p>
        )}
      </div>
      <Nav active="today" />
    </div>
  );
}
