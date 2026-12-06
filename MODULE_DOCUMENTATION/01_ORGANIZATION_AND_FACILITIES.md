# 01. Organization & Facility Setup Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Foundational Corporate Entity, Geographical, Statutory, Tax, and Numbering Configuration*

---

## 1. Suite Overview & Role in System

The **Organization & Facility Setup Suite** forms the bedrock (Level 0 and Level 1) of the entire StockIQ platform. It defines the corporate identities, workshop locations, physical branches, statutory tax structures, document numbering prefixes, and financial calendars.

No operational or transactional activity (such as generating an invoice, checking into a workshop, or stocking an item) can occur without the parameters configured in this suite.

```mermaid
graph TD
    ADDR[Address Master: Country/State/City/Pincode] --> ORG[Organisation Master]
    COMMON[Common Master: Lookup Types] --> ORG
    ORG --> FAC[Facility Master: Workshops & Warehouses]
    FAC --> SERIES[Doc Number Series Master]
    FAC --> PRINT[Doc Print Configuration]
    FAC --> HOLIDAY[Holiday Master]
    TAX[Tax Master: GST Slabs] --> BILLING[Downstream: Billing, PO, GRN]
    CAL[Financial Calendar Master] --> CLOSE[Downstream: Month Lock & FY Ledger]
    REG[Registration Config] --> CRM[Downstream: Customer & Vehicle Intake]
```

---

## 2. Sub-Modules Detailed Specifications

