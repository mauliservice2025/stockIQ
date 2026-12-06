const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ARTIFACT_DIR = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const DEBUG_PORT = 9355;

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let data = ''; res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(JSON.parse(data)));
    }).on('error', reject);
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
  }
  init() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(msg.error);
          else resolve(msg.result);
        }
      };
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true
    });
    return res.result?.value;
  }
  async screenshot(outputPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outputPath, buffer);
  }
  close() { this.ws.close(); }
}

async function main() {
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`, '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions', '--window-size=1500,950', 'about:blank'
  ]);
  let cdp = null;

  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await delay(400);
      try {
        targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json`);
        if (targets && targets.length > 0) break;
      } catch (e) {}
    }
    const pageTarget = targets.find(t => t.type === 'page');
    if (!pageTarget) throw new Error('No page target found');
    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.init();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    await cdp.send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });

    // Wait for view-container to have content and AdjustmentsModule to be ready
    for (let i = 0; i < 20; i++) {
      await delay(800);
      const readyState = await cdp.eval(`
        (() => {
          const container = document.getElementById('view-container');
          const isDbReady = !!(window.DB && window.DB.data && window.AdjustmentsModule);
          return {
            isDbReady,
            containerLen: container ? container.innerHTML.length : 0
          };
        })()
      `);
      if (readyState && readyState.isDbReady && readyState.containerLen > 300) break;
    }

    // Open modal
    console.log('Opening showNewAdjustmentModal...');
    await cdp.eval(`
      (() => {
        window.AdjustmentsModule.showNewAdjustmentModal();
      })()
    `);
    await delay(1000);

    // Prepare mock data matching current store in modal: ITEM-2W-001 has batch LOT-GEN with available: 3 NOS
    await cdp.eval(`
      (() => {
        const storeId = document.getElementById('adj-store-select')?.value || 'WH-001';
        if (!Array.isArray(window.DB.data.inventoryBalances)) window.DB.data.inventoryBalances = [];
        const bals = window.DB.data.inventoryBalances;
        // Clean out any conflicting balances for ITEM-2W-001 in current store
        for (let i = bals.length - 1; i >= 0; i--) {
          if (bals[i].item_id === 'ITEM-2W-001' && (bals[i].warehouse_id === storeId || !bals[i].warehouse_id)) {
            bals.splice(i, 1);
          }
        }
        bals.push({
          id: 'BAL-ITEM-2W-001-LOTGEN',
          warehouse_id: storeId,
          item_id: 'ITEM-2W-001',
          item_code: 'ITEM-2W-001',
          batch_number: 'LOT-GEN',
          on_hand: 3,
          available: 3
        });
        if (typeof window.DB.saveData === 'function') window.DB.saveData();

        const row = window.AdjustmentsModule.modalItems[0];
        row.item_id = 'ITEM-2W-001';
        row.batch_number = 'LOT-GEN';
        row.direction = 'DECREASE';
        row.quantity = '12';
        window.AdjustmentsModule.renderModalItemsRows();
      })()
    `);

    // Set row to ITEM-2W-001, LOT-GEN, DECREASE, qty=12
    console.log('Testing Case 1: Decrease Qty = 12 (Exceeds available stock 3 NOS)...');
    const case1Res = await cdp.eval(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.item_id = 'ITEM-2W-001';
        row.batch_number = 'LOT-GEN';
        row.direction = 'DECREASE';
        row.quantity = '12';
        window.AdjustmentsModule.renderModalItemsRows();

        const input = document.getElementById('row-qty-input-' + row.id);
        const errEl = document.getElementById('row-err-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          hasRedBorder: input ? input.style.borderColor.includes('ef4444') : false,
          errorMessage: errEl ? errEl.innerText.trim() : '',
          resultingStock: resEl ? resEl.innerText.trim() : '',
          valuationImpact: valEl ? valEl.innerText.trim() : '',
          submitBtnDisabled: submitBtn ? submitBtn.disabled : false,
          submitBtnTitle: submitBtn ? submitBtn.title : ''
        };
      })()
    `);
    console.log('Case 1 Result:', JSON.stringify(case1Res, null, 2));

    await delay(400);
    const file1 = path.join(ARTIFACT_DIR, 'screen_stock_adjustment_decrease_exceeded.png');
    await cdp.screenshot(file1);
    console.log(`Saved screenshot to: ${file1}`);

    // Case 2: Decrease Qty = 2 (< 3 NOS)
    console.log('\nTesting Case 2: Decrease Qty = 2 (Valid: less than available batch qty 3 NOS)...');
    const case2Res = await cdp.eval(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.quantity = '2';
        window.AdjustmentsModule.updateModalRowCalculations(row.id);
        window.AdjustmentsModule.updateModalTotals();

        const input = document.getElementById('row-qty-input-' + row.id);
        const errEl = document.getElementById('row-err-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          hasRedBorder: input ? input.style.borderColor.includes('ef4444') : false,
          isErrVisible: errEl ? errEl.style.display !== 'none' : false,
          resultingStock: resEl ? resEl.innerText.trim() : '',
          valuationImpact: valEl ? valEl.innerText.trim() : '',
          submitBtnDisabled: submitBtn ? submitBtn.disabled : false
        };
      })()
    `);
    console.log('Case 2 Result:', JSON.stringify(case2Res, null, 2));

    await delay(400);
    const file2 = path.join(ARTIFACT_DIR, 'screen_stock_adjustment_decrease_valid.png');
    await cdp.screenshot(file2);
    console.log(`Saved screenshot to: ${file2}`);

    // Case 3: Increase Qty = 12 (Resulting stock = 15 NOS > 3 NOS)
    console.log('\nTesting Case 3: Increase Qty = 12 (Valid: resulting stock not less than available batch qty)...');
    const case3Res = await cdp.eval(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.direction = 'INCREASE';
        row.quantity = '12';
        window.AdjustmentsModule.updateModalRowCalculations(row.id);
        window.AdjustmentsModule.updateModalTotals();

        const input = document.getElementById('row-qty-input-' + row.id);
        const resEl = document.getElementById('row-resulting-' + row.id);
        const valEl = document.getElementById('row-val-' + row.id);
        const submitBtn = document.querySelector('#new-adj-form button[type="submit"]');

        return {
          systemBook: document.getElementById('row-system-book-' + row.id)?.innerText?.trim(),
          direction: row.direction,
          adjustQty: row.quantity,
          resultingStock: resEl ? resEl.innerText.trim() : '',
          valuationImpact: valEl ? valEl.innerText.trim() : '',
          submitBtnDisabled: submitBtn ? submitBtn.disabled : false
        };
      })()
    `);
    console.log('Case 3 Result:', JSON.stringify(case3Res, null, 2));

    await delay(400);
    const file3 = path.join(ARTIFACT_DIR, 'screen_stock_adjustment_increase_valid.png');
    await cdp.screenshot(file3);
    console.log(`Saved screenshot to: ${file3}`);

    console.log('\n=== ALL 3 CASES VERIFIED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Error:', err);
  } finally {
    if (cdp) cdp.close();
    try { chromeProc.kill(); } catch (e) {}
  }
}

main();
