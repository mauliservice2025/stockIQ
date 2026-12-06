const { spawn } = require('child_process');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9299', '--disable-gpu', '--no-sandbox']);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1000);
  const res = await fetch('http://127.0.0.1:9299/json');
  const targets = await res.json();
  const ws = new WebSocket(targets[0].webSocketDebuggerUrl);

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

  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:3000/#/adjustments' });
  await delay(2500);

  const evalRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return {
        hash: window.location.hash,
        user: window.State?.currentUser,
        modules: Object.keys(window).filter(k => k.includes('Module')),
        bodySnippet: document.body.innerText.slice(0, 300)
      };
    })()`,
    returnByValue: true
  });

  console.log(JSON.stringify(evalRes.result.result.value, null, 2));

  ws.close();
  chrome.kill();
})();

