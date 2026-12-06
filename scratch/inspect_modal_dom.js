const { spawn } = require('child_process');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, [
  '--headless=new',
  '--remote-debugging-port=9241',
  '--disable-gpu',
  '--no-sandbox',
  '--window-size=1600,1050',
  '--no-first-run',
  '--no-default-browser-check',
  `--user-data-dir=${process.env.TEMP}\\ch-inspect-${Date.now()}`
]);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1200);
  const res = await fetch('http://127.0.0.1:9241/json');
  const targets = await res.json();
  const ws = new globalThis.WebSocket(targets[0].webSocketDebuggerUrl);

  let id = 1;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  await new Promise(r => { ws.onopen = r; });

  function send(method, params = {}) {
    return new Promise(resolve => {
      const mid = id++;
      pending.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
  }

  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
  await delay(2500);

  // Authenticate
  await evaluate(`
    (() => {
      const users = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('users') || []) : [];
      const admin = users.find(u => u.username === 'pravin' || u.role_id === 'ROLE-001') || users[0];
      if (admin && window.State && typeof window.State.login === 'function') {
        window.State.login(admin.id, 'PLANT-01');
      }
    })()
  `);
  await delay(1000);

  await evaluate(`
    (() => {
      window.AdjustmentsModule.showNewAdjustmentModal();
    })()
  `);
  await delay(800);

  const domInfo = await evaluate(`
    (() => {
      const container = document.getElementById('global-modal-container');
      const header = container?.querySelector('.modal-header');
      const body = document.getElementById('global-modal-body');
      const form = document.getElementById('new-adj-form');
      const voucherCard = form?.children[1]; // after style tag
      const lineItemsCard = form?.children[2];
      
      const getBox = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        return {
          top: r.top,
          bottom: r.bottom,
          height: r.height,
          padding: cs.padding,
          margin: cs.margin,
          gap: cs.gap
        };
      };

      return {
        container: getBox(container),
        header: getBox(header),
        body: getBox(body),
        form: getBox(form),
        firstChild: form?.children[0]?.tagName,
        formChildren: Array.from(form?.children || []).map(c => ({
          tagName: c.tagName,
          className: c.className,
          box: getBox(c)
        }))
      };
    })()
  `);

  console.log('DOM Info:', JSON.stringify(domInfo, null, 2));

  ws.close();
  chrome.kill();
})();
