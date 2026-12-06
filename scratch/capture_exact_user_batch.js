const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9279;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function captureExactUserBatch() {
  const userDataDir = `${process.env.TEMP}\\chrome-test-exact-${Date.now()}`;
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
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(600);

    // Setup exact match for user row:
    // ITEM-2W-001, LOT-GEN (Stock: 3 NOS)
    // Row 1: Valid Decrease with 1 NOS (below available 3 NOS)
    // Row 2: ITEM-2W-002, LOT-2026-SH-A (Stock: 40 NOS), Increase with 1 NOS (below available 40 NOS)
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        window.DB.data.inventoryBalances = bals.filter(b => b.item_id !== 'ITEM-2W-001' && b.item_id !== 'ITEM-2W-002');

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

        // Setup Row 1: ITEM-2W-001, LOT-GEN, Decrease 1 NOS (below available 3 NOS)
        const row1 = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowItemChange(row1.id, 'ITEM-2W-001');
        window.AdjustmentsModule.onModalRowFieldChange(row1.id, 'quantity', '1');

        // Setup Row 2: ITEM-2W-002, LOT-2026-SH-A, Increase 1 NOS (below available 40 NOS)
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-002');
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'direction', 'INCREASE');
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'quantity', '1');

        const remarkEl = document.getElementById('adj-notes');
        if (remarkEl) remarkEl.value = 'Allow adjustment below available batch quantity';
      })()
    `);
    await delay(400);

    await capture('screen_adj_below_available_allowed.png');
    console.log('Screenshot captured successfully.');
  } catch (err) {
    console.error('Error:', err);
  } finally {
    chrome.kill();
  }
}

captureExactUserBatch();

