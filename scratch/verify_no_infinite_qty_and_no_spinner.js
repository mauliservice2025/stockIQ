const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9275;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyNoInfiniteQtyAndNoSpinner() {
  console.log('=== VERIFYING NO INFINITE QTY AND NO SPINNER ARROWS ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-no-inf-${Date.now()}`;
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
    console.log('Opening modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(800);

    // Setup 2 rows matching user screenshot:
    // Row 1: ITEM-2W-002, 40 NOS, DECREASE, 9784751
    // Row 2: ITEM-2W-003, 74 NOS, INCREASE, 8945681
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        
        // Seed balances
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        bals.push({
          id: 'BAL-SH-40',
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
        bals.push({
          id: 'BAL-ENG-74',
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
        
        window.AdjustmentsModule.modalItems = [
          {
            id: 'row-1',
            item_id: 'ITEM-2W-002',
            batch_number: 'LOT-2026-SH-A',
            direction: 'DECREASE',
            quantity: '99999', // huge quantity
            unit_cost: 100
          },
          {
            id: 'row-2',
            item_id: 'ITEM-2W-003',
            batch_number: 'abc21',
            direction: 'INCREASE',
            quantity: '99999', // huge quantity
            unit_cost: 100
          }
        ];
        window.AdjustmentsModule.renderModalItemsRows();
      })()
    `);
    await delay(600);

    // Check conditions for huge quantity
    const hugeQtyCheck = await evaluate(`
      (() => {
        const r1Msg = document.getElementById('row-msg-row-1')?.innerText;
        const r1Res = document.getElementById('row-resulting-row-1')?.innerText;
        const r2Msg = document.getElementById('row-msg-row-2')?.innerText;
        const r2Res = document.getElementById('row-resulting-row-2')?.innerText;
        const totalVal = document.getElementById('adj-summary-net-val')?.innerText;
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        const input1 = document.getElementById('row-qty-input-row-1');
        const computedStyle = input1 ? window.getComputedStyle(input1) : null;

        return {
          r1Msg,
          r1Res,
          r2Msg,
          r2Res,
          totalVal,
          btnDisabled: submitBtn?.disabled,
          appearance: computedStyle?.appearance,
          mozAppearance: computedStyle?.MozAppearance
        };
      })()
    `);

    console.log('Huge Qty & Appearance Check:', JSON.stringify(hugeQtyCheck, null, 2));

    // Capture screenshot of blocked huge quantity with no spinners
    await capture('screen_adj_no_infinite_qty_and_no_spinner.png');

    // Now test valid realistic quantities without spinners:
    // Row 1: Decrease 10 from 40 NOS -> 30 NOS
    // Row 2: Increase 80 to 74 NOS -> 154 NOS
    await evaluate(`
      (() => {
        const r1 = window.AdjustmentsModule.modalItems[0];
        const r2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowFieldChange(r1.id, 'quantity', '10');
        window.AdjustmentsModule.onModalRowFieldChange(r2.id, 'quantity', '80');
      })()
    `);
    await delay(500);

    const validCheck = await evaluate(`
      (() => {
        const r1Msg = document.getElementById('row-msg-row-1')?.innerText;
        const r1Res = document.getElementById('row-resulting-row-1')?.innerText;
        const r2Msg = document.getElementById('row-msg-row-2')?.innerText;
        const r2Res = document.getElementById('row-resulting-row-2')?.innerText;
        const totalVal = document.getElementById('adj-summary-net-val')?.innerText;
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          r1Msg,
          r1Res,
          r2Msg,
          r2Res,
          totalVal,
          btnDisabled: submitBtn?.disabled
        };
      })()
    `);

    console.log('Valid Quantities Check:', JSON.stringify(validCheck, null, 2));
    await capture('screen_adj_valid_clean_no_spinners.png');

    ws.close();
  } finally {
    chrome.kill();
  }
}

verifyNoInfiniteQtyAndNoSpinner().catch(console.error);

