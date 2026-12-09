import { useMemo, useState } from 'react';
import { addDays, addMonths, fmtDate, fmtTime, monthGrid, monthKey, monthLabel, todayStr, weekdayMonFirst } from '../lib/dates';
import { bookingStatus, findClashes, isActive, live } from '../lib/logic';
import { CATEGORIES } from '../lib/types';
import { Chevron, Chips, go, Icon, Item, Nav, useDB } from './kit';
import { SyncBanner } from './SyncBanner';

const DOT = { green: 'var(--green)', grey: 'var(--muted)', red: 'var(--orange)' };

export function Diary() {
  const db = useDB();
  const today = todayStr();
  const [sel, setSel] = useState(today);
  const [view, setView] = useState<'week' | 'month'>('week');
  const [ym, setYm] = useState(monthKey(today));
  const [cat, setCat] = useState('All');

  const { byDay, clashIds } = useMemo(() => {
    const active = new Map(db.bookings.filter(isActive).map((b) => [b.id, b]));
    const evs = live(db.events).filter((e) => {
      const b = active.get(e.booking_id);
      return b && (cat === 'All' || b.category === cat);
    });
    const clashes = findClashes(db, evs);
    const byDay = new Map<string, typeof evs>();
    for (const e of evs) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
    for (const list of byDay.values()) list.sort((a, b) => (a.start_time < b.start_time ? -1 : 1));
    return { byDay, clashIds: new Set(clashes.keys()) };
  }, [db, cat]);

  const bookings = new Map(db.bookings.map((b) => [b.id, b]));
  const clients = new Map(db.clients.map((c) => [c.id, c]));
  const dots = (d: string): string[] => {
    const list = byDay.get(d) ?? [];
    const out = new Set<string>();
    for (const e of list) {
      const b = bookings.get(e.booking_id);
      out.add(clashIds.has(e.id) ? DOT.red : b?.status === 'held' || b?.status === 'enquiry' ? DOT.grey : DOT.green);
    }
    return [...out].slice(0, 3);
  };

  const weekStart = addDays(sel, -weekdayMonFirst(sel));
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const list = byDay.get(sel) ?? [];
  const clashCount = list.filter((e) => clashIds.has(e.id)).length;
  const { month, year } = monthLabel(view === 'week' ? monthKey(sel) : ym);

  return (
    <div className="app">
      <div className="scroll">
        <div className="weekhead">
          <SyncBanner />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div className="eyebrow">
                {month} {year}
              </div>
              <h1 className="h1">Calendar</h1>
            </div>
            <div className="seg" role="group" aria-label="View">
              <button aria-pressed={view === 'week'} onClick={() => setView('week')}>
                Week
              </button>
              <button
                aria-pressed={view === 'month'}
                onClick={() => {
                  setYm(monthKey(sel));
                  setView('month');
                }}
              >
                Month
              </button>
            </div>
          </div>
          {view === 'week' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 10 }}>
              <button className="iconbtn flat" style={{ width: 28 }} aria-label="Previous week" onClick={() => setSel(addDays(sel, -7))}>
                <Chevron dir="left" />
              </button>
              <div className="days" style={{ flex: 1 }}>
                {week.map((d) => (
                  <button key={d} className={'day' + (d === today ? ' today' : '')} aria-pressed={d === sel} onClick={() => setSel(d)} aria-label={fmtDate(d, 'long')}>
                    <small>{fmtDate(d, 'day').split(' ')[0].slice(0, 1)}</small>
                    <b>{Number(d.slice(8))}</b>
                    <span className="dots">
                      {dots(d).map((c) => (
                        <i key={c} style={{ background: c }} />
                      ))}
                    </span>
                  </button>
                ))}
              </div>
              <button className="iconbtn flat" style={{ width: 28 }} aria-label="Next week" onClick={() => setSel(addDays(sel, 7))}>
                <Chevron />
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                <button className="iconbtn flat" aria-label="Previous month" onClick={() => setYm(addMonths(ym, -1))}>
                  <Chevron dir="left" />
                </button>
                <b style={{ fontSize: 14 }}>
                  {monthLabel(ym).month} {monthLabel(ym).year}
                </b>
                <button className="iconbtn flat" aria-label="Next month" onClick={() => setYm(addMonths(ym, 1))}>
                  <Chevron />
                </button>
              </div>
              <div className="cal-head" aria-hidden="true">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                  <span key={i}>{d}</span>
                ))}
              </div>
              <div className="cal">
                {monthGrid(ym).map((d, i) =>
                  d ? (
                    <button
                      key={d}
                      className={(d === sel ? 'sel ' : '') + (d === today ? 'today' : '')}
                      onClick={() => {
                        setSel(d);
                        setView('week');
                      }}
                      aria-label={fmtDate(d, 'long')}
                    >
                      <span className="n">{Number(d.slice(8))}</span>
                      <span className="d" style={{ background: dots(d)[0] ?? 'transparent' }} />
                    </button>
                  ) : (
                    <span key={'p' + i} />
                  ),
                )}
              </div>
            </>
          )}
        </div>

        <div style={{ marginTop: 12 }}>
          <Chips options={['All', ...CATEGORIES.slice(0, 4)]} value={cat} onChange={setCat} label="Filter" row />
        </div>

        <h2 className="label">
          <span>{sel === today ? 'Today' : fmtDate(sel, 'long').split(',').slice(0, 2).join(',').replace(/ \d{4}$/, '')}</span>
          <span className="aside">{list.length ? `${list.length} booking${list.length > 1 ? 's' : ''}` : ''}</span>
        </h2>
        {clashCount > 0 && (
          <div className="banner warn">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="alert" size={16} />
              {clashCount} bookings overlap on this day. Tap one to change its time.
            </span>
          </div>
        )}
        {list.map((e) => {
          const b = bookings.get(e.booking_id)!;
          const c = clients.get(b.client_id);
          const clash = clashIds.has(e.id);
          const st = clash ? { text: 'Clash', tone: 'red' as const } : bookingStatus(db, b, today);
          return (
            <div className="slot" key={e.id}>
              <div className="t">{fmtTime(e.start_time).toUpperCase()}</div>
              <Item avatar={c?.name ?? '?'} name={c?.name ?? 'Client'} status={st.text} tone={st.tone} line={[e.name, e.venue].filter(Boolean).join(' · ')} onClick={() => go('booking/' + b.id)} />
            </div>
          );
        })}
        <a className="btn dashed block" href={`#/new?date=${sel}`} style={{ marginTop: 4 }}>
          <Icon name="plus" size={16} stroke={2.6} />
          {list.length ? 'Add another booking' : 'Free day, add a booking'}
        </a>
      </div>
      <Nav active="diary" />
    </div>
  );
}
