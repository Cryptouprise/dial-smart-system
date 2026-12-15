/* Present flow, clicked through in two real (headless) browsers: rep on a desktop (1440x900) + homeowner on a phone (390x844, touch).
   Chief crew (present), 12/15. Run:  NODE_PATH=<dir with playwright@1.66.0>/node_modules node present.e2e.cjs [screenshotDir] [port]
   Starts tests/fake_server.py (the REAL doorboss_ai.py handler with Daily stubbed). Every non-local request is blocked except the /deck images,
   which come from a local copy (DECK_DIR env) when present. The Daily SDK is replaced by tests/fake-daily.js; the data channel is relayed by this script. */
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path'), fs = require('fs');
const HERE = __dirname, OUT = process.argv[2] || path.join(HERE, 'shots'), PORT = +(process.argv[3] || 8102), BASE = 'http://127.0.0.1:' + PORT;
const DECK_DIR = process.env.DECK_DIR || '';
fs.mkdirSync(OUT, { recursive: true });
const FAKE = fs.readFileSync(path.join(HERE, 'fake-daily.js'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const HARNESS = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>DoorBoss stand-in</title>
<style>html,body{margin:0;height:100%;background:#eef1f4;font-family:Arial}iframe{border:0;width:100%;height:100%}</style>
<iframe id="f" allow="camera; microphone; autoplay; display-capture" src="/call?o=${encodeURIComponent(BASE)}&embed=1"></iframe>
<script>window.__texts=[];addEventListener('message',e=>{const f=document.getElementById('f');if(e.source!==f.contentWindow)return;const m=e.data||{};
if(m.type==='ready')f.contentWindow.postMessage({type:'init',name:'Chase Fowler',client:'Maria Lopez',installer:'SunPro',consent:false,present:true},'${BASE}');
if(m.type==='textlink'){window.__texts.push(m);f.contentWindow.postMessage({type:'textlink-ok'},'${BASE}');}});</script>`;

async function setup(ctx, name) {
  await ctx.addInitScript(() => { try { localStorage.setItem('doorboss.callcode', 'test-call-code-123'); } catch (e) {} });
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== BASE) return route.abort();                                   // nothing leaves this machine
    if (u.pathname === '/vendor/daily-js-0.93.0.js') return route.fulfill({ contentType: 'application/javascript', body: FAKE });
    if (u.pathname === '/__harness') return route.fulfill({ contentType: 'text/html', body: HARNESS });
    const d = u.pathname.match(/^\/deck\/en\/(\d\d)\.jpg$/);
    if (d) { const f = DECK_DIR && path.join(DECK_DIR, d[1] + '.jpg'); if (f && fs.existsSync(f)) return route.fulfill({ contentType: 'image/jpeg', body: fs.readFileSync(f) }); return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="100%" height="100%" fill="#1f2d3d"/><text x="50%" y="50%" fill="#fff" font-size="90" text-anchor="middle">Deck slide ${d[1]}</text></svg>` }); }
    return route.continue();
  });
}
const pages = {};
async function relay(fromName, msg) { const to = fromName === 'rep' ? pages.home : pages.rep; if (!to) return; for (const f of to.frames()) { try { await f.evaluate(m => window.__fdIn && window.__fdIn(m), msg); } catch (e) {} } }

