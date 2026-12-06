const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9284;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function captureFocusedShots() {
  const userDataDir = `${process.env.TEMP}\\chrome-test-hr-shots-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1050',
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
        await delay(200);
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
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    async function capture(filename) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const data = (shot.result && shot.result.data) || shot.data;
      const shotPath = path.join(artifactDir, filename);
      fs.writeFileSync(shotPath, Buffer.from(data, 'base64'));
      console.log(`Saved screenshot: ${filename}`);
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/role-permissions' });
    await delay(3000);

    // Switch to USR-001 (Superadmin)
    await evaluate(`window.State.switchSimulatedUser('USR-001')`);
    await delay(500);

    // Ensure HR category is filtered
    await evaluate(`(() => {
      window.UserManagementModule.filterSubModulesByCategory('Human Resources (HR)');
      window.UserManagementModule.selectRoleForMatrix('ROLE-TECHNICIAN');
    })()`);
    await delay(1200);

    await capture('screen_hr_permissions_matrix_hr_category.png');

    // Also switch persona to USR-113 (Seema Patil) and navigate to #/hr to show the restricted access ribbon and sidebar
    await evaluate(`(() => {
      window.State.switchSimulatedUser('USR-113');
    })()`);
    await delay(1000);

    await send('Page.navigate', { url: 'http://localhost:3000/#/hr' });
    await delay(2000);

    await capture('screen_hr_role_based_access_view.png');

    console.log('Focused screenshots captured successfully!');
  } catch (e) {
    console.error('Error:', e);
  } finally {
    try { chrome.kill(); } catch (_) {}
    process.exit(0);
  }
}

captureFocusedShots();

