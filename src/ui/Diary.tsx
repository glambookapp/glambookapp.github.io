import { useMemo, useState } from 'react';
import { addMonths, fmtDate, fmtTime, monthGrid, monthKey, monthLabel, todayStr } from '../lib/dates';
import { bookingStatus, findClashes, isActive, live } from '../lib/logic';
import { CATEGORIES } from '../lib/types';
import { Chevron, Chips, go, Head, Item, Label, Nav, TopBar, useDB, Empty } from './kit';
import { SyncBanner } from './SyncBanner';

const DOT = { green: 'var(--green)', grey: 'var(--muted)', red: 'var(--red)' };

export function Diary() {
  const db = useDB();
  const today = todayStr();
  const [ym, setYm] = useState(monthKey(today));
  const [sel, setSel] = useState(today);
  const [cat, setCat] = useState('All');

  const { byDay, clashIds } = useMemo(() => {
    const active = new Map(db.bookings.filter(isActive).map((b) => [b.id, b]));
    const evs = live(db.events).filter((e) => {
      const b = active.get(e.booking_id);
      return b && (cat === 'All' || b.category === cat);
    });
    const clashes = findClashes(db, evs);
    const byDay = new Map<string, typeof evs>();
    for (const e of evs) {
      const list = byDay.get(e.date) ?? [];
      list.push(e);
      byDay.set(e.date, list);
    }
    for (const list of byDay.values()) list.sort((a, b) => (a.start_time < b.start_time ? -1 : 1));
    return { byDay, clashIds: new Set(clashes.keys()) };
  }, [db, cat]);

  const bookings = new Map(db.bookings.map((b) => [b.id, b]));
  const clients = new Map(db.clients.map((c) => [c.id, c]));

  const dotFor = (d: string): string | null => {
    const list = byDay.get(d);
    if (!list?.length) return null;
    if (list.some((e) => clashIds.has(e.id))) return DOT.red;
    if (list.some((e) => bookings.get(e.booking_id)?.status !== 'held' && bookings.get(e.booking_id)?.status !== 'enquiry')) return DOT.green;
    return DOT.grey;
  };

  const { month, year } = monthLabel(ym);
  const list = byDay.get(sel) ?? [];

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar
          left={<span className="title">Diary</span>}
          right={
            <span style={{ display: 'flex', marginRight: -12 }}>
              <button className="iconbtn" aria-label="Previous month" onClick={() => setYm(addMonths(ym, -1))}>
                <Chevron dir="left" />
              </button>
              <button className="iconbtn" aria-label="Next month" onClick={() => setYm(addMonths(ym, 1))}>
                <Chevron />
              </button>
            </span>
          }
        />
        <Head eyebrow={year} title={month} />
        <Chips options={['All', ...CATEGORIES.slice(0, 4)]} value={cat} onChange={setCat} label="Filter" />
        <div className="cal-head" aria-hidden="true">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="cal" role="grid" aria-label={`${month} ${year}`}>
          {monthGrid(ym).map((d, i) =>
            d ? (
              <button key={d} className={(d === sel ? 'sel ' : '') + (d === today ? 'today' : '')} onClick={() => setSel(d)} aria-label={fmtDate(d, 'long') + (byDay.get(d)?.length ? `, ${byDay.get(d)!.length} bookings` : '')} aria-pressed={d === sel}>
                <span className="n">{Number(d.slice(8))}</span>
                <span className="d" style={{ background: dotFor(d) ?? 'transparent' }} />
              </button>
            ) : (
              <span key={'p' + i} />
            ),
          )}
        </div>
        <div className="legend">
          <span>
            <i style={{ background: DOT.green }} />
            Confirmed
          </span>
          <span>
            <i style={{ background: DOT.grey }} />
            Dates held
          </span>
          <span>
            <i style={{ background: DOT.red }} />
            Clash
          </span>
        </div>

        <Label aside={sel === today ? 'Today' : undefined}>{fmtDate(sel, 'day')}</Label>
        {list.length === 0 && <Empty>Nothing booked. Tap “New booking” to add one.</Empty>}
        {list.map((e) => {
          const b = bookings.get(e.booking_id)!;
          const c = clients.get(b.client_id);
          const clash = clashIds.has(e.id);
          const st = clash ? { text: 'Clash', tone: 'red' as const } : bookingStatus(db, b, today);
          return <Item key={e.id} name={c?.name ?? 'Client'} status={st.text} tone={st.tone} line={`${fmtTime(e.start_time)} · ${e.name}`} line2={e.venue} onClick={() => go('booking/' + b.id)} />;
        })}
        <div className="btnrow">
          <a className="btn block" href={`#/new?date=${sel}`}>
            + New booking
          </a>
        </div>
      </div>
      <Nav active="diary" />
    </div>
  );
}
