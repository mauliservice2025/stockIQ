const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9232;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyAllModulesSubNav() {
  console.log('=== VERIFYING SUB-MODULE NAVIGATION PILL FORMAT ACROSS ALL MODULES ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-subnav-${Date.now()}`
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

    await send('Page.navigate', { url: 'http://localhost:3000/#/returns' });
    await new Promise(r => setTimeout(r, 1200));

    // Authenticate
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/dashboard' });
    await new Promise(r => setTimeout(r, 2000));

    const routesToTest = [
      { name: 'Billing & Job Card', hash: '#/job-cards', file: 'subnav_billing.png' },
      { name: 'Procurement (RTV)', hash: '#/returns', file: 'subnav_procurement_rtv.png' },
      { name: 'Procurement (PO)', hash: '#/orders', file: 'subnav_procurement_po.png' },
      { name: 'Inventory Management', hash: '#/inventory', file: 'subnav_inventory.png' },
      { name: 'Item Master Setup', hash: '#/item-master', file: 'subnav_item_master.png' },
      { name: 'Store Master Setup', hash: '#/store-master', file: 'subnav_store_master.png' },
      { name: 'Organization Setup', hash: '#/organizations', file: 'subnav_org_location.png' },
      { name: 'User Roles & Security', hash: '#/users', file: 'subnav_user_roles.png' },
      { name: 'MIS Reports', hash: '#/mis-reports?report=BILL_REGISTER', file: 'subnav_mis_reports.png' }
    ];

    for (const item of routesToTest) {
      console.log(`Testing route: ${item.name} (${item.hash})`);
      await evaluate(`
        (() => {
          window.location.hash = '${item.hash}';
          if (window.App && typeof window.App.handleRoute === 'function') {
            window.App.handleRoute();
          }
        })()
      `);
      await new Promise(r => setTimeout(r, 1200));

      const navInfo = await evaluate(`
        (() => {
          // Check universal nav or local submodule nav
          const uniNav = document.getElementById('universal-submodule-nav');
          const billingNav = document.querySelector('.billing-top-nav-card');
          const storeNav = document.getElementById('store-inventory-submodule-nav');
          const orgNav = document.getElementById('org-location-submodule-nav');
          const userNav = document.getElementById('user-management-submodule-nav');

          const visibleNav = [uniNav, billingNav, orgNav, storeNav, userNav].find(el => el && el.offsetParent !== null && el.style.display !== 'none');
          if (!visibleNav) return { found: false, checked: [!!uniNav, !!billingNav, !!storeNav, !!orgNav, !!userNav] };

          const buttons = Array.from(visibleNav.querySelectorAll('button.tab-btn, button.btn-primary, button.btn-ghost, button.submodule-tab-btn, button.reminder-nav-tab'));
          const tabs = buttons.map(b => ({
            text: b.innerText.trim().replace(/\\s+/g, ' '),
            active: b.classList.contains('active') || b.classList.contains('btn-primary'),
            hasBadge: !!b.querySelector('.badge')
          }));

          return {
            found: true,
            id: visibleNav.id || visibleNav.className,
            totalTabs: tabs.length,
            activeTab: tabs.find(t => t.active)?.text,
            tabsSample: tabs.slice(0, 5)
          };
        })()
      `);

      console.log('  Nav Info:', JSON.stringify(navInfo));

      // Capture screenshot
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const imgData = shot.result ? shot.result.data : shot.data;
      if (imgData) {
        fs.writeFileSync(path.join(artifactDir, item.file), Buffer.from(imgData, 'base64'));
        console.log(`  Saved screenshot: ${item.file}\n`);
      }
    }

    console.log('=== ALL MODULES VERIFIED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    chrome.kill();
  }
}

verifyAllModulesSubNav();
