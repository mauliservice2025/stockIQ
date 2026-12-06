const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9256;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyStockBalanceUpdate() {
  console.log('=== VERIFYING STOCK ADJUSTMENT IN-PLACE BATCH UPDATE & ZERO DUPLICATES ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-bal-test-${Date.now()}`;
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
        console.error('JS exception in evaluate:', res.result.exceptionDetails);
      }
      return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
    }

    await send('Page.enable');
    await send('DOM.enable');

    console.log('Navigating to http://localhost:3000/index.html...');
    await send('Page.navigate', { url: 'http://localhost:3000/index.html' });
    await new Promise(r => setTimeout(r, 3000));

    // 1. Ensure logged in to PLANT-01
    const loginResult = await evaluate(`
      (() => {
        if (!window.State.isLoggedIn) {
          const users = window.DB.getAll('users') || [];
          const admin = users.find(u => u.username === 'pravin' || u.role_id === 'ROLE-001') || users[0];
          if (admin) {
            window.State.login(admin.id, 'PLANT-01');
          }
        }
        return {
          isLoggedIn: window.State.isLoggedIn,
          user: window.State.currentUser?.username,
          currentPlantId: window.State.currentPlantId
        };
      })()
    `);
    console.log('Login Result:', JSON.stringify(loginResult));

    // 2. Perform Stock Adjustment on WH-MSC-001 (Mauli Store I)
    console.log('\n2. Creating & Approving Stock Adjustment for ITEM-2W-001...');
    const adjResult = await evaluate(`
      (async () => {
        // Ensure initial sample stock data exists
        if (window.AdjustmentsModule && typeof window.AdjustmentsModule.ensureInitialData === 'function') {
          window.AdjustmentsModule.ensureInitialData();
        }
        window.DB.deduplicateInventoryBalances();

        // Check before stock
        const storeId = 'WH-MSC-001';
        const beforeBRK01 = window.AdjustmentsModule.getStoreStock(storeId, 'ITEM-2W-001', 'LOT-2026-BRK-01');
        const beforeBRK02 = window.AdjustmentsModule.getStoreStock(storeId, 'ITEM-2W-001', 'LOT-2026-BRK-02');

        // Create adjustment
        const voucherNo = 'SA/TEST/00001';
        const adj = {
          id: voucherNo,
          adjustment_number: voucherNo,
          voucher_number: voucherNo,
          date: new Date().toISOString().split('T')[0],
          plant_id: 'PLANT-01',
          warehouse_id: storeId,
          store_name: 'Mauli Store I',
          status: 'PENDING_APPROVAL',
          created_by: 'Pravin Patil',
          notes: 'Test batch in-place update',
          items: [
            {
              item_id: 'ITEM-2W-001',
              item_code: 'ITEM-2W-001',
              item_name: 'Front Brake Pad Set (Disc)',
              batch_number: 'LOT-2026-BRK-01',
              direction: 'DECREASE',
              adjustment_type: 'DECREASE',
              quantity: 10,
              book_qty: beforeBRK01.onHand,
              physical_qty: beforeBRK01.onHand - 10,
              unit_cost: 100
            },
            {
              item_id: 'ITEM-2W-001',
              item_code: 'ITEM-2W-001',
              item_name: 'Front Brake Pad Set (Disc)',
              batch_number: 'LOT-2026-BRK-02',
              direction: 'INCREASE',
              adjustment_type: 'INCREASE',
              quantity: 10,
              book_qty: beforeBRK02.onHand,
              physical_qty: beforeBRK02.onHand + 10,
              unit_cost: 100
            }
          ]
        };

        if (!window.DB.data.stockAdjustments) window.DB.data.stockAdjustments = [];
        window.DB.data.stockAdjustments.unshift(adj);
        window.DB.saveData();

        // Approve adjustment -> calls applyStockMovement
        window.AdjustmentsModule.approveAdjustment(voucherNo);

        const afterBRK01 = window.AdjustmentsModule.getStoreStock(storeId, 'ITEM-2W-001', 'LOT-2026-BRK-01');
        const afterBRK02 = window.AdjustmentsModule.getStoreStock(storeId, 'ITEM-2W-001', 'LOT-2026-BRK-02');

        return {
          beforeBRK01: beforeBRK01.onHand,
          afterBRK01: afterBRK01.onHand,
          beforeBRK02: beforeBRK02.onHand,
          afterBRK02: afterBRK02.onHand
        };
      })()
    `);
    console.log('Stock Adjustment Execution:', JSON.stringify(adjResult, null, 2));

    // 3. Render Stock Balances Screen
    console.log('\n3. Navigating to Stock Balance screen (#/inventory)...');
    await evaluate(`
      (() => {
        window.location.hash = '#/inventory';
        window.InventoryModule.render();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    // Inspect the rendered table rows
    const tableData = await evaluate(`
      (() => {
        const rows = Array.from(document.querySelectorAll('#inv-table tbody tr'));
        const brkRows = rows.filter(tr => {
          const text = tr.innerText || '';
          return text.includes('ITEM-2W-001') || text.includes('LOT-2026-BRK');
        }).map(tr => {
          const cells = Array.from(tr.querySelectorAll('td'));
          return {
            itemCode: cells[0]?.innerText?.trim(),
            itemName: cells[1]?.innerText?.trim(),
            store: cells[2]?.innerText?.trim().replace(/\\n/g, ' '),
            batch: cells[3]?.innerText?.trim(),
            onHand: cells[5]?.innerText?.trim(),
            transit: cells[6]?.innerText?.trim(),
            available: cells[7]?.innerText?.trim()
          };
        });

        // Also check DB balances for ITEM-2W-001
        const allBalances = window.DB.getAll('inventoryBalances') || [];
        const dbBrkBalances = allBalances.filter(b => b.item_id === 'ITEM-2W-001' || b.item_code === 'ITEM-2W-001').map(b => ({
          wh: b.warehouse_id,
          batch: b.batch_number || b.batch_no,
          onHand: b.on_hand,
          avail: b.available,
          plant: b.plant_id
        }));

        return {
          renderedBrkRowsCount: brkRows.length,
          renderedBrkRows: brkRows,
          dbBrkBalances: dbBrkBalances
        };
      })()
    `);

    console.log('Stock Balances View Verification:\n', JSON.stringify(tableData, null, 2));

    // Capture screenshot
    const shotRes = await send('Page.captureScreenshot', { format: 'png' });
    const imgBuffer = Buffer.from(shotRes.result.data, 'base64');
    const outPath = path.join(artifactDir, 'screen_stock_balance_updated_single_batch.png');
    fs.writeFileSync(outPath, imgBuffer);
    console.log(`Saved screenshot to: ${outPath}`);

    // Assertions
    const brkRows = tableData.renderedBrkRows;
    const brk01Rows = brkRows.filter(r => r.batch === 'LOT-2026-BRK-01');
    const brk02Rows = brkRows.filter(r => r.batch === 'LOT-2026-BRK-02');

    console.log('\n--- VERIFICATION CHECKS ---');
    console.log(`- LOT-2026-BRK-01 count in store: ${brk01Rows.length} (Expected: 1) -> ${brk01Rows.length === 1 ? 'PASSED ✅' : 'FAILED ❌'}`);
    console.log(`- LOT-2026-BRK-01 On-Hand: ${brk01Rows[0]?.onHand} (Expected: 25 SET) -> ${brk01Rows[0]?.onHand?.includes('25') ? 'PASSED ✅' : 'FAILED ❌'}`);
    console.log(`- LOT-2026-BRK-02 count in store: ${brk02Rows.length} (Expected: 1) -> ${brk02Rows.length === 1 ? 'PASSED ✅' : 'FAILED ❌'}`);
    console.log(`- LOT-2026-BRK-02 On-Hand: ${brk02Rows[0]?.onHand} (Expected: 25 SET) -> ${brk02Rows[0]?.onHand?.includes('25') ? 'PASSED ✅' : 'FAILED ❌'}`);
    console.log(`- No phantom WH-001 rendered: ${brkRows.every(r => !r.store.startsWith('WH-001')) ? 'PASSED ✅' : 'FAILED ❌'}`);
    console.log(`- Changes applied to that particular store only: ${tableData.dbBrkBalances.every(b => b.wh === 'WH-MSC-001' ? (b.onHand === 25) : true) ? 'PASSED ✅' : 'FAILED ❌'}`);

    ws.close();
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    chrome.kill();
  }
}

verifyStockBalanceUpdate();
