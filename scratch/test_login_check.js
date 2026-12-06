const { spawn } = require('child_process');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9298', '--disable-gpu', '--no-sandbox']);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1000);
  const res = await fetch('http://127.0.0.1:9298/json');
  const targets = await res.json();
  const ws = new WebSocket(targets[0].webSocketDebuggerUrl);

  let id = 1;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.method === 'Console.messageAdded') {
      console.log('CONSOLE:', msg.params.message.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      console.log('RUNTIME CONSOLE:', msg.params.args.map(a => a.value || a.description).join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      console.log('EXCEPTION:', JSON.stringify(msg.params.exceptionDetails));
    }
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
  await send('Runtime.enable');
  await send('Console.enable');

  await send('Page.navigate', { url: 'http://localhost:3000/index.html' });
  await delay(3000);

  const evalRes = await send('Runtime.evaluate', {
    expression: `(() => {
      return {
        dbLoaded: !!window.DB,
        itemsCount: window.DB?.getAll('items')?.length,
        stateUser: window.State?.currentUser,
        appEl: !!document.getElementById('app'),
        appHtmlLen: document.getElementById('app')?.innerHTML?.length
      };
    })()`,
    returnByValue: true
  });

  console.log('Eval Result:', JSON.stringify(evalRes.result.result.value, null, 2));

  ws.close();
  chrome.kill();
})();
