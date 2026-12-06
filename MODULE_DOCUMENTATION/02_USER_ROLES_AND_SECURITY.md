# 02. User Roles & Security (RBAC) Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Enterprise Access Control, Biometric Identity Enrollment, Scoped Authorizations, and Governance*

---

## 1. Suite Overview & Role in System

The **User Roles & Security (RBAC) Suite** is the enterprise security boundary of StockIQ. It enforces least-privilege principles, multi-factor authentication (2FA), facility/store data scoping, facial biometric descriptors, and document-level audit vaults.

Every HTTP request and UI route navigation is evaluated against the authenticated user's assigned role, facility permissions, and store authorizations.

```mermaid
graph TD
    PERM[Permission Master: 80+ Action Keys] --> MATRIX[Role-Permission Mapping Matrix]
    ROLES[Role Master: System & Custom Roles] --> MATRIX
    MATRIX --> USER[User Master: Auth, Photo, Face Vector, Scoped Stores]
    FAC[Facility Master] --> USER
    STORES[Store Master] --> USER
    EMP[Employee Master] -.->|Linked Staff Profile| USER
    AUTH_LIMITS[Approval Authorities & Value Limits] --> USER
    
    USER --> SESSION[Live User Sessions & JWT Tokens]
    USER --> AUDIT[Security Audit Trail & Login History]
    SESSION --> GATEWAY[API Gateway & Route Guards]
```

---

## 2. Sub-Modules Detailed Specifications

