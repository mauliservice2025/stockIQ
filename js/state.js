/* ==========================================================================
   ENTERPRISE ISCM - CENTRAL REACTIVE STATE STORE & SESSION CONTEXT
   Manages Multi-Tenant Facility Scoping, User Session, RBAC & UI Dialogs
   ========================================================================== */

class AppState {
  constructor() {
    this.currentPlantId = localStorage.getItem('ISCM_PLANT_ID') || 'PLANT-01';
    this.currentWarehouseId = 'ALL';
    this.currentUserId = localStorage.getItem('ISCM_CURRENT_USER_ID') || 'USR-001';
    this.isLoggedIn = localStorage.getItem('ISCM_LOGGED_IN') !== 'false';
    this.activeRoute = 'dashboard';
    this.subscribers = new Set();
  }

  logout() {
    const user = this.getCurrentUser();
    if (user && window.DB && typeof window.DB.logAudit === 'function') {
      window.DB.logAudit('LOGOUT_SUCCESS', 'Security', user.id, `User ${user.username} logged out of application`);
    }
    this.isLoggedIn = false;
    localStorage.setItem('ISCM_LOGGED_IN', 'false');
    this.notify();
    window.dispatchEvent(new CustomEvent('iscm:logout'));
  }

  login(userId, chosenPlantId) {
    this.isLoggedIn = true;
    localStorage.setItem('ISCM_LOGGED_IN', 'true');
    this.currentUserId = userId;
    localStorage.setItem('ISCM_CURRENT_USER_ID', userId);

    const user = this.getCurrentUser();
    const effectivePlant = chosenPlantId || (user && user.selected_branch_id) || (user && user.plant_id && user.plant_id !== 'ALL' ? user.plant_id : this.currentPlantId) || 'PLANT-01';
    if (effectivePlant && typeof this.setPlant === 'function') {
      this.setPlant(effectivePlant);
    }
    this.notify();
    window.dispatchEvent(new CustomEvent('iscm:login', { detail: { user } }));
    window.dispatchEvent(new CustomEvent('iscm:user-simulated', { detail: { user } }));

    if (window.App && typeof window.App.updateHeaderProfileInfo === 'function') {
      window.App.updateHeaderProfileInfo();
    }
    if (window.App && typeof window.App.filterSidebarByPermissions === 'function') {
      window.App.filterSidebarByPermissions();
    }

    // Mandatory First Login Force Change Password Check
    if (user && user.must_change_password && window.UserManagementModule && window.UserManagementModule.showForceChangePasswordModal) {
      setTimeout(() => {
        window.UserManagementModule.showForceChangePasswordModal(userId);
      }, 250);
    }
    return user;
  }

  subscribe(callback) {
    this.subscribers.add(callback);
    return () => this.subscribers.delete(callback);
  }

  notify() {
    this.subscribers.forEach(cb => cb(this));
  }

  get currentUser() {
    const u = this.getCurrentUser();
    if (!u) {
      return {
        id: 'USR-001',
        name: 'Pravin Patil',
        username: 'p.patil',
        full_name: 'Pravin Patil',
        role: 'ROLE-ADMIN',
        primary_role: 'ROLE-ADMIN'
      };
    }
    return {
      ...u,
      name: u.full_name || u.display_name || u.employee_name || u.username || 'User',
      role: u.primary_role
    };
  }

  getCurrentUser() {
    if (!window.DB) return null;
    let user = window.DB.getById('users', this.currentUserId);
    if (!user) {
      const allUsers = window.DB.getAll('users') || [];
      const targetId = (this.currentUserId || '').toLowerCase();
      user = allUsers.find(u => 
        (u.id && u.id.toLowerCase() === targetId) ||
        (u.username && u.username.toLowerCase() === targetId)
      );
    }
    // Check INITIAL_DATA as fallback if DB is still synchronizing
    if (!user && typeof INITIAL_DATA !== 'undefined' && Array.isArray(INITIAL_DATA.users)) {
      const targetId = (this.currentUserId || '').toLowerCase();
      user = INITIAL_DATA.users.find(u => 
        (u.id && u.id.toLowerCase() === targetId) ||
        (u.username && u.username.toLowerCase() === targetId)
      );
      if (user && window.DB && typeof window.DB.upsert === 'function') {
        window.DB.upsert('users', user);
      }
    }
    // Only fall back to USR-001 if no user exists or if currentUserId was not provided
    if (!user) {
      if (!this.currentUserId) {
        user = window.DB.getById('users', 'USR-001');
        this.currentUserId = 'USR-001';
        localStorage.setItem('ISCM_CURRENT_USER_ID', 'USR-001');
      } else {
        user = window.DB.getById('users', 'USR-001');
      }
    }
    if (user) {
      return user;
    }
    const users = window.DB.getAll('users') || [];
    return users[0] || {
      id: 'USR-001',
      username: 'p.patil',
      full_name: 'Pravin Patil',
      primary_role: 'ROLE-ADMIN',
      status: 'ACTIVE'
    };
  }

  switchSimulatedUser(userId) {
    const user = window.DB.getById('users', userId);
    if (!user) return;
    this.currentUserId = userId;
    localStorage.setItem('ISCM_CURRENT_USER_ID', userId);

    const role = window.DB.getById('roles', user.primary_role) || { name: user.primary_role };
    
    if (user.status !== 'ACTIVE') {
      this.showToast(`Switched Persona to: ${user.full_name} (${role.name || user.primary_role}) - ⚠️ Account Status is ${user.status}`, 'error');
    } else {
      this.showToast(`Switched Persona to: ${user.full_name} (${role.name || user.primary_role})`, 'success');
    }

    this.notify();
    window.dispatchEvent(new CustomEvent('iscm:user-simulated', { detail: { user } }));

    if (window.App && typeof window.App.updateHeaderProfileInfo === 'function') {
      window.App.updateHeaderProfileInfo();
    }
    if (window.App && typeof window.App.filterSidebarByPermissions === 'function') {
      window.App.filterSidebarByPermissions();
    }

    // Mandatory First Login Force Change Password Check
    if (user.must_change_password && window.UserManagementModule && window.UserManagementModule.showForceChangePasswordModal) {
      setTimeout(() => {
        window.UserManagementModule.showForceChangePasswordModal(userId);
      }, 250);
    }
  }

