const { chromium } = require('playwright'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const T = '/workspace/d2d/wt-dss-call-window/docs/wholesale/doorboss-call/tests', BASE = 'http://127.0.0.1:8102', OUT = '/workspace/d2d/screenshots-review/present';
const FAKE = fs.readFileSync(T + '/fake-daily.js', 'utf8');
const H = `<!doctype html><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe id="f" src="/call?o=${encodeURIComponent(BASE)}&embed=1"></iframe><script>addEventListener('message',e=>{const f=document.getElementById('f');if(e.source!==f.contentWindow)return;if((e.data||{}).type==='ready')f.contentWindow.postMessage({type:'init',name:'Chase Fowler',client:'Maria Lopez',consent:false},'${BASE}');});</script>`;
(async () => {
  const srv = spawn('python3', [T + '/fake_server.py', '8102'], { env: Object.assign({}, process.env, { DOORBOSS_STATIC: '/tmp/present-old' }), stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise(r => srv.stdout.on('data', r));
  const b = await chromium.launch();
  for (const [k, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp, isMobile: k === 'phone', hasTouch: k === 'phone' });
    await ctx.addInitScript(() => localStorage.setItem('doorboss.callcode', 'test-call-code-123')); await ctx.exposeBinding('__fdOut', () => {});
    await ctx.route('**/*', r => { const u = new URL(r.request().url()); if (u.origin !== BASE) return r.abort(); if (u.pathname === '/vendor/daily-js-0.93.0.js') return r.fulfill({ contentType: 'application/javascript', body: FAKE }); if (u.pathname === '/__h') return r.fulfill({ contentType: 'text/html', body: H }); return r.continue(); });
    const p = await ctx.newPage(); await p.goto(BASE + '/__h'); await p.waitForTimeout(2500);
    await p.screenshot({ path: OUT + '/01-before-rep-call-window-' + k + '.png' }); await ctx.close();
  }
  await b.close(); srv.kill();
})();
