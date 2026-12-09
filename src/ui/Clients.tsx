import { useState } from 'react';
import { store } from '../lib/store';
import { fmtDate, todayStr } from '../lib/dates';
import { bookingStatus, dueFor, firstDate, inr, live, paidFor } from '../lib/logic';
import { SOURCES, type Client } from '../lib/types';
import { Avatar, BackLink, Chips, ContactButtons, Empty, Field, fmtPhone, go, Icon, Item, KV, Label, Nav, openExternal, Sheet, telLink, TopBar, useAction, useDB, waLink } from './kit';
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
        <div className="topbar">
          <div>
            <div className="eyebrow">{list.length} client{list.length === 1 ? '' : 's'}</div>
            <h1 className="h1">Clients</h1>
          </div>
          <button className="linkbtn" onClick={() => setAdding(true)}>
            <Icon name="userplus" size={16} /> Add
          </button>
        </div>
        <div className="search" style={{ marginTop: 12 }}>
          <Icon name="search" size={18} color="var(--grey)" />
          <input type="search" aria-label="Search clients" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div style={{ height: 12 }} />
        {list.length === 0 && <p className="empty">{q ? 'No one matches that search.' : 'No clients yet. Tap Add.'}</p>}
        {list.map((c) => {
          const bs = (bookingsBy.get(c.id) ?? []).filter((b) => b.status !== 'cancelled');
          const upcoming = bs.map((b) => ({ b, d: firstDate(db, b.id) })).filter((x) => x.d && x.d >= today).sort((a, b) => (a.d! < b.d! ? -1 : 1))[0];
          const due = bs.reduce((s, b) => s + dueFor(db, b), 0);
          return (
            <Item
              key={c.id}
              avatar={c.name}
              name={c.name}
              status={due > 0 ? `${inr(due)} due` : undefined}
              tone={due > 0 ? 'red' : upcoming ? 'green' : 'grey'}
              line={upcoming ? `Next: ${upcoming.b.title || upcoming.b.category}, ${fmtDate(upcoming.d!, 'day')}` : `${bs.length} booking${bs.length === 1 ? '' : 's'}${c.city ? ' · ' + c.city : ''}`}
              trail={c.phone ? <ContactButtons phone={c.phone} text={`Hi ${c.name.split(' ')[0]}, `} /> : undefined}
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
        <div className="phead">
          <SyncBanner />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button className="backbtn" style={{ background: 'rgba(255,255,255,0.22)', color: '#fff', boxShadow: 'none' }} aria-label="Back to clients" onClick={() => go('clients')}>
              <Icon name="back" size={20} />
            </button>
            <button className="linkbtn" style={{ background: 'rgba(255,255,255,0.22)', color: '#fff', boxShadow: 'none' }} onClick={() => setEditing(true)}>
              Edit
            </button>
          </div>
        </div>
        <div className="pcard">
          <span className="ring">
            <Avatar name={c.name} size={72} />
          </span>
          <div style={{ fontSize: 19, fontWeight: 700, marginTop: 8 }}>{c.name}</div>
          <div className="eyebrow">{[fmtPhone(c.phone), c.city].filter(Boolean).join(' · ') || 'No phone saved'}</div>
          {c.source && (
            <div style={{ marginTop: 8 }}>
              <span className="status" style={{ color: 'var(--purple)', background: 'var(--purple-bg)' }}>
                via {c.source}
              </span>
            </div>
          )}
          <div className="btnrow three" style={{ width: '100%' }}>
            <button className="pillbtn green" style={{ height: 44, justifyContent: 'center' }} disabled={!c.phone} onClick={() => openExternal(waLink(c.phone, `Hi ${first}, `))}>
              <Icon name="chat" size={17} />
              WhatsApp
            </button>
            <a className="pillbtn blue" style={{ height: 44, justifyContent: 'center' }} href={telLink(c.phone) || undefined}>
              <Icon name="phone" size={17} />
              Call
            </a>
            <a className="pillbtn pink" style={{ height: 44, justifyContent: 'center' }} href={`#/new?client=${c.id}`}>
              <Icon name="calplus" size={17} />
              Book
            </a>
          </div>
          <div className="stats">
            <div>
              <b>{bs.length}</b>
              <span>Bookings</span>
            </div>
            <div>
              <b className="green">{inr(totalPaid)}</b>
              <span>Paid</span>
            </div>
            <div>
              <b style={{ color: totalDue > 0 ? 'var(--orange)' : undefined }}>{inr(totalDue)}</b>
              <span>Due</span>
            </div>
          </div>
        </div>
        {c.allergy && (
          <div className="note">
            <Icon name="alert" size={18} color="var(--red)" />
            <span style={{ fontSize: 13, fontWeight: 500 }}>Allergy: {c.allergy}</span>
          </div>
        )}
        <h2 className="label">
          <span>Bookings</span>
          <a className="aside" href={`#/new?client=${c.id}`}>
            + New
          </a>
        </h2>
        {bs.length === 0 && <p className="empty">No bookings yet.</p>}
        {bs.map(({ b, d }) => {
          const st = bookingStatus(db, b, today);
          return <Item key={b.id} name={b.title || b.category} status={st.text} tone={st.tone} line={`${d ? fmtDate(d, 'day') : 'No date'} · ${inr(b.total)}`} onClick={() => go('booking/' + b.id)} />;
        })}
        {(c.skin_type || c.shade || c.likes) && <h2 className="label">Skin notes</h2>}
        {c.skin_type && <KV k="Skin" v={c.skin_type} />}
        {c.shade && <KV k="Shade" v={c.shade} />}
        {c.likes && <KV k="Likes" v={c.likes} />}
        {c.notes && (
          <>
            <h2 className="label">Notes</h2>
            <p className="card" style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>
              {c.notes}
            </p>
          </>
        )}
        <div className="btnrow" style={{ marginTop: 24 }}>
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
