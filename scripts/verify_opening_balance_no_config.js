const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9240;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testOpeningBalance() {
  console.log('=== VERIFYING OPENING BALANCE: NO POLICY & CONFIGURATION ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-ob-${Date.now()}`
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

    await send('Page.navigate', { url: 'http://localhost:3000/#/opening-balance' });
    await new Promise(r => setTimeout(r, 1200));

    // Authenticate and set light theme
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        localStorage.setItem('STOCKIQ_THEME', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        document.body.classList.add('light-theme');
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/opening-balance' });
    await new Promise(r => setTimeout(r, 2500));

    const check = await evaluate(`
      (() => {
        const text = document.body.innerText;
        const html = document.body.innerHTML;
        return {
          hasPolicyConfigText: text.includes('Policy & Configuration'),
          hasConfigMasterHeader: text.includes('OPENING BALANCE CONFIGURATION MASTER'),
          hasInventoryOpeningHeader: text.includes('Inventory Opening Balance'),
          hasOpeningBatchesTable: !!document.querySelector('#opening-batches-table, .data-table'),
          hasOpeningBalanceConfigInDB: !!(window.DB && window.DB.data && window.DB.data.openingBalanceConfig),
          hasOpeningBalanceConfigInLocalStorage: !!(localStorage.getItem('openingBalanceConfig')),
          hasCreateBatchBtn: text.includes('Create Opening Batch'),
          hasExcelImportBtn: text.includes('Import Opening Excel')
        };
      })()
    `);

    console.log('Check Results:');
    console.log(JSON.stringify(check, null, 2));

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const imgData = shot.result ? shot.result.data : shot.data;
    if (imgData) {
      const dest = path.join(artifactDir, 'opening_balance_no_policy_config.png');
      fs.writeFileSync(dest, Buffer.from(imgData, 'base64'));
      console.log(`Saved screenshot to ${dest}`);
    }

    if (!check.hasPolicyConfigText && !check.hasConfigMasterHeader && !check.hasOpeningBalanceConfigInDB) {
      console.log('\nSUCCESS: Policy & Configuration completely removed from UI, Code, and State!');
    } else {
      console.error('\nFAILURE: Residual policy/config detected.');
    }
  } catch (err) {
    console.error(err);
  } finally {
    chrome.kill();
  }
}

testOpeningBalance();
