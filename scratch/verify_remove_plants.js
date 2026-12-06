const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debuggingPort = 9374;
const userDataDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf\\scratch\\chrome_user_data_plants';

function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.callbacks = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = reject;
      this.ws.onmessage = (event) => {
        const resp = JSON.parse(event.data);
        if (resp.id && this.callbacks.has(resp.id)) {
          const cb = this.callbacks.get(resp.id);
          this.callbacks.delete(resp.id);
          if (resp.error) cb.reject(resp.error);
          else cb.resolve(resp.result);
        }
      };
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

(async () => {
  console.log('Spawning Chrome on port', debuggingPort);
  const chromeProc = spawn(chromePath, [
    `--remote-debugging-port=${debuggingPort}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new',
    '--window-size=1400,900'
  ]);

  await sleep(1500);

  try {
    const list = await getJSON(`http://127.0.0.1:${debuggingPort}/json/list`);
    const pageTarget = list.find(t => t.type === 'page');
    if (!pageTarget) throw new Error('No page target found');

    const cdp = new CDP(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    console.log('Connected to CDP');

    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Runtime.enable');

    console.log('Navigating to http://localhost:3000/ ...');
    await cdp.send('Page.navigate', { url: 'http://localhost:3000/' });
    await sleep(2000);

    // Navigate to #/org-locations
    await cdp.send('Runtime.evaluate', {
      expression: `
        (() => {
          window.location.hash = '#/org-locations';
          if (window.App && typeof window.App.handleRoute === 'function') {
            window.App.handleRoute();
          }
        })()
      `
    });
    await sleep(1500);

    // Switch active tab to Facility Master (BRANCHES)
    await cdp.send('Runtime.evaluate', {
      expression: `
        (() => {
          if (window.OrgLocationModule && typeof window.OrgLocationModule.switchTab === 'function') {
            window.OrgLocationModule.switchTab('BRANCHES');
          }
        })()
      `
    });
    await sleep(1500);

    // Evaluate table content in Facility Master
    const evalRes = await cdp.send('Runtime.evaluate', {
      expression: `
        (() => {
          const table = document.querySelector('.data-table');
          if (!table) return { error: 'Table not found' };
          const rows = Array.from(table.querySelectorAll('tbody tr'));
          const rowData = rows.map(r => {
            const cells = Array.from(r.querySelectorAll('td')).map(c => c.innerText.trim());
            return {
              facilityCodeCell: cells[0] || '',
              facilityNameCell: cells[1] || '',
              parentOrgCell: cells[2] || '',
              rawText: r.innerText.trim()
            };
          });

          const tableText = table.innerText;
          const hasPlant01 = /PLANT-01/i.test(tableText);
          const hasPlant02 = /PLANT-02/i.test(tableText);
          const hasPlant1 = /Plant 1/i.test(tableText);
          const hasPlant2 = /Plant 2/i.test(tableText);

          return {
            rowCount: rows.length,
            rowData,
            hasPlant01,
            hasPlant02,
            hasPlant1,
            hasPlant2
          };
        })()
      `,
      returnByValue: true
    });

    console.log('Facility Master verification result:', JSON.stringify(evalRes.result.value, null, 2));

    const check = evalRes.result.value;
    if (check.hasPlant01 || check.hasPlant02 || check.hasPlant1 || check.hasPlant2) {
      console.error('FAILED: PLANT-01 or PLANT-02 or Plant 1/2 is still present in Facility Master!');
    } else {
      console.log('SUCCESS: PLANT-01 and PLANT-02 are completely removed from Facility Master table!');
    }

    // Capture screenshot of Facility Master
    const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(screenshot.data, 'base64');
    const artifactPath = path.join('C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf', 'screen_facility_master_no_plants.png');
    fs.writeFileSync(artifactPath, buffer);
    console.log('Saved screenshot:', artifactPath);

    cdp.close();
  } catch (err) {
    console.error('Error during verification:', err);
  } finally {
    chromeProc.kill();
    process.exit(0);
  }
})();
