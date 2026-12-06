const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9266;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function testConditionsAndMessages() {
  console.log('=== TEST ADJUSTMENT CONDITIONS AND MESSAGES ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-cond-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1500,950',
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
      if (res.result && res.result.exceptionDetails) {
        console.error('JS exception:', res.result.exceptionDetails);
      }
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    async function capture(filename) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const shotPath = path.join(artifactDir, filename);
      fs.writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
      console.log(`Saved screenshot: ${filename}`);
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });

    // Wait for view-container to have content and AdjustmentsModule to be fully loaded
    for (let i = 0; i < 30; i++) {
      await delay(500);
      const readyState = await evaluate(`
        (() => {
          const container = document.getElementById('view-container');
          const isDbReady = !!(window.DB && window.DB.data && window.AdjustmentsModule);
          return {
            isDbReady,
            containerLen: container ? container.innerHTML.length : 0
          };
        })()
      `);
      if (readyState && readyState.isDbReady && readyState.containerLen > 300) break;
    }

    // Open modal
    console.log('Opening modal...');
    await evaluate(`
      (() => {
        window.AdjustmentsModule.showNewAdjustmentModal();
      })()
    `);
    await delay(800);

    // Setup mock balance matching the modal's selected warehouse
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        for (let i = bals.length - 1; i >= 0; i--) {
          if (bals[i].item_id === 'ITEM-2W-001' && (bals[i].warehouse_id === storeId || !bals[i].warehouse_id)) {
            bals.splice(i, 1);
          }
        }
        bals.push({
          id: 'BAL-TEST-3',
          warehouse_id: storeId,
          store_id: storeId,
          item_id: 'ITEM-2W-001',
          item_code: 'ITEM-2W-001',
          batch_number: 'LOT-GEN',
          batch_no: 'LOT-GEN',
          on_hand: 3,
          available: 3,
          valuation_rate: 100
        });
        if (typeof window.DB.saveData === 'function') window.DB.saveData();

        const row = window.AdjustmentsModule.modalItems[0];
        row.item_id = 'ITEM-2W-001';
        row.batch_number = 'LOT-GEN';
        row.direction = 'DECREASE';
        row.quantity = '12';
        window.AdjustmentsModule.renderModalItemsRows();
      })()
    `);
    await delay(500);

    // Case 1a: Decrease 12 > 3 (Decreasing more than available)
    const c1a = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const msgEl = document.getElementById('row-msg-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          msg: msgEl ? msgEl.innerText.trim() : null,
          res: resEl ? resEl.innerText.trim() : null,
          btnDisabled: submitBtn ? submitBtn.disabled : null,
          btnTitle: submitBtn ? submitBtn.title : null
        };
      })()
    `);
    console.log('Case 1a (Decrease 12 > 3):', JSON.stringify(c1a, null, 2));
    await capture('screen_adj_decrease_more_than_available.png');

    // Case 1b: Decrease 3 == 3 (Matching user screenshot)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'quantity', '3');
      })()
    `);
    await delay(500);
    const c1b = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const msgEl = document.getElementById('row-msg-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          msg: msgEl ? msgEl.innerText.trim() : null,
          res: resEl ? resEl.innerText.trim() : null,
          btnDisabled: submitBtn ? submitBtn.disabled : null
        };
      })()
    `);
    console.log('Case 1b (Decrease 3 == 3):', JSON.stringify(c1b, null, 2));
    await capture('screen_adj_decrease_equal_available.png');

    // Case 1c: Decrease 2 < 3 (Valid decrease)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'quantity', '2');
      })()
    `);
    await delay(500);
    const c1c = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const msgEl = document.getElementById('row-msg-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          msg: msgEl ? msgEl.innerText.trim() : null,
          res: resEl ? resEl.innerText.trim() : null,
          btnDisabled: submitBtn ? submitBtn.disabled : null
        };
      })()
    `);
    console.log('Case 1c (Decrease 2 < 3):', JSON.stringify(c1c, null, 2));
    await capture('screen_adj_decrease_less_than_available.png');

    // Case 2a: Increase 2 < 3 (Increasing less than available - condition error)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'direction', 'INCREASE');
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'quantity', '2');
      })()
    `);
    await delay(500);
    const c2a = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const msgEl = document.getElementById('row-msg-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          msg: msgEl ? msgEl.innerText.trim() : null,
          res: resEl ? resEl.innerText.trim() : null,
          btnDisabled: submitBtn ? submitBtn.disabled : null,
          btnTitle: submitBtn ? submitBtn.title : null
        };
      })()
    `);
    console.log('Case 2a (Increase 2 < 3):', JSON.stringify(c2a, null, 2));
    await capture('screen_adj_increase_less_than_available.png');

    // Case 2b: Increase 5 >= 3 (Valid increase)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'quantity', '5');
      })()
    `);
    await delay(500);
    const c2b = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const msgEl = document.getElementById('row-msg-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          msg: msgEl ? msgEl.innerText.trim() : null,
          res: resEl ? resEl.innerText.trim() : null,
          btnDisabled: submitBtn ? submitBtn.disabled : null
        };
      })()
    `);
    console.log('Case 2b (Increase 5 >= 3):', JSON.stringify(c2b, null, 2));
    await capture('screen_adj_increase_more_than_available.png');

    ws.close();
  } finally {
    chrome.kill();
  }
}

testConditionsAndMessages().catch(console.error);
