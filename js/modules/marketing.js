/* ==========================================================================
   ENTERPRISE ISCM - GARAGE MARKETING & BRANCH LAUNCH PLAYBOOK MODULE
   Covers:
   - Campaigns with Holdout Group Uplift & Incremental Margin ROI
   - Field Activities / Society Health Camps (Mandatory Written Permission) & Leads CRM
   - Capped Offers (First 100 Bikes / 7 per day), Fleet Agreements & Branch 3 Launch Readiness
   - Random Referral Codes, Append-Only Wallet Ledger & Consent Log
   - Interactive Unit Economics & Bay Capacity Calculator (LTV / 3 Allowed CAC)
   ========================================================================== */

window.MarketingModule = {
  activeTab: 'CAMPAIGNS', // CAMPAIGNS | CAMPS_LEADS | OFFERS_LAUNCH | REFERRALS_WALLET | UNIT_ECONOMICS
  data: null,
  econ: {
    avgBill: 935,
    partsSharePct: 58,
    partsMarginPct: 26,
    laborMarginPct: 100,
    variableCostPerVisit: 80,
    visitsPerYear: 2.2,
    retentionYears: 2.5,
    monthlyFixedCost: 115000,
    bays: 3,
    bikesPerBayPerDay: 3.5,
    workingDaysPerMonth: 26
  },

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
      const res = await fetch('/api/marketing/dashboard');
      if (res.ok) this.data = await res.json();
    } catch (e) {
      console.warn('[MarketingModule] fetch error:', e);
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
        else alert(json.error || 'Request failed');
        return false;
      }
      if (window.App?.showToast) window.App.showToast(json.message || 'Saved successfully', 'success');
      if (window.App?.closeModal) window.App.closeModal();
      if (onSuccess) onSuccess(json);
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
    const d = this.data || {
      config: {},
      campaigns: [],
      offers: [],
      field_activities: [],
      leads: [],
      fleets: [],
      referrals: [],
      wallet_ledger: [],
      consents: []
    };

    const totalIncMargin = (d.campaigns || []).reduce((s, c) => s + Number(c.incremental_margin || 0), 0);
    const totalSpend = (d.campaigns || []).reduce((s, c) => s + Number(c.actual_cost || 0), 0);
    const activeLeads = (d.leads || []).filter(l => l.status !== 'LOST').length;
    const consentGranted = (d.consents || []).filter(c => c.granted).length;
    const walletLiability = (d.wallet_ledger || []).reduce((s, w) => s + Number(w.amount || 0), 0);

    const tabBtn = (id, label) => {
      const act = this.activeTab === id;
      return `<button type="button" class="btn btn-sm ${act ? 'btn-primary' : 'btn-secondary'}" onclick="window.MarketingModule.activeTab='${id}'; window.MarketingModule.render();">${label}</button>`;
    };

    target.innerHTML = `
      <div class="content-card" style="padding:14px 18px;">
        <!-- Header -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px; margin-bottom:12px;">
          <div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span>📣 Garage Marketing &amp; Branch Launch Playbook</span>
              <span class="badge badge-info" style="font-size:10px;">Holdout ROI &bull; LTV/3 CAC Guardrail</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">
              Consent-First Campaigns &bull; Society Health Camps &bull; Capped Launch Offers &bull; Random Referral Wallet &bull; Branch 3 Readiness
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" onclick="window.MarketingModule.showNewCampaignModal()">+ New Campaign</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.MarketingModule.showLogCampModal()">⛺ Log Camp</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.MarketingModule.showAddLeadModal()">+ Add Lead</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.MarketingModule.render()">🔄 Refresh</button>
          </div>
        </div>

        <!-- KPI Strip -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(165px, 1fr)); gap:10px; margin-bottom:14px;">
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #10b981;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Incremental Margin</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#34d399;">${this.fmtMoney(totalIncMargin)}</div>
            <div style="font-size:10px; color:var(--text-muted);">Spend: ${this.fmtMoney(totalSpend)}</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Active Leads CRM</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#60a5fa;">${activeLeads}</div>
            <div style="font-size:10px; color:var(--text-muted);">${(d.field_activities || []).length} field camps logged</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Capped Offers</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#fbbf24;">${(d.offers || []).length}</div>
            <div style="font-size:10px; color:var(--text-muted);">Daily cap: ${d.config?.launch_max_redemptions_per_day || 7} bikes/day</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #8b5cf6;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Wallet Liability</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#a78bfa;">${this.fmtMoney(walletLiability)}</div>
            <div style="font-size:10px; color:var(--text-muted);">${(d.referrals || []).length} active referral codes</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px; border-left:3px solid #06b6d4;">
            <div style="font-size:10px; text-transform:uppercase; font-weight:700; color:var(--text-muted);">Marketing Consents</div>
            <div class="cell-mono" style="font-size:20px; font-weight:800; color:#22d3ee;">${consentGranted}</div>
            <div style="font-size:10px; color:var(--text-muted);">Max ${d.config?.max_marketing_messages_per_30_days || 3} msgs / 30d</div>
          </div>
        </div>

        <!-- Tabs -->
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px; border-bottom:1px solid var(--border-subtle); padding-bottom:10px;">
          ${tabBtn('CAMPAIGNS', '📊 Campaigns & Holdout ROI')}
          ${tabBtn('CAMPS_LEADS', '⛺ Field Camps & Leads CRM')}
          ${tabBtn('OFFERS_LAUNCH', '🎟️ Capped Offers & Branch 3 Launch')}
          ${tabBtn('REFERRALS_WALLET', '🤝 Referrals, Wallet & Consents')}
          ${tabBtn('UNIT_ECONOMICS', '🧮 Unit Economics & CAC')}
        </div>

        <div id="mkt-tab-body">
          ${this.renderTabContent(d)}
        </div>
      </div>
    `;
  },

  renderTabContent(d) {
    if (this.activeTab === 'CAMPAIGNS') return this.renderCampaignsTab(d);
    if (this.activeTab === 'CAMPS_LEADS') return this.renderCampsLeadsTab(d);
    if (this.activeTab === 'OFFERS_LAUNCH') return this.renderOffersLaunchTab(d);
    if (this.activeTab === 'REFERRALS_WALLET') return this.renderReferralsWalletTab(d);
    return this.renderUnitEconomicsTab(d);
  },

  renderCampaignsTab(d) {
    const camps = d.campaigns || [];
    const cfg = d.config || {};
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div style="font-size:12px; color:var(--text-muted);">
          <strong>Governance:</strong> Every campaign holds out ${cfg.default_holdout_percent || 10}% control group automatically and pauses if bay utilization exceeds ${cfg.pause_if_bay_util_above_pct || 85}%.
        </div>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.MarketingModule.showNewCampaignModal()">+ Launch Campaign</button>
      </div>
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Branch &amp; Channel</th>
              <th>Status</th>
              <th>Audience / Holdout</th>
              <th>Messaged vs Holdout Rate</th>
              <th>Uplift &amp; Inc. Visits</th>
              <th>Inc. Margin</th>
              <th>Cost</th>
              <th>Net Return / ROI</th>
            </tr>
          </thead>
          <tbody>
            ${camps.length ? camps.map(c => `
              <tr>
                <td>
                  <div style="font-weight:700; color:var(--text-primary);">${this.esc(c.name)}</div>
                  <div style="font-size:11px; color:var(--text-muted);">${this.esc(c.objective || '')}</div>
                </td>
                <td>
                  <span class="badge badge-info">${this.esc(c.target_branch_id || 'ALL')}</span>
                  <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${this.esc(c.channel)}</div>
                </td>
                <td><span class="badge ${c.status === 'COMPLETED' ? 'badge-success' : 'badge-warning'}">${this.esc(c.status)}</span></td>
                <td class="cell-mono">${c.audience_total} <span style="color:var(--text-muted);">(${c.holdout_percent}% holdout: ${c.holdout_count})</span></td>
                <td class="cell-mono">${c.messaged_visit_rate_pct}% vs ${c.holdout_visit_rate_pct}%</td>
                <td class="cell-mono">
                  <span style="color:#34d399; font-weight:700;">+${c.uplift_pct}%</span>
                  <div style="font-size:11px; color:var(--text-muted);">${c.incremental_visits} inc. visits</div>
                </td>
                <td class="cell-mono" style="font-weight:700;">${this.fmtMoney(c.incremental_margin)}</td>
                <td class="cell-mono">${this.fmtMoney(c.actual_cost)}</td>
                <td class="cell-mono">
                  <span style="font-weight:800; color:${Number(c.net_return) >= 0 ? '#34d399' : '#f87171'};">${this.fmtMoney(c.net_return)}</span>
                  <div style="font-size:11px; color:var(--text-muted);">${c.roi_x}x ROI</div>
                </td>
              </tr>
            `).join('') : `<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--text-muted);">No campaigns logged yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  },

  renderCampsLeadsTab(d) {
    const camps = d.field_activities || [];
    const leads = d.leads || [];
    return `
      <div style="display:grid; grid-template-columns:1fr; gap:16px;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="font-weight:700; font-size:13.5px;">⛺ Society &amp; Office Health Camps (Written Permission Mandatory)</div>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.MarketingModule.showLogCampModal()">+ Log Field Camp</button>
          </div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Location &amp; Pincode</th>
                  <th>Type</th>
                  <th>Written Permission Ref</th>
                  <th>Bikes Checked</th>
                  <th>Leads</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                ${camps.length ? camps.map(fa => `
                  <tr>
                    <td class="cell-mono">${this.esc((fa.activity_date || '').toString().slice(0, 10))}</td>
                    <td>
                      <div style="font-weight:700;">${this.esc(fa.location_name)}</div>
                      <div style="font-size:11px; color:var(--text-muted);">Pin: ${this.esc(fa.pincode || '-')} &bull; ${this.esc(fa.branch_id)}</div>
                    </td>
                    <td><span class="badge badge-info">${this.esc(fa.activity_type)}</span></td>
                    <td><span class="badge badge-success">✓ ${this.esc(fa.permission_ref)}</span></td>
                    <td class="cell-mono">${fa.bikes_checked}</td>
                    <td class="cell-mono" style="font-weight:700; color:#60a5fa;">${fa.leads_captured}</td>
                    <td class="cell-mono">${this.fmtMoney(fa.cost_amount)}</td>
                  </tr>
                `).join('') : `<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted);">No field camps logged.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="font-weight:700; font-size:13.5px;">🎯 Marketing Leads CRM</div>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.MarketingModule.showAddLeadModal()">+ Capture Lead</button>
          </div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Lead Name &amp; Phone</th>
                  <th>Vehicle &amp; Pincode</th>
                  <th>Source</th>
                  <th>Target Branch</th>
                  <th>Consent</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                ${leads.length ? leads.map(l => `
                  <tr>
                    <td>
                      <div style="font-weight:700;">${this.esc(l.name)}</div>
                      <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(l.phone)}</div>
                    </td>
                    <td>
                      <div>${this.esc(l.vehicle_model || '-')}</div>
                      <div class="cell-mono" style="font-size:11px; color:var(--text-muted);">${this.esc(l.vehicle_reg_no || '')} ${l.pincode ? '&bull; ' + this.esc(l.pincode) : ''}</div>
                    </td>
                    <td><span class="badge badge-info">${this.esc(l.source)}</span></td>
                    <td class="cell-mono">${this.esc(l.target_branch_id)}</td>
                    <td>${l.marketing_consent ? '<span class="badge badge-success">OPTED IN</span>' : '<span class="badge badge-warning">NO</span>'}</td>
                    <td><span class="badge ${l.status === 'CONVERTED' ? 'badge-success' : l.status === 'BOOKED' ? 'badge-info' : 'badge-warning'}">${this.esc(l.status)}</span></td>
                    <td style="font-size:11.5px; color:var(--text-muted);">${this.esc(l.notes || '')}</td>
                  </tr>
                `).join('') : `<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted);">No leads captured yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  renderOffersLaunchTab(d) {
    const offers = d.offers || [];
    const fleets = d.fleets || [];
    const milestones = [
      { day: 'Day -90', phase: 'Site & Lease', owner: 'Owner', gate: 'Signed lease + 3-bay layout + drainage/oil-trap clearance', status: 'DONE' },
      { day: 'Day -60', phase: 'Staff & Parts', owner: 'Service Head', gate: 'Hire lead mechanic + seed fast-moving Activa/Splendor SKUs', status: 'IN_PROGRESS' },
      { day: 'Day -30', phase: 'Soft Launch & GMB', owner: 'Marketing', gate: 'Verify Google Business Profile, QR booking page & First-100 offer', status: 'PENDING' },
      { day: 'Day 0', phase: 'Grand Opening', owner: 'Branch Mgr', gate: 'Cap promo redemptions at 7 bikes/day to protect 4.7+ quality', status: 'PENDING' },
      { day: 'Day +30', phase: '30-Day Review', owner: 'Owner', gate: 'Audit break-even trajectory, holdout ROI & repeat booking rate', status: 'PENDING' }
    ];

    return `
      <div style="display:grid; grid-template-columns:1fr; gap:16px;">
        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🎟️ Capped Launch Offers (First 100 Bikes / Daily Cap Guardrail)</div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:10px;">
            ${offers.map(o => {
              const pct = o.max_redemptions > 0 ? Math.min(100, Math.round((o.redemptions_used / o.max_redemptions) * 100)) : 0;
              return `
                <div class="kpi-card" style="padding:12px 14px;">
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                    <div style="font-weight:700; font-size:13px;">${this.esc(o.name)}</div>
                    <span class="badge badge-info cell-mono">${this.esc(o.generic_code || o.id)}</span>
                  </div>
                  <div style="font-size:11.5px; color:var(--text-muted); margin:6px 0;">${this.esc(o.terms || '')}</div>
                  <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                    <span>Redemptions: <strong class="cell-mono">${o.redemptions_used} / ${o.max_redemptions}</strong></span>
                    <span>Daily Cap: <strong class="cell-mono">${o.daily_cap}/day</strong> &bull; ${this.esc(o.branch_id)}</span>
                  </div>
                  <div style="height:7px; background:var(--border-subtle); border-radius:4px; overflow:hidden;">
                    <div style="width:${pct}%; height:100%; background:#3b82f6;"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🛵 B2B Fleet &amp; Delivery Hub Agreements</div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Fleet Partner</th>
                  <th>Billing Model</th>
                  <th>Labor / Parts Discount</th>
                  <th>Priority SLA</th>
                  <th>Daily Cap</th>
                  <th>GSTIN</th>
                </tr>
              </thead>
              <tbody>
                ${fleets.map(f => `
                  <tr>
                    <td style="font-weight:700;">${this.esc(f.customer_name)}</td>
                    <td><span class="badge badge-info">${this.esc(f.billing_model)}</span></td>
                    <td class="cell-mono">${f.labor_discount_percent}% Labor / ${f.parts_discount_percent}% Parts</td>
                    <td class="cell-mono">${f.priority_target_minutes} mins</td>
                    <td class="cell-mono">${f.max_priority_bikes_per_day} bikes/day</td>
                    <td class="cell-mono">${this.esc(f.gst_number || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🚀 Branch 3 Launch Readiness Checklist (Day -90 to Day +30)</div>
          <div style="overflow-x:auto;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Milestone</th>
                  <th>Phase</th>
                  <th>Owner</th>
                  <th>Readiness Gate</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${milestones.map(m => `
                  <tr>
                    <td class="cell-mono" style="font-weight:700;">${m.day}</td>
                    <td style="font-weight:700;">${m.phase}</td>
                    <td>${m.owner}</td>
                    <td style="font-size:12px; color:var(--text-muted);">${m.gate}</td>
                    <td><span class="badge ${m.status === 'DONE' ? 'badge-success' : m.status === 'IN_PROGRESS' ? 'badge-warning' : 'badge-info'}">${m.status}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  },

  renderReferralsWalletTab(d) {
    const refs = d.referrals || [];
    const wallet = d.wallet_ledger || [];
    const consents = d.consents || [];

    return `
      <div style="display:grid; grid-template-columns:1fr; gap:16px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:14px;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <div style="font-weight:700; font-size:13.5px;">🔑 Random Referral Codes (Non-Guessable)</div>
              <button type="button" class="btn btn-primary btn-sm" onclick="window.MarketingModule.showGenerateReferralModal()">+ Generate Code</button>
            </div>
            <table class="data-table">
              <thead><tr><th>Customer</th><th>Code</th><th>Created</th></tr></thead>
              <tbody>
                ${refs.map(r => `
                  <tr>
                    <td>
                      <div style="font-weight:700;">${this.esc(r.customer_name || r.customer_id)}</div>
                      <div class="cell-mono" style="font-size:10.5px; color:var(--text-muted);">${this.esc(r.customer_id)}</div>
                    </td>
                    <td><span class="badge badge-info cell-mono" style="font-size:12px; letter-spacing:1px;">${this.esc(r.code)}</span></td>
                    <td class="cell-mono" style="font-size:11px;">${this.esc((r.created_at || '').toString().slice(0, 10))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <div style="font-weight:700; font-size:13.5px;">💰 Append-Only Wallet Ledger</div>
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.MarketingModule.showWalletEntryModal()">+ Post Wallet Entry</button>
            </div>
            <table class="data-table">
              <thead><tr><th>Customer</th><th>Type</th><th>Amount</th><th>Note</th></tr></thead>
              <tbody>
                ${wallet.map(w => `
                  <tr>
                    <td style="font-weight:600;">${this.esc(w.customer_name || w.customer_id)}</td>
                    <td><span class="badge ${Number(w.amount) >= 0 ? 'badge-success' : 'badge-warning'}">${this.esc(w.entry_type)}</span></td>
                    <td class="cell-mono" style="font-weight:700; color:${Number(w.amount) >= 0 ? '#34d399' : '#f87171'};">${this.fmtMoney(w.amount)}</td>
                    <td style="font-size:11px; color:var(--text-muted);">${this.esc(w.note || '')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:8px;">🛡️ Customer Marketing Consent Log</div>
          <table class="data-table">
            <thead><tr><th>Customer</th><th>Phone</th><th>Channel</th><th>Purpose</th><th>Source</th><th>Status</th></tr></thead>
            <tbody>
              ${consents.map(c => `
                <tr>
                  <td style="font-weight:700;">${this.esc(c.customer_name || c.customer_id)}</td>
                  <td class="cell-mono">${this.esc(c.customer_phone || '-')}</td>
                  <td>${this.esc(c.channel)}</td>
                  <td>${this.esc(c.purpose)}</td>
                  <td><span class="badge badge-info">${this.esc(c.source)}</span></td>
                  <td><span class="badge ${c.granted ? 'badge-success' : 'badge-warning'}">${c.granted ? 'GRANTED' : 'REVOKED'}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  calcUnitEconomics() {
    const e = this.econ;
    const partsRev = e.avgBill * (e.partsSharePct / 100);
    const laborRev = e.avgBill * (1 - e.partsSharePct / 100);
    const grossMargin = partsRev * (e.partsMarginPct / 100) + laborRev * (e.laborMarginPct / 100);
    const contribution = Math.max(1, grossMargin - e.variableCostPerVisit);
    const ltv = contribution * e.visitsPerYear * e.retentionYears;
    const allowedCac = ltv / 3;
    const breakEvenBikes = Math.ceil(e.monthlyFixedCost / contribution);
    const monthlyCapacity = Math.round(e.bays * e.bikesPerBayPerDay * e.workingDaysPerMonth);
    return { grossMargin, contribution, ltv, allowedCac, breakEvenBikes, monthlyCapacity };
  },

  updateEconField(field, val) {
    this.econ[field] = Number(val || 0);
    const body = document.getElementById('mkt-tab-body');
    if (body) body.innerHTML = this.renderUnitEconomicsTab(this.data || {});
  },

  renderUnitEconomicsTab() {
    const r = this.calcUnitEconomics();
    const e = this.econ;
    const utilNeededPct = r.monthlyCapacity > 0 ? Math.round((r.breakEvenBikes / r.monthlyCapacity) * 100) : 0;

    const numInput = (label, field, value) => `
      <div>
        <label style="display:block; font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">${label}</label>
        <input type="number" class="form-control" value="${value}" onchange="window.MarketingModule.updateEconField('${field}', this.value)" />
      </div>
    `;

    return `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:16px;">
        <div class="kpi-card" style="padding:14px;">
          <div style="font-weight:700; font-size:13.5px; margin-bottom:10px;">🧮 Garage Unit Economics Inputs</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            ${numInput('Avg Bill (₹)', 'avgBill', e.avgBill)}
            ${numInput('Parts Share (%)', 'partsSharePct', e.partsSharePct)}
            ${numInput('Parts Margin (%)', 'partsMarginPct', e.partsMarginPct)}
            ${numInput('Var Cost / Visit (₹)', 'variableCostPerVisit', e.variableCostPerVisit)}
            ${numInput('Visits / Year', 'visitsPerYear', e.visitsPerYear)}
            ${numInput('Retention (Years)', 'retentionYears', e.retentionYears)}
            ${numInput('Monthly Fixed Cost (₹)', 'monthlyFixedCost', e.monthlyFixedCost)}
            ${numInput('Service Bays', 'bays', e.bays)}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; align-content:start;">
          <div class="kpi-card" style="padding:12px; border-left:3px solid #10b981;">
            <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Contribution / Visit</div>
            <div class="cell-mono" style="font-size:22px; font-weight:800; color:#34d399;">${this.fmtMoney(r.contribution)}</div>
            <div style="font-size:11px; color:var(--text-muted);">Gross Margin: ${this.fmtMoney(r.grossMargin)}</div>
          </div>
          <div class="kpi-card" style="padding:12px; border-left:3px solid #3b82f6;">
            <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Customer LTV</div>
            <div class="cell-mono" style="font-size:22px; font-weight:800; color:#60a5fa;">${this.fmtMoney(r.ltv)}</div>
            <div style="font-size:11px; color:var(--text-muted);">${(e.visitsPerYear * e.retentionYears).toFixed(1)} lifetime visits</div>
          </div>
          <div class="kpi-card" style="padding:12px; border-left:3px solid #f59e0b;">
            <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Max Allowed CAC (LTV/3)</div>
            <div class="cell-mono" style="font-size:22px; font-weight:800; color:#fbbf24;">${this.fmtMoney(r.allowedCac)}</div>
            <div style="font-size:11px; color:var(--text-muted);">Hard acquisition ceiling</div>
          </div>
          <div class="kpi-card" style="padding:12px; border-left:3px solid #8b5cf6;">
            <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Break-Even Bikes / Mo</div>
            <div class="cell-mono" style="font-size:22px; font-weight:800; color:#a78bfa;">${r.breakEvenBikes}</div>
            <div style="font-size:11px; color:var(--text-muted);">Capacity: ${r.monthlyCapacity} (${utilNeededPct}% util)</div>
          </div>
        </div>
      </div>
    `;
  },

  showNewCampaignModal() {
    const html = `
      <div style="display:grid; gap:10px;">
        <div>
          <label class="form-label">Campaign Name *</label>
          <input id="mkt-cmp-name" class="form-control" placeholder="e.g. Monsoon Brake & Oil Checkup" />
        </div>
        <div>
          <label class="form-label">Objective</label>
          <input id="mkt-cmp-obj" class="form-control" placeholder="Reactivate 90+ day overdue bikes" />
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Channel</label>
            <select id="mkt-cmp-chan" class="form-control">
              <option value="WHATSAPP">WHATSAPP</option>
              <option value="SMS">SMS</option>
              <option value="SOCIETY_CAMP">SOCIETY_CAMP</option>
              <option value="GOOGLE_ADS">GOOGLE_ADS</option>
            </select>
          </div>
          <div>
            <label class="form-label">Target Branch</label>
            <select id="mkt-cmp-branch" class="form-control">
              <option value="PLANT-01">PLANT-01 (Branch 1)</option>
              <option value="PLANT-02" selected>PLANT-02 (Branch 2)</option>
              <option value="PLANT-03">PLANT-03 (Branch 3)</option>
            </select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Audience Size</label>
            <input id="mkt-cmp-aud" type="number" class="form-control" value="300" />
          </div>
          <div>
            <label class="form-label">Holdout (%)</label>
            <input id="mkt-cmp-hold" type="number" class="form-control" value="10" />
          </div>
          <div>
            <label class="form-label">Budget (₹)</label>
            <input id="mkt-cmp-bud" type="number" class="form-control" value="1500" />
          </div>
        </div>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.MarketingModule.submitNewCampaign()">Launch Campaign</button>
    `;
    if (window.App?.openModal) window.App.openModal('Launch Holdout Campaign', html, footer);
  },

  submitNewCampaign() {
    this.postJson('/api/marketing/campaigns', {
      name: document.getElementById('mkt-cmp-name')?.value?.trim(),
      objective: document.getElementById('mkt-cmp-obj')?.value?.trim(),
      channel: document.getElementById('mkt-cmp-chan')?.value,
      target_branch_id: document.getElementById('mkt-cmp-branch')?.value,
      audience_total: Number(document.getElementById('mkt-cmp-aud')?.value || 100),
      holdout_percent: Number(document.getElementById('mkt-cmp-hold')?.value || 10),
      budget_amount: Number(document.getElementById('mkt-cmp-bud')?.value || 1000)
    });
  },

  showLogCampModal() {
    const today = new Date().toISOString().split('T')[0];
    const html = `
      <div style="display:grid; gap:10px;">
        <div>
          <label class="form-label">Society / Office Location *</label>
          <input id="mkt-fa-loc" class="form-control" placeholder="e.g. Karve Nagar Twin Towers Society" />
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Written Permission Ref *</label>
            <input id="mkt-fa-perm" class="form-control" placeholder="e.g. Letter #SOC-2026-09" />
          </div>
          <div>
            <label class="form-label">Pincode</label>
            <input id="mkt-fa-pin" class="form-control" value="411038" />
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Date</label>
            <input id="mkt-fa-date" type="date" class="form-control" value="${today}" />
          </div>
          <div>
            <label class="form-label">Bikes Checked</label>
            <input id="mkt-fa-bikes" type="number" class="form-control" value="25" />
          </div>
          <div>
            <label class="form-label">Leads Captured</label>
            <input id="mkt-fa-leads" type="number" class="form-control" value="14" />
          </div>
        </div>
        <div>
          <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
            <input id="mkt-fa-ok" type="checkbox" checked /> Written society/building permission obtained (Mandatory)
          </label>
        </div>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.MarketingModule.submitLogCamp()">Save Field Camp</button>
    `;
    if (window.App?.openModal) window.App.openModal('Log Society / Field Health Camp', html, footer);
  },

  submitLogCamp() {
    this.postJson('/api/marketing/field-activities', {
      location_name: document.getElementById('mkt-fa-loc')?.value?.trim(),
      permission_obtained: Boolean(document.getElementById('mkt-fa-ok')?.checked),
      permission_ref: document.getElementById('mkt-fa-perm')?.value?.trim(),
      pincode: document.getElementById('mkt-fa-pin')?.value?.trim(),
      activity_date: document.getElementById('mkt-fa-date')?.value,
      bikes_checked: Number(document.getElementById('mkt-fa-bikes')?.value || 0),
      leads_captured: Number(document.getElementById('mkt-fa-leads')?.value || 0)
    });
  },

  showAddLeadModal() {
    const html = `
      <div style="display:grid; gap:10px;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div><label class="form-label">Customer Name *</label><input id="mkt-ld-name" class="form-control" /></div>
          <div><label class="form-label">Phone *</label><input id="mkt-ld-phone" class="form-control" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div><label class="form-label">Vehicle Model</label><input id="mkt-ld-mod" class="form-control" placeholder="Honda Activa 6G" /></div>
          <div><label class="form-label">Reg No</label><input id="mkt-ld-reg" class="form-control" placeholder="MH12AB1234" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Source</label>
            <select id="mkt-ld-src" class="form-control">
              <option value="SOCIETY_CAMP">SOCIETY_CAMP</option>
              <option value="GOOGLE_PROFILE">GOOGLE_PROFILE</option>
              <option value="REFERRAL">REFERRAL</option>
              <option value="WALK_IN">WALK_IN</option>
            </select>
          </div>
          <div>
            <label class="form-label">Target Branch</label>
            <select id="mkt-ld-br" class="form-control">
              <option value="PLANT-02">PLANT-02 (Branch 2)</option>
              <option value="PLANT-01">PLANT-01 (Branch 1)</option>
              <option value="PLANT-03">PLANT-03 (Branch 3)</option>
            </select>
          </div>
        </div>
        <label style="display:flex; align-items:center; gap:6px; font-size:12px;">
          <input id="mkt-ld-con" type="checkbox" checked /> WhatsApp marketing consent granted
        </label>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.MarketingModule.submitAddLead()">Save Lead</button>
    `;
    if (window.App?.openModal) window.App.openModal('Capture Marketing Lead', html, footer);
  },

  submitAddLead() {
    this.postJson('/api/marketing/leads', {
      name: document.getElementById('mkt-ld-name')?.value?.trim(),
      phone: document.getElementById('mkt-ld-phone')?.value?.trim(),
      vehicle_model: document.getElementById('mkt-ld-mod')?.value?.trim(),
      vehicle_reg_no: document.getElementById('mkt-ld-reg')?.value?.trim(),
      source: document.getElementById('mkt-ld-src')?.value,
      target_branch_id: document.getElementById('mkt-ld-br')?.value,
      marketing_consent: Boolean(document.getElementById('mkt-ld-con')?.checked)
    });
  },

  showGenerateReferralModal() {
    const html = `
      <div style="display:grid; gap:10px;">
        <div><label class="form-label">Customer ID</label><input id="mkt-ref-cid" class="form-control" value="CUST-02" /></div>
        <div><label class="form-label">Customer Name</label><input id="mkt-ref-cname" class="form-control" value="Rahul Jadhav" /></div>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.MarketingModule.submitGenerateReferral()">Generate 8-Char Code</button>
    `;
    if (window.App?.openModal) window.App.openModal('Generate Random Referral Code', html, footer);
  },

  submitGenerateReferral() {
    this.postJson('/api/marketing/referrals/generate', {
      customer_id: document.getElementById('mkt-ref-cid')?.value?.trim(),
      customer_name: document.getElementById('mkt-ref-cname')?.value?.trim()
    });
  },

  showWalletEntryModal() {
    const html = `
      <div style="display:grid; gap:10px;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div><label class="form-label">Customer ID</label><input id="mkt-wal-cid" class="form-control" value="CUST-01" /></div>
          <div><label class="form-label">Customer Name</label><input id="mkt-wal-cname" class="form-control" value="Snehal Patil" /></div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="form-label">Entry Type</label>
            <select id="mkt-wal-type" class="form-control">
              <option value="REFERRAL_REWARD">REFERRAL_REWARD (+)</option>
              <option value="GOODWILL_CREDIT">GOODWILL_CREDIT (+)</option>
              <option value="REDEMPTION">REDEMPTION (-)</option>
            </select>
          </div>
          <div><label class="form-label">Amount (₹)</label><input id="mkt-wal-amt" type="number" class="form-control" value="100" /></div>
        </div>
        <div><label class="form-label">Note</label><input id="mkt-wal-note" class="form-control" placeholder="e.g. Referral reward on paid bill" /></div>
      </div>
    `;
    const footer = `
      <button type="button" class="btn btn-secondary" onclick="window.App.closeModal()">Cancel</button>
      <button type="button" class="btn btn-primary" onclick="window.MarketingModule.submitWalletEntry()">Post Ledger Entry</button>
    `;
    if (window.App?.openModal) window.App.openModal('Post Append-Only Wallet Entry', html, footer);
  },

  submitWalletEntry() {
    this.postJson('/api/marketing/wallet', {
      customer_id: document.getElementById('mkt-wal-cid')?.value?.trim(),
      customer_name: document.getElementById('mkt-wal-cname')?.value?.trim(),
      entry_type: document.getElementById('mkt-wal-type')?.value,
      amount: Number(document.getElementById('mkt-wal-amt')?.value || 0),
      note: document.getElementById('mkt-wal-note')?.value?.trim()
    });
  }
};
