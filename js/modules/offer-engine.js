/* ==========================================================================
   ENTERPRISE ISCM - OFFER & COUPON VALIDATION ENGINE MODULE
   - Versioned Offer Rule Builder & Maker-Checker Approval
   - 12-Step Atomic PostgreSQL Validator (Check-and-Reserve FOR UPDATE)
   - Reserve -> Confirm (Redeem) / Release State Machine
   - Append-Only Budget Ledger & Stacking Matrix
   ========================================================================== */

window.OfferEngineModule = {
  activeTab: 'OFFERS', // OFFERS | VALIDATOR | ISSUANCES | LEDGER
  data: null,
  lastSimResult: null,

  fmtMoney(v) {
    const n = Number(v || 0);
    return (n < 0 ? '-₹' : '₹') + Math.abs(Math.round(n)).toLocaleString('en-IN');
  },

  esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  async fetchDashboard() {
    try {
      const res = await fetch('/api/offer-engine/dashboard');
      if (res.ok) this.data = await res.json();
    } catch (e) {
      console.warn('[OfferEngineModule] fetch error:', e);
    }
  },

  async postJson(url, payload, onSuccess) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) {
        if (window.App?.showToast) window.App.showToast(json.error || 'Request failed', 'error');
        if (onSuccess) onSuccess(json, false);
        return false;
      }
      if (window.App?.showToast) window.App.showToast(json.message || 'Saved successfully', 'success');
      if (window.App?.closeModal) window.App.closeModal();
      if (onSuccess) onSuccess(json, true);
      await this.render();
      return true;
    } catch (e) {
      if (window.App?.showToast) window.App.showToast(e.message, 'error');
      return false;
    }
  },

  async render(container) {
    if (container) this.container = container;
    const target = this.container || document.getElementById('view-container') || document.getElementById('main-content');
    if (!target) return;

    await this.fetchDashboard();
    const d = this.data || { campaigns: [], offers: [], issuances: [], redemptions: [], ledger: [] };
    const activeOffers = (d.offers || []).filter(o => o.status === 'ACTIVE').length;
    const reservedCnt = (d.redemptions || []).filter(r => r.status === 'RESERVED').length;
    const redeemedCnt = (d.redemptions || []).filter(r => r.status === 'REDEEMED').length;
    const totalBurn = (d.ledger || []).reduce((s, l) => s + Number(l.amount || 0), 0);

    const tabBtn = (id, label) => {
      const act = this.activeTab === id;
      return `<button type="button" class="btn btn-sm ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.OfferEngineModule.activeTab='${id}'; window.OfferEngineModule.render();">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding:14px 18px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>🛡️ Offer &amp; Coupon Validation Rules Engine</span>
              <span class="badge badge-info" style="font-size:10px;">Atomic FOR UPDATE &bull; Maker-Checker &bull; Versioned</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              12-Step Online Validation &bull; Reserve on Draft / Redeem on Paid Invoice &bull; Append-Only Budget Ledger
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="window.OfferEngineModule.showNewOfferModal()">+ Build New Offer</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.OfferEngineModule.activeTab='VALIDATOR'; window.OfferEngineModule.render();">⚡ Test 12-Step Validator</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.OfferEngineModule.render()">🔄 Refresh</button>
          </div>
        </div>

        <!-- KPI Strip -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Active Offers</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#60a5fa;">${activeOffers}</div>
            <div style="font-size:10px; color:var(--text-muted);">${(d.offers || []).length} total versioned rules</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Reserved on Drafts</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#fbbf24;">${reservedCnt}</div>
            <div style="font-size:10px; color:var(--text-muted);">Locked atomically via ledger</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #10b981;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Redeemed (Paid)</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#34d399;">${redeemedCnt}</div>
            <div style="font-size:10px; color:var(--text-muted);">${(d.issuances || []).length} personal vouchers issued</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #8b5cf6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Ledger Budget Burn</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#a78bfa;">${this.fmtMoney(totalBurn)}</div>
            <div style="font-size:10px; color:var(--text-muted);">${(d.ledger || []).length} append-only entries</div>
          </div>
        </div>

        <!-- Tabs -->
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px;">
          ${tabBtn('OFFERS', '📜 Offer Rule Builder & Versions')}
          ${tabBtn('VALIDATOR', '⚡ 12-Step Cashier Validator')}
          ${tabBtn('ISSUANCES', '🎟️ Issuances & Redemptions')}
          ${tabBtn('LEDGER', '📒 Budget Ledger & Stacking')}
        </div>

        <div>${this.renderTabContent(d)}</div>
      </div>
    `;
  },

  renderTabContent(d) {
    if (this.activeTab === 'OFFERS') return this.renderOffersTab(d);
    if (this.activeTab === 'VALIDATOR') return this.renderValidatorTab(d);
    if (this.activeTab === 'ISSUANCES') return this.renderIssuancesTab(d);
    return this.renderLedgerTab(d);
  },

  renderOffersTab(d) {
    const offers = d.offers || [];
    return `
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Offer &amp; Version</th>
              <th>Model &amp; Discount Rule</th>
              <th>Scope &amp; Min Spend</th>
              <th>Targeting (Branch / Days / Time)</th>
              <th>Budget Burn</th>
              <th>Maker-Checker Status</th>
            </tr>
          </thead>
          <tbody>
            ${offers.map(o => `
              <tr>
                <td>
                  <div style="font-weight:700;">${this.esc(o.title)} <span class="badge badge-info cell-mono">v${o.version}</span></div>
                  <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(o.generic_code || o.code_prefix || o.id)}</div>
                </td>
                <td>
                  <div><span class="badge badge-info">${this.esc(o.issuance_model)}</span> &bull; <strong>${this.esc(o.discount_type)}</strong></div>
                  <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">Val: ${o.discount_value} &bull; Max Cap: ₹${o.max_discount_per_bill}</div>
                </td>
                <td>
                  <div><strong>${this.esc(o.applies_to)}</strong></div>
                  <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">Min ₹${o.min_spend_amount} (ex-tax)</div>
                </td>
                <td class="cell-mono" style="font-size:11px;">
                  <div>${(o.allowed_branches || []).join(', ')}</div>
                  <div style="color:var(--text-muted);">Days: ${(o.allowed_days || []).join(',')} &bull; ${this.esc(o.time_start)}-${this.esc(o.time_end)}</div>
                </td>
                <td class="cell-mono">
                  <div>${o.used_count || 0} / ${o.max_total_redemptions} uses</div>
                  <div style="font-size:11px; color:${o.budget_alert_80 ? '#f87171' : 'var(--text-muted)'};">${this.fmtMoney(o.used_amount)} / ${this.fmtMoney(o.max_total_discount)} (${o.burn_pct || 0}%)</div>
                </td>
                <td>
                  <span class="badge ${o.status === 'ACTIVE' ? 'badge-success' : o.status === 'PENDING_APPROVAL' ? 'badge-warning' : 'badge-info'}">${this.esc(o.status)}</span>
                  <div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">By: ${this.esc(o.created_by)} ${o.approved_by ? ' &bull; Approved: ' + this.esc(o.approved_by) : ''}</div>
                  ${o.status === 'PENDING_APPROVAL' ? `<button type="button" class="btn btn-primary btn-sm" style="margin-top:4px;" onclick="window.OfferEngineModule.approveOffer('${this.esc(o.id)}')">✓ Approve (Owner)</button>` : ''}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  },

  approveOffer(offerId) {
    this.postJson('/api/offer-engine/offers/approve', { offer_id: offerId, approver: 'Owner' });
  },

  renderValidatorTab() {
    const sim = this.lastSimResult;
    return `
      <div style="display:grid; gap:14px;">
        <div class="kpi-card" style="padding:14px;">
          <div style="font-weight:700; font-size:13.5px; margin-bottom:10px;">⚡ 12-Step Atomic Cashier Validator (PostgreSQL FOR UPDATE)</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px;">
            <div>
              <label class="form-label">Coupon / Voucher Code *</label>
              <input id="oe-val-code" class="form-control" value="CAMP-MEGA-7K3Q" />
            </div>
            <div>
              <label class="form-label">Branch</label>
              <select id="oe-val-br" class="form-control">
                <option value="PLANT-02" selected>PLANT-02 (Branch 2)</option>
                <option value="PLANT-01">PLANT-01 (Branch 1)</option>
              </select>
            </div>
            <div>
              <label class="form-label">Weekday (1=Mon..7=Sun)</label>
              <select id="oe-val-day" class="form-control">
                <option value="2" selected>2 (Tuesday)</option>
                <option value="3">3 (Wednesday)</option>
                <option value="6">6 (Saturday)</option>
              </select>
            </div>
            <div>
              <label class="form-label">Time (HH:MM)</label>
              <input id="oe-val-time" class="form-control" value="14:00" />
            </div>
            <div>
              <label class="form-label">Customer Phone</label>
              <input id="oe-val-phone" class="form-control" value="9822012345" />
            </div>
            <div>
              <label class="form-label">Vehicle Reg No</label>
              <input id="oe-val-veh" class="form-control" value="MH12AB1234" />
            </div>
            <div>
              <label class="form-label">Parts (₹)</label>
              <input id="oe-val-parts" type="number" class="form-control" value="700" />
            </div>
            <div>
              <label class="form-label">Eligible Labour (₹)</label>
              <input id="oe-val-labor" type="number" class="form-control" value="1600" />
            </div>
            <div>
              <label class="form-label">Role Labour Disc (₹)</label>
              <input id="oe-val-role" type="number" class="form-control" value="0" />
            </div>
          </div>
          <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" onclick="window.OfferEngineModule.runValidator()">Validate &amp; Reserve Atomically</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('oe-val-code').value='SLOWDAY20';">Try SLOWDAY20</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('oe-val-code').value='CAMP-MEGA-9M4P'; document.getElementById('oe-val-phone').value='9890122334'; document.getElementById('oe-val-veh').value='MH14AB7788';">Try Sneha's Voucher</button>
          </div>
        </div>

        ${sim ? `
          <div class="kpi-card" style="padding:14px; border-left:4px solid ${sim.valid ? '#10b981' : '#ef4444'};">
            ${sim.valid ? `
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div>
                  <div style="font-weight:800; color:#34d399; font-size:14px;">✓ ${this.esc(sim.message)}</div>
                  <div class="cell-mono" style="font-size:12px; margin-top:4px;">
                    Offer: ${this.esc(sim.offer_title)} &bull; Eligible Base: ${this.fmtMoney(sim.eligible_base)} &bull; Discount: -${this.fmtMoney(sim.discount_amount)}
                    &bull; Taxable: ${this.fmtMoney(sim.taxable_total)} + GST (18%): ${this.fmtMoney(sim.gst18)} = <strong>Grand Total: ${this.fmtMoney(sim.grand_total)}</strong>
                  </div>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-primary btn-sm" onclick="window.OfferEngineModule.transitionRedemption('${this.esc(sim.redemption_id)}', 'CONFIRM')">Confirm Payment (Redeem)</button>
                  <button type="button" class="btn btn-warning btn-sm" onclick="window.OfferEngineModule.transitionRedemption('${this.esc(sim.redemption_id)}', 'RELEASE')">Cancel Bill (Release)</button>
                </div>
              </div>
            ` : `
              <div style="font-weight:800; color:#f87171;">✕ Rejected [${this.esc(sim.reason_code || 'ERROR')}]: ${this.esc(sim.error)}</div>
            `}
          </div>
        ` : ''}
      </div>
    `;
  },

  async runValidator() {
    await this.postJson('/api/offer-engine/validate-reserve', {
      code: document.getElementById('oe-val-code')?.value,
      branch_id: document.getElementById('oe-val-br')?.value,
      weekday: Number(document.getElementById('oe-val-day')?.value || 2),
      time_hhmm: document.getElementById('oe-val-time')?.value,
      phone: document.getElementById('oe-val-phone')?.value,
      vehicle_reg: document.getElementById('oe-val-veh')?.value,
      parts_amount: Number(document.getElementById('oe-val-parts')?.value || 0),
      labor_amount: Number(document.getElementById('oe-val-labor')?.value || 0),
      role_labor_discount: Number(document.getElementById('oe-val-role')?.value || 0)
    }, (json) => {
      this.lastSimResult = json;
    });
    await this.render();
  },

  transitionRedemption(redemptionId, action) {
    this.postJson('/api/offer-engine/transition', { redemption_id: redemptionId, action }, () => {
      this.lastSimResult = null;
    });
  },

  renderIssuancesTab(d) {
    const iss = d.issuances || [];
    const reds = d.redemptions || [];
    return `
      <div style="display:grid; gap:16px;">
        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🎟️ Personal &amp; Camp Voucher Issuances</div>
          <table class="data-table">
            <thead><tr><th>Code</th><th>Customer</th><th>Bound Phone</th><th>Bound Vehicle</th><th>Status</th><th>Expires</th></tr></thead>
            <tbody>
              ${iss.map(i => `
                <tr>
                  <td><span class="badge badge-info cell-mono">${this.esc(i.code)}</span></td>
                  <td style="font-weight:700;">${this.esc(i.customer_name || '-')}</td>
                  <td class="cell-mono">${this.esc(i.phone_e164 || '-')}</td>
                  <td class="cell-mono">${this.esc(i.vehicle_reg || '-')}</td>
                  <td><span class="badge ${i.status === 'REDEEMED' ? 'badge-success' : i.status === 'RESERVED' ? 'badge-warning' : 'badge-info'}">${this.esc(i.status)}</span></td>
                  <td class="cell-mono" style="font-size:11px;">${this.esc((i.expires_at || '').toString().slice(0, 10))}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🧾 Coupon Redemptions &amp; State Audit</div>
          <table class="data-table">
            <thead><tr><th>Code &amp; Invoice</th><th>Branch</th><th>Phone / Vehicle</th><th>Eligible Base</th><th>Discount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              ${reds.length ? reds.map(r => `
                <tr>
                  <td><div class="cell-mono" style="font-weight:700;">${this.esc(r.code)}</div><div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(r.invoice_id)}</div></td>
                  <td class="cell-mono">${this.esc(r.branch_id)}</td>
                  <td class="cell-mono" style="font-size:11px;">${this.esc(r.phone_e164 || '-')} &bull; ${this.esc(r.vehicle_reg || '-')}</td>
                  <td class="cell-mono">${this.fmtMoney(r.eligible_base_amount)}</td>
                  <td class="cell-mono" style="font-weight:700; color:#34d399;">-${this.fmtMoney(r.discount_amount)}</td>
                  <td><span class="badge ${r.status === 'REDEEMED' ? 'badge-success' : r.status === 'RESERVED' ? 'badge-warning' : 'badge-info'}">${this.esc(r.status)}</span></td>
                  <td>
                    ${r.status === 'RESERVED' ? `
                      <button type="button" class="btn btn-primary btn-sm" onclick="window.OfferEngineModule.transitionRedemption('${this.esc(r.id)}', 'CONFIRM')">Redeem</button>
                      <button type="button" class="btn btn-warning btn-sm" onclick="window.OfferEngineModule.transitionRedemption('${this.esc(r.id)}', 'RELEASE')">Release</button>
                    ` : `<span style="font-size:11px; color:var(--text-muted);">Finalized</span>`}
                  </td>
                </tr>
              `).join('') : `<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted);">No redemptions yet. Use the 12-Step Cashier Validator tab to test.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderLedgerTab(d) {
    const ledger = d.ledger || [];
    return `
      <div style="display:grid; gap:14px;">
        <div style="font-size:12px; color:var(--text-muted);">
          <strong>Append-Only Budget Ledger:</strong> Remaining budget is computed from ledger entries (<code>RESERVE</code>, <code>CONFIRM</code>, <code>RELEASE</code>, <code>REVERSE</code>), never a mutable counter.
        </div>
        <table class="data-table">
          <thead><tr><th>Timestamp</th><th>Offer ID</th><th>Branch</th><th>Entry Type</th><th>Amount Delta</th><th>Count Delta</th></tr></thead>
          <tbody>
            ${ledger.length ? ledger.map(l => `
              <tr>
                <td class="cell-mono" style="font-size:11px;">${this.esc((l.created_at || '').toString().replace('T', ' ').slice(0, 19))}</td>
                <td class="cell-mono">${this.esc(l.offer_id)}</td>
                <td class="cell-mono">${this.esc(l.branch_id || '-')}</td>
                <td><span class="badge ${l.entry_type === 'CONFIRM' ? 'badge-success' : l.entry_type === 'RESERVE' ? 'badge-warning' : 'badge-info'}">${this.esc(l.entry_type)}</span></td>
                <td class="cell-mono">${this.fmtMoney(l.amount)}</td>
                <td class="cell-mono">${l.count_delta}</td>
              </tr>
            `).join('') : `<tr><td colspan="6" style="text-align:center; padding:16px; color:var(--text-muted);">No ledger entries yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  },

  showNewOfferModal() {
    const html = `
      <div style="display:grid; gap:10px;">
        <div><label class="form-label">Offer Title *</label><input id="oe-new-title" class="form-control" placeholder="e.g. First-Time Scooter Service Offer" /></div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Issuance Model</label>
            <select id="oe-new-mod" class="form-control">
              <option value="UNIQUE_PERSONAL">UNIQUE_PERSONAL</option>
              <option value="GENERIC_CODE">GENERIC_CODE</option>
              <option value="AUTO_APPLY">AUTO_APPLY</option>
            </select>
          </div>
          <div><label class="form-label">Generic Code (if generic)</label><input id="oe-new-code" class="form-control" placeholder="e.g. SCOOTER150" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Discount Type</label>
            <select id="oe-new-dtype" class="form-control">
              <option value="FLAT_AMOUNT">FLAT_AMOUNT</option>
              <option value="PERCENTAGE">PERCENTAGE</option>
              <option value="TIERED_FLAT">TIERED_FLAT</option>
            </select>
          </div>
          <div><label class="form-label">Value (₹ or %)</label><input id="oe-new-dval" type="number" class="form-control" value="150" /></div>
          <div><label class="form-label">Max Cap / Bill (₹)</label><input id="oe-new-cap" type="number" class="form-control" value="250" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div><label class="form-label">Min Eligible Spend (₹)</label><input id="oe-new-min" type="number" class="form-control" value="500" /></div>
          <div><label class="form-label">Max Redemptions</label><input id="oe-new-maxr" type="number" class="form-control" value="100" /></div>
          <div><label class="form-label">Max Budget (₹)</label><input id="oe-new-maxb" type="number" class="form-control" value="15000" /></div>
        </div>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.OfferEngineModule.submitNewOffer()">Submit for Owner Approval</button>
    `;
    if (window.App?.openModal) window.App.openModal('Offer Rule Builder (Maker-Checker)', html, footer);
  },

  submitNewOffer() {
    this.postJson('/api/offer-engine/offers', {
      title: document.getElementById('oe-new-title')?.value?.trim(),
      issuance_model: document.getElementById('oe-new-mod')?.value,
      generic_code: document.getElementById('oe-new-code')?.value?.trim() || null,
      discount_type: document.getElementById('oe-new-dtype')?.value,
      discount_value: Number(document.getElementById('oe-new-dval')?.value || 150),
      max_discount_per_bill: Number(document.getElementById('oe-new-cap')?.value || 250),
      min_spend_amount: Number(document.getElementById('oe-new-min')?.value || 500),
      max_total_redemptions: Number(document.getElementById('oe-new-maxr')?.value || 100),
      max_total_discount: Number(document.getElementById('oe-new-maxb')?.value || 15000),
      created_by: 'Marketing Manager'
    });
  }
};
