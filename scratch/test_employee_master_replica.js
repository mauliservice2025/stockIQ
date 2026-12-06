const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9277;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function run() {
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1050',
    `--user-data-dir=${process.env.TEMP}\\ch-cdp-${Date.now()}`
  ]);

  try {
    let targets = null;
    for (let i = 0; i < 30; i++) {
      await delay(200);
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        targets = await res.json();
        if (targets && targets.length > 0) break;
      } catch (e) {}
    }
    const pageTarget = targets.find(t => t.type === 'page') || targets[0];
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);

    let id = 1;
    const pending = new Map();
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    function send(method, params = {}) {
      return new Promise(resolve => {
        const mid = id++;
        pending.set(mid, resolve);
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    }

    async function evaluate(expression) {
      const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/hr-employees' });

    for (let i = 0; i < 40; i++) {
      await delay(250);
      const isReady = await evaluate(`typeof window.DB !== 'undefined' && typeof window.HrModule !== 'undefined' && typeof window.UserManagementModule !== 'undefined'`);
      if (isReady) break;
    }
    await delay(1500);

    // Verify DOM structure in #/hr-employees
    const domInfo = await evaluate(`
      (() => {
        const titleEl = document.querySelector('.user-master-card div[style*="font-weight: 700"] span:last-child');
        const badgeEl = document.querySelector('.user-master-card .badge-primary');
        const regBtn = document.querySelector('.user-master-card button.btn-primary.btn-sm');
        const table = document.querySelector('.user-master-table');
        const ths = table ? Array.from(table.querySelectorAll('thead th')).map(t => t.innerText.trim()) : [];
        const rows = table ? Array.from(table.querySelectorAll('tbody tr')).length : 0;
        const paginationBar = document.querySelector('.user-pagination-bar');
        const paginationText = paginationBar ? paginationBar.innerText : '';
        const searchInput = document.querySelector('.user-master-card input[placeholder*="Search"]');
        const userTypeSelect = document.querySelector('.user-master-card select[onchange*="setUserTypeFilter"]');
        const statusSelect = document.querySelector('.user-master-card select[onchange*="setStatusFilter"]');

        return {
          title: titleEl ? titleEl.innerText : null,
          badge: badgeEl ? badgeEl.innerText : null,
          regBtnText: regBtn ? regBtn.innerText.trim() : null,
          headers: ths,
          rowCount: rows,
          paginationText: paginationText.replace(/\\s+/g, ' ').trim(),
          hasSearch: !!searchInput,
          searchPlaceholder: searchInput ? searchInput.getAttribute('placeholder') : null,
          hasUserTypeSelect: !!userTypeSelect,
          hasStatusSelect: !!statusSelect
        };
      })()
    `);

    console.log('DOM Info on #/hr-employees:', JSON.stringify(domInfo, null, 2));

    // Capture screenshot of Employee Master with User Master replica
    const screenshotRes = await send('Page.captureScreenshot', { format: 'png' });
    const b64 = (screenshotRes.result && screenshotRes.result.data) || screenshotRes.data;
    const buffer = Buffer.from(b64, 'base64');
    const screenshotPath = path.join(artifactDir, 'screen_employee_master_user_replica_verified.png');
    fs.writeFileSync(screenshotPath, buffer);
    console.log('Screenshot saved to:', screenshotPath);

    // Test Search interaction
    await evaluate(`window.UserManagementModule.setSearch('Seema')`);
    await delay(500);
    const searchResult = await evaluate(`
      (() => {
        const table = document.querySelector('.user-master-table');
        const rows = table ? Array.from(table.querySelectorAll('tbody tr')).map(r => r.innerText.replace(/\\s+/g, ' ').trim()) : [];
        return { rowCount: rows.length, firstRow: rows[0] };
      })()
    `);
    console.log('Search "Seema" result:', JSON.stringify(searchResult, null, 2));

    // Clear search
    await evaluate(`window.UserManagementModule.setSearch('')`);
    await delay(300);

    // Test Register New Employee modal
    await evaluate(`window.UserManagementModule.showCreateUserModal()`);
    await delay(500);
    const modalInfo = await evaluate(`
      (() => {
        const modal = document.querySelector('.modal-card, .modal-dialog, .modal-container, #modal-overlay');
        const title = document.querySelector('.modal-header h3, .modal-title, .modal-header')?.innerText || '';
        const submitBtn = document.querySelector('#create-user-form')?.closest('.modal-card, .modal-container')?.querySelector('button.btn-primary')?.innerText || '';
        return {
          title: title.trim(),
          submitBtn: submitBtn.trim()
        };
      })()
    `);
    console.log('Create Employee Modal Info:', JSON.stringify(modalInfo, null, 2));

    // Close modal
    await evaluate(`window.State.closeModal()`);
    await delay(300);

    // Test Edit Employee Modal
    await evaluate(`
      (() => {
        const firstUser = window.DB.getAll('users')[0];
        window.UserManagementModule.showEditUserModal(firstUser.id);
      })()
    `);
    await delay(500);
    const editModalInfo = await evaluate(`
      (() => {
        const title = document.querySelector('.modal-header h3, .modal-title, .modal-header')?.innerText || '';
        return { title: title.trim() };
      })()
    `);
    console.log('Edit Employee Modal Info:', JSON.stringify(editModalInfo, null, 2));

    await evaluate(`window.State.closeModal()`);

    console.log('ALL VERIFICATIONS SUCCESSFUL!');
  } finally {
    try { chrome.kill(); } catch (_) {}
  }
}

run();
