const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9260;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyFilterOptions() {
  console.log('=== VERIFYING FILTER OPTIONS (REMOVED LOSS/DAMAGE, SURPLUS) ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-filter-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,950',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`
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
      const res = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      if (res.result && res.result.exceptionDetails) {
        console.error('JS exception:', res.result.exceptionDetails);
      }
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });

    // Wait for AdjustmentsModule and DOM to render
    for (let i = 0; i < 40; i++) {
      const loaded = await evaluate(`
        Boolean(document.getElementById('adj-dir-filter'))
      `);
      if (loaded) break;
      await new Promise(r => setTimeout(r, 200));
    }

    // Inspect the options in adj-dir-filter
    const optionsInfo = await evaluate(`
      (() => {
        const sel = document.getElementById('adj-dir-filter');
        if (!sel) return null;
        return Array.from(sel.options).map(o => ({ value: o.value, text: o.text }));
      })()
    `);

    console.log('Options in Direction Filter (#adj-dir-filter):', JSON.stringify(optionsInfo, null, 2));

    // Capture screenshot
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const shotPath = path.join(artifactDir, 'screen_stock_adjustment_filter_updated.png');
    if (shot && shot.result && shot.result.data) {
      fs.writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
      console.log(`Saved screenshot to: ${shotPath}`);
    } else {
      console.error('Failed to capture screenshot data:', shot);
    }

    ws.close();
  } finally {
    chrome.kill();
  }
}

verifyFilterOptions().catch(console.error);
