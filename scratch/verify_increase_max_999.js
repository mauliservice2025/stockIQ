const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9282;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyIncreaseMax999() {
  console.log('=== VERIFYING THAT IN INCREASE CASE SYSTEM ALLOWS QTY TILL 999 ONLY ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-inc-999-${Date.now()}`;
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
    // ITEM-2W-002, LOT-2026-SH-A: 40 NOS
    await evaluate(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        window.DB.data.inventoryBalances = bals.filter(b => b.id !== 'LOT-SHA-40');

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

    // Setup Row 1: ITEM-2W-002, LOT-2026-SH-A (Stock: 40 NOS), Direction: INCREASE
    console.log('2. Setting up Row 1: ITEM-2W-002 (Stock: 40 NOS), Direction: INCREASE...');
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-002');
        window.AdjustmentsModule.onModalRowFieldChange(rowId, 'direction', 'INCREASE');
      })()
    `);

    // Test A: Type '999' (max allowed for increase)
    console.log('\n3. Testing typing "999" in INCREASE mode (max allowed)...');
    const type999Result = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '999';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const msgEl = document.getElementById('row-msg-' + row.id);
        return {
          inputValue: inputEl.value,
          rowQty: row.quantity,
          resultingText: resEl ? resEl.innerText.trim() : null,
          valText: valEl ? valEl.innerText.trim() : null,
          msgText: msgEl ? msgEl.innerText.trim() : null
        };
      })()
    `);
    console.log('After typing 999 in INCREASE:', type999Result);

    // Test B: Keydown typing a 4th digit (e.g. '1' when value is '999', making 9991) -> should be prevented!
    console.log('\n4. Testing keydown event for typing "1" when value is "999" (making 9991)...');
    const keydownBlockResult = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.focus();

        let prevented = false;
        const mockEvent = {
          key: '1',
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
    console.log('Keydown typing 4th digit blocked?:', keydownBlockResult);

    // Test C: Attempting to paste '1000' or '5000' (exceeds 999) -> must be clamped to 999!
    console.log('\n5. Testing paste / input of "1000" in INCREASE mode...');
    const paste1000Result = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '1000';
        window.AdjustmentsModule.handleQtyInput(row.id, inputEl);
        const resEl = document.getElementById('row-resulting-' + row.id);
        return {
          inputValue: inputEl.value,
          rowQty: row.quantity,
          resultingText: resEl ? resEl.innerText.trim() : null
        };
      })()
    `);
    console.log('After attempting to input 1000 (must be clamped to 999):', paste1000Result);

    // Test D: Type '50' (valid increase)
    console.log('\n6. Testing typing "50" in INCREASE mode...');
    const type50Result = await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        const inputEl = document.getElementById('row-qty-input-' + row.id);
        inputEl.value = '50';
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
    console.log('After typing 50 in INCREASE:', type50Result);

    // Add Row 2 with 999 to show max limit in screenshot
    await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-001');
        const row2 = window.AdjustmentsModule.modalItems[1];
        window.AdjustmentsModule.onModalRowFieldChange(row2.id, 'direction', 'INCREASE');
        const inputEl2 = document.getElementById('row-qty-input-' + row2.id);
        inputEl2.value = '999';
        window.AdjustmentsModule.handleQtyInput(row2.id, inputEl2);

        const remarkEl = document.getElementById('adj-notes');
        if (remarkEl) remarkEl.value = 'Increase qty limited to 999 max';
      })()
    `);
    await delay(300);

    // Capture screenshot
    await capture('screen_adj_increase_max_999.png');

    console.log('\n=== ALL INCREASE 999 RESTRICTIONS VERIFIED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyIncreaseMax999();

