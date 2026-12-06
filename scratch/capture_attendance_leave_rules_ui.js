const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9269;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function run() {
  console.log('=== CAPTURING SPECIFIC TARGETED SCREENSHOTS ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-app-rules-exact-${Date.now()}`;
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

    function sendCmd(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = msgId++;
        pending.set(id, (msg) => {
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    async function evaluate(expr) {
      const res = await sendCmd('Runtime.evaluate', { expression: expr, returnByValue: true });
      if (res && res.exceptionDetails) {
        throw new Error(JSON.stringify(res.exceptionDetails));
      }
      return res ? res.result ? res.result.value : null : null;
    }

    async function captureScreenshot(filepath) {
      const res = await sendCmd('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(filepath, Buffer.from(res.data, 'base64'));
      console.log(`[Screenshot Saved] ${filepath}`);
    }

    await sendCmd('Page.enable');
    await sendCmd('Runtime.enable');
    await sendCmd('DOM.enable');

    console.log('Navigating to http://localhost:3000 ...');
    await sendCmd('Page.navigate', { url: 'http://localhost:3000' });
    await new Promise(r => setTimeout(r, 3500));

    // Wait for DB and init
    await evaluate(`
      (async () => {
        if (window.DB && typeof window.DB.init === 'function') {
          await window.DB.init();
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 1500));

    // Scene 1: Master Configuration in Policies tab
    console.log('Capturing Master Configuration Card...');
    await evaluate(`
      (() => {
        window.State.currentUserId = 'USR-001';
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        if (window.DB) window.DB.currentUserId = 'USR-001';
        const view = document.getElementById('view-container') || document.getElementById('main-content') || document.body;
        if (window.HrModule) {
          window.HrModule.render(view);
          window.HrModule.switchTab('POLICIES');
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 1200));
    await captureScreenshot(path.join(artifactDir, 'screen_master_app_rules_config.png'));

    // Scene 2: Missed Punch Expired Blocked (Self application: Sunil applying for 2026-11-07 > 7 days)
    console.log('Capturing Missed Punch Expired validation...');
    await evaluate(`
      (() => {
        window.State.currentUserId = 'USR-112'; // Sunil Jadhav
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-112');
        if (window.DB) window.DB.currentUserId = 'USR-112';
        window.HrModule.showCorrectionModal('CORRECTION', 'EMP-9112', '2026-11-07');
        const rInp = document.getElementById('cor-reason');
        if (rInp) rInp.value = 'Forgot to punch out last week';
        window.HrModule._refreshCorrectionValidation();
      })()
    `);
    await new Promise(r => setTimeout(r, 1200));
    await captureScreenshot(path.join(artifactDir, 'screen_missed_punch_validation_allowed_blocked.png'));

    // Scene 3: Missed Punch Allowed (Self application: Sunil applying for 2026-11-17 within 7 days)
    console.log('Capturing Missed Punch Allowed validation...');
    await evaluate(`
      (() => {
        const dInp = document.getElementById('cor-date');
        if (dInp) dInp.value = '2026-11-17';
        window.HrModule._refreshCorrectionValidation();
      })()
    `);
    await new Promise(r => setTimeout(r, 1000));
    await captureScreenshot(path.join(artifactDir, 'screen_missed_punch_allowed_within_period.png'));

    // Scene 4: Leave Application Expired Blocked (Self application: Sunil applying for 2026-11-07 > 7 days)
    console.log('Capturing Leave Expired validation...');
    await evaluate(`
      (() => {
        window.State.closeModal();
        window.HrModule.showApplyLeaveModal('EMP-9112');
        const fInp = document.getElementById('lv-from');
        const tInp = document.getElementById('lv-to');
        const rInp = document.getElementById('lv-reason');
        if (fInp) fInp.value = '2026-11-07';
        if (tInp) tInp.value = '2026-11-07';
        if (rInp) rInp.value = 'Past emergency medical leave';
        window.HrModule._refreshLeavePeriodValidation();
      })()
    `);
    await new Promise(r => setTimeout(r, 1200));
    await captureScreenshot(path.join(artifactDir, 'screen_leave_validation_allowed_blocked.png'));

    // Scene 5: Manager Bypass Rule: Manager Seema Patil applying on behalf of staff Sunil Jadhav for past date (2026-11-07 > 7 days)
    console.log('Capturing Manager Bypass for staff...');
    await evaluate(`
      (() => {
        window.State.closeModal();
        window.State.currentUserId = 'USR-113'; // Seema Patil (Manager)
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-113');
        if (window.DB) window.DB.currentUserId = 'USR-113';
        window.HrModule.showCorrectionModal('CORRECTION', 'EMP-9112', '2026-11-07');
        const rInp = document.getElementById('cor-reason');
        if (rInp) rInp.value = 'Authorized by supervisor for technician field duty';
        window.HrModule._refreshCorrectionValidation();
      })()
    `);
    await new Promise(r => setTimeout(r, 1200));
    await captureScreenshot(path.join(artifactDir, 'screen_manager_bypass_staff_allowed.png'));

    console.log('\n=== ALL TARGETED SCREENSHOTS CAPTURED CLEANLY ===');
    ws.close();
  } catch (err) {
    console.error('Capture error:', err);
  } finally {
    try { chrome.kill(); } catch (_) {}
  }
}

run();
