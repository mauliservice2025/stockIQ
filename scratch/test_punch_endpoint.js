const http = require('http');
const path = require('path');
const pg = require(path.resolve(__dirname, '../database/pg'));
const crypto = require('crypto');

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

function postPunch(payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path: '/api/hr/attendance/verified-punch',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (_) {
          resolve({ status: res.statusCode, body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_face_profiles'");
  const profiles = {};
  res.rows.forEach(r => { profiles[r.record_id] = r.payload; });

  const pravinDesc = decryptBiometricTemplate(profiles['EMP-9042']);

  console.log('--- TEST 2: Punch OUT for Seema Patil (EMP-1005) using Pravin Patil Face ---');
  const resImpostor = await postPunch({
    employee_id: 'EMP-1005',
    punch_type: 'PUNCH_OUT',
    faces_detected: 1,
    liveness_passed: true,
    liveness_score: 95,
    probe_descriptor: pravinDesc,
    latitude: 18.6582,
    longitude: 73.7442,
    gps_accuracy: 10,
    facility_id: 'PLANT-02',
    device_id: 'TEST-DEVICE'
  });
  console.log('Impostor punch HTTP status:', resImpostor.status);
  console.log('Impostor punch response:', resImpostor.body);

  process.exit(0);
}
run();
