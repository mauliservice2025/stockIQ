const { Client } = require('pg');

async function runRtvTest() {
  console.log('====================================================');
  console.log('TESTING COMPLETE RETURN TO VENDOR (RTV) WORKFLOW');
  console.log('====================================================\n');

  const BASE_URL = 'http://localhost:3000';
  let passed = 0;
  let failed = 0;

  function assert(condition, desc) {
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc}`);
      failed++;
    }
  }

  // 1. Test Eligible GRNs
  console.log('--- Step 1: Querying Eligible GRNs for RTV ---');
  const grnRes = await fetch(`${BASE_URL}/api/rtv/eligible-grns`);
  const grns = await grnRes.json();
  assert(grnRes.status === 200, 'Eligible GRNs endpoint returns HTTP 200');
  assert(Array.isArray(grns) && grns.length > 0, `Found ${grns.length} eligible GRN lines`);

  const targetLine = grns[0];
  console.log(`Target GRN: ${targetLine.grn_number}, Item: ${targetLine.item_code}, Avail Qty: ${targetLine.available_return_qty}`);

  // 2. Test RTV Creation (Draft & Submit)
  console.log('\n--- Step 2: Creating New RTV Request ---');
  const createPayload = {
    plant_id: 'PLANT-01',
    warehouse_id: targetLine.warehouse_id || 'WH-MSC-001',
    supplier_id: targetLine.supplier_id || 'DIR-SUP-LOCAL',
    supplier_name: targetLine.supplier_name || 'Direct / Local Spot Purchase',
    reference_type: 'GRN',
    grn_id: targetLine.grn_id,
    grn_number: targetLine.grn_number,
    vendor_rma_number: 'RMA-2026-TEST-01',
    expected_settlement_basis: 'CREDIT_NOTE',
    reason_category: 'QUALITY_DEFECT',
    remarks: 'Brake pad set surface cracked and defective on test drive.',
    items: [
      {
        item_id: targetLine.item_id,
        item_code: targetLine.item_code,
        item_name: targetLine.item_name,
        uom: targetLine.uom || 'NOS',
        batch_number: targetLine.batch_number,
        stock_bucket: 'DEFECTIVE',
        original_purchased_qty: targetLine.purchased_qty,
        previously_returned_qty: targetLine.previously_returned_qty,
        available_return_qty: targetLine.available_return_qty,
        return_qty: 1,
        unit_cost_rate: targetLine.unit_cost,
        gst_rate: 18.0
      }
    ],
    created_by: 'Suresh Patil (Storekeeper)',
    created_by_role: 'STORE_EXECUTIVE',
    submit_now: false
  };

  const createRes = await fetch(`${BASE_URL}/api/rtv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(createPayload)
  });
  const createdRtv = await createRes.json();
  assert(createRes.status === 201, 'RTV created with HTTP 201');
  assert(createdRtv.rtv_number && createdRtv.rtv_number.startsWith('RTV/'), `Assigned RTV Number: ${createdRtv.rtv_number}`);
  assert(createdRtv.status === 'DRAFT', 'Initial status is DRAFT');

  const rtvId = createdRtv.id;

  // 3. Test Submission
  console.log('\n--- Step 3: Submitting RTV for Approval ---');
  const subRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_name: 'Suresh Patil', role: 'STORE_EXECUTIVE' })
  });
  assert(subRes.status === 200, 'Submit endpoint returns HTTP 200');

  // Verify status in DB
  const get1 = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(get1.status === 'PENDING_APPROVAL', 'RTV status transitioned to PENDING_APPROVAL');

  // 4. Test Maker-Checker Segregation (FRD-02)
  console.log('\n--- Step 4: Testing Maker-Checker Segregation Rule ---');
  const selfApproveRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approver_name: 'Suresh Patil (Storekeeper)', approver_role: 'INVENTORY_MANAGER' })
  });
  assert(selfApproveRes.status === 403, 'Self-approval by creator is blocked with HTTP 403 (Segregation enforced)');

  // 5. Test Valid Approval by Manager & Return Hold Reservation
  console.log('\n--- Step 5: Approving RTV as Inventory Manager & Reserving Stock ---');
  const approveRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approver_name: 'Pravin Patil (Inventory Manager)', approver_role: 'INVENTORY_MANAGER' })
  });
  assert(approveRes.status === 200, 'Manager approval returns HTTP 200');

  const get2 = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(get2.status === 'APPROVED', 'Status is now APPROVED');
  assert(get2.items[0].stock_bucket === 'RETURN_HOLD', 'Item stock bucket updated to RETURN_HOLD (Quantity reserved)');

  // 6. Test Physical Dispatch & Delivery Challan Generation
  console.log('\n--- Step 6: Physical Dispatch & Goods-in-Transit Clearing ---');
  const dispatchPayload = {
    transporter_name: 'VRL Logistics Ltd.',
    vehicle_no: 'MH 12 QX 9821',
    lr_tracking_no: 'LR-2026-9912',
    driver_name: 'Ramesh Shinde',
    eway_bill_no: 'EWB-27182910',
    dispatch_items: [{ item_id: get2.items[0].item_id, dispatch_qty: 1 }],
    dispatched_by: 'Anil Kumar (Dispatch Officer)'
  };

  const dispRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dispatchPayload)
  });
  const dispData = await dispRes.json();
  assert(dispRes.status === 200, 'Dispatch endpoint returns HTTP 200');
  assert(dispData.challan_number && dispData.challan_number.startsWith('DC/RTV/'), `Generated Delivery Challan: ${dispData.challan_number}`);

  const get3 = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(get3.status === 'DISPATCHED', 'RTV status updated to DISPATCHED');
  assert(Number(get3.clearing_account_balance) > 0, `Return-in-Transit clearing account debited with ₹${get3.clearing_account_balance}`);
  assert(get3.dispatches.length === 1, 'Delivery Challan recorded in dispatches list');

  // 7. Test Vendor Acknowledgment / POD
  console.log('\n--- Step 7: Recording Vendor Proof of Delivery (POD) ---');
  const ackRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/acknowledge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ acknowledgement_ref: 'POD-VENDOR-882190', acknowledged_by: 'Logistics' })
  });
  assert(ackRes.status === 200, 'Acknowledgement returns HTTP 200');
  const get4 = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(get4.status === 'DELIVERED_TO_VENDOR', 'Status is now DELIVERED_TO_VENDOR');

  // 8. Test Vendor Inspection Recording by Purchase Executive (FRD-03)
  console.log('\n--- Step 8: Recording Vendor Inspection & Acceptance ---');
  const inspectRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/inspect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      inspection_lines: [{ item_id: get4.items[0].id, accepted_qty: 1, rejected_qty: 0, rejected_goods_status: 'NONE' }],
      inspector_name: 'Mahesh G (Purchase Executive)',
      inspector_role: 'PURCHASE_EXECUTIVE',
      dispatched_by: 'Anil Kumar (Dispatch Officer)'
    })
  });
  assert(inspectRes.status === 200, 'Inspection recording returns HTTP 200');
  const get5 = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(get5.acceptance_status === 'ACCEPTED', 'Acceptance status is ACCEPTED');
  assert(get5.status === 'ACCEPTED_BY_VENDOR', 'Status is ACCEPTED_BY_VENDOR');

  // 9. Test Settlement Recording (Vendor Credit Note)
  console.log('\n--- Step 9: Recording Settlement via Vendor Credit Note ---');
  const settleVal = Number(get5.items[0].total_amount);
  const settlePayload = {
    settlement_type: 'CREDIT_NOTE',
    settlement_doc_no: 'CN-SUP-2026-0044',
    settlement_date: '2026-11-07',
    settled_amount: settleVal,
    expected_amount: settleVal,
    variance_amount: 0,
    notes: 'Adjusted against Purchase Invoice INV-DIR-511',
    recorded_by: 'Accounts Head'
  };

  const settleRes = await fetch(`${BASE_URL}/api/rtv/${rtvId}/settle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settlePayload)
  });
  const settleData = await settleRes.json();
  assert(settleRes.status === 200, 'Settlement returns HTTP 200');
  assert(settleData.status === 'COMPLETED', 'RTV marked as COMPLETED upon full settlement');

  const getFinal = await (await fetch(`${BASE_URL}/api/rtv/${rtvId}`)).json();
  assert(Number(getFinal.clearing_account_balance) === 0, 'Return-in-Transit clearing account balance reconciled to 0.00');
  assert(getFinal.settlements.length === 1, 'Settlement document linked');
  assert(getFinal.auditTrail.length >= 6, `Complete immutable audit trail verified (${getFinal.auditTrail.length} events logged)`);

  console.log('\n====================================================');
  console.log(`RTV WORKFLOW TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('====================================================');

  if (failed > 0) process.exit(1);
}

runRtvTest().catch(e => {
  console.error('Test execution failed:', e);
  process.exit(1);
});

