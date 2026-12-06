const { spawn } = require('child_process');
const fs = require('fs');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9255;

async function inspectDb() {
  const userDataDir = `${process.env.TEMP}\\chrome-inspect-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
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
    await new Promise(r => setTimeout(r, 3500));

    const state = await evaluate(`
      (() => {
        if (!window.State.isLoggedIn) {
          const users = window.DB.getAll('users') || [];
          const admin = users.find(u => u.username === 'pravin' || u.role_id === 'ROLE-001') || users[0];
          if (admin) {
            window.State.login(admin.id, 'PLANT-01');
          }
        }
        if (window.AdjustmentsModule && typeof window.AdjustmentsModule.showNewAdjustmentModal === 'function') {
          window.AdjustmentsModule.showNewAdjustmentModal();
        }
        const whs = window.DB.getAll('warehouses') || [];
        const balances = window.DB.getAll('inventoryBalances') || [];
        const plants = window.DB.getAll('plants') || [];
        return {
          currentPlantId: window.State?.currentPlantId,
          plants: plants.map(p => ({ id: p.id, code: p.code, name: p.name, is_active: p.is_active })),
          warehouses: whs.map(w => ({ id: w.id, code: w.code, name: w.name, plant_id: w.plant_id })),
          balancesCount: balances.length,
          item2w001Balances: balances.filter(b => b.item_id === 'ITEM-2W-001' || b.item_code === 'ITEM-2W-001').map(b => ({
            id: b.id,
            warehouse_id: b.warehouse_id,
            store_id: b.store_id,
            plant_id: b.plant_id,
            batch_number: b.batch_number || b.batch_no,
            on_hand: b.on_hand,
            available: b.available,
            valuation_rate: b.valuation_rate
          }))
        };
      })()
    `);

    console.log('App DB State:\n', JSON.stringify(state, null, 2));

    ws.close();
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    chrome.kill();
  }
}

inspectDb();
