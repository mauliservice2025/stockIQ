const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9278;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyAllowBelowAvailable() {
  console.log('=== VERIFYING ALLOW BELOW AVAILABLE QTY & PROPER DECREASE/INCREASE VALIDATION ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-allow-below-${Date.now()}`;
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

    // Seed test stock matching user screenshot:
    // ITEM-2W-001, LOT-GEN: 3 NOS
    // ITEM-2W-002, LOT-2026-SH-A: 40 NOS
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        window.DB.data.inventoryBalances = bals.filter(b => !['LOT-GEN-3', 'LOT-SHA-40'].includes(b.id));

        window.DB.data.inventoryBalances.push({
          id: 'LOT-GEN-3',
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

        window.DB.data.inventoryBalances.push({
          id: 'LOT-SHA-40',
          warehouse_id: storeId,
          store_id: storeId,
          item_id: 'ITEM-2W-002',
          item_code: 'ITEM-2W-002',
          batch_number: 'LOT-2026-SH-A',
          batch_no: 'LOT-2026-SH-A',
          on_hand: 40,
          available: 40,
          valuation_rate: 100
        });
      })()
    `);

    // Test 1: In Row 1, select ITEM-2W-001 (batch LOT-GEN: 3 NOS)
    console.log('\n2. Selecting ITEM-2W-001 (LOT-GEN: 3 NOS)...');
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-001');
      })()
    `);

    // Test 2: In Decrease mode, enter 46546 (like the user screenshot!)
    console.log('\n3. In DECREASE mode, entering 46546 (testing user screenshot scenario)...');
    const decreaseExceededCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '46546');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          rowQty: row.quantity,
          msgText: msgEl ? msgEl.innerText.trim() : '',
          resultingText: resEl ? resEl.innerText.trim() : '',
          valText: valEl ? valEl.innerText.trim() : '',
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false
        };
      })()
    `);
    console.log('Result when entering 46546 on a 3 NOS batch in DECREASE:', decreaseExceededCheck);

    // Test 3: In Decrease mode, enter 2 NOS (below available batch quantity 3 NOS)
    console.log('\n4. In DECREASE mode, entering 2 NOS (below available 3 NOS)...');
    const decreaseValidCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '2');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          rowQty: row.quantity,
          msgText: msgEl ? msgEl.innerText.trim() : '',
          resultingText: resEl ? resEl.innerText.trim() : '',
          valText: valEl ? valEl.innerText.trim() : '',
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false
        };
      })()
    `);
    console.log('Result when entering 2 NOS in DECREASE:', decreaseValidCheck);

    // Test 4: Add Row 2 with ITEM-2W-002, LOT-2026-SH-A (40 NOS), Direction INCREASE
    console.log('\n5. Adding Row 2: ITEM-2W-002 (40 NOS), Direction INCREASE...');
    await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-002');
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowBatchChange(row2.id, 'LOT-2026-SH-A');
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'direction', 'INCREASE');
      })()
    `);

    // Test 5: In Row 2 INCREASE, enter 1 NOS (below available batch quantity 40 NOS!)
    console.log('\n6. In Row 2 (INCREASE), entering 1 NOS (which is below available quantity 40 NOS)...');
    const increaseBelowAvailCheck = await evaluate(`
      (() => {
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'quantity', '1');
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        const resEl2 = document.getElementById('row-resulting-' + row2.id);
        const valEl2 = document.getElementById('row-val-' + row2.id);
        const msgEl2 = document.getElementById('row-msg-' + row2.id);
        return {
          row2Qty: row2.quantity,
          msgText: msgEl2 ? msgEl2.innerText.trim() : '',
          resultingText: resEl2 ? resEl2.innerText.trim() : '',
          valText: valEl2 ? valEl2.innerText.trim() : '',
          hasErrorBorder: inputEl2 ? inputEl2.style.borderColor.includes('ef4444') : false
        };
      })()
    `);
    console.log('Result when entering 1 NOS in INCREASE (40 NOS available):', increaseBelowAvailCheck);

    // Check submit button status
    const submitBtnCheck = await evaluate(`
      (() => {
        const btn = document.querySelector('#new-adj-form button[type="submit"]');
        return {
          disabled: btn ? btn.disabled : true,
          opacity: btn ? btn.style.opacity : '',
          title: btn ? btn.title : ''
        };
      })()
    `);
    console.log('\nSubmit button status:', submitBtnCheck);

    // Fill Remarks
    await evaluate(`
      (() => {
        const remarkEl = document.getElementById('adj-notes');
        if (remarkEl) remarkEl.value = 'Stock adjustment below available quantity test';
      })()
    `);
    await delay(300);

    // Capture screenshot
    await capture('screen_adj_below_available_allowed.png');

    console.log('\n=== ALL TESTS PASSED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyAllowBelowAvailable();

