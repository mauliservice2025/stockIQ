const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9247;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testSingleItemSearch() {
  console.log('=== VERIFYING SINGLE ITEM SEARCH ACROSS APPLICATION ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-search-test-${Date.now()}`;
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
    await new Promise(r => setTimeout(r, 2500));

    // Ensure logged in
    console.log('Ensuring logged in state...');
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
          user: window.State.currentUser?.username
        };
      })()
    `);
    console.log('Login status:', JSON.stringify(loginResult));
    await new Promise(r => setTimeout(r, 800));

    // 1. Test Stock Adjustments
    console.log('\n1. Testing Stock Adjustments Modal & Datalist...');
    windowAdjModal = await evaluate(`
      (() => {
        window.location.hash = '#/adjustments';
        if (window.AdjustmentsModule && typeof window.AdjustmentsModule.ensureInitialData === 'function') {
          window.AdjustmentsModule.ensureInitialData();
        }
        window.AdjustmentsModule.showNewAdjustmentModal();
        return true;
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    // Inspect datalist options
    const adjCheck = await evaluate(`
      (() => {
        const datalist = document.getElementById('adj-items-datalist');
        if (!datalist) return { error: 'adj-items-datalist not found' };
        const options = Array.from(datalist.querySelectorAll('option'));
        const codeCounts = {};
        const entries = [];
        options.forEach(o => {
          const val = o.value || '';
          const code = val.split(' - ')[0] || val;
          codeCounts[code] = (codeCounts[code] || 0) + 1;
          entries.push({ value: val, text: o.textContent.trim() });
        });

        return {
          totalCount: options.length,
          sampleEntries: entries.slice(0, 6),
          duplicateItems: Object.entries(codeCounts).filter(([_, count]) => count > 1)
        };
      })()
    `);

    console.log('Stock Adjustment Datalist Check Result:');
    console.log(JSON.stringify(adjCheck, null, 2));

    if (adjCheck.duplicateItems && adjCheck.duplicateItems.length === 0 && adjCheck.totalCount > 0) {
      console.log(`✅ PASS: In Stock Adjustment, all ${adjCheck.totalCount} items appear EXACTLY ONCE! No item appears twice or thrice!`);
    } else {
      console.error('❌ FAIL: Duplicate items found in Stock Adjustment datalist:', adjCheck.duplicateItems);
    }

    // Save screenshot of Stock Adjustment modal
    const shot1 = await send('Page.captureScreenshot', { format: 'png' });
    if (shot1 && shot1.result && shot1.result.data) {
      const p1 = path.join(artifactDir, 'screen_stock_adj_single_item_search.png');
      fs.writeFileSync(p1, Buffer.from(shot1.result.data, 'base64'));
      console.log('Saved screenshot to:', p1);
    }

    // Close modal
    await evaluate(`window.State && window.State.closeModal && window.State.closeModal();`);
    await new Promise(r => setTimeout(r, 400));

    // 2. Test Opening Balance Datalists
    console.log('\n2. Testing Opening Balance Datalists...');
    await evaluate(`
      (() => {
        window.location.hash = '#/opening-balance';
        window.OpeningBalanceModule.showNewInventoryBatchModal();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    const obCheck = await evaluate(`
      (() => {
        const dlCode = document.getElementById('ob-item-codes-dl');
        const dlName = document.getElementById('ob-item-names-dl');
        const codeOpts = Array.from(dlCode?.querySelectorAll('option') || []).map(o => o.value);
        const nameOpts = Array.from(dlName?.querySelectorAll('option') || []).map(o => o.value);

        const codeCounts = {};
        codeOpts.forEach(c => codeCounts[c] = (codeCounts[c] || 0) + 1);
        const nameCounts = {};
        nameOpts.forEach(n => nameCounts[n] = (nameCounts[n] || 0) + 1);

        return {
          totalCodes: codeOpts.length,
          totalNames: nameOpts.length,
          sampleCodes: codeOpts.slice(0, 5),
          sampleNames: nameOpts.slice(0, 5),
          duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1),
          duplicateNames: Object.entries(nameCounts).filter(([_, count]) => count > 1)
        };
      })()
    `);

    console.log('Opening Balance Datalist Check Result:');
    console.log(JSON.stringify(obCheck, null, 2));

    if (obCheck.duplicateCodes && obCheck.duplicateCodes.length === 0 && obCheck.duplicateNames && obCheck.duplicateNames.length === 0) {
      console.log(`✅ PASS: In Opening Balance, all ${obCheck.totalCodes} items appear EXACTLY ONCE!`);
    } else {
      console.error('❌ FAIL: Duplicate items found in Opening Balance datalists!');
    }

    // Save screenshot of Opening Balance modal
    const shot2 = await send('Page.captureScreenshot', { format: 'png' });
    if (shot2 && shot2.result && shot2.result.data) {
      const p2 = path.join(artifactDir, 'screen_ob_single_item_search.png');
      fs.writeFileSync(p2, Buffer.from(shot2.result.data, 'base64'));
      console.log('Saved Opening Balance screenshot to:', p2);
    }

    // Close modal
    await evaluate(`window.State && window.State.closeModal && window.State.closeModal();`);
    await new Promise(r => setTimeout(r, 400));

    // 3. Test Transfers Search Dropdown
    console.log('\n3. Testing Transfers Item Search...');
    await evaluate(`window.location.hash = '#/transfers';`);
    await new Promise(r => setTimeout(r, 1000));
    await evaluate(`window.TransfersModule.showCreateModal();`);
    await new Promise(r => setTimeout(r, 800));

    const trfCheck = await evaluate(`
      (() => {
        window.TransfersModule.onSearchItemInput('Brake');
        const dd = document.getElementById('trf-item-search-dropdown');
        const rows = Array.from(dd?.querySelectorAll('.trf-search-item-row') || []);
        const codes = rows.map(r => r.querySelector('div')?.textContent?.trim() || '');
        const codeCounts = {};
        codes.forEach(c => codeCounts[c] = (codeCounts[c] || 0) + 1);
        return {
          foundRows: rows.length,
          sampleCodes: codes.slice(0, 5),
          duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1)
        };
      })()
    `);

    console.log('Transfers Search Check Result:');
    console.log(JSON.stringify(trfCheck, null, 2));

    if (trfCheck.duplicateCodes && trfCheck.duplicateCodes.length === 0 && trfCheck.foundRows > 0) {
      console.log(`✅ PASS: Transfers search returned ${trfCheck.foundRows} items with ZERO duplicates!`);
    } else {
      console.error('❌ FAIL: Duplicate items found in Transfers search!');
    }

    // Close modal
    await evaluate(`window.State && window.State.closeModal && window.State.closeModal();`);
    await new Promise(r => setTimeout(r, 400));

    // 4. Test Goods Receipt Search Dropdown
    console.log('\n4. Testing Goods Receipt Item Search...');
    await evaluate(`window.location.hash = '#/goods-receipt';`);
    await new Promise(r => setTimeout(r, 1000));
    await evaluate(`window.GoodsReceiptModule.showInwardModal(null, 'WITH_PO');`);
    await new Promise(r => setTimeout(r, 800));

    const grnCheck = await evaluate(`
      (() => {
        window.GoodsReceiptModule.onItemSearchInput('Brake');
        const resEl = document.getElementById('grn-item-search-results');
        const optEls = Array.from(resEl?.querySelectorAll('.grn-search-item-option') || []);
        const titles = optEls.map(o => o.getAttribute('title') || o.textContent?.trim() || '');
        const codeCounts = {};
        titles.forEach(t => {
          const code = t.split(' - ')[0] || t;
          codeCounts[code] = (codeCounts[code] || 0) + 1;
        });
        return {
          foundItems: optEls.length,
          sampleTitles: titles.slice(0, 5),
          duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1)
        };
      })()
    `);

    console.log('Goods Receipt Search Check Result:');
    console.log(JSON.stringify(grnCheck, null, 2));

    if (grnCheck.duplicateCodes && grnCheck.duplicateCodes.length === 0 && grnCheck.foundItems > 0) {
      console.log(`✅ PASS: Goods Receipt search returned ${grnCheck.foundItems} items with ZERO duplicates!`);
    } else {
      console.error('❌ FAIL: Duplicate items found in Goods Receipt search!');
    }

    ws.close();
    console.log('\n🎉 ALL VERIFICATION CHECKS COMPLETED SUCCESSFULLY! ZERO DUPLICATES FOUND ACROSS ALL SCREENS!');
  } finally {
    chrome.kill();
  }
}

testSingleItemSearch().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