  /* =========================================================================
     RBAC & PERMISSION EVALUATION ENGINE (BRD §10, §11, §12, §43)
     Evaluates User -> Role -> Module/Function -> 15 Granular Actions
     ========================================================================= */
  hasPermission(permCode, action = 'VIEW') {
    const user = this.getCurrentUser();
    if (!user) return false;

    // Self-healing: USR-001 (Pravin Patil) is always ACTIVE
    if (user.id === 'USR-001' && user.status !== 'ACTIVE') {
      user.status = 'ACTIVE';
      if (window.DB) window.DB.update('users', 'USR-001', { status: 'ACTIVE' });
    }

    // Inactive, locked, or expired accounts are denied all operations (BRD §7 & §43)
    if (user.status !== 'ACTIVE') {
      return false;
    }

    // Self-approval is OFF by default even for Admin/Owner unless explicitly permitted via role_permissions (COR-01 / ALN-03)
    const isSelfApproveCheck = (String(permCode || '').toUpperCase() === 'HR_SELF_APPROVE');

    // Developer / root system owner fallback account (USR-001 / Pravin Patil) and System Admin roles have universal unrestricted access
    const uName = (user.username || '').toUpperCase();
    if (!isSelfApproveCheck && (
      user.id === 'USR-001' || 
      user.username === 'p.patil' ||
      uName === 'PRAVINP' ||
      uName === 'PRAVIN' ||
      user.primary_role === 'ROLE-ADMIN' ||
      user.primary_role_id === 'ROLE-ADMIN'
    )) {
      // System Admin (technical role) cannot approve HR monthly closure/business approvals (PM-02 / UAT-66)
      const isPureTechAdmin = (user.primary_role === 'ROLE-ADMIN' || user.primary_role_id === 'ROLE-ADMIN') &&
        user.id !== 'USR-001' && user.primary_role !== 'ROLE-OWNER' && user.primary_role !== 'ROLE-HR-MGR';
      const businessApproveCodes = ['HR_MONTH_APPROVE', 'HR_MONTH_LOCK', 'HR_MONTH_REOPEN', 'HR_MANUAL_ATTENDANCE_APPROVE'];
      if (isPureTechAdmin && businessApproveCodes.includes(String(permCode || '').toUpperCase())) {
        return false;
      }
      return true;
    }

    const rolePerms = window.DB.getAll('role_permissions') || [];
    const normalizedAction = action.toLowerCase(); // 'view', 'add', 'edit', 'delete', 'submit', 'approve', etc.
    
    // Gather ONLY candidate role IDs directly assigned to this user (never from user_type or foreign roles)
    const assignedRoles = new Set();
    if (user.primary_role) {
      assignedRoles.add(user.primary_role);
    } else if (user.primary_role_id) {
      assignedRoles.add(user.primary_role_id);
    }
    if (user.role && (!user.primary_role || user.role === user.primary_role)) assignedRoles.add(user.role);
    if (Array.isArray(user.secondary_roles)) user.secondary_roles.forEach(r => assignedRoles.add(r));
    if (Array.isArray(user.assigned_roles)) user.assigned_roles.forEach(r => assignedRoles.add(r));
    if (Array.isArray(user.roles)) user.roles.forEach(r => assignedRoles.add(r));

    // Map role ID to role Code and vice-versa (e.g. ROLE-STORE-MGR <-> STORE_MGR, ROLE-001 <-> 001)
    const allRoles = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('roles') || []) : [];
    const candidateRoleIds = [...assignedRoles];
    for (const rid of assignedRoles) {
      const foundRole = allRoles.find(r => r.id === rid || r.code === rid);
      if (foundRole) {
        if (foundRole.id && !candidateRoleIds.includes(foundRole.id)) candidateRoleIds.push(foundRole.id);
        if (foundRole.code && !candidateRoleIds.includes(foundRole.code)) candidateRoleIds.push(foundRole.code);
      }
    }

    if (!isSelfApproveCheck && (
      candidateRoleIds.includes('ROLE-ADMIN') || 
      candidateRoleIds.includes('SYSTEM_ADMIN') ||
      candidateRoleIds.includes('ROLE-OWNER')
    )) {
      const isPureTechAdmin = (candidateRoleIds.includes('ROLE-ADMIN') || candidateRoleIds.includes('SYSTEM_ADMIN')) &&
        !candidateRoleIds.includes('ROLE-OWNER') && !candidateRoleIds.includes('ROLE-HR-MGR');
      const businessApproveCodes = ['HR_MONTH_APPROVE', 'HR_MONTH_LOCK', 'HR_MONTH_REOPEN', 'HR_MANUAL_ATTENDANCE_APPROVE'];
      if (isPureTechAdmin && businessApproveCodes.includes(String(permCode || '').toUpperCase())) {
        return false;
      }
      return true;
    }

    // Check direct matching on sub-module permCode
    let mapping = null;
    for (const rid of candidateRoleIds) {
      mapping = rolePerms.find(rp => 
        rp.role_id === rid && 
        (rp.perm_code === permCode || rp.perm_code === permCode.toUpperCase())
      );
      if (mapping) break;
    }

    if (mapping) {
      return !!mapping[normalizedAction];
    }

    // If no specific sub-module entry found, check category fallback
    if (!mapping) {
      const aliasMap = {
        'PLANNING': 'REQUISITIONS',
        'WAREHOUSE_MAP': 'PUTAWAY',
        'BOM': 'PRODUCTION',
        'QA_INSPECTION': 'QUALITY',
        'QUARANTINE': 'QUALITY',
        'AUDIT': 'REPORTS',
        'SEC_DASHBOARD': 'USER_MANAGEMENT',
        'USER_MASTER': 'USER_MANAGEMENT',
        'USER_ACCESS': 'USER_MANAGEMENT',
        'ROLE_MASTER': 'USER_MANAGEMENT',
        'PERMISSIONS': 'USER_MANAGEMENT',
        'ROLE_PERM_MAP': 'USER_MANAGEMENT',
        'APPROVAL_LIMITS': 'USER_MANAGEMENT',
        'PASSWORD_POLICY': 'USER_MANAGEMENT',
        'LOGIN_SECURITY': 'USER_MANAGEMENT',
        'SESSIONS': 'USER_MANAGEMENT',
        'LOGIN_HISTORY': 'USER_MANAGEMENT',
        'ACCESS_REPORTS': 'USER_MANAGEMENT',
        'USER_ACTIVITY': 'USER_MANAGEMENT',
        // Store & Inventory sub-modules
        'STORE_MASTER': 'INVENTORY',
        'STORE_CATEGORY_MAP': 'INVENTORY',
        'STORE_VEHICLE_COMPAT': 'INVENTORY',
        'STORE_TX_PR': 'REQUISITIONS',
        'STORE_TX_PO': 'ORDERS',
        'STORE_TX_GRN': 'GRN',
        'STORE_TX_PURCHASE_RETURN': 'RETURNS',
        'STORE_TX_MATERIAL_ISSUE': 'INVENTORY',
        'STORE_TX_MATERIAL_RETURN': 'RETURNS',
        'STORE_TX_JOB_CARD_ISSUE': 'INVENTORY',
        'STORE_TX_JOB_CARD_RETURN': 'RETURNS',
        'JOB_CARDS': 'STORE_TX_JOB_CARD_ISSUE',
        'JOB_CARD': 'STORE_TX_JOB_CARD_ISSUE',
        'BILLING_DASHBOARD': 'STORE_TX_JOB_CARD_ISSUE',
        'BILLING': 'STORE_TX_JOB_CARD_ISSUE',
        'BILLING_ESTIMATES': 'STORE_TX_JOB_CARD_ISSUE',
        'ESTIMATES': 'STORE_TX_JOB_CARD_ISSUE',
        'DRAFT_BILLS': 'STORE_TX_JOB_CARD_ISSUE',
        'FINAL_BILLS': 'STORE_TX_JOB_CARD_ISSUE',
        'BILL_LIST': 'STORE_TX_JOB_CARD_ISSUE',
        'CUSTOMER_BILLING': 'STORE_TX_JOB_CARD_ISSUE',
        'VEHICLE_DELIVERY': 'STORE_TX_JOB_CARD_ISSUE',
        'CHANGE_NEXT_SERVICE_DATE': 'VEHICLE_DELIVERY',
        'CUSTOMER_REMINDERS': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_DASHBOARD': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_CONFIG': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_PROCESS': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_HISTORY': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_REPORTS': 'STORE_TX_JOB_CARD_ISSUE',
        'REMINDER_TEMPLATES': 'STORE_TX_JOB_CARD_ISSUE',
        'STORE_TX_STOCK_ADJUSTMENT': 'ADJUSTMENTS',
        'STOCK_ADJUSTMENT': 'ADJUSTMENTS',
        'STOCK_ADJUSTMENTS': 'ADJUSTMENTS',
        'STORE_TX_STOCK_RESERVATION': 'INVENTORY',
        'STORE_TX_WALK_IN_SALE': 'DISPATCH',
        'STORE_TX_COUNTER_SALE': 'DISPATCH',
        'STORE_TX_SALES_RETURN': 'RETURNS',
        'STORE_TX_INTER_BRANCH': 'TRANSFERS',
        'STORE_TX_BIN_TRANSFER': 'PUTAWAY',
        'STORE_TX_OPENING_STOCK': 'INVENTORY',
        'STORE_TX_QUARANTINE': 'QUALITY',
        'STORE_TX_QUALITY_INSP': 'QUALITY',
        'STORE_STOCK_LEDGER': 'INVENTORY',
        'OPENING_BALANCE': 'INVENTORY',
        'RECEIVE_TRANSFERS': 'TRANSFERS',
        'RECEIVE_STOCK_TRANSFER': 'TRANSFERS',
        'STOCK_TRANSFER': 'TRANSFERS',
        'STOCK_BALANCES': 'INVENTORY',
        // Organization & Location sub-modules
        'ORG_MASTER': 'MASTERS',
        'BRANCH_MASTER': 'MASTERS',
        'SUPPLIER_MASTER': 'MASTERS',
        'DOC_PRINT_CONFIG_MASTER': 'MASTERS',
        'DOCUMENT_PRINT_CONFIG_MASTER': 'MASTERS',
        'FINANCIAL_CALENDAR_MASTER': 'MASTERS',
        'DOC_SERIES_MASTER': 'MASTERS',
        'HOLIDAY_MASTER': 'MASTERS',
        'LOC_MASTER': 'MASTERS',
        'RACK_MASTER': 'MASTERS',
        'SHELF_MASTER': 'MASTERS',
        'BIN_MASTER': 'MASTERS',
        // HR Module sub-modules (BRD Section 3.9)
        'HR_EMPLOYEE_VIEW': 'HR_EMPLOYEES',
        'HR_EMPLOYEE_MANAGE': 'HR_EMPLOYEES',
        'HR_ATTENDANCE_VIEW_TEAM': 'HR_DAILY_REGISTER',
        'HR_CORRECTION_APPROVE': 'HR_CORRECTIONS',
        'HR_MANUAL_ATTENDANCE_CREATE': 'HR_CORRECTIONS',
        'HR_MANUAL_ATTENDANCE_APPROVE': 'HR_CORRECTIONS',
        'HR_LEAVE_APPROVE': 'HR_LEAVE',
        'HR_OVERTIME_APPROVE': 'HR_OVERTIME',
        'HR_SHIFT_ASSIGN': 'HR_SHIFTS_ROSTERS',
        'HR_MONTH_APPROVE': 'HR_MONTH_CLOSE',
        'HR_MONTH_LOCK': 'HR_MONTH_CLOSE',
        'HR_MONTH_REOPEN': 'HR_MONTH_CLOSE',
        'HR_REPORT_EXPORT': 'HR_REPORTS'
      };
      let catCode = aliasMap[permCode];
      let depth = 0;
      while (catCode && !mapping && depth < 3) {
        for (const rid of candidateRoleIds) {
          mapping = rolePerms.find(rp => 
            rp.role_id === rid && 
            (rp.perm_code === catCode || rp.perm_code === catCode.toUpperCase())
          );
          if (mapping) break;
        }
        if (mapping) break;
        catCode = aliasMap[catCode];
        depth++;
      }
    }

