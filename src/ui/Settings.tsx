import { useRef, useState } from 'react';
import { store } from '../lib/store';
import { exportBackup, exportCsv, lastBackupDate, restoreBackup } from '../lib/backup';
import { changePassword, readConfig, signOut, writeConfig } from '../lib/session';
import { inr, live } from '../lib/logic';
import { CATEGORIES, type Package } from '../lib/types';
import { BackLink, Chips, Field, Head, KV, Label, parseAmount, Sheet, TopBar, toast, useAction, useDB, useStoreVersion } from './kit';
import { SyncBanner } from './SyncBanner';

export function Settings({ onSignedOut }: { onSignedOut: () => void }) {
  const db = useDB();
  useStoreVersion();
  const s = store.settings;
  const cfg = readConfig();
  const [f, setF] = useState(() => ({
    business_name: s?.business_name ?? '',
    tagline: s?.tagline ?? '',
    city: s?.city ?? '',
    phone: s?.phone ?? '',
    upi_id: s?.upi_id ?? '',
    instagram: s?.instagram ?? '',
    hold_hours: String(s?.hold_hours ?? 48),
    advance_pct: String(s?.advance_pct ?? 40),
  }));
  const [pkg, setPkg] = useState<Partial<Package> | null>(null);
  const { busy, run } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const lastBackup = lastBackupDate();
  const { state, lastSync } = store.status;
  const pending = store.outbox.length;
  const failed = store.outbox[0]?.error;

  const saveSettings = () =>
    run(async () => {
      const upi = f.upi_id.trim();
      if (upi && !/^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/.test(upi)) throw new Error('That UPI ID doesn’t look right. It should look like name@okaxis.');
      await store.save('settings', {
        ...(s ? { id: s.id } : {}),
        ...f,
        upi_id: upi,
        instagram: f.instagram.replace(/^@/, '').trim(),
        hold_hours: Math.round(Number(f.hold_hours)) || 48,
        advance_pct: Math.round(Number(f.advance_pct)),
        next_invoice_no: s?.next_invoice_no ?? 1,
      });
    }, 'Settings saved');

  const onRestore = async (file: File) => {
    const text = await file.text();
    await run(async () => {
      const r = await restoreBackup(text);
      toast(`Restored: ${r.added} added, ${r.updated} updated, ${r.skipped} already up to date`);
    });
  };

  return (
    <div className="app">
      <div className="scroll">
        <SyncBanner />
        <TopBar left={<BackLink label="Today" to="" />} />
        <Head eyebrow="Settings" title="Your studio" />

        <Label>Data &amp; backup</Label>
        {cfg?.mode === 'cloud' ? (
          <>
            <KV
              k="Online backup"
              v={state === 'idle' ? 'Up to date' : state === 'syncing' ? 'Uploading…' : state === 'offline' ? 'Offline, will retry' : state === 'auth' ? 'Sign in needed' : 'Needs attention'}
              tone={state === 'idle' ? 'green' : state === 'syncing' || state === 'offline' ? undefined : 'red'}
            />
            <KV k="Waiting to upload" v={pending ? `${pending} change${pending > 1 ? 's' : ''}` : 'Nothing'} />
            <KV k="Last synced" v={lastSync ? new Date(lastSync).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Not yet'} />
            {failed && (
              <div className="banner error" style={{ marginTop: 10, flexDirection: 'column', alignItems: 'flex-start' }}>
                <span>
                  The server refused one change: “{failed}”. Your other changes are waiting behind it.
                </span>
                <span style={{ display: 'flex', gap: 16 }}>
                  <button className="tlink" onClick={() => store.retry()}>
                    Try again
                  </button>
                  <button className="tlink" onClick={() => confirm('Skip this one change? It will not be uploaded. Everything else will be.') && store.discardFailed()}>
                    Skip it
                  </button>
                </span>
              </div>
            )}
            <div className="btnrow two">
              <button className="btn outline" disabled={state === 'syncing'} onClick={() => store.sync()}>
                Sync now
              </button>
              <button className="btn outline" onClick={() => run(exportBackup)}>
                Download backup
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="sub">You are using sample mode: data is kept on this phone only. Download a backup often, or connect your database.</p>
            <div className="btnrow two">
              <button className="btn" onClick={() => run(exportBackup)}>
                Download backup
              </button>
              <button
                className="btn outline"
                onClick={() => {
                  if (!confirm('Connect your own database? Sample data stays on this phone; you can restore a backup after signing in.')) return;
                  writeConfig(null);
                  onSignedOut();
                }}
              >
                Connect database
              </button>
            </div>
          </>
        )}
        <KV k="Last backup file" v={lastBackup ? new Date(lastBackup).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never'} />
        <div className="btnrow two">
          <button className="btn outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            Restore backup
          </button>
          <button className="btn outline" onClick={() => run(exportCsv)}>
            Export to Excel
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file && confirm('Restore this backup? It is merged in: nothing currently in the app is deleted.')) onRestore(file);
          }}
        />

        <Label>Business details</Label>
        <Field label="Business name" hint="shown on invoices">
          <input value={f.business_name} onChange={set('business_name')} />
        </Field>
        <div className="grid2">
          <Field label="Tagline">
            <input value={f.tagline} onChange={set('tagline')} placeholder="Bridal & party makeup" />
          </Field>
          <Field label="City">
            <input value={f.city} onChange={set('city')} />
          </Field>
          <Field label="Phone">
            <input type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} />
          </Field>
          <Field label="Instagram">
            <input value={f.instagram} onChange={set('instagram')} placeholder="@yourpage" autoCapitalize="off" />
          </Field>
        </div>
        <Field label="UPI ID" hint="for the QR code on invoices">
          <input value={f.upi_id} onChange={set('upi_id')} placeholder="name@okaxis" autoCapitalize="off" autoCorrect="off" />
        </Field>
        <div className="grid2">
          <Field label="Hold dates for (hours)">
            <input inputMode="numeric" value={f.hold_hours} onChange={set('hold_hours')} />
          </Field>
          <Field label="Usual advance (%)">
            <input inputMode="numeric" value={f.advance_pct} onChange={set('advance_pct')} />
          </Field>
        </div>
        <div className="btnrow">
          <button className="btn block" disabled={busy} onClick={saveSettings}>
            Save details
          </button>
        </div>

        <Label aside={<button className="tlink" onClick={() => setPkg({ category: 'Bridal', is_addon: false, events_count: 1, price: 0, name: '', description: '', per_person: false })}>+ Add</button>}>Packages &amp; prices</Label>
        {live(db.packages)
          .sort((a, b) => Number(a.is_addon) - Number(b.is_addon) || a.sort - b.sort)
          .map((p) => (
            <button key={p.id} className="kv" style={{ width: '100%', background: 'none', border: 'none', borderBottom: '1px solid var(--line2)', cursor: 'pointer', textAlign: 'left' }} onClick={() => setPkg(p)}>
              <span>
                {p.is_addon ? 'Add-on · ' : p.category + ' · '}
                <span style={{ color: 'var(--ink)' }}>{p.name}</span>
              </span>
              <span>
                {inr(p.price)}
                {p.per_person ? ' /person' : ''}
              </span>
            </button>
          ))}

        <Label>Account</Label>
        <p className="sub" style={{ fontSize: 12 }}>
          {cfg?.mode === 'cloud' ? `Database: ${cfg.url.replace(/^https?:\/\//, '')}` : 'Sample mode'}
        </p>
        {cfg?.mode === 'cloud' && <ChangePassword />}
        <div className="btnrow">
          {cfg?.mode === 'cloud' ? (
            <button
              className="btn outline"
              onClick={async () => {
                if (pending && !confirm(`${pending} change(s) haven’t uploaded yet. They stay saved on this phone and upload when you sign in again. Sign out anyway?`)) return;
                await signOut();
                onSignedOut();
              }}
            >
              Sign out
            </button>
          ) : (
            <button
              className="btn danger"
              onClick={async () => {
                if (!confirm('Delete all sample data on this phone and start again?')) return;
                await store.wipeLocal();
                writeConfig(null);
                onSignedOut();
              }}
            >
              Clear sample data
            </button>
          )}
        </div>
        <p className="sub" style={{ fontSize: 11, marginTop: 20 }}>GlamBook v1.0</p>
      </div>
      {pkg && <PackageSheet pkg={pkg} onClose={() => setPkg(null)} />}
    </div>
  );
}

