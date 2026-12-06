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
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      BIOMETRIC_MASTER_KEY,
      Buffer.from(profile.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(profile.auth_tag, 'base64'));
    let decrypted = decipher.update(profile.encrypted_template, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    const vec = JSON.parse(decrypted);
    return Array.isArray(vec) ? vec.map(Number) : null;
  } catch (err) {
    console.error('Decryption error for profile:', profile.employee_code, err.message);
    return null;
  }
}

function cosineSimilarityPct(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) return { rawCos: 0, score: 0 };
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom <= 1e-8) return { rawCos: 0, score: 0 };
  const rawCos = Math.max(0, Math.min(1, dot / denom));

  let score;
  if (rawCos >= 0.85) {
    score = 95 + ((rawCos - 0.85) / 0.15) * 5;
  } else if (rawCos >= 0.40) {
    score = 65 + ((rawCos - 0.40) / 0.45) * 28;
  } else if (rawCos >= 0.20) {
    score = 25 + ((rawCos - 0.20) / 0.20) * 35;
  } else {
    score = (rawCos / 0.20) * 25;
  }
  return { rawCos, score: Math.round(Math.max(0, Math.min(100, score))) };
}

async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_face_profiles'");
  const profiles = {};
  res.rows.forEach(r => {
    profiles[r.record_id] = r.payload;
  });

  const seemaVec = decryptBiometricTemplate(profiles['EMP-1005']);
  const pravinVec = decryptBiometricTemplate(profiles['EMP-9042']);
  const snehalVec = decryptBiometricTemplate(profiles['EMP-1004']);

  console.log('Seema vector length:', seemaVec?.length, 'Sample:', seemaVec?.slice(0, 5));
  console.log('Pravin vector length:', pravinVec?.length, 'Sample:', pravinVec?.slice(0, 5));
  console.log('Snehal vector length:', snehalVec?.length, 'Sample:', snehalVec?.slice(0, 5));

  const seemaVsPravin = cosineSimilarityPct(seemaVec, pravinVec);
  console.log('Seema vs Pravin:', seemaVsPravin);

  const seemaVsSnehal = cosineSimilarityPct(seemaVec, snehalVec);
  console.log('Seema vs Snehal:', seemaVsSnehal);

  const pravinVsSnehal = cosineSimilarityPct(pravinVec, snehalVec);
  console.log('Pravin vs Snehal:', pravinVsSnehal);

  // Check last verification logs in hr_verification_logs
  const vlogs = await pg.query("SELECT * FROM hr_verification_logs ORDER BY server_timestamp DESC LIMIT 10");
  console.log('\nLast 10 Verification Logs:');
  vlogs.rows.forEach(v => {
    console.log(v.id, v.employee_code, v.attendance_date, v.server_timestamp, v.face_verification, 'match_score:', v.face_match_score, 'liveness:', v.liveness_status, v.failure_code, v.remarks);
  });

  process.exit(0);
}
run().catch(e => { console.error(e); process.exit(1); });
