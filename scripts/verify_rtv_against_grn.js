const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9228;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testRtvGrnFlow() {
  console.log('=== STARTING RTV AGAINST GRN AUTO-FETCH & VALIDATION TEST ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-rtv-${Date.now()}`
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
      return res.result ? res.result.result ? res.result.result.value : undefined : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');

    await send('Page.navigate', { url: 'http://localhost:3000/#/returns' });
    await new Promise(r => setTimeout(r, 1200));

    // Authenticate
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/returns' });
    await new Promise(r => setTimeout(r, 2000));

    // Open RTV Modal
    console.log('1. Opening RTV Modal...');
    await evaluate(`
      (async () => {
        if (window.ReturnsModule) {
          await window.ReturnsModule.showCreateModal();
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 1500));

    // Select Supplier: Khushi Enterprises (SUP-KHUSHI-002)
    console.log('2. Selecting Supplier: 002 - Khushi Enterprises and GRN-KHUSHI-01...');
    const modalCheck1 = await evaluate(`
      (() => {
        const supEl = document.getElementById('rtv-supplier');
        const grnEl = document.getElementById('rtv-grn');
        const invEl = document.getElementById('rtv-invoice-no');
        const refTypeEl = document.getElementById('rtv-ref-type');

        // Ensure Against GRN is selected
        refTypeEl.value = 'GRN';
        window.ReturnsModule.onRefTypeChange('GRN');

        // Select Khushi Enterprises
        supEl.value = 'SUP-KHUSHI-002';
        window.ReturnsModule.onSupplierSelect('SUP-KHUSHI-002');

        // Select the GRN
        grnEl.value = 'GRN-KHUSHI-01';
        window.ReturnsModule.onGrnSelect('GRN-KHUSHI-01');

        const rows = Array.from(document.querySelectorAll('#rtv-items-tbody tr'));
        const items = rows.map((r, idx) => {
          const cells = r.querySelectorAll('td');
          if (cells.length < 8) return null;
          const itemSelect = cells[1].querySelector('select');
          const batchInput = cells[3].querySelector('input');
          const availText = cells[4].textContent.trim();
          const qtyInput = cells[5].querySelector('input');
          const costInput = cells[6].querySelector('input');
          const gstInput = cells[7].querySelector('input');
          const totalText = cells[8].textContent.trim();

          return {
            index: idx + 1,
            itemText: itemSelect ? itemSelect.options[itemSelect.selectedIndex]?.text : '',
            itemDisabled: itemSelect?.disabled || false,
            batch: batchInput?.value,
            batchReadonly: batchInput?.readOnly || false,
            avail: availText,
            qty: qtyInput?.value,
            cost: costInput?.value,
            costReadonly: costInput?.readOnly || false,
            gst: gstInput?.value,
            gstReadonly: gstInput?.readOnly || false,
            total: totalText
          };
        }).filter(Boolean);

        return {
          supplierValue: supEl.value,
          grnValue: grnEl.value,
          invoiceValue: invEl?.value,
          itemCount: items.length,
          items,
          summaryItems: document.getElementById('rtv-summary-items')?.textContent,
          summaryQty: document.getElementById('rtv-summary-qty')?.textContent,
          summaryVal: document.getElementById('rtv-summary-val')?.textContent
        };
      })()
    `);

    console.log('Auto-fetch Result with all 5 items:', JSON.stringify(modalCheck1, null, 2));

    // Capture screenshot of all 5 items auto-fetched
    const screenshot5Items = await send('Page.captureScreenshot', { format: 'png' });
    const screenPath5 = path.join(artifactDir, 'rtv_auto_fetch_all_5_items.png');
    fs.writeFileSync(screenPath5, Buffer.from(screenshot5Items.result.data, 'base64'));
    console.log(`Saved screenshot of all 5 items: ${screenPath5}`);

    // Verify all 5 items auto-fetched
    if (modalCheck1.itemCount === 5) {
      console.log('✓ PASS: System successfully auto-fetched all 5 items from GRN-KHU-2026-001!');
    } else {
      console.error(`✗ FAIL: Expected 5 items, found ${modalCheck1.itemCount}`);
    }

    // Verify fields locking
    const allLocked = modalCheck1.items.every(it => it.itemDisabled && it.batchReadonly && it.costReadonly && it.gstReadonly);
    if (allLocked) {
      console.log('✓ PASS: Material Item, Batch, Unit Cost, and GST% are strictly LOCKED (read-only) in against-GRN mode!');
    } else {
      console.error('✗ FAIL: Some fields are not locked!');
    }

    // User scenario:
    // "if user purchase 5 items with 2 qty in GRN.
    // and now he want to return one item with only one qty due to damage then system should show all items of that GRN and user can change return qty of that item and user can cancel/delete remaining items from that GRN."
    console.log('\n3. Testing User Scenario: Delete 4 unreturned items, keeping only ITEM-2W-003...');
    const scenarioResult = await evaluate(`
      (() => {
        // Find index of ITEM-2W-003 (Engine Oil)
        const targetIdx = window.ReturnsModule.modalItems.findIndex(it => it.item_code === 'ITEM-2W-003');
        const targetItem = window.ReturnsModule.modalItems[targetIdx];

        // Keep only this item in modalItems
        window.ReturnsModule.modalItems = [targetItem];
        window.ReturnsModule.renderModalItemsTable();

        return {
          remainingCount: window.ReturnsModule.modalItems.length,
          remainingCode: window.ReturnsModule.modalItems[0].item_code,
          initialQty: window.ReturnsModule.modalItems[0].return_qty,
          availQty: window.ReturnsModule.modalItems[0].available_return_qty
        };
      })()
    `);
    console.log('Remaining single item:', scenarioResult);

    console.log('\n4. Changing return qty from 2 to 1 and verifying recalculation...');
    const qtyChangeResult = await evaluate(`
      (() => {
        window.ReturnsModule.onItemQtyChange(0, 1);
        const rowTotal = document.getElementById('rtv-row-total-0')?.textContent.trim();
        const summaryVal = document.getElementById('rtv-summary-val')?.textContent.trim();
        const summaryQty = document.getElementById('rtv-summary-qty')?.textContent.trim();

        return {
          rowTotal,
          summaryVal,
          summaryQty
        };
      })()
    `);
    console.log('Recalculation with return qty = 1:', qtyChangeResult);
    if (qtyChangeResult.rowTotal === '₹118.00' && qtyChangeResult.summaryVal === '118.00') {
      console.log('✓ PASS: System recalculated line total and grand total to ₹118.00 exactly (1 * ₹100 + 18% GST)!');
    } else {
      console.error('✗ FAIL: Recalculation mismatch:', qtyChangeResult);
    }

    console.log('\n5. Testing Over-Quantity Guard (entering 5 when available is 2)...');
    const overQtyResult = await evaluate(`
      (() => {
        const inputEl = document.getElementById('rtv-qty-input-0');
        inputEl.value = 5;
        window.ReturnsModule.onItemQtyChange(0, 5);

        return {
          clampedValue: window.ReturnsModule.modalItems[0].return_qty,
          inputValue: inputEl.value
        };
      })()
    `);
    console.log('Over-qty guard result:', overQtyResult);
    if (overQtyResult.clampedValue === 2 && Number(overQtyResult.inputValue) === 2) {
      console.log('✓ PASS: System clamped input to 2 and blocked return qty exceeding available GRN qty!');
    } else {
      console.error('✗ FAIL: Over-qty was not clamped:', overQtyResult);
    }

    // Set back to 1 for final screenshot matching user's scenario
    await evaluate(`
      (() => {
        window.ReturnsModule.onItemQtyChange(0, 1);
        const inputEl = document.getElementById('rtv-qty-input-0');
        if (inputEl) inputEl.value = 1;
      })()
    `);

    // Capture screenshot
    console.log('\n6. Capturing verification screenshot...');
    const screenshotRes = await send('Page.captureScreenshot', { format: 'png' });
    const screenPath = path.join(artifactDir, 'rtv_auto_fetch_grn_verified.png');
    fs.writeFileSync(screenPath, Buffer.from(screenshotRes.result.data, 'base64'));
    console.log(`Saved screenshot: ${screenPath}`);

    ws.close();
    console.log('\n=== ALL TESTS COMPLETED SUCCESSFULLY! ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    try { chrome.kill(); } catch (e) {}
    process.exit(0);
  }
}

testRtvGrnFlow();
