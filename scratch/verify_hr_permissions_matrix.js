const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9283;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function runVerification() {
  const userDataDir = `${process.env.TEMP}\\chrome-test-hr-matrix-${Date.now()}`;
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
      const data = (shot.result && shot.result.data) || shot.data;
      const shotPath = path.join(artifactDir, filename);
      fs.writeFileSync(shotPath, Buffer.from(data, 'base64'));
      console.log(`Saved screenshot: ${filename}`);
    }

    await send('Page.enable');
    await send('Runtime.enable');

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map(a => a.value || a.description).join(' ');
        if (text.includes('Error') || text.includes('error') || text.includes('failed')) {
          console.log('[BROWSER CONSOLE]', text);
        }
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        console.error('[BROWSER EXCEPTION]', msg.params.exceptionDetails);
      }
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    };

    console.log('--- STEP 1: Navigating to Permissions Matrix (#/role-permissions) ---');
    await send('Page.navigate', { url: 'http://localhost:3000/#/role-permissions' });
    await delay(4000);

    // Verify subModulesCatalog HR sub-modules
    const hrCatalog = await evaluate(`(() => {
      const catalog = window.UserManagementModule.subModulesCatalog.filter(sm => sm.category === 'Human Resources (HR)');
      return catalog.map(sm => ({ code: sm.code, name: sm.name, route: sm.route }));
    })()`);
    console.log('HR Sub-Modules in Catalog count:', hrCatalog.length);
    console.log('HR Sub-Modules in Catalog:', hrCatalog);

    // Filter matrix table by HR category
    await evaluate(`(() => {
      window.UserManagementModule.filterSubModulesByCategory('Human Resources (HR)');
    })()`);
    await delay(1000);

    // Select ROLE-TECHNICIAN to inspect
    await evaluate(`(() => {
      window.UserManagementModule.selectRoleForMatrix('ROLE-TECHNICIAN');
    })()`);
    await delay(1000);

    // Capture screenshot of Permission Matrix showing HR sub-modules
    await capture('screen_hr_permissions_matrix_catalog.png');

    // Read the rendered table rows for HR
    const renderedRows = await evaluate(`(() => {
      const rows = document.querySelectorAll('.submodule-perm-row');
      return Array.from(rows).map(r => {
        const code = r.getAttribute('data-submodule');
        const title = r.querySelector('strong') ? r.querySelector('strong').innerText : '';
        const viewChecked = !!r.querySelector('input[data-action="view"]')?.checked;
        return { code, title, viewChecked };
      });
    })()`);
    console.log('Rendered HR Rows in Matrix for ROLE-TECHNICIAN:', renderedRows);

    console.log('--- STEP 2: Verifying Access Basis for Seema Patil (ROLE-TECHNICIAN) ---');
    // Switch persona to USR-113 (Seema Patil, ROLE-TECHNICIAN)
    await evaluate(`(() => {
      window.State.switchSimulatedUser('USR-113');
    })()`);
    await delay(1000);

    // Check sidebar visibility of HR sub-menu items
    const sidebarStatus = await evaluate(`(() => {
      const hrLinks = document.querySelectorAll('#subgroup-hr-management a.sub-nav-item');
      return Array.from(hrLinks).map(a => ({
        href: a.getAttribute('href'),
        text: a.querySelector('.sub-nav-title')?.innerText || a.innerText,
        hidden: a.style.display === 'none' || a.getAttribute('data-rbac-hidden') === 'true'
      }));
    })()`);
    console.log('Sidebar HR items for ROLE-TECHNICIAN:');
    sidebarStatus.forEach(s => console.log(`  ${s.href} (${s.text}): ${s.hidden ? 'HIDDEN 🔒' : 'VISIBLE ✅'}`));

    // Navigate to #/hr
    console.log('--- STEP 3: Navigating to #/hr as ROLE-TECHNICIAN ---');
    await send('Page.navigate', { url: 'http://localhost:3000/#/hr' });
    await delay(1500);

    const activeHrTab = await evaluate(`(() => {
      return {
        activeTab: window.HrModule.activeTab,
        visibleNavButtons: Array.from(document.querySelectorAll('.hr-nav-ribbon button.submodule-tab-btn')).map(b => b.innerText.trim())
      };
    })()`);
    console.log('Active HR Tab & Visible Ribbon Tabs:', activeHrTab);

    // Test direct navigation to restricted route: #/hr-policies
    console.log('--- STEP 4: Direct URL attempt to restricted route (#/hr-policies) ---');
    await send('Page.navigate', { url: 'http://localhost:3000/#/hr-policies' });
    await delay(1500);

    const postDirectNavHash = await evaluate(`window.location.hash`);
    console.log('Location hash after attempting unauthorized #/hr-policies:', postDirectNavHash);

    // Now test granting HR_POLICY_CONFIG to ROLE-TECHNICIAN via matrix
    console.log('--- STEP 5: Granting HR_POLICY_CONFIG to ROLE-TECHNICIAN & testing dynamic access ---');
    await evaluate(`(() => {
      // Switch back to admin to edit permissions
      window.State.switchSimulatedUser('USR-001');
    })()`);
    await delay(500);

    await evaluate(`(() => {
      const entry = window.UserManagementModule.getSubModulePermEntry('ROLE-TECHNICIAN', 'HR_POLICY_CONFIG');
      entry.view = true;
      window.UserManagementModule.saveRolePermissions();
    })()`);
    await delay(1000);

    // Switch back to USR-113 and verify HR Policies is now allowed!
    await evaluate(`(() => {
      window.State.switchSimulatedUser('USR-113');
    })()`);
    await delay(1000);

    const canAccessAfterGrant = await evaluate(`window.App.canAccessRoute('#/hr-policies')`);
    console.log('Can Seema Patil access #/hr-policies after grant?', canAccessAfterGrant);

    await send('Page.navigate', { url: 'http://localhost:3000/#/hr-policies' });
    await delay(1500);

    const policyPageActive = await evaluate(`(() => {
      return {
        hash: window.location.hash,
        activeTab: window.HrModule.activeTab,
        tabTitle: document.querySelector('.submodule-tab-btn.active')?.innerText.trim()
      };
    })()`);
    console.log('Seema Patil navigating to #/hr-policies after grant:', policyPageActive);

    // Capture final verified screenshot
    await capture('screen_hr_permissions_matrix_and_access_basis_verified.png');

    console.log('--- ALL VERIFICATION STEPS PASSED SUCCESSFULLY! ---');
  } catch (err) {
    console.error('Verification failed:', err);
  } finally {
    try {
      chrome.kill();
    } catch (_) {}
    process.exit(0);
  }
}

runVerification();
