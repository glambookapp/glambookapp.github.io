import { useState } from 'react';
import { store } from '../lib/store';
import { fmtDate, todayStr } from '../lib/dates';
import { bookingStatus, dueFor, firstDate, inr, live, paidFor } from '../lib/logic';
import { SOURCES, type Client } from '../lib/types';
import { BackLink, Chips, Empty, Field, fmtPhone, go, Head, Item, KV, Label, Nav, openExternal, Sheet, telLink, TopBar, useAction, useDB, waLink } from './kit';
import { SyncBanner } from './SyncBanner';

export function Clients({ openNew }: { openNew?: boolean }) {
  const db = useDB();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(!!openNew);
  const today = todayStr();
  const needle = q.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const list = live(db.clients)
    .filter((c) => !needle || c.name.toLowerCase().includes(needle) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const bookingsBy = new Map<string, typeof db.bookings>();
  for (const b of live(db.bookings)) bookingsBy.set(b.client_id, [...(bookingsBy.get(b.client_id) ?? []), b]);

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar left={<span className="title">Clients</span>} right={<button className="linkbtn" onClick={() => setAdding(true)}>+ Client</button>} />
        <Head eyebrow={`${list.length} client${list.length === 1 ? '' : 's'}`} title="Clients" />
        <div className="search" style={{ marginTop: 14 }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5c5c5c" strokeWidth="1.8" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input type="search" aria-label="Search clients" placeholder="Name or phone number" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Label>All clients</Label>
        {list.length === 0 && <Empty>{q ? 'No one matches that search.' : 'No clients yet. Add your first one.'}</Empty>}
        {list.map((c) => {
          const bs = (bookingsBy.get(c.id) ?? []).filter((b) => b.status !== 'cancelled');
          const upcoming = bs.map((b) => ({ b, d: firstDate(db, b.id) })).filter((x) => x.d && x.d >= today).sort((a, b) => (a.d! < b.d! ? -1 : 1))[0];
          const due = bs.reduce((s, b) => s + dueFor(db, b), 0);
          const st = upcoming ? bookingStatus(db, upcoming.b, today) : null;
          return (
            <Item
              key={c.id}
              name={c.name}
              status={due > 0 ? `${inr(due)} due` : st?.text}
              tone={due > 0 ? 'red' : st?.tone ?? 'grey'}
              bar={upcoming ? (st?.tone ?? 'grey') : 'grey'}
              line={[fmtPhone(c.phone), c.city].filter(Boolean).join(' · ') || 'No phone saved'}
              line2={upcoming ? `Next: ${upcoming.b.title || upcoming.b.category}, ${fmtDate(upcoming.d!, 'day')}` : `${bs.length} booking${bs.length === 1 ? '' : 's'}`}
              onClick={() => go('client/' + c.id)}
            />
          );
        })}
      </div>
      <Nav active="clients" />
      {adding && (
        <ClientForm
          onClose={() => {
            setAdding(false);
            if (location.hash.includes('clients/new')) go('clients');
          }}
          onSaved={(c) => go('client/' + c.id)}
        />
      )}
    </div>
  );
}

export function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (c: Client) => void }) {
  const [f, setF] = useState({
    name: client?.name ?? '',
    phone: client?.phone ?? '',
    city: client?.city ?? '',
    source: client?.source ?? '',
    skin_type: client?.skin_type ?? '',
    shade: client?.shade ?? '',
    likes: client?.likes ?? '',
    allergy: client?.allergy ?? '',
    notes: client?.notes ?? '',
  });
  const { busy, run } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = () =>
    run(async () => {
      const digits = f.phone.replace(/\D/g, '');
      const dup = !client && digits.length >= 10 && live(store.db.clients).find((c) => c.phone.replace(/\D/g, '').endsWith(digits.slice(-10)));
      if (dup && !confirm(`${dup.name} already has this number. Save another client anyway?`)) return;
      const saved = await store.save('clients', { ...(client ? { id: client.id } : {}), ...f, name: f.name.trim(), phone: f.phone.trim() });
      onClose();
      onSaved?.(saved);
    }, 'Saved');
  return (
    <Sheet
      title={client ? 'Edit client' : 'New client'}
      onClose={onClose}
      footer={
        <button className="btn block" disabled={busy || !f.name.trim()} onClick={save}>
          Save client
        </button>
      }
    >
      <Field label="Name">
        <input value={f.name} onChange={set('name')} autoComplete="off" />
      </Field>
      <div className="grid2">
        <Field label="Phone (WhatsApp)">
          <input type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="98250 12345" />
        </Field>
        <Field label="City">
          <input value={f.city} onChange={set('city')} />
        </Field>
      </div>
      <div className="field">
        <span>How did they find you?</span>
      </div>
      <Chips options={SOURCES} value={f.source} onChange={(v) => setF({ ...f, source: f.source === v ? '' : v })} label="Source" />
      <Label mt={22}>Skin notes</Label>
      <div className="grid2">
        <Field label="Skin type">
          <input value={f.skin_type} onChange={set('skin_type')} placeholder="Combination" />
        </Field>
        <Field label="Shade">
          <input value={f.shade} onChange={set('shade')} placeholder="NC35" />
        </Field>
      </div>
      <Field label="Likes">
        <input value={f.likes} onChange={set('likes')} placeholder="Soft glam, nude lip" />
      </Field>
      <Field label="Allergy" hint="shown in red on her profile">
        <input value={f.allergy} onChange={set('allergy')} placeholder="None" />
      </Field>
      <Field label="Notes">
        <textarea value={f.notes} onChange={set('notes')} />
      </Field>
    </Sheet>
  );
}

