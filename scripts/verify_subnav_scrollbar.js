const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9237;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifySubNavScrollbarBothThemes() {
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1000,850',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-subnav-scroll-${Date.now()}`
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
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');

    await send('Page.navigate', { url: 'http://localhost:3000/#/item-categories' });
    await new Promise(r => setTimeout(r, 1200));

    // Authenticate and set light theme
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        localStorage.setItem('STOCKIQ_THEME', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/item-categories' });
    await new Promise(r => setTimeout(r, 1800));

    // Force data-theme="light"
    await evaluate(`
      (() => {
        document.documentElement.setAttribute('data-theme', 'light');
        if (window.App && typeof window.App.applyTheme === 'function') {
          window.App.applyTheme('light');
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Capture Light Mode Screenshot
    const shotLight = await send('Page.captureScreenshot', { format: 'png' });
    if (shotLight && shotLight.result && shotLight.result.data) {
      const shotLightPath = path.join(artifactDir, 'item_categories_scrollbar_light.png');
      fs.writeFileSync(shotLightPath, Buffer.from(shotLight.result.data, 'base64'));
      console.log('Saved Light Mode screenshot to:', shotLightPath);
    }

    // Switch to Dark Mode
    await evaluate(`
      (() => {
        localStorage.setItem('STOCKIQ_THEME', 'dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        if (window.App && typeof window.App.applyTheme === 'function') {
          window.App.applyTheme('dark');
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Capture Dark Mode Screenshot
    const shotDark = await send('Page.captureScreenshot', { format: 'png' });
    if (shotDark && shotDark.result && shotDark.result.data) {
      const shotDarkPath = path.join(artifactDir, 'item_categories_scrollbar_dark.png');
      fs.writeFileSync(shotDarkPath, Buffer.from(shotDark.result.data, 'base64'));
      console.log('Saved Dark Mode screenshot to:', shotDarkPath);
    }

    ws.close();
  } catch (err) {
    console.error('Error during scrollbar verification:', err);
  } finally {
    chrome.kill();
  }
}

verifySubNavScrollbarBothThemes();
