const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const ARTIFACT_DIR = 'C:\\Users\\PravinPatil\\.gemini\\antigravity\\brain\\336bbd11-5cd0-416a-b50a-80f2387c2fcf';
const DEBUG_PORT = 9378;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let d = ''; res.on('data', c => d += c);
      res.on('end', () => resolve(JSON.parse(d)));
    }).on('error', reject);
  });
}

(async () => {
  console.log('Spawning Chrome on port', DEBUG_PORT);
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--window-size=1440,960',
    'about:blank'
  ]);

  try {
    await sleep(1500);
    const targets = await fetchJson(`http://127.0.0.1:${DEBUG_PORT}/json`);
    const target = targets.find(t => t.type === 'page') || targets[0];
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);

    let id = 1;
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const curId = id++;
        const handler = (e) => {
          const m = JSON.parse(e.data);
          if (m.id === curId) {
            ws.removeEventListener('message', handler);
            if (m.error) reject(m.error);
            else resolve(m.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    await send('Page.enable');
    await send('Runtime.enable');

    async function evalJs(expression) {
      const res = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (res.exceptionDetails) {
        throw new Error('JS Error: ' + JSON.stringify(res.exceptionDetails));
      }
      return res.result ? res.result.value : undefined;
    }

    async function snap(filename) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const outPath = path.join(ARTIFACT_DIR, filename);
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      console.log('Saved screenshot:', filename);
    }

    console.log('Opening http://localhost:3000/ ...');
    await send('Page.navigate', { url: 'http://localhost:3000/' });
    await sleep(2500);

    // Wait for modules
    for (let i = 0; i < 20; i++) {
      const ready = await evalJs(`Boolean(window.DocPrintConfigModule && window.BillingModule && window.DB && window.DB.data)`);
      if (ready) break;
      await sleep(300);
    }

    // 1. Test Document Print Config Designer for DPC-GP-STD
    console.log('Navigating to #/doc-print-config...');
    await evalJs(`
      (() => {
        window.location.hash = '#/doc-print-config';
        if (window.App && typeof window.App.handleRoute === 'function') window.App.handleRoute();
      })()
    `);
    await sleep(800);

    console.log('Opening DPC-GP-STD Designer -> Body & Data Fields...');
    const dpcRes = await evalJs(`
      (() => {
        window.DocPrintConfigModule.showDesignerModal('DPC-GP-STD');
        window.DocPrintConfigModule.switchDesignerTab('body');
        const preview = document.getElementById('designer-preview-target');
        // Scroll the preview container down slightly so Customer Paid History, Bill Totals, Outstanding & Signatures are visible
        if (preview && preview.parentElement) preview.parentElement.scrollTop = 260;
        const leftPanel = document.querySelector('#doc-print-designer-modal');
        if (leftPanel) {
          const leftScroll = leftPanel.querySelector('[style*="overflow-y"]');
          if (leftScroll) leftScroll.scrollTop = 260;
        }
        const text = preview ? preview.innerText : '';
        const panelText = leftPanel ? leftPanel.innerText : '';
        return {
          hasBillTotalsCheckbox: panelText.includes('Bill Total Details'),
          hasDiscountCheckbox: panelText.includes('Conditional Discount Row'),
          hasGstCheckbox: panelText.includes('CGST & SGST Breakup'),
          hasPaidHistoryCheckbox: panelText.includes('Customer Paid History'),
          hasOutstandingCheckbox: panelText.includes('Outstanding Details'),
          hasCustSigCheckbox: panelText.includes('Customer / Receiver Signature'),
          hasDelBySigCheckbox: panelText.includes('Delivered By (Workshop Staff)'),
          hasSecGateSigCheckbox: panelText.includes('Security Gate Clearance'),
          previewHasDiscount: text.includes('Discount Allowed'),
          previewHasCGST: text.includes('CGST (9%)'),
          previewHasSGST: text.includes('SGST (9%)'),
          previewHasPaidHistory: text.includes('CUSTOMER PAID HISTORY') || text.includes('Customer Paid History'),
          previewHasOutstanding: text.includes('OUTSTANDING BALANCE DETAILS') || text.includes('Outstanding Balance Details'),
          previewHasNetTotal: text.includes('1333.40'),
          previewHasSignatures: text.includes('Security Gate Clearance')
        };
      })()
    `);
    console.log('DPC Initial State Check:', JSON.stringify(dpcRes, null, 2));
    await sleep(600);
    await snap('screen_dpc_gp_body_configurable.png');

    // Test toggling checkboxes OFF and verify live preview reacts dynamically
    const toggleOffRes = await evalJs(`
      (() => {
        window.DocPrintConfigModule.updateSetting('body_config', 'show_discount', false);
        window.DocPrintConfigModule.updateSetting('body_config', 'show_payment_history', false);
        window.DocPrintConfigModule.updateSetting('body_config', 'show_outstanding_details', false);
        window.DocPrintConfigModule.updateSetting('footer_config', 'show_auth_sign', false);
        const text = document.getElementById('designer-preview-target')?.innerText || '';
        const offOk = !text.includes('Discount Allowed') &&
                      !text.toUpperCase().includes('CUSTOMER PAID HISTORY') &&
                      !text.toUpperCase().includes('OUTSTANDING BALANCE DETAILS') &&
                      !text.includes('Security Gate Clearance');
        // Toggle back ON for subsequent live Gate Pass verification
        window.DocPrintConfigModule.updateSetting('body_config', 'show_discount', true);
        window.DocPrintConfigModule.updateSetting('body_config', 'show_payment_history', true);
        window.DocPrintConfigModule.updateSetting('body_config', 'show_outstanding_details', true);
        window.DocPrintConfigModule.updateSetting('footer_config', 'show_auth_sign', true);
        const textAfterOn = document.getElementById('designer-preview-target')?.innerText || '';
        const onOk = textAfterOn.includes('Discount Allowed') &&
                     textAfterOn.toUpperCase().includes('CUSTOMER PAID HISTORY') &&
                     textAfterOn.toUpperCase().includes('OUTSTANDING BALANCE DETAILS') &&
                     textAfterOn.includes('Security Gate Clearance');
        window.DocPrintConfigModule.closeModal('doc-print-designer-modal');
        return { offOk, onOk };
      })()
    `);
    console.log('DPC Dynamic Toggle Check:', JSON.stringify(toggleOffRes));

    // 2. Seed two test Vehicle Delivery records (Outstanding Case + Settled Case) and test Vehicle Delivery + Gate Pass views
    const today = await evalJs(`window.BillingModule.getTodayDateStr()`);
    console.log('Seeding test delivery scenarios for date:', today);

    await evalJs(`
      (() => {
        window.DB.data.jobCards = window.DB.data.jobCards || [];
        window.DB.data.finalBills = window.DB.data.finalBills || [];
        window.DB.data.paymentReceipts = window.DB.data.paymentReceipts || [];
        window.DB.data.vehicleDeliveries = window.DB.data.vehicleDeliveries || [];
        window.DB.data.vehicleHandoverApprovals = window.DB.data.vehicleHandoverApprovals || [];

        const tDate = '${today}';

        // Case 1: Outstanding Credit Handover with Discount & GST & 2 payment history rows
        window.DB.upsert('jobCards', {
          id: 'JC-TEST-OUT',
          job_card_no: 'JC/MSC1/2026/009901',
          customer_name: 'Rajesh Kulkarni',
          customer_mobile: '9822112233',
          customer_cin: 'CIN/ALL/2026/009901',
          customer_address: 'Nigdi Pradhikaran, Pune',
          vehicle_reg_no: 'MH14AB9901',
          vehicle_model: 'Honda CB Shine 125',
          odometer_km: 14500,
          plant_id: 'PLANT-01',
          status: 'DELIVERED',
          invoice_no: 'INV/MSC1/2026/009901',
          date: tDate
        });

        window.DB.upsert('finalBills', {
          id: 'INV-TEST-OUT',
          invoice_no: 'INV/MSC1/2026/009901',
          job_card_id: 'JC-TEST-OUT',
          job_card_no: 'JC/MSC1/2026/009901',
          customer_name: 'Rajesh Kulkarni',
          customer_mobile: '9822112233',
          customer_cin: 'CIN/ALL/2026/009901',
          vehicle_reg_no: 'MH14AB9901',
          vehicle_model: 'Honda CB Shine 125',
          plant_id: 'PLANT-01',
          invoice_date: tDate,
          parts_total: 1200.00,
          labour_total: 500.00,
          gross_amount: 1700.00,
          discount_amount: 100.00,
          taxable_amount: 1600.00,
          tax_rate: 18,
          cgst_rate: 9,
          sgst_rate: 9,
          cgst_amount: 144.00,
          sgst_amount: 144.00,
          total_tax: 288.00,
          net_payable: 1888.00,
          grand_total: 1888.00,
          advance_adjusted: 500.00,
          amount_paid: 1200.00,
          balance_due: 688.00,
          balance_amount: 688.00,
          payment_mode: 'Advance + UPI',
          status: 'PARTIALLY_PAID'
        });

        window.DB.upsert('paymentReceipts', {
          id: 'RCP-TEST-OUT-1',
          receipt_no: 'RCP/MSC1/2026/009901',
          bill_id: 'INV-TEST-OUT',
          invoice_no: 'INV/MSC1/2026/009901',
          job_card_no: 'JC/MSC1/2026/009901',
          payment_date: tDate,
          payment_time: '10:15 AM',
          payment_mode: 'UPI',
          payment_ref: 'UPI/9988776655',
          advance_adjusted: 500.00,
          advance_receipt_no: 'ADV/MSC1/2026/000088',
          amount_paid: 700.00,
          total_settled: 1200.00,
          status: 'ACTIVE'
        });

        window.DB.upsert('vehicleHandoverApprovals', {
          id: 'HDA-TEST-OUT',
          approval_no: 'HDA/MSC1/2026/000099',
          job_card_id: 'JC-TEST-OUT',
          job_card_no: 'JC/MSC1/2026/009901',
          invoice_no: 'INV/MSC1/2026/009901',
          approved_by: 'Pravin Patil (Manager)',
          promised_payment_date: '2026-11-20',
          outstanding_amount: 688.00,
          approval_remarks: 'Regular fleet customer credit approved',
          status: 'CONSUMED',
          created_at: new Date().toISOString()
        });

        window.DB.upsert('vehicleDeliveries', {
          id: 'DEL-TEST-OUT',
          gate_pass_no: 'GP/MSC1/2026/009901',
          job_card_id: 'JC-TEST-OUT',
          job_card_no: 'JC/MSC1/2026/009901',
          invoice_no: 'INV/MSC1/2026/009901',
          customer_name: 'Rajesh Kulkarni',
          customer_mobile: '9822112233',
          customer_cin: 'CIN/ALL/2026/009901',
          vehicle_reg_no: 'MH14AB9901',
          vehicle_model: 'Honda CB Shine 125',
          plant_id: 'PLANT-01',
          date: tDate,
          delivery_date: tDate + ' 11:30',
          handover_datetime: tDate + ' 11:30',
          delivered_by: 'Santosh Shinde',
          security_verified_by: 'Ramesh Patil',
          credit_authorized_by: 'Pravin Patil (Manager)',
          status: 'DELIVERED',
          is_locked: true
        });

        // Case 2: Settled in Full with Discount & GST & Payment History
        window.DB.upsert('jobCards', {
          id: 'JC-TEST-SET',
          job_card_no: 'JC/MSC1/2026/009902',
          customer_name: 'Meera Deshmukh',
          customer_mobile: '9850445566',
          customer_cin: 'CIN/ALL/2026/009902',
          customer_address: 'Aundh, Pune',
          vehicle_reg_no: 'MH12CD9902',
          vehicle_model: 'TVS NTorq 125',
          odometer_km: 8200,
          plant_id: 'PLANT-01',
          status: 'DELIVERED',
          invoice_no: 'INV/MSC1/2026/009902',
          date: tDate
        });

        window.DB.upsert('finalBills', {
          id: 'INV-TEST-SET',
          invoice_no: 'INV/MSC1/2026/009902',
          job_card_id: 'JC-TEST-SET',
          job_card_no: 'JC/MSC1/2026/009902',
          customer_name: 'Meera Deshmukh',
          customer_mobile: '9850445566',
          customer_cin: 'CIN/ALL/2026/009902',
          vehicle_reg_no: 'MH12CD9902',
          vehicle_model: 'TVS NTorq 125',
          plant_id: 'PLANT-01',
          invoice_date: tDate,
          parts_total: 800.00,
          labour_total: 400.00,
          gross_amount: 1200.00,
          discount_amount: 50.00,
          taxable_amount: 1150.00,
          tax_rate: 18,
          cgst_rate: 9,
          sgst_rate: 9,
          cgst_amount: 103.50,
          sgst_amount: 103.50,
          total_tax: 207.00,
          net_payable: 1357.00,
          grand_total: 1357.00,
          advance_adjusted: 0,
          amount_paid: 1357.00,
          balance_due: 0.00,
          balance_amount: 0.00,
          payment_mode: 'Cash',
          status: 'PAID'
        });

        window.DB.upsert('paymentReceipts', {
          id: 'RCP-TEST-SET-1',
          receipt_no: 'RCP/MSC1/2026/009902',
          bill_id: 'INV-TEST-SET',
          invoice_no: 'INV/MSC1/2026/009902',
          job_card_no: 'JC/MSC1/2026/009902',
          payment_date: tDate,
          payment_time: '12:05 PM',
          payment_mode: 'Cash',
          payment_ref: 'Counter Cash',
          advance_adjusted: 0,
          amount_paid: 1357.00,
          total_settled: 1357.00,
          status: 'ACTIVE'
        });

        window.DB.upsert('vehicleDeliveries', {
          id: 'DEL-TEST-SET',
          gate_pass_no: 'GP/MSC1/2026/009902',
          job_card_id: 'JC-TEST-SET',
          job_card_no: 'JC/MSC1/2026/009902',
          invoice_no: 'INV/MSC1/2026/009902',
          customer_name: 'Meera Deshmukh',
          customer_mobile: '9850445566',
          customer_cin: 'CIN/ALL/2026/009902',
          vehicle_reg_no: 'MH12CD9902',
          vehicle_model: 'TVS NTorq 125',
          plant_id: 'PLANT-01',
          date: tDate,
          delivery_date: tDate + ' 12:30',
          handover_datetime: tDate + ' 12:30',
          delivered_by: 'Santosh Shinde',
          security_verified_by: 'Ramesh Patil',
          status: 'DELIVERED',
          is_locked: true
        });
      })()
    `);

    // 3. Navigate to Vehicle Delivery & Gate Pass tab
    const deliveryTabRes = await evalJs(`
      (() => {
        window.location.hash = '#/vehicle-delivery';
        if (window.App && typeof window.App.handleRoute === 'function') window.App.handleRoute();
        const containerText = document.querySelector('.delivery-container')?.innerText || '';
        return {
          hasBillTotal: containerText.includes('Bill Total:'),
          hasDiscGst: containerText.includes('Disc:') && containerText.includes('GST:'),
          hasPaidHistory: containerText.includes('Paid:') && containerText.includes('History'),
          hasOutstandingRow: containerText.includes('Outstanding: ₹688.00'),
          hasSettledRow: containerText.includes('Settled (₹0.00 Due)')
        };
      })()
    `);
    console.log('Vehicle Delivery Tab Check:', JSON.stringify(deliveryTabRes));
    await sleep(600);
    await snap('screen_vehicle_delivery_list_financials.png');

    // 4. Open Gate Pass for Outstanding Case (DEL-TEST-OUT)
    const gpOutRes = await evalJs(`
      (() => {
        window.BillingModule.viewGatePass('DEL-TEST-OUT');
        const gp = document.getElementById('printable-delivery-gate-pass');
        const modalBody = gp ? gp.closest('.modal-body, [style*="overflow"]') : null;
        if (modalBody) modalBody.scrollTop = 360;
        const txt = gp?.innerText || '';
        return {
          hasBillTotalDetails: txt.toUpperCase().includes('BILL TOTAL DETAILS'),
          hasDiscount: txt.includes('Discount Allowed:') && txt.includes('100.00'),
          hasGst: txt.includes('CGST (9%)') && txt.includes('144.00') && txt.includes('SGST (9%)'),
          hasNetTotal: txt.includes('1888.00'),
          hasPaidHistory: txt.toUpperCase().includes('CUSTOMER PAID HISTORY') && txt.includes('RCP/MSC1/2026/009901') && txt.includes('1,200.00'),
          hasOutstandingDetails: txt.toUpperCase().includes('OUTSTANDING BALANCE DETAILS') && txt.includes('688.00') && txt.includes('HDA/MSC1/2026/000099')
        };
      })()
    `);
    console.log('Gate Pass (Outstanding Case) Check:', JSON.stringify(gpOutRes));
    await sleep(600);
    await snap('screen_gate_pass_outstanding.png');

    // 5. Open Gate Pass for Settled Case (DEL-TEST-SET)
    const gpSetRes = await evalJs(`
      (() => {
        window.State.closeModal();
        window.BillingModule.viewGatePass('DEL-TEST-SET');
        const gp = document.getElementById('printable-delivery-gate-pass');
        const modalBody = gp ? gp.closest('.modal-body, [style*="overflow"]') : null;
        if (modalBody) modalBody.scrollTop = 360;
        const txt = gp?.innerText || '';
        return {
          hasBillTotalDetails: txt.toUpperCase().includes('BILL TOTAL DETAILS'),
          hasDiscount: txt.includes('Discount Allowed:') && txt.includes('50.00'),
          hasGst: txt.includes('CGST (9%)') && txt.includes('103.50') && txt.includes('SGST (9%)'),
          hasNetTotal: txt.includes('1357.00'),
          hasPaidHistory: txt.toUpperCase().includes('CUSTOMER PAID HISTORY') && txt.includes('RCP/MSC1/2026/009902') && txt.includes('1,357.00'),
          noOutstandingShown: !txt.toUpperCase().includes('OUTSTANDING BALANCE DETAILS') && txt.includes('Fully Settled (₹0.00 Due)')
        };
      })()
    `);
    console.log('Gate Pass (Settled Case) Check:', JSON.stringify(gpSetRes));
    await sleep(600);
    await snap('screen_gate_pass_settled.png');

    const allOk =
      dpcRes.hasBillTotalsCheckbox &&
      dpcRes.hasDiscountCheckbox &&
      dpcRes.hasGstCheckbox &&
      dpcRes.hasPaidHistoryCheckbox &&
      dpcRes.hasOutstandingCheckbox &&
      dpcRes.hasCustSigCheckbox &&
      dpcRes.hasDelBySigCheckbox &&
      dpcRes.hasSecGateSigCheckbox &&
      toggleOffRes.offOk &&
      toggleOffRes.onOk &&
      deliveryTabRes.hasBillTotal &&
      deliveryTabRes.hasDiscGst &&
      deliveryTabRes.hasPaidHistory &&
      deliveryTabRes.hasOutstandingRow &&
      deliveryTabRes.hasSettledRow &&
      gpOutRes.hasBillTotalDetails &&
      gpOutRes.hasDiscount &&
      gpOutRes.hasGst &&
      gpOutRes.hasPaidHistory &&
      gpOutRes.hasOutstandingDetails &&
      gpSetRes.hasBillTotalDetails &&
      gpSetRes.hasDiscount &&
      gpSetRes.hasGst &&
      gpSetRes.hasPaidHistory &&
      gpSetRes.noOutstandingShown;

    console.log('FINAL E2E ASSERTION RESULT:', allOk ? 'ALL PASSED' : 'SOME FAILED');
    ws.close();
  } catch (err) {
    console.error('Verification error:', err);
  } finally {
    chromeProc.kill();
    process.exit(0);
  }
})();
