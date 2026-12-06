# 07. Billing & Job Card Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Workshop Floor Operations, Service Estimation, Job Cards, Parts/Labour Billing, and Gate Passes*

---

## 1. Suite Overview & Role in System

The **Billing & Job Card Suite** represents the core frontline revenue engine of StockIQ. It manages customer two-wheeler intake, fault diagnosis, technician allocation, spare parts issuance, labour recording, supervisor quotation approvals, counter retail sales, multi-mode payment settlements, and final vehicle delivery gate passes.

```mermaid
graph TD
    REG[Registration Config] --> CUST[Customer & Vehicle Intake]
    CUST --> EST[Estimate & Quotation]
    EST -->|Customer Approves| JC[Job Card Management: JC-xxxx]
    
    ITEM[Item Master] --> PARTS[Job Card Parts Issue & Returns]
    STORE[Store Master] --> PARTS
    LIMITS[Store Transaction Limits] --> PARTS
    SERVICE[Service Master] --> LABOUR[Job Card Labour Tracker]
    USER[User Master: Mechanics] --> LABOUR
    
    PARTS --> DRAFT[Draft Bills & Review]
    LABOUR --> DRAFT
    DRAFT --> BILL[Customer Billing: Tax Invoice]
    TAX[Tax Master: GST Split] --> BILL
    SERIES[Doc Number Series] --> BILL
    
    BILL --> PASS[Vehicle Delivery & Gate Pass]
    BILL --> CRM[Service Reminders: 30/60/90 Days]
    BILL --> MIS[12 Workshop MIS Reports]
```

---

## 2. Sub-Modules Detailed Specifications

### 7.1 Billing Dashboard
- **Hash Route:** `#/billing-dashboard` (Alias: `#/billing`)
- **Primary View:** Workshop Floor Live Kanban & Revenue Command Center.
- **Purpose:** Real-time visual monitoring of workshop throughput:
  - WIP Counters: Active Vehicles On Floor, Vehicles Awaiting Parts, Jobs Completed Pending Billing, Invoiced Awaiting Gate Pass.
  - Financial Metrics: Daily Gross Revenue (Parts vs. Labour), Cash vs. UPI vs. Card Collections, Average Job Card Ticket Size ($/INR).
  - Technician Utilization: Live job assignments, mechanic idle times, and bay occupancy.
- **Dependencies:**
  - **Inward Dependencies:** Live telemetry from `job_cards`, `customer_bills`, and `users`.
  - **Outward Dependencies:** Fast navigation buttons to open Job Cards, create Estimates, or process Billing checkouts.

---

### 7.2 Job Card Management
- **Hash Route:** `#/job-cards` (Alias: `#/job-card-parts`)
- **Primary View:** Vehicle Repair Lifecycle & Workshop Job Card Workbench.
- **Purpose:** Central operational document tracking vehicle maintenance from arrival to workshop exit:
  1. **Intake & Diagnosis:** Records registration number, chassis/engine number, current odometer mileage, fuel gauge level, inventory of personal belongings, and reported customer complaints.
  2. **Mechanic Assignment:** Allocates tasks to certified technicians linked to [User Master](02_USER_ROLES_AND_SECURITY.md).
  3. **Parts Requisition, Issue & Return:**
     - Spare parts are requested directly from the workshop store.
     - Validates [Store Transaction Limits](03_STORE_MASTER_SETUP.md) and stock availability.
     - Mechanics can return unused parts to the store before bill finalization, automatically restoring inventory balance.
  4. **Labour Time Tracker:** Logs start/stop times and maps billable book hours against [Service Master](04_ITEM_MASTER_SETUP.md).
  5. **Status Lifecycle:** `OPEN` $\rightarrow$ `IN_PROGRESS` $\rightarrow$ `PARTS_ALLOCATED` $\rightarrow$ `WORK_COMPLETED` $\rightarrow$ `READY_FOR_BILLING` $\rightarrow$ `BILLED` $\rightarrow$ `DELIVERED` $\rightarrow$ `CLOSED`.
