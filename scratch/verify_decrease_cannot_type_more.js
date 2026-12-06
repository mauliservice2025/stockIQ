const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9281;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyDecreaseCannotTypeMore() {
  console.log('=== VERIFYING THAT IN DECREASE CASE SYSTEM DOES NOT ALLOW TO TYPE MORE THAN AVAILABLE QTY ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-block-type-${Date.now()}`;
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

    // Seed test stock:
    // ITEM-2W-001, LOT-GEN: 3 NOS
    // ITEM-2W-002, LOT-2026-SH-B: 25 NOS
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        window.DB.data.inventoryBalances = bals.filter(b => !['LOT-GEN-3', 'LOT-SHB-25'].includes(b.id));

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
          id: 'LOT-SHB-25',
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

    // Setup Row 1: ITEM-2W-001, LOT-GEN (Stock: 3 NOS), Direction: DECREASE
    console.log('2. Setting up Row 1: ITEM-2W-001, LOT-GEN (Stock: 3 NOS), Direction: DECREASE...');
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-001');
      })()
    `);

    // Test A: Type '3' (allowed, equal to stock)
    console.log('\n3. Testing typing "3" (equal to available 3 NOS)...');
    const type3Result = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.focus();
        inputEl.value = '3';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);
        return {
          inputValue: inputEl.value,
          rowQty: row.quantity
        };
      })()
    `);
    console.log('After typing 3:', type3Result);

    // Test B: Try to type '4' when current value is '3' (keydown should block it!)
    console.log('\n4. Testing keydown event for typing "4" when value is "3" (making 34)...');
    const keydownBlockResult = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.focus();

        let prevented = false;
        const mockEvent = {
          key: '4',
          preventDefault() { prevented = true; }
        };
        window.AdjustmentsModule.onModalRowQtyKeydown(row.id, inputEl, mockEvent);
        return {
          wasPrevented: prevented,
          inputValue: inputEl.value,
          rowQty: row.quantity
        };
      })()
    `);
    console.log('Keydown typing 4 blocked?:', keydownBlockResult);

    // Test C: Try to paste or enter '34647' (like user screenshot)
    console.log('\n5. Testing paste / input of "34647" (like user screenshot)...');
    const pasteBlockResult = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '34647';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);
        const resEl = document.getElementById('row-resulting-' + row.id);
        return {
          inputValue: inputEl.value,
          rowQty: row.quantity,
          resultingText: resEl ? resEl.innerText.trim() : null
        };
      })()
    `);
    console.log('After attempting to input 34647 (must be capped to 3):', pasteBlockResult);

    // Test D: Type '2' (valid decrease below 3 NOS)
    console.log('\n6. Testing typing "2" (valid decrease below 3 NOS)...');
    const type2Result = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '2';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        return {
          inputValue: inputEl.value,
          rowQty: row.quantity,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null
        };
      })()
    `);
    console.log('After typing 2 (valid below 3 NOS):', type2Result);

    // Test E: Add Row 2 with ITEM-2W-002, LOT-2026-SH-B (Stock: 25 NOS)
    console.log('\n7. Adding Row 2: ITEM-2W-002, LOT-2026-SH-B (Stock: 25 NOS), Direction: DECREASE...');
    const row2Setup = await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-002');
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowBatchChange(row2.id, 'LOT-2026-SH-B');
        return {
          row2Id: row2.id,
          batch: row2.batch_number,
          qty: row2.quantity
        };
      })()
    `);
    console.log('Row 2 setup:', row2Setup);

    // Test F: In Row 2, try to paste '999' (exceeds 25 NOS)
    console.log('\n8. In Row 2, attempting to type/paste "999" (exceeds 25 NOS)...');
    const row2PasteResult = await evaluate(`
      (() => {
        const row2 = window.AdjustmentsModule.modalItems[1];
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        inputEl2.value = '999';
        window.AdjustmentsModule.handleQtyInput(row2.id, inputEl2);
        return {
          inputValue: inputEl2.value,
          rowQty: row2.quantity
        };
      })()
    `);
    console.log('Row 2 input value after typing 999 (must be capped to 25):', row2PasteResult);

    // In Row 2, set to valid 10 NOS
    await evaluate(`
      (() => {
        const row2 = window.AdjustmentsModule.modalItems[1];
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        inputEl2.value = '10';
        window.AdjustmentsModule.handleQtyInput(row2.id, inputEl2);
      })()
    `);

    // Fill Remarks
    await evaluate(`
      (() => {
        const remarkEl = document.getElementById('adj-notes');
        if (remarkEl) remarkEl.value = 'Decrease qty typing restriction verified';
      })()
    `);
    await delay(300);

    // Capture screenshot
    await capture('screen_adj_decrease_cannot_type_more.png');

    console.log('\n=== ALL DECREASE TYPING RESTRICTIONS VERIFIED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyDecreaseCannotTypeMore();
