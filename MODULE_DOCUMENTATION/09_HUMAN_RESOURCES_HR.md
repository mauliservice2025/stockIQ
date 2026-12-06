# 09. Human Resources (HR) Management Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Workforce Management, Biometric Attendance, Geofencing, Shifts, Application Rules, and Payroll Close*

---

## 1. Suite Overview & Role in System

The **Human Resources (HR) Management Suite** governs the entire employee lifecycle across dealership facilities: employee onboarding, KYC and sensitive identity vault, 3D facial biometric enrollment, location-verified attendance punching, shared workshop kiosk PINs, daily muster roll registers, shift rosters, overtime pre-approvals, leave ledgers, monthly payroll export, and the **Master Configuration – Attendance & Leave Application Rules** engine.

```mermaid
graph TD
    FAC[Facility Master: Geofence Coordinates] --> HR_POLICY[HR Policies & Application Rules Master]
    SHIFT[Shifts & Rosters Master] --> PUNCH[Attendance Punch & Shared Kiosk]
    BIO[3D Face Recognition & Biometrics] --> PUNCH
    PUNCH --> REG[Daily Attendance Register: Muster Roll]
    
    REG --> ANOMALY{Single Punch Anomaly?}
    ANOMALY -->|Yes| CORR[Attendance Corrections & OD Workflow]
    
    HR_POLICY --> CORR
    HR_POLICY --> LEAVE[Leave Management & Comp-Off]
    
    CORR --> APPROVE[Reporting Manager Approval Queue]
    LEAVE --> APPROVE
    
    APPROVE --> OT[Overtime Pre-Approvals & Caps]
    OT --> CLOSE[Monthly Attendance Lock & Payroll Export]
    CLOSE --> STAT_REPORTS[Form 25 Statutory HR Reports]
    
    EMP[Employee Master & Lifecycle] --> SEP[Separation & Exit Clearance]
    SEP --> USER_DEACT[Auto-Deactivate User Master & System Access]
```

---

## 2. Master Configuration — Attendance & Leave Application Rules

### Core Business Architecture & Rules Engine
The application rules engine (`hr_application_rules`) eliminates unconstrained back-dated attendance corrections and retroactive leave requests:
1. **Configurable Application Periods:**
   - `Within 7 Days`
   - `Within 15 Days`
   - `Within 30 Days`
   - `Current Month Only` (Allows requests only for dates within the current calendar month)
   - `Previous Month + Current Month`
2. **Independent Rule Governance:**
   - Configured separately for **Missed Punch** and **Leave Applications**.
3. **Server-Side Validation:**
   - Calculations evaluate the target attendance/leave date against the live server date (`CURRENT_DATE`), blocking client-side tampering.
4. **Segregation of Duties & Reporting Manager Bypass:**
   - **Self-Applications:** Strictly subject to the configured period limit (e.g., employee cannot apply for own missed punch or leave older than 7 days).
   - **Manager Bypass:** A Reporting Manager or authorized administrator can apply on behalf of their direct reporting staff at **any time**, irrespective of the configured time limit.
   - **Anti-Self-Bypass:** A manager *cannot* use the bypass for their own records.
   - **Hierarchy & Reason Mandatory:** The system verifies that the employee belongs to the manager's assigned reporting hierarchy and mandates a written justification for the audit trail.
   - **Dual Identity Tracking:** Database maintains separate tracking fields: `employee_id` (staff target) and `applied_by_user_id` (manager/submitter).

---

## 3. Sub-Modules Detailed Specifications

### 9.1 HR Executive Dashboard
- **Hash Route:** `#/hr-dashboard` (Alias: `#/hr`)
- **Primary View:** Workforce Attendance & Operational HR Command Center.
- **Purpose:** Real-time visibility into branch workforce:
  - Live Counters: Present Today, Absent Today, On Leave, Late Arrivals, Out on Duty (OD), Single Punch Exceptions.
  - Pending Approval Action Center: Missed Punch requests, Leave requests, and Overtime approvals awaiting manager action.
  - Facility Biometric Coverage: Percentage of staff enrolled in 3D face recognition.