    if (!mapping) return false;
    return !!mapping[normalizedAction];
  }

  canAccessPlant(plantId) {
    if (!plantId || plantId === 'ALL') return true;
    const user = this.getCurrentUser();
    if (!user) return false;
    if (user.status !== 'ACTIVE') return false;
    if (
      user.id === 'USR-001' || 
      user.username === 'p.patil' || 
      user.username === 'PRAVINP' ||
      user.plant_id === 'ALL'
    ) return true;

    if (user.plant_id === plantId || user.selected_branch_id === plantId) return true;
    if (Array.isArray(user.assigned_plants) && (user.assigned_plants.includes('ALL') || user.assigned_plants.includes(plantId))) {
      return true;
    }
    return false;
  }

  canAccessWarehouse(warehouseId, targetUser = null) {
    if (warehouseId === 'ALL') return true;
    const user = targetUser || this.getCurrentUser();
    if (!user) return false;
    if (user.status !== 'ACTIVE') return false;
    if (
      user.id === 'USR-001' || 
      user.username === 'p.patil' || 
      user.username === 'PRAVINP'
    ) return true;

    // 1. Explicit store assignment check on user profile
    if (Array.isArray(user.assigned_stores) && user.assigned_stores.length > 0) {
      if (user.assigned_stores.includes('ALL') || user.assigned_stores.includes(warehouseId)) {
        return true;
      }
      return false;
    }
    if (Array.isArray(user.assigned_warehouses) && user.assigned_warehouses.length > 0) {
      if (user.assigned_warehouses.includes('ALL') || user.assigned_warehouses.includes(warehouseId)) {
        return true;
      }
      return false;
    }
    if (user.warehouse_id && user.warehouse_id === warehouseId) {
      return true;
    }

    // 2. Scoped warehouse access collection check
    const accessList = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('user_warehouse_access') || []) : [];
    const userAccess = accessList.filter(wa => wa.user_id === user.id);
    if (userAccess.length > 0) {
      return userAccess.some(wa => wa.warehouse_id === warehouseId);
    }

    // 3. Fallback for root / unrestricted plant-level accounts
    if (user.plant_id === 'ALL') return true;

    return false;
  }

  canAccessStore(storeId, targetUser = null) {
    return this.canAccessWarehouse(storeId, targetUser);
  }

  getUserStores(targetUser = null) {
    const user = targetUser || this.getCurrentUser();
    const allStores = (window.DB && typeof window.DB.getAll === 'function') ? (window.DB.getAll('warehouses') || []) : [];
    if (!user) return allStores;
    if (user.id === 'USR-001' || user.username === 'p.patil' || user.username === 'PRAVINP') {
      return allStores;
    }
    return allStores.filter(s => this.canAccessWarehouse(s.id, user));
  }

  checkAmountApprovalLimit(transType, amount) {
    const user = this.getCurrentUser();
    if (!user) return false;
    if (
      user.id === 'USR-001' || 
      user.username === 'p.patil' ||
      user.username === 'PRAVINP'
    ) return true;

    const rules = window.DB.getAll('approval_authorities') || [];
    const userRule = rules.find(r => r.role_id === user.primary_role && r.transaction_type === transType);
    if (!userRule) return false;
    return amount <= userRule.max_amount;
  }

  validateSoDConflict(roleId1, roleId2) {
    return null;
  }

  showUnauthorizedAlert(message = 'You are not authorized to access this module or function.') {
    this.showModal({
      title: '🚫 Access Denied (RBAC Exception)',
      maxWidth: '460px',
      contentHtml: `
        <div style="text-align: center; padding: 10px 0 16px 0;">
          <div style="width: 54px; height: 54px; border-radius: 50%; background: rgba(239, 68, 68, 0.15); color: var(--color-danger); display: flex; align-items: center; justify-content: center; font-size: 26px; margin: 0 auto 16px auto;">
            🔒
          </div>
          <h3 style="font-size: 16.5px; font-weight: 700; color: var(--text-primary); margin-bottom: 8px;">
            Authorization Restriced
          </h3>
          <p style="font-size: 13px; color: var(--text-secondary); line-height: 1.5; margin: 0 auto; max-width: 380px;">
            ${message}
          </p>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-secondary" onclick="window.State.closeModal()">Acknowledge</button>
      `
    });
  }

  setPlant(plantId) {
    this.currentPlantId = plantId;
    localStorage.setItem('ISCM_PLANT_ID', plantId);
    this.currentWarehouseId = 'ALL';
    this.notify();
    window.dispatchEvent(new CustomEvent('iscm:facility-changed', { detail: { plantId } }));
  }

  setWarehouse(warehouseId) {
    this.currentWarehouseId = warehouseId;
    this.notify();
    window.dispatchEvent(new CustomEvent('iscm:warehouse-changed', { detail: { warehouseId } }));
  }

  getCurrentPlant() {
    return window.DB.getById('plants', this.currentPlantId) || { name: 'All Facilities', code: 'ALL' };
  }

  showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let iconSvg = '';
    if (type === 'success') {
      iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`;
    } else if (type === 'error') {
      iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-danger)" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
    } else if (type === 'warning') {
      iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    } else {
      iconSvg = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-info)" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    }

    toast.innerHTML = `
      ${iconSvg}
      <div class="toast-message">${message}</div>
      <button class="modal-close-btn" style="padding:2px;" onclick="this.parentElement.remove()">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

    container.appendChild(toast);
    setTimeout(() => {
      if (toast.parentElement) toast.remove();
    }, 4500);
  }

  showModal(optionsOrTitle, contentHtml, footerHtml, maxWidth = '750px', isFullScreen = false) {
    let title = '';
    let body = '';
    let footer = null;
    let width = '750px';
    let full = false;

    if (optionsOrTitle && typeof optionsOrTitle === 'object' && !(optionsOrTitle instanceof HTMLElement)) {
      this._modalOnClose = (typeof optionsOrTitle.onClose === 'function') ? optionsOrTitle.onClose : null;
      title = optionsOrTitle.title || '';
      body = optionsOrTitle.contentHtml || optionsOrTitle.content || optionsOrTitle.body || '';
      footer = optionsOrTitle.footerHtml !== undefined ? optionsOrTitle.footerHtml : (optionsOrTitle.footer !== undefined ? optionsOrTitle.footer : null);
      width = optionsOrTitle.maxWidth || '750px';
      full = !!optionsOrTitle.isFullScreen;
      var footerPadding = optionsOrTitle.footerPadding || null;
      var bodyPadding = optionsOrTitle.bodyPadding || null;
      var noScroll = !!optionsOrTitle.noScroll;
      var compactHeader = !!optionsOrTitle.compactHeader;
      var bodyStyle = optionsOrTitle.bodyStyle || null;
      var bodyFlex = optionsOrTitle.bodyFlex !== undefined ? !!optionsOrTitle.bodyFlex : full;
    } else {
      title = optionsOrTitle || '';
      body = contentHtml || '';
      footer = footerHtml !== undefined ? footerHtml : null;
      width = maxWidth || '750px';
      full = !!isFullScreen;
      var footerPadding = null;
      var bodyPadding = null;
      var noScroll = false;
      var compactHeader = false;
      var bodyStyle = null;
      var bodyFlex = full;
    }

    const overlay = document.getElementById('global-modal-overlay');
    const container = document.getElementById('global-modal-container');
    const titleEl = document.getElementById('global-modal-title');
    const bodyEl = document.getElementById('global-modal-body');
    const footerEl = document.getElementById('global-modal-footer');
    const maxBtn = document.getElementById('modal-maximize-btn');

    if (!overlay || !container) return;

    this.isModalFullscreen = !!full;
    if (this.isModalFullscreen) {
      container.classList.add('modal-fullscreen');
      overlay.classList.add('is-fullscreen');
      container.style.width = 'calc(100vw - 12px)';
      container.style.maxWidth = 'calc(100vw - 12px)';
      container.style.height = 'calc(100vh - 12px)';
      container.style.maxHeight = 'calc(100vh - 12px)';
      if (maxBtn) {
        maxBtn.innerHTML = '🗗';
        maxBtn.title = 'Restore Windowed Size';
      }
    } else {
      container.classList.remove('modal-fullscreen');
      overlay.classList.remove('is-fullscreen');
      container.style.width = '';
      container.style.maxWidth = width;
      container.style.height = '';
      container.style.maxHeight = '';
      if (maxBtn) {
        maxBtn.innerHTML = '🗖';
        maxBtn.title = 'Toggle Fullscreen View';
      }
    }

    if (titleEl) {
      titleEl.innerHTML = title;
      titleEl.style.flex = '1';
    }
    const headerEl = container.querySelector('.modal-header');
    if (headerEl) {
      if (compactHeader || noScroll) {
        headerEl.style.padding = '10px 18px';
      } else {
        headerEl.style.padding = '';
      }
    }
    if (bodyEl) {
      bodyEl.innerHTML = body;
      if (bodyPadding) {
        bodyEl.style.setProperty('padding', bodyPadding, 'important');
      } else {
        bodyEl.style.padding = '';
      }
      if (bodyFlex || full) {
        bodyEl.style.display = 'flex';
        bodyEl.style.flexDirection = 'column';
        bodyEl.style.minHeight = '0';
      } else {
        bodyEl.style.display = '';
        bodyEl.style.flexDirection = '';
        bodyEl.style.minHeight = '';
      }
      if (bodyStyle) {
        bodyEl.style.cssText += ';' + bodyStyle;
      }
      if (noScroll) {
        bodyEl.style.overflow = 'hidden';
      } else {
        bodyEl.style.overflow = '';
      }
    }
    if (footerEl) {
      if (footer === false || footer === null) {
        footerEl.style.display = 'none';
        footerEl.innerHTML = '';
      } else {
        footerEl.style.display = '';
        if (footerPadding) {
          footerEl.style.setProperty('padding', footerPadding, 'important');
        } else {
          footerEl.style.padding = '';
        }
        footerEl.innerHTML = footer || `
          <button class="btn btn-secondary" onclick="window.State.closeModal()">Close</button>
        `;
      }
    }

    overlay.classList.add('active');
  }

  openModal(arg1, contentHtml, footerHtml, maxWidth = '750px', isFullScreen = false) {
    return this.showModal(arg1, contentHtml, footerHtml, maxWidth, isFullScreen);
  }

  toggleModalFullscreen() {
    const overlay = document.getElementById('global-modal-overlay');
    const container = document.getElementById('global-modal-container');
    const maxBtn = document.getElementById('modal-maximize-btn');
    if (!container) return;

    this.isModalFullscreen = !this.isModalFullscreen;
    if (this.isModalFullscreen) {
      container.classList.add('modal-fullscreen');
      if (overlay) overlay.classList.add('is-fullscreen');
      container.style.width = 'calc(100vw - 12px)';
      container.style.maxWidth = 'calc(100vw - 12px)';
      container.style.height = 'calc(100vh - 12px)';
      container.style.maxHeight = 'calc(100vh - 12px)';
      if (maxBtn) {
        maxBtn.innerHTML = '🗗';
        maxBtn.title = 'Restore Windowed Size';
      }
    } else {
      container.classList.remove('modal-fullscreen');
      if (overlay) overlay.classList.remove('is-fullscreen');
      container.style.width = '';
      container.style.maxWidth = '780px';
      container.style.height = '';
      container.style.maxHeight = '';
      if (maxBtn) {
        maxBtn.innerHTML = '🗖';
        maxBtn.title = 'Toggle Fullscreen View';
      }
    }
  }

  isValidMobile(mobile) {
    if (!mobile) return false;
    const digits = String(mobile).replace(/\D/g, '');
    return digits.length === 10;
  }

  sanitizeMobile(mobile) {
    if (!mobile) return '';
    return String(mobile).replace(/\D/g, '').slice(-10);
  }

  closeModal() {
    if (window.HrBiometricUI && typeof window.HrBiometricUI.stopStreams === 'function') {
      window.HrBiometricUI.stopStreams();
    }
    const overlay = document.getElementById('global-modal-overlay');
    const container = document.getElementById('global-modal-container');
    const titleEl = document.getElementById('global-modal-title');
    const bodyEl = document.getElementById('global-modal-body');
    const footerEl = document.getElementById('global-modal-footer');
    if (overlay) {
      overlay.classList.remove('active');
      overlay.classList.remove('is-fullscreen');
    }
    if (container) {
      container.classList.remove('modal-fullscreen');
      container.style.maxWidth = '';
      const headerEl = container.querySelector('.modal-header');
      if (headerEl) headerEl.style.padding = '';
    }
    if (titleEl) {
      titleEl.style.flex = '';
    }
    if (bodyEl) {
      bodyEl.style.padding = '';
      bodyEl.style.overflow = '';
    }
    if (footerEl) {
      footerEl.style.padding = '';
    }
    this.isModalFullscreen = false;
    if (typeof this._modalOnClose === 'function') {
      const cb = this._modalOnClose;
      this._modalOnClose = null;
      try { cb(); } catch (err) { console.error('Error in modal onClose:', err); }
    }
  }

  getCurrentUserId() {
    return this.currentUserId || (this.getCurrentUser() && this.getCurrentUser().id) || 'USR-001';
  }

  // =========================================================================
  // FAVOURITE VEHICLE MODELS HELPER (User-Scoped & RBAC Enforced)
  // =========================================================================
  getUserFavouriteVehicleModelIds() {
    const userId = this.getCurrentUserId();
    if (window.DB && typeof window.DB.getUserFavouriteVehicleModelIds === 'function') {
      return window.DB.getUserFavouriteVehicleModelIds(userId);
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(`STOCKIQ_FAV_VEHICLES_${userId}`);
        return raw ? JSON.parse(raw) : [];
      }
    } catch (_) {}
    return [];
  }

  isVehicleModelFavourite(modelId) {
    if (!modelId) return false;
    const favs = this.getUserFavouriteVehicleModelIds();
    return favs.includes(modelId);
  }

  toggleVehicleModelFavourite(modelId) {
    const user = this.getCurrentUser();
    if (!user || user.status !== 'ACTIVE') {
      if (this.showToast) {
        this.showToast('Please log in with an active account to manage favourite vehicles.', 'warning');
      }
      return { success: false, message: 'Inactive or unauthorized user account.' };
    }
    const userId = user.id || user.username || this.getCurrentUserId();
    if (window.DB && typeof window.DB.toggleVehicleModelFavourite === 'function') {
      return window.DB.toggleVehicleModelFavourite(userId, modelId, user);
    }
    return { success: false, message: 'Database layer unavailable.' };
  }

  // -------------------------------------------------------------------------
  // GLOBAL STANDARD DATE FORMATTER (DD-MM-YYYY, e.g. 28-10-2026)
  // -------------------------------------------------------------------------
  formatDate(dateVal, fallback = '--') {
    if (dateVal === null || dateVal === undefined || dateVal === '') return fallback;
    if (typeof dateVal === 'string') {
      const s = dateVal.trim();
      if (!s || s === '--' || s === '-' || s === 'N/A') return fallback;
      // Already DD-MM-YYYY
      if (/^\d{2}-\d{2}-\d{4}$/.test(s)) return s;
      // YYYY-MM-DD (with optional time / ISO timezone)
      const mIso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (mIso) {
        const y = mIso[1];
        const m = mIso[2].padStart(2, '0');
        const d = mIso[3].padStart(2, '0');
        return `${d}-${m}-${y}`;
      }
      // DD/MM/YYYY or D/M/YYYY
      const mSlash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (mSlash) {
        const d = mSlash[1].padStart(2, '0');
        const m = mSlash[2].padStart(2, '0');
        const y = mSlash[3];
        return `${d}-${m}-${y}`;
      }
      const parsed = new Date(s);
      if (!isNaN(parsed.getTime())) {
        const day = String(parsed.getDate()).padStart(2, '0');
        const month = String(parsed.getMonth() + 1).padStart(2, '0');
        const year = parsed.getFullYear();
        return `${day}-${month}-${year}`;
      }
      return s;
    }
    if (dateVal instanceof Date) {
      if (isNaN(dateVal.getTime())) return fallback;
      const day = String(dateVal.getDate()).padStart(2, '0');
      const month = String(dateVal.getMonth() + 1).padStart(2, '0');
      const year = dateVal.getFullYear();
      return `${day}-${month}-${year}`;
    }
    return String(dateVal);
  }

  formatDateTime(dateVal, fallback = '--') {
    if (!dateVal) return fallback;
    try {
      const d = (dateVal instanceof Date) ? dateVal : new Date(dateVal);
      if (isNaN(d.getTime())) return this.formatDate(dateVal, fallback);
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, '0');
      const mins = String(d.getMinutes()).padStart(2, '0');
      return `${day}-${month}-${year} ${hours}:${mins}`;
    } catch (_) {
      return this.formatDate(dateVal, fallback);
    }
  }
}