(async () => {
  const srv = spawn('python3', [path.join(HERE, 'fake_server.py'), String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stderr.on('data', () => {});
  await new Promise((res, rej) => { srv.stdout.on('data', d => { if (/listening|fake doorboss-ai/.test(String(d))) res(); }); setTimeout(() => rej(new Error('server did not start')), 8000); });
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // ---------- rep, desktop ----------
    const repCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }); await setup(repCtx, 'rep');
    await repCtx.exposeBinding('__fdOut', (src, m) => relay('rep', m));
    const rep = pages.rep = await repCtx.newPage(); rep.on('pageerror', e => { console.log('rep pageerror', e.message); fails++; });
    await rep.goto(BASE + '/__harness');
    const call = () => rep.frames().find(f => /\/call\?/.test(f.url()));
    await rep.waitForFunction(() => { const f = document.getElementById('f'); try { return f.contentDocument.getElementById('link').value.length > 10; } catch (e) { return false; } }, null, { timeout: 15000 });
    const cf = call();
    const link = await cf.$eval('#link', e => e.value);
    ok(/\/j\/[A-Za-z0-9_-]{12}$/.test(link), 'present mode: the homeowner link is our short /j/ link: ' + link);
    ok(await cf.$eval('#presD', e => e.open), 'Present panel opens by itself in the one-text flow');
    await sleep(600); await rep.screenshot({ path: path.join(OUT, '10-after-rep-desktop-room-ready.png') });
    await cf.click('#txtLink'); await sleep(300);
    const texts = await rep.evaluate(() => window.__texts);
    ok(texts.length === 1 && texts[0].body.includes(link) && /Hi Maria, it's Chase with Elite Solar Recovery/.test(texts[0].body), 'Text the link: DoorBoss gets a prefilled text: "' + (texts[0] && texts[0].body) + '"');

    // ---------- homeowner, phone ----------
    const homeCtx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await setup(homeCtx, 'home');
    await homeCtx.exposeBinding('__fdOut', (src, m) => relay('home', m));
    const home = pages.home = await homeCtx.newPage(); home.on('pageerror', e => { console.log('home pageerror', e.message); fails++; });
    await home.goto(link);
    ok(/\/join$/.test(home.url()), 'short link lands on /join and the pass is wiped from the address bar: ' + home.url());
    await home.screenshot({ path: path.join(OUT, '11-after-home-phone-tap-to-join.png') });
    await home.tap('#join');
    await home.waitForSelector('#live:not([hidden])'); await sleep(900);
    ok(await home.isVisible('#sNum'), 'homeowner sees the Your numbers slide right after joining');
    await home.screenshot({ path: path.join(OUT, '12-after-home-phone-joined-numbers-empty.png') });
    await cf.waitForFunction(() => /phone \(390×844, portrait\)/.test(document.getElementById('devLine').textContent), null, { timeout: 5000 });
    ok(true, 'rep console says: ' + await cf.$eval('#devLine', e => e.textContent));
    await rep.screenshot({ path: path.join(OUT, '13-after-rep-desktop-homeowner-on-phone.png') });

    // ---------- the interactive first slide ----------
    await cf.click('#pn_monthly_payment'); await sleep(250);
    ok(await home.$eval('#askBar', e => e.textContent).catch(() => '') === "What's your monthly solar payment?", 'tapping into a box puts the question on their screen');
    await cf.type('#pn_monthly_payment', '$289/mo', { delay: 40 }); await sleep(900);
    const big = await home.$eval('#sNum .big', e => e.textContent);
    ok(/\$289/.test(big), 'rep typed "$289/mo" -> homeowner screen shows ' + big.trim());
    await home.screenshot({ path: path.join(OUT, '14-after-home-phone-289-asked.png') });
    await rep.screenshot({ path: path.join(OUT, '15-after-rep-desktop-typing-289.png') });
    // the homeowner fills in their own electric bill
    await home.tap('[data-ans="utility_bill"]'); await home.fill('#shIn', '180'); await home.screenshot({ path: path.join(OUT, '16-after-home-phone-answers-themselves.png') }); await home.tap('#shGo'); await sleep(500);
    ok(await cf.$eval('#pn_utility_bill', e => e.value) === '180', 'homeowner typed 180 for the electric bill -> it lands in the rep\'s form');
    for (const [k, v] of [['promised_monthly', '150'], ['loan_balance', '41,000'], ['interest_rate', '6.99%'], ['loan_term_years', '25'], ['year_installed', '2021'], ['installer', 'SunPro Solar']]) { await cf.fill('#pn_' + k, v); await cf.dispatchEvent('#pn_' + k, 'input'); }
    await cf.click('#slidebar button[data-si="0"]'); await sleep(1200);
    const txt = await home.$eval('#sNum', e => e.innerText);
    ok(/\$469/.test(txt) && /\$319 more every month/.test(txt) && /more payments/.test(txt) && /SunPro Solar/.test(txt), 'full numbers slide: $469/mo, $319 more than told, payments left, installer');
    await home.screenshot({ path: path.join(OUT, '17-after-home-phone-numbers-full.png'), fullPage: false });
    await home.evaluate(() => document.getElementById('stage').scrollTo(0, 9999)); await sleep(200); await home.screenshot({ path: path.join(OUT, '18-after-home-phone-numbers-scrolled.png') });
    await rep.screenshot({ path: path.join(OUT, '19-after-rep-desktop-numbers-full.png') });

    // ---------- deck slides by index ----------
    await cf.click('#slidebar button[data-si="3"]'); await sleep(800);
    ok(await home.$eval('#slideImg', e => e.getAttribute('src')) === '/deck/en/03.jpg', 'rep picks slide 3 -> homeowner shows /deck/en/03.jpg natively');
    await home.screenshot({ path: path.join(OUT, '20-after-home-phone-deck-slide-3.png') });
    await rep.screenshot({ path: path.join(OUT, '21-after-rep-desktop-deck-slide-3.png') });

    // ---------- fallback: raw screen share, fit to width + pinch zoom ----------
    await cf.click('[data-pm="screen"]'); await sleep(1000);
    ok(await home.isVisible('#sScr') && await home.$eval('#scrWait', e => e.hidden), 'Share my screen -> homeowner shows the shared window fit to width');
    const vw = await home.$eval('#sv', e => e.getBoundingClientRect().width); ok(Math.abs(vw - 390) < 2, 'shared screen is exactly the phone width (' + vw + 'px)');
    await home.screenshot({ path: path.join(OUT, '22-after-home-phone-screenshare-fit.png') });
    // a pinch (two touch pointers moving apart) via CDP
    const cdp = await homeCtx.newCDPSession(home);
    const tp = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
    await tp('touchStart', [[170, 420], [220, 420]]); for (let i = 1; i <= 6; i++) await tp('touchMove', [[170 - i * 15, 420], [220 + i * 15, 420]]); await tp('touchEnd', []);
    await sleep(200); const tr = await home.$eval('#sv', e => e.style.transform);
    ok(/scale\((1\.[5-9]|[2-4])/.test(tr), 'pinch zoom on the shared screen: ' + tr);
    await home.screenshot({ path: path.join(OUT, '23-after-home-phone-screenshare-pinched.png') });
    await rep.screenshot({ path: path.join(OUT, '24-after-rep-desktop-screenshare.png') });
    await cf.click('[data-pm="native"]'); await cf.click('#slidebar button[data-si="0"]'); await sleep(600);

    // ---------- the phone turns sideways ----------
    await home.setViewportSize({ width: 844, height: 390 }); await sleep(900);
    ok(/844×390, landscape/.test(await cf.$eval('#devLine', e => e.textContent)), 'rep sees the homeowner turn the phone: ' + await cf.$eval('#devLine', e => e.textContent));
    await home.screenshot({ path: path.join(OUT, '25-after-home-phone-landscape.png') });
    await rep.screenshot({ path: path.join(OUT, '26-after-rep-desktop-preview-landscape.png') });

    // ---------- rep on a phone (DoorBoss docks the call on a phone too) ----------
    await rep.setViewportSize({ width: 390, height: 844 }); await sleep(500);
    await cf.evaluate(() => document.getElementById('presD').scrollIntoView()); await sleep(200);
    await rep.screenshot({ path: path.join(OUT, '27-after-rep-phone-present-panel.png') });

    // ---------- homeowner says no to the camera ----------
    const h2ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await setup(h2ctx, 'home2');
    await h2ctx.addInitScript(() => localStorage.setItem('fakeDenyCam', '1'));
    await h2ctx.exposeBinding('__fdOut', () => {});
    const h2 = await h2ctx.newPage(); await h2.goto(link); await h2.tap('#join'); await h2.waitForSelector('#live:not([hidden])'); await sleep(500);
    ok(/still see and hear your rep/.test(await h2.$eval('#note', e => e.textContent)), 'camera denied: they stay in, with a plain note');
    await h2.screenshot({ path: path.join(OUT, '28-after-home-phone-camera-denied.png') });
    // ---------- End inside the call window asks once (v1.24, integrate) ----------
    await cf.click('#end'); await sleep(300);
    ok(await cf.isVisible('#endAsk') && /End the video call\?/.test(await cf.textContent('#endAsk')), 'call window End asks to confirm (same words as the DoorBoss dock)');
    await rep.screenshot({ path: path.join(OUT, '30-after-rep-phone-end-confirm.png') });
    await cf.click('#eaNo'); await sleep(200);
    ok(!(await cf.isVisible('#endAsk')) && !/Call ended/.test(await cf.textContent('#stat')), 'Cancel keeps the call going');
    await cf.click('#end'); await sleep(200); await cf.click('#eaYes'); await sleep(800);
    ok(/Call ended/.test(await cf.textContent('#stat')), 'confirmed End ends the call');
    // ---------- an ended link ----------
    const h3 = await h2ctx.newPage(); await h3.goto(BASE + '/j/AAAAAAAAAAAA'); await sleep(200);
    ok(await h3.isVisible('#ended'), 'unknown / ended short link shows "This call link has ended"');
    await h3.screenshot({ path: path.join(OUT, '29-after-home-phone-link-ended.png') });
  } catch (e) { console.log('ERROR', e); fails++; }
  await browser.close(); srv.kill();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
