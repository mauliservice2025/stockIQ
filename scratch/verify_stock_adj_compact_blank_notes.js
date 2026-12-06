const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9254;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testStockAdjCompactBlankNotes() {
  console.log('=== VERIFYING STOCK ADJUSTMENT COMPACT LAYOUT & BLANK LINE NOTES ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-adj-test-${Date.now()}`;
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

    // Ensure login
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

    // Open Stock Adjustment module and modal
    const testResult = await evaluate(`
      (async () => {
        window.location.hash = '#/adjustments';
        if (window.AdjustmentsModule && typeof window.AdjustmentsModule.render === 'function') {
          window.AdjustmentsModule.render();
        }
        await new Promise(r => setTimeout(r, 600));

        // Open Create Stock Adjustment modal
        window.AdjustmentsModule.showNewAdjustmentModal();
        await new Promise(r => setTimeout(r, 400));

        // Add items to have 4 rows total
        window.AdjustmentsModule.quickAddModalItem('ITEM-2W-001');
        await new Promise(r => setTimeout(r, 200));
        window.AdjustmentsModule.quickAddModalItem('ITEM-2W-002');
        await new Promise(r => setTimeout(r, 200));
        window.AdjustmentsModule.quickAddModalItem('ITEM-2W-003');
        await new Promise(r => setTimeout(r, 200));
        window.AdjustmentsModule.quickAddModalItem('ITEM-2W-004');
        await new Promise(r => setTimeout(r, 300));

        // Inspect rows & spacing
        const form = document.getElementById('new-adj-form');
        const modalContainer = document.querySelector('.modal-container.modal-fullscreen');
        const modalBody = document.querySelector('.modal-container.modal-fullscreen .modal-body');
        const modalHeader = document.querySelector('.modal-container.modal-fullscreen .modal-header');
        const voucherBox = form.children[0];
        const lineCard = form.children[1];

        const rows = Array.from(document.querySelectorAll('#adj-modal-items-tbody tr'));
        const rowData = rows.map((tr, i) => {
          const itemInput = tr.querySelector('.adj-item-search-input');
          const inputs = Array.from(tr.querySelectorAll('input[type="text"]'));
          const noteInput = inputs[inputs.length - 1];
          return {
            rowIndex: i + 1,
            itemText: itemInput ? itemInput.value : '',
            noteValue: noteInput ? noteInput.value : null,
            placeholder: noteInput ? noteInput.placeholder : null
          };
        });

        return {
          modalBodyPadding: modalBody ? window.getComputedStyle(modalBody).padding : null,
          modalHeaderPadding: modalHeader ? window.getComputedStyle(modalHeader).padding : null,
          formGap: form ? window.getComputedStyle(form).gap : null,
          voucherPadding: voucherBox ? window.getComputedStyle(voucherBox).padding : null,
          voucherGap: voucherBox ? window.getComputedStyle(voucherBox).gap : null,
          lineCardPadding: lineCard ? window.getComputedStyle(lineCard).padding : null,
          rowsCount: rows.length,
          rowData: rowData
        };
      })()
    `);

    console.log('Test Result:', JSON.stringify(testResult, null, 2));

    // Capture screenshot
    const shotRes = await send('Page.captureScreenshot', { format: 'png' });
    const imgBuffer = Buffer.from(shotRes.result.data, 'base64');
    const outPath = path.join(artifactDir, 'screen_stock_adj_compact_blank_notes.png');
    fs.writeFileSync(outPath, imgBuffer);
    console.log(`Saved screenshot to: ${outPath}`);

    // Assertions
    const res = testResult;
    const allNotesBlank = res && res.rowData && res.rowData.length > 0 && res.rowData.every(r => r.noteValue === '');
    console.log(`\nVerification:`);
    if (res) {
      console.log(`- Total rows: ${res.rowsCount}`);
      console.log(`- Modal body padding: ${res.modalBodyPadding}`);
      console.log(`- Modal header padding: ${res.modalHeaderPadding}`);
      console.log(`- Form gap: ${res.formGap}`);
      console.log(`- Voucher particulars padding: ${res.voucherPadding}`);
      console.log(`- Line card padding: ${res.lineCardPadding}`);
      console.log(`- All Line Justification / Note fields blank: ${allNotesBlank ? 'PASSED ✅' : 'FAILED ❌'}`);
      res.rowData.forEach(r => {
        console.log(`  Row ${r.rowIndex}: item="${r.itemText}", noteValue="${r.noteValue}" (placeholder="${r.placeholder}")`);
      });
    }

    ws.close();
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    chrome.kill();
  }
}

testStockAdjCompactBlankNotes();