export function ClientDetail({ id }: { id: string }) {
  const db = useDB();
  const [editing, setEditing] = useState(false);
  const c = db.clients.find((x) => x.id === id);
  const { run } = useAction();
  if (!c || c.deleted_at)
    return (
      <div className="app">
        <div className="scroll">
          <TopBar left={<BackLink label="Clients" to="clients" />} />
          <Empty>This client was deleted or isn’t on this phone yet.</Empty>
        </div>
      </div>
    );
  const today = todayStr();
  const bs = live(db.bookings)
    .filter((b) => b.client_id === c.id)
    .map((b) => ({ b, d: firstDate(db, b.id) }))
    .sort((a, b) => ((a.d ?? '') > (b.d ?? '') ? -1 : 1));
  const totalPaid = bs.reduce((s, x) => s + paidFor(db, x.b.id), 0);
  const totalDue = bs.reduce((s, x) => s + dueFor(db, x.b), 0);
  const first = c.name.split(' ')[0];

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar left={<BackLink label="Clients" to="clients" />} right={<button className="linkbtn" onClick={() => setEditing(true)}>Edit</button>} />
        <Head eyebrow={['Client', c.source && `via ${c.source}`].filter(Boolean).join(' · ')} title={c.name} sub={[fmtPhone(c.phone), c.city, `since ${fmtDate(c.created_at.slice(0, 10), 'dm')} ${c.created_at.slice(0, 4)}`].filter(Boolean).join(' · ')} />
        <div className="btnrow two">
          <button className="btn" disabled={!c.phone} onClick={() => openExternal(waLink(c.phone, `Hi ${first}, `))}>
            WhatsApp
          </button>
          <a className="btn outline" href={telLink(c.phone) || undefined} aria-disabled={!c.phone}>
            Call
          </a>
        </div>
        {c.allergy && (
          <div className="note">
            <span className="bar" />
            <span>
              <span className="k">ALLERGY</span>
              <br />
              <span style={{ fontSize: 14 }}>{c.allergy}</span>
            </span>
          </div>
        )}
        <Label aside={<a className="tlink" href={`#/new?client=${c.id}`}>+ Booking</a>}>Bookings</Label>
        {bs.length === 0 && <Empty>No bookings yet.</Empty>}
        {bs.map(({ b, d }) => {
          const st = bookingStatus(db, b, today);
          return <Item key={b.id} name={b.title || b.category} status={st.text} tone={st.tone} line={`${d ? fmtDate(d, 'day') : 'No date'} · ${inr(b.total)}`} onClick={() => go('booking/' + b.id)} />;
        })}
        {bs.length > 0 && (
          <>
            <KV k="Paid so far" v={inr(totalPaid)} tone="green" />
            <KV k="Balance" v={inr(totalDue)} tone={totalDue > 0 ? 'red' : undefined} strong={totalDue > 0} />
          </>
        )}
        {(c.skin_type || c.shade || c.likes) && <Label>Skin notes</Label>}
        {c.skin_type && <KV k="Skin" v={c.skin_type} />}
        {c.shade && <KV k="Shade" v={c.shade} />}
        {c.likes && <KV k="Likes" v={c.likes} />}
        {c.notes && (
          <>
            <Label>Notes</Label>
            <p style={{ marginTop: 10, fontSize: 14, whiteSpace: 'pre-wrap' }}>{c.notes}</p>
          </>
        )}
        <div className="btnrow" style={{ marginTop: 30 }}>
          <button
            className="tlink grey"
            onClick={() => {
              if (bs.some((x) => x.b.status !== 'cancelled')) return alert('This client has bookings. Cancel them first.');
              if (confirm(`Delete ${c.name}? You can bring her back from a backup.`)) run(() => store.remove('clients', c.id).then(() => go('clients')), 'Client deleted');
            }}
          >
            Delete client
          </button>
        </div>
      </div>
      <Nav active="clients" />
      {editing && <ClientForm client={c} onClose={() => setEditing(false)} />}
    </div>
  );
}
