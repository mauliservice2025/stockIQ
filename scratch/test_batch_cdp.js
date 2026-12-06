const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9249;

async function test() {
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
      if (res.result && res.result.exceptionDetails) {
        console.error('JS exception:', res.result.exceptionDetails);
      }
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('DOM.enable');

    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
    for (let i = 0; i < 30; i++) {
      const ready = await evaluate('Boolean(window.AdjustmentsModule && typeof window.AdjustmentsModule.showNewAdjustmentModal === "function")');
      if (ready) break;
      await new Promise(r => setTimeout(r, 200));
    }

    // Open Stock Adjustment modal
    await evaluate('window.AdjustmentsModule.showNewAdjustmentModal()');
    await new Promise(r => setTimeout(r, 800));

    // Select ITEM-2W-001 in Row 1
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowItemChange(rowId, 'ITEM-2W-001');
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Switch Row 1 to Batch 2: LOT-2026-BRK-02
    await evaluate(`
      (() => {
        const rowId = window.AdjustmentsModule.modalItems[0].id;
        window.AdjustmentsModule.onModalRowBatchChange(rowId, 'LOT-2026-BRK-02');
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Add Row 2 with ITEM-2W-002
    await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-002');
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Add Row 3 with ITEM-2W-003
    await evaluate(`
      (() => {
        window.AdjustmentsModule.addModalItemRow('ITEM-2W-003');
      })()
    `);
    await new Promise(r => setTimeout(r, 400));

    // Verify row data
    const rowsSummary = await evaluate(`
      (() => {
        return window.AdjustmentsModule.modalItems.map((r, idx) => {
          const sysBook = document.getElementById('row-system-book-' + r.id)?.innerText.trim();
          return {
            rowIdx: idx + 1,
            itemId: r.item_id,
            batchNumber: r.batch_number,
            systemBook: sysBook,
            quantity: r.quantity,
            direction: r.direction
          };
        });
      })()
    `);
    console.log('Rows summary in modal:\n', JSON.stringify(rowsSummary, null, 2));

    // Enter a mandatory Remark
    await evaluate(`
      const rem = document.getElementById('adj-notes');
      if (rem) rem.value = 'Batch-level discrepancy verified during quarterly inventory physical count.';
    `);

    // Capture high quality screenshot
    const shotRes = await send('Page.captureScreenshot', { format: 'png' });
    const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
    const filePath = path.join(artifactDir, 'stock_adjustment_batch_dropdown.png');
    fs.writeFileSync(filePath, Buffer.from(shotRes.result.data, 'base64'));
    console.log('Saved screenshot to:', filePath);

    // Now submit the adjustment to verify ledger posting
    console.log('Submitting Stock Adjustment...');
    const submitRes = await evaluate(`
      (() => {
        const form = document.getElementById('new-adj-form');
        const submitEvent = new Event('submit', { cancelable: true, bubbles: true });
        window.AdjustmentsModule.submitAdjustment(submitEvent, true);
        return { success: true };
      })()
    `);
    console.log('Submit result:', submitRes);
    await new Promise(r => setTimeout(r, 600));

    // Verify inventory balances for each batch
    const verifyBalances = await evaluate(`
      (() => {
        const balances = window.DB.getAll('inventoryBalances') || [];
        const brk01 = balances.find(b => b.item_id === 'ITEM-2W-001' && b.batch_number === 'LOT-2026-BRK-01');
        const brk02 = balances.find(b => b.item_id === 'ITEM-2W-001' && b.batch_number === 'LOT-2026-BRK-02');
        const shA = balances.find(b => b.item_id === 'ITEM-2W-002' && b.batch_number === 'LOT-2026-SH-A');
        const shB = balances.find(b => b.item_id === 'ITEM-2W-002' && b.batch_number === 'LOT-2026-SH-B');
        return {
          brk01_on_hand: brk01?.on_hand, // Should still be 35
          brk02_on_hand: brk02?.on_hand, // Should be reduced to 14
          shA_on_hand: shA?.on_hand,     // Should be reduced to 39
          shB_on_hand: shB?.on_hand      // Should still be 25
        };
      })()
    `);
    console.log('Post-submission batch balances check:\n', JSON.stringify(verifyBalances, null, 2));

  } catch (e) {
    console.error('Error:', e);
  } finally {
    try { chrome.kill(); } catch (e) {}
  }
}
test();
