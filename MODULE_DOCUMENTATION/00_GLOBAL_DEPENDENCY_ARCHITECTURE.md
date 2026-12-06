# 00. Global System Architecture & Dependency Engine

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*System-Wide Data Flow, Entity Relationships, and Cross-Cutting Dependency Matrix*

---

## 1. Architectural Philosophy & Dependency Principles

The StockIQ platform adheres to three strict architectural laws governing inter-module interaction:

1. **Topological Initialization (No Orphan Data):**
   No transactional entity may be initialized without its prerequisite master records existing in an `ACTIVE` status. For example, a Job Card part cannot be issued without an active Store, an active Item SKU, an active User/Technician, and a valid Tax code.
2. **Bi-Directional Verification (Inward vs. Outward Dependencies):**
   - **Inward Dependency:** What this module *must consume* from other modules before it can render or transact.
   - **Outward Dependency:** What other modules *depend on this module's state* to function.
3. **Segregation of Configuration from Operations:**
   Business limits (such as Store Max/Min Transaction Qty or HR Leave Application Rules) reside in Master Tables and are evaluated synchronously on the backend during API dispatch, preventing client-side bypass.

---

## 2. End-to-End System Setup Order (Go-Live Initialization Order)

When commissioning a new dealership, workshop, or enterprise instance of StockIQ, masters and configurations **must** be populated in the following topological order:

```mermaid
flowchart TD
    S0["Phase 0: Base System Master Setup<br>1. Address Master (Countries -> States -> Cities -> Pincodes)<br>2. Common Master (Genders, Titles, Reasons)<br>3. Tax Master (GST Slabs, CGST/SGST/IGST)<br>4. Financial Calendar Master (FY Bounds & Quarters)"]
    
    S1["Phase 1: Legal Entity & Facilities<br>5. Organisation Master (Head Office, PAN, CIN)<br>6. Facility Master (Branches, Latitude/Longitude, Geofence Radius)<br>7. Document Number Series Master (Invoices, PO, GRN, JC Prefixes)<br>8. Document Print Configuration Master (Letterheads, Footers)"]

    S2["Phase 2: Warehousing & Physical Storage<br>9. Store Master (Main Store, Sub-Store, Counter Store + Transaction Limits)<br>10. Storage Locations (Quarantine, Scrap, Staging)<br>11. Racks, Shelves, and Bins (Bin Pick Coordinates)"]

    S3["Phase 3: Catalog & Labour Code Masters<br>12. HSN/SAC Master<br>13. UOM Master (Units & Conversions)<br>14. Item Categories & Sub-Categories<br>15. Brands & Manufacturers<br>16. Vehicle Model Compatibility Master<br>17. Item Master (Parts, Consumables, MRP, Cost)<br>18. Service Master (Labour codes, standard book hours, tariffs)"]

    S4["Phase 4: Security, Access & HR Configuration<br>19. Shift Master & Rosters (Timings, Grace Periods)<br>20. Holiday Master (Branch Holiday Calendars)<br>21. HR Application Rules Master (Missed Punch & Leave Application Periods)<br>22. Role Master & Permission Master<br>23. Role-Permission Matrix (Action-level matrix)<br>24. Employee Master & User Master (Face Biometric, Photo, Store Access Scoping)"]

    S5["Phase 5: Operational Opening Balances & Procurement<br>25. Opening Balance Management (Batch creation & stock initialization)<br>26. Supplier Master (Vendor profiles, payment terms)<br>27. Purchase Orders (PO) & Goods Receipt Notes (GRN)"]

    S6["Phase 6: Live Frontline Operations<br>28. Attendance Punch & Biometric Kiosk<br>29. Customer & Vehicle Intake (Registration Config)<br>30. Job Cards & Workshop Estimates<br>31. Parts Issues & Labour Tracking<br>32. Customer Invoices, Draft Bills, Gate Passes<br>33. CRM Service Reminders & MIS Reports"]

    S0 --> S1 --> S2 --> S3 --> S4 --> S5 --> S6
```

---

## 3. Global Inter-Module Dependency Matrix

The following table summarizes all 11 system functional suites, detailing their **Prerequisites (Inward Dependencies)** and **Consumers (Outward Dependencies)**:

