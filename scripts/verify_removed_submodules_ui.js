const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9234;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyRemovedSubmodulesUI() {
  console.log('=== VERIFYING REMOVAL OF 3 SUBMODULES FROM UI AND CODE ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-submodules-${Date.now()}`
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
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');
    await send('DOM.enable');

    console.log('Navigating to http://localhost:3000/#/item-master ...');
    await send('Page.navigate', { url: 'http://localhost:3000/#/item-master' });
    await new Promise(r => setTimeout(r, 1500));

    // Authenticate as System Administrator
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/item-master' });
    await new Promise(r => setTimeout(r, 2000));

    // Check Sub-navigation items on Item Master screen
    const subNavTabs = await evaluate(`
      (() => {
        const nav = document.getElementById('store-inventory-submodule-nav') || document.querySelector('.sub-nav-tabs');
        if (!nav) return { found: false };
        const items = Array.from(nav.querySelectorAll('button, a')).map(el => ({
          text: el.innerText.trim(),
          onclick: el.getAttribute('onclick'),
          href: el.getAttribute('href')
        }));
        return { found: true, items };
      })()
    `);

    console.log('SubNav Tabs on Item Master screen:', JSON.stringify(subNavTabs, null, 2));

    // Check Sidebar items
    const sidebarItems = await evaluate(`
      (() => {
        const links = Array.from(document.querySelectorAll('.sidebar a, .nav-item')).map(a => ({
          id: a.id,
          text: a.innerText.trim(),
          href: a.getAttribute('href')
        }));
        const removed = links.filter(l => 
          /physical\s*count/i.test(l.text) || 
          /warranty.*scrap/i.test(l.text) || 
          /inventory\s*rules/i.test(l.text) ||
          (l.href && (l.href.includes('stock-counts') || l.href.includes('warranty-scrap') || l.href.includes('inventory-rules')))
        );
        return { total: links.length, removedFound: removed };
      })()
    `);

    console.log('Sidebar removed submodules check:', JSON.stringify(sidebarItems, null, 2));

    // Check localStorage / DB data keys
    const dbKeysCheck = await evaluate(`
      (() => {
        return {
          hasStockCountSessions: window.DB ? (window.DB.getAll('stockCountSessions') ? window.DB.getAll('stockCountSessions').length : 0) : 'no DB',
          hasWarrantyClaims: window.DB ? (window.DB.getAll('warrantyClaims') ? window.DB.getAll('warrantyClaims').length : 0) : 'no DB',
          hasScrapDisposals: window.DB ? (window.DB.getAll('scrapDisposals') ? window.DB.getAll('scrapDisposals').length : 0) : 'no DB',
          hasInventoryRules: window.DB && window.DB.data ? !!window.DB.data.inventoryRules : false
        };
      })()
    `);

    console.log('DB keys check in browser:', JSON.stringify(dbKeysCheck, null, 2));

    // Test navigating to removed routes
    const routeTests = await evaluate(`
      (() => {
        const results = [];
        const routes = ['#/stock-counts', '#/warranty-scrap', '#/inventory-rules'];
        routes.forEach(r => {
          results.push({
            route: r,
            inAppRoutes: window.App && window.App.routes ? !!window.App.routes[r] : false,
            permCode: window.App && typeof window.App.getRequiredPermCode === 'function' ? window.App.getRequiredPermCode(r) : null
          });
        });
        return results;
      })()
    `);

    console.log('Route tests for removed submodules:', JSON.stringify(routeTests, null, 2));

    // Take screenshot of Item Master
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot && shot.result && shot.result.data) {
      const shotPath = path.join(artifactDir, 'item_master_removed_submodules.png');
      fs.writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
      console.log('Screenshot saved to:', shotPath);
    } else {
      console.error('Failed to capture screenshot:', shot);
    }

    ws.close();
  } catch (err) {
    console.error('Error during verification:', err);
  } finally {
    chrome.kill();
  }
}

verifyRemovedSubmodulesUI();
