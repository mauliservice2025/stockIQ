/* ==========================================================================
   ENTERPRISE ISCM - ADVANCE PAYMENT APPLICABILITY WORKFLOW MODULE
   Application: Two-Wheeler Garage / Service Center Management System
   Features:
     - Collect Advance from Job Card List (multiple receipts per JC/Vehicle)
     - Blocked once Bill is created/settled or Vehicle delivered
     - Auto-retrieve & select available advance receipts in Final Bill Settlement
       (Scenario 1: Advance > Bill -> Refund or Keep on Vehicle)
       (Scenario 2: Multiple Receipts > Bill -> Select receipts, Refund/Keep)
       (Scenario 3: Advance < Bill -> Auto-consume + collect remaining)
     - Immediate Advance Refund & Complete Transaction History / Audit Trail
   ========================================================================== */

window.AdvancePaymentModule = {
  settlementState: null, // Holds active payment modal advance selection

  isEnabled(facilityId) {
    if (window.WorkflowManagementModule && typeof window.WorkflowManagementModule.isAdvanceWorkflowEnabled === 'function') {
      return window.WorkflowManagementModule.isAdvanceWorkflowEnabled(facilityId);
    }
    return true;
  },

  isJobCardBlocked(jc, linkedFinal) {
    if (!jc) return true;
    const status = String(jc.status || '').toUpperCase();
    if (['BILLED', 'DELIVERED', 'CLOSED', 'CANCELLED'].includes(status)) return true;
    if (String(jc.payment_status || '').toUpperCase() === 'PAID') return true;
    if (String(jc.bill_status || '').toUpperCase() === 'COMPLETED') return true;
    if (linkedFinal && linkedFinal.status !== 'CANCELLED') return true;
    return false;
  },

  getCurrentUserName() {
    return (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Cashier';
  },

  async fetchVehicleAdvances(vehicleRegNo) {
    const reg = (vehicleRegNo || '').trim();
    if (!reg) return { total_available: 0, receipts: [], adjustments: [], refunds: [] };
    try {
      const res = await fetch(`/api/advances/vehicle/${encodeURIComponent(reg)}`);
      if (res.ok) return await res.json();
    } catch (err) {
      console.warn('[AdvancePayment] Fetch vehicle advances error:', err.message);
    }
    return { total_available: 0, receipts: [], adjustments: [], refunds: [] };
  },

  async openCollectModal(jcId) {
    const jc = window.DB && typeof window.DB.getById === 'function' ? window.DB.getById('jobCards', jcId) : null;
    if (!jc) {
      if (window.State && window.State.showToast) window.State.showToast('Job Card not found.', 'danger');
      return;
    }
    const facId = jc.branch_id || jc.facility_id || jc.plant_id || '';
    if (!this.isEnabled(facId)) {
      if (window.State && window.State.showToast) window.State.showToast('Advance Payment Applicability Workflow is currently disabled.', 'warning');
      return;
    }

    const allFinalBills = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('finalBills') || []) : [];
    const linkedFinal = allFinalBills.find(b =>
      b && b.status !== 'CANCELLED' && (
        (b.job_card_id && (b.job_card_id === jc.id || b.job_card_id === jc.job_card_no)) ||
        (b.job_card_no && (b.job_card_no === jc.job_card_no || b.job_card_no === jc.id))
      )
    );
    if (this.isJobCardBlocked(jc, linkedFinal)) {
      if (window.State && window.State.showToast) {
        window.State.showToast('Advance collection is blocked because the bill is already created/settled or the vehicle is delivered.', 'warning');
      }
      return;
    }

    const existing = await this.fetchVehicleAdvances(jc.vehicle_reg_no);
    const activeReceipts = (existing.receipts || []).filter(r => Number(r.available_balance || 0) > 0);

    const prevListHtml = activeReceipts.length > 0 ? `
      <div style="background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.28); border-radius:8px; padding:10px 12px; font-size:12px;">
        <div style="display:flex; justify-content:space-between; font-weight:700; color:#10b981; margin-bottom:6px;">
          <span>Existing Available Advances (${jc.vehicle_reg_no})</span>
          <span class="cell-mono">₹${Number(existing.total_available || 0).toFixed(2)}</span>
        </div>
        ${activeReceipts.map(r => `
          <div style="display:flex; justify-content:space-between; padding:3px 0; border-top:1px dashed rgba(255,255,255,0.08); color:var(--text-secondary);">
            <span class="cell-mono">${r.receipt_no} (${r.payment_mode})</span>
            <span class="cell-mono">Avail: ₹${Number(r.available_balance).toFixed(2)} / ₹${Number(r.total_amount).toFixed(2)}</span>
          </div>
        `).join('')}
      </div>
    ` : '';

    const contentHtml = `
      <form onsubmit="event.preventDefault(); window.AdvancePaymentModule.submitCollectAdvance('${jc.id}');" style="display:flex; flex-direction:column; gap:12px;">
        <div style="background:rgba(255,255,255,0.03); padding:10px 12px; border-radius:8px; border:1px solid var(--border-subtle); display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:12.5px;">
          <div><span style="color:var(--text-muted);">Job Card:</span> <strong class="cell-mono">${jc.job_card_no}</strong></div>
          <div><span style="color:var(--text-muted);">Vehicle No:</span> <strong class="cell-mono" style="color:var(--accent-300);">${jc.vehicle_reg_no}</strong></div>
          <div><span style="color:var(--text-muted);">Customer:</span> <strong>${jc.customer_name || 'Customer'}</strong></div>
          <div><span style="color:var(--text-muted);">Mobile:</span> <span class="cell-mono">${jc.customer_mobile || '—'}</span></div>
        </div>

        ${prevListHtml}

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Advance Amount (₹) <span style="color:var(--color-danger)">*</span></label>
            <input type="number" id="adv-collect-amount" class="form-control cell-mono" min="1" max="100000" step="0.01" placeholder="e.g. 1000" required autofocus />
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Payment Mode <span style="color:var(--color-danger)">*</span></label>
            <select id="adv-collect-mode" class="form-control" required>
              <option value="UPI">UPI (GPay / PhonePe / QR)</option>
              <option value="Cash">Cash Counter</option>
              <option value="Card">Credit / Debit Card</option>
              <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
            </select>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Payment Reference / UTR</label>
            <input type="text" id="adv-collect-ref" class="form-control cell-mono" placeholder="Optional Ref / Txn ID" />
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Purpose</label>
            <select id="adv-collect-purpose" class="form-control">
              <option value="GENERAL_SERVICE">General Service Advance</option>
              <option value="SPECIAL_ORDER_PARTS">Special Order Parts</option>
              <option value="ENGINE_OVERHAUL">Major Repair / Overhaul</option>
            </select>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
          <button type="button" class="btn btn-link btn-sm" onclick="window.AdvancePaymentModule.openLedgerModal('${jc.vehicle_reg_no}', '${jc.job_card_no}')">📜 View Advance History</button>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary" style="font-weight:700;">Collect &amp; Generate Receipt</button>
          </div>
        </div>
      </form>
    `;

    window.State.showModal({ title: `Collect Advance — ${jc.job_card_no}`, contentHtml, maxWidth: '560px' });
  },

  async submitCollectAdvance(jcId) {
    const jc = window.DB && typeof window.DB.getById === 'function' ? window.DB.getById('jobCards', jcId) : null;
    if (!jc) return;

    const amount = Number(document.getElementById('adv-collect-amount')?.value || 0);
    const mode = document.getElementById('adv-collect-mode')?.value || 'UPI';
    const ref = (document.getElementById('adv-collect-ref')?.value || '').trim();
    const purpose = document.getElementById('adv-collect-purpose')?.value || 'GENERAL_SERVICE';

    if (amount <= 0) {
      if (window.State && window.State.showToast) window.State.showToast('Please enter a valid advance amount (> 0).', 'warning');
      return;
    }

    const payload = {
      plant_id: jc.branch_id || jc.facility_id || jc.plant_id || 'PLANT-01',
      customer_id: jc.customer_id || null,
      customer_cin: jc.cin_number || jc.cin || jc.customer_cin || `CIN-${jc.vehicle_reg_no}`,
      customer_name: jc.customer_name || 'Customer',
      customer_mobile: jc.customer_mobile || '',
      vehicle_reg_no: jc.vehicle_reg_no || '',
      vehicle_model: jc.vehicle_model || '',
      job_card_id: jc.id,
      job_card_no: jc.job_card_no,
      total_amount: amount,
      payment_mode: mode,
      payment_ref: ref,
      purpose_tag: purpose,
      collected_by: this.getCurrentUserName()
    };

    try {
      const res = await fetch('/api/advances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.State && window.State.showToast) window.State.showToast(data.error || 'Failed to collect advance.', 'danger');
        return;
      }

      window.State.closeModal();
      if (window.State && window.State.showToast) {
        window.State.showToast(`Advance Receipt ${data.receipt_no} generated for ₹${Number(data.total_amount).toFixed(2)}.`, 'success');
      }
      this.showAdvanceReceiptModal(data);
      if (window.BillingModule && typeof window.BillingModule.refresh === 'function') {
        window.BillingModule.refresh();
      }
    } catch (err) {
      if (window.State && window.State.showToast) window.State.showToast('Error collecting advance: ' + err.message, 'danger');
    }
  },

  showAdvanceReceiptModal(rec) {
    const contentHtml = `
      <div id="printable-adv-receipt" style="padding:14px; border:1px solid var(--border-subtle); border-radius:8px; background:rgba(255,255,255,0.02); font-size:13px;">
        <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border-subtle); padding-bottom:8px; margin-bottom:10px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:var(--primary-300);">ADVANCE PAYMENT RECEIPT</div>
            <div class="cell-mono" style="font-size:12px; color:var(--text-secondary);">${rec.receipt_no}</div>
          </div>
          <div style="text-align:right; font-size:11.5px; color:var(--text-muted);">
            <div>Date: ${window.formatDate ? window.formatDate(rec.collected_at) : (rec.collected_at || '').slice(0, 10)}</div>
            <div>Status: <strong style="color:#10b981;">${rec.status}</strong></div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px 12px; margin-bottom:10px;">
          <div><span style="color:var(--text-muted);">Customer:</span> <strong>${rec.customer_name}</strong></div>
          <div><span style="color:var(--text-muted);">Vehicle No:</span> <strong class="cell-mono">${rec.vehicle_reg_no}</strong></div>
          <div><span style="color:var(--text-muted);">Job Card:</span> <strong class="cell-mono">${rec.job_card_no || '—'}</strong></div>
          <div><span style="color:var(--text-muted);">Payment Mode:</span> <strong>${rec.payment_mode}</strong> ${rec.payment_ref ? `(${rec.payment_ref})` : ''}</div>
          <div><span style="color:var(--text-muted);">Collected By:</span> ${rec.collected_by}</div>
          <div><span style="color:var(--text-muted);">Available Balance:</span> <strong class="cell-mono" style="color:#10b981;">₹${Number(rec.available_balance).toFixed(2)}</strong></div>
        </div>
        <div style="padding:10px; border-radius:6px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); display:flex; justify-content:space-between; align-items:center;">
          <span style="font-weight:700;">Advance Amount Received</span>
          <span class="cell-mono" style="font-size:18px; font-weight:800; color:#10b981;">₹${Number(rec.total_amount).toFixed(2)}</span>
        </div>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
        <button type="button" class="btn btn-secondary" onclick="window.print()">🖨️ Print Receipt</button>
        <button type="button" class="btn btn-primary" onclick="window.State.closeModal()">Done</button>
      </div>
    `;
    window.State.showModal({ title: `Advance Receipt — ${rec.receipt_no}`, contentHtml, maxWidth: '520px' });
  },

  async openLedgerModal(vehicleRegNo, jobCardNo) {
    const data = await this.fetchVehicleAdvances(vehicleRegNo);
    const receipts = data.receipts || [];
    const adjustments = data.adjustments || [];
    const refunds = data.refunds || [];

    const receiptsHtml = receipts.length === 0
      ? '<div style="color:var(--text-muted); font-size:12px; padding:8px 0;">No advance receipts recorded for this vehicle.</div>'
      : receipts.map(r => {
          const avail = Number(r.available_balance || 0);
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 10px; border-radius:6px; background:rgba(255,255,255,0.03); border:1px solid var(--border-subtle); margin-bottom:6px; font-size:12px;">
              <div>
                <div class="cell-mono" style="font-weight:700; color:var(--primary-300);">${r.receipt_no} <span style="font-weight:400; color:var(--text-muted);">(${r.job_card_no || 'Vehicle'})</span></div>
                <div style="color:var(--text-secondary);">Collected: ₹${Number(r.total_amount).toFixed(2)} via ${r.payment_mode} &bull; Adjusted: ₹${Number(r.adjusted_amount || 0).toFixed(2)} &bull; Refunded: ₹${Number(r.refunded_amount || 0).toFixed(2)}</div>
              </div>
              <div style="text-align:right; display:flex; align-items:center; gap:8px;">
                <div>
                  <div style="font-size:10.5px; color:var(--text-muted);">Available</div>
                  <div class="cell-mono" style="font-weight:800; color:${avail > 0 ? '#10b981' : 'var(--text-muted)'};">₹${avail.toFixed(2)}</div>
                </div>
                ${avail > 0 ? `<button type="button" class="btn btn-sm btn-secondary" onclick="window.AdvancePaymentModule.openRefundModal('${r.id}', '${vehicleRegNo}', '${jobCardNo || ''}')">💸 Refund</button>` : ''}
              </div>
            </div>
          `;
        }).join('');

    const adjHtml = adjustments.length === 0 ? '' : `
      <div style="margin-top:12px;">
        <div style="font-size:12px; font-weight:700; color:var(--text-secondary); margin-bottom:6px;">Bill Adjustments</div>
        ${adjustments.map(a => `
          <div style="display:flex; justify-content:space-between; padding:5px 8px; border-bottom:1px dashed var(--border-subtle); font-size:12px;">
            <span><strong class="cell-mono">${a.adjustment_voucher_no}</strong> &rarr; Invoice <strong>${a.invoice_no}</strong> (${a.receipt_no})</span>
            <span class="cell-mono" style="color:#f59e0b;">-₹${Number(a.adjusted_amount).toFixed(2)}</span>
          </div>
        `).join('')}
      </div>
    `;

    const refHtml = refunds.length === 0 ? '' : `
      <div style="margin-top:12px;">
        <div style="font-size:12px; font-weight:700; color:var(--text-secondary); margin-bottom:6px;">Refund Transactions</div>
        ${refunds.map(rf => `
          <div style="display:flex; justify-content:space-between; padding:5px 8px; border-bottom:1px dashed var(--border-subtle); font-size:12px;">
            <span><strong class="cell-mono">${rf.refund_voucher_no}</strong> (${rf.refund_mode}) &bull; ${rf.reason}</span>
            <span class="cell-mono" style="color:#ef4444;">-₹${Number(rf.refund_amount).toFixed(2)}</span>
          </div>
        `).join('')}
      </div>
    `;

    const contentHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:8px; background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.25); margin-bottom:12px;">
        <div>
          <div style="font-size:11.5px; color:var(--text-muted);">Vehicle Number</div>
          <div class="cell-mono" style="font-size:15px; font-weight:800;">${vehicleRegNo}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:11.5px; color:var(--text-muted);">Total Available Advance</div>
          <div class="cell-mono" style="font-size:18px; font-weight:800; color:#10b981;">₹${Number(data.total_available || 0).toFixed(2)}</div>
        </div>
      </div>
      <div style="font-size:12px; font-weight:700; color:var(--text-secondary); margin-bottom:6px;">Advance Collection Receipts</div>
      ${receiptsHtml}
      ${adjHtml}
      ${refHtml}
      <div style="display:flex; justify-content:flex-end; margin-top:14px;">
        <button type="button" class="btn btn-primary" onclick="window.State.closeModal()">Close</button>
      </div>
    `;

    window.State.showModal({ title: `Advance History & Refunds — ${vehicleRegNo}`, contentHtml, maxWidth: '640px' });
  },

  async openRefundModal(receiptId, vehicleRegNo, jobCardNo) {
    const data = await this.fetchVehicleAdvances(vehicleRegNo);
    const rec = (data.receipts || []).find(r => r.id === receiptId);
    if (!rec) return;
    const avail = Number(rec.available_balance || 0);

    const contentHtml = `
      <form onsubmit="event.preventDefault(); window.AdvancePaymentModule.submitRefund('${rec.id}', '${vehicleRegNo}', '${jobCardNo || ''}');" style="display:flex; flex-direction:column; gap:12px;">
        <div style="padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--border-subtle); font-size:12.5px;">
          <div>Receipt: <strong class="cell-mono">${rec.receipt_no}</strong> &bull; Vehicle: <strong class="cell-mono">${rec.vehicle_reg_no}</strong></div>
          <div style="margin-top:4px;">Available Refundable Balance: <strong class="cell-mono" style="color:#10b981;">₹${avail.toFixed(2)}</strong></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Refund Amount (₹) *</label>
            <input type="number" id="adv-refund-amount" class="form-control cell-mono" value="${avail}" min="0.01" max="${avail}" step="0.01" required />
          </div>
          <div class="form-group">
            <label class="form-label" style="font-size:12px; font-weight:600;">Refund Mode *</label>
            <select id="adv-refund-mode" class="form-control" required>
              <option value="Cash">Cash Counter</option>
              <option value="UPI">UPI</option>
              <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
              <option value="Card">Card Reversal</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" style="font-size:12px; font-weight:600;">Refund Reason *</label>
          <input type="text" id="adv-refund-reason" class="form-control" value="Customer advance refund" required />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-secondary" onclick="window.AdvancePaymentModule.openLedgerModal('${vehicleRegNo}', '${jobCardNo || ''}')">Back</button>
          <button type="submit" class="btn btn-primary" style="font-weight:700;">Process Refund &amp; Generate Receipt</button>
        </div>
      </form>
    `;
    window.State.showModal({ title: `Refund Advance — ${rec.receipt_no}`, contentHtml, maxWidth: '500px' });
  },

  async submitRefund(receiptId, vehicleRegNo, jobCardNo) {
    const amount = Number(document.getElementById('adv-refund-amount')?.value || 0);
    const mode = document.getElementById('adv-refund-mode')?.value || 'Cash';
    const reason = (document.getElementById('adv-refund-reason')?.value || 'Customer advance refund').trim();

    try {
      const res = await fetch(`/api/advances/${encodeURIComponent(receiptId)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refund_amount: amount,
          refund_mode: mode,
          reason,
          processed_by: this.getCurrentUserName()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.State && window.State.showToast) window.State.showToast(data.error || 'Refund failed.', 'danger');
        return;
      }
      if (window.State && window.State.showToast) {
        window.State.showToast(`Refund Receipt ${data.refund_voucher_no} processed for ₹${Number(data.refund_amount).toFixed(2)}.`, 'success');
      }
      await this.openLedgerModal(vehicleRegNo, jobCardNo);
    } catch (err) {
      if (window.State && window.State.showToast) window.State.showToast('Refund error: ' + err.message, 'danger');
    }
  },

  async injectPaymentModalAdvancePanel(inv, balance) {
    this.settlementState = null;
    const container = document.getElementById('adv-settlement-panel');
    if (!container || !inv || !inv.vehicle_reg_no) return;

    const facId = inv.branch_id || inv.facility_id || inv.plant_id || '';
    if (!this.isEnabled(facId)) {
      container.innerHTML = '';
      return;
    }

    const data = await this.fetchVehicleAdvances(inv.vehicle_reg_no);
    const availReceipts = (data.receipts || []).filter(r =>
      ['ACTIVE', 'PARTIALLY_ADJUSTED', 'PARTIALLY_REFUNDED'].includes(r.status) && Number(r.available_balance || 0) > 0
    );
    if (availReceipts.length === 0) {
      container.innerHTML = '';
      return;
    }

    this.settlementState = {
      invId: inv.id,
      balance: Number(balance || 0),
      receipts: availReceipts,
      selectedIds: availReceipts.map(r => r.id),
      excessAction: 'KEEP' // 'KEEP' | 'REFUND'
    };

    this.renderSettlementPanel();
  },

  toggleSettlementReceipt(receiptId) {
    if (!this.settlementState) return;
    const idx = this.settlementState.selectedIds.indexOf(receiptId);
    if (idx >= 0) this.settlementState.selectedIds.splice(idx, 1);
    else this.settlementState.selectedIds.push(receiptId);
    this.renderSettlementPanel();
  },

  setExcessAction(action) {
    if (!this.settlementState) return;
    this.settlementState.excessAction = action;
    this.renderSettlementPanel();
  },

  renderSettlementPanel() {
    const container = document.getElementById('adv-settlement-panel');
    if (!container || !this.settlementState) return;

    const st = this.settlementState;
    const selectedReceipts = st.receipts.filter(r => st.selectedIds.includes(r.id));
    const totalSelectedAvail = selectedReceipts.reduce((s, r) => s + Number(r.available_balance || 0), 0);
    const billBalance = st.balance;
    const advanceToConsume = Math.min(totalSelectedAvail, billBalance);
    const remainingAdvance = Math.max(0, Number((totalSelectedAvail - billBalance).toFixed(2)));
    const remainingPayable = Math.max(0, Number((billBalance - totalSelectedAvail).toFixed(2)));

    // Sync #pay-amount input in BillingModule payment modal
    const payAmtEl = document.getElementById('pay-amount');
    if (payAmtEl) {
      payAmtEl.value = remainingPayable;
      payAmtEl.min = remainingPayable === 0 ? '0' : '0.01';
    }

    const receiptsRows = st.receipts.map(r => {
      const checked = st.selectedIds.includes(r.id);
      return `
        <label style="display:flex; justify-content:space-between; align-items:center; padding:5px 8px; border-radius:6px; background:rgba(255,255,255,0.03); margin-bottom:4px; cursor:pointer; font-size:12px;">
          <span style="display:flex; align-items:center; gap:8px;">
            <input type="checkbox" ${checked ? 'checked' : ''} onchange="window.AdvancePaymentModule.toggleSettlementReceipt('${r.id}')" />
            <span class="cell-mono" style="font-weight:700; color:var(--primary-300);">${r.receipt_no}</span>
            <span style="color:var(--text-muted);">(${r.payment_mode})</span>
          </span>
          <span class="cell-mono" style="font-weight:700; color:#10b981;">₹${Number(r.available_balance).toFixed(2)}</span>
        </label>
      `;
    }).join('');

    let outcomeHtml = '';
    if (totalSelectedAvail > 0 && remainingAdvance > 0) {
      outcomeHtml = `
        <div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.3); font-size:12px;">
          <div style="display:flex; justify-content:space-between; font-weight:700; color:#fbbf24; margin-bottom:6px;">
            <span>Remaining Advance After Bill Adjustment:</span>
            <span class="cell-mono">₹${remainingAdvance.toFixed(2)}</span>
          </div>
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer; margin-bottom:4px;">
            <input type="radio" name="adv-excess-action" value="KEEP" ${st.excessAction === 'KEEP' ? 'checked' : ''} onchange="window.AdvancePaymentModule.setExcessAction('KEEP')" />
            <span>Keep ₹${remainingAdvance.toFixed(2)} as Advance against Vehicle</span>
          </label>
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
            <input type="radio" name="adv-excess-action" value="REFUND" ${st.excessAction === 'REFUND' ? 'checked' : ''} onchange="window.AdvancePaymentModule.setExcessAction('REFUND')" />
            <span>Refund ₹${remainingAdvance.toFixed(2)} to Customer now</span>
          </label>
          ${st.excessAction === 'REFUND' ? `
            <div style="margin-top:6px; display:flex; align-items:center; gap:8px;">
              <span style="color:var(--text-secondary);">Refund Mode:</span>
              <select id="adv-settlement-refund-mode" class="form-control form-control-sm" style="width:auto;">
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Card">Card Reversal</option>
              </select>
            </div>
          ` : ''}
        </div>
      `;
    } else if (totalSelectedAvail > 0 && remainingPayable > 0) {
      outcomeHtml = `
        <div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:rgba(59,130,246,0.1); border:1px solid rgba(59,130,246,0.3); font-size:12px; display:flex; justify-content:space-between;">
          <span>Advance Consumed: <strong class="cell-mono">₹${advanceToConsume.toFixed(2)}</strong></span>
          <span>Remaining Payable: <strong class="cell-mono" style="color:#60a5fa;">₹${remainingPayable.toFixed(2)}</strong></span>
        </div>
      `;
    }

    container.innerHTML = `
      <div style="background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.28); border-radius:8px; padding:10px 12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-size:12.5px;">
          <strong style="color:#10b981;">💰 Available Advance Receipts (Select to Adjust)</strong>
          <span class="cell-mono" style="font-weight:700;">Consume: ₹${advanceToConsume.toFixed(2)}</span>
        </div>
        ${receiptsRows}
        ${outcomeHtml}
      </div>
    `;
  },

  async processSettlementAdvanceIfSelected(inv) {
    const st = this.settlementState;
    if (!st || !inv || st.selectedIds.length === 0) return { adjusted: 0, remainingPayable: null };

    const selectedReceipts = st.receipts.filter(r => st.selectedIds.includes(r.id));
    const totalSelectedAvail = selectedReceipts.reduce((s, r) => s + Number(r.available_balance || 0), 0);
    const amountToAdjust = Math.min(totalSelectedAvail, st.balance);
    if (amountToAdjust <= 0) return { adjusted: 0, remainingPayable: st.balance };

    const res = await fetch('/api/advances/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_cin: inv.customer_cin || inv.cin_number || inv.cin || `CIN-${inv.vehicle_reg_no}`,
        vehicle_reg_no: inv.vehicle_reg_no,
        selected_receipt_ids: st.selectedIds,
        invoice_id: inv.id,
        invoice_no: inv.invoice_no || inv.bill_no || inv.id,
        job_card_no: inv.job_card_no || '',
        amount_to_adjust: amountToAdjust,
        adjusted_by: this.getCurrentUserName()
      })
    });
    const adjData = await res.json();
    if (!res.ok) {
      throw new Error(adjData.error || 'Failed to adjust advance.');
    }

    inv.advance_adjusted = Number(((inv.advance_adjusted || 0) + amountToAdjust).toFixed(2));

    // If excess advance and user selected REFUND, process immediate refund on receipts with remaining balance
    const remainingAdvance = Math.max(0, Number((totalSelectedAvail - st.balance).toFixed(2)));
    if (remainingAdvance > 0 && st.excessAction === 'REFUND') {
      const refundMode = document.getElementById('adv-settlement-refund-mode')?.value || 'Cash';
      const fresh = await this.fetchVehicleAdvances(inv.vehicle_reg_no);
      for (const adj of (adjData.adjustments || [])) {
        if (Number(adj.remaining_on_receipt || 0) > 0) {
          const matchRec = (fresh.receipts || []).find(r => r.receipt_no === adj.receipt_no);
          if (matchRec && Number(matchRec.available_balance || 0) > 0) {
            await fetch(`/api/advances/${encodeURIComponent(matchRec.id)}/refund`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                refund_amount: Number(matchRec.available_balance),
                refund_mode: refundMode,
                reason: `Excess advance refund on ${inv.invoice_no || inv.bill_no}`,
                processed_by: this.getCurrentUserName()
              })
            });
          }
        }
      }
    }

    this.settlementState = null;
    return {
      adjusted: amountToAdjust,
      remainingPayable: Math.max(0, Number((st.balance - amountToAdjust).toFixed(2)))
    };
  }
};
