const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9259;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function run() {
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,950',
    `--user-data-dir=${process.env.TEMP}\\ch-adj-${Date.now()}`
  ]);

  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await delay(200);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        targets = await res.json();
        if (targets && targets.length > 0) break;
      } catch (e) {}
    }
    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

    let id = 1;
    const pending = new Map();
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    function send(method, params = {}) {
      return new Promise(resolve => {
        const mid = id++;
        pending.set(mid, resolve);
        ws.send(JSON.stringify({ id: mid, method, params }));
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
    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
    await delay(1200);

    // Open modal via button click
    console.log('Clicking "+ New Stock Adjustment" button...');
    const clickRes = await evaluate(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('New Stock Adjustment'));
        if (btn) {
          btn.click();
          return { clicked: true };
        }
        window.AdjustmentsModule.showNewAdjustmentModal();
        return { calledDirectly: true };
      })()
    `);
    console.log('Click result:', clickRes);
    await delay(800);

    // Check modal overlay
    const overlayInfo = await evaluate(`
      (() => {
        const overlay = document.getElementById('global-modal-overlay');
        const container = document.getElementById('global-modal-container');
        return {
          overlayExists: !!overlay,
          overlayClass: overlay ? overlay.className : '',
          containerExists: !!container,
          modalTitle: document.getElementById('global-modal-title')?.innerText
        };
      })()
    `);
    console.log('Overlay info:', overlayInfo);

    // Configure item: ITEM-2W-001, batch LOT-GEN with stock 3 NOS
    await evaluate(`
      (() => {
        // Find or create balance with 3 NOS
        const bals = window.DB.getAll('inventoryBalances') || [];
        const bal = bals.find(b => b.item_id === 'ITEM-2W-001' && (b.batch_number === 'LOT-GEN' || b.batch_no === 'LOT-GEN'));
        if (bal) {
          bal.on_hand = 3;
          bal.available = 3;
        } else {
          window.DB.data.inventoryBalances.push({
            id: 'BAL-ITEM-2W-001-LOTGEN',
            warehouse_id: 'WH-001',
            item_id: 'ITEM-2W-001',
            item_code: 'ITEM-2W-001',
            batch_number: 'LOT-GEN',
            on_hand: 3,
            available: 3
          });
        }
        if (typeof window.DB.saveData === 'function') window.DB.saveData();

        const row = window.AdjustmentsModule.modalItems[0];
        row.item_id = 'ITEM-2W-001';
        row.batch_number = 'LOT-GEN';
        row.direction = 'DECREASE';
        row.quantity = '12';
        window.AdjustmentsModule.renderModalItemsRows();
      })()
    `);
    await delay(400);

    // Read state for Case 1 (Decrease Qty = 12 > 3)
    const case1Info = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const resEl = document.getElementById('row-resulting-' + row.id);
        const errEl = document.getElementById('row-err-' + row.id);
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          resultingStock: resEl ? resEl.innerText.trim() : '',
          errorMessage: errEl ? errEl.innerText.trim() : '',
          isErrVisible: errEl ? errEl.style.display !== 'none' : false,
          isInputRed: inputEl ? inputEl.style.borderColor.includes('ef4444') : false,
          isSubmitDisabled: submitBtn ? submitBtn.disabled : false,
          submitBtnTitle: submitBtn ? submitBtn.title : ''
        };
      })()
    `);
    console.log('Case 1 Info (Decrease Exceeded):', JSON.stringify(case1Info, null, 2));

    // Capture screenshot of Case 1
    const shot1 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'screen_stock_adjustment_decrease_exceeded.png'), Buffer.from(shot1.result.data, 'base64'));
    console.log('Saved screen_stock_adjustment_decrease_exceeded.png');

    // Case 2: Decrease Qty = 2 (< 3)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.quantity = '2';
        window.AdjustmentsModule.updateModalRowCalculations(row.id);
        window.AdjustmentsModule.updateModalTotals();
      })()
    `);
    await delay(300);

    const case2Info = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const resEl = document.getElementById('row-resulting-' + row.id);
        const errEl = document.getElementById('row-err-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          resultingStock: resEl ? resEl.innerText.trim() : '',
          isErrVisible: errEl ? errEl.style.display !== 'none' : false,
          isSubmitDisabled: submitBtn ? submitBtn.disabled : false
        };
      })()
    `);
    console.log('Case 2 Info (Decrease Valid):', JSON.stringify(case2Info, null, 2));

    const shot2 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'screen_stock_adjustment_decrease_valid.png'), Buffer.from(shot2.result.data, 'base64'));
    console.log('Saved screen_stock_adjustment_decrease_valid.png');

    // Case 3: Increase Qty = 12 (Resulting stock = 15 NOS > 3 NOS)
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.direction = 'INCREASE';
        row.quantity = '12';
        window.AdjustmentsModule.updateModalRowCalculations(row.id);
        window.AdjustmentsModule.updateModalTotals();
      })()
    `);
    await delay(300);

    const case3Info = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const resEl = document.getElementById('row-resulting-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          resultingStock: resEl ? resEl.innerText.trim() : '',
          isSubmitDisabled: submitBtn ? submitBtn.disabled : false
        };
      })()
    `);
    console.log('Case 3 Info (Increase Valid):', JSON.stringify(case3Info, null, 2));

    const shot3 = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artifactDir, 'screen_stock_adjustment_increase_valid.png'), Buffer.from(shot3.result.data, 'base64'));
    console.log('Saved screen_stock_adjustment_increase_valid.png');

    console.log('\n=== ALL SCREENSHOTS CAPTURED ===');
  } catch (err) {
    console.error('Error:', err);
  } finally {
    try { chrome.kill(); } catch (e) {}
  }
}

run();

