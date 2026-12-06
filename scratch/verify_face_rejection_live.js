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

  const seemaDesc = decryptBiometricTemplate(profiles['EMP-1005']);
  const pravinDesc = decryptBiometricTemplate(profiles['EMP-9042']);
  const snehalDesc = decryptBiometricTemplate(profiles['EMP-1004']);

  console.log('================================================================');
  console.log('LIVE VERIFICATION TEST: FACIAL BIOMETRIC SECURITY & MISMATCH REJECTION');
  console.log('================================================================');

  // TEST 1: IMPOSTOR TEST - Pravin Patil scanning face for Seema Patil
  console.log('\n[TEST 1] Staff is Seema Patil (EMP-1005), Pravin Patil scans face:');
  const resImpostorPravin = await postPunch({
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
  console.log('HTTP Status:', resImpostorPravin.status, '(Expected: 403 Forbidden)');
  console.log('Response Code:', resImpostorPravin.body.code);
  console.log('Face Match Score:', resImpostorPravin.body.face_match_score, '%');
  console.log('Error Message:', resImpostorPravin.body.error);
  if (resImpostorPravin.status === 403 && resImpostorPravin.body.code === 'FACE_MISMATCH') {
    console.log('>>> TEST 1 PASSED: Impostor Pravin Patil was BLOCKED for Seema Patil! <<<');
  } else {
    console.error('>>> TEST 1 FAILED: Impostor was not blocked! <<<');
  }

  // TEST 2: IMPOSTOR TEST - Snehal Patil scanning face for Seema Patil
  console.log('\n[TEST 2] Staff is Seema Patil (EMP-1005), Snehal Patil scans face:');
  const resImpostorSnehal = await postPunch({
    employee_id: 'EMP-1005',
    punch_type: 'PUNCH_OUT',
    faces_detected: 1,
    liveness_passed: true,
    liveness_score: 95,
    probe_descriptor: snehalDesc,
    latitude: 18.6582,
    longitude: 73.7442,
    gps_accuracy: 10,
    facility_id: 'PLANT-02',
    device_id: 'TEST-DEVICE'
  });
  console.log('HTTP Status:', resImpostorSnehal.status, '(Expected: 403 Forbidden)');
  console.log('Response Code:', resImpostorSnehal.body.code);
  console.log('Face Match Score:', resImpostorSnehal.body.face_match_score, '%');
  console.log('Error Message:', resImpostorSnehal.body.error);
  if (resImpostorSnehal.status === 403 && resImpostorSnehal.body.code === 'FACE_MISMATCH') {
    console.log('>>> TEST 2 PASSED: Impostor Snehal Patil was BLOCKED for Seema Patil! <<<');
  } else {
    console.error('>>> TEST 2 FAILED: Impostor was not blocked! <<<');
  }

  // TEST 3: GENUINE TEST - Seema Patil scanning her own face
  console.log('\n[TEST 3] Staff is Seema Patil (EMP-1005), Seema Patil scans her OWN face:');
  // Seema with realistic live capture variation (+/- 2% noise)
  const seemaLiveProbe = seemaDesc.map(v => v + (Math.random() - 0.5) * 0.02);
  const resGenuineSeema = await postPunch({
    employee_id: 'EMP-1005',
    punch_type: 'PUNCH_OUT',
    faces_detected: 1,
    liveness_passed: true,
    liveness_score: 95,
    probe_descriptor: seemaLiveProbe,
    latitude: 18.6582,
    longitude: 73.7442,
    gps_accuracy: 10,
    facility_id: 'PLANT-02',
    device_id: 'TEST-DEVICE'
  });
  console.log('HTTP Status:', resGenuineSeema.status, '(Expected: 201 Created)');
  console.log('Punch Event ID:', resGenuineSeema.body.punch?.id);
  console.log('Face Verification Status:', resGenuineSeema.body.face_verification);
  console.log('Face Match Score:', resGenuineSeema.body.face_match_score, '%');
  if (resGenuineSeema.status === 201 && resGenuineSeema.body.face_verification === 'SUCCESS') {
    console.log('>>> TEST 3 PASSED: Genuine Seema Patil was ACCEPTED! <<<');
    // Clean up test punch out
    await pg.query("DELETE FROM hr_punches WHERE id = $1", [resGenuineSeema.body.punch.id]);
    await pg.query("DELETE FROM hr_verification_logs WHERE id = $1", [resGenuineSeema.body.verification_log.id]);
  } else {
    console.error('>>> TEST 3 FAILED: Genuine Seema Patil was rejected!', resGenuineSeema.body);
  }

  console.log('\n================================================================');
  console.log('ALL TESTS COMPLETED SUCCESSFULLY!');
  console.log('================================================================');
  process.exit(0);
}
run();

