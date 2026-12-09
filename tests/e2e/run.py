"""End-to-end tests: the built app in an iPhone-sized, touch-enabled browser.

Covers: sample mode, the full booking flow, payments, invoice, settings, reload persistence,
several "random Mondays" and month/year ends, and cloud mode against a simulated Supabase
(sign-in, upload, offline saves, coming back online, a server outage).
"""
import json, re, sys, threading, time, datetime, functools, http.server, socketserver, urllib.parse
from playwright.sync_api import sync_playwright, expect

DIST = '/home/claude/glambook/dist'
PORT = 4179
SB = 'https://testproj.supabase.co'
SHOTS = '/home/claude/glambook/tests/e2e/shots'
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

def serve():
    handler = functools.partial(Quiet, directory=DIST)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd

# ---------------- simulated Supabase ----------------
class FakeSupabase:
    def __init__(self):
        self.tables = {}
        self.clock = 0
        self.down = False
        self.writes = []

    def ts(self):
        self.clock += 1
        return (datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc) + datetime.timedelta(milliseconds=self.clock)).isoformat()

    def handle(self, route):
        req = route.request
        u = urllib.parse.urlparse(req.url)
        path = u.path
        q = urllib.parse.parse_qs(u.query)
        cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'}
        if req.method == 'OPTIONS':
            return route.fulfill(status=200, headers=cors, body='')
        if self.down:
            return route.fulfill(status=503, headers=cors, body='{"message":"Service unavailable"}')
        def js(obj, status=200):
            route.fulfill(status=status, headers={**cors, 'content-type': 'application/json'}, body=json.dumps(obj))
        if path == '/auth/v1/settings':
            return js({'external': {}, 'disable_signup': False})
        if path == '/auth/v1/token':
            body = json.loads(req.post_data or '{}')
            if body.get('password') != 'correct-horse':
                return js({'error': 'invalid_grant', 'error_description': 'Invalid login credentials', 'msg': 'Invalid login credentials', 'code': 'invalid_credentials'}, 400)
            now = int(time.time())
            user = {'id': '11111111-1111-4111-8111-111111111111', 'aud': 'authenticated', 'role': 'authenticated', 'email': body.get('email'), 'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-01-01T00:00:00Z'}
            return js({'access_token': 'header.' + 'eyJzdWIiOiIxMTExIn0' + '.sig', 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': now + 3600, 'refresh_token': 'refresh', 'user': user})
        if path == '/auth/v1/user':
            if req.method == 'PUT':
                body = json.loads(req.post_data or '{}')
                if 'password' in body:
                    self.password_changes = getattr(self, 'password_changes', 0) + 1
            return js({'id': '11111111-1111-4111-8111-111111111111', 'aud': 'authenticated', 'role': 'authenticated', 'email': 'artist@example.com', 'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-01-01T00:00:00Z'})
        if path == '/auth/v1/recover':
            self.recover_requests = getattr(self, 'recover_requests', 0) + 1
            return js({})
        if path == '/auth/v1/logout':
            return route.fulfill(status=204, headers=cors, body='')
        m = re.match(r'^/rest/v1/(\w+)$', path)
        if m:
            t = m.group(1)
            store = self.tables.setdefault(t, {})
            if req.method == 'POST':
                body = json.loads(req.post_data or 'null')
                rows = body if isinstance(body, list) else [body]
                out = []
                for r in rows:
                    if t == 'events' and r.get('booking_id') not in self.tables.get('bookings', {}):
                        return js({'code': '23503', 'message': 'insert or update on table "events" violates foreign key constraint'}, 409)
                    r = {**store.get(r['id'], {}), **r, 'owner': '11111111-1111-4111-8111-111111111111', 'updated_at': self.ts()}
                    store[r['id']] = r
                    out.append(r)
                    self.writes.append((t, r['id']))
                single = 'vnd.pgrst.object' in (req.headers.get('accept') or '')
                return js(out[0] if single else out, 201)
            if req.method == 'GET':
                rows = sorted(store.values(), key=lambda r: r['updated_at'])
                gt = q.get('updated_at', [''])[0]
                if gt.startswith('gt.'):
                    rows = [r for r in rows if r['updated_at'] > gt[3:]]
                return js(rows[: int(q.get('limit', ['1000'])[0])])
        return js({'message': 'not found ' + path}, 404)

# ---------------- helpers ----------------
problems = []

def watch(page, label):
    page.on('pageerror', lambda e: problems.append(f'[{label}] page error: {e}'))
    page.on('console', lambda m: m.type == 'error' and 'favicon' not in m.text and 'net::ERR_INTERNET_DISCONNECTED' not in m.text and 'Failed to load resource' not in m.text and problems.append(f'[{label}] console: {m.text}'))

def new_page(browser, label, when=None):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE_UA, locale='en-IN', timezone_id='Asia/Kolkata')
    page = ctx.new_page()
    if when:
        page.clock.install(time=when)
    watch(page, label)
    page.on('dialog', lambda d: d.accept())
    return ctx, page

def shot(page, name):
    page.screenshot(path=f'{SHOTS}/{name}.png')

results = []
def check(name, fn):
    try:
        fn()
        results.append(('PASS', name))
    except Exception as e:
        results.append(('FAIL', f'{name}: {str(e)[:1500]}'))

# ---------------- tests ----------------
def demo_flow(browser):
    ctx, page = new_page(browser, 'demo', when=datetime.datetime(2026, 12, 7, 9, 30, tzinfo=datetime.timezone(datetime.timedelta(hours=5, minutes=30))))
    page.goto(f'http://127.0.0.1:{PORT}/')
    page.get_by_role('button', name='Try with sample data').click()
    expect(page.get_by_text('3 bookings')).to_be_visible()
    expect(page.get_by_text('Ananya Shah').first).to_be_visible()
    # Money totals are hidden until the eye is tapped
    expect(page.get_by_text('₹ ••••••').first).to_be_visible()
    page.get_by_role('button', name='Show amounts').click()
    expect(page.get_by_text('₹ ••••••')).to_have_count(0)
    page.get_by_role('button', name='Hide amounts').click()
    shot(page, '01-today')

    # Quick booking on one screen: new client (same number as an existing one), 4-event package, clash, add-ons, advance
    page.get_by_role('link', name='New booking').first.click()
    page.locator('button.tile', has_text='New').first.click()
    page.get_by_label('Name').fill('Meera Joshi')
    page.get_by_label('WhatsApp no.').fill('99255 00005')
    page.get_by_role('button', name=re.compile('^Bridal, all events')).click()
    page.get_by_role('button', name=re.compile('Add-ons')).click()
    page.get_by_role('button', name='One more: Family makeup').click()
    page.get_by_role('button', name='One more: Family makeup').click()
    page.get_by_role('button', name='One more: Early start fee').click()
    page.get_by_role('button', name='One more: Early start fee').click()  # capped at 1
    expect(page.locator('.footer')).to_contain_text('₹73,000')
    shot(page, '02-quick')
    evs = page.locator('.item').filter(has=page.get_by_label('Start time'))
    expect(evs).to_have_count(4)
    dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-07']
    times = ['08:00', '14:00', '04:00', '06:00']  # last one clashes with Ananya's 5:00 haldi
    for i in range(4):
        evs.nth(i).get_by_label('Date').fill(dates[i])
        evs.nth(i).get_by_label('Start time').fill(times[i])
    expect(evs.nth(3).get_by_text('Clash', exact=True)).to_be_visible()
    shot(page, '04-clash')
    evs.nth(3).get_by_label('Date').fill('2026-12-13')
    evs.nth(3).get_by_label('Start time').fill('19:00')
    # 19:00 with 30 min travel overlaps Ananya's reception (17:00 to 19:00): must still clash
    expect(evs.nth(3).get_by_text('Clash', exact=True)).to_be_visible()
    evs.nth(3).get_by_label('Start time').fill('20:00')
    expect(page.get_by_text('Clash', exact=True)).to_have_count(0)
    page.get_by_role('group', name='Advance').get_by_role('button').first.click()
    expect(page.locator('.footer')).to_contain_text('Confirm booking')
    shot(page, '05-advance')
    page.get_by_role('button', name='Confirm booking').click()
    expect(page.get_by_text('Meera’s booking is in your diary')).to_be_visible()
    shot(page, '06-done')

    # Booking detail: record balance payment, invoice
    page.get_by_role('link', name='Open booking').click()
    expect(page.get_by_text('Advance paid').first).to_be_visible()
    page.get_by_role('button', name='+ Payment').click()
    page.get_by_label('Amount (₹)').fill('10000')
    page.get_by_role('button', name=re.compile('Save ₹10,000')).click()
    expect(page.get_by_text('₹33,800').first).to_be_visible()
    shot(page, '07-booking')
    page.get_by_role('link', name='Invoice').click()
    expect(page.get_by_text('Invoice 001')).to_be_visible()
    expect(page.get_by_text('BALANCE DUE').first).to_be_visible()
    shot(page, '08-invoice-no-upi')

    # Settings: UPI id, then QR appears on invoice
    page.goto(f'http://127.0.0.1:{PORT}/#/settings')
    page.get_by_label('UPI ID').fill('not a upi')
    page.get_by_role('button', name='Save details').click()
    expect(page.locator('.toast')).to_contain_text('UPI ID')
    page.get_by_label('UPI ID').fill('priya@okaxis')
    page.get_by_role('button', name='Save details').click()
    expect(page.locator('.toast')).to_have_text('Settings saved')
    page.go_back()
    expect(page.get_by_role('img', name='UPI QR code')).to_be_visible()
    shot(page, '09-invoice-qr')

    # Persistence: reload keeps everything
    page.reload()
    page.goto(f'http://127.0.0.1:{PORT}/#/clients')
    expect(page.get_by_text('Meera Joshi')).to_be_visible()
    shot(page, '10-clients')

    # Calendar: week strip, month view across the year end, pick a day
    page.goto(f'http://127.0.0.1:{PORT}/#/diary')
    expect(page.get_by_text('December 2026').first).to_be_visible()
    page.get_by_role('button', name='Month').click()
    page.get_by_role('button', name='Next month').click()
    expect(page.get_by_text('January 2027').first).to_be_visible()
    page.get_by_role('button', name='Previous month').click()
    page.get_by_role('button', name='Thu, 10 Dec 2026').click()
    expect(page.get_by_text('Meera Joshi')).to_be_visible()
    shot(page, '11-diary')

    # Money: expense flow
    page.goto(f'http://127.0.0.1:{PORT}/#/money')
    page.get_by_role('button', name='Spent').click()
    page.get_by_role('button', name='Add expense').click()
    page.get_by_label('Amount (₹)').fill('1500')
    page.get_by_role('button', name='Save expense').click()
    expect(page.get_by_text('− ₹1,500')).to_be_visible()
    page.get_by_role('button', name='To collect').click()
    shot(page, '12-money')

    # Bad input never saves
    page.get_by_role('button', name='Spent').click()
    page.get_by_role('button', name='Add expense').click()
    page.get_by_label('Amount (₹)').fill('abc')
    page.get_by_role('button', name='Save expense').click()
    expect(page.locator('.toast')).to_contain_text('more than ₹0')
    ctx.close()

def random_mondays(browser):
    tz = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
    days = [datetime.datetime(2026, 12, 7, 6, 0, tzinfo=tz), datetime.datetime(2027, 5, 31, 23, 58, tzinfo=tz), datetime.datetime(2029, 12, 31, 0, 1, tzinfo=tz), datetime.datetime(2028, 2, 28, 12, 0, tzinfo=tz), datetime.datetime(2027, 3, 1, 8, 0, tzinfo=tz)]
    for when in days:
        ctx, page = new_page(browser, f'day {when.date()}', when=when)
        page.goto(f'http://127.0.0.1:{PORT}/')
        page.get_by_role('button', name='Try with sample data').click()
        expect(page.get_by_text('3 bookings')).to_be_visible()
        for route in ['#/diary', '#/clients', '#/money', '#/settings', '#/new']:
            page.goto(f'http://127.0.0.1:{PORT}/{route}')
            expect(page.get_by_text('This screen couldn’t open')).to_have_count(0)
            expect(page.locator('h1').first).to_be_visible()
        # Let a full minute pass while open (midnight rollover for 23:58)
        page.goto(f'http://127.0.0.1:{PORT}/#/')
        page.clock.run_for(3 * 60 * 1000)
        expect(page.locator('h1').first).to_be_visible()
        ctx.close()

def cloud_flow(browser):
    fake = FakeSupabase()
    ctx, page = new_page(browser, 'cloud')
    ctx.route(f'{SB}/**', fake.handle)
    page.goto(f'http://127.0.0.1:{PORT}/')
    page.get_by_label('Supabase project URL').fill('testproj.supabase.co')
    page.get_by_label('Anon public key').fill('anon-key-123')
    page.get_by_role('button', name='Connect').click()
    expect(page.get_by_role('heading', name='Welcome back')).to_be_visible()
    page.get_by_label('Email').fill('artist@example.com')
    page.get_by_label('Password').fill('wrong')
    page.get_by_role('button', name='Sign in').click()
    expect(page.get_by_text('Wrong email or password.')).to_be_visible()
    page.get_by_label('Password').fill('correct-horse')
    page.get_by_role('button', name='Sign in').click()
    expect(page.get_by_text('A free day')).to_be_visible()
    page.wait_for_timeout(800)
    assert 'settings' in fake.tables and len(fake.tables['settings']) == 1, 'settings row not uploaded'
    assert len(fake.tables.get('packages', {})) >= 6, 'default packages not uploaded'

    # Wait until the app files are saved for offline use
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null || (location.reload(), false)", timeout=15000) if False else None
    page.evaluate("navigator.serviceWorker.ready")
    page.reload()
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
    # Go offline, add a client and a booking; they must be kept and uploaded later
    ctx.set_offline(True)
    page.goto(f'http://127.0.0.1:{PORT}/#/clients/new')
    page.get_by_label('Name').fill('Offline Bride')
    page.get_by_role('button', name='Save client').click()
    expect(page.get_by_text('Offline Bride').first).to_be_visible()
    page.get_by_role('link', name='Book', exact=True).click()
    page.get_by_role('button', name=re.compile('^Wedding day, HD')).click()
    page.locator('.days .day').nth(5).click()
    page.get_by_role('button', name='4:00 AM').click()
    page.get_by_role('group', name='Advance').get_by_role('button').first.click()
    page.get_by_role('button', name='Confirm booking').click()
    expect(page.get_by_text('booking is in your diary')).to_be_visible()
    page.goto(f'http://127.0.0.1:{PORT}/#/')
    expect(page.locator('.banner.offline')).to_contain_text('saved on this phone')
    shot(page, '13-offline-banner')
    assert not any(t == 'clients' and fake.tables['clients'].get(i, {}).get('name') == 'Offline Bride' for t, i in fake.writes), 'uploaded while offline?'

    # Close and reopen the app while still offline: data must still be there
    page.reload()
    page.goto(f'http://127.0.0.1:{PORT}/#/clients')
    expect(page.get_by_text('Offline Bride')).to_be_visible()

    # Back online: everything uploads in order (client, booking, events, payment)
    ctx.set_offline(False)
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.wait_for_timeout(1500)
    names = [r.get('name') for r in fake.tables.get('clients', {}).values()]
    assert 'Offline Bride' in names, f'client not uploaded after reconnect: {names}'
    assert len(fake.tables.get('bookings', {})) == 1 and len(fake.tables.get('events', {})) == 1 and len(fake.tables.get('payments', {})) == 1, 'booking pieces missing on server'
    expect(page.locator('.banner')).to_have_count(0)

    # Server outage (503): changes wait, then upload
    fake.down = True
    page.goto(f'http://127.0.0.1:{PORT}/#/money')
    page.get_by_role('button', name='Spent').click()
    page.get_by_role('button', name='Add expense').click()
    page.get_by_label('Amount (₹)').fill('999')
    page.get_by_role('button', name='Save expense').click()
    page.wait_for_timeout(800)
    assert not fake.tables.get('expenses'), 'saved during outage?'
    fake.down = False
    page.goto(f'http://127.0.0.1:{PORT}/#/settings')
    page.get_by_role('button', name='Sync now').click()
    page.wait_for_timeout(1200)
    assert len(fake.tables.get('expenses', {})) == 1, 'expense not uploaded after outage'
    expect(page.get_by_text('Up to date')).to_be_visible()
    shot(page, '14-settings-synced')

    # A second phone signs in and sees the same data
    ctx2, page2 = new_page(browser, 'cloud-phone-2')
    ctx2.route(f'{SB}/**', fake.handle)
    page2.goto(f'http://127.0.0.1:{PORT}/')
    page2.get_by_label('Supabase project URL').fill('https://testproj.supabase.co')
    page2.get_by_label('Anon public key').fill('anon-key-123')
    page2.get_by_role('button', name='Connect').click()
    page2.get_by_label('Email').fill('artist@example.com')
    page2.get_by_label('Password').fill('correct-horse')
    page2.get_by_role('button', name='Sign in').click()
    page2.goto(f'http://127.0.0.1:{PORT}/#/clients')
    expect(page2.get_by_text('Offline Bride')).to_be_visible()
    ctx2.close()
    ctx.close()

def password_flows(browser):
    fake = FakeSupabase()
    ctx, page = new_page(browser, 'password')
    ctx.route(f'{SB}/**', fake.handle)
    page.goto(f'http://127.0.0.1:{PORT}/')
    page.get_by_label('Supabase project URL').fill('https://testproj.supabase.co')
    page.get_by_label('Anon public key').fill('anon-key-123')
    page.get_by_role('button', name='Connect').click()
    # Forgot password from the sign-in screen
    page.get_by_role('button', name='Forgot password?').click()
    expect(page.locator('.formerr')).to_contain_text('Type your email')
    page.get_by_label('Email').fill('artist@example.com')
    page.get_by_role('button', name='Forgot password?').click()
    expect(page.get_by_text('Check your email for a')).to_be_visible()
    assert getattr(fake, 'recover_requests', 0) == 1, 'reset email not requested'
    # Opening the link from the email
    now = int(time.time())
    import base64
    b64 = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    tok = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': '11111111-1111-4111-8111-111111111111', 'exp': now + 3600, 'role': 'authenticated', 'aud': 'authenticated'}) + '.sig'
    # A broken link shows a clear message instead of failing silently
    page.goto(f'http://127.0.0.1:{PORT}/#access_token=broken&refresh_token=x&type=recovery')
    expect(page.get_by_text('reset link has expired')).to_be_visible()
    page.goto(f'http://127.0.0.1:{PORT}/#access_token={tok}&expires_at={now+3600}&expires_in=3600&refresh_token=refresh&token_type=bearer&type=recovery')
    expect(page.get_by_role('heading', name='Choose a new password')).to_be_visible()
    page.get_by_label('New password').fill('newpass123')
    page.get_by_label('Type it again').fill('different1')
    page.get_by_role('button', name='Save new password').click()
    expect(page.locator('.formerr')).to_contain_text('don’t match')
    page.get_by_label('Type it again').fill('newpass123')
    page.get_by_role('button', name='Save new password').click()
    expect(page.get_by_text('A free day')).to_be_visible()
    assert getattr(fake, 'password_changes', 0) == 1, 'password not changed after reset link'
    assert 'access_token' not in page.url, 'token left in the address bar'
    # Change password from Settings while signed in
    page.goto(f'http://127.0.0.1:{PORT}/#/settings')
    page.get_by_role('button', name='Change password').click()
    page.get_by_label('New password').fill('short')
    page.get_by_label('Type it again').fill('short')
    page.get_by_role('button', name='Save password').click()
    expect(page.locator('.toast')).to_contain_text('8 characters')
    page.get_by_label('New password').fill('another-pass-9')
    page.get_by_label('Type it again').fill('another-pass-9')
    page.get_by_role('button', name='Save password').click()
    expect(page.locator('.toast')).to_have_text('Password changed')
    assert fake.password_changes == 2, 'password not changed from settings'
    ctx.close()

if __name__ == '__main__':
    import os
    os.makedirs(SHOTS, exist_ok=True)
    httpd = serve()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        check('Sample mode: full booking, payment, invoice, settings, diary, money', lambda: demo_flow(browser))
        check('Random Mondays, month ends, leap year, year end, midnight', lambda: random_mondays(browser))
        check('Cloud: sign-in, offline saves, reopen offline, reconnect, outage, second phone', lambda: cloud_flow(browser))
        check('Passwords: forgot-password email, reset link, change in Settings', lambda: password_flows(browser))
        browser.close()
    httpd.shutdown()
    for r in results:
        print(*r)
    for p in problems[:30]:
        print('PROBLEM', p)
    sys.exit(0 if all(r[0] == 'PASS' for r in results) and not problems else 1)
