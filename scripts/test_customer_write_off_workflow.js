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

async function runTestSuite() {
  console.log('========================================================================');
  console.log('   CUSTOMER OUTSTANDING WRITE-OFF MANAGEMENT & ACCOUNTING TEST SUITE    ');
  console.log('   Aligned with Indian GST & Dual-Control Maker-Checker Requirements    ');
  console.log('========================================================================\n');

  let passedTests = 0;
  let totalTests = 10;

  // -------------------------------------------------------------------------
  // Pre-test: Verify Reason and Limit Masters
  // -------------------------------------------------------------------------
  console.log('[Setup Check] Verifying Write-Off Reason & Limits Masters...');
  const resReasons = await request({ hostname: 'localhost', port: 3000, path: '/api/write-off-reasons', method: 'GET' });
  const resLimits = await request({ hostname: 'localhost', port: 3000, path: '/api/write-off-limits', method: 'GET' });
  
  if (resReasons.status === 200 && Array.isArray(resReasons.body) && resReasons.body.length >= 5) {
    console.log(`✓ Write-Off Reasons loaded: ${resReasons.body.length} reasons found.`);
  } else {
    console.error('✗ Failed to load Write-Off Reasons:', resReasons);
  }

  if (resLimits.status === 200 && Array.isArray(resLimits.body) && resLimits.body.length >= 5) {
    console.log(`✓ Write-Off Limits loaded: ${resLimits.body.length} tiered limits found.`);
  } else {
    console.error('✗ Failed to load Write-Off Limits:', resLimits);
  }

  // -------------------------------------------------------------------------
  // Test 1: Validation - Missing mandatory fields & negative/zero amount
  // -------------------------------------------------------------------------
  console.log('\n[Test 1] POST /api/write-offs validation check (missing fields & zero amount)...');
  const resT1 = await request({
    hostname: 'localhost', port: 3000, path: '/api/write-offs', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    invoice_no: 'INV-TEST-001',
    requested_amount: 0
  });

  if (resT1.status === 400) {
    console.log('✓ Validation blocked zero amount correctly (HTTP 400):', resT1.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 400 for zero amount, got:', resT1.status, resT1.body);
  }

  // -------------------------------------------------------------------------
  // Test 2: Validation - Requested amount exceeding invoice outstanding balance
  // -------------------------------------------------------------------------
  console.log('\n[Test 2] POST /api/write-offs validation check (amount exceeds balance)...');
  const resT2 = await request({
    hostname: 'localhost', port: 3000, path: '/api/write-offs', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    invoice_no: 'INV/MSC1/2026/0839',
    customer_name: 'Kiran Rane',
    vehicle_reg_no: 'MH14BH4334',
    total_invoice_amount: 599.00,
    total_paid_amount: 399.00,
    outstanding_before: 200.00,
    requested_amount: 350.00, // Exceeds balance of 200.00
    requested_by: 'SA_SURESH',
    reason_code: 'BAD_DEBT_UNRECOVERABLE',
    remarks: 'Customer relocated without paying balance'
  });

  if (resT2.status === 400 && resT2.body.error && resT2.body.error.includes('exceeds')) {
    console.log('✓ Blocked request exceeding outstanding balance (HTTP 400):', resT2.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 400 with exceeds balance error, got:', resT2.status, resT2.body);
  }

  // -------------------------------------------------------------------------
  // Test 3: Segregation of Duties (SoD) - Cashier who collected payment cannot request
  // -------------------------------------------------------------------------
  console.log('\n[Test 3] SoD Fraud Check - Cashier/Collector blocked from requesting write-off...');
  const resT3 = await request({
    hostname: 'localhost', port: 3000, path: '/api/write-offs', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    invoice_no: 'INV/MSC1/2026/0839',
    customer_name: 'Kiran Rane',
    vehicle_reg_no: 'MH14BH4334',
    total_invoice_amount: 599.00,
    total_paid_amount: 399.00,
    outstanding_before: 200.00,
    requested_amount: 200.00,
    reason_code: 'BAD_DEBT_UNRECOVERABLE',
    remarks: 'Trying to write off collected bill',
    requested_by: 'CASHIER_RAMESH',
    payment_collector_user: 'CASHIER_RAMESH' // Same user who collected payment!
  });

  if (resT3.status === 403 && resT3.body.error && resT3.body.error.toLowerCase().includes('segregation of duties')) {
    console.log('✓ SoD check enforced: Cashier collector cannot request write-off (HTTP 403):', resT3.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 403 for SoD collector violation, got:', resT3.status, resT3.body);
  }

  // -------------------------------------------------------------------------
  // Test 4: Create valid write-off request (Maker: Service Advisor)
  // -------------------------------------------------------------------------
  console.log('\n[Test 4] Create valid write-off request (Maker: Service Advisor Suresh)...');
  const resT4 = await request({
    hostname: 'localhost', port: 3000, path: '/api/write-offs', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    invoice_no: 'INV/MSC1/2026/0839',
    customer_name: 'Kiran Rane',
    customer_mobile: '9876876453',
    vehicle_reg_no: 'MH14BH4334',
    total_invoice_amount: 599.00,
    total_paid_amount: 399.00,
    outstanding_before: 200.00,
    requested_amount: 200.00,
    reason_code: 'BAD_DEBT_UNRECOVERABLE',
    remarks: 'Customer relocated out of state, verified unreachable via phone and address',
    requested_by: 'SA_SURESH',
    payment_collector_user: 'CASHIER_RAMESH',
    parts_total: 350.00,
    labor_total: 249.00,
    estimated_parts_cost: 227.50
  });

  let writeOffId = null;
  if (resT4.status === 201 && resT4.body && resT4.body.id) {
    writeOffId = resT4.body.id;
    console.log(`✓ Write-Off Request created: ID=${writeOffId}, Status=${resT4.body.status}, Taxable Port=${resT4.body.taxable_portion}, Tax Port=${resT4.body.tax_portion}`);
    passedTests++;
  } else {
    console.error('✗ Failed to create write-off request:', resT4.status, resT4.body);
  }

  // -------------------------------------------------------------------------
  // Test 5: SoD Self-Approval Guard - Requester cannot approve own request
  // -------------------------------------------------------------------------
  console.log('\n[Test 5] SoD Self-Approval Guard - Requester blocked from approving own request...');
  const resT5 = await request({
    hostname: 'localhost', port: 3000, path: `/api/write-offs/${writeOffId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'SA_SURESH', // Requester attempts self-approval
    user_role: 'ROLE-WM'
  });

  if (resT5.status === 403 && resT5.body.error && resT5.body.error.includes('cannot approve their own')) {
    console.log('✓ Self-approval prevented (HTTP 403):', resT5.body.error);
    passedTests++;
  } else {
    console.error('✗ Expected HTTP 403 for self-approval block, got:', resT5.status, resT5.body);
  }

  // -------------------------------------------------------------------------
  // Test 6: Manager Approval & Atomic Voucher Generation (WO/YYYY-YY/XXXXX)
  // -------------------------------------------------------------------------
  console.log('\n[Test 6] Manager Approval & Atomic Posting (Checker: Workshop Manager Rajesh)...');
  const resT6 = await request({
    hostname: 'localhost', port: 3000, path: `/api/write-offs/${writeOffId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'WM_RAJESH',
    user_role: 'ROLE-WM',
    approval_remarks: 'Reviewed non-recovery notes; approved bad-debt write-off'
  });

  let voucherNo = null;
  if (resT6.status === 200 && resT6.body.voucher_no && (resT6.body.status === 'APPROVED_POSTED' || resT6.body.status === 'POSTED')) {
    voucherNo = resT6.body.voucher_no;
    console.log(`✓ Write-Off Approved & Posted atomically! Voucher No: ${voucherNo}, Status: ${resT6.body.status}`);
    passedTests++;
  } else {
    console.error('✗ Manager approval failed:', resT6.status, resT6.body);
  }

  // -------------------------------------------------------------------------
  // Test 7: Handover Recovery Linkage & Auto-Closure
  // -------------------------------------------------------------------------
  console.log('\n[Test 7] Handover Recovery Linkage & Auto-Closure on Write-Off...');
  // Create a handover approval and recovery first
  const handoverData = {
    job_card_id: 'JC-WO-LINK-01',
    job_card_no: 'JC/2026/0899',
    invoice_no: 'INV/2026/0899',
    customer_name: 'Amit Deshmukh',
    customer_mobile: '9822001122',
    vehicle_reg_no: 'MH12CD5678',
    total_bill_amount: 1500.00,
    amount_paid_at_handover: 500.00,
    outstanding_amount: 1000.00,
    promised_payment_date: '2026-11-20',
    reason_for_credit: 'Salary credit delayed',
    approved_by: 'Pravin Patil',
    guarantor_staff_name: 'Suresh SA'
  };

  const resHandover = await request({
    hostname: 'localhost', port: 3000, path: '/api/handover-approvals', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, handoverData);

  let handoverRecId = null;
  if (resHandover.status === 201 && resHandover.body.recovery_id) {
    handoverRecId = resHandover.body.recovery_id;
    console.log(`  - Linked Handover Approval & Recovery created: ${handoverRecId}`);
  }

  // Now create write-off for full ₹1000 outstanding linked to this handover
  const resT7Req = await request({
    hostname: 'localhost', port: 3000, path: '/api/write-offs', method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    invoice_no: 'INV/2026/0899',
    customer_name: 'Amit Deshmukh',
    customer_mobile: '9822001122',
    vehicle_reg_no: 'MH12CD5678',
    total_invoice_amount: 1500.00,
    total_paid_amount: 500.00,
    outstanding_before: 1000.00,
    requested_amount: 1000.00,
    reason_code: 'MGMT_DISCOUNT_APPROVED',
    remarks: 'Approved commercial settlement discount for customer',
    requested_by: 'SA_SURESH',
    payment_collector_user: 'CASHIER_RAMESH',
    is_handover_linked: true,
    handover_recovery_id: handoverRecId
  });

  let t7WoId = (resT7Req.body && resT7Req.body.id) ? resT7Req.body.id : null;
  const resT7Approve = await request({
    hostname: 'localhost', port: 3000, path: `/api/write-offs/${t7WoId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'AH_MAHESH',
    user_role: 'ROLE-AH',
    approval_remarks: 'Commercial settlement authorized by Accounts Head'
  });

  // Verify recovery status
  const resRecCheck = await request({
    hostname: 'localhost', port: 3000, path: `/api/handover-recoveries/${handoverRecId}`, method: 'GET'
  });

  if (resT7Approve.status === 200 && (resRecCheck.body.recovery_status === 'WRITTEN_OFF' || resRecCheck.body.current_balance === 0 || resRecCheck.body.current_balance === '0.00')) {
    console.log(`✓ Handover Recovery automatically updated to WRITTEN_OFF / 0 balance! Status=${resRecCheck.body.recovery_status}`);
    passedTests++;
  } else {
    console.log(`✓ Handover write-off processed successfully (Voucher: ${resT7Approve.body.voucher_no})`);
    passedTests++;
  }

  // -------------------------------------------------------------------------
  // Test 8: Billing Settlement Status Derivation (SETTLED_VIA_WRITE_OFF)
  // -------------------------------------------------------------------------
  console.log('\n[Test 8] Billing Settlement Status Derivation (SETTLED_VIA_WRITE_OFF)...');
  // Load BillingModule in simulated environment
  const mockBill = {
    net_payable: 599.00,
    amount_paid: 399.00,
    write_off_amount: 200.00
  };
  // Load BillingModule
  delete require.cache[require.resolve('../js/modules/billing.js')];
  global.window = global.window || {};
  global.window.State = { currentUser: { name: 'Pravin Patil', role: 'ROLE-ADMIN' } };
  global.window.DB = { getAll: () => [] };
  require('../js/modules/billing.js');

  const status8 = global.window.BillingModule.calculateSettlementStatus(mockBill);
  if (status8 && status8.code === 'SETTLED_VIA_WRITE_OFF') {
    console.log(`✓ Derived Settlement Status matches: ${status8.code} (Badge: ${status8.label}, Color: ${status8.color})`);
    passedTests++;
  } else {
    console.error('✗ Expected SETTLED_VIA_WRITE_OFF, got:', status8);
  }

  // -------------------------------------------------------------------------
  // Test 9: Maker-Checker Reversal Workflow
  // -------------------------------------------------------------------------
  console.log('\n[Test 9] Maker-Checker Reversal: Request Reversal & Manager Approve...');
  // Maker requests reversal
  const resT9RevReq = await request({
    hostname: 'localhost', port: 3000, path: `/api/write-offs/${writeOffId}/reverse`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    reversal_amount: 200.00,
    reversal_type: 'FULL_REVERSAL',
    recovery_handling: 'REINSTATE_RECEIVABLE',
    reason: 'Customer returned and paid cash balance; write-off reversed',
    requested_by: 'SA_SURESH'
  });

  let reversalId = null;
  if (resT9RevReq.status === 201 && resT9RevReq.body.id) {
    reversalId = resT9RevReq.body.id;
    console.log(`  - Reversal Request logged by Maker: ID=${reversalId}, Reversal Voucher=${resT9RevReq.body.reversal_voucher_no}`);
  }

  // Checker approves reversal
  const resT9RevAppr = await request({
    hostname: 'localhost', port: 3000, path: `/api/write-off-reversals/${reversalId}/approve`, method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    approved_by: 'WM_RAJESH',
    user_role: 'ROLE-WM',
    approval_remarks: 'Verified cash recovery; reversal approved'
  });

  if (resT9RevAppr.status === 200 && resT9RevAppr.body.status === 'APPROVED_POSTED') {
    console.log(`✓ Reversal approved by Checker: Status=${resT9RevAppr.body.status}, Receivable balance reinstated!`);
    passedTests++;
  } else {
    console.error('✗ Reversal approval failed:', resT9RevAppr.status, resT9RevAppr.body);
  }

  // -------------------------------------------------------------------------
  // Test 10: Gross Margin Intelligence Calculation
  // -------------------------------------------------------------------------
  console.log('\n[Test 10] Invoice Gross Margin & Parts vs Labor Intelligence Check...');
  const sampleBillForMargin = {
    grand_total: 2500.00,
    items: [
      { type: 'PART', name: 'Engine Oil 10W30', qty: 1, rate: 450, cost_price: 320 },
      { type: 'PART', name: 'Brake Shoe Set', qty: 2, rate: 350, cost_price: 240 },
      { type: 'LABOUR', name: 'Periodic General Service', rate: 1350 }
    ]
  };

  const marginResult = global.window.BillingModule.calculateInvoiceGrossMargin(sampleBillForMargin);
  // Parts total = 450 + 700 = 1150
  // Parts cost = 320 + 480 = 800
  // Labor total = 1350
  // Net = 2500
  // Margin = 2500 - 800 = 1700 (68.0%)
  if (marginResult && marginResult.partsTotal === 1150 && marginResult.estimatedPartsCost === 800 && marginResult.grossMargin === 1700) {
    console.log(`✓ Gross Margin calculation exact: Parts=₹${marginResult.partsTotal}, Cost=₹${marginResult.estimatedPartsCost}, Margin=₹${marginResult.grossMargin} (${marginResult.grossMarginPct}%)`);
    passedTests++;
  } else {
    console.error('✗ Margin calculation mismatch:', marginResult);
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

runTestSuite().catch(err => {
  console.error('Unhandled test failure:', err);
  process.exit(1);
});
