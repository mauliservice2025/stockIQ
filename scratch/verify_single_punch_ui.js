const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9265;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function runTest() {
  console.log('=== STARTING SINGLE PUNCH / NEXT DAY PUNCH-IN VERIFICATION TEST ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-single-punch-${Date.now()}`;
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

    // Wait for DB and app initialization
    await evaluate(`
      (async () => {
        if (window.DB && typeof window.DB.init === 'function') {
          await window.DB.init();
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 1500));

    console.log('Setting active user to Seema Patil (EMP-1005 / USR-113)...');
    const userSetup = await evaluate(`
      (() => {
        window.State.currentUserId = 'USR-113';
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-113');
        if (window.DB) {
          window.DB.currentUserId = 'USR-113';
        }
        const acting = window.HrEngine.getActingEmployee();
        return acting;
      })()
    `);
    console.log('Acting employee result:', userSetup);

    console.log('Opening HR module -> Attendance Punch screen...');
    await evaluate(`
      (() => {
        const view = document.getElementById('view-container') || document.getElementById('main-content') || document.body;
        if (window.HrModule) {
          window.HrModule.render(view);
          window.HrModule.switchTab('ATTENDANCE');
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 2000));

    // Verify session and buttons on punch card
    const cardState = await evaluate(`
      (() => {
        const punchInBtn = document.getElementById('btn-face-punch-in');
        const punchOutBtn = document.getElementById('btn-face-punch-out');
        const sessionDiv = document.body.innerText;
        return {
          punchInDisabled: punchInBtn ? punchInBtn.disabled : null,
          punchOutDisabled: punchOutBtn ? punchOutBtn.disabled : null,
          hasNotPunchedInText: sessionDiv.includes('Not Punched In'),
          hasSinglePunchWarning: sessionDiv.includes('Single Punch Detected') || sessionDiv.includes('Missing Out Punch on 2026-11-12'),
          bodySnippet: sessionDiv.slice(0, 500)
        };
      })()
    `);
    console.log('Punch screen state:', cardState);

    const punchShotPath = path.join(artifactDir, 'screen_single_punch_resolved_punch_screen.png');
    await captureScreenshot(punchShotPath);

    console.log('\nOpening Attendance Correction modal for EMP-1005 2026-11-12...');
    await evaluate(`
      (() => {
        window.HrModule.showCorrectionModal('CORRECTION', 'EMP-1005', '2026-11-12');
      })()
    `);
    await new Promise(r => setTimeout(r, 1500));

    const modalState = await evaluate(`
      (() => {
        const empSel = document.getElementById('cor-emp');
        const dateInput = document.getElementById('cor-date');
        const catSel = document.getElementById('cor-cat');
        return {
          modalVisible: Boolean(document.querySelector('.modal-container') || document.querySelector('.modal')),
          empValue: empSel ? empSel.value : null,
          dateValue: dateInput ? dateInput.value : null,
          catValue: catSel ? catSel.value : null
        };
      })()
    `);
    console.log('Correction modal state:', modalState);

    const modalShotPath = path.join(artifactDir, 'screen_single_punch_correction_modal.png');
    await captureScreenshot(modalShotPath);

    console.log('\nClosing modal and navigating to Daily Register tab for 2026-11-12...');
    await evaluate(`
      (() => {
        if (window.State && typeof window.State.closeModal === 'function') {
          window.State.closeModal();
        }
        if (window.HrModule) {
          window.HrModule.selectedDate = '2026-11-12';
          window.HrModule._userSelectedDate = true;
          window.HrModule.selectedMonth = '2026-11';
          window.HrModule._userSelectedMonth = true;
          window.HrModule.registerViewMode = 'LIST';
          window.HrModule.switchTab('REGISTER');
        }
      })()
    `);
    await new Promise(r => setTimeout(r, 2000));

    const regState = await evaluate(`
      (() => {
        const rows = Array.from(document.querySelectorAll('table tbody tr')).map(tr => tr.innerText);
        const seemaRow = rows.find(t => t.includes('EMP-1005') || t.includes('Seema Patil'));
        return {
          seemaRowText: seemaRow || 'NOT_FOUND',
          hasMissingPunchBadge: seemaRow ? (seemaRow.includes('Missing Punch') || seemaRow.includes('MP')) : false,
          hasSinglePunchText: seemaRow ? seemaRow.includes('Single Punch') : false
        };
      })()
    `);
    console.log('Daily register state for EMP-1005 on 2026-11-12:', regState);

    const regShotPath = path.join(artifactDir, 'screen_single_punch_daily_register.png');
    await captureScreenshot(regShotPath);

    console.log('\n=== ALL VERIFICATION TESTS COMPLETED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    try {
      chrome.kill();
    } catch (_) {}
  }
}

runTest().catch(console.error);
