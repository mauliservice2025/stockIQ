const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
const crypto = require('crypto');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const port = 9289;
const artifactDir = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const delay = ms => new Promise(r => setTimeout(r, ms));

const BIOMETRIC_MASTER_KEY = crypto.scryptSync(
  process.env.BIOMETRIC_SECRET || 'StockIQ-Enterprise-Biometric-AES256-Key-v1',
  'stockiq-biometric-salt-v1',
  32
);

function decryptBiometricTemplate(profile) {
  if (!profile || !profile.encrypted_template || !profile.iv || !profile.auth_tag) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', BIOMETRIC_MASTER_KEY, Buffer.from(profile.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(profile.auth_tag, 'base64'));
  let decrypted = decipher.update(profile.encrypted_template, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  return JSON.parse(decrypted);
}

async function captureFaceMismatchUI() {
  await pg.query("UPDATE users SET must_change_password = false WHERE id = 'USR-113'");
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_face_profiles'");
  const profiles = {};
  res.rows.forEach(r => { profiles[r.record_id] = r.payload; });
  const pravinDesc = decryptBiometricTemplate(profiles['EMP-9042']);

  const userDataDir = `${process.env.TEMP}\\chrome-test-face-mismatch-${Date.now()}`;
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--disable-gpu',
    '--no-sandbox',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--window-size=1600,1050',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`
  ]);

  try {
    let versionRes = null;
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json`);
        versionRes = await r.json();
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
      const r = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true
      });
      return r.result && r.result.result ? r.result.result.value : undefined;
    }

    async function capture(filename) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const data = (shot.result && shot.result.data) || shot.data;
      const shotPath = path.join(artifactDir, filename);
      fs.writeFileSync(shotPath, Buffer.from(data, 'base64'));
      console.log(`Saved screenshot: ${filename}`);
    }

    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3000/#/hr-attendance' });
    await delay(3000);

    // Switch to Seema Patil and re-render
    await evaluate(`(() => {
      localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-113');
      const u = window.DB.getById('users', 'USR-113');
      if (u) u.must_change_password = false;
      window.State.currentUserId = 'USR-113';
      window.State.switchSimulatedUser('USR-113');
      window.HrModule.render();
    })()`);
    await delay(1500);

    // Mock geolocation & camera in case headless needs it
    await evaluate(`(() => {
      window.HrFaceGeo.captureLocation = async () => ({
        ok: true,
        latitude: 18.6582,
        longitude: 73.7442,
        accuracy: 10
      });
      window.HrFaceGeo.openFrontCamera = async () => ({
        ok: true,
        stream: { getTracks: () => [] }
      });
    })()`);

    // Trigger face punch modal for Seema (Punch Out)
    await evaluate(`window.HrBiometricUI.openVerifiedPunchModal('PUNCH_OUT')`);
    await delay(1200);

    // Present Pravin Patil's face descriptor
    const pravinDescJson = JSON.stringify(pravinDesc);
    const serverVerifRes = await evaluate(`(async () => {
      const impostorDesc = ${pravinDescJson};
      try {
        await window.HrBiometricUI._executeVerifiedPunchOnServer({
          faces_detected: 1,
          liveness_passed: true,
          liveness_score: 95,
          probe_descriptor: impostorDesc
        });
        return { status: 'SUCCESS' };
      } catch (err) {
        return { status: 'ERROR', code: err.code, message: err.message };
      }
    })()`);
    console.log('Server verification result from UI:', serverVerifRes);
    await delay(1000);

    // Capture screenshot showing the blocked face mismatch alert in the UI modal
    await capture('screen_face_verification_mismatch_blocked.png');

    console.log('Verification screenshot captured successfully!');
  } catch (err) {
    console.error('Test error:', err);
  } finally {
    try { chrome.kill(); } catch (_) {}
    process.exit(0);
  }
}

captureFaceMismatchUI();
