/* ==========================================================================
   ENTERPRISE ISCM - WORKFLOW MANAGEMENT SUITE
   Application: Two-Wheeler Garage / Service Center Management System
   Module: Admin Panel -> Organization & Facility Setup -> Workflow Management
   Scope: Organization Default + Facility/Branch-Level Independent Overrides
   Built-in Workflows:
     1. GST Applicability Workflow (GST_APPLICABILITY)
     2. Advance Payment Applicability Workflow (ADVANCE_PAYMENT_APPLICABILITY)
   ========================================================================== */

window.WorkflowManagementModule = {
  selectedFacilityId: 'ORG_DEFAULT', // 'ORG_DEFAULT' | facility id
  definitions: [],
  configurations: [],
  effectiveCache: {}, // { [facilityId]: { [workflowCode]: {...} } }
  isLoading: false,
  showNewWorkflowModal: false,

  CACHE_KEY: 'stockiq_workflows_effective_v1',

  initCache() {
    try {
      const raw = localStorage.getItem(this.CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.effectiveCache = parsed;
        }
      }
    } catch (_) {}
  },

  saveCache() {
    try {
      localStorage.setItem(this.CACHE_KEY, JSON.stringify(this.effectiveCache));
    } catch (_) {}
  },

  getActiveFacilityId(explicitFacilityId) {
    if (explicitFacilityId && explicitFacilityId !== 'ALL') return String(explicitFacilityId);
    if (window.State && window.State.selectedPlant && window.State.selectedPlant !== 'ALL') {
      return String(window.State.selectedPlant);
    }
    return 'ORG_DEFAULT';
  },

  async fetchEffectiveWorkflows(facilityId) {
    const facId = this.getActiveFacilityId(facilityId);
    try {
      const res = await fetch(`/api/workflows/effective?facility_id=${encodeURIComponent(facId)}`);
      if (!res.ok) return this.effectiveCache[facId] || null;
      const data = await res.json();
      if (data && data.workflows) {
        this.effectiveCache[facId] = data.workflows;
        this.saveCache();
        return data.workflows;
      }
    } catch (err) {
      console.warn('[WorkflowManagement] Failed to fetch effective workflows:', err.message);
    }
    return this.effectiveCache[facId] || null;
  },

  getEffectiveWorkflow(code, facilityId) {
    const facId = this.getActiveFacilityId(facilityId);
    const facMap = this.effectiveCache[facId] || this.effectiveCache['ORG_DEFAULT'];
    if (facMap && facMap[code]) return facMap[code];

    // Safe defaults before first fetch completes
    if (code === 'GST_APPLICABILITY') {
      return {
        workflow_code: 'GST_APPLICABILITY',
        is_enabled: true,
        config: { gst_on_parts: true, gst_on_labour: true, apply_parts_gst_to_counter_sales: true, labour_fallback_rate: 18 },
        source: 'DEFAULT'
      };
    }
    if (code === 'ADVANCE_PAYMENT_APPLICABILITY') {
      return {
        workflow_code: 'ADVANCE_PAYMENT_APPLICABILITY',
        is_enabled: true,
        config: { allow_multiple_advances: true, block_after_billed: true, keep_balance_scope: 'VEHICLE_NUMBER', immediate_refund: true },
        source: 'DEFAULT'
      };
    }
    return { workflow_code: code, is_enabled: false, config: {}, source: 'DEFAULT' };
  },

  isGstWorkflowEnabled(facilityId) {
    return Boolean(this.getEffectiveWorkflow('GST_APPLICABILITY', facilityId).is_enabled);
  },

  isGstOnPartsEnabled(facilityId) {
    const wf = this.getEffectiveWorkflow('GST_APPLICABILITY', facilityId);
    if (!wf.is_enabled) return false;
    return wf.config?.gst_on_parts !== false;
  },

  isGstOnLabourEnabled(facilityId) {
    const wf = this.getEffectiveWorkflow('GST_APPLICABILITY', facilityId);
    if (!wf.is_enabled) return false;
    return wf.config?.gst_on_labour !== false;
  },

  isAdvanceWorkflowEnabled(facilityId) {
    return Boolean(this.getEffectiveWorkflow('ADVANCE_PAYMENT_APPLICABILITY', facilityId).is_enabled);
  },

  getFacilities() {
    const plants = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('plants') || []) : [];
    return plants.filter(p => p.is_active !== false && String(p.status || '').toLowerCase() !== 'inactive');
  },

  async loadAll(facilityId) {
    const facId = facilityId || this.selectedFacilityId || 'ORG_DEFAULT';
    this.isLoading = true;
    try {
      const res = await fetch(`/api/workflows?facility_id=${encodeURIComponent(facId)}`);
      if (res.ok) {
        const data = await res.json();
        this.definitions = data.definitions || [];
        this.configurations = data.configurations || [];
        if (data.effective) {
          this.effectiveCache[facId] = data.effective;
          this.saveCache();
        }
      }
    } catch (err) {
      console.warn('[WorkflowManagement] Load error:', err.message);
    } finally {
      this.isLoading = false;
    }
  },

  async renderTab(container) {
    const target = container || document.getElementById('org-location-tab-content');
    if (!target) return '';

    target.innerHTML = `<div style="padding: 36px; text-align: center; color: var(--text-muted);">Loading Workflow Management configuration...</div>`;
    await this.loadAll(this.selectedFacilityId);
    target.innerHTML = this.buildHtml();
    return target.innerHTML;
  },

  refreshUI() {
    const target = document.getElementById('org-location-tab-content');
    if (target) target.innerHTML = this.buildHtml();
  },

  async onFacilityScopeChange(val) {
    this.selectedFacilityId = val || 'ORG_DEFAULT';
    await this.loadAll(this.selectedFacilityId);
    this.refreshUI();
  },

  getWorkingConfig(code) {
    const facId = this.selectedFacilityId || 'ORG_DEFAULT';
    const def = this.definitions.find(d => d.workflow_code === code) || {};
    const facCfg = facId !== 'ORG_DEFAULT'
      ? this.configurations.find(c => c.workflow_code === code && String(c.facility_id) === String(facId))
      : null;
    const orgCfg = this.configurations.find(c => c.workflow_code === code && c.facility_id === 'ORG_DEFAULT');
    const chosen = facCfg || orgCfg;

    return {
      is_enabled: chosen ? Boolean(chosen.is_enabled) : Boolean(def.default_enabled !== false),
      config: { ...(def.default_config || {}), ...(chosen?.config_json || {}) },
      has_facility_override: Boolean(facCfg),
      source: facCfg ? 'FACILITY' : (orgCfg ? 'ORGANIZATION' : 'DEFAULT'),
      updated_by: chosen?.updated_by || 'System',
      updated_at: chosen?.updated_at || def.updated_at
    };
  },

  async saveWorkflowConfig(code) {
    const facId = this.selectedFacilityId || 'ORG_DEFAULT';
    const masterToggle = document.getElementById(`wf-toggle-${code}`);
    const isEnabled = masterToggle ? masterToggle.checked : true;

    const current = this.getWorkingConfig(code);
    const newConfig = { ...current.config };

    if (code === 'GST_APPLICABILITY') {
      const partsEl = document.getElementById('wf-gst-on-parts');
      const labourEl = document.getElementById('wf-gst-on-labour');
      newConfig.gst_on_parts = partsEl ? partsEl.checked : true;
      newConfig.gst_on_labour = labourEl ? labourEl.checked : true;
      newConfig.apply_parts_gst_to_counter_sales = true;
    } else if (code === 'ADVANCE_PAYMENT_APPLICABILITY') {
      const multiEl = document.getElementById('wf-adv-multiple');
      const blockEl = document.getElementById('wf-adv-block-billed');
      newConfig.allow_multiple_advances = multiEl ? multiEl.checked : true;
      newConfig.block_after_billed = blockEl ? blockEl.checked : true;
      newConfig.keep_balance_scope = 'VEHICLE_NUMBER';
      newConfig.immediate_refund = true;
    }

    const updatedBy = (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Admin';

    try {
      const res = await fetch(`/api/workflows/${encodeURIComponent(code)}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          facility_id: facId,
          is_enabled: isEnabled,
          config_json: newConfig,
          updated_by: updatedBy
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.showToast) window.showToast(data.error || 'Failed to save workflow configuration', 'error');
        return;
      }

      await this.loadAll(facId);
      // Also refresh cache for active global plant if different
      if (window.State && window.State.selectedPlant && window.State.selectedPlant !== 'ALL') {
        await this.fetchEffectiveWorkflows(window.State.selectedPlant);
      }
      await this.fetchEffectiveWorkflows('ORG_DEFAULT');

      this.refreshUI();
      if (window.showToast) window.showToast(`${code.replace(/_/g, ' ')} saved successfully.`, 'success');
    } catch (err) {
      if (window.showToast) window.showToast('Error saving workflow: ' + err.message, 'error');
    }
  },

  async resetFacilityOverride(code) {
    const facId = this.selectedFacilityId;
    if (!facId || facId === 'ORG_DEFAULT') return;

    try {
      const res = await fetch(`/api/workflows/${encodeURIComponent(code)}/config?facility_id=${encodeURIComponent(facId)}`, {
        method: 'DELETE'
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        if (window.showToast) window.showToast(d.error || 'Failed to reset override', 'error');
        return;
      }
      await this.loadAll(facId);
      this.refreshUI();
      if (window.showToast) window.showToast('Facility override removed. Reverted to Organization Default.', 'info');
    } catch (err) {
      if (window.showToast) window.showToast('Error resetting override: ' + err.message, 'error');
    }
  },

  onMasterTogglePreview(code) {
    const masterEl = document.getElementById(`wf-toggle-${code}`);
    const subBox = document.getElementById(`wf-suboptions-${code}`);
    const disabledNote = document.getElementById(`wf-disabled-note-${code}`);
    if (!masterEl) return;
    const enabled = masterEl.checked;
    if (subBox) subBox.style.display = enabled ? 'block' : 'none';
    if (disabledNote) disabledNote.style.display = enabled ? 'none' : 'block';
  },

  openNewWorkflowModal() {
    this.showNewWorkflowModal = true;
    this.refreshUI();
  },

  closeNewWorkflowModal() {
    this.showNewWorkflowModal = false;
    this.refreshUI();
  },

  async submitNewWorkflow(e) {
    if (e) e.preventDefault();
    const code = (document.getElementById('new-wf-code')?.value || '').trim().toUpperCase();
    const name = (document.getElementById('new-wf-name')?.value || '').trim();
    const category = (document.getElementById('new-wf-category')?.value || 'CUSTOM_WORKFLOW').trim();
    const description = (document.getElementById('new-wf-desc')?.value || '').trim();
    const defaultEnabled = document.getElementById('new-wf-enabled')?.checked !== false;

    if (!code || !name) {
      if (window.showToast) window.showToast('Workflow Code and Name are required.', 'warning');
      return;
    }

    const createdBy = (window.State && window.State.currentUser && (window.State.currentUser.name || window.State.currentUser.username)) || 'Admin';

    try {
      const res = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow_code: code,
          workflow_name: name,
          category,
          description,
          default_enabled: defaultEnabled,
          created_by: createdBy
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (window.showToast) window.showToast(data.error || 'Failed to define workflow', 'error');
        return;
      }
      this.showNewWorkflowModal = false;
      await this.loadAll(this.selectedFacilityId);
      this.refreshUI();
      if (window.showToast) window.showToast(`Workflow "${name}" defined and ready to configure.`, 'success');
    } catch (err) {
      if (window.showToast) window.showToast('Error defining workflow: ' + err.message, 'error');
    }
  },

  buildHtml() {
    const facilities = this.getFacilities();
    const facOptions = facilities.map(f =>
      `<option value="${f.id}" ${String(this.selectedFacilityId) === String(f.id) ? 'selected' : ''}>🏢 ${f.name} (${f.code || f.id})</option>`
    ).join('');

    const scopeLabel = this.selectedFacilityId === 'ORG_DEFAULT'
      ? 'Organization Default (Applies to all facilities unless overridden)'
      : `Facility Override: ${(facilities.find(f => String(f.id) === String(this.selectedFacilityId)) || {}).name || this.selectedFacilityId}`;

    const cardsHtml = this.definitions.map(def => this.buildWorkflowCard(def)).join('');

    return `
      <div class="module-header-bar" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:18px;">
        <div>
          <h2 style="margin:0; font-size:20px; font-weight:700; color:var(--text-primary);">⚡ Workflow Management</h2>
          <p style="margin:4px 0 0; font-size:13px; color:var(--text-secondary);">
            Define, enable, and configure operational workflows at Organization level or override per Facility/Branch.
          </p>
        </div>
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px; background:var(--bg-secondary, rgba(255,255,255,0.04)); padding:6px 10px; border-radius:8px; border:1px solid var(--border-color);">
            <span style="font-size:12px; font-weight:600; color:var(--text-secondary);">Scope:</span>
            <select class="form-control form-control-sm" style="min-width:240px;" onchange="window.WorkflowManagementModule.onFacilityScopeChange(this.value)">
              <option value="ORG_DEFAULT" ${this.selectedFacilityId === 'ORG_DEFAULT' ? 'selected' : ''}>🌐 Organization Default (Global)</option>
              ${facOptions}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" onclick="window.WorkflowManagementModule.openNewWorkflowModal()">+ Define New Workflow</button>
        </div>
      </div>

      <div style="padding:10px 14px; border-radius:8px; background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.25); color:var(--text-primary); font-size:12.5px; margin-bottom:18px; display:flex; justify-content:space-between; align-items:center;">
        <span><strong>Active Editing Scope:</strong> ${scopeLabel}</span>
        <span style="color:var(--text-secondary);">Changes take effect immediately on Job Card &amp; Billing screens.</span>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap:18px;">
        ${cardsHtml || '<div style="padding:30px; text-align:center; color:var(--text-muted);">No workflows defined.</div>'}
      </div>

      ${this.showNewWorkflowModal ? this.buildNewWorkflowModal() : ''}
    `;
  },

  buildWorkflowCard(def) {
    const code = def.workflow_code;
    const state = this.getWorkingConfig(code);
    const isGst = code === 'GST_APPLICABILITY';
    const isAdv = code === 'ADVANCE_PAYMENT_APPLICABILITY';

    const badgeColor = state.is_enabled ? '#10b981' : '#ef4444';
    const badgeText = state.is_enabled ? 'ENABLED' : 'DISABLED';

    const sourceBadge = state.source === 'FACILITY'
      ? `<span style="font-size:11px; padding:2px 8px; border-radius:999px; background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.35);">Facility Override</span>`
      : `<span style="font-size:11px; padding:2px 8px; border-radius:999px; background:rgba(59,130,246,0.12); color:#60a5fa; border:1px solid rgba(59,130,246,0.3);">Org Default</span>`;

    let subOptionsHtml = '';
    if (isGst) {
      const gstParts = state.config.gst_on_parts !== false;
      const gstLabour = state.config.gst_on_labour !== false;
      subOptionsHtml = `
        <div id="wf-suboptions-${code}" style="display:${state.is_enabled ? 'block' : 'none'}; margin-top:14px; padding:14px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color);">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-secondary); margin-bottom:10px;">
            Independent GST Applicability Options
          </div>
          <label style="display:flex; align-items:flex-start; gap:10px; padding:8px 0; cursor:pointer; border-bottom:1px solid rgba(255,255,255,0.06);">
            <input type="checkbox" id="wf-gst-on-parts" ${gstParts ? 'checked' : ''} style="margin-top:3px; width:16px; height:16px;">
            <div>
              <div style="font-weight:600; font-size:13.5px; color:var(--text-primary);">1. GST Applicable on Parts</div>
              <div style="font-size:12px; color:var(--text-secondary);">Calculates item-wise GST as configured in Item Master (applies to Job Card Bills &amp; Counter Sales).</div>
            </div>
          </label>
          <label style="display:flex; align-items:flex-start; gap:10px; padding:10px 0 2px; cursor:pointer;">
            <input type="checkbox" id="wf-gst-on-labour" ${gstLabour ? 'checked' : ''} style="margin-top:3px; width:16px; height:16px;">
            <div>
              <div style="font-weight:600; font-size:13.5px; color:var(--text-primary);">2. GST Applicable on Labour</div>
              <div style="font-size:12px; color:var(--text-secondary);">Calculates GST on labour charges using the service-specific <code>tax_rate</code> configured in Service Master.</div>
            </div>
          </label>
        </div>
        <div id="wf-disabled-note-${code}" style="display:${state.is_enabled ? 'none' : 'block'}; margin-top:14px; padding:10px 12px; border-radius:8px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); font-size:12.5px; color:#fca5a5;">
          Master workflow is disabled: GST is turned off (0%) for both <strong>Parts</strong> and <strong>Labour</strong> across Job Card &amp; Counter Sales billing.
        </div>
      `;
    } else if (isAdv) {
      const allowMulti = state.config.allow_multiple_advances !== false;
      const blockBilled = state.config.block_after_billed !== false;
      subOptionsHtml = `
        <div id="wf-suboptions-${code}" style="display:${state.is_enabled ? 'block' : 'none'}; margin-top:14px; padding:14px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color);">
          <div style="font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-secondary); margin-bottom:10px;">
            Advance Payment Rules
          </div>
          <label style="display:flex; align-items:flex-start; gap:10px; padding:6px 0; cursor:pointer; border-bottom:1px solid rgba(255,255,255,0.06);">
            <input type="checkbox" id="wf-adv-multiple" ${allowMulti ? 'checked' : ''} style="margin-top:3px; width:16px; height:16px;">
            <div>
              <div style="font-weight:600; font-size:13.5px; color:var(--text-primary);">Allow Multiple Advance Receipts</div>
              <div style="font-size:12px; color:var(--text-secondary);">Each advance collection generates a separate receipt linked to Customer &amp; Vehicle / Job Card.</div>
            </div>
          </label>
          <label style="display:flex; align-items:flex-start; gap:10px; padding:8px 0 4px; cursor:pointer;">
            <input type="checkbox" id="wf-adv-block-billed" ${blockBilled ? 'checked' : ''} style="margin-top:3px; width:16px; height:16px;">
            <div>
              <div style="font-weight:600; font-size:13.5px; color:var(--text-primary);">Block Collection After Bill / Delivery</div>
              <div style="font-size:12px; color:var(--text-secondary);">Hides/disables Collect Advance once Job Card is Billed, Settled, or Vehicle Delivered.</div>
            </div>
          </label>
          <div style="margin-top:8px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.1); font-size:12px; color:var(--text-secondary); display:flex; gap:16px; flex-wrap:wrap;">
            <span>🔗 Retained Balance Scope: <strong>Vehicle Number</strong></span>
            <span>💸 Refund Processing: <strong>Immediate (Cashier)</strong></span>
          </div>
        </div>
        <div id="wf-disabled-note-${code}" style="display:${state.is_enabled ? 'none' : 'block'}; margin-top:14px; padding:10px 12px; border-radius:8px; background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.3); font-size:12.5px; color:#fca5a5;">
          Advance Payment workflow is disabled: <strong>Collect Advance</strong> button and advance adjustment controls are hidden from Job Card List and Bill Settlement.
        </div>
      `;
    }

    return `
      <div class="card" style="padding:18px; border:1px solid var(--border-color); border-radius:12px; background:var(--bg-card, rgba(255,255,255,0.02)); display:flex; flex-direction:column; justify-content:space-between;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
            <div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <h3 style="margin:0; font-size:16px; font-weight:700; color:var(--text-primary);">${def.workflow_name}</h3>
                ${sourceBadge}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px; font-family:monospace;">${code} • ${def.category}</div>
            </div>
            <label style="display:flex; align-items:center; gap:8px; cursor:pointer; user-select:none;">
              <input type="checkbox" id="wf-toggle-${code}" ${state.is_enabled ? 'checked' : ''} onchange="window.WorkflowManagementModule.onMasterTogglePreview('${code}')" style="width:18px; height:18px;">
              <span style="font-size:12px; font-weight:700; color:${badgeColor};">${badgeText}</span>
            </label>
          </div>
          <p style="margin:10px 0 0; font-size:13px; color:var(--text-secondary); line-height:1.45;">
            ${def.description || ''}
          </p>
          ${subOptionsHtml}
        </div>

        <div style="margin-top:16px; padding-top:12px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
          <div style="font-size:11.5px; color:var(--text-muted);">
            Last updated by <strong>${state.updated_by || 'System'}</strong>
          </div>
          <div style="display:flex; gap:8px;">
            ${this.selectedFacilityId !== 'ORG_DEFAULT' && state.has_facility_override
              ? `<button class="btn btn-secondary btn-sm" onclick="window.WorkflowManagementModule.resetFacilityOverride('${code}')">Reset to Org Default</button>`
              : ''}
            <button class="btn btn-primary btn-sm" onclick="window.WorkflowManagementModule.saveWorkflowConfig('${code}')">Save Workflow</button>
          </div>
        </div>
      </div>
    `;
  },

  buildNewWorkflowModal() {
    return `
      <div class="modal-backdrop" style="position:fixed; inset:0; background:rgba(0,0,0,0.65); display:flex; align-items:center; justify-content:center; z-index:9999;">
        <div class="modal-content" style="width:100%; max-width:500px; background:var(--bg-card, #1e293b); border:1px solid var(--border-color); border-radius:12px; padding:22px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
            <h3 style="margin:0; font-size:17px; font-weight:700;">Define New Workflow</h3>
            <button class="btn btn-sm btn-secondary" onclick="window.WorkflowManagementModule.closeNewWorkflowModal()">✕</button>
          </div>
          <form onsubmit="window.WorkflowManagementModule.submitNewWorkflow(event)">
            <div style="margin-bottom:12px;">
              <label style="display:block; font-size:12.5px; font-weight:600; margin-bottom:4px;">Workflow Code *</label>
              <input type="text" id="new-wf-code" class="form-control form-control-sm" placeholder="e.g. DISCOUNT_APPROVAL_WORKFLOW" required>
            </div>
            <div style="margin-bottom:12px;">
              <label style="display:block; font-size:12.5px; font-weight:600; margin-bottom:4px;">Workflow Name *</label>
              <input type="text" id="new-wf-name" class="form-control form-control-sm" placeholder="e.g. Discount Approval Workflow" required>
            </div>
            <div style="margin-bottom:12px;">
              <label style="display:block; font-size:12.5px; font-weight:600; margin-bottom:4px;">Category</label>
              <select id="new-wf-category" class="form-control form-control-sm">
                <option value="TAXATION_AND_BILLING">Taxation &amp; Billing</option>
                <option value="BILLING_AND_COLLECTIONS">Billing &amp; Collections</option>
                <option value="WORKSHOP_OPERATIONS">Workshop Operations</option>
                <option value="CUSTOM_WORKFLOW">Custom Workflow</option>
              </select>
            </div>
            <div style="margin-bottom:12px;">
              <label style="display:block; font-size:12.5px; font-weight:600; margin-bottom:4px;">Description</label>
              <textarea id="new-wf-desc" class="form-control form-control-sm" rows="3" placeholder="Describe what this workflow controls..."></textarea>
            </div>
            <label style="display:flex; align-items:center; gap:8px; margin-bottom:16px; cursor:pointer;">
              <input type="checkbox" id="new-wf-enabled" checked style="width:16px; height:16px;">
              <span style="font-size:13px;">Enable workflow by default</span>
            </label>
            <div style="display:flex; justify-content:flex-end; gap:10px;">
              <button type="button" class="btn btn-secondary btn-sm" onclick="window.WorkflowManagementModule.closeNewWorkflowModal()">Cancel</button>
              <button type="submit" class="btn btn-primary btn-sm">Create Workflow</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }
};

window.WorkflowManagementModule.initCache();
