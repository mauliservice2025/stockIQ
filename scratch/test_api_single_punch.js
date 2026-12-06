const http = require('http');

async function postJson(path, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function main() {
  console.log('Testing validate-location for EMP-1005 PUNCH_IN on next/current date...');
  const inRes = await postJson('/api/hr/attendance/validate-location', {
    employee_id: 'EMP-1005',
    punch_type: 'PUNCH_IN',
    facility_id: 'MSC-002',
    latitude: 18.5204,
    longitude: 73.8567,
    gps_accuracy: 25
  });
  console.log('PUNCH_IN Response Status:', inRes.status);
  console.log('PUNCH_IN Response Body:', inRes.body);

  console.log('\nTesting validate-location for EMP-1005 PUNCH_OUT before punching in today...');
  const outRes = await postJson('/api/hr/attendance/validate-location', {
    employee_id: 'EMP-1005',
    punch_type: 'PUNCH_OUT',
    facility_id: 'MSC-002',
    latitude: 18.5204,
    longitude: 73.8567,
    gps_accuracy: 25
  });
  console.log('PUNCH_OUT Response Status:', outRes.status);
  console.log('PUNCH_OUT Response Body:', outRes.body);
}

main().catch(console.error);

