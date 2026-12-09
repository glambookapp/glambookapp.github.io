# GlamBook: setup guide

GlamBook is a home-screen app for one makeup artist: bookings, clients, payments, expenses and invoices.
It works on iPhone and Android, opens without internet, and keeps all data in your own Supabase database.

The `dist` folder is the finished app. You only need it and `supabase/schema.sql`.

---

## 1. Create the database (10 minutes, free)

1. Go to **supabase.com**, sign up, and press **New project**.
   - Name: `glambook`. Choose a strong database password and save it somewhere safe.
   - Region: **Mumbai (ap-south-1)**.
2. When the project is ready, open **SQL Editor › New query**.
3. Open `supabase/schema.sql`, copy everything, paste it in, and press **Run**. You should see "Success".
4. Open **Project Settings › API** and keep this page open. You need two things from it:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **anon public** key (a long text starting with `eyJ…`)

## 2. Put the app online (free)

The app is a folder of plain files. Any static host works. The easiest:

**Netlify Drop (needs a computer browser):**

1. Go to **app.netlify.com/drop** and sign up.
2. Drag the **`dist`** folder onto the page.
3. You get a link like `https://glambook-xyz.netlify.app`. In **Site settings › Change site name** you can make it, for example, `glambypriya.netlify.app`.

To update the app later, drag the new `dist` folder onto the same site (**Deploys** tab).

GitHub Pages, Cloudflare Pages and Vercel also work. The link must start with **https://**.

## 3. Install it on the iPhone

1. Open the link in **Safari** (not Chrome) on the iPhone.
2. Tap **Share** › **Add to Home Screen** › **Add**.
3. Open GlamBook from the home screen. It now runs full-screen like a normal app.

On Android, open the link in Chrome and tap **Install app**.

## 4. Connect and create the login

1. In the app, paste the **Project URL** and **anon public key**, then tap **Connect**.
2. Tap **First time? Create the account**, and enter the artist's email and a password of at least 8 characters.
   - If Supabase asks you to confirm the email, open the email, confirm, then sign in.
3. **Important: turn off new sign-ups** so nobody else can create an account.
   In Supabase, open **Authentication › Sign In / Providers** and turn off **Allow new users to sign up**.
4. In the app, open **Settings** (the gear on the Today screen). Fill in the business name, phone, Instagram and **UPI ID** (used for the QR code on invoices), and edit your packages and prices.

---

## How your data is kept safe

- **Saved on the phone first.** Every change is saved on the phone instantly, then uploaded. With no internet the app keeps working. Changes wait on the phone and upload by themselves when you're back online.
- **Nothing is lost in an upload.** Changes upload one at a time, in order. If one fails, it stays queued and is retried. It is never thrown away. If the server refuses a change, Settings shows why and lets you try again.
- **Online backup.** Your data lives in your own Supabase database, so a lost or broken phone loses nothing. Sign in on a new phone and everything comes back.
- **Private.** Database rules make sure only your signed-in account can read or change your data. Signed-out visitors see nothing.
- **Nothing is ever erased.** Deleting a client, payment or event only marks it deleted. The database itself blocks permanent deletes.
- **Backup file.** **Settings › Download backup** saves a full copy as a file, which you can save to Files, Google Drive or WhatsApp. **Restore backup** merges a file back in. **Export to Excel** gives you a bookings spreadsheet.
- **No crashes on odd dates.** Dates are handled as plain calendar days, so Mondays, month ends, leap years and the new year behave the same as any other day. If a screen ever fails, the app shows "Your bookings are safe" with a button back, instead of a blank page.

Supabase's free plan pauses a project after about a week with no use at all. Daily use keeps it awake. If it ever pauses, press **Restore** in the Supabase dashboard; nothing is deleted.
For extra safety, download a backup file once a week.

## What was tested

- 26 automated checks of dates, money, clashes, saving, syncing and backups.
- Full end-to-end runs at iPhone size:
  - sample mode, the full booking flow, payments, invoice, settings, diary and money
  - five tricky dates (Mondays, month end, leap year, year end, just before midnight)
  - cloud mode: wrong password, sign-in, saving while offline, closing and reopening offline, reconnecting, a server outage, and a second phone seeing the same data
- The database script, run twice in real Postgres, plus checks that one account can never see or change another's data.

The tests ran in Chromium set up like an iPhone. Safari's own engine couldn't be installed here, so try a few bookings on the real iPhone before relying on it.

## For developers

```
npm install
npm run dev        # local preview
npm run build      # makes dist/
npm test           # logic + sync tests
npm run test:db    # database script + security rules
python3 tests/e2e/run.py   # end-to-end (after build; needs Python Playwright)
```

Built with React, TypeScript, Vite and Supabase. Data layer: `src/lib/store.ts` (phone copy + upload queue).
