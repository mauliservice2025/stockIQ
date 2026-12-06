const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9257;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testStockAdjValidation() {
  console.log('=== TESTING STOCK ADJUSTMENT QUANTITY VALIDATION ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-adj-val-${Date.now()}`;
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
      const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (res.result && res.result.exceptionDetails) {
        console.error('JS exception:', res.result.exceptionDetails);
      }
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('DOM.enable');

    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });

    for (let i = 0; i < 30; i++) {
      const ready = await evaluate(`Boolean(window.AdjustmentsModule)`);
      if (ready) break;
      await new Promise(r => setTimeout(r, 200));
    }

    // Open create modal
    console.log('Opening Create Stock Adjustment Modal...');
    await evaluate(`
      (() => {
        if (window.State) window.State.currentPlantId = 'ALL';
        window.AdjustmentsModule.showNewAdjustmentModal();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    // Ensure item and batch are set, and set stock to 3 NOS matching user screenshot
    console.log('Setting stock to 3 NOS and selecting ITEM-2W-001 and LOT-GEN...');
    await evaluate(`
      (() => {
        // Set balance of ITEM-2W-001 to 3 in WH-001
        const bals = window.DB.getAll('inventoryBalances') || [];
        const bal = bals.find(b => b.item_id === 'ITEM-2W-001' && (b.warehouse_id === 'WH-001' || !b.warehouse_id));
        if (bal) {
          bal.on_hand = 3;
          bal.available = 3;
          bal.batch_number = 'LOT-GEN';
        } else {
          window.DB.data.inventoryBalances.push({
            id: 'BAL-TEST-001',
            warehouse_id: 'WH-001',
            item_id: 'ITEM-2W-001',
            batch_number: 'LOT-GEN',
            on_hand: 3,
            available: 3
          });
        }
        if (typeof window.DB.saveData === 'function') window.DB.saveData();

        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-001');
      })()
    `);
    await new Promise(r => setTimeout(r, 500));

    // Case 1: Enter 12 in Decrease mode (Exceeds available 3 NOS)
    console.log('\n--- Case 1: Decrease Qty = 12 (Exceeds available stock: 3 NOS) ---');
    const case1State = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'direction', 'DECREASE');
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '12');

        const input = document.getElementById('row-qty-input-' + rowId);
        const errEl = document.getElementById('row-err-' + rowId);
        const resEl = document.getElementById('row-resulting-' + rowId);
        const valEl = document.getElementById('row-val-' + rowId);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          rowQuantity: window.AdjustmentsModule.modalItems[0].quantity,
          direction: window.AdjustmentsModule.modalItems[0].direction,
          inputHasRedBorder: Boolean(input?.style?.borderColor?.includes('ef4444') || input?.style?.borderColor?.includes('danger')),
          errorMessage: errEl ? errEl.innerText.trim() : null,
          resultingStockText: resEl ? resEl.innerText.trim() : null,
          valuationImpactText: valEl ? valEl.innerText.trim() : null,
          submitBtnDisabled: submitBtn ? submitBtn.disabled : null,
          submitBtnTitle: submitBtn ? submitBtn.title : null
        };
      })()
    `);
    console.log('Case 1 State:', JSON.stringify(case1State, null, 2));

    // Capture screenshot of Case 1
    const shot1 = await send('Page.captureScreenshot', { format: 'png' });
    const file1 = path.join(artifactDir, 'screen_stock_adj_decrease_exceeded.png');
    fs.writeFileSync(file1, Buffer.from(shot1.result.data, 'base64'));
    console.log(`Saved screenshot to: ${file1}`);

    // Case 2: Enter 2 in Decrease mode (Valid, 2 < 3 NOS)
    console.log('\n--- Case 2: Decrease Qty = 2 (Valid: less than available batch qty 3 NOS) ---');
    const case2State = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '2');

        const input = document.getElementById('row-qty-input-' + rowId);
        const errEl = document.getElementById('row-err-' + rowId);
        const resEl = document.getElementById('row-resulting-' + rowId);
        const valEl = document.getElementById('row-val-' + rowId);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          rowQuantity: window.AdjustmentsModule.modalItems[0].quantity,
          direction: window.AdjustmentsModule.modalItems[0].direction,
          inputBorder: input ? input.style.borderColor : null,
          errDisplay: errEl ? errEl.style.display : null,
          resultingStockText: resEl ? resEl.innerText.trim() : null,
          valuationImpactText: valEl ? valEl.innerText.trim() : null,
          submitBtnDisabled: submitBtn ? submitBtn.disabled : null
        };
      })()
    `);
    console.log('Case 2 State:', JSON.stringify(case2State, null, 2));

    // Capture screenshot of Case 2
    const shot2 = await send('Page.captureScreenshot', { format: 'png' });
    const file2 = path.join(artifactDir, 'screen_stock_adj_decrease_valid.png');
    fs.writeFileSync(file2, Buffer.from(shot2.result.data, 'base64'));
    console.log(`Saved screenshot to: ${file2}`);

    // Case 3: Switch to Increase and Enter 12 (Resulting stock = 15 NOS > 3 NOS)
    console.log('\n--- Case 3: Increase Qty = 12 (Resulting stock: 15 NOS, not less than available batch qty) ---');
    const case3State = await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'direction', 'INCREASE');
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'quantity', '12');

        const input = document.getElementById('row-qty-input-' + rowId);
        const errEl = document.getElementById('row-err-' + rowId);
        const resEl = document.getElementById('row-resulting-' + rowId);
        const valEl = document.getElementById('row-val-' + rowId);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          rowQuantity: window.AdjustmentsModule.modalItems[0].quantity,
          direction: window.AdjustmentsModule.modalItems[0].direction,
          resultingStockText: resEl ? resEl.innerText.trim() : null,
          valuationImpactText: valEl ? valEl.innerText.trim() : null,
          submitBtnDisabled: submitBtn ? submitBtn.disabled : null
        };
      })()
    `);
    console.log('Case 3 State:', JSON.stringify(case3State, null, 2));

    // Capture screenshot of Case 3
    const shot3 = await send('Page.captureScreenshot', { format: 'png' });
    const file3 = path.join(artifactDir, 'screen_stock_adj_increase_valid.png');
    fs.writeFileSync(file3, Buffer.from(shot3.result.data, 'base64'));
    console.log(`Saved screenshot to: ${file3}`);

    console.log('\n=== ALL TEST CASES COMPLETED ===');
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    try { chrome.kill(); } catch (e) {}
  }
}

testStockAdjValidation();
