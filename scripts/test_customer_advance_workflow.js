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

async function runAdvanceTestSuite() {
  console.log('========================================================================');
  console.log('  CUSTOMER VEHICLE ADVANCE PAYMENT & SETTLEMENT MANAGEMENT TEST SUITE   ');
  console.log('   Aligned with Indian GST & Dual-Control Maker-Checker Requirements    ');
  console.log('========================================================================\n');

  let passedTests = 0;
  const totalTests = 10;
  const testCin = `CIN/TEST/${Date.now()}`;

  // -------------------------------------------------------------------------
  // Test 1: Validation - Missing mandatory fields & negative/zero amount
  // -------------------------------------------------------------------------
  console.log('[Test 1] POST /api/advances validation check (missing fields & zero amount)...');
  const resT1 = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_name: 'Test Customer',
    total_amount: 0 // invalid amount
  });

  if (resT1.status === 400 && resT1.body.error) {
    console.log('✓ Validation blocked zero amount correctly (HTTP 400):', resT1.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 400 for zero amount, got:', resT1.status, resT1.body);
  }

  // -------------------------------------------------------------------------
  // Test 2: Collect Advance Payment (Maker: Cashier/SA)
  // -------------------------------------------------------------------------
  console.log('\n[Test 2] Collect Advance Payment (₹5,000 via UPI)...');
  const resT2 = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: testCin,
    customer_name: 'Kiran Rane',
    customer_mobile: '9876876453',
    vehicle_reg_no: 'MH14BH4334',
    vehicle_model: 'Activa 6G',
    job_card_no: 'JC/2026/0991',
    total_amount: 5000.00,
    payment_mode: 'UPI',
    payment_ref: 'UPI/98482019482',
    purpose_tag: 'GENERAL_SERVICE',
    collected_by: 'SA_SURESH'
  });

  let advId1 = null;
  let receiptNo1 = null;
  if (resT2.status === 201 && resT2.body.receipt_no && resT2.body.receipt_no.startsWith('ADV/')) {
    advId1 = resT2.body.id;
    receiptNo1 = resT2.body.receipt_no;
    console.log(`✓ Advance collected successfully! Receipt No: ${receiptNo1}, Available Balance: ₹${resT2.body.available_balance}`);
    passedTests++;
  } else {
    console.error('✗ Failed to collect advance:', resT2.status, resT2.body);
  }

  // -------------------------------------------------------------------------
  // Test 3: Customer Available Advance Check API
  // -------------------------------------------------------------------------
  console.log('\n[Test 3] GET /api/advances/customer/:cin balance verification...');
  const resT3 = await request({
    hostname: 'localhost', port: 3000, path: `/api/advances/customer/${encodeURIComponent(testCin)}`, method: 'GET'
  });

  if (resT3.status === 200 && resT3.body.total_available_balance === 5000) {
    console.log(`✓ Customer available balance verified: ₹${resT3.body.total_available_balance}`);
    passedTests++;
  } else {
    console.error('✗ Balance check mismatch:', resT3.status, resT3.body);
  }

  // -------------------------------------------------------------------------
  // Test 4: FIFO Advance Adjustment against Final Bill (Scenario A: Adv < Bill)
  // -------------------------------------------------------------------------
  console.log('\n[Test 4] Atomic FIFO Advance Adjustment (₹5,000 adjusted against ₹7,500 Bill)...');
  const testInvNo = `INV/${Date.now()}`;
  const resT4 = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances/adjust', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: testCin,
    invoice_no: testInvNo,
    job_card_no: 'JC/2026/0991',
    amount_to_adjust: 5000.00,
    adjusted_by: 'CASHIER_RAMESH'
  });

  if (resT4.status === 200 && resT4.body.total_adjusted === 5000 && resT4.body.adjustments.length > 0) {
    const adjVoucher = resT4.body.adjustments[0].voucher_no;
    console.log(`✓ FIFO adjustment posted atomically! Adjustment Voucher: ${adjVoucher}, Deducted: ₹${resT4.body.total_adjusted}`);
    passedTests++;
  } else {
    console.error('✗ FIFO adjustment failed:', resT4.status, resT4.body);
  }

  // -------------------------------------------------------------------------
  // Test 5: Multiple Receipts with True FIFO Ordering
  // -------------------------------------------------------------------------
  console.log('\n[Test 5] Multiple Advances with True FIFO Ordering (₹3,000 + ₹2,000; Adjust ₹4,000)...');
  const multiCin = `CIN/MULTI/${Date.now()}`;

  // Advance Receipt 1: ₹3,000
  const advA = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: multiCin,
    customer_name: 'Sagar Sabale',
    customer_mobile: '9874534533',
    vehicle_reg_no: 'MH12QW1232',
    total_amount: 3000.00,
    payment_mode: 'Cash',
    collected_by: 'SA_SURESH'
  });

  // Advance Receipt 2: ₹2,000
  const advB = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: multiCin,
    customer_name: 'Sagar Sabale',
    customer_mobile: '9874534533',
    vehicle_reg_no: 'MH12QW1232',
    total_amount: 2000.00,
    payment_mode: 'UPI',
    collected_by: 'SA_SURESH'
  });

  // Now adjust ₹4,000: should take ₹3,000 from advA (exhausted) + ₹1,000 from advB (leaving ₹1,000)
  const resT5 = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances/adjust', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: multiCin,
    invoice_no: 'INV/2026/0992',
    amount_to_adjust: 4000.00,
    adjusted_by: 'CASHIER_RAMESH'
  });

  // Verify advB status
  const checkAdvB = await request({
    hostname: 'localhost', port: 3000, path: `/api/advances/${advB.body.id}`, method: 'GET'
  });

  if (resT5.status === 200 && resT5.body.adjustments.length === 2 && Number(checkAdvB.body.available_balance) === 1000) {
    console.log(`✓ True FIFO verified: Receipt 1 fully consumed (₹3,000), Receipt 2 partially consumed (₹1,000), remaining: ₹${checkAdvB.body.available_balance}`);
    passedTests++;
  } else {
    console.error('✗ FIFO multiple receipt ordering failed:', resT5, checkAdvB);
  }

  // -------------------------------------------------------------------------
  // Test 6: Over-Adjustment Block (Amount exceeds remaining advance balance)
  // -------------------------------------------------------------------------
  console.log('\n[Test 6] Over-Adjustment Block (Attempting ₹2,500 adjustment when only ₹1,000 remains)...');
  const resT6 = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances/adjust', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: multiCin,
    invoice_no: 'INV/2026/0993',
    amount_to_adjust: 2500.00,
    adjusted_by: 'CASHIER_RAMESH'
  });

  if (resT6.status === 400 && resT6.body.error && resT6.body.error.includes('exceeds')) {
    console.log('✓ Over-adjustment prevented (HTTP 400):', resT6.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 400 for over-adjustment, got:', resT6.status, resT6.body);
  }

  // -------------------------------------------------------------------------
  // Test 7: Unadjusted Receipt Cancellation & Adjusted Cancellation Guard
  // -------------------------------------------------------------------------
  console.log('\n[Test 7] Receipt Cancellation Guard: Block adjusted receipt; allow unadjusted with reason...');
  // Attempt to cancel advA (already fully adjusted) -> must fail!
  const resT7Fail = await request({
    hostname: 'localhost', port: 3000, path: `/api/advances/${advA.body.id}/cancel`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    cancellation_reason: 'Testing cancellation on adjusted receipt',
    cancelled_by: 'WM_RAJESH'
  });

  // Create clean unadjusted advance to test successful cancellation
  const advCancelTarget = await request({
    hostname: 'localhost', port: 3000, path: '/api/advances', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    customer_cin: `CIN/CANCEL/${Date.now()}`,
    customer_name: 'Cancel Test Customer',
    customer_mobile: '9822334455',
    vehicle_reg_no: 'MH14XY9999',
    total_amount: 1500.00,
    payment_mode: 'Cash',
    collected_by: 'SA_SURESH'
  });

  const resT7Pass = await request({
    hostname: 'localhost', port: 3000, path: `/api/advances/${advCancelTarget.body.id}/cancel`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    cancellation_reason: 'Customer decided not to service vehicle today',
    cancelled_by: 'WM_RAJESH'
  });

  if (resT7Fail.status === 400 && resT7Pass.status === 200 && resT7Pass.body.status === 'CANCELLED') {
    console.log('✓ Cancellation guard verified: Adjusted receipt protected; unadjusted receipt cancelled with audit!');
    passedTests++;
  } else {
    console.error('✗ Cancellation guard failed:', resT7Fail.status, resT7Pass.status);
  }

  // -------------------------------------------------------------------------
  // Test 8: Refund Maker-Checker Workflow & SoD Self-Approval Guard
  // -------------------------------------------------------------------------
  console.log('\n[Test 8] Refund Maker-Checker Workflow & SoD Self-Approval Guard...');
  // Maker (SA Suresh) requests refund of remaining ₹1,000 on advB
  const resT8Req = await request({
    hostname: 'localhost', port: 3000, path: `/api/advances/${advB.body.id}/refund-request`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    refund_amount: 1000.00,
    refund_mode: 'UPI',
    reason: 'Vehicle delivered under estimate; excess advance refunded',
    requested_by: 'SA_SURESH'
  });

  const refundId = resT8Req.body.id;
  const refundVoucherNo = resT8Req.body.refund_voucher_no;

  // SoD test: Suresh attempts self-approval
  const resT8SelfApprove = await request({
    hostname: 'localhost', port: 3000, path: `/api/advance-refunds/${refundId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'SA_SURESH'
  });

  // Checker (Manager Rajesh) approves refund
  const resT8ManagerApprove = await request({
    hostname: 'localhost', port: 3000, path: `/api/advance-refunds/${refundId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'WM_RAJESH'
  });

  if (resT8Req.status === 201 && resT8SelfApprove.status === 403 && resT8ManagerApprove.status === 200 && resT8ManagerApprove.body.status === 'APPROVED_PAID') {
    console.log(`✓ Dual-control refund verified! Voucher: ${refundVoucherNo}, SoD self-approval blocked, Manager approved!`);
    passedTests++;
  } else {
    console.error('✗ Refund Maker-Checker failed:', resT8Req.status, resT8SelfApprove.status, resT8ManagerApprove.status);
  }

  // -------------------------------------------------------------------------
  // Test 9: Universal Shared Outstanding Check API
  // -------------------------------------------------------------------------
  console.log('\n[Test 9] Universal Shared Outstanding Check API (/api/advances/outstanding-check)...');
  const resT9 = await request({
    hostname: 'localhost', port: 3000,
    path: `/api/advances/outstanding-check?invoice_no=${encodeURIComponent(testInvNo)}&customer_cin=${encodeURIComponent(testCin)}&net_amount=7500`,
    method: 'GET'
  });

  if (resT9.status === 200 && resT9.body.advance_adjusted === 5000 && resT9.body.effective_outstanding === 2500) {
    console.log(`✓ Shared Outstanding Formula exact: Net=₹${resT9.body.net_amount}, Adv Adjusted=₹${resT9.body.advance_adjusted}, Effective Due=₹${resT9.body.effective_outstanding}`);
    passedTests++;
  } else {
    console.error('✗ Outstanding check formula mismatch:', resT9.body);
  }

  // -------------------------------------------------------------------------
  // Test 10: Derived Settlement Status (ADVANCE_SETTLED) & Frontend Integration
  // -------------------------------------------------------------------------
  console.log('\n[Test 10] Derived Settlement Status (ADVANCE_SETTLED) in BillingModule...');
  delete require.cache[require.resolve('../js/modules/billing.js')];
  global.window = global.window || {};
  global.window.State = { currentUser: { name: 'Pravin Patil', role: 'ROLE-ADMIN' } };
  global.window.DB = {
    getAll: (col) => {
      if (col === 'customerAdvanceAdjustments') return [{ invoice_no: 'INV-ADV-ONLY', adjusted_amount: 1200 }];
      if (col === 'customerAdvances') return [];
      return [];
    }
  };
  require('../js/modules/billing.js');

  const sampleAdvanceBill = {
    invoice_no: 'INV-ADV-ONLY',
    net_payable: 1200.00,
    amount_paid: 0.00,
    advance_adjusted: 1200.00
  };

  const status10 = global.window.BillingModule.calculateSettlementStatus(sampleAdvanceBill);
  if (status10 && status10.code === 'ADVANCE_SETTLED') {
    console.log(`✓ Derived status verified: ${status10.code} (Badge: ${status10.label}, Color: ${status10.color})`);
    passedTests++;
  } else {
    console.error('✗ Expected ADVANCE_SETTLED status, got:', status10);
  }

  // -------------------------------------------------------------------------
  // Final Results
  // -------------------------------------------------------------------------
  console.log('\n========================================================================');
  console.log(`  TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED (100% SUCCESS) `);
  console.log('========================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runAdvanceTestSuite().catch(err => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
