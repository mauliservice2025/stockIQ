/* ==========================================================================
   ENTERPRISE ISCM - OUTSTANDING BILLS & PAYMENT RECOVERY MODULE
   Covers: Credit Policy, Tiered Overdue Blocking, Aging Buckets,
           Immutable Receipts, Promise-to-Pay, Cash Closing & Write-Offs
   Integrated with live Final Bills, Payment Receipts & Handover Approvals
   ========================================================================== */

window.RecoveryModule = {
  activeTab: 'AGING', // AGING | PROMISES | RECEIPTS | CASH_CLOSING
  facilityFilter: 'ALL',
  data: null,

  getBranchList() {
    const plants = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('plants') || []) : [];
    if (plants.length > 0) {
      return plants.map(p => ({ id: p.id, name: p.name || p.code || p.id, code: p.code || p.id }));
    }
    return [
      { id: 'PLANT-01', name: 'Mauli Service Center - I', code: 'MSC-01' },
      { id: 'PLANT-02', name: 'Mauli Service Center - II', code: 'MSC-02' }
    ];
  },

  getBranchLabel(branchId) {
    if (!branchId) return 'Mauli Service Center - I';
    const b = this.getBranchList().find(p => p.id === branchId || p.code === branchId);
    return b ? (b.code || b.name) : branchId;
  },

  classifyOverdue(daysOverdue, cfg) {
    const soft = Number(cfg?.soft_block_after_overdue_days || 30);
    const hard = Number(cfg?.hard_block_after_overdue_days || 60);
    if (daysOverdue <= 0) return { bucket: 'NOT_DUE', tier_label: 'Normal', block_level: 'NONE' };
    if (daysOverdue <= 15) return { bucket: '1-15', tier_label: 'Fresh Credit', block_level: 'NONE' };
    if (daysOverdue <= soft) return { bucket: '16-30', tier_label: 'Follow-up Required', block_level: 'WARN' };
    if (daysOverdue <= hard) return { bucket: '31-60', tier_label: 'Red Warning (Soft Block)', block_level: 'SOFT_BLOCK' };
    return { bucket: '60+', tier_label: 'High-Risk (Hard Block)', block_level: 'HARD_BLOCK' };
  },

  buildWorkflowData(apiData) {
    const cfg = (apiData && apiData.config) || {
      default_credit_period_days: 7,
      default_customer_credit_limit: 2000,
      soft_block_after_overdue_days: 30,
      hard_block_after_overdue_days: 60
    };
    const hasDB = window.DB && typeof window.DB.getAll === 'function';
    const finalBills = hasDB ? (window.DB.getAll('finalBills') || []) : [];
    const receipts = hasDB ? (window.DB.getAll('paymentReceipts') || []) : [];
    const approvals = hasDB ? (window.DB.getAll('handoverApprovals') || []) : [];
    const writeOffs = hasDB ? (window.DB.getAll('writeOffRequests') || []) : [];
    const localPromises = hasDB ? (window.DB.getAll('recoveryPromises') || []) : [];
    const branches = this.getBranchList();
    const creditDays = Number(cfg.default_credit_period_days || 7);
    const todayMs = new Date(new Date().toISOString().split('T')[0]).getTime();

    const invoices = [];
    finalBills.forEach(b => {
      if (!b || b.status === 'CANCELLED') return;
      const branchId = b.branch_id || b.plant_id || 'PLANT-01';
      if (this.facilityFilter !== 'ALL' && branchId !== this.facilityFilter) return;

      const netTotal = Number(b.net_payable !== undefined ? b.net_payable : (b.grand_total || 0)) || 0;
      const billReceipts = receipts.filter(r => r && r.status !== 'CANCELLED' && (r.bill_id === b.id || r.invoice_no === b.invoice_no));
      const rcptSum = billReceipts.reduce((s, r) => {
        const isSynthetic = r.id && String(r.id).startsWith('RCP-SINGLE-');
        const pmt = Number(r.amount_paid || 0);
        const adv = Number(r.advance_adjusted || 0);
        return s + (isSynthetic ? pmt : Number(r.total_settled !== undefined ? r.total_settled : (pmt + adv)));
      }, 0);
      const paidTotal = Math.max(Number(b.amount_paid !== undefined ? b.amount_paid : (b.amount_received || 0)) || 0, rcptSum);
      const isWrittenOff = b.status === 'WRITTEN_OFF' || writeOffs.some(w => w.status === 'APPROVED' && (w.bill_id === b.id || w.invoice_no === b.invoice_no));
      const balanceDue = isWrittenOff ? 0 : Math.max(0, Math.round((netTotal - paidTotal) * 100) / 100);

      // Determine due date from promised date, handover approval, or invoice_date + creditDays
      const linkedAppr = approvals.find(a => a && ((b.invoice_no && a.invoice_no === b.invoice_no) || (b.job_card_no && a.job_card_no === b.job_card_no)));
      const linkedPtp = localPromises.find(p => p && (p.invoice_id === b.id || p.invoice_no === b.invoice_no));
      let dueStr = b.payment_due_date || (linkedPtp && linkedPtp.promised_date) || (linkedAppr && linkedAppr.promised_payment_date) || '';
      if (!dueStr) {
        const baseDate = new Date(b.invoice_date || b.created_at || Date.now());
        baseDate.setDate(baseDate.getDate() + creditDays);
        dueStr = baseDate.toISOString().split('T')[0];
      } else {
        dueStr = String(dueStr).split('T')[0];
      }
      const dueMs = new Date(dueStr).getTime();
      const daysOverdue = isNaN(dueMs) ? 0 : Math.max(0, Math.floor((todayMs - dueMs) / 86400000));
      const cls = this.classifyOverdue(daysOverdue, cfg);

      const paymentStatus = isWrittenOff ? 'WRITTEN_OFF' : (balanceDue <= 0 ? 'PAID' : (paidTotal > 0 ? 'PARTIAL' : 'UNPAID'));

      invoices.push({
        id: b.id,
        source: 'FINAL_BILL',
        invoice_no: b.invoice_no || b.bill_no || b.id,
        branch_id: branchId,
        customer_id: b.customer_cin || b.customer_id || '',
        customer_name: b.customer_name || 'Customer',
        customer_phone: b.customer_mobile || b.mobile || '',
        vehicle_reg_no: b.vehicle_reg_no || '',
        customer_type: b.customer_type || 'RETAIL',
        grand_total: netTotal,
        amount_paid: paidTotal,
        balance_due: balanceDue,
        payment_due_date: dueStr,
        days_overdue: daysOverdue,
        payment_status: paymentStatus,
        is_disputed: !!b.is_disputed,
        dispute_reason: b.dispute_reason || '',
        bucket: cls.bucket,
        tier_label: cls.tier_label,
        block_level: cls.block_level
      });
    });

    // Merge any non-seed backend recovery invoices not already represented
    const existingInvNos = new Set(invoices.map(i => i.invoice_no));
    ((apiData && apiData.invoices) || []).forEach(inv => {
      if (!inv || existingInvNos.has(inv.invoice_no)) return;
      if (this.facilityFilter !== 'ALL' && inv.branch_id !== this.facilityFilter) return;
      invoices.push({ ...inv, source: 'API_RECOVERY' });
    });

    // Map real paymentReceipts
    const payments = [];
    const seenReceiptNos = new Set();
    receipts.forEach(r => {
      if (!r) return;
      const rcptNo = r.receipt_no || r.id;
      seenReceiptNos.add(rcptNo);
      const amt = Number(r.total_settled !== undefined ? r.total_settled : ((Number(r.amount_paid) || 0) + (Number(r.advance_adjusted) || 0))) || 0;
      payments.push({
        id: r.id,
        source: 'PAYMENT_RECEIPT',
        receipt_number: rcptNo,
        invoice_no: r.invoice_no || '',
        branch_id: r.branch_id || r.plant_id || 'PLANT-01',
        payment_mode: r.payment_mode || 'Cash',
        transaction_reference: r.payment_ref || r.reference || '',
        amount: amt,
        received_by: r.collected_by || 'Cashier',
        payment_date: r.created_at || r.payment_date || '',
        status: r.status === 'CANCELLED' ? 'REVERSED' : 'RECEIVED',
        reversal_reason: r.cancellation_reason || r.reversal_reason || ''
      });
    });
    ((apiData && apiData.payments) || []).forEach(p => {
      if (!p || seenReceiptNos.has(p.receipt_number)) return;
      payments.push({ ...p, source: 'API_RECOVERY' });
    });

    // Map Promises-to-Pay from handoverApprovals + local recoveryPromises + backend promises
    const promises = [];
    const seenPromises = new Set();
    approvals.forEach(a => {
      if (!a || !a.promised_payment_date) return;
      const key = `${a.invoice_no || a.job_card_no}_${a.promised_payment_date}`;
      seenPromises.add(key);
      const linkedInv = invoices.find(i => i.invoice_no === a.invoice_no);
      const outcome = (linkedInv && linkedInv.balance_due <= 0) ? 'KEPT' : (new Date(a.promised_payment_date).getTime() < todayMs ? 'BROKEN' : 'PENDING');
      promises.push({
        id: a.id,
        customer_name: a.customer_name || a.customer_id,
        invoice_no: a.invoice_no || a.job_card_no,
        promised_amount: Number(a.balance_due || a.promised_amount || 0),
        promised_date: a.promised_payment_date,
        promised_mode: a.reason_category || 'Promised at Handover',
        outcome
      });
    });
    localPromises.forEach(p => {
      const key = `${p.invoice_no || p.invoice_id}_${p.promised_date}`;
      if (seenPromises.has(key)) return;
      seenPromises.add(key);
      promises.push(p);
    });
    ((apiData && apiData.promises) || []).forEach(p => {
      const key = `${p.invoice_no || p.invoice_id}_${String(p.promised_date || '').slice(0, 10)}`;
      if (seenPromises.has(key)) return;
      promises.push(p);
    });

    // Calculate live KPIs across all non-cancelled final bills (unfiltered for chain KPIs, filtered for list)
    let totalChainOutstanding = 0;
    let openCount = 0;
    let branch1Pending = 0;
    let branch2Pending = 0;
    let overdueOver30 = 0;
    const branch1Id = (branches[0] && branches[0].id) || 'PLANT-01';
    const branch2Id = (branches[1] && branches[1].id) || 'PLANT-02';

    invoices.forEach(inv => {
      const bal = Number(inv.balance_due || 0);
      if (bal > 0 && ['UNPAID', 'PARTIAL'].includes(inv.payment_status)) {
        totalChainOutstanding += bal;
        openCount += 1;
        if (inv.branch_id === branch1Id) branch1Pending += bal;
        else if (inv.branch_id === branch2Id) branch2Pending += bal;
        if (Number(inv.days_overdue || 0) > 30) overdueOver30 += bal;
      }
    });

    const curYm = new Date().toISOString().slice(0, 7);
    const recoveredThisMonth = payments
      .filter(p => p.status === 'RECEIVED' && (!p.payment_date || String(p.payment_date).startsWith(curYm)))
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    return {
      config: cfg,
      kpis: {
        total_chain_outstanding: totalChainOutstanding,
        open_invoices_count: openCount,
        branch1_pending: branch1Pending,
        branch2_pending: branch2Pending,
        recovered_this_month: recoveredThisMonth,
        overdue_over_30: overdueOver30
      },
      invoices,
      payments,
      promises,
      cash_closings: (apiData && apiData.cash_closings) || []
    };
  },

  async fetchDashboard() {
    let apiData = null;
    try {
      const res = await fetch(`/api/recovery/dashboard?facility_id=${encodeURIComponent(this.facilityFilter)}`);
      if (res.ok) apiData = await res.json();
    } catch (e) {
      console.warn('[RecoveryModule] fetchDashboard error:', e);
    }
    this.data = this.buildWorkflowData(apiData);
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    await this.fetchDashboard();
    const d = this.data || { kpis: {}, invoices: [], payments: [], promises: [], cash_closings: [], config: {} };
    const k = d.kpis || {};
    const branches = this.getBranchList();
    const b1Name = (branches[0] && (branches[0].code || branches[0].name)) || 'Branch 1';
    const b2Name = (branches[1] && (branches[1].code || branches[1].name)) || 'Branch 2';

    const blockBadge = (lvl, lbl) => {
      const cls = lvl === 'HARD_BLOCK' ? 'badge-danger' : (lvl === 'SOFT_BLOCK' ? 'badge-warning' : (lvl === 'WARN' ? 'badge-info' : 'badge-success'));
      return `<span class="badge ${cls}" style="font-size:9.5px; font-weight:700;">${lbl || lvl}</span>`;
    };

    const tabBtn = (id, label) => {
      const act = this.activeTab === id;
      return `<button type="button" class="btn btn-sm ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.RecoveryModule.activeTab='${id}'; window.RecoveryModule.render();">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding:14px 18px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
              <span>💰 Outstanding Bills &amp; Payment Recovery</span>
              <span class="badge badge-info" style="font-size:10px;">Tiered Credit Control &amp; Anti-Theft</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Soft Block &gt; ${d.config?.soft_block_after_overdue_days || 30}d &bull; Hard Block &gt; ${d.config?.hard_block_after_overdue_days || 60}d &bull; Default Limit ₹${Number(d.config?.default_customer_credit_limit || 2000).toLocaleString('en-IN')}
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.RecoveryModule.showIntakeCheckModal()">🔍 Intake Credit Check</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.RecoveryModule.showCashClosingModal()">💵 Daily Cash Closing</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.RecoveryModule.showConfigModal()">⚙️ Credit Policy</button>
          </div>
        </div>

        <!-- Executive Cards -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #ef4444;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Total Chain Outstanding</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#ef4444;">₹${Number(k.total_chain_outstanding || 0).toLocaleString('en-IN')}</div>
            <div style="font-size:10px; color:var(--text-muted);">${k.open_invoices_count || 0} unsettled invoices</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">${b1Name} Pending Due</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#60a5fa;">₹${Number(k.branch1_pending || 0).toLocaleString('en-IN')}</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #8b5cf6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">${b2Name} Pending Due</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#a78bfa;">₹${Number(k.branch2_pending || 0).toLocaleString('en-IN')}</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #10b981;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Recovered This Month</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#10b981;">₹${Number(k.recovered_this_month || 0).toLocaleString('en-IN')}</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Overdue &gt; 30 Days</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#f59e0b;">₹${Number(k.overdue_over_30 || 0).toLocaleString('en-IN')}</div>
          </div>
        </div>

        <!-- Tabs & Branch Filter -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${tabBtn('AGING', `📊 Aging Report (${(d.invoices || []).length})`)}
            ${tabBtn('PROMISES', `📅 Promises-to-Pay (${(d.promises || []).length})`)}
            ${tabBtn('RECEIPTS', `🧾 Receipts & Reversals (${(d.payments || []).length})`)}
            ${tabBtn('CASH_CLOSING', `💵 Cash Closings (${(d.cash_closings || []).length})`)}
          </div>
          <select class="form-control form-control-sm" style="width:auto; min-width:180px;" onchange="window.RecoveryModule.facilityFilter=this.value; window.RecoveryModule.render();">
            <option value="ALL" ${this.facilityFilter === 'ALL' ? 'selected' : ''}>All Branches</option>
            ${branches.map(b => `<option value="${b.id}" ${this.facilityFilter === b.id ? 'selected' : ''}>${b.name} (${b.code})</option>`).join('')}
          </select>
        </div>

        ${this.activeTab === 'AGING' ? this.renderAgingTab(d.invoices || [], blockBadge) : ''}
        ${this.activeTab === 'PROMISES' ? this.renderPromisesTab(d.promises || []) : ''}
        ${this.activeTab === 'RECEIPTS' ? this.renderReceiptsTab(d.payments || []) : ''}
        ${this.activeTab === 'CASH_CLOSING' ? this.renderCashClosingTab(d.cash_closings || []) : ''}
      </div>
    `;
  },

  renderAgingTab(invoices, blockBadge) {
    const fmt = (n) => n > 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '—';
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr>
              <th>Invoice &amp; Customer</th>
              <th>Branch</th>
              <th class="text-right">Billed</th>
              <th class="text-right">Paid</th>
              <th class="text-right">Balance</th>
              <th class="text-right">Not Due</th>
              <th class="text-right">1–15d</th>
              <th class="text-right">16–30d</th>
              <th class="text-right">31–60d</th>
              <th class="text-right">&gt;60d (Risk)</th>
              <th>Control Tier</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${invoices.length === 0 ? '<tr><td colspan="12" style="text-align:center; padding:28px; color:var(--text-muted);">No final bills or outstanding balances found in workflow yet.</td></tr>' : invoices.map(inv => {
              const bal = Number(inv.balance_due || 0);
              const b = inv.bucket;
              return `
                <tr>
                  <td>
                    <strong class="cell-mono" style="color:var(--primary-300);">${inv.invoice_no}</strong>
                    ${inv.is_disputed ? '<span class="badge badge-warning" style="font-size:9px; margin-left:4px;">DISPUTED</span>' : ''}
                    <div style="font-weight:600; font-size:12px;">${inv.customer_name} <span class="badge badge-subtle" style="font-size:9px;">${inv.customer_type || 'RETAIL'}</span></div>
                    <div style="font-size:10px; color:var(--text-muted);">${inv.customer_phone || ''} ${inv.vehicle_reg_no ? `&bull; ${inv.vehicle_reg_no}` : ''}</div>
                  </td>
                  <td style="font-size:11px;">${this.getBranchLabel(inv.branch_id)}</td>
                  <td class="cell-num">₹${Number(inv.grand_total).toLocaleString('en-IN')}</td>
                  <td class="cell-num" style="color:#10b981;">₹${Number(inv.amount_paid).toLocaleString('en-IN')}</td>
                  <td class="cell-num font-bold" style="color:${bal > 0 ? '#ef4444' : '#10b981'};">₹${bal.toLocaleString('en-IN')}</td>
                  <td class="cell-num">${b === 'NOT_DUE' ? fmt(bal) : '—'}</td>
                  <td class="cell-num">${b === '1-15' ? fmt(bal) : '—'}</td>
                  <td class="cell-num" style="color:#f59e0b; font-weight:700;">${b === '16-30' ? fmt(bal) : '—'}</td>
                  <td class="cell-num" style="color:#ef4444; font-weight:700;">${b === '31-60' ? fmt(bal) : '—'}</td>
                  <td class="cell-num" style="color:#dc2626; font-weight:800;">${b === '60+' ? fmt(bal) : '—'}</td>
                  <td>${inv.payment_status === 'PAID' ? '<span class="badge badge-success" style="font-size:9.5px;">PAID</span>' : (inv.payment_status === 'WRITTEN_OFF' ? '<span class="badge badge-secondary" style="font-size:9.5px;">WRITTEN OFF</span>' : blockBadge(inv.block_level, inv.tier_label))}</td>
                  <td class="text-right" style="white-space:nowrap;">
                    ${bal > 0 && ['UNPAID', 'PARTIAL'].includes(inv.payment_status) ? `
                      <button type="button" class="btn btn-primary btn-xs" onclick="window.RecoveryModule.showCollectModal('${inv.id}')">💳 Collect</button>
                      <button type="button" class="btn btn-secondary btn-xs" onclick="window.RecoveryModule.showPromiseModal('${inv.id}')">📅 Promise</button>
                      <button type="button" class="btn btn-secondary btn-xs" onclick="window.RecoveryModule.toggleDispute('${inv.id}', ${!inv.is_disputed})">${inv.is_disputed ? '✓ Resolve' : '⚠️ Dispute'}</button>
                      <button type="button" class="btn btn-secondary btn-xs" style="color:#ef4444;" onclick="window.RecoveryModule.writeOffPrompt('${inv.id}', '${inv.invoice_no}', ${bal})">Write-Off</button>
                    ` : '<span style="font-size:11px; color:var(--text-muted);">Closed</span>'}
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderPromisesTab(promises) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Customer</th><th>Invoice #</th><th class="text-right">Promised Amount</th><th>Promised Date</th><th>Mode / Reason</th><th>Outcome</th></tr></thead>
          <tbody>
            ${promises.length === 0 ? '<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">No promises logged yet.</td></tr>' : promises.map(p => `
              <tr>
                <td><strong>${p.customer_name || p.customer_id}</strong></td>
                <td class="cell-mono">${p.invoice_no || p.invoice_id}</td>
                <td class="cell-num font-bold">₹${Number(p.promised_amount || 0).toLocaleString('en-IN')}</td>
                <td class="cell-mono">${String(p.promised_date || '').slice(0, 10)}</td>
                <td>${p.promised_mode || '—'}</td>
                <td><span class="badge ${p.outcome === 'KEPT' ? 'badge-success' : (p.outcome === 'BROKEN' ? 'badge-danger' : 'badge-warning')}">${p.outcome || 'PENDING'}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderReceiptsTab(payments) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Receipt #</th><th>Invoice #</th><th>Mode</th><th>Txn / Ref</th><th class="text-right">Amount</th><th>Received By</th><th>Status</th><th class="text-right">Action</th></tr></thead>
          <tbody>
            ${payments.length === 0 ? '<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">No payment receipts recorded yet.</td></tr>' : payments.map(p => `
              <tr>
                <td class="cell-mono font-bold" style="color:var(--primary-300);">${p.receipt_number}</td>
                <td class="cell-mono">${p.invoice_no || '—'}</td>
                <td>${p.payment_mode}</td>
                <td class="cell-mono">${p.transaction_reference || '—'}</td>
                <td class="cell-num font-bold">₹${Number(p.amount || 0).toLocaleString('en-IN')}</td>
                <td>${p.received_by || 'Cashier'}</td>
                <td><span class="badge ${p.status === 'RECEIVED' ? 'badge-success' : 'badge-danger'}">${p.status}</span></td>
                <td class="text-right">
                  ${p.status === 'RECEIVED' && p.source === 'API_RECOVERY'
                    ? `<button type="button" class="btn btn-secondary btn-xs" style="color:#ef4444;" onclick="window.RecoveryModule.reverseReceiptPrompt('${p.id}', '${p.receipt_number}')">Reverse</button>`
                    : `<span style="font-size:10px; color:var(--text-muted);">${p.reversal_reason || (p.status === 'RECEIVED' ? 'Verified' : '')}</span>`}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  renderCashClosingTab(closings) {
    return `
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Branch</th><th>Cashier</th><th class="text-right">Expected Cash</th><th class="text-right">Counted Cash</th><th class="text-right">Variance</th><th>Verified By</th></tr></thead>
          <tbody>
            ${closings.length === 0 ? '<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No cash closings recorded yet.</td></tr>' : closings.map(c => `
              <tr>
                <td class="cell-mono">${String(c.closing_date).slice(0, 10)}</td>
                <td>${this.getBranchLabel(c.branch_id)}</td>
                <td>${c.cashier_id}</td>
                <td class="cell-num">₹${Number(c.expected_cash).toLocaleString('en-IN')}</td>
                <td class="cell-num font-bold">₹${Number(c.counted_cash).toLocaleString('en-IN')}</td>
                <td class="cell-num font-bold" style="color:${Math.abs(Number(c.variance || 0)) > 0.01 ? '#ef4444' : '#10b981'};">₹${Number(c.variance || 0).toLocaleString('en-IN')}</td>
                <td>${c.verified_by || 'Manager'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  showCollectModal(invId) {
    const inv = (this.data?.invoices || []).find(i => i.id === invId);
    if (!inv) return;
    window.State.showModal({
      title: `💳 Collect Payment: ${inv.invoice_no}`,
      maxWidth: '500px',
      contentHtml: `
        <form onsubmit="window.RecoveryModule.submitCollect(event, '${inv.id}')">
          <div style="margin-bottom:10px; font-size:12px;">
            <strong>${inv.customer_name}</strong> (${inv.vehicle_reg_no || ''}) &bull; Balance Due: <strong style="color:#ef4444;">₹${Number(inv.balance_due).toFixed(2)}</strong>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Amount (₹) *</label>
              <input type="number" id="rec-pay-amt" class="form-control" value="${inv.balance_due}" max="${inv.balance_due}" min="1" step="0.01" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Payment Mode *</label>
              <select id="rec-pay-mode" class="form-control">
                <option value="UPI">UPI / QR</option>
                <option value="CASH">Cash Counter</option>
                <option value="CARD">Card (POS)</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>
          </div>
          <div style="margin-bottom:12px;">
            <label class="form-label" style="font-size:12px;">Transaction / Reference No <span style="font-size:10px; color:var(--text-muted);">(4–12 digits)</span></label>
            <input type="text" inputmode="numeric" id="rec-pay-ref" class="form-control cell-mono" minlength="4" maxlength="12" pattern="[0-9]{4,12}" placeholder="Enter 4 to 12 digit transaction number" oninput="this.value = this.value.replace(/\\D/g, '').slice(0, 12);" />
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Confirm &amp; Issue Receipt</button>
          </div>
        </form>
      `
    });
  },

  async submitCollect(e, invId) {
    e.preventDefault();
    const amt = Number(document.getElementById('rec-pay-amt').value || 0);
    const mode = document.getElementById('rec-pay-mode').value;
    const ref = document.getElementById('rec-pay-ref').value.trim();
    const collectedBy = window.State?.currentUser?.full_name || window.State?.currentUser?.name || 'Cashier';

    const inv = (this.data?.invoices || []).find(i => i.id === invId);
    if (inv && inv.source === 'FINAL_BILL' && window.DB && typeof window.DB.getById === 'function') {
      const bill = window.DB.getById('finalBills', invId);
      if (!bill) return alert('Bill record not found.');
      if (amt <= 0 || amt > inv.balance_due + 0.01) return alert('Invalid collection amount.');

      const rcptSeq = String((window.DB.getAll('paymentReceipts') || []).length + 1).padStart(6, '0');
      const rcptNo = `RCP/MSC1/${new Date().getFullYear()}/${rcptSeq}`;
      const nowIso = new Date().toISOString();

      window.DB.upsert('paymentReceipts', {
        id: `RCP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        receipt_no: rcptNo,
        bill_id: bill.id,
        invoice_no: bill.invoice_no || bill.bill_no,
        job_card_id: bill.job_card_id,
        job_card_no: bill.job_card_no,
        customer_cin: bill.customer_cin || '',
        customer_name: bill.customer_name || '',
        branch_id: bill.branch_id || bill.plant_id || 'PLANT-01',
        amount_paid: amt,
        total_settled: amt,
        payment_mode: mode,
        payment_ref: ref,
        collected_by: collectedBy,
        payment_date: nowIso.split('T')[0],
        created_at: nowIso,
        status: 'PAID'
      });

      const newPaid = Math.round(((Number(bill.amount_paid || bill.amount_received || 0) + amt)) * 100) / 100;
      const net = Number(bill.net_payable !== undefined ? bill.net_payable : (bill.grand_total || 0));
      const newBal = Math.max(0, Math.round((net - newPaid) * 100) / 100);
      bill.amount_paid = newPaid;
      bill.amount_received = newPaid;
      bill.balance_due = newBal;
      bill.balance_amount = newBal;
      bill.status = newBal <= 0 ? 'PAID' : 'PARTIALLY_PAID';
      bill.payment_mode = mode;
      window.DB.upsert('finalBills', bill);
      window.DB.emitChange('finalBills');
      window.DB.emitChange('paymentReceipts');

      if (typeof window.DB.logAudit === 'function') {
        window.DB.logAudit('RECOVERY_PAYMENT_COLLECT', 'BILLING', bill.id, `Collected ₹${amt.toFixed(2)} (${mode}${ref ? ' • Ref: ' + ref : ''}) against ${bill.invoice_no}. Receipt: ${rcptNo}`, collectedBy, null, bill.customer_cin);
      }

      window.State.closeModal();
      window.State.showToast(`Payment ₹${amt.toFixed(2)} collected (${rcptNo})!`, 'success');
      this.render();
      return;
    }

    const res = await fetch('/api/recovery/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invId, amount: amt, payment_mode: mode, transaction_reference: ref, received_by: collectedBy })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  },

  showPromiseModal(invId) {
    const inv = (this.data?.invoices || []).find(i => i.id === invId);
    if (!inv) return;
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    window.State.showModal({
      title: `📅 Log Promise-to-Pay: ${inv.invoice_no}`,
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="window.RecoveryModule.submitPromise(event, '${inv.id}')">
          <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Promised Amount (₹) *</label>
              <input type="number" id="ptp-amt" class="form-control" value="${inv.balance_due}" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Promised Date *</label>
              <input type="date" id="ptp-date" class="form-control" value="${tomorrow}" required />
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Promise</button>
          </div>
        </form>
      `
    });
  },

  async submitPromise(e, invId) {
    e.preventDefault();
    const promisedAmount = Number(document.getElementById('ptp-amt').value || 0);
    const promisedDate = document.getElementById('ptp-date').value;
    const loggedBy = window.State?.currentUser?.full_name || window.State?.currentUser?.name || 'Advisor';
    const inv = (this.data?.invoices || []).find(i => i.id === invId);

    if (inv && inv.source === 'FINAL_BILL' && window.DB && typeof window.DB.upsert === 'function') {
      window.DB.upsert('recoveryPromises', {
        id: `PTP-${Date.now()}`,
        invoice_id: inv.id,
        invoice_no: inv.invoice_no,
        customer_id: inv.customer_id,
        customer_name: inv.customer_name,
        promised_amount: promisedAmount,
        promised_date: promisedDate,
        promised_mode: 'UPI / Counter',
        logged_by: loggedBy,
        outcome: 'PENDING'
      });
      const bill = window.DB.getById('finalBills', inv.id);
      if (bill) {
        bill.payment_due_date = promisedDate;
        window.DB.upsert('finalBills', bill);
      }
      window.State.closeModal();
      window.State.showToast(`Promise-to-Pay logged for ${inv.invoice_no} (${promisedDate}).`, 'success');
      this.render();
      return;
    }

    const res = await fetch('/api/recovery/promise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invId, promised_amount: promisedAmount, promised_date: promisedDate, logged_by: loggedBy })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  },

  async toggleDispute(invId, flag) {
    const reason = flag ? prompt('Enter dispute reason (pauses automated reminders):') : 'Resolved by owner';
    if (flag && (!reason || !reason.trim())) return;
    const inv = (this.data?.invoices || []).find(i => i.id === invId);
    if (inv && inv.source === 'FINAL_BILL' && window.DB && typeof window.DB.getById === 'function') {
      const bill = window.DB.getById('finalBills', invId);
      if (bill) {
        bill.is_disputed = !!flag;
        bill.dispute_reason = flag ? reason.trim() : '';
        window.DB.upsert('finalBills', bill);
        window.State.showToast(flag ? `Dispute flagged on ${inv.invoice_no}.` : `Dispute resolved on ${inv.invoice_no}.`, 'info');
        this.render();
        return;
      }
    }
    const res = await fetch('/api/recovery/dispute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invId, is_disputed: flag, dispute_reason: reason })
    });
    const d = await res.json();
    window.State.showToast(d.message, 'info');
    this.render();
  },

  async writeOffPrompt(invId, invNo, bal) {
    const reason = prompt(`Owner Write-Off for ${invNo} (₹${bal.toFixed(2)}).\n\nEnter mandatory write-off justification:`);
    if (!reason || !reason.trim()) return;
    const approvedBy = window.State?.currentUser?.full_name || window.State?.currentUser?.name || 'Owner';
    const inv = (this.data?.invoices || []).find(i => i.id === invId);
    if (inv && inv.source === 'FINAL_BILL' && window.DB && typeof window.DB.getById === 'function') {
      const bill = window.DB.getById('finalBills', invId);
      if (bill) {
        bill.status = 'WRITTEN_OFF';
        bill.balance_due = 0;
        bill.balance_amount = 0;
        bill.write_off_reason = reason.trim();
        bill.written_off_by = approvedBy;
        window.DB.upsert('finalBills', bill);
        window.DB.upsert('writeOffRequests', {
          id: `WO-${Date.now()}`,
          bill_id: bill.id,
          invoice_no: invNo,
          customer_name: bill.customer_name,
          customer_cin: bill.customer_cin,
          amount: bal,
          reason: reason.trim(),
          approved_by: approvedBy,
          status: 'APPROVED',
          created_at: new Date().toISOString()
        });
        window.DB.emitChange('finalBills');
        window.State.showToast(`Invoice ${invNo} (₹${bal.toFixed(2)}) written off.`, 'warning');
        this.render();
        return;
      }
    }
    const res = await fetch('/api/recovery/write-off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invId, reason: reason.trim(), approved_by: approvedBy })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.showToast(d.message, 'warning');
    this.render();
  },

  async reverseReceiptPrompt(payId, rcptNo) {
    const reason = prompt(`Reverse Receipt ${rcptNo}.\n\nEnter mandatory reversal reason:`);
    if (!reason || !reason.trim()) return;
    const res = await fetch('/api/recovery/reverse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_id: payId, reason: reason.trim(), requested_by: window.State?.currentUser?.name || 'Cashier', approved_by: 'Branch Manager' })
    });
    const d = await res.json();
    if (!res.ok) return alert(d.error || 'Failed');
    window.State.showToast(d.message, 'info');
    this.render();
  },

  showIntakeCheckModal() {
    window.State.showModal({
      title: '🔍 Intake Credit & Overdue Warning Check',
      maxWidth: '580px',
      contentHtml: `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; gap:8px;">
            <input type="text" id="intake-q" class="form-control" placeholder="Enter Customer Name, Phone, CIN or Vehicle Reg..." onkeydown="if(event.key==='Enter') window.RecoveryModule.runIntakeCheck()" />
            <button type="button" class="btn btn-primary btn-sm" onclick="window.RecoveryModule.runIntakeCheck()">Check</button>
          </div>
          <div id="intake-res-box" style="font-size:12px; color:var(--text-muted);">Search by customer name, phone, CIN or vehicle registration to check chain-wide credit exposure &amp; overdue blocks.</div>
        </div>
      `,
      footerHtml: `<button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>`
    });
  },

  async runIntakeCheck() {
    const q = (document.getElementById('intake-q')?.value || '').trim().toLowerCase();
    const box = document.getElementById('intake-res-box');
    if (!q || !box) return;

    const liveData = this.data || this.buildWorkflowData(null);
    const localMatches = (liveData.invoices || []).filter(inv =>
      Number(inv.balance_due || 0) > 0 &&
      ['UNPAID', 'PARTIAL'].includes(inv.payment_status) &&
      (
        String(inv.customer_phone || '').toLowerCase().includes(q) ||
        String(inv.vehicle_reg_no || '').toLowerCase().includes(q) ||
        String(inv.customer_name || '').toLowerCase().includes(q) ||
        String(inv.customer_id || '').toLowerCase().includes(q)
      )
    );

    if (localMatches.length === 0) {
      box.innerHTML = `<div style="padding:10px; border-radius:6px; background:rgba(16,185,129,0.1); color:#10b981; font-weight:700;">✓ Clear: No unpaid overdue balances found for "${q}".</div>`;
      return;
    }
    const totalOut = localMatches.reduce((s, m) => s + Number(m.balance_due || 0), 0);
    const maxDays = localMatches.reduce((mx, m) => Math.max(mx, Number(m.days_overdue || 0)), 0);
    const tier = this.classifyOverdue(maxDays, liveData.config);
    box.innerHTML = `
      <div style="padding:12px; border-radius:6px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.35); color:#ef4444;">
        <div style="font-weight:800; font-size:13px; margin-bottom:4px;">⚠️ ALERT: Unpaid Balance ₹${totalOut.toLocaleString('en-IN')} (${maxDays} days overdue — ${tier.tier_label})</div>
        <div style="font-size:11.5px; color:var(--text-primary);">
          ${localMatches.map(m => `• Invoice <b>${m.invoice_no}</b> (${m.vehicle_reg_no || m.customer_name}): ₹${Number(m.balance_due).toFixed(2)} due`).join('<br>')}
        </div>
      </div>
    `;
  },

  showCashClosingModal() {
    const branches = this.getBranchList();
    window.State.showModal({
      title: '💵 Daily Cash Drawer Closing',
      maxWidth: '460px',
      contentHtml: `
        <form onsubmit="window.RecoveryModule.submitCashClosing(event)">
          <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Branch</label>
              <select id="cc-branch" class="form-control">
                ${branches.map(b => `<option value="${b.id}">${b.name} (${b.code})</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Counted Physical Drawer Cash (₹) *</label>
              <input type="number" id="cc-counted" class="form-control" value="0" min="0" step="0.01" required />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Notes</label>
              <input type="text" id="cc-notes" class="form-control" placeholder="Evening drawer reconciliation" />
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Submit Cash Closing</button>
          </div>
        </form>
      `
    });
  },

  async submitCashClosing(e) {
    e.preventDefault();
    const res = await fetch('/api/recovery/cash-closing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_id: document.getElementById('cc-branch').value,
        counted_cash: Number(document.getElementById('cc-counted').value || 0),
        notes: document.getElementById('cc-notes').value.trim(),
        cashier_id: window.State?.currentUser?.name || 'Cashier'
      })
    });
    const d = await res.json();
    window.State.closeModal();
    window.State.showToast(d.message, Math.abs(d.variance || 0) > 0.01 ? 'warning' : 'success');
    this.activeTab = 'CASH_CLOSING';
    this.render();
  },

  showConfigModal() {
    const c = this.data?.config || {};
    window.State.showModal({
      title: '⚙️ Credit & Recovery Policy Configuration',
      maxWidth: '500px',
      contentHtml: `
        <form onsubmit="window.RecoveryModule.saveConfig(event)">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:12px;">
            <div>
              <label class="form-label" style="font-size:12px;">Default Credit Limit (₹)</label>
              <input type="number" id="rc-limit" class="form-control" value="${c.default_customer_credit_limit ?? 2000}" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Default Credit Days</label>
              <input type="number" id="rc-days" class="form-control" value="${c.default_credit_period_days ?? 7}" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Soft Block After (Days)</label>
              <input type="number" id="rc-soft" class="form-control" value="${c.soft_block_after_overdue_days ?? 30}" />
            </div>
            <div>
              <label class="form-label" style="font-size:12px;">Hard Block After (Days)</label>
              <input type="number" id="rc-hard" class="form-control" value="${c.hard_block_after_overdue_days ?? 60}" />
            </div>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn-secondary" onclick="window.State.closeModal()">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Policy</button>
          </div>
        </form>
      `
    });
  },

  async saveConfig(e) {
    e.preventDefault();
    const res = await fetch('/api/recovery/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        default_customer_credit_limit: Number(document.getElementById('rc-limit').value || 2000),
        default_credit_period_days: Number(document.getElementById('rc-days').value || 7),
        soft_block_after_overdue_days: Number(document.getElementById('rc-soft').value || 30),
        hard_block_after_overdue_days: Number(document.getElementById('rc-hard').value || 60),
        updated_by: window.State?.currentUser?.name || 'Owner'
      })
    });
    const d = await res.json();
    window.State.closeModal();
    window.State.showToast(d.message, 'success');
    this.render();
  }
};
