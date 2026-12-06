const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9285;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

async function verifyNoCustomBatchOption() {
  console.log('=== VERIFYING REMOVAL OF "+ Enter New / Custom Batch..." OPTION ===\n');

  const userDataDir = `${process.env.TEMP}\\chrome-test-batch-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1500,950',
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
      const shotPath = path.join(artifactDir, filename);
      fs.writeFileSync(shotPath, Buffer.from(shot.result.data, 'base64'));
      console.log(`Saved screenshot: ${filename}`);
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });

    for (let i = 0; i < 30; i++) {
      await delay(500);
      const isReady = await evaluate(`Boolean(window.AdjustmentsModule && document.getElementById('view-container')?.innerHTML?.length > 300)`);
      if (isReady) break;
    }

    console.log('1. Opening Create Stock Adjustment Modal...');
    await evaluate(`window.AdjustmentsModule.showNewAdjustmentModal()`);
    await delay(600);

    console.log('2. Selecting Item ITEM-2W-001 (which has multiple batches)...');
    await evaluate(`
      (() => {
        const row = window.AdjustmentsModule.modalItems[0];
        window.AdjustmentsModule.onModalRowItemChange(row.id, 'ITEM-2W-001');
      })()
    `);
    await delay(500);

    console.log('3. Inspecting the Batch select dropdown options...');
    const batchSelectCheck = await evaluate(`
      (() => {
        const select = document.querySelector('.adj-batch-select');
        if (!select) return { error: 'No .adj-batch-select found' };
        
        const options = Array.from(select.options).map(o => ({
          value: o.value,
          text: o.text
        }));

        const hasCustomBatchOption = options.some(o => 
          o.value === '__NEW_BATCH__' || 
          o.text.includes('Enter New') || 
          o.text.includes('Custom Batch')
        );

        return {
          optionsCount: options.length,
          options,
          hasCustomBatchOption
        };
      })()
    `);
    console.log('Batch options found in DOM:', JSON.stringify(batchSelectCheck, null, 2));

    if (batchSelectCheck.hasCustomBatchOption) {
      throw new Error('FAIL: Batch dropdown still contains Custom Batch option!');
    }

    console.log('\nSUCCESS: "+ Enter New / Custom Batch..." option is completely removed!');
    console.log(`Only ${batchSelectCheck.optionsCount} valid batches exist:`);
    batchSelectCheck.options.forEach(o => console.log(` - ${o.text} (value: ${o.value})`));

    // Focus batch select for clean visual screenshot
    await evaluate(`
      (() => {
        const sel = document.querySelector('.adj-batch-select');
        if (sel) sel.focus();
      })()
    `);
    await delay(300);

    await capture('screen_adj_no_custom_batch_option.png');

    console.log('\n=== VERIFICATION FINISHED SUCCESSFULLY ===');
  } finally {
    try {
      chrome.kill('SIGKILL');
    } catch (e) {}
  }
}

verifyNoCustomBatchOption().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});

