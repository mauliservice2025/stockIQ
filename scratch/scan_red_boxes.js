const { spawn } = require('child_process');
const fs = require('fs');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9243', '--disable-gpu', '--no-sandbox', '--window-size=1600,1050']);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1200);
  const res = await fetch('http://127.0.0.1:9243/json');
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

  const boxes = await evaluate(`
    new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

        const redPixels = [];
        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const idx = (y * canvas.width + x) * 4;
            const r = data[idx], g = data[idx+1], b = data[idx+2];
            // Pure red marker color
            if (r > 200 && g < 40 && b < 40) {
              redPixels.push({ x, y });
            }
          }
        }

        // Cluster pixels into connected components / bounding boxes
        // Simple cluster by Y coordinate gaps > 20
        redPixels.sort((a, b) => a.y - b.y);
        const clusters = [];
        let curCluster = [];
        for (const p of redPixels) {
          if (curCluster.length === 0 || p.y - curCluster[curCluster.length - 1].y < 25) {
            curCluster.push(p);
          } else {
            clusters.push(curCluster);
            curCluster = [p];
          }
        }
        if (curCluster.length) clusters.push(curCluster);

        const bboxes = clusters.map(c => ({
          minX: Math.min(...c.map(p => p.x)),
          maxX: Math.max(...c.map(p => p.x)),
          minY: Math.min(...c.map(p => p.y)),
          maxY: Math.max(...c.map(p => p.y)),
          count: c.length
        }));

        resolve({
          dim: { w: canvas.width, h: canvas.height },
          bboxes
        });
      };
      img.src = 'data:image/png;base64,${b64}';
    })
  `);

  console.log('Detected Red Bounding Boxes:', JSON.stringify(boxes, null, 2));

  ws.close();
  chrome.kill();
})();