// Global Singleton Instance
window.State = new AppState();
window.formatDate = (d, fb) => window.State.formatDate(d, fb);
window.formatDateTime = (d, fb) => window.State.formatDateTime(d, fb);

/* ==========================================================================
   GLOBAL PIN CODE AUTO-FETCH UTILITY (City, District, State, Area)
   Shared across all forms and master screens capturing Indian postal PINs.
   ========================================================================== */
window.PincodeHelper = {
  _cache: {},
  _activeTokens: {},

  PINCODE_DATABASE: {
    // Pune City & PCMC
    '411001': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Pune H.O / Camp' },
    '411002': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Bajirao Road / Shukrawar Peth' },
    '411003': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Shivajinagar' },
    '411004': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Deccan Gymkhana / Prabhat Road' },
    '411005': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Model Colony' },
    '411006': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Yerwada' },
    '411007': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Aundh / Pune University' },
    '411008': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Ganeshkhind' },
    '411009': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Parvati / Sahakar Nagar' },
    '411011': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Rasta Peth' },
    '411012': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Dapodi' },
    '411013': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Hadapsar / Magarpatta' },
    '411014': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Viman Nagar / Vadgaon Sheri' },
    '411015': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Vishrantwadi / Tingre Nagar' },
    '411016': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Senapati Bapat Road' },
    '411017': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Pimpri Colony' },
    '411018': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Nehrunagar' },
    '411019': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Chinchwad East' },
    '411020': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Khadki Cantt' },
    '411021': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Pashan / Sutarwadi' },
    '411022': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Bhavani Peth' },
    '411023': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Khadakwasla' },
    '411026': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Bhosari I.I.E.' },
    '411027': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Sangvi' },
    '411028': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Hadapsar' },
    '411030': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Sadashiv Peth' },
    '411033': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Thergaon / Kalewadi' },
    '411034': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Kasarwadi' },
    '411035': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Chinchwadgaon' },
    '411037': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Bibwewadi / Salisbury Park' },
    '411038': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Kothrud / Paud Road' },
    '411039': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Bhosari Gaon / Dighi' },
    '411040': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Wanowrie' },
    '411041': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Vadgaon Budruk / Sinhagad Road' },
    '411042': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Swargate' },
    '411043': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Dhankawadi / Katraj' },
    '411044': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Nigdi / Pradhikaran' },
    '411045': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Baner / Balewadi' },
    '411046': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Katraj' },
    '411048': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Kondhwa' },
    '411051': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Dhayari' },
    '411052': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Karve Nagar' },
    '411057': { city: 'Wakad', district: 'Pune', state: 'Maharashtra', area: 'Wakad / Hinjawadi Infotech Park' },
    '411058': { city: 'Pune', district: 'Pune', state: 'Maharashtra', area: 'Bavdhan' },
    '411061': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Pimple Saudagar / Rahatani' },
    '411062': { city: 'Pimpri-Chinchwad', district: 'Pune', state: 'Maharashtra', area: 'Chikhali / Akurdi' },

    // Pune District & Taluka Belts
    '410501': { city: 'Chakan', district: 'Pune', state: 'Maharashtra', area: 'Chakan Auto Hub Phase I & II' },
    '410506': { city: 'Talegaon Dabhade', district: 'Pune', state: 'Maharashtra', area: 'Talegaon Dabhade MIDC Area' },
    '410507': { city: 'Talegaon Dabhade', district: 'Pune', state: 'Maharashtra', area: 'Talegaon MIDC' },
    '410401': { city: 'Lonavala', district: 'Pune', state: 'Maharashtra', area: 'Lonavala' },
    '412101': { city: 'Haveli', district: 'Pune', state: 'Maharashtra', area: 'Haveli' },
    '412105': { city: 'Alandi', district: 'Pune', state: 'Maharashtra', area: 'Alandi Devachi' },
    '413102': { city: 'Baramati', district: 'Pune', state: 'Maharashtra', area: 'Baramati City' },
    '413133': { city: 'Baramati', district: 'Pune', state: 'Maharashtra', area: 'Baramati MIDC' },
    '413801': { city: 'Daund', district: 'Pune', state: 'Maharashtra', area: 'Daund' },

    // Mumbai & MMR
    '400001': { city: 'Mumbai', district: 'Mumbai', state: 'Maharashtra', area: 'Fort / CST / Colaba' },
    '400050': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Bandra West' },
    '400051': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Bandra Kurla Complex (BKC)' },
    '400053': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Andheri West' },
    '400069': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Andheri East' },
    '400076': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Powai' },
    '400092': { city: 'Mumbai', district: 'Mumbai Suburban', state: 'Maharashtra', area: 'Borivali West' },
    '400601': { city: 'Thane', district: 'Thane', state: 'Maharashtra', area: 'Thane West' },
    '400703': { city: 'Navi Mumbai', district: 'Thane', state: 'Maharashtra', area: 'Vashi' },
    '410210': { city: 'Navi Mumbai', district: 'Raigad', state: 'Maharashtra', area: 'Kharghar' },
    '410206': { city: 'Panvel', district: 'Raigad', state: 'Maharashtra', area: 'Panvel' },
    '421301': { city: 'Kalyan', district: 'Thane', state: 'Maharashtra', area: 'Kalyan West' },
    '421201': { city: 'Dombivli', district: 'Thane', state: 'Maharashtra', area: 'Dombivli East' },

    // Nashik, Khandesh & Other Maharashtra
    '422001': { city: 'Nashik', district: 'Nashik', state: 'Maharashtra', area: 'Nashik H.O / Shalimar' },
    '422010': { city: 'Nashik', district: 'Nashik', state: 'Maharashtra', area: 'Ambad MIDC Industrial Area' },
    '422103': { city: 'Sinnar', district: 'Nashik', state: 'Maharashtra', area: 'Musalgaon MIDC Sinnar' },
    '423203': { city: 'Malegaon', district: 'Nashik', state: 'Maharashtra', area: 'Malegaon Textile Camp' },
    '425001': { city: 'Jalgaon', district: 'Jalgaon', state: 'Maharashtra', area: 'Jalgaon H.O / Station Road' },
    '425003': { city: 'Jalgaon', district: 'Jalgaon', state: 'Maharashtra', area: 'Jalgaon MIDC' },
    '425201': { city: 'Bhusawal', district: 'Jalgaon', state: 'Maharashtra', area: 'Bhusawal' },
    '424001': { city: 'Dhule', district: 'Dhule', state: 'Maharashtra', area: 'Dhule City' },
    '414001': { city: 'Ahilyanagar', district: 'Ahilyanagar', state: 'Maharashtra', area: 'Ahilyanagar (Ahmednagar)' },
    '415001': { city: 'Satara', district: 'Satara', state: 'Maharashtra', area: 'Satara' },
    '416001': { city: 'Kolhapur', district: 'Kolhapur', state: 'Maharashtra', area: 'Kolhapur' },
    '416416': { city: 'Sangli', district: 'Sangli', state: 'Maharashtra', area: 'Sangli' },
    '413001': { city: 'Solapur', district: 'Solapur', state: 'Maharashtra', area: 'Solapur' },
    '431001': { city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar', state: 'Maharashtra', area: 'Aurangabad City' },
    '431005': { city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar', state: 'Maharashtra', area: 'Waluj MIDC' },
    '440001': { city: 'Nagpur', district: 'Nagpur', state: 'Maharashtra', area: 'Nagpur G.P.O' },
    '444001': { city: 'Akola', district: 'Akola', state: 'Maharashtra', area: 'Akola' },
    '444601': { city: 'Amravati', district: 'Amravati', state: 'Maharashtra', area: 'Amravati' },

    // National Capitals & Major Cities
    '110001': { city: 'New Delhi', district: 'Central Delhi', state: 'Delhi', area: 'Connaught Place' },
    '122001': { city: 'Gurugram', district: 'Gurugram', state: 'Haryana', area: 'Gurugram Sector 14' },
    '201301': { city: 'Noida', district: 'Gautam Buddha Nagar', state: 'Uttar Pradesh', area: 'Noida Sector 1' },
    '160017': { city: 'Chandigarh', district: 'Chandigarh', state: 'Chandigarh', area: 'Sector 17' },
    '302001': { city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', area: 'Jaipur G.P.O' },
    '380001': { city: 'Ahmedabad', district: 'Ahmedabad', state: 'Gujarat', area: 'Ahmedabad City' },
    '395001': { city: 'Surat', district: 'Surat', state: 'Gujarat', area: 'Surat Central' },
    '403001': { city: 'Panaji', district: 'North Goa', state: 'Goa', area: 'Panaji City' },
    '452001': { city: 'Indore', district: 'Indore', state: 'Madhya Pradesh', area: 'Indore G.P.O' },
    '462001': { city: 'Bhopal', district: 'Bhopal', state: 'Madhya Pradesh', area: 'Bhopal City' },
    '500001': { city: 'Hyderabad', district: 'Hyderabad', state: 'Telangana', area: 'Hyderabad G.P.O' },
    '560001': { city: 'Bengaluru', district: 'Bengaluru Urban', state: 'Karnataka', area: 'Bengaluru G.P.O' },
    '560066': { city: 'Bengaluru', district: 'Bengaluru Urban', state: 'Karnataka', area: 'Whitefield' },
    '600001': { city: 'Chennai', district: 'Chennai', state: 'Tamil Nadu', area: 'George Town' },
    '700001': { city: 'Kolkata', district: 'Kolkata', state: 'West Bengal', area: 'BBD Bagh' }
  },

  PRESETS: {
    jobCard: {
      pinId: 'new-jc-pincode',
      cityId: 'new-jc-city',
      districtId: 'new-jc-district',
      stateId: 'new-jc-state',
      spinnerId: 'new-jc-pin-spinner',
      feedbackId: 'new-jc-pin-feedback'
    },
    transferCustomer: {
      pinId: 'transfer-cust-pincode',
      cityId: 'transfer-cust-city',
      districtId: 'transfer-cust-district',
      stateId: 'transfer-cust-state',
      spinnerId: 'transfer-cust-pin-spinner',
      feedbackId: 'transfer-cust-pin-feedback'
    },
    newOrg: {
      pinId: 'new-org-pincode',
      cityId: 'new-org-city',
      customCityId: 'new-org-custom-city',
      districtId: 'new-org-district',
      stateId: 'new-org-state',
      spinnerId: 'new-org-pin-spinner',
      feedbackId: 'new-org-pin-feedback',
      idleMessage: '6 digits (auto-fetches State, District & City)',
      onStateApplied: (state) => {
        if (window.OrganizationModule && typeof window.OrganizationModule.onStateChange === 'function') {
          window.OrganizationModule.onStateChange(state, 'new');
        }
      },
      onDistrictApplied: (district) => {
        if (window.OrganizationModule && typeof window.OrganizationModule.onDistrictChange === 'function') {
          window.OrganizationModule.onDistrictChange(district, 'new');
        }
      }
    },
    editOrg: {
      pinId: 'edit-org-pincode',
      cityId: 'edit-org-city',
      districtId: 'edit-org-district',
      stateId: 'edit-org-state',
      spinnerId: 'edit-org-pin-spinner',
      feedbackId: 'edit-org-pin-feedback',
      onStateApplied: (state) => {
        if (window.OrganizationModule && typeof window.OrganizationModule.onStateChange === 'function') {
          window.OrganizationModule.onStateChange(state, 'edit');
        }
      },
      onDistrictApplied: (district) => {
        if (window.OrganizationModule && typeof window.OrganizationModule.onDistrictChange === 'function') {
          window.OrganizationModule.onDistrictChange(district, 'edit');
        }
      }
    },
    newBranch: {
      pinId: 'branch-pincode',
      cityId: 'branch-city',
      stateId: 'branch-state',
      spinnerId: 'branch-pin-spinner',
      feedbackId: 'branch-pin-feedback'
    },
    editBranch: {
      pinId: 'edit-branch-pincode',
      cityId: 'edit-branch-city',
      stateId: 'edit-branch-state',
      spinnerId: 'edit-branch-pin-spinner',
      feedbackId: 'edit-branch-pin-feedback'
    },
    newSupplier: {
      pinId: 'new-sup-pincode',
      cityId: 'new-sup-city',
      stateId: 'new-sup-state',
      spinnerId: 'new-sup-pin-spinner',
      feedbackId: 'new-sup-address-feedback',
      preserveRaw: true
    },
    editSupplier: {
      pinId: 'edit-sup-pincode',
      cityId: 'edit-sup-city',
      stateId: 'edit-sup-state',
      spinnerId: 'edit-sup-pin-spinner',
      feedbackId: 'edit-sup-address-feedback',
      preserveRaw: true
    },
    newPinMaster: {
      pinId: 'new-pin-code',
      cityId: 'new-pin-city',
      areaId: 'new-pin-area',
      spinnerId: 'new-pin-spinner',
      feedbackId: 'new-pin-feedback',
      skipDbMaster: true,
      skipInsertMissingOption: true,
      onlyFillEmptyArea: true,
      preserveRaw: true
    },
    editPinMaster: {
      pinId: 'edit-pin-code',
      cityId: 'edit-pin-city',
      areaId: 'edit-pin-area',
      spinnerId: 'edit-pin-spinner',
      feedbackId: 'edit-pin-feedback',
      skipDbMaster: true,
      skipInsertMissingOption: true,
      onlyFillEmptyArea: true,
      preserveRaw: true
    }
  },

  _resolveCfg(targetOrKey) {
    if (typeof targetOrKey === 'string') return this.PRESETS[targetOrKey] || {};
    return targetOrKey || {};
  },

  getHeuristic(pin) {
    if (!pin || String(pin).length !== 6) return null;
    const p2 = String(pin).substring(0, 2);
    const map = {
      '11': { state: 'Delhi', district: 'Central Delhi', city: 'New Delhi' },
      '12': { state: 'Haryana', district: 'Gurugram', city: 'Gurugram' },
      '13': { state: 'Haryana', district: 'Ambala', city: 'Ambala' },
      '14': { state: 'Punjab', district: 'Ludhiana', city: 'Ludhiana' },
      '16': { state: 'Chandigarh', district: 'Chandigarh', city: 'Chandigarh' },
      '17': { state: 'Himachal Pradesh', district: 'Shimla', city: 'Shimla' },
      '18': { state: 'Jammu & Kashmir', district: 'Jammu', city: 'Jammu' },
      '20': { state: 'Uttar Pradesh', district: 'Gautam Buddha Nagar', city: 'Noida' },
      '22': { state: 'Uttar Pradesh', district: 'Lucknow', city: 'Lucknow' },
      '24': { state: 'Uttarakhand', district: 'Dehradun', city: 'Dehradun' },
      '30': { state: 'Rajasthan', district: 'Jaipur', city: 'Jaipur' },
      '38': { state: 'Gujarat', district: 'Ahmedabad', city: 'Ahmedabad' },
      '39': { state: 'Gujarat', district: 'Surat', city: 'Surat' },
      '40': { state: 'Maharashtra', district: 'Mumbai', city: 'Mumbai' },
      '41': { state: 'Maharashtra', district: 'Pune', city: 'Pune' },
      '42': { state: 'Maharashtra', district: 'Nashik', city: 'Nashik' },
      '43': { state: 'Maharashtra', district: 'Chhatrapati Sambhajinagar', city: 'Chhatrapati Sambhajinagar' },
      '44': { state: 'Maharashtra', district: 'Nagpur', city: 'Nagpur' },
      '45': { state: 'Madhya Pradesh', district: 'Indore', city: 'Indore' },
      '46': { state: 'Madhya Pradesh', district: 'Bhopal', city: 'Bhopal' },
      '49': { state: 'Chhattisgarh', district: 'Raipur', city: 'Raipur' },
      '50': { state: 'Telangana', district: 'Hyderabad', city: 'Hyderabad' },
      '52': { state: 'Andhra Pradesh', district: 'Vijayawada', city: 'Vijayawada' },
      '56': { state: 'Karnataka', district: 'Bengaluru Urban', city: 'Bengaluru' },
      '60': { state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai' },
      '68': { state: 'Kerala', district: 'Ernakulam', city: 'Kochi' },
      '70': { state: 'West Bengal', district: 'Kolkata', city: 'Kolkata' },
      '80': { state: 'Bihar', district: 'Patna', city: 'Patna' }
    };
    return map[p2] || null;
  },

  lookupLocal(pin, opts = {}) {
    const cleanPin = String(pin || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) return null;
    if (this._cache[cleanPin]) return this._cache[cleanPin];

    if (!opts.skipDbMaster && window.DB && typeof window.DB.getAll === 'function') {
      const allPins = window.DB.getAll('pincodes') || [];
      const found = allPins.find(p => String(p.pincode) === cleanPin);
      if (found) {
        const cityObj = found.city_id ? window.DB.getById('cities', found.city_id) : null;
        const distObj = (found.district_id || (cityObj && cityObj.district_id))
          ? window.DB.getById('districts', found.district_id || cityObj.district_id)
          : null;
        const stateObj = (found.state_id || (distObj && distObj.state_id) || (cityObj && cityObj.state_id))
          ? window.DB.getById('states', found.state_id || (distObj && distObj.state_id) || cityObj.state_id)
          : null;
        return {
          city: cityObj ? cityObj.name : '',
          district: distObj ? distObj.name : (cityObj ? cityObj.name : ''),
          state: stateObj ? stateObj.name : 'Maharashtra',
          area: found.area_name || '',
          source: 'ADDRESS_MASTER'
        };
      }
    }

    if (this.PINCODE_DATABASE[cleanPin]) {
      return this.PINCODE_DATABASE[cleanPin];
    }
    return null;
  },

  async resolve(pin, opts = {}) {
    const cleanPin = String(pin || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) return null;

    let details = this.lookupLocal(cleanPin, opts);

    if (!details && typeof fetch === 'function') {
      try {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
        const resp = await fetch(`https://api.postalpincode.in/pincode/${cleanPin}`, controller ? { signal: controller.signal } : undefined);
        if (timer) clearTimeout(timer);
        if (resp && resp.ok) {
          const data = await resp.json();
          if (Array.isArray(data) && data[0] && data[0].Status === 'Success' && Array.isArray(data[0].PostOffice) && data[0].PostOffice.length > 0) {
            const po = data[0].PostOffice[0];
            const city = (po.Block && po.Block !== 'NA') ? po.Block : (po.District || po.Name);
            const district = po.District || city;
            const state = po.State || 'Maharashtra';
            details = { city, district, state, area: po.Name || '', source: 'INDIA_POST_API' };
            this._cache[cleanPin] = details;
          }
        }
      } catch (_) {}
    }

    if (!details) {
      details = this.getHeuristic(cleanPin);
    }
    return details;
  },

  _selectOrInsertOption(selectEl, value, { customEl = null, allowInsert = true } = {}) {
    if (!selectEl || !value) return null;
    const norm = String(value).trim().toLowerCase();
    const options = Array.from(selectEl.options || []);
    const matched = options.find(o => {
      if (o.value === 'CUSTOM') return false;
      const ov = String(o.value || '').trim().toLowerCase();
      const ot = String(o.textContent || '').trim().toLowerCase();
      return ov === norm || ot === norm || ot.startsWith(norm + ' (');
    });

    if (matched) {
      selectEl.value = matched.value;
      if (customEl) customEl.value = '';
      return selectEl;
    }

    const customOpt = options.find(o => o.value === 'CUSTOM');
    if (customOpt && customEl) {
      selectEl.value = 'CUSTOM';
      customEl.value = value;
      return customEl;
    }

    if (allowInsert) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      selectEl.appendChild(opt);
      selectEl.value = value;
      return selectEl;
    }
    return null;
  },

  _flashElements(elements) {
    elements.filter(Boolean).forEach(el => {
      el.style.transition = 'all 0.3s ease';
      el.style.borderColor = 'var(--color-success, #10b981)';
      el.style.boxShadow = '0 0 0 2px rgba(16, 185, 129, 0.25)';
      setTimeout(() => {
        el.style.borderColor = '';
        el.style.boxShadow = '';
      }, 1800);
    });
  },

  async applyToFields(pin, targetOrKey) {
    const cfg = this._resolveCfg(targetOrKey);
    const cleanPin = String(pin || '').trim();
    if (!/^\d{6}$/.test(cleanPin)) return null;

    const tokenKey = cfg.pinId || cfg.feedbackId || 'default';
    const token = `${cleanPin}_${Date.now()}_${Math.random()}`;
    this._activeTokens[tokenKey] = token;

    const spinner = cfg.spinnerId ? document.getElementById(cfg.spinnerId) : null;
    const feedback = cfg.feedbackId ? document.getElementById(cfg.feedbackId) : null;

    if (spinner) spinner.style.display = 'inline-block';
    if (feedback) {
      feedback.style.display = 'block';
      feedback.style.color = 'var(--text-muted, #94a3b8)';
      feedback.innerHTML = '🔍 Fetching City, District & State...';
    }

    const details = await this.resolve(cleanPin, { skipDbMaster: Boolean(cfg.skipDbMaster) });

    if (this._activeTokens[tokenKey] !== token) return details;
    if (spinner) spinner.style.display = 'none';

    if (!details) {
      if (feedback) {
        feedback.style.display = 'block';
        feedback.style.color = 'var(--text-muted, #94a3b8)';
        feedback.innerHTML = 'ℹ️ PIN code entered. Enter City & State manually.';
      }
      return null;
    }

    const updatedEls = [];
    const stateEl = cfg.stateId ? document.getElementById(cfg.stateId) : null;
    const distEl = cfg.districtId ? document.getElementById(cfg.districtId) : null;
    const cityEl = cfg.cityId ? document.getElementById(cfg.cityId) : null;
    const customCityEl = cfg.customCityId ? document.getElementById(cfg.customCityId) : null;
    const areaEl = cfg.areaId ? document.getElementById(cfg.areaId) : null;

    if (stateEl && details.state) {
      if (stateEl.tagName === 'SELECT') {
        if (this._selectOrInsertOption(stateEl, details.state)) {
          updatedEls.push(stateEl);
          if (typeof cfg.onStateApplied === 'function') cfg.onStateApplied(stateEl.value);
        }
      } else {
        stateEl.value = details.state;
        stateEl.dataset.autofilled = 'true';
        updatedEls.push(stateEl);
      }
    }

    if (distEl && details.district) {
      if (distEl.tagName === 'SELECT') {
        if (this._selectOrInsertOption(distEl, details.district)) {
          updatedEls.push(distEl);
          if (typeof cfg.onDistrictApplied === 'function') cfg.onDistrictApplied(distEl.value);
        }
      } else {
        distEl.value = details.district;
        distEl.dataset.autofilled = 'true';
        updatedEls.push(distEl);
      }
    }

    if (cityEl && (details.city || details.district)) {
      const targetCity = details.city || details.district;
      if (cityEl.tagName === 'SELECT') {
        const hitEl = this._selectOrInsertOption(cityEl, targetCity, {
          customEl: customCityEl,
          allowInsert: !cfg.skipInsertMissingOption
        });
        if (hitEl) updatedEls.push(hitEl);
      } else {
        cityEl.value = targetCity;
        cityEl.dataset.autofilled = 'true';
        updatedEls.push(cityEl);
      }
    }

    if (areaEl && details.area && (!cfg.onlyFillEmptyArea || !areaEl.value.trim() || areaEl.dataset.autofilled === 'true')) {
      areaEl.value = details.area;
      areaEl.dataset.autofilled = 'true';
      updatedEls.push(areaEl);
    }

    this._flashElements(updatedEls);

    if (feedback) {
      feedback.style.display = 'block';
      feedback.style.color = 'var(--color-success, #10b981)';
      const parts = [details.city, details.district, details.state].filter(Boolean);
      feedback.innerHTML = `✓ Auto-fetched: <b>${parts.join(', ')}</b>`;
    }

    if (typeof cfg.onResolved === 'function') cfg.onResolved(details);
    return details;
  },

  onInput(inputEl, targetOrKey) {
    if (!inputEl) return;
    const cfg = this._resolveCfg(targetOrKey);
    if (!cfg.preserveRaw) {
      inputEl.value = inputEl.value.replace(/\D/g, '').slice(0, 6);
    }
    const cleanPin = String(inputEl.value || '').trim();
    const feedback = cfg.feedbackId ? document.getElementById(cfg.feedbackId) : null;
    if (/^\d{6}$/.test(cleanPin)) {
      this.applyToFields(cleanPin, cfg);
    } else if (feedback) {
      if (cfg.idleMessage) {
        feedback.style.display = 'block';
        feedback.style.color = 'var(--text-muted, #94a3b8)';
        feedback.innerHTML = cfg.idleMessage;
      } else {
        feedback.style.display = 'none';
        feedback.innerHTML = '';
      }
    }
  },

  onBlur(inputEl, targetOrKey) {
    if (!inputEl) return;
    const cfg = this._resolveCfg(targetOrKey);
    const cleanPin = String(inputEl.value || '').trim();
    if (/^\d{6}$/.test(cleanPin)) {
      this.applyToFields(cleanPin, cfg);
    }
  },

  onPaste(event, inputEl, targetOrKey) {
    setTimeout(() => {
      this.onInput(inputEl, targetOrKey);
    }, 0);
  }
};