- **Dependencies:**
  - **Inward Dependencies:** Live aggregation from `hr_attendance_punches`, `hr_leave_applications`, `hr_corrections`, `employees`.
  - **Outward Dependencies:** Fast action shortcuts to approve requests or inspect anomalies.

---

### 9.2 Employee Master & Lifecycle
- **Hash Route:** `#/hr-employees`
- **Primary View:** Comprehensive Employee Directory, KYC Document Vault & Lifecycle Manager.
- **Purpose:** Central personnel registry tracking staff from hiring to separation:
  - Employment details: Designation, Department, Branch/Facility, Employment Type (Full-Time, Contract, Trainee), Joining Date, Probation End Date.
  - Sensitive Document Vault: Uploads Aadhaar, PAN, Driving Licence (with expiry date for test-drive authorization), and certifications with audited viewing access.
  - 3D Facial Biometric Enrollment: Captures face templates directly from webcam or mobile camera.
  - System Link: Links to [User Master](02_USER_ROLES_AND_SECURITY.md) credentials and 4-6 digit Kiosk PIN.
- **Key Fields & Data Model (`employees`, `employee_documents`, `biometric_face_profiles`):**
  - `employee_id` (PK, e.g., `EMP-1005`), `emp_code`, `first_name`, `last_name`, `email`, `mobile`, `facility_id` (FK), `department_id`, `designation`, `reporting_manager_id` (FK), `shift_id` (FK), `weekly_off_day`, `kiosk_pin`, `driving_licence_no`, `driving_licence_expiry`, `face_enrolled` (Boolean), `status` (`ACTIVE`, `PROBATION`, `SUSPENDED`, `RESIGNED`, `TERMINATED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md).
    - [Shifts & Weekly-Off Rosters](#96-shifts--weekly-off-rosters).
  - **Outward Dependencies:**
    - [User Master](02_USER_ROLES_AND_SECURITY.md): Direct 1-to-1 linkage for application users.
    - [All HR Submodules](#93-attendance-punch--branch-kiosk): Anchors all attendance, leave, corrections, and payroll.

---

### 9.3 Attendance Punch & Branch Kiosk
- **Hash Route:** `#/hr-attendance` (Alias: `#/hr-kiosk`)
- **Primary View:** Dual-Mode Clock-In Terminal (Personal Biometric + Shared Workshop Kiosk).
- **Purpose:** Captures immutable raw punch events across two operational paradigms:
  1. **Personal Smartphone / Workstation Punch:**
     - Uses live camera for 3D face verification with liveness detection.
     - Captures browser GPS coordinates, verifying location against the facility's geofence radius (e.g., 100 meters).
     - Supports `PUNCH_IN`, `START_BREAK`, `END_BREAK`, and `PUNCH_OUT`.
  2. **Shared Workshop Kiosk:**
     - Designed for floor mechanics, helpers, and cleaners without personal smartphones.
     - Mechanics enter their Employee Code (`EMP-xxxx`) and 4-6 digit confidential Kiosk PIN.
     - Captures timestamp and logs punch via local workshop kiosk tablet.
  3. **Append-Only Punch Ledger:** Raw punches write to an immutable event ledger (`hr_attendance_punches`) stamped with server time.
- **Key Fields & Data Model (`hr_attendance_punches`):**
  - `punch_id` (PK, e.g., `PCH-MWCYBOYC-KWH8`), `employee_id` (FK), `punch_type` (`PUNCH_IN`, `PUNCH_OUT`, `BREAK_START`, `BREAK_END`), `punch_time`, `punch_date`, `mode` (`FACE`, `KIOSK_PIN`, `WEB`, `GEO_MOBILE`), `latitude`, `longitude`, `geofence_status` (`INSIDE_ZONE`, `OUTSIDE_ZONE`), `face_verification_status` (`SUCCESS`, `FAILED`), `verification_ref`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Employee Master](#92-employee-master--lifecycle).
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md) (Geofence lat/long).
    - [Face & Geofence Attendance](#94-face-recognition--facility-geofence-attendance).
  - **Outward Dependencies:**
    - Automatically builds the [Daily Attendance Register](#95-daily-attendance-register).

---

### 9.4 Face Recognition & Facility Geofence Attendance
- **Hash Route:** `#/hr-biometrics`
- **Primary View:** Biometric Engine Telemetry, Liveness Verification & Geofence Zone Manager.
- **Purpose:** Technical administration of the 3D facial matching algorithm and spatial boundaries:
  - 3D Face Matching Engine: Compares real-time facial descriptors against enrolled vector landmarks with configurable Euclidean distance thresholds (e.g., similarity threshold $\ge 85\%$).
  - Anti-Spoofing Liveness Checks: Validates eye blinks and micro-motion to prevent photo/screen spoofing attacks.
  - Haversine Geofencing: Calculates geodesic distance between mobile GPS coordinates and branch coordinates, flagging punches outside the boundary.
- **Dependencies:**
  - **Inward Dependencies:**
    - Enrolled templates in `biometric_face_profiles`.
    - Coordinates in `facilities`.
  - **Outward Dependencies:**
    - Enforces security validation during [Attendance Punching](#93-attendance-punch--branch-kiosk).

---

### 9.5 Daily Attendance Register
- **Hash Route:** `#/hr-register`
- **Primary View:** Muster Roll Grid (List & Monthly Calendar Views).
- **Purpose:** Daily attendance computation engine:
  - Synthesizes raw punch events into daily attendance records (`hr_daily_attendance`):
    - First Punch In, Last Punch Out, Total Working Hours, Break Duration, Overtime Hours.
  - Daily Status Evaluation: `P` (Present), `A` (Absent), `HD` (Half Day), `WO` (Weekly Off), `HLD` (Holiday), `OD` (On Duty), `LV` (Leave).
  - **Single Punch Anomaly Detection & Resolution:**
    - If an employee marks Punch In but forgets to Punch Out, the system flags the record as `SINGLE_PUNCH` (`MISSING_OUT_PUNCH`).
    - **Crucial Rule:** The system does *not* display "Punch In" for the next day as a continuation; it closes the previous day as a single punch exception and shows "Punch In" clean for the current day.
    - The employee or manager must submit a Missed Punch Out correction to resolve the anomaly.
- **Key Fields & Data Model (`hr_daily_attendance`):**
  - `register_id` (PK), `employee_id` (FK), `attendance_date`, `shift_id` (FK), `first_in_time`, `last_out_time`, `total_hours`, `ot_hours`, `status`, `is_single_punch` (Boolean), `resolution_status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - Raw punches from [Attendance Punch & Kiosk](#93-attendance-punch--branch-kiosk).
    - [Shifts & Weekly-Off Rosters](#96-shifts--weekly-off-rosters).
    - [Holiday Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - Identifies discrepancies triggering [Corrections, Manual & On-Duty](#97-attendance-corrections-manual--on-duty).
    - Feeds [Monthly Attendance Lock & Payroll Export](#910-monthly-attendance-lock--payroll-export).

---

### 9.6 Shifts & Weekly-Off Rosters
- **Hash Route:** `#/hr-shifts` (Alias: `#/hr-rosters`)
- **Primary View:** Shift Scheduling, Grace Period Configurator & Roster Calendar.
- **Purpose:** Manages workshop shifts and rotating weekly-offs:
  - Shift Parameters: Start Time (e.g., 09:00), End Time (e.g., 18:00), Late Arrival Grace Period (e.g., 15 minutes), Half-Day Threshold (e.g., < 4.5 hours worked), Full-Day Threshold (e.g., $\ge 8.0$ hours).
  - Rotating Rosters: Configures fixed Sunday offs, alternate Saturdays, or weekday off days (Monday/Tuesday) for floor mechanics to ensure 7-day workshop coverage.
- **Key Fields & Data Model (`hr_shifts`, `hr_shift_rosters`):**
  - `shift_id` (PK, e.g., `SH-GEN`), `shift_name`, `start_time`, `end_time`, `grace_minutes`, `half_day_hours`, `full_day_hours`, `break_duration_minutes`, `is_night_shift`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - [Employee Master](#92-employee-master--lifecycle): Default shift assigned to staff.
    - [Daily Attendance Register](#95-daily-attendance-register): Determines lateness and working hour deficits.

---

### 9.7 Attendance Corrections, Manual & On-Duty
- **Hash Route:** `#/hr-corrections`
- **Primary View:** Missed Punch Correction Terminal & Outdoor Duty (OD) Approval Workbench.
- **Purpose:** Resolves punch exceptions, forgot-to-punch instances, and off-site client breakdown calls:
  1. **Correction Types:** `MISSED_PUNCH_IN`, `MISSED_PUNCH_OUT`, `BOTH_IN_AND_OUT`, `ON_DUTY_OUTDOOR`.
  2. **Rule Enforcement via [HR Application Rules Master](#2-master-configuration--attendance--leave-application-rules):**
     - Submitter selects target attendance date and actual in/out time.
     - System validates whether the date is within the configured period (`Within 7/15/30 Days` or `Current Month`).
     - If expired, submission is blocked with an alert: *"Attendance correction request period has expired."*
     - If a Reporting Manager applies on behalf of direct staff, the time limit is bypassed, but a mandatory reason is captured and logged.
  3. **Approval Lifecycle:** `PENDING` $\rightarrow$ `APPROVED` $\rightarrow$ `REJECTED`.
  4. **Post-Approval Mutation:** Upon manager approval, the system updates `hr_daily_attendance`, recalculates total working hours, and clears the single punch flag.
- **Key Fields & Data Model (`hr_attendance_corrections`):**
  - `correction_id` (PK, e.g., `COR-2026-0041`), `employee_id` (FK), `applied_by_user_id` (FK), `attendance_date`, `correction_type`, `requested_in_time`, `requested_out_time`, `reason`, `manager_bypass_applied` (Boolean), `approval_status`, `approved_by_user_id` (FK), `approved_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [HR Policies & Application Rules Master](#913-hr-policies-biometrics--application-rules-configuration) (Validates allowed period).
    - [Daily Attendance Register](#95-daily-attendance-register) (Targets specific date record).
  - **Outward Dependencies:**
    - Mutates daily attendance records in [Daily Attendance Register](#95-daily-attendance-register).

---

### 9.8 Leave Management & Comp-Off
- **Hash Route:** `#/hr-leave`
- **Primary View:** Leave Application Workbench, Leave Balances & Comp-Off Credit Ledger.
- **Purpose:** Comprehensive leave governance:
  1. **Leave Types & Balances:** Casual Leave (CL), Sick Leave (SL), Privilege/Earned Leave (PL), Maternity Leave (ML), Loss of Pay (LOP).
  2. **Rule Enforcement via [HR Application Rules Master](#2-master-configuration--attendance--leave-application-rules):**
     - Evaluates leave date against configured period (`Within 7/15/30 Days`, `Current Month`).
     - Blocks backdated applications beyond the configured window with system alert: *"Leave request period has expired."*
     - Allows Reporting Manager bypass for staff with mandatory audit justification.
  3. **Comp-Off Credit Management:** Awards compensatory off credits to mechanics who work on weekly off days or public holidays, allowing them to redeem credits within 60 days.
  4. **Approval & Ledger Update:** Approved leave deducts balance from `hr_leave_balances` and marks status `LV` in the Daily Register.
- **Key Fields & Data Model (`hr_leave_applications`, `hr_leave_balances`, `hr_comp_off_ledger`):**
  - `leave_id` (PK, e.g., `LV-2026-0023`), `employee_id` (FK), `applied_by_user_id` (FK), `leave_type` (`CL`, `SL`, `PL`, `COMP_OFF`, `LOP`), `from_date`, `to_date`, `is_half_day`, `reason`, `manager_bypass_applied` (Boolean), `approval_status`, `approved_by_user_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - [HR Policies & Application Rules Master](#913-hr-policies-biometrics--application-rules-configuration).
    - [Holiday Master](01_ORGANIZATION_AND_FACILITIES.md) (Prevents double-charging leave on holidays).
  - **Outward Dependencies:**
    - Updates [Daily Attendance Register](#95-daily-attendance-register).
    - Ingested by [Monthly Payroll Close](#910-monthly-attendance-lock--payroll-export).

---

### 9.9 Overtime Management
- **Hash Route:** `#/hr-overtime`
- **Primary View:** Overtime Pre-Approval Workflow & Monthly Caps Governance.
- **Purpose:** Controls workshop overtime costs during peak evening repair rushes:
  - Pre-Approval Workflow: Supervisors submit OT requests prior to technicians staying beyond shift hours.
  - Automatic Overtime Calculation: System compares actual punch-out time against shift end time, calculating eligible OT minutes after applying a 30-minute threshold.
  - Statutory Rate Tiers: Normal Overtime (1.5x hourly rate), Weekend/Holiday Overtime (2.0x hourly rate).
  - Monthly Statutory Caps: Flags technicians approaching the statutory maximum (e.g., 50 OT hours/quarter under the Factories Act).
- **Key Fields & Data Model (`hr_overtime_requests`):**
  - `ot_request_id` (PK), `employee_id` (FK), `ot_date`, `pre_approved_hours`, `actual_ot_hours`, `ot_rate_multiplier`, `reason`, `approved_by_user_id` (FK), `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Daily Attendance Register](#95-daily-attendance-register) and [Shifts & Rosters](#96-shifts--weekly-off-rosters).
  - **Outward Dependencies:**
    - Feeds overtime pay calculations in [Monthly Payroll Close](#910-monthly-attendance-lock--payroll-export).

---

### 9.10 Monthly Attendance Lock & Payroll Export
- **Hash Route:** `#/hr-monthly-close`
- **Primary View:** Monthly Attendance Reconciliation, Lock Engine & Payroll CSV Exporter.
- **Purpose:** Concludes monthly payroll readiness:
  1. **Conflict & Anomaly Audit:** Scans for unresolved single punches, pending corrections, and unapproved leave requests.
  2. **Period Lock:** Freezes attendance records for the closed month, preventing any further retrospective edits or punches.
  3. **Payroll Data Export:** Generates standardized CSV/Excel exports containing:
     - Employee Code, Name, Total Days in Month, Payable Days, Present Days, Paid Leave, Weekly Offs, Paid Holidays, Loss of Pay (LOP) Days, Total Overtime Hours, Late Arrival Deductions.
     - Direct integration compatibility with external payroll engines (Tally, SAP, GreytHR, ADP).
- **Key Fields & Data Model (`hr_monthly_locks`):**
  - `lock_id` (PK), `facility_id` (FK), `month_year` (`2026-11`), `total_employees`, `locked_by_user_id` (FK), `locked_at`, `status` (`OPEN`, `LOCKED`, `EXPORTED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - Complete dataset from [Daily Attendance Register](#95-daily-attendance-register), [Leave Management](#98-leave-management--comp-off), and [Overtime](#99-overtime-management).
    - [Financial Calendar Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - Outputs financial inputs to corporate payroll and accounting ledgers.

---

### 9.11 Employee Separation & Exit Clearance
- **Hash Route:** `#/hr-separation`
- **Primary View:** Resignation Workbench, No-Objection (NOC) Handover & Account Deactivation.
- **Purpose:** Governs graceful exit of departing employees:
  - Departmental Handover Checklist: Workshop Tool Clearance (no missing store tools), IT Hardware/Device Handover, Petty Cash Settlement, Document Clearance.
  - Notice Period Tracking: Calculates notice period served vs. shortfall buyout days.
  - Automated System Revocation: Automatically deactivates the associated [User Master](02_USER_ROLES_AND_SECURITY.md) account, revokes active web sessions, and invalidates kiosk PINs on the effective exit date.
- **Key Fields & Data Model (`hr_separations`, `hr_exit_clearances`):**
  - `separation_id` (PK), `employee_id` (FK), `resignation_date`, `notice_period_days`, `last_working_day`, `separation_reason`, `store_tools_cleared` (Boolean), `it_hardware_cleared` (Boolean), `status` (`INITIATED`, `CLEARANCE_PENDING`, `RELIEVED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Employee Master](#92-employee-master--lifecycle).
  - **Outward Dependencies:**
    - Automatically updates status to `INACTIVE` in [User Master](02_USER_ROLES_AND_SECURITY.md).
    - Closes active technician queues in [Job Card Management](07_BILLING_AND_JOB_CARD.md).

---

### 9.12 HR & Statutory Reports
- **Hash Route:** `#/hr-reports`
- **Primary View:** Statutory Compliance Reports & Workforce Analytics.
- **Purpose:** Generates mandatory Indian statutory labour compliance returns and operational analytics:
  - **Form 25 Muster Roll:** Statutory monthly employee attendance register required under the Factories Act / Shops and Establishments Act.
  - **Overtime Register (Form 10):** Statutory log of overtime hours worked and wages payable.
  - **Punch Exception Report:** Comprehensive log of geofence violations, single punch incidents, and manual correction audit trails.
- **Dependencies:**
  - **Inward Dependencies:**
    - Aggregates historical records from `hr_daily_attendance`, `hr_attendance_punches`, and `hr_overtime_requests`.
  - **Outward Dependencies:**
    - Exportable PDF / Excel documentation for statutory labour officer inspections.

---

### 9.13 HR Policies, Biometrics & Application Rules Configuration
- **Hash Route:** `#/hr-policies`
- **Primary View:** Application Rules Master, Biometric Similarity Bounds & Geofence Radii.
- **Purpose:** Central administrative configurator for the HR suite:
  1. **Attendance & Leave Application Rules Master:**
     - Select rule options: `Within 7 Days`, `Within 15 Days`, `Within 30 Days`, `Current Month Only`, `Previous Month + Current Month`.
     - Configure Missed Punch Application Allowed (`Yes`/`No`) and Period.
     - Configure Leave Application Allowed (`Yes`/`No`) and Period.
     - Set Effective From and Effective To dates.
     - Segregation of Duties toggles.
  2. **Biometric Similarity & Privacy:**
     - Sets facial matching Euclidean threshold (e.g., 0.60 distance / 85% match).
     - Configures biometric vector encryption keys and privacy retention duration.
  3. **Facility Geofence Radii:**
     - Sets GPS accuracy tolerance (e.g., 50m to 250m) per workshop branch.
- **Key Fields & Data Model (`hr_application_rules`, `hr_policy_configurations`):**
  - `rule_id` (PK), `config_name`, `missed_punch_allowed` (Boolean), `missed_punch_period_type`, `missed_punch_period_days`, `leave_allowed` (Boolean), `leave_period_type`, `leave_period_days`, `effective_from`, `effective_to`, `status`, `updated_by_user_id` (FK), `updated_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - Accessible only by Superadmin / HR Director via [Role-Permission Matrix](02_USER_ROLES_AND_SECURITY.md).
  - **Outward Dependencies:**
    - Synchronously consumed by [Attendance Corrections](#97-attendance-corrections-manual--on-duty) and [Leave Management](#98-leave-management--comp-off) APIs.
    - All changes write to the system audit trail.

---

*Next Module Reference: [10_MIS_REPORTS_AND_AUDIT.md](10_MIS_REPORTS_AND_AUDIT.md)*

