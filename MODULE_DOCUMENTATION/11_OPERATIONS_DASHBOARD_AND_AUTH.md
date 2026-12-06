# 11. Operations Dashboard & Authentication

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*System Entry Point, Multi-Tenant Authentication, Session Governance, and Executive Command Telemetry*

---

## 1. Suite Overview & Role in System

The **Operations Dashboard & Authentication Suite** provides the front-door gateway and high-level operational pulse of the application. It secures entry through credential verification, multi-factor authentication (2FA), and facility scoping, while greeting authorized managers with real-time operational telemetry across all functional domains.

```mermaid
graph TD
    LOGIN[Portal Sign In: #/login] --> AUTH_CHECK{Valid Credentials & 2FA?}
    AUTH_CHECK -->|No| LOCKOUT[Failed Attempt Counter & Lockout Guard]
    AUTH_CHECK -->|Yes| SESSION[Create User Session & JWT]
    
    SESSION --> INIT[Load Facility Context & Scoped Stores]
    INIT --> RBAC_GUARD[Evaluate Role Permissions]
    RBAC_GUARD --> DASH[Operations Dashboard: #/dashboard]
    
    DASH --> TELEM1[Real-Time Workshop WIP Counters]
    DASH --> TELEM2[Low Stock & Safety Level Alerts]
    DASH --> TELEM3[Daily Revenue & Collection Summaries]
    DASH --> TELEM4[Workforce Attendance Snapshot]
```

---

## 2. Sub-Modules Detailed Specifications

### 11.1 Portal Sign In & Authentication
- **Hash Route:** `#/login`
- **Primary View:** Secure Multi-Tenant Enterprise Login Portal.
- **Purpose:** Central authentication gateway for all system users:
  1. **Credential Verification:** Validates username against argon2/bcrypt password hashes stored in `users`.
  2. **Multi-Factor Authentication (2FA):** If `users.two_factor_enabled === true`, prompts for a 6-digit TOTP code or mobile OTP before granting access.
  3. **Brute-Force Guard:** Evaluates consecutive failed attempts against [Login Security](02_USER_ROLES_AND_SECURITY.md); locks account upon reaching threshold.
  4. **Password Policy Enforcement:** Checks `users.password_changed_at` against [Password Policy](02_USER_ROLES_AND_SECURITY.md); redirects to forced reset if password has expired.
  5. **Session Initialization:** Generates a secure session token stored in `user_sessions`, binds the user to their assigned `primary_facility_id`, and loads authorized store scopes into the application state.
- **Key Fields & Data Model (`users`, `user_sessions`, `login_history`):**
  - `user_id` (PK), `username`, `password_hash`, `primary_facility_id` (FK), `role_id` (FK), `token_hash`, `ip_address`, `login_time`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [User Master](02_USER_ROLES_AND_SECURITY.md).
    - [Login Security & Lockouts](02_USER_ROLES_AND_SECURITY.md).
  - **Outward Dependencies:**
    - Initializes the global application state (`js/state.js`) enabling user entry into all application modules.

---

### 11.2 Executive Operations Dashboard
- **Hash Route:** `#/dashboard`
- **Primary View:** Central Multi-Disciplinary Operational Telemetry Hub.
- **Purpose:** Offers immediate situational awareness for workshop managers and business owners:
  - **Operational Workflow Telemetry:**
    - Active Job Cards on Workshop Floor (WIP).
    - Vehicles Ready for Delivery / Awaiting Gate Pass.
    - Purchase Orders Awaiting Vendor Delivery.
    - Low-Stock Alerts (SKUs below safety reorder threshold).
  - **Workforce Attendance Summary:**
    - Staff Present Today vs. Absent vs. On Leave.
    - Single Punch Anomaly Alerts (forgotten punch outs).
  - **Financial Summary (Today / This Month):**
    - Daily Revenue Collected (Parts vs. Labour).
    - Cash in Hand vs. Digital Collections.
    - Open Invoices / Outstanding Receivables.
  - **Interactive Quick-Action Launchers:**
    - + New Job Card Check-In
    - + Quick Retail Counter Bill
    - + Goods Receipt Note (GRN)
    - + Attendance Clock-In Kiosk
- **Dependencies:**
  - **Inward Dependencies:**
    - Consumes aggregated real-time counts from `job_cards`, `customer_bills`, `inventory_balances`, `hr_daily_attendance`, and `purchase_orders`.
    - Scoped strictly by the active user's assigned facility (`currentFacilityId`).
  - **Outward Dependencies:**
    - Direct navigational deep-links into specific functional modules.

---

*End of Suite Documentation. For system-wide dependency topology and setup order, refer to [00_GLOBAL_DEPENDENCY_ARCHITECTURE.md](00_GLOBAL_DEPENDENCY_ARCHITECTURE.md).*

