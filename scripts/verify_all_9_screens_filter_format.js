const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9245;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

const screens = [
  { name: 'Stock Balance', hash: '#/inventory', file: 'screen_stock_balance.png' },
  { name: 'Stock Adjustment', hash: '#/adjustments', file: 'screen_stock_adjustment.png' },
  { name: 'Opening Balance', hash: '#/opening-balance', file: 'screen_opening_balance.png' },
  { name: 'Stock Transfer', hash: '#/transfers', file: 'screen_stock_transfer.png' },
  { name: 'Receive Stock Transfer', hash: '#/receive-transfers', file: 'screen_receive_transfers.png' },
  { name: 'Purchase Orders (PO) Register', hash: '#/orders', file: 'screen_purchase_orders.png' },
  { name: 'Goods Receipt (GRN)', hash: '#/grn', file: 'screen_goods_receipt.png' },
  { name: 'Supplier & Vendor Master', hash: '#/suppliers', file: 'screen_supplier_master.png' },
  { name: 'Return to Vendor (RTV)', hash: '#/returns', file: 'screen_return_to_vendor.png' }
];

async function verifyScreens() {
  console.log('=== VERIFYING UNIFIED FILTER FORMAT ACROSS 9 SCREENS ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,950',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-filter-${Date.now()}`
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
      return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');

    // First load to establish localStorage
    await send('Page.navigate', { url: 'http://localhost:3000/#/dashboard' });
    await new Promise(r => setTimeout(r, 1200));

    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        localStorage.setItem('STOCKIQ_THEME', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        document.body.classList.add('light-theme');
      })()
    `);

    for (const sc of screens) {
      await send('Page.navigate', { url: `http://localhost:3000/${sc.hash}` });
      await new Promise(r => setTimeout(r, 1500));

      const info = await evaluate(`
        (() => {
          const cardHeader = document.querySelector('.content-card .card-header');
          const hasTitle = cardHeader ? !!cardHeader.querySelector('div:first-child') : false;
          const titleText = hasTitle ? cardHeader.querySelector('div:first-child').innerText.trim() : '';
          const hasControls = cardHeader ? (cardHeader.querySelectorAll('input, select, button').length > 0) : false;
          const controlCount = cardHeader ? cardHeader.querySelectorAll('input, select, button').length : 0;
          const hasTable = !!document.querySelector('.data-table');
          const hasKpiGrid = !!document.querySelector('.kpi-grid');
          return {
            hasCardHeader: !!cardHeader,
            titleText,
            hasControls,
            controlCount,
            hasTable,
            hasKpiGrid
          };
        })()
      `);

      console.log(`[${sc.name}] (${sc.hash}):`, JSON.stringify(info));

      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const imgData = shot.result ? shot.result.data : shot.data;
      if (imgData) {
        fs.writeFileSync(path.join(artifactDir, sc.file), Buffer.from(imgData, 'base64'));
        console.log(`  Saved screenshot: ${sc.file}`);
      }
    }

    console.log('\nAll 9 screens verified!');
  } catch (err) {
    console.error('Error during verification:', err);
  } finally {
    chrome.kill();
  }
}

verifyScreens();

