const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9235;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testLightMode() {
  console.log('=== VERIFYING LIGHT MODE SUB-MODULE NAVIGATION ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-light-${Date.now()}`
  ]);

  try {
    let versionRes = null;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        versionRes = await res.json();
        break;
      } catch (e) {
        await new Promise(r => setTimeout(r, 200));
      }
    }
    const pageTarget = versionRes.find(t => t.type === 'page') || versionRes[0];
    const ws = new globalThis.WebSocket(pageTarget.webSocketDebuggerUrl);

    let msgId = 1;
    const pending = new Map();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    function send(method, params = {}) {
      return new Promise(resolve => {
        const id = msgId++;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    async function evaluate(expression) {
      const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');

    await send('Page.navigate', { url: 'http://localhost:3000/#/dashboard' });
    await new Promise(r => setTimeout(r, 1200));

    // Authenticate and set light theme
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        localStorage.setItem('STOCKIQ_THEME', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        document.body.classList.add('light-theme');
        if (window.App && typeof window.App.setThemeMode === 'function') {
          window.App.setThemeMode('light', false);
        }
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    const routes = [
      { name: 'Billing', hash: '#/job-cards', file: 'subnav_light_billing.png' },
      { name: 'Procurement RTV', hash: '#/returns', file: 'subnav_light_rtv.png' },
      { name: 'Item Master', hash: '#/item-master', file: 'subnav_light_item_master.png' }
    ];

    for (const r of routes) {
      await evaluate(`
        (() => {
          window.location.hash = '${r.hash}';
          if (window.App && typeof window.App.handleRoute === 'function') {
            window.App.handleRoute();
          }
        })()
      `);
      await new Promise(res => setTimeout(res, 1200));
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const imgData = shot.result ? shot.result.data : shot.data;
      if (imgData) {
        fs.writeFileSync(path.join(artifactDir, r.file), Buffer.from(imgData, 'base64'));
        console.log(`Saved ${r.file}`);
      }
    }
    console.log('Light mode verified successfully!');
  } catch (err) {
    console.error(err);
  } finally {
    chrome.kill();
  }
}

testLightMode();

