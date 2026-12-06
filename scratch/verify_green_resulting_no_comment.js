const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9283;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyGreenResultingNoComment() {
  console.log('=== VERIFYING REMOVED COMMENT AND GREEN RESULTING STOCK ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-green-res-${Date.now()}`;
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

    for (let i = 0; i < 30; i++) {
      await delay(500);
      const isReady = await evaluate(`Boolean(window.AdjustmentsModule && document.getElementById('view-container')?.innerHTML?.length > 300)`);
      if (isReady) break;
    }

    // Open modal
    console.log('1. Opening Create Stock Adjustment Modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(600);

    // Setup exact user scenario:
    // Item: ITEM-2W-003, Batch: abc21 (Stock: 74 NOS)
    console.log('2. Setting up Item: ITEM-2W-003, Batch: abc21 (74 NOS)...');
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        window.DB.data.inventoryBalances = bals.filter(b => b.id !== 'BAL-ENG-ABC21');

        window.DB.data.inventoryBalances.push({
          id: 'BAL-ENG-ABC21',
          warehouse_id: storeId,
          store_id: storeId,
          item_id: 'ITEM-2W-003',
          item_code: 'ITEM-2W-003',
          batch_number: 'abc21',
          batch_no: 'abc21',
          on_hand: 74,
          available: 74,
          valuation_rate: 100
        });

        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowItemChange(row.id, 'ITEM-2W-003');
        window.AdjustmentsModule.onModalRowBatchChange(row.id, 'abc21');
        window.AdjustmentsModule.onModalRowFieldChange(row.id, 'direction', 'INCREASE');
      })()
    `);

    // Type 999 into Adjust Qty
    console.log('3. Typing 999 into Adjust Qty...');
    const resultCheck = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '999';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);

        const resEl = document.getElementById('row-resulting-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        const spanEl = resEl ? resEl.querySelector('span') : null;

        return {
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          msgText: msgEl ? msgEl.innerText.trim() : null,
          msgDisplay: msgEl ? window.getComputedStyle(msgEl).display : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          resultingHtml: resEl ? resEl.innerHTML : null,
          spanColor: spanEl ? window.getComputedStyle(spanEl).color : null
        };
      })()
    `);
    console.log('Row check results:', resultCheck);

    // Capture screenshot matching user image
    await delay(300);
    await capture('screen_adj_resulting_green_no_comment.png');

    console.log('\n=== VERIFICATION FINISHED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyGreenResultingNoComment();

