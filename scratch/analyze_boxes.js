const { spawn } = require('child_process');
const fs = require('fs');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9244', '--disable-gpu', '--no-sandbox', '--window-size=1600,1050']);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1200);
  const res = await fetch('http://127.0.0.1:9244/json');
  const targets = await res.json();
  const ws = new globalThis.WebSocket(targets[0].webSocketDebuggerUrl);

  let id = 1;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  await new Promise(r => { ws.onopen = r; });

  function send(method, params = {}) {
    return new Promise(resolve => {
      const mid = id++;
      pending.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
  }

  const b64 = fs.readFileSync('C:/Users/PravinPatil/.gemini/antigravity/brain/336bbd11-5cd0-416a-b50a-80f2387c2fcf/.user_uploaded/media_1794391202331_f7399b9e.png').toString('base64');

  await send('Page.enable');
  await send('Page.navigate', { url: 'about:blank' });
  await delay(500);

  const analysis = await evaluate(`
    new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        // Check if there are non-background pixels inside Box 1 (y: 28 to 52, x: 20 to 1000)
        // Check background color at (x: 500, y: 40)
        const p1 = ctx.getImageData(500, 40, 1, 1).data;
        const p2 = ctx.getImageData(500, 90, 1, 1).data;
        const pHeader = ctx.getImageData(500, 15, 1, 1).data;
        const pVoucher = ctx.getImageData(500, 68, 1, 1).data;
        const pTable = ctx.getImageData(500, 115, 1, 1).data;

        resolve({
          box1Pixel: Array.from(p1),
          box2Pixel: Array.from(p2),
          headerPixel: Array.from(pHeader),
          voucherPixel: Array.from(pVoucher),
          tablePixel: Array.from(pTable)
        });
      };
      img.src = 'data:image/png;base64,${b64}';
    })
  `);

  console.log('Pixel Analysis:', analysis);

  ws.close();
  chrome.kill();
})();

