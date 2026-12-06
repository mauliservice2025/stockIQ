const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9230;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function verifyCleanRtv() {
  console.log('=== VERIFYING RTV SCREEN: REMOVAL OF CARDS & LABELS ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1600,1000',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-rtv-clean-${Date.now()}`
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
      return res.result ? res.result.result ? res.result.result.value : undefined : undefined;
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

    await send('Page.navigate', { url: 'http://localhost:3000/#/returns' });
    await new Promise(r => setTimeout(r, 2000));

    const check = await evaluate(`
      (() => {
        const pageTopBar = document.getElementById('page-top-bar');
        const pageTopBarVisible = pageTopBar ? window.getComputedStyle(pageTopBar).display !== 'none' : false;

        const bodyText = document.body.innerText;
        const hasSubtitle = bodyText.includes('Audited supplier returns, physical dispatch challans');
        const hasTotalRtvRequestsCard = bodyText.includes('Total RTV Requests') || bodyText.includes('TOTAL RTV REQUESTS');
        const hasTransitClearingCard = bodyText.includes('Return-in-Transit Clearing');
        const hasPendingApprovalsCard = bodyText.includes('Pending Approvals');
        const hasCompletedSettledCard = bodyText.includes('Completed & Settled');

        const cardH2 = document.querySelector('.content-card h2');

        return {
          pageTopBarVisible,
          hasSubtitle,
          hasTotalRtvRequestsCard,
          hasTransitClearingCard,
          hasPendingApprovalsCard,
          hasCompletedSettledCard,
          cardTitle: cardH2 ? cardH2.textContent.trim() : null
        };
      })()
    `);

    console.log('UI Verification Result:', JSON.stringify(check, null, 2));

    if (!check.pageTopBarVisible) {
      console.log('✓ PASS: Outer page-top-bar (breadcrumb & duplicate title) is hidden!');
    } else {
      console.error('✗ FAIL: page-top-bar is still visible!');
    }

    if (!check.hasSubtitle) {
      console.log('✓ PASS: Subtitle label ("Audited supplier returns...") is removed!');
    } else {
      console.error('✗ FAIL: Subtitle label is still present!');
    }

    if (!check.hasTotalRtvRequestsCard && !check.hasTransitClearingCard && !check.hasPendingApprovalsCard && !check.hasCompletedSettledCard) {
      console.log('✓ PASS: All 4 KPI metric cards are removed!');
    } else {
      console.error('✗ FAIL: Some KPI cards are still present!');
    }

    // Capture screenshot
    const screenshotRes = await send('Page.captureScreenshot', { format: 'png' });
    const screenPath = path.join(artifactDir, 'rtv_clean_no_cards_no_labels.png');
    fs.writeFileSync(screenPath, Buffer.from(screenshotRes.result.data, 'base64'));
    console.log(`Saved screenshot: ${screenPath}`);

    ws.close();
    console.log('\n=== VERIFICATION FINISHED ===');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    try { chrome.kill(); } catch (e) {}
    process.exit(0);
  }
}

verifyCleanRtv();

