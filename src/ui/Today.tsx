import { store } from '../lib/store';
import { addDays, fmtDate, fmtTime, leaveBy, monthKey, todayStr, toDayNumber, relativeDay } from '../lib/dates';
import { bookingStatus, eventsOn, holdExpired, inr, live, monthSummary, toCollect, totalToCollect } from '../lib/logic';
import { exportBackup, lastBackupDate } from '../lib/backup';
import { Avatar, ContactButtons, EyeButton, go, HIDDEN_AMOUNT, Icon, Item, Nav, useAction, useDB, useHideAmounts } from './kit';
import { SyncBanner } from './SyncBanner';

const TILES: [string, string, string, string, string][] = [
  // icon, label, colour, background, link
  ['calplus', 'New booking', 'var(--brand)', 'var(--brand-bg)', '#/new'],
  ['userplus', 'Add client', 'var(--purple)', 'var(--purple-bg)', '#/clients/new'],
  ['wallet', 'Get payment', 'var(--green)', 'var(--green-bg)', '#/money'],
  ['chat', 'Send reminder', 'var(--orange)', 'var(--orange-bg)', '#/money'],
  ['cal', 'Calendar', 'var(--brand)', 'var(--brand-bg)', '#/diary'],
  ['receipt', 'Add expense', 'var(--yellow)', 'var(--yellow-bg)', '#/money?expense=1'],
  ['users', 'Clients', 'var(--blue)', 'var(--blue-bg)', '#/clients'],
  ['cloud', 'Backup', 'var(--blue)', 'var(--blue-bg)', 'backup'],
];

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function Today() {
  const db = useDB();
  const [hidden, toggle] = useHideAmounts();
  const { run } = useAction();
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
  const name = (s?.business_name || '').trim();
  const money = (n: number) => (hidden ? HIDDEN_AMOUNT : inr(n));
  const first = evs[0];
  const subline = first
    ? `First at ${fmtTime(first.start_time)}${first.travel_min ? `, leave by ${fmtTime(leaveBy(first.date, first.start_time, first.travel_min).time)}` : ''}`
    : tomorrow.length
      ? `Free today · ${tomorrow.length} tomorrow`
      : 'Nothing booked today';

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <div className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Avatar name={name || 'Studio'} size={42} />
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">{greeting()}</div>
              <h1 style={{ margin: 0, fontSize: 17, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name || 'My studio'}</h1>
            </div>
          </div>
          <button className="iconbtn" aria-label="Settings" onClick={() => go('settings')}>
            <Icon name="gear" size={20} />
            {(expiredHolds.length > 0 || needBackup) && <span className="dot" />}
          </button>
        </div>

        <div className="hero">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>Today · {fmtDate(today, 'day')}</div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 2 }}>{evs.length === 0 ? 'A free day' : `${evs.length} booking${evs.length > 1 ? 's' : ''}`}</div>
              <div style={{ fontSize: 12.5, opacity: 0.9 }}>{subline}</div>
            </div>
            <EyeButton hidden={hidden} onToggle={toggle} />
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <div className="mini">
              <span>Earned this month</span>
              <b>{money(sum.received)}</b>
            </div>
            <div className="mini white">
              <span style={{ color: 'var(--grey)' }}>To collect</span>
              <b style={{ color: 'var(--orange)' }}>{money(totalToCollect(db))}</b>
            </div>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14, padding: 16 }}>
          <div className="tiles">
            {TILES.map(([icon, label, color, bg, href]) =>
              href === 'backup' ? (
                <button key={label} className="tile" onClick={() => run(exportBackup)}>
                  <i style={{ background: bg }}>
                    <Icon name={icon} size={24} color={color} />
                  </i>
                  {label}
                </button>
              ) : (
                <a key={label} className="tile" href={href}>
                  <i style={{ background: bg }}>
                    <Icon name={icon} size={24} color={color} />
                  </i>
                  {label}
                </a>
              ),
            )}
          </div>
        </div>

        {(expiredHolds.length > 0 || overdue.length > 0) && <h2 className="label">Needs attention</h2>}
        {expiredHolds.map((b) => (
          <Item key={b.id} avatar={clients.get(b.client_id)?.name ?? '?'} name={clients.get(b.client_id)?.name ?? 'Client'} status="Hold expired" tone="red" line={`${b.title || b.category} · no advance yet`} onClick={() => go('booking/' + b.id)} />
        ))}
        {overdue.map(({ booking: b, due, first: f }) => (
          <Item key={b.id} avatar={clients.get(b.client_id)?.name ?? '?'} name={clients.get(b.client_id)?.name ?? 'Client'} status={`${inr(due)} due`} tone="red" line={`${b.title || b.category} · ${f ? relativeDay(f, today) : ''}`} onClick={() => go('booking/' + b.id)} />
        ))}

        <h2 className="label">
          <span>Today's bookings</span>
          <a className="aside" href="#/diary">
            See all
          </a>
        </h2>
        {evs.length === 0 && (
          <a className="empty" href="#/new" style={{ display: 'block' }}>
            No bookings today. <b style={{ color: 'var(--brand)' }}>Add one</b>
          </a>
        )}
        {evs.map((e) => {
          const b = bookings.get(e.booking_id);
          const c = b && clients.get(b.client_id);
          const st = b ? bookingStatus(db, b, today) : { text: '', tone: 'grey' as const };
          const [hm, ap] = fmtTime(e.start_time).split(' ');
          return (
            <Item
              key={e.id}
              lead={
                <span className="timebox">
                  <b>{hm}</b>
                  <span>{(ap ?? '').toUpperCase()}</span>
                </span>
              }
              name={c?.name ?? 'Client'}
              status={st.text}
              tone={st.tone}
              line={`${e.name}${b?.title && b.title !== e.name ? ' · ' + b.title : ''}`}
              line2={
                e.venue ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Icon name="pin" size={13} />
                    {e.venue}
                  </span>
                ) : undefined
              }
              trail={c?.phone ? <ContactButtons phone={c.phone} text={`Hi ${c.name.split(' ')[0]}, `} /> : undefined}
              onClick={() => b && go('booking/' + b.id)}
            />
          );
        })}

        {needBackup && (
          <div className="banner warn" style={{ marginTop: 6 }}>
            <span>Sample mode keeps data on this phone only.</span>
            <button className="tlink" onClick={() => run(exportBackup)}>
              Back up
            </button>
          </div>
        )}
      </div>
      <Nav active="today" />
    </div>
  );
}
