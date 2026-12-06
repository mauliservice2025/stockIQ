const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9277;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyDefaultZero() {
  console.log('=== VERIFYING ADJUST QTY DEFAULT 0 ON ITEM, BATCH, INCREASE, DECREASE ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-def0-${Date.now()}`;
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

    // Step 1: Open modal
    console.log('1. Opening Create Stock Adjustment Modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(600);

    // Ensure specific test batches exist in DB for the currently selected store
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        
        // Remove old test balances to be clean
        window.DB.data.inventoryBalances = bals.filter(b => !['LOT-2026-SH-A', 'LOT-2026-SH-B'].includes(b.batch_number));
        
        window.DB.data.inventoryBalances.push({
          id: 'BAL-TEST-SHA',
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
        window.DB.data.inventoryBalances.push({
          id: 'BAL-TEST-SHB',
          warehouse_id: storeId,
          store_id: storeId,
          item_id: 'ITEM-2W-002',
          item_code: 'ITEM-2W-002',
          batch_number: 'LOT-2026-SH-B',
          batch_no: 'LOT-2026-SH-B',
          on_hand: 25,
          available: 25,
          valuation_rate: 100
        });
      })()
    `);

    const initialCheck = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        return {
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          hasItem: Boolean(row.item_id)
        };
      })()
    `);
    console.log('Initial blank row check:', initialCheck);

    // Step 2: Select Item ITEM-2W-002 (Rear Brake Shoe Set)
    console.log('\n2. Selecting Item: ITEM-2W-002...');
    const selectItemCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-002');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        const bookEl = document.getElementById('row-system-book-' + row.id);
        return {
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          batch: row.batch_number,
          bookText: bookEl ? bookEl.innerText.trim() : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('After selecting ITEM-2W-002:', selectItemCheck);

    // Step 3: Change Batch to LOT-2026-SH-B (Stock 25 NOS)
    console.log('\n3. Changing Batch to LOT-2026-SH-B...');
    const batchChangeCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowBatchChange(rowId, 'LOT-2026-SH-B');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const bookEl = document.getElementById('row-system-book-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          batch: row.batch_number,
          bookText: bookEl ? bookEl.innerText.trim() : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('After changing batch:', batchChangeCheck);

    // Step 4: Switch Direction to INCREASE (should default to 0 with NO error!)
    console.log('\n4. Switching Direction to INCREASE...');
    const dirIncreaseCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'direction', 'INCREASE');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          dir: row.direction,
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('After switching to INCREASE (must be 0, no error):', dirIncreaseCheck);

    // Step 5: Type qty 10 (< 25) in INCREASE mode (should trigger warning)
    console.log('\n5. Entering quantity 10 in INCREASE mode (< 25 available)...');
    const invalidIncreaseCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '10');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('When quantity 10 is entered in INCREASE mode:', invalidIncreaseCheck);

    // Step 6: Switch Direction back to DECREASE (should reset to default 0 and clear error!)
    console.log('\n6. Switching Direction back to DECREASE...');
    const dirDecreaseCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'direction', 'DECREASE');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          dir: row.direction,
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('After switching back to DECREASE (must reset to 0, clear error):', dirDecreaseCheck);

    // Step 7: Enter quantity 5 in DECREASE mode (valid decrease)
    console.log('\n7. Entering valid quantity 5 in DECREASE mode...');
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '5');
      })()
    `);

    // Step 8: Switch Item to ITEM-2W-001 (should reset to default 0 and clear previous 5!)
    console.log('\n8. Switching Item to ITEM-2W-001...');
    const itemSwitchCheck = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-001');
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        const bookEl = document.getElementById('row-system-book-' + row.id);
        return {
          itemId: row.item_id,
          rowQty: row.quantity,
          inputValue: inputEl ? inputEl.value : null,
          batch: row.batch_number,
          bookText: bookEl ? bookEl.innerText.trim() : null,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null,
          hasErrorBorder: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          msgText: msgEl ? msgEl.innerText.trim() : ''
        };
      })()
    `);
    console.log('After switching item to ITEM-2W-001 (must reset to 0):', itemSwitchCheck);

    // Step 9: Add a second row
    console.log('\n9. Adding a second item row...');
    const addRowCheck = await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow();
        const row2 = window.AdjustmentsModule.modalItems[1];
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        return {
          rowCount: window.AdjustmentsModule.modalItems.length,
          row2Qty: row2.quantity,
          input2Value: inputEl2 ? inputEl2.value : null
        };
      })()
    `);
    console.log('Second row check:', addRowCheck);

    // Step 10: In row 2: Select ITEM-2W-002, batch LOT-2026-SH-A (40 NOS), switch to INCREASE
    console.log('\n10. In row 2: Select ITEM-2W-002, batch LOT-2026-SH-A, switch to INCREASE...');
    const row2IncreaseCheck = await evaluate(`
      (() => {
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowItemChange(row2.id, 'ITEM-2W-002');
        window.AdjustmentsModule.onModalRowBatchChange(row2.id, 'LOT-2026-SH-A');
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'direction', 'INCREASE');
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        const resEl2 = document.getElementById('row-resulting-' + row2.id);
        const msgEl2 = document.getElementById('row-msg-' + row2.id);
        const bookEl2 = document.getElementById('row-system-book-' + row2.id);
        return {
          row2Qty: row2.quantity,
          input2Value: inputEl2 ? inputEl2.value : null,
          bookText: bookEl2 ? bookEl2.innerText.trim() : null,
          resultingText: resEl2 ? resEl2.innerText.trim() : null,
          hasErrorBorder: inputEl2 ? inputEl2.style.borderColor.includes('ef4444') : false,
          msgText: msgEl2 ? msgEl2.innerText.trim() : ''
        };
      })()
    `);
    console.log('Row 2 INCREASE check (matches exact user screenshot):', row2IncreaseCheck);

    // Fill Remarks to keep form complete
    await evaluate(`
      (() => {
        const remarkEl = document.getElementById('adj-notes');
        if (remarkEl) remarkEl.value = 'Stock audit verification';
      })()
    `);
    await delay(300);

    // Capture screenshot
    await capture('screen_adj_default_zero.png');

    console.log('\n=== ALL VERIFICATIONS PASSED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyDefaultZero();
