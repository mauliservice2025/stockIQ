const { spawn } = require('child_process');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=9249', '--disable-gpu', '--no-sandbox', '--window-size=1600,1050']);

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  await delay(1200);
  const res = await fetch('http://127.0.0.1:9249/json');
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
    if (res.result && res.result.exceptionDetails) {
      console.error('JS exception in evaluate:', res.result.exceptionDetails);
    }
    return res.result ? (res.result.result ? res.result.result.value : undefined) : undefined;
  }

  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:3000/#/transfers' });
  await delay(2500);

  const trfRes = await evaluate(`
    (() => {
      if (!window.TransfersModule) return { noModule: true };
      window.TransfersModule.showCreateModal();
      const input = document.getElementById('trf-item-search-query');
      if (input) input.value = 'Brake';
      window.TransfersModule.onSearchItemInput('Brake');
      const dd = document.getElementById('trf-item-search-dropdown');
      const rows = Array.from(dd?.querySelectorAll('.trf-search-item-row') || []);
      const codes = rows.map(r => r.querySelector('div')?.textContent?.trim() || '');
      const codeCounts = {};
      codes.forEach(c => codeCounts[c] = (codeCounts[c] || 0) + 1);
      return {
        hasInput: !!input,
        hasDd: !!dd,
        ddDisplay: dd?.style.display,
        rowsLength: rows.length,
        sampleCodes: codes.slice(0, 5),
        duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1)
      };
    })()
  `);

  console.log('Transfers Search Output:', JSON.stringify(trfRes, null, 2));

  // Now navigate to goods-receipt
  await send('Page.navigate', { url: 'http://localhost:3000/#/goods-receipt' });
  await delay(2500);

  const grnRes = await evaluate(`
    (() => {
      if (!window.GoodsReceiptModule) return { noModule: true };
      window.GoodsReceiptModule.showInwardModal();
      const input = document.getElementById('grn-item-search-input');
      if (input) input.value = 'Brake';
      window.GoodsReceiptModule.onItemSearchInput('Brake');
      const resEl = document.getElementById('grn-item-search-results');
      const opts = Array.from(resEl?.querySelectorAll('.grn-search-item-option') || []);
      const titles = opts.map(o => o.getAttribute('title') || o.textContent?.trim() || '');
      const codeCounts = {};
      titles.forEach(t => {
        const code = t.split(' - ')[0] || t;
        codeCounts[code] = (codeCounts[code] || 0) + 1;
      });
      return {
        hasInput: !!input,
        hasResEl: !!resEl,
        optsLength: opts.length,
        sampleTitles: titles.slice(0, 5),
        duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1)
      };
    })()
  `);

  console.log('Goods Receipt Search Output:', JSON.stringify(grnRes, null, 2));

  // Also test Estimate & Billing catalog items
  const estRes = await evaluate(`
    (() => {
      if (!window.BillingModule) return { noModule: true };
      window.BillingModule.openAddEstimateItemModal();
      window.BillingModule.setEstimateModalViewMode('catalog');
      const listEl = document.getElementById('est-catalog-items-list');
      const rows = Array.from(listEl?.querySelectorAll('tbody tr') || []);
      const codes = rows.map(r => r.querySelectorAll('td')[1]?.innerText?.trim() || '');
      const codeCounts = {};
      codes.forEach(c => codeCounts[c] = (codeCounts[c] || 0) + 1);
      return {
        rowCount: rows.length,
        sampleCodes: codes.slice(0, 5),
        duplicateCodes: Object.entries(codeCounts).filter(([_, count]) => count > 1)
      };
    })()
  `);

  console.log('Estimate Catalog Output:', JSON.stringify(estRes, null, 2));

  ws.close();
  chrome.kill();
})();