### 1.1 Organisation Master
- **Hash Route:** `#/organizations` (Alias: `#/org-location`)
- **Primary View:** Enterprise Organization List and Legal Profile Editor.
- **Purpose:** Manages legal entities, parent corporate profiles, corporate identification numbers (CIN), registered head offices, corporate PAN, and official branding.
- **Key Fields & Data Model (`organizations`):**
  - `org_id` (PK, e.g., `ORG-001`), `legal_name`, `trade_name`, `cin_number`, `pan_number`, `email`, `phone`, `registered_address_id`, `logo_url`, `currency_code`, `status` (`ACTIVE`/`INACTIVE`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Address Master](#19-address-master) (`addresses`): Required for binding the registered office address.
  - **Outward Dependencies:**
    - [Facility Master](#12-facility-master): Every facility/workshop must link to a parent organization.
    - [Financial Calendar Master](#14-financial-calendar-master): Configured per organization.
    - [Document Print Configuration](#13-document-print-configuration-master): Letterhead headers use organization legal details.

---

### 1.2 Facility Master (Branches & Workshops)
- **Hash Route:** `#/branches` (Alias: `#/facilities`)
- **Primary View:** Workshop & Branch Facility Directory with Geolocation & Geofence Configuration.
- **Purpose:** Represents physical operating branches, service centers, and central warehouse distribution hubs. Houses GPS coordinates (latitude/longitude) and geofence radius thresholds used for location-verified biometric attendance.
- **Key Fields & Data Model (`facilities` / `branches`):**
  - `facility_id` (PK, e.g., `MSC-001`), `org_id` (FK), `facility_name`, `facility_code`, `facility_type` (`WORKSHOP`, `WAREHOUSE`, `DEALERSHIP`, `HYBRID`), `gstin`, `latitude`, `longitude`, `geofence_radius_meters` (Default: 100m), `contact_person`, `phone`, `email`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Organisation Master](#11-organisation-master): Parent corporate entity.
    - [Address Master](#19-address-master): Geographical location linkage.
  - **Outward Dependencies:**
    - [Store Master](03_STORE_MASTER_SETUP.md): Every physical store (Main Store, Service Store) belongs to a facility.
    - [User Master](02_USER_ROLES_AND_SECURITY.md): Every user is assigned a primary operating facility.
    - [HR Attendance & Biometrics](09_HUMAN_RESOURCES_HR.md): GPS geofence checks match punch coordinates against facility lat/long.
    - [Job Cards & Billing](07_BILLING_AND_JOB_CARD.md): Workshop throughput and billing revenue are segmented per facility.

---

### 1.3 Document Print Configuration Master
- **Hash Route:** `#/doc-print-config` (Alias: `#/document-print-config`)
- **Primary View:** WYSIWYG Print Layout Configurator & Letterhead Customizer.
- **Purpose:** Controls printable invoice templates, job card summary sheets, estimate quotations, and gate passes. Supports custom header/footer logos, statutory declaration text, GST disclosures, bank account QR codes, and terms & conditions.
- **Key Fields & Data Model (`document_print_configs`):**
  - `config_id` (PK), `facility_id` (FK, or `GLOBAL`), `document_type` (`BILL_INVOICE`, `JOB_CARD`, `ESTIMATE`, `GATE_PASS`, `GRN_RECEIPT`, `PO_PRINT`), `header_html`, `footer_html`, `terms_and_conditions`, `show_qr_code`, `show_authorized_signatory`, `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](#12-facility-master) (Optional override per facility).
    - [Organisation Master](#11-organisation-master) (Default letterhead info).
  - **Outward Dependencies:**
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md): Renders customer tax invoice PDF/Print view.
    - [Gate Pass & Delivery](07_BILLING_AND_JOB_CARD.md): Renders gate pass print slip.
    - [Purchase Orders & GRN](05_PROCUREMENT_SUITE.md): Renders vendor PO dispatch copies.

---

### 1.4 Financial Calendar Master
- **Hash Route:** `#/financial-calendar`
- **Primary View:** Financial Year (FY) Definition and Quarter Period Manager.
- **Purpose:** Configures accounting financial years (e.g., `FY 2026-27`), active accounting periods, quarter bounds (Q1, Q2, Q3, Q4), and tax closing locks.
- **Key Fields & Data Model (`financial_calendars`):**
  - `calendar_id` (PK), `org_id` (FK), `fy_code` (e.g., `FY-2026-27`), `start_date` (`2026-04-01`), `end_date` (`2027-03-31`), `is_locked`, `is_current_fy`, `created_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Organisation Master](#11-organisation-master).
  - **Outward Dependencies:**
    - [Document Number Series Master](#15-document-number-series-master): Numbering series reset annually based on the active FY.
    - [Monthly Attendance Lock & Payroll Export](09_HUMAN_RESOURCES_HR.md): Attendance locks are validated against active FY bounds.
    - [MIS Reports & Ledger](10_MIS_REPORTS_AND_AUDIT.md): Financial reporting filters default to the current FY bounds.

---

### 1.5 Document Number Series Master
- **Hash Route:** `#/doc-series` (Alias: `#/document-series`)
- **Primary View:** Transaction Series Sequence Configuration & Auto-Increment Rule Engine.
- **Purpose:** Generates unique, non-colliding human-readable serial numbers across all system transactions (Job Cards, Tax Invoices, Estimates, Gate Passes, Purchase Orders, GRNs, Stock Adjustments, Transfer Dispatches). Supports custom prefixes, facility codes, year codes, padding length, and counter resets.
- **Key Fields & Data Model (`document_number_series`):**
  - `series_id` (PK), `facility_id` (FK), `document_type` (`INVOICE`, `JOB_CARD`, `ESTIMATE`, `GATE_PASS`, `PO`, `GRN`, `TRANSFER_DISPATCH`, `STOCK_ADJUSTMENT`), `prefix` (e.g., `INV/MSC1/26-27/`), `suffix`, `starting_number`, `current_number`, `padding_digits` (e.g., `5` -> `00001`), `reset_frequency` (`YEARLY`, `MONTHLY`, `NEVER`), `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](#12-facility-master): Series are isolated per facility to prevent sequential collisions across workshops.
    - [Financial Calendar Master](#14-financial-calendar-master): Used for year-code formatting.
  - **Outward Dependencies:**
    - [Job Card & Billing Suite](07_BILLING_AND_JOB_CARD.md): Consumed on every job card opening, estimate saving, and invoice generation.
    - [Procurement Suite](05_PROCUREMENT_SUITE.md): Consumed for PO and GRN tracking codes.
    - [Inventory Management](06_INVENTORY_MANAGEMENT.md): Consumed for Transfer and Adjustment vouchers.

---

### 1.6 Holiday Master
- **Hash Route:** `#/holiday-master` (Alias: `#/holidays`)
- **Primary View:** Annual Holiday Calendar with National, Regional, and Workshop Overrides.
- **Purpose:** Configures statutory public holidays, company festivals, and optional branch closures. Supports declaring whether a holiday is paid or unpaid, and whether emergency workshop shifts receive double-time overtime or comp-off credits.
- **Key Fields & Data Model (`holiday_master`):**
  - `holiday_id` (PK), `holiday_name`, `holiday_date`, `facility_id` (FK, `NULL` for all branches), `holiday_type` (`STATUTORY_NATIONAL`, `STATE_RESTRICTED`, `DEALERSHIP_SPECIAL`), `is_paid` (Boolean), `applicable_year`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](#12-facility-master) (for branch-specific regional holiday rules).
  - **Outward Dependencies:**
    - [Daily Attendance Register & Shifts](09_HUMAN_RESOURCES_HR.md): Automatically marks attendance status as `HLD` (Holiday) on configured dates.
    - [Leave Management & Comp-Off](09_HUMAN_RESOURCES_HR.md): Prevents deducting employee leave balance if a requested leave falls on a paid holiday, and awards comp-off credits if staff works on a holiday.

---

### 1.7 Registration Configuration
- **Hash Route:** `#/registration-config` (Alias: `#/registration-configuration`)
- **Primary View:** Intake Validation Policies & Mandatory Field Governance.
- **Purpose:** Controls business rules for customer and vehicle onboarding in the workshop. Specifies whether Aadhaar/National ID, mobile OTP, vehicle chassis number, engine number, or odometer readings are mandatory or optional at vehicle intake.
- **Key Fields & Data Model (`registration_configurations`):**
  - `config_id` (PK), `facility_id` (FK), `require_customer_id_proof`, `require_mobile_otp_validation`, `require_vehicle_engine_no`, `require_insurance_policy_details`, `allow_duplicate_chassis`, `max_vehicles_per_customer`, `updated_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](#12-facility-master).
  - **Outward Dependencies:**
    - [Job Card Management](07_BILLING_AND_JOB_CARD.md): Evaluated when creating new customer/vehicle records during workshop check-in.
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md): Enforced for counter sales customer profile capture.

---

### 1.8 Common Master
- **Hash Route:** `#/common-master`
- **Primary View:** Centralized Lookup Dictionary & System Value Types.
- **Purpose:** Manages system-wide enumerated dropdown values to ensure data uniformity across the entire platform. Handles Titles, Genders, Relationship Types, Concession/Discount Reasons, Bill Cancellation Reasons, Stock Write-Off Reasons, and Separation Reasons.
- **Key Fields & Data Model (`common_masters`):**
  - `master_id` (PK), `lookup_type` (`GENDER`, `SALUTATION`, `DISCOUNT_REASON`, `CANCELLATION_REASON`, `WRITE_OFF_REASON`, `RELATIONSHIP_TYPE`, `PAYMENT_MODE`), `lookup_code`, `display_label`, `sort_order`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None (Independent Level 0 Master).
  - **Outward Dependencies:**
    - [User Master & Employee Master](02_USER_ROLES_AND_SECURITY.md): Genders, titles, relationship types.
    - [Customer Billing & Job Cards](07_BILLING_AND_JOB_CARD.md): Discount reasons, cancellation reasons, payment tender modes.
    - [Stock Adjustments](06_INVENTORY_MANAGEMENT.md): Physical count discrepancy and write-off reasons.

---

### 1.9 Address Master
- **Hash Route:** `#/address-master` (Includes: `#/countries`, `#/states`, `#/districts`, `#/cities`, `#/pincodes`)
- **Primary View:** Cascading Geographical Hierarchy Explorer.
- **Purpose:** Maintains statutory geographic boundaries: Countries, Indian States (with 2-digit GST state codes), Districts, Talukas/Cities, and 6-digit Pincodes.
- **Key Fields & Data Model (`countries`, `states`, `districts`, `cities`, `pincodes`):**
  - `country_id`, `state_id`, `state_name`, `gst_state_code` (e.g., `27` for Maharashtra), `district_id`, `city_id`, `pincode`, `post_office_name`.
- **Dependencies:**
  - **Inward Dependencies:** None (Level 0 Base Master).
  - **Outward Dependencies:**
    - [Organisation Master](#11-organisation-master) & [Facility Master](#12-facility-master): Factory/branch geographical addresses.
    - [Supplier Master](05_PROCUREMENT_SUITE.md): Vendor billing/shipping addresses.
    - [Tax Master](#110-tax-master): Intra-state vs. Inter-state GST calculation depends on matching vendor/customer state GST code against the facility GST state code.

---

### 1.10 Tax Master
- **Hash Route:** `#/tax-master`
- **Primary View:** GST / Tax Slabs Configuration and Statutory Applicability.
- **Purpose:** Defines Goods and Services Tax (GST) schedules, statutory percentage slabs (0%, 5%, 12%, 18%, 28%), and automatic split calculation rules (CGST 50% + SGST 50% for Intra-state; IGST 100% for Inter-state).
- **Key Fields & Data Model (`tax_masters`, `tax_slabs`):**
  - `tax_id` (PK), `tax_code` (e.g., `GST-18`), `tax_name`, `total_rate_percent` (`18.00`), `cgst_rate` (`9.00`), `sgst_rate` (`9.00`), `igst_rate` (`18.00`), `cess_rate` (`0.00`), `effective_from`, `effective_to`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None (Level 0 Base Master).
  - **Outward Dependencies:**
    - [HSN / SAC Master](04_ITEM_MASTER_SETUP.md): Every HSN and SAC labour code maps to an active Tax Code.
    - [Customer Billing & Estimates](07_BILLING_AND_JOB_CARD.md): Dynamic line-item tax calculation engine.
    - [Purchase Orders & GRN](05_PROCUREMENT_SUITE.md): Landed cost and input tax credit (ITC) calculations.

---

*Next Module Reference: [02_USER_ROLES_AND_SECURITY.md](02_USER_ROLES_AND_SECURITY.md)*