function PackageSheet({ pkg, onClose }: { pkg: Partial<Package>; onClose: () => void }) {
  const [p, setP] = useState({ ...pkg, priceText: String(pkg.price ?? '') });
  const { busy, run } = useAction();
  const kind = p.is_addon ? 'Add-on' : 'Package';
  return (
    <Sheet
      title={pkg.id ? `Edit ${kind.toLowerCase()}` : `New ${kind.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          <button
            className="btn block"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const price = parseAmount(p.priceText);
                if (!(price >= 0)) throw new Error('Enter a valid price.');
                const { priceText, ...rest } = p;
                void priceText;
                await store.save('packages', { ...rest, price, sort: p.sort ?? live(store.db.packages).length });
                onClose();
              }, 'Saved')
            }
          >
            Save
          </button>
          {pkg.id && (
            <button className="btn danger block" disabled={busy} onClick={() => confirm(`Remove ${pkg.name}? Existing bookings keep their price.`) && run(async () => { await store.remove('packages', pkg.id!); onClose(); }, 'Removed')}>
              Remove
            </button>
          )}
        </>
      }
    >
      <Chips options={['Package', 'Add-on']} value={kind} onChange={(v) => setP({ ...p, is_addon: v === 'Add-on' })} />
      <Field label="Name">
        <input value={p.name ?? ''} onChange={(e) => setP({ ...p, name: e.target.value })} />
      </Field>
      <Field label="What’s included">
        <input value={p.description ?? ''} onChange={(e) => setP({ ...p, description: e.target.value })} />
      </Field>
      <div className="grid2">
        <Field label="Price (₹)">
          <input inputMode="decimal" value={p.priceText} onChange={(e) => setP({ ...p, priceText: e.target.value })} />
        </Field>
        {!p.is_addon ? (
          <Field label="Number of events">
            <input inputMode="numeric" value={String(p.events_count ?? 1)} onChange={(e) => setP({ ...p, events_count: Math.min(10, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)) })} />
          </Field>
        ) : (
          <label className="radio" style={{ marginTop: 14 }}>
            <input type="checkbox" checked={!!p.per_person} onChange={(e) => setP({ ...p, per_person: e.target.checked })} />
            <span className="body">
              <span className="main">Per person</span>
            </span>
          </label>
        )}
      </div>
      {!p.is_addon && (
        <>
          <div className="field">
            <span>Type</span>
          </div>
          <Chips options={CATEGORIES} value={p.category ?? 'Bridal'} onChange={(v) => setP({ ...p, category: v })} />
        </>
      )}
    </Sheet>
  );
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const { busy, run } = useAction();
  if (!open)
    return (
      <div className="btnrow">
        <button className="btn outline" onClick={() => setOpen(true)}>
          Change password
        </button>
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (pw.length < 8) throw new Error('Use at least 8 characters.');
          if (pw !== pw2) throw new Error('The two passwords don’t match.');
          if (!navigator.onLine) throw new Error('You need internet to change the password.');
          await changePassword(pw);
          setPw('');
          setPw2('');
          setOpen(false);
        }, 'Password changed');
      }}
    >
      <Field label="New password" hint="at least 8 characters">
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      <Field label="Type it again">
        <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </Field>
      <div className="btnrow two">
        <button type="button" className="btn outline" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
      </div>
    </form>
  );
}
