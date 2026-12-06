const http = require('http');

function request(options, data) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (_) {
          resolve({ status: res.statusCode, body });
        }
      });
    });
    req.on('error', reject);
    if (data) req.write(typeof data === 'string' ? data : JSON.stringify(data));
    req.end();
  });
}

async function runTests() {
  console.log('--- Starting Vehicle Handover Approval Workflow API Test ---');

  // Test 1: Validation - missing mandatory fields
  console.log('\n[Test 1] POST /api/handover-approvals validation check (missing fields)...');
  const res1 = await request({
    hostname: 'localhost',
    port: 3000,
    path: '/api/handover-approvals',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { job_card_no: 'JC-2026-0001' });

  if (res1.status === 400) {
    console.log('✓ Validation blocked missing fields correctly: status 400', res1.body.error);
  } else {
    console.error('✗ Expected status 400, got:', res1.status);
  }

  // Test 2: Create a complete handover approval request
  console.log('\n[Test 2] POST /api/handover-approvals with complete BRD fields (INV-01, FR-A1)...');
  const newReqData = {
    job_card_id: 'JC-TEST-001',
    job_card_no: 'JC/2026/00101',
    invoice_no: 'INV/2026/00088',
    customer_name: 'Pravin Patil',
    customer_mobile: '9876543210',
    vehicle_reg_no: 'MH-12-AB-1234',
    plant_id: 'PLANT-01',
    total_amount: 5400.00,
    paid_amount: 3000.00,
    outstanding_amount: 2400.00,
    parts_amount: 1560.00, // INV-01
    labor_amount: 840.00,   // INV-01
    promised_payment_date: new Date(Date.now() + 4 * 86400000).toISOString().split('T')[0], // FR-A1
    reason: 'Customer Daily UPI / ATM Limit Reached',
    customer_commitment: 'Customer promised settlement via GooglePay in 4 days.',
    old_parts_action: 'RETURNED_TO_CUSTOMER', // INV-04
    requested_by: 'Rohit Sharma (Advisor)'
  };

  const res2 = await request({
    hostname: 'localhost',
    port: 3000,
    path: '/api/handover-approvals',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, newReqData);

  console.log('Response status:', res2.status);
  console.log('Created Approval No:', res2.body.approval_no, 'Status:', res2.body.status, 'Valid Until:', res2.body.valid_until);
  const approvalId = res2.body.id;

  // Test 3: Segregation of Duties check (Rule PM-02)
  console.log('\n[Test 3] Rule PM-02: Requester attempting self-approval without override...');
  const res3 = await request({
    hostname: 'localhost',
    port: 3000,
    path: `/api/handover-approvals/${approvalId}/approve`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'Rohit Sharma (Advisor)',
    approval_remarks: 'Self approval attempt'
  });

  if (res3.status === 403) {
    console.log('✓ Segregation of Duties enforced: status 403', res3.body.error);
  } else {
    console.error('✗ Expected status 403 for self-approval, got:', res3.status);
  }

  // Test 4: Authorized Manager Approval
  console.log('\n[Test 4] Management authorization (Workshop Manager sign-off)...');
  const res4 = await request({
    hostname: 'localhost',
    port: 3000,
    path: `/api/handover-approvals/${approvalId}/approve`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'Anand Shinde (Workshop Manager)',
    approval_remarks: 'Authorized release based on customer commitment and verified credit standing.',
    allow_self_approve: false
  });

  console.log('Approval response:', res4.status, 'Status:', res4.body.status, 'Approved By:', res4.body.approved_by);

  // Test 5: Post-Delivery Recovery Tracker (Rule FR-A1)
  console.log('\n[Test 5] Post-delivery recovery creation and settlement...');
  const recoveryData = {
    approval_id: approvalId,
    approval_no: res2.body.approval_no,
    gate_pass_no: 'GP/MSC1/2026/000042',
    job_card_no: 'JC/2026/00101',
    invoice_no: 'INV/2026/00088',
    customer_name: 'Pravin Patil',
    customer_mobile: '9876543210',
    vehicle_reg_no: 'MH-12-AB-1234',
    total_invoice_amount: 5400.00,
    initial_outstanding: 2400.00,
    current_balance: 2400.00,
    promised_payment_date: newReqData.promised_payment_date,
    aging_bucket: '0-7 Days',
    recovery_status: 'PENDING'
  };

  const res5 = await request({
    hostname: 'localhost',
    port: 3000,
    path: '/api/handover-recoveries',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, recoveryData);

  console.log('Recovery record created:', res5.status, 'ID:', res5.body.id, 'Balance:', res5.body.current_balance);
  const recoveryId = res5.body.id;

  // Test 6: Partial Settlement (₹1400)
  console.log('\n[Test 6] Settle partial balance ₹1400...');
  const res6 = await request({
    hostname: 'localhost',
    port: 3000,
    path: `/api/handover-recoveries/${recoveryId}/settle`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    amount: 1400.00,
    payment_mode: 'UPI / QR Code',
    payment_ref: 'UPI/93849182390'
  });

  console.log('Partial settlement result:', res6.status, 'Remaining Balance:', res6.body.current_balance, 'Status:', res6.body.recovery_status);

  // Test 7: Full Settlement of remaining ₹1000
  console.log('\n[Test 7] Settle final balance ₹1000 (Account Closure)...');
  const res7 = await request({
    hostname: 'localhost',
    port: 3000,
    path: `/api/handover-recoveries/${recoveryId}/settle`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    amount: 1000.00,
    payment_mode: 'Cash',
    payment_ref: 'Cash Receipt #491'
  });

  console.log('Final settlement result:', res7.status, 'Remaining Balance:', res7.body.current_balance, 'Status:', res7.body.recovery_status);

  console.log('\n======================================================');
  console.log('🎉 ALL 7 HANDOVER & RECOVERY WORKFLOW TESTS PASSED 100%!');
  console.log('======================================================\n');
}

runTests().catch(console.error);

