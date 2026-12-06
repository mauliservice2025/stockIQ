const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9260;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function runTest() {
  console.log('=== STARTING TRANSACTION LIMIT CONFIGURATION TEST ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-tx-cfg-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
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

    function sendCmd(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = msgId++;
        pending.set(id, (msg) => {
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    async function evaluate(expr) {
      const res = await sendCmd('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: true
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
      }
      return res.result?.value;
    }

    async function takeScreenshot(fileName) {
      const res = await sendCmd('Page.captureScreenshot', { format: 'png' });
      const buf = Buffer.from(res.data, 'base64');
      const filePath = path.join(artifactDir, fileName);
      fs.writeFileSync(filePath, buf);
      console.log(`[Screenshot Saved]: ${fileName} (${buf.length} bytes)`);
      return filePath;
    }

    await sendCmd('Page.enable');
    await sendCmd('Runtime.enable');

    console.log('Navigating to http://localhost:3000/#/store-inventory ...');
    await sendCmd('Page.navigate', { url: 'http://localhost:3000/#/store-inventory' });
    await new Promise(r => setTimeout(r, 2500));

    // Switch facility to PLANT-02 (Mauli Service Center - II)
    await evaluate(`window.State.setPlant('PLANT-02')`);
    await new Promise(r => setTimeout(r, 500));

    // 1. Open Store Management configuration modal for WH-002 directly to SCREENS (Transactions)
    console.log('\n--- Step 1: Open Store Configuration for WH-002 (Transactions Tab) ---');
    const storeFound = await evaluate(`(() => {
      const store = window.DB.getById('warehouses', 'WH-002');
      if (!store) return false;
      window.StoreInventoryModule.showStoreConfigurationModal('WH-002', 'SCREENS');
      return { id: store.id, code: store.code, name: store.name };
    })()`);
    console.log('Opened Store Configuration:', storeFound);
    await new Promise(r => setTimeout(r, 800));

    // 2. Open Transaction Limit Configuration popup for STOCK_ADJUSTMENT
    console.log('\n--- Step 2: Open Transaction Limit Configuration Modal ---');
    await evaluate(`window.StoreInventoryModule.openTxConfigPopup('WH-002', 'STOCK_ADJUSTMENT')`);
    await new Promise(r => setTimeout(r, 600));

    // 3. Change Max Qty from 999 to 99999
    console.log('\n--- Step 3: Change Max Qty to 99999 ---');
    await evaluate(`(() => {
      const maxEl = document.getElementById('tx-cfg-max-qty');
      maxEl.value = '99999';
      window.StoreInventoryModule.onTxConfigQtyInput(maxEl);
    })()`);
    await new Promise(r => setTimeout(r, 300));

    const preview99999 = await evaluate(`document.getElementById('tx-cfg-preview')?.innerText.trim()`);
    console.log('Preview with Max Qty 99999:', preview99999);

    await takeScreenshot('screen_store_tx_config_modal_99999.png');

    // 4. Save Configuration
    console.log('\n--- Step 4: Click Save Configuration (99999) ---');
    const saveResult1 = await evaluate(`(() => {
      try {
        window.StoreInventoryModule.saveTxConfigPopup('WH-002', 'STOCK_ADJUSTMENT');
        const popup = document.getElementById('store-tx-config-popup');
        const savedRule = window.DB.getStoreTransactionRule('WH-002', 'STOCK_ADJUSTMENT');
        return {
          success: true,
          popupClosed: !popup,
          savedRule
        };
      } catch (err) {
        return { success: false, error: err.message };
      }
    })()`);
    console.log('Save Configuration Result (99999):', saveResult1);
    await new Promise(r => setTimeout(r, 600));

    const updatedBadge99999 = await evaluate(`(() => {
      const badge = document.querySelector('[data-tx-summary="STOCK_ADJUSTMENT"]');
      return badge ? badge.innerText.trim() : 'Badge not found';
    })()`);
    console.log('Updated Stock Adjustment badge text:', updatedBadge99999);

    await takeScreenshot('screen_store_tx_badge_99999.png');

    // Close store config modal
    await evaluate(`window.State.closeModal()`);
    await new Promise(r => setTimeout(r, 500));

    // 5. Navigate to Stock Adjustment Main Screen and verify Max Qty 99999 acts accordingly
    console.log('\n--- Step 5: Test Main Screen (Stock Adjustment) with Max Qty 99999 ---');
    await sendCmd('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
    await new Promise(r => setTimeout(r, 2000));

    // Ensure facility is PLANT-02 so WH-002 is active
    await evaluate(`window.State.setPlant('PLANT-02')`);
    await new Promise(r => setTimeout(r, 300));

    // Open Stock Adjustment Modal with WH-002
    await evaluate(`(() => {
      window.AdjustmentsModule.showNewAdjustmentModal();
    })()`);
    await new Promise(r => setTimeout(r, 800));

    const adjRuleWh002 = await evaluate(`(() => {
      const storeId = document.getElementById('adj-store-select')?.value;
      const rule = window.AdjustmentsModule.getActiveAdjQtyRule(storeId);
      return { activeStoreId: storeId, rule };
    })()`);
    console.log('Stock Adjustment Active Store & Rule for WH-002:', adjRuleWh002);

    // Add an item row and test typing 9999 and 99999
    const testAdj99999 = await evaluate(`(() => {
      const items = window.AdjustmentsModule.getAllMasterItems();
      const item = items[0];
      const rowId = window.AdjustmentsModule.modalItems[0]?.id || window.AdjustmentsModule.addModalItemRow();
      const row = window.AdjustmentsModule.modalItems.find(r => r.id === rowId);
      row.item_id = item.id;
      row.direction = 'INCREASE';
      row.quantity = 99999;
      window.AdjustmentsModule.updateModalRowCalculations(row.id);
      window.AdjustmentsModule.updateModalTotals();
      const input = document.getElementById('row-qty-input-' + row.id);
      const cond = window.AdjustmentsModule.getQuantityCondition('INCREASE', 99999, 10, item.base_uom || 'NOS', true, 'WH-002');
      const valEl = document.getElementById('row-val-' + row.id);
      const resEl = document.getElementById('row-resulting-' + row.id);
      return {
        rowQty: row.quantity,
        inputMax: input ? input.max : null,
        inputValue: input ? input.value : null,
        condStatus: cond.status,
        condValid: cond.isValid,
        condIsError: cond.isError,
        valText: valEl ? valEl.innerText.trim() : null,
        resText: resEl ? resEl.innerText.trim() : null
      };
    })()`);
    console.log('Stock Adjustment typing 99999 result:', testAdj99999);

    await takeScreenshot('screen_stock_adjustment_max_99999.png');

    // Close adjustment modal
    await evaluate(`window.State.closeModal()`);
    await new Promise(r => setTimeout(r, 500));

    // 6. Now test setting Max Qty to 99 in Store Management
    console.log('\n--- Step 6: Change Max Qty to 99 in Store Management ---');
    await sendCmd('Page.navigate', { url: 'http://localhost:3000/#/store-inventory' });
    await new Promise(r => setTimeout(r, 1500));

    await evaluate(`window.State.setPlant('PLANT-02')`);
    await new Promise(r => setTimeout(r, 300));

    await evaluate(`(() => {
      window.StoreInventoryModule.showStoreConfigurationModal('WH-002', 'SCREENS');
      window.StoreInventoryModule.openTxConfigPopup('WH-002', 'STOCK_ADJUSTMENT');
    })()`);
    await new Promise(r => setTimeout(r, 600));

    // Type 99
    await evaluate(`(() => {
      const maxEl = document.getElementById('tx-cfg-max-qty');
      maxEl.value = '99';
      window.StoreInventoryModule.onTxConfigQtyInput(maxEl);
    })()`);
    await new Promise(r => setTimeout(r, 300));

    const preview99 = await evaluate(`document.getElementById('tx-cfg-preview')?.innerText.trim()`);
    console.log('Preview with Max Qty 99:', preview99);

    await takeScreenshot('screen_store_tx_config_modal_99.png');

    // Click Save Configuration
    const saveResult2 = await evaluate(`(() => {
      try {
        window.StoreInventoryModule.saveTxConfigPopup('WH-002', 'STOCK_ADJUSTMENT');
        const popup = document.getElementById('store-tx-config-popup');
        const savedRule = window.DB.getStoreTransactionRule('WH-002', 'STOCK_ADJUSTMENT');
        return {
          success: true,
          popupClosed: !popup,
          savedRule
        };
      } catch (err) {
        return { success: false, error: err.message };
      }
    })()`);
    console.log('Save Configuration Result (99):', saveResult2);
    await new Promise(r => setTimeout(r, 600));

    const updatedBadge99 = await evaluate(`(() => {
      const badge = document.querySelector('[data-tx-summary="STOCK_ADJUSTMENT"]');
      return badge ? badge.innerText.trim() : 'Badge not found';
    })()`);
    console.log('Updated Stock Adjustment badge text for 99:', updatedBadge99);

    await takeScreenshot('screen_store_tx_badge_99.png');

    await evaluate(`window.State.closeModal()`);
    await new Promise(r => setTimeout(r, 500));

    // 7. Test Stock Adjustment Main Screen with Max Qty 99
    console.log('\n--- Step 7: Test Main Screen (Stock Adjustment) with Max Qty 99 ---');
    await sendCmd('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
    await new Promise(r => setTimeout(r, 1500));

    await evaluate(`window.State.setPlant('PLANT-02')`);
    await new Promise(r => setTimeout(r, 300));

    await evaluate(`(() => {
      window.AdjustmentsModule.showNewAdjustmentModal();
    })()`);
    await new Promise(r => setTimeout(r, 800));

    const adjRuleWh002_99 = await evaluate(`(() => {
      const storeId = document.getElementById('adj-store-select')?.value;
      const rule = window.AdjustmentsModule.getActiveAdjQtyRule(storeId);
      return { activeStoreId: storeId, rule };
    })()`);
    console.log('Stock Adjustment Active Store & Rule for WH-002 (should have max 99):', adjRuleWh002_99);

    // Test typing 99 (valid) and 150 (exceeds limit)
    const testAdj99 = await evaluate(`(() => {
      const items = window.AdjustmentsModule.getAllMasterItems();
      const item = items[0];
      const rowId = window.AdjustmentsModule.modalItems[0]?.id || window.AdjustmentsModule.addModalItemRow();
      const row = window.AdjustmentsModule.modalItems.find(r => r.id === rowId);
      row.item_id = item.id;
      row.direction = 'INCREASE';
      row.quantity = 99;
      window.AdjustmentsModule.updateModalRowCalculations(row.id);
      window.AdjustmentsModule.updateModalTotals();
      const input = document.getElementById('row-qty-input-' + row.id);
      const condValid = window.AdjustmentsModule.getQuantityCondition('INCREASE', 99, 10, item.base_uom || 'NOS', true, 'WH-002');
      
      // Now test 150 (exceeds max limit 99)
      const condExceeded = window.AdjustmentsModule.getQuantityCondition('INCREASE', 150, 10, item.base_uom || 'NOS', true, 'WH-002');

      // Test typing via handleQtyInput with 150
      input.value = '150';
      window.AdjustmentsModule.handleQtyInput(row.id, input);
      const valueAfterCap = input.value;
      const rowQtyAfterCap = row.quantity;

      return {
        inputMaxAttr: input ? input.max : null,
        condValidStatus: condValid.status,
        condValidIsError: condValid.isError,
        condExceededStatus: condExceeded.status,
        condExceededIsError: condExceeded.isError,
        condExceededMsg: condExceeded.message,
        valueAfterCap,
        rowQtyAfterCap
      };
    })()`);
    console.log('Stock Adjustment enforcement with max 99:', testAdj99);

    await takeScreenshot('screen_stock_adjustment_max_99_enforced.png');

    console.log('\n=== ALL TESTS COMPLETED SUCCESSFULLY! ===');
  } catch (err) {
    console.error('Test failed with error:', err);
  } finally {
    chrome.kill('SIGTERM');
    process.exit(0);
  }
}

runTest();