- **Key Fields & Data Model (`job_cards`, `job_card_parts`, `job_card_labour`):**
  - `job_card_id` (PK, e.g., `JC-2026-0128`), `job_card_number`, `facility_id` (FK), `customer_id` (FK), `vehicle_id` (FK), `assigned_technician_id` (FK), `odometer_reading`, `status`, `total_parts_amount`, `total_labour_amount`, `grand_total`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Registration Configuration](01_ORGANIZATION_AND_FACILITIES.md) (Validates required intake fields).
    - [Vehicle Compatibility Master](04_ITEM_MASTER_SETUP.md) (Filters fitment-compatible parts).
    - [Item Master](04_ITEM_MASTER_SETUP.md) & [Stock Balances](06_INVENTORY_MANAGEMENT.md) (Parts issues).
    - [Service Master](04_ITEM_MASTER_SETUP.md) (Standard labour tariffs).
    - [User Master](02_USER_ROLES_AND_SECURITY.md) (Technicians).
  - **Outward Dependencies:**
    - Consumed by [Draft Bills & Review](#74-draft-bills--review) and [Customer Billing](#73-customer-billing).
    - Feeds completed service dates into [CRM Service Reminders](08_CUSTOMER_RELATIONSHIP_CRM.md).

---

### 7.3 Estimate & Quotation
- **Hash Route:** `#/billing-estimates`
- **Primary View:** Pre-Repair Cost Estimator & Customer Approval Terminal.
- **Purpose:** Drafting transparent parts and labour price quotations before commencing extensive mechanical repairs or accidental insurance claims:
  - Supports customer WhatsApp/SMS digital estimate dispatch with digital approval link.
  - One-click seamless conversion: Approved estimates automatically instantiate an active Job Card with pre-populated parts and labour lines, eliminating duplicate data entry.
- **Key Fields & Data Model (`estimates`, `estimate_items`):**
  - `estimate_id` (PK, e.g., `EST-2026-0092`), `estimate_number`, `facility_id` (FK), `customer_id` (FK), `vehicle_id` (FK), `valid_until_date`, `subtotal`, `tax_total`, `grand_total`, `approval_status` (`PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`), `converted_job_card_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Item Master](04_ITEM_MASTER_SETUP.md) and [Service Master](04_ITEM_MASTER_SETUP.md).
    - [Tax Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - Converts directly into [Job Card Management](#72-job-card-management).

---

### 7.4 Draft Bills & Review
- **Hash Route:** `#/draft-bills`
- **Primary View:** Pre-Finalization Supervisory Invoice Review Terminal.
- **Purpose:** Safety check terminal preventing billing errors before generating statutory tax invoices:
  - Service Advisors review parts consumed vs labour performed.
  - Supervisory Discount Authorization: Checks advisor discount limits against [Approval Authorities](02_USER_ROLES_AND_SECURITY.md); requires supervisor credentials if ceiling is breached.
  - Preview GST Split: Inspects CGST/SGST/IGST breakdown and rounding calculations.
- **Dependencies:**
  - **Inward Dependencies:**
    - Unfinalized [Job Cards](#72-job-card-management).
    - [Approval Authorities & Limits](02_USER_ROLES_AND_SECURITY.md).
  - **Outward Dependencies:**
    - Releases reviewed invoices to [Customer Billing](#75-customer-billing) for cashier payment collection.

---

### 7.5 Customer Billing (Counter Sales & Final Invoices)
- **Hash Route:** `#/customer-billing` (Alias: `#/final-bills`, `#/bill-list`)
- **Primary View:** Cashier POS Checkout, Multi-Tender Payment Terminal & Tax Invoice Generator.
- **Purpose:** Executes final financial settlement and invoice generation:
  1. **Dual Billing Modes:**
     - *Workshop Billing:* Settles completed Job Cards (Parts + Labour).
     - *Counter Retail Sales:* Direct over-the-counter spare parts and accessories sale (walk-in customers).
  2. **Split Tender & Multi-Mode Payments:** Accepts combination of Cash, Credit/Debit Card, UPI QR Code, Bank NEFT, and Customer Advance Credit.
  3. **GST Tax Invoice Issuance:** Assigns official tax serial number from [Doc Series Master](01_ORGANIZATION_AND_FACILITIES.md), prints letterhead layout via [Doc Print Config](01_ORGANIZATION_AND_FACILITIES.md), and commits final stock deduction.
- **Key Fields & Data Model (`customer_bills`, `bill_items`, `payment_receipts`):**
  - `bill_id` (PK, e.g., `INV-2026-0412`), `bill_number`, `job_card_id` (FK, nullable), `facility_id` (FK), `customer_id` (FK), `bill_date`, `total_parts_amount`, `total_labour_amount`, `discount_amount`, `cgst_amount`, `sgst_amount`, `igst_amount`, `round_off`, `grand_total`, `payment_status` (`PAID`, `PARTIAL`, `UNPAID`), `cashier_user_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Job Card Management](#72-job-card-management) (or direct Counter Part selection).
    - [Tax Master](01_ORGANIZATION_AND_FACILITIES.md) and [Doc Series Master](01_ORGANIZATION_AND_FACILITIES.md).
    - [Doc Print Configuration Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - Releases authorization to [Vehicle Delivery & Gate Pass](#76-vehicle-delivery--gate-pass).
    - Feeds [12 Workshop MIS Reports](10_MIS_REPORTS_AND_AUDIT.md).
    - Triggers automated CRM service scheduling in [Customer Relationship (CRM)](08_CUSTOMER_RELATIONSHIP_CRM.md).

---

### 7.6 Vehicle Delivery & Gate Pass
- **Hash Route:** `#/vehicle-delivery`
- **Primary View:** Workshop Gate Security Clearance & Vehicle Dispatch.
- **Purpose:** Security control ensuring no customer vehicle leaves the premises without full invoice payment clearance:
  - Gatekeeper scans Job Card number or Vehicle Registration plate.
  - Automatically verifies `payment_status === 'PAID'` (or authorized corporate credit).
  - Generates official security Gate Pass slip with timestamp, odometer reading, and customer acknowledgment signature.
  - Marks vehicle status as `DELIVERED`, officially concluding the workshop visit.
- **Key Fields & Data Model (`gate_passes`):**
  - `gate_pass_id` (PK, e.g., `GP-2026-0115`), `gate_pass_number`, `job_card_id` (FK), `bill_id` (FK), `vehicle_id` (FK), `released_by_user_id` (FK), `exit_timestamp`, `security_notes`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Customer Billing](#75-customer-billing) (Payment clearance verification).
    - [Job Card Management](#72-job-card-management).
  - **Outward Dependencies:**
    - Concludes active floor status, updating [Billing Dashboard](#71-billing-dashboard) and [Operations Dashboard](11_OPERATIONS_DASHBOARD_AND_AUTH.md).

---

*Next Module Reference: [08_CUSTOMER_RELATIONSHIP_CRM.md](08_CUSTOMER_RELATIONSHIP_CRM.md)*

