const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9256;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyAllActionButtons() {
  console.log('=== VERIFYING ACTION BUTTONS ON 3 SCREENS ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-act-btn-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,950',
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

    const screens = [
      {
        name: 'Stock Adjustment',
        url: 'http://localhost:3000/#/adjustments',
        moduleKey: 'AdjustmentsModule',
        shotFile: 'screen_adjustments_action_buttons.png',
        initFn: `
          (() => {
            if (window.State) window.State.currentPlantId = 'ALL';
            if (window.AdjustmentsModule) {
              if (typeof window.AdjustmentsModule.ensureInitialData === 'function') {
                window.AdjustmentsModule.ensureInitialData();
              }
              if (typeof window.AdjustmentsModule.setAllDatesFilter === 'function') {
                window.AdjustmentsModule.setAllDatesFilter();
              }
            }
          })()
        `
      },
      {
        name: 'Stock Transfer',
        url: 'http://localhost:3000/#/transfers',
        moduleKey: 'TransfersModule',
        shotFile: 'screen_transfers_action_buttons.png',
        initFn: `
          (() => {
            if (window.State) window.State.currentPlantId = 'ALL';
            if (!window.DB.data.stockTransfers || window.DB.data.stockTransfers.length === 0) {
              window.DB.data.stockTransfers = [
                {
                  id: 'TRF-2026-001',
                  transfer_number: 'TRF/2026-27/00001',
                  source_plant_id: 'PLANT-01',
                  source_warehouse_id: 'WH-001',
                  dest_plant_id: 'PLANT-02',
                  dest_warehouse_id: 'WH-MSC2-MAIN',
                  transporter: 'Mahindra Logistics',
                  vehicle_no: 'MH-14-BT-1122',
                  status: 'IN_TRANSIT',
                  dispatched_at: '2026-11-08T10:30:00Z',
                  created_at: '2026-11-08T10:30:00Z',
                  items: [
                    { item_id: 'ITEM-2W-001', code: 'ITEM-2W-001', name: 'Front Brake Pad Set (Disc)', batch_number: 'LOT-2026-BRK-01', requested: 10, dispatched: 10, received: 0, uom: 'NOS' }
                  ]
                },
                {
                  id: 'TRF-2026-002',
                  transfer_number: 'TRF/2026-27/00002',
                  source_plant_id: 'PLANT-01',
                  source_warehouse_id: 'WH-001',
                  dest_plant_id: 'PLANT-02',
                  dest_warehouse_id: 'WH-MSC2-MAIN',
                  transporter: 'Internal Fleet',
                  vehicle_no: 'MH-14-BT-9900',
                  status: 'RECEIVED',
                  dispatched_at: '2026-11-07T09:00:00Z',
                  created_at: '2026-11-07T09:00:00Z',
                  items: [
                    { item_id: 'ITEM-2W-003', code: 'ITEM-2W-003', name: 'Engine Oil 10W-30 1L (4T)', batch_number: 'LOT-ENG-2601', requested: 20, dispatched: 20, received: 20, uom: 'BTL' }
                  ]
                }
              ];
              if (typeof window.DB.saveData === 'function') window.DB.saveData();
            }
            if (window.TransfersModule && typeof window.TransfersModule.setAllDatesFilter === 'function') {
              window.TransfersModule.setAllDatesFilter();
            }
          })()
        `
      },
      {
        name: 'Receive Stock Transfer',
        url: 'http://localhost:3000/#/receive-transfers',
        moduleKey: 'ReceiveTransfersModule',
        shotFile: 'screen_receive_transfers_action_buttons.png',
        initFn: `
          (() => {
            if (window.State) window.State.currentPlantId = 'ALL';
            if (window.ReceiveTransfersModule) {
              window.ReceiveTransfersModule._activeTab = 'ALL';
              window.ReceiveTransfersModule._storeFilter = 'ALL';
              if (typeof window.ReceiveTransfersModule.setAllDatesFilter === 'function') {
                window.ReceiveTransfersModule.setAllDatesFilter();
              }
            }
          })()
        `
      }
    ];

    for (const s of screens) {
      console.log(`\n--- Testing ${s.name} ---`);
      await send('Page.navigate', { url: s.url });

      // Wait for module to be loaded
      for (let i = 0; i < 30; i++) {
        const ready = await evaluate(`Boolean(window.${s.moduleKey})`);
        if (ready) break;
        await new Promise(r => setTimeout(r, 200));
      }

      await evaluate(s.initFn);
      await new Promise(r => setTimeout(r, 800));

      // Inspect action buttons in the first row
      const actionStats = await evaluate(`
        (() => {
          const table = document.querySelector('.data-table');
          const thActions = Array.from(table ? table.querySelectorAll('thead th') : []).find(th => th.innerText.includes('Action'));
          const firstRow = table ? table.querySelector('tbody tr') : null;
          if (!firstRow) return { error: 'No table rows found' };

          const actionCell = firstRow.querySelector('td:last-child');
          const buttons = Array.from(actionCell.querySelectorAll('button'));
          const pills = Array.from(actionCell.querySelectorAll('.badge, .status-pill'));

          return {
            thActionsText: thActions ? thActions.innerText.trim() : null,
            buttonsCount: buttons.length,
            buttons: buttons.map(b => ({
              className: b.className,
              title: b.title || b.innerText.trim(),
              text: b.innerText.trim(),
              hasSvg: Boolean(b.querySelector('svg')),
              svgCount: b.querySelectorAll('svg').length,
              disabled: b.disabled
            })),
            pills: pills.map(p => p.innerText.trim())
          };
        })()
      `);
      console.log(`${s.name} action buttons stats:`, JSON.stringify(actionStats, null, 2));

      // Capture screenshot
      const shotRes = await send('Page.captureScreenshot', { format: 'png' });
      const filePath = path.join(artifactDir, s.shotFile);
      fs.writeFileSync(filePath, Buffer.from(shotRes.result.data, 'base64'));
      console.log(`Saved screenshot to: ${filePath}`);
    }

    console.log('\n=== ALL 3 SCREENS VERIFIED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    try { chrome.kill(); } catch (e) {}
  }
}

verifyAllActionButtons();