### 2.1 Security Dashboard
- **Hash Route:** `#/security-dashboard`
- **Primary View:** Security Operations Center (SOC) KPI Telemetry.
- **Purpose:** Centralized visual overview for security administrators. Monitors active user sessions, failed authentication spikes, account lockouts, dormant accounts (>90 days), pending approval limit requests, and biometric enrollment coverage percentages.
- **Key Metrics Displayed:** Total Active Users, Concurrent Sessions, Locked Accounts, MFA Enrolled %, Expired Password Count, Unaudited Privilege Escalations.
- **Dependencies:**
  - **Inward Dependencies:**
    - Aggregates live rows from `users`, `user_sessions`, `login_history`, and `user_audit_log`.
  - **Outward Dependencies:** Direct drill-down navigation into [User Master](#22-user-master), [Live User Sessions](#29-live-user-sessions), and [Login Security](#28-login-security--lockouts).

---

### 2.2 User Master
- **Hash Route:** `#/users` (Alias: `#/user-access-control`)
- **Primary View:** Comprehensive User Directory, Profile Editor, and Governance Modal.
- **Purpose:** Core administrative directory managing system credentials, employee linkages, and security attributes:
  1. **Profile Photo Capture:** Optional direct live camera photo capture or file upload during user registration.
  2. **Sensitive Document Vault:** Upload and view encrypted identity documents (Aadhaar, PAN, Driving Licence, Certifications) with masked preview and audited access logs.
  3. **3D Facial Biometric Enrollment:** Captures 128-point face descriptors and anti-spoofing landmarks for biometric login and workshop punch verification.
  4. **Multi-Store Access Scoping:** Dynamically scopes user access: selecting a primary Facility renders a live multi-select checkbox list of stores belonging exclusively to that facility (`All Stores` or granular checkboxes e.g., `MSC-001 Main Store`, `MSC-002 Service Store`).
- **Key Fields & Data Model (`users`, `user_store_access`, `user_documents`, `biometric_face_profiles`):**
  - `user_id` (PK, e.g., `USR-113`), `username`, `password_hash`, `email`, `mobile`, `display_name`, `role_id` (FK), `primary_facility_id` (FK), `employee_id` (FK, e.g., `EMP-1005`), `photo_url`, `is_active`, `is_locked`, `two_factor_enabled`, `last_login_at`, `password_changed_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md): Binds user to physical operational facility.
    - [Store Master](03_STORE_MASTER_SETUP.md): Populates facility-scoped store checkbox selection.
    - [Role Master](#23-role-master): Assigns role and permission baseline.
    - [Employee Master](09_HUMAN_RESOURCES_HR.md): Optional 1-to-1 link between system user and physical staff personnel.
  - **Outward Dependencies:**
    - **Entire Platform:** Identifies `currentUser` across all transactions, approvals, stock movements, and audit records.
    - [Attendance Punch & Kiosk](09_HUMAN_RESOURCES_HR.md): Face descriptor and kiosk PIN are used for attendance verification.

---

### 2.3 Role Master
- **Hash Route:** `#/roles`
- **Primary View:** System Role Definitions and Hierarchy Builder.
- **Purpose:** Defines functional job roles across the dealership enterprise (e.g., `System Administrator`, `Service Advisor`, `Cashier`, `Store Keeper`, `Workshop Technician`, `HR Manager`, `Procurement Head`). Pre-populates default permissions and approval tiers.
- **Key Fields & Data Model (`roles`):**
  - `role_id` (PK, e.g., `ROLE-TECHNICIAN`), `role_name`, `role_description`, `is_system_role` (Boolean, prevents deletion of root roles), `hierarchy_level` (1=Executive to 10=Staff), `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None (Foundational Level 2 Master).
  - **Outward Dependencies:**
    - [User Master](#22-user-master): Every user must be linked to a primary role.
    - [Role-Permission Matrix](#25-role-permission-matrix): Maps permissions to roles.

---

### 2.4 Permission Master
- **Hash Route:** `#/permissions`
- **Primary View:** Granular System Permission Catalogue.
- **Purpose:** Maintains the immutable dictionary of 80+ atomic permissions spanning all modules and submodules. Supports CRUD + Approve/Print/Export actions (e.g., `HR_DASHBOARD`, `HR_ATTENDANCE_PUNCH`, `HR_BIOMETRICS`, `HR_DAILY_REGISTER`, `HR_POLICY_CONFIG`, `INVENTORY_VIEW`, `BILLING_CREATE`, `DISCOUNT_APPROVE`).
- **Key Fields & Data Model (`permissions`):**
  - `permission_id` (PK), `permission_code`, `module_group` (`BILLING`, `INVENTORY`, `HR`, `PROCUREMENT`, `SECURITY`), `action_type` (`READ`, `WRITE`, `DELETE`, `APPROVE`, `EXPORT`), `description`.
- **Dependencies:**
  - **Inward Dependencies:** Codebase capability registration.
  - **Outward Dependencies:** Consumed exclusively by [Role-Permission Matrix](#25-role-permission-matrix).

---

### 2.5 Role-Permission Matrix
- **Hash Route:** `#/role-permissions`
- **Primary View:** Interactive Cross-Tabular Permission Grid with Instant Toggle Switches.
- **Purpose:** Visual governance matrix where administrators grant or revoke specific submodule and action permissions for each role. Now features complete granular coverage for all **Human Resources (HR)** sub-modules (`HR_EMPLOYEES`, `HR_ATTENDANCE_PUNCH`, `HR_BIOMETRICS`, `HR_DAILY_REGISTER`, `HR_SHIFTS_ROSTERS`, `HR_CORRECTIONS`, `HR_LEAVE`, `HR_OVERTIME`, `HR_MONTH_CLOSE`, `HR_SEPARATION`, `HR_REPORTS`, `HR_POLICY_CONFIG`).
- **Key Fields & Data Model (`role_permissions`):**
  - `role_id` (PK/FK), `permission_id` (PK/FK), `granted_at`, `granted_by_user_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Role Master](#23-role-master).
    - [Permission Master](#24-permission-master).
  - **Outward Dependencies:**
    - Frontend Route Guards (`js/app.js`): Checks `data-perm` attribute on sidebar navigation before rendering views.
    - Backend API Authorization Middleware: Evaluates permissions before fulfilling API dispatches.

---

### 2.6 Approval Authorities & Limits
- **Hash Route:** `#/approval-authorities`
- **Primary View:** Financial Spending and Discount Ceiling Configuration.
- **Purpose:** Enforces tiered segregation of duties. Defines the maximum invoice discount percentage (e.g., Service Advisor max 5%, Workshop Manager max 15%, Director >15%), maximum Purchase Order procurement value, and stock adjustment write-off limits allowed per role/user.
- **Key Fields & Data Model (`approval_authorities`):**
  - `authority_id` (PK), `role_id` (FK), `user_id` (FK, optional specific user override), `transaction_type` (`BILL_DISCOUNT`, `PURCHASE_ORDER`, `STOCK_WRITEOFF`, `LEAVE_APPLICATION`), `max_limit_amount`, `max_discount_percentage`, `requires_dual_authorization` (Boolean).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Role Master](#23-role-master) and [User Master](#22-user-master).
  - **Outward Dependencies:**
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md): Blocks discounts exceeding the cashier's authorized limit unless supervisor PIN/approval is supplied.
    - [Purchase Orders](05_PROCUREMENT_SUITE.md): Flags high-value POs for multi-tier executive approval.
    - [Stock Adjustments](06_INVENTORY_MANAGEMENT.md): Enforces escalation for high-value write-offs.

---

### 2.7 Password Policy Configuration
- **Hash Route:** `#/password-policy`
- **Primary View:** Enterprise Credential Security Settings.
- **Purpose:** Defines cryptographic password requirements: minimum length (e.g., 8-16 characters), mandatory uppercase/numbers/special characters, expiration intervals (e.g., 90 days), and history restriction (preventing reuse of the last 5 passwords).
- **Key Fields & Data Model (`password_policies`):**
  - `policy_id` (PK), `min_length`, `require_uppercase`, `require_numbers`, `require_special_chars`, `expiry_days`, `history_limit`, `enforce_on_next_login`.
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - [User Master](#22-user-master): Validates new passwords during user creation and profile password resets.
    - [Portal Sign In](11_OPERATIONS_DASHBOARD_AND_AUTH.md): Prompts forced password change upon expiry.

---

### 2.8 Login Security & Lockouts
- **Hash Route:** `#/login-security`
- **Primary View:** Brute-Force Defense Rules & Locked Account Governance.
- **Purpose:** Mitigates credential-stuffing attacks. Configures max consecutive failed login attempts before lockout (e.g., 5 attempts), lockout duration (e.g., 30 minutes or manual admin unlock), and session timeout thresholds.
- **Key Fields & Data Model (`login_security_configs`, `account_lockouts`):**
  - `config_id` (PK), `max_failed_attempts`, `lockout_duration_minutes`, `session_idle_timeout_minutes`, `enable_ip_whitelisting`.
- **Dependencies:**
  - **Inward Dependencies:** Consumed by `api/auth.js`.
  - **Outward Dependencies:**
    - Updates `users.is_locked` status and records incidents in [Login History](#210-authentication-history).

---

### 2.9 Live User Sessions
- **Hash Route:** `#/sessions`
- **Primary View:** Active Web Session Telemetry & Remote Kill Switch.
- **Purpose:** Displays all users currently logged into the system, including their IP addresses, login timestamps, last activity times, browser user-agents, and assigned facility. Administrators can terminate compromised or duplicate sessions remotely.
- **Key Fields & Data Model (`user_sessions`):**
  - `session_id` (PK), `user_id` (FK), `token_hash`, `ip_address`, `user_agent`, `facility_id` (FK), `login_time`, `last_heartbeat_at`, `status` (`ACTIVE`, `TERMINATED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [User Master](#22-user-master).
  - **Outward Dependencies:** Real-time session invalidation in API middleware.

---

### 2.10 Authentication History
- **Hash Route:** `#/login-history`
- **Primary View:** Immutable Sign-In Event Ledger.
- **Purpose:** Forensic audit log capturing every authentication event: Success, Failed Password, Account Locked, Forced Logout, 2FA Verified. Records timestamps, client IPs, user IDs, and failure reasons.
- **Key Fields & Data Model (`login_history`):**
  - `log_id` (PK), `user_id` (FK), `username_attempted`, `event_type` (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `MFA_FAILED`), `ip_address`, `created_at`.
- **Dependencies:**
  - **Inward Dependencies:** Populated automatically by `api/auth.js`.
  - **Outward Dependencies:** Ingested into [Security Dashboard](#21-security-dashboard) and Periodic Compliance Reviews.

---

### 2.11 Periodic Access Review Reports
- **Hash Route:** `#/access-reports`
- **Primary View:** Compliance & Entitlement Audit Reports.
- **Purpose:** Generates ISO/SOC2 compliance reports detailing current user access privileges, super-administrator role allocations, store access permissions, and inactive accounts (>60/90 days) for scheduled access certification.
- **Dependencies:**
  - **Inward Dependencies:** Queries `users`, `roles`, `role_permissions`, and `user_store_access`.
  - **Outward Dependencies:** Exportable audit reports for enterprise internal and statutory audits.

---

### 2.12 Security Audit Trail
- **Hash Route:** `#/user-activity`
- **Primary View:** User Management & Privilege Change History.
- **Purpose:** Immutable audit ledger tracking administrative actions: User Creation, Role Reassignment, Permission Matrix Alterations, Password Resets, Account Unlocks, and Sensitive Document Access.
- **Key Fields & Data Model (`security_audit_log`):**
  - `audit_id` (PK), `actor_user_id` (FK), `target_user_id` (FK), `action` (`ROLE_CHANGED`, `PERMISSION_TOGGLED`, `ACCOUNT_UNLOCKED`, `DOCUMENT_VIEWED`), `old_state_json`, `new_state_json`, `ip_address`, `created_at`.
- **Dependencies:**
  - **Inward Dependencies:** Populated by all user management and RBAC controllers.
  - **Outward Dependencies:** Feed for enterprise audit and forensic investigations.

---

*Next Module Reference: [03_STORE_MASTER_SETUP.md](03_STORE_MASTER_SETUP.md)*