| Module Suite | Sub-Modules | Strict Inward Dependencies (Must Exist First) | Downstream Consumers (Depends on This) | Primary Backend Controllers |
| :--- | :--- | :--- | :--- | :--- |
| **01. Organization & Facility Setup** | Organizations, Facilities, Print Config, Financial Calendar, Doc Series, Holidays, Reg Config, Common Master, Address Master, Tax Master | Database Driver (`pg.js`), System Migration Schema | **ALL Modules** (User Master, Stores, Items, Billing, HR, Procurement) | `api/org-location.js`, `api/common-master.js`, `api/address-master.js` |
| **02. User Roles & Security (RBAC)** | Security Dashboard, User Master, Roles, Permissions, Role-Permissions Matrix, Approval Limits, Password Policy, Login Security, Sessions, Audit Trail | Facility Master, Store Master, Employee Master (for User-to-Staff link) | **ALL User Actions**, Session Authorization, Approval Workflows, Store-Scoped Operations | `api/auth.js`, `api/user-management.js`, `api/rbac.js` |
| **03. Store Master Setup** | Store Master, Storage Locations, Racks, Shelves, Bins | Facility Master, Organisation Master | Inventory Balances, Stock Adjustments, Job Card Parts Issue, GRN Putaway, Transfers | `api/store-inventory.js` |
| **04. Item Master Setup** | Item Dashboard, Item Master, Service Master, Categories, Brands, Manufacturers, Vehicle Compatibility, UOM, HSN/SAC, Stock Ledger | Tax Master, UOM Master, HSN Master, Common Master | Inventory Balances, Purchase Orders, GRN, Estimates, Job Cards, Customer Billing | `api/item-master.js`, `api/service-master.js`, `api/stock-ledger.js` |
| **05. Procurement Suite** | Purchase Orders (PO), Goods Receipt (GRN), Supplier Master, Return to Vendor (RTV) | Supplier Master, Item Master, Store Master, Facility Master, Document Series, Tax Master | Stock Balances, Stock Ledger, Accounts Payable, RTV Debit Notes | `api/purchase-orders.js`, `api/goods-receipt.js`, `api/returns.js` |
| **06. Inventory Management** | Stock Balances, Stock Adjustments, Opening Balance, Stock Transfers, Receive Transfers | Store Master, Item Master, Facility Master, Document Series, Store Limits Config | Billing Parts Issue, Job Cards, Purchase Planning, Stock Ledger, Stock Valuation | `api/inventory.js`, `api/adjustments.js`, `api/transfers.js` |
| **07. Billing & Job Card Suite** | Billing Dashboard, Job Cards, Estimates, Customer Billing, Draft Bills, Gate Pass | Facility, Stores, Items, Services, Users (Technicians), Doc Series, Tax Master, Registration Config | Vehicle Delivery, Stock Balances, CRM Service Reminders, Revenue MIS Reports | `api/billing.js`, `api/job-cards.js`, `api/estimates.js` |
| **08. Customer Relationship (CRM)** | Service Reminder Dashboard, Configurations, Processing Queue, History, Reports, Templates | Customer & Vehicle Master, Completed Job Cards, Customer Billing Invoices | Customer Inward Footfall, Booking Re-engagement, Repeat Service Conversion | `api/crm.js`, `api/reminders.js` |
| **09. Human Resources (HR)** | HR Dashboard, Employee Master, Attendance Punch, Biometrics, Register, Shifts, Corrections, Leave, Overtime, Close, Separation, Reports, Policies | Facility Master, Shift Master, Holiday Master, User Master, HR Application Rules Master | Kiosk Punching, Workshop Labour Allocation, Payroll Data, Audit Compliance | `api/hr.js`, `api/biometrics.js`, `api/attendance.js` |
| **10. MIS Reports & Governance** | Executive MIS, Audit Trail, 12 Specialized Workshop Reports | Transactional tables across Billing, Job Cards, GRN, Inventory, Receipts, Adjustments, HR | Executive Decision Making, Tax/GST Audits, Workshop Efficiency Governance | `api/reports.js`, `api/mis-reports.js`, `api/audit.js` |
| **11. Dashboard & Authentication** | Operations Dashboard, Login, 2FA, Session Engine | User Master, Roles, Facilities, Live Transactional Event Stream | User Entry, Real-Time Alerting, Counter Telemetry | `api/auth.js`, `api/dashboard.js` |

---

## 4. Cross-Cutting Functional Integration Bridges

### A. The Facility & Store Access Scoping Bridge
```mermaid
graph LR
    USER["User Master (USR-xxx)"] -->|Assigned Primary| FAC["Facility Master (MSC-001)"]
    FAC -->|Contains Many| STR["Store Master (Main, Sub, Counter)"]
    USER -->|Explicitly Filtered By| USTR["User Store Scope Checkbox Matrix"]
    USTR -->|Authorizes| TX["Inventory Adjustments, Transfers, Job Card Parts Issue"]
```
*Rule:* A user assigned to `Facility MSC-001` cannot view, adjust, or issue stock from stores owned by `Facility MSC-002` unless explicitly granted multi-facility store privileges in the User Master.

### B. The Store Transaction Limits Bridge
```mermaid
graph LR
    ADJ["Stock Adjustment / Parts Issue Request"] --> STORE_LOOKUP["Fetch Store Transaction Limit Config"]
    STORE_LOOKUP --> CHECK_LIMITS{"Min / Max Bound Check"}
    CHECK_LIMITS -->|Qty < Min or Qty > Max| REJECT["Block Action: Quantity Exceeds Configured Bounds"]
    CHECK_LIMITS -->|Within Bounds| CHECK_DECIMAL{"Allow Decimals?"}
    CHECK_DECIMAL -->|Decimal when disallowed| REJECT2["Block Action: Whole Numbers Only"]
    CHECK_DECIMAL -->|Valid| COMMIT["Commit Inventory Mutation"]
```

### C. The Attendance & Leave Application Rules Bridge
```mermaid
graph LR
    REQ["Correction or Leave Request"] --> ID_CHECK{"Is Submitter Self or Manager?"}
    ID_CHECK -->|Self Application| RULE_LOOKUP["Fetch HR Application Rules Master"]
    RULE_LOOKUP --> EVAL{"Within Configured Period?<br>(e.g. 7/15/30 Days or Current Month)"}
    EVAL -->|Yes| ALLOW_SELF["Submit to Manager Approval Queue"]
    EVAL -->|No (Expired)| BLOCK_SELF["Block: Attendance/Leave Period Expired"]
    
    ID_CHECK -->|Manager Submitting for Staff| HIERARCHY{"Is Staff in Manager's Hierarchy?"}
    HIERARCHY -->|Yes + Reason Provided| BYPASS["Allow Submission Anytime (Manager Bypass)"]
    HIERARCHY -->|No| BLOCK_UNAUTH["Block: Unauthorized Direct Report"]
```

---

*Continue to individual module specifications for component-level technical specifications.*

