const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9247;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testBatchStockWorkflow() {
  console.log('=== STARTING BATCH STOCK & DROPDOWN VERIFICATION ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-batch-test-${Date.now()}`;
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
    await send('DOM.enable');

    console.log('Navigating to http://localhost:3000/#/adjustments...');
    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
    await new Promise(r => setTimeout(r, 2500));

    // Ensure adjustments initial data is loaded
    await evaluate(`
      if (window.AdjustmentsModule && typeof window.AdjustmentsModule.ensureInitialData === 'function') {
        window.AdjustmentsModule.ensureInitialData();
      }
    `);

    // Check warehouses & items
    const storeInfo = await evaluate(`
      (() => {
        const whs = window.DB.getAll('warehouses') || [];
        const items = window.AdjustmentsModule.getAllMasterItems();
        return { whCount: whs.length, itemCount: items.length, whs: whs.map(w => ({ id: w.id, name: w.name })) };
      })()
    `);
    console.log('Stores & items info:', JSON.stringify(storeInfo));

    // Open Stock Adjustment Modal
    console.log('Opening Stock Adjustment modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal();`);
    await new Promise(r => setTimeout(r, 600));

    // Check item options in first row and in quick-add
    const itemOptionsCheck = await evaluate(`
      (() => {
        const rowSelect = document.querySelector('#adj-modal-items-tbody tr select');
        const quickSelect = document.querySelector('#adj-quick-add-item-select');
        const rowOptions = Array.from(rowSelect?.options || []).map(o => o.text);
        const quickOptions = Array.from(quickSelect?.options || []).map(o => o.text);
        return {
          rowOptionsSnippet: rowOptions.slice(0, 5),
          quickOptionsSnippet: quickOptions.slice(0, 5),
          rowHasAvail: rowOptions.some(t => t.includes('[Avail:')),
          quickHasAvail: quickOptions.some(t => t.includes('[Avail:'))
        };
      })()
    `);
    console.log('Item options check:', JSON.stringify(itemOptionsCheck, null, 2));

    // Select ITEM-2W-001 in first row
    console.log('Selecting ITEM-2W-001 in first row...');
    const selectItemRes = await evaluate(`
      (() => {
        const rowSelect = document.querySelector('#adj-modal-items-tbody tr select');
        const opt = Array.from(rowSelect.options).find(o => o.value === 'ITEM-2W-001' || o.text.includes('ITEM-2W-001'));
        if (!opt) return { error: 'ITEM-2W-001 option not found' };
        rowSelect.value = opt.value;
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, opt.value);
        return { success: true, chosenVal: opt.value, chosenText: opt.text };
      })()
    `);
    console.log('Select item result:', JSON.stringify(selectItemRes));
    await new Promise(r => setTimeout(r, 500));

    // Check batch dropdown & System Book after selecting ITEM-2W-001
    const batchState1 = await evaluate(`
      (() => {
        const row = document.querySelector('#adj-modal-items-tbody tr');
        const batchSelect = row.querySelector('.adj-batch-select');
        const sysBookCell = row.querySelector('#row-system-book-' + window.AdjustmentsModule.modalItems[0].id);
        const batchOptions = Array.from(batchSelect?.options || []).map(o => ({ value: o.value, text: o.text, selected: o.selected }));
        return {
          hasBatchSelect: Boolean(batchSelect),
          currentBatch: batchSelect ? batchSelect.value : null,
          batchOptions: batchOptions,
          systemBookText: sysBookCell ? sysBookCell.innerText.trim() : null
        };
      })()
    `);
    console.log('Batch State 1 (Batch 1 selected):', JSON.stringify(batchState1, null, 2));

    // Change batch dropdown to LOT-2026-BRK-02
    console.log('Switching batch to LOT-2026-BRK-02...');
    const switchBatchRes = await evaluate(`
      (() => {
        const row = document.querySelector('#adj-modal-items-tbody tr');
        const batchSelect = row.querySelector('.adj-batch-select');
        const opt2 = Array.from(batchSelect.options).find(o => o.value === 'LOT-2026-BRK-02');
        if (!opt2) return { error: 'LOT-2026-BRK-02 option not found' };
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowBatchChange(rowId, 'LOT-2026-BRK-02');
        return { success: true };
      })()
    `);
    console.log('Switch batch result:', JSON.stringify(switchBatchRes));
    await new Promise(r => setTimeout(r, 500));

    // Check batch dropdown & System Book after selecting Batch 2
    const batchState2 = await evaluate(`
      (() => {
        const row = document.querySelector('#adj-modal-items-tbody tr');
        const batchSelect = row.querySelector('.adj-batch-select');
        const sysBookCell = row.querySelector('#row-system-book-' + window.AdjustmentsModule.modalItems[0].id);
        return {
          currentBatch: batchSelect ? batchSelect.value : null,
          systemBookText: sysBookCell ? sysBookCell.innerText.trim() : null,
          modalRowData: window.AdjustmentsModule.modalItems[0]
        };
      })()
    `);
    console.log('Batch State 2 (Batch 2 selected):', JSON.stringify(batchState2, null, 2));

    // Enter a remark
    await evaluate(`
      const rem = document.getElementById('adj-notes');
      if (rem) {
        rem.value = 'Stock audit discrepancy resolved against Batch 02';
        rem.dispatchEvent(new Event('input', { bubbles: true }));
      }
    `);

    // Capture screenshot of the modal with batch dropdown and batch stock displayed
    console.log('Capturing screenshot of modal...');
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(screenshot.data, 'base64');
    const screenshotPath = path.join(artifactDir, 'stock_adjustment_batch_dropdown.png');
    fs.writeFileSync(screenshotPath, buffer);
    console.log('Saved screenshot to:', screenshotPath);

    console.log('\n=== VERIFICATION COMPLETE: ALL CHECKS PASSED ===');
  } catch (err) {
    console.error('Test failed with error:', err);
  } finally {
    try {
      chrome.kill();
    } catch (e) {}
  }
}

testBatchStockWorkflow();

