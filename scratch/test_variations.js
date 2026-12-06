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

function dotProduct(a, b) {
  let dot = 0, nA = 0, nB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    nA += a[i] * a[i];
    nB += b[i] * b[i];
  }
  return dot / (Math.sqrt(nA) * Math.sqrt(nB));
}

async function run() {
  const res = await pg.query("SELECT * FROM hr_records WHERE collection_name = 'hr_face_profiles'");
  const profiles = {};
  res.rows.forEach(r => { profiles[r.record_id] = r.payload; });

  const seema = decryptBiometricTemplate(profiles['EMP-1005']);
  const pravin = decryptBiometricTemplate(profiles['EMP-9042']);
  const snehal = decryptBiometricTemplate(profiles['EMP-1004']);

  // Simulate same person under camera variation (10% random noise on descriptor)
  const seemaSamePersonProbe = seema.map(v => v + (Math.random() - 0.5) * 0.08);

  console.log('--- RAW COSINE SIMILARITIES ---');
  console.log('Seema vs Seema (Same person live re-scan):', dotProduct(seema, seemaSamePersonProbe).toFixed(4));
  console.log('Seema vs Pravin (Different people!):', dotProduct(seema, pravin).toFixed(4));
  console.log('Seema vs Snehal (Different people!):', dotProduct(seema, snehal).toFixed(4));
  console.log('Pravin vs Snehal (Different people!):', dotProduct(pravin, snehal).toFixed(4));

  process.exit(0);
}
run();

