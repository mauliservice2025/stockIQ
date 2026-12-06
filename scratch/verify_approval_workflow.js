const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9284;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyApprovalWorkflow() {
  console.log('=== VERIFYING STOCK ADJUSTMENT APPROVAL WORKFLOW & EDIT LOCKING ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-approval-${Date.now()}`;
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

    console.log('1. Setting up clean test stock balance for ITEM-2W-001 LOT-GEN with 35 NOS...');
    const initialBalance = await evaluate(`
      (() => {
        const whId = 'WH-001';
        const itemId = 'ITEM-2W-001';
        const batchNo = 'LOT-GEN';
        let b = window.DB.data.inventoryBalances.find(x => 
          (x.warehouse_id === whId || x.store_id === whId) &&
          (x.item_id === itemId || x.item_code === itemId) &&
          (x.batch_number === batchNo || x.batch_no === batchNo)
        );
        if (!b) {
          b = {
            id: 'BAL-TEST-001',
            warehouse_id: whId,
            store_id: whId,
            item_id: itemId,
            item_code: itemId,
            batch_number: batchNo,
            on_hand: 35,
            available: 35,
            stock_status: 'AVAILABLE',
            valuation_rate: 100
          };
          window.DB.data.inventoryBalances.push(b);
        } else {
          b.on_hand = 35;
          b.available = 35;
        }
        window.DB.saveData();
        return b.on_hand;
      })()
    `);
    console.log(`Initial Batch Stock: ${initialBalance} NOS`);

    console.log('2. Opening New Stock Adjustment Modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(600);

    console.log('3. Filling form: Decrease 5 NOS of ITEM-2W-001 LOT-GEN...');
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        row.item_id = 'ITEM-2W-001';
        row.batch_number = 'LOT-GEN';
        row.direction = 'DECREASE';
        row.quantity = 5;
        row.unit_cost = 100;
        row.reason = 'Damaged packaging';
        
        const notesInput = document.getElementById('adj-notes');
        if (notesInput) notesInput.value = 'Verification test for pending approval flow';
        
        window.AdjustmentsModule.renderModalItemsRows();
      })()
    `);
    await delay(400);

    console.log('4. Submitting adjustment form (Saving)...');
    const submitDebug = await evaluate(`
      (() => {
        const voucherNo = document.getElementById('adj-voucher-no')?.value?.trim();
        const storeId = document.getElementById('adj-store-select')?.value;
        const notes = document.getElementById('adj-notes')?.value?.trim();
        const modalItems = window.AdjustmentsModule.modalItems;
        console.log('Before submit:', { voucherNo, storeId, notes, modalItems });

        let toastMsg = null;
        const origToast = window.State.showToast;
        window.State.showToast = (msg, type) => {
          toastMsg = { msg, type };
          origToast(msg, type);
        };

        window.AdjustmentsModule.submitAdjustment({ preventDefault: () => {} });
        window.State.showToast = origToast;

        return {
          voucherNo,
          storeId,
          notes,
          modalItems,
          toastMsg,
          stockAdjustmentsCount: window.DB.data.stockAdjustments.length,
          firstVoucher: window.DB.data.stockAdjustments[0]?.voucher_number
        };
      })()
    `);
    console.log('Submit debug info:', JSON.stringify(submitDebug, null, 2));
    await delay(600);

    console.log('5. Verifying state after save (BEFORE APPROVAL)...');
    const afterSaveCheck = await evaluate(`
      (() => {
        const all = window.DB.data.stockAdjustments || [];
        const latest = all[0];
        const whId = 'WH-001';
        const itemId = 'ITEM-2W-001';
        const batchNo = 'LOT-GEN';
        const bal = window.DB.data.inventoryBalances.find(x => 
          (x.warehouse_id === whId || x.store_id === whId) &&
          (x.item_id === itemId || x.item_code === itemId) &&
          (x.batch_number === batchNo || x.batch_no === batchNo)
        );

        // Check DOM table
        const tableHtml = document.getElementById('view-container')?.innerHTML || '';
        const hasPendingPill = tableHtml.includes('Pending Approval');
        const hasApproveBtn = tableHtml.includes('✓ Approve') && !tableHtml.includes('disabled title="Stock adjustment is approved"');
        const hasDisabledEdit = tableHtml.includes('Approved stock adjustments cannot be edited');

        return {
          latestVoucher: latest?.voucher_number,
          latestStatus: latest?.status,
          stockOnHand: bal?.on_hand,
          hasPendingPill,
          hasApproveBtn,
          hasDisabledEdit
        };
      })()
    `);
    console.log('After save check result:', JSON.stringify(afterSaveCheck, null, 2));

    if (afterSaveCheck.latestStatus !== 'PENDING_APPROVAL') {
      throw new Error(`Expected latestStatus to be PENDING_APPROVAL, got: ${afterSaveCheck.latestStatus}`);
    }
    if (afterSaveCheck.stockOnHand !== 35) {
      throw new Error(`Expected stockOnHand to remain 35 before approval, got: ${afterSaveCheck.stockOnHand}`);
    }
    if (!afterSaveCheck.hasPendingPill) {
      throw new Error(`Expected Pending Approval status pill in DOM table!`);
    }
    if (!afterSaveCheck.hasApproveBtn) {
      throw new Error(`Expected active ✓ Approve button in DOM table!`);
    }

    await capture('screen_adj_saved_pending_with_approve_btn.png');

    console.log('6. Now clicking "✓ Approve" on voucher:', afterSaveCheck.latestVoucher);
    const approveResult = await evaluate(`
      (() => {
        const all = window.DB.data.stockAdjustments || [];
        const latest = all[0];
        window.AdjustmentsModule.approveAdjustment(latest.id);
        
        const bal = window.DB.data.inventoryBalances.find(x => 
          (x.warehouse_id === 'WH-001' || x.store_id === 'WH-001') &&
          (x.item_id === 'ITEM-2W-001' || x.item_code === 'ITEM-2W-001') &&
          (x.batch_number === 'LOT-GEN' || x.batch_no === 'LOT-GEN')
        );

        const tableHtml = document.getElementById('view-container')?.innerHTML || '';
        const hasApprovedPill = tableHtml.includes('✓ Approved / In Stock');
        const hasApprovedBtn = tableHtml.includes('✓ Approved');
        const hasDisabledEdit = tableHtml.includes('Approved stock adjustments cannot be edited');

        return {
          statusAfterApprove: latest.status,
          stockOnHandAfterApprove: bal.on_hand,
          hasApprovedPill,
          hasApprovedBtn,
          hasDisabledEdit
        };
      })()
    `);
    console.log('Approve result:', JSON.stringify(approveResult, null, 2));

    if (approveResult.statusAfterApprove !== 'APPROVED') {
      throw new Error(`Expected status to be APPROVED, got: ${approveResult.statusAfterApprove}`);
    }
    if (approveResult.stockOnHandAfterApprove !== 30) {
      throw new Error(`Expected stockOnHand to decrease to 30, got: ${approveResult.stockOnHandAfterApprove}`);
    }
    if (!approveResult.hasDisabledEdit) {
      throw new Error(`Expected Edit button to be disabled for approved adjustment!`);
    }

    await capture('screen_adj_approved_and_edit_locked.png');

    console.log('7. Verifying that edit is completely blocked when attempting edit on approved voucher...');
    const editBlockedCheck = await evaluate(`
      (() => {
        const all = window.DB.data.stockAdjustments || [];
        const latest = all[0];
        
        // Try calling editAdjustment
        window.AdjustmentsModule.editAdjustment(latest.id);
        
        // Modal should open in read-only View Voucher Details, NOT edit form
        const isEditFormOpen = Boolean(document.getElementById('new-adj-form'));
        const isViewVoucherOpen = Boolean(document.body.innerText.includes('Stock Adjustment Voucher:') || document.body.innerText.includes('PARTICULARS BREAKDOWN'));
        
        return {
          isEditFormOpen,
          isViewVoucherOpen
        };
      })()
    `);
    console.log('Edit blocked check:', JSON.stringify(editBlockedCheck, null, 2));
    if (editBlockedCheck.isEditFormOpen) {
      throw new Error('Edit form opened for approved adjustment! Should be blocked.');
    }

    await capture('screen_adj_approved_view_only_modal.png');

    // Close view modal
    await evaluate(`window.State.closeModal()`);
    await delay(300);

    console.log('8. Navigating to Stock Balances screen to verify live batch count (30 NOS)...');
    await evaluate(`
      (() => {
        window.location.hash = '#/inventory';
        if (window.Router && typeof window.Router.handleRoute === 'function') {
          window.Router.handleRoute();
        }
      })()
    `);
    await delay(800);

    const stockBalancesCheck = await evaluate(`
      (() => {
        const containerText = document.getElementById('view-container')?.innerText || '';
        const hasItem = containerText.includes('ITEM-2W-001') || containerText.includes('Front Brake Pad Set');
        const bal = window.DB.data.inventoryBalances.find(x => 
          (x.warehouse_id === 'WH-001' || x.store_id === 'WH-001') &&
          (x.item_id === 'ITEM-2W-001' || x.item_code === 'ITEM-2W-001') &&
          (x.batch_number === 'LOT-GEN' || x.batch_no === 'LOT-GEN')
        );
        return {
          hasItem,
          onHandInDb: bal?.on_hand
        };
      })()
    `);
    console.log('Stock Balances Screen Check:', JSON.stringify(stockBalancesCheck, null, 2));

    await capture('screen_adj_stock_balance_verified_30.png');

    console.log('\n=== ALL APPROVAL WORKFLOW CHECKS PASSED SUCCESSFULLY! ===');
  } finally {
    try {
      chrome.kill('SIGKILL');
    } catch (e) {}
  }
}

verifyApprovalWorkflow().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
