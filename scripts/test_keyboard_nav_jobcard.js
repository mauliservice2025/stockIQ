const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9238;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';

async function testKeyboardNav() {
  console.log('=== TESTING KEYBOARD UP/DOWN ARROW NAVIGATION IN VEHICLE MODEL DROPDOWN ===\n');

  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1200,900',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${process.env.TEMP}\\chrome-test-keyboard-nav-${Date.now()}`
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
      return res.result && res.result.result ? res.result.result.value : undefined;
    }

    await send('Page.enable');
    await send('Runtime.enable');

    console.log('Navigating to http://localhost:3000/#/job-cards ...');
    await send('Page.navigate', { url: 'http://localhost:3000/#/job-cards' });
    await new Promise(r => setTimeout(r, 1500));

    // Authenticate and set light theme
    await evaluate(`
      (() => {
        localStorage.setItem('ISCM_LOGGED_IN', 'true');
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
        localStorage.setItem('STOCKIQ_THEME', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        if (window.State && typeof window.State.login === 'function') {
          window.State.login('USR-001');
        }
      })()
    `);

    await send('Page.navigate', { url: 'http://localhost:3000/#/job-cards' });
    await new Promise(r => setTimeout(r, 2000));

    // Force light theme and open New Job Card modal
    const modalOpened = await evaluate(`
      (() => {
        if (window.BillingModule && typeof window.BillingModule.showNewJobCardModal === 'function') {
          window.BillingModule.showNewJobCardModal();
          return true;
        }
        return false;
      })()
    `);
    console.log('Opened New Job Card Modal:', modalOpened);
    await new Promise(r => setTimeout(r, 600));

    // Check if input exists and focus it
    const inputStatus = await evaluate(`
      (() => {
        const input = document.getElementById('new-jc-model-search');
        if (!input) return { exists: false };
        input.focus();
        window.BillingModule.openVehicleModelDropdown();
        return {
          exists: true,
          id: input.id,
          placeholder: input.placeholder,
          dropdownDisplay: document.getElementById('new-jc-model-dropdown').style.display,
          optionsCount: document.querySelectorAll('.jc-model-search-option').length
        };
      })()
    `);
    console.log('Input and dropdown status:', inputStatus);

    // Test ArrowDown navigation via handleVehicleModelKeydown
    const arrowDown1 = await evaluate(`
      (() => {
        const input = document.getElementById('new-jc-model-search');
        window.BillingModule.handleVehicleModelKeydown({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
        const highlighted = document.querySelector('.jc-model-search-option.highlighted');
        return {
          highlightedIndex: window.BillingModule._vehicleModelHighlightedIndex,
          highlightedText: highlighted ? highlighted.innerText.trim() : null
        };
      })()
    `);
    console.log('After 1st ArrowDown:', arrowDown1);

    const arrowDown2 = await evaluate(`
      (() => {
        window.BillingModule.handleVehicleModelKeydown({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
        const highlighted = document.querySelector('.jc-model-search-option.highlighted');
        return {
          highlightedIndex: window.BillingModule._vehicleModelHighlightedIndex,
          highlightedText: highlighted ? highlighted.innerText.trim() : null
        };
      })()
    `);
    console.log('After 2nd ArrowDown:', arrowDown2);

    const arrowDown3 = await evaluate(`
      (() => {
        window.BillingModule.handleVehicleModelKeydown({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
        const highlighted = document.querySelector('.jc-model-search-option.highlighted');
        return {
          highlightedIndex: window.BillingModule._vehicleModelHighlightedIndex,
          highlightedText: highlighted ? highlighted.innerText.trim() : null
        };
      })()
    `);
    console.log('After 3rd ArrowDown:', arrowDown3);

    // Capture screenshot of dropdown with arrow-highlighted option
    const shotHighlighted = await send('Page.captureScreenshot', { format: 'png' });
    if (shotHighlighted && shotHighlighted.result && shotHighlighted.result.data) {
      const shotPath = path.join(artifactDir, 'jobcard_model_arrow_highlighted.png');
      fs.writeFileSync(shotPath, Buffer.from(shotHighlighted.result.data, 'base64'));
      console.log('Saved arrow-highlighted screenshot to:', shotPath);
    }

    // Test ArrowUp
    const arrowUp = await evaluate(`
      (() => {
        window.BillingModule.handleVehicleModelKeydown({ key: 'ArrowUp', preventDefault: () => {}, stopPropagation: () => {} });
        const highlighted = document.querySelector('.jc-model-search-option.highlighted');
        return {
          highlightedIndex: window.BillingModule._vehicleModelHighlightedIndex,
          highlightedText: highlighted ? highlighted.innerText.trim() : null
        };
      })()
    `);
    console.log('After ArrowUp:', arrowUp);

    // Test Enter key to select
    const enterSelect = await evaluate(`
      (() => {
        window.BillingModule.handleVehicleModelKeydown({ key: 'Enter', preventDefault: () => {}, stopPropagation: () => {} });
        const input = document.getElementById('new-jc-model-search');
        const hidden = document.getElementById('new-jc-model');
        const dropdown = document.getElementById('new-jc-model-dropdown');
        return {
          inputValue: input ? input.value : null,
          hiddenValue: hidden ? hidden.value : null,
          dropdownDisplay: dropdown ? dropdown.style.display : null
        };
      })()
    `);
    console.log('After Enter key selection:', enterSelect);

    // Also test real CDP keyboard events (Input.dispatchKeyEvent)
    const cdpKeyTest = await (async () => {
      // Reopen dropdown
      await evaluate(`
        (() => {
          const input = document.getElementById('new-jc-model-search');
          input.value = '';
          input.focus();
          window.BillingModule.openVehicleModelDropdown();
        })()
      `);
      await new Promise(r => setTimeout(r, 200));

      // Dispatch ArrowDown
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
      await new Promise(r => setTimeout(r, 100));

      // Dispatch ArrowDown again
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
      await new Promise(r => setTimeout(r, 100));

      return await evaluate(`
        (() => {
          const highlighted = document.querySelector('.jc-model-search-option.highlighted');
          return {
            highlightedIndex: window.BillingModule._vehicleModelHighlightedIndex,
            highlightedText: highlighted ? highlighted.innerText.trim() : null
          };
        })()
      `);
    })();
    console.log('After CDP native keyboard events (ArrowDown twice):', cdpKeyTest);

    // Dispatch Enter via CDP
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await new Promise(r => setTimeout(r, 200));

    const finalResult = await evaluate(`
      (() => {
        const input = document.getElementById('new-jc-model-search');
        const hidden = document.getElementById('new-jc-model');
        const dropdown = document.getElementById('new-jc-model-dropdown');
        return {
          inputValue: input ? input.value : null,
          hiddenValue: hidden ? hidden.value : null,
          dropdownDisplay: dropdown ? dropdown.style.display : null
        };
      })()
    `);
    console.log('After CDP Enter event selection:', finalResult);

    // Capture screenshot after selection
    const shotSelected = await send('Page.captureScreenshot', { format: 'png' });
    if (shotSelected && shotSelected.result && shotSelected.result.data) {
      const shotPath = path.join(artifactDir, 'jobcard_model_arrow_selected.png');
      fs.writeFileSync(shotPath, Buffer.from(shotSelected.result.data, 'base64'));
      console.log('Saved selected screenshot to:', shotPath);
    }

    ws.close();
  } catch (err) {
    console.error('Error during test:', err);
  } finally {
    chrome.kill();
  }
}

testKeyboardNav();

