# 10. MIS Reports & System Audit Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Executive Intelligence, Immutable Audit Logging, and 12 Comprehensive Workshop & Billing Registers*

---

## 1. Suite Overview & Role in System

The **MIS Reports & System Audit Suite** delivers real-time business intelligence, financial auditing, statutory GST reconciliation, and forensic activity tracking. It synthesizes operational data across Billing, Job Cards, Inventory, Procurement, and User Access into actionable insights and tamper-proof compliance ledgers.

```mermaid
graph TD
    BILL[Customer Bills & Receipts] --> MIS[Consolidated Workshop MIS Engine]
    JC[Job Cards & Unbilled WIP] --> MIS
    INV[Inventory & Stock Adjustments] --> MIS
    USERS[User Actions & Approvals] --> AUDIT[Immutable System Audit Trail]
    
    MIS --> REP1[1. Bill Register & Summary]
    MIS --> REP2[2. Customer & Vehicle Billing]
    MIS --> REP3[3. Job Card & Unbilled WIP]
    MIS --> REP4[4. Item & Service Revenue]
    MIS --> REP5[5. Payment & Receipt Register]
    MIS --> REP6[6. Outstanding & Receivables]
    MIS --> REP7[7. Cashier & Collection]
    MIS --> REP8[8. Discount & Tax Report]
    MIS --> REP9[9. Cancellations & Reversals]
    MIS --> REP10[10. Revision History]
    MIS --> REP11[11. Billing Audit Trail]
    MIS --> REP12[12. Revenue & Facility Performance]
    
    MIS --> EXEC[Executive MIS Reports Dashboard]
```

---

## 2. Sub-Modules Detailed Specifications

### 10.1 Executive MIS Reports Dashboard
- **Hash Route:** `#/reports`
- **Primary View:** Executive Multi-Branch Performance Dashboard.
- **Purpose:** High-level strategic overview for Directors and General Managers:
  - Monthly Revenue Run-Rate (Parts vs. Labour split).
  - Profitability Margins by Vehicle Model and Job Type.
  - Inventory Turnover Ratio & Aging Analysis (Slow-moving >90 days, Dead stock >180 days).
  - Multi-facility comparison charts benchmarking revenue per bay and labour productivity.
- **Dependencies:**
  - **Inward Dependencies:** Aggregates transactions from `customer_bills`, `job_cards`, `inventory_balances`, and `facilities`.
  - **Outward Dependencies:** Strategic planning, procurement budgeting, and dealership expansion.

---

### 10.2 Immutable System Audit Trail
- **Hash Route:** `#/audit`
- **Primary View:** System-Wide Cryptographic Audit Ledger & Filter Terminal.
- **Purpose:** Tamper-proof, append-only chronological log of every critical system state mutation:
  - Event metadata: Exact Timestamp, Actor User ID, Client IP Address, Module Name, Entity Type, Record ID, Action (`INSERT`, `UPDATE`, `DELETE`, `APPROVE`, `REOPEN`, `CANCEL`).
  - Delta payload: Stores `pre_change_state_json` and `post_change_state_json` side-by-side.
  - Non-repudiation: Entries cannot be edited, overwritten, or deleted by any user (including Superadmins).
- **Key Fields & Data Model (`system_audit_log`):**
  - `audit_id` (PK), `facility_id` (FK), `actor_user_id` (FK), `action_timestamp`, `module_code`, `entity_name`, `entity_id`, `action_type`, `old_values_json`, `new_values_json`, `ip_address`, `user_agent`.
- **Dependencies:**
  - **Inward Dependencies:** Auto-populated by PostgreSQL database triggers and application API middleware.
  - **Outward Dependencies:** Primary evidentiary source for internal, statutory, and tax audits.

---

## 3. The 12 Consolidated Workshop & Billing Reports (`#/mis-reports`)

The consolidated reporting workbench (`#/mis-reports`) provides 12 specialized diagnostic reports:

### Report 1: Bill Register & Billing Summary
- **Query Param:** `#/mis-reports?report=BILL_REGISTER`
- **Purpose:** Complete sequential register of all tax invoices generated within a selected date range.
- **Data Columns:** Invoice Date, Invoice No, Job Card No, Customer Name, Vehicle Reg, Total Parts (₹), Total Labour (₹), Total Discount (₹), Taxable Amount (₹), CGST (₹), SGST (₹), Round Off, Net Invoice Total (₹), Payment Status.
- **Business Rule:** Reconciles daily sales register with General Ledger totals.

### Report 2: Customer & Vehicle Billing Report
- **Query Param:** `#/mis-reports?report=CUSTOMER_VEHICLE`
- **Purpose:** Customer-centric and vehicle-centric billing history.
- **Data Columns:** Customer Code, Mobile, Vehicle Make & Model, Chassis No, Engine No, Total Visits, Lifetime Spend, Average Spend Per Visit, Last Visit Date.
- **Business Rule:** Identifies VIP high-spend fleet customers vs. single-visit attrition.

### Report 3: Job Card & Unbilled Report
- **Query Param:** `#/mis-reports?report=JOBCARD_UNBILLED`
- **Purpose:** Monitors Work-in-Progress (WIP) and prevents unbilled revenue leakage.
- **Data Columns:** Job Card No, Vehicle Reg, Check-in Date, Days in Workshop (Aging), Assigned Technician, Consumed Parts Value (Issued but Unbilled), Accrued Labour Value, Current Job Status.
- **Business Rule:** Highlights jobs stuck on the workshop floor >48 hours to accelerate vehicle delivery turnaround.

### Report 4: Item & Service Revenue Report
- **Query Param:** `#/mis-reports?report=ITEM_SERVICE_REVENUE`
- **Purpose:** Revenue breakdown analyzed by individual spare part SKU and labour service code.
- **Data Columns:** Item/Service Code, Description, Category, Quantity Sold, Total Revenue Generated, Cost of Goods Sold (COGS), Gross Profit Margin (₹), Margin %.
- **Business Rule:** Distinguishes high-margin scheduled maintenance services from low-margin competitive over-the-counter parts.

### Report 5: Payment & Receipt Register
- **Query Param:** `#/mis-reports?report=PAYMENT_RECEIPT_REGISTER`
- **Purpose:** Audit ledger of all monetary collections, advance deposits, and settlement receipts.
- **Data Columns:** Receipt No, Receipt Date, Invoice Reference, Customer Name, Payment Mode (Cash, UPI QR, Card, Cheque, Bank Transfer), Transaction / UTR Ref No, Amount Received (₹), Cashier Name.
- **Business Rule:** Facilitates daily evening cash drawer balancing and bank deposit reconciliation.

### Report 6: Outstanding & Receivable Report
- **Query Param:** `#/mis-reports?report=OUTSTANDING_RECEIVABLE`
- **Purpose:** Credit management and aging analysis of unpaid or partially paid customer/fleet bills.
- **Data Columns:** Customer Name, Mobile, Invoice No, Invoice Date, Total Bill Amount, Amount Paid, Balance Due, Aging Buckets (0–15 Days, 16–30 Days, 31–60 Days, >60 Days).
- **Business Rule:** Enforces credit limits and triggers reminder calls before booking new service appointments for defaulting accounts.

### Report 7: Cashier & Cash Collection Report
- **Query Param:** `#/mis-reports?report=CASHIER_COLLECTION`
- **Purpose:** Cashier accountability and shift settlement register.
- **Data Columns:** Cashier User ID, Cashier Name, Facility, Shift Date, Total Bills Processed, Cash Handled (₹), Digital Collections (₹), Discrepancy / Shortage (₹), Handover Sign-off Status.
- **Business Rule:** Every cashier must perform a shift closing balance match before logging out.

### Report 8: Discount & Tax Report
- **Query Param:** `#/mis-reports?report=DISCOUNT_TAX`
- **Purpose:** Supervisory oversight on concession leakages and statutory GST compliance breakdown.
- **Data Columns:** Invoice No, Date, Gross Total, Discount Given (₹), Discount % of Bill, Authorizing User ID, Concession Reason Code, 5% Tax Base, 12% Tax Base, 18% Tax Base, 28% Tax Base, Total Output Tax.
- **Business Rule:** Flags invoices where discounts exceeded standard advisor thresholds for managerial review.

### Report 9: Bill & Receipt Cancellation Report
- **Query Param:** `#/mis-reports?report=CANCELLATION_REPORT`
- **Purpose:** Forensic tracking of voided transactions and reversed payments.
- **Data Columns:** Cancelled Voucher No, Type (`INVOICE_CANCEL` or `RECEIPT_CANCEL`), Original Value, Cancellation Date & Time, Cancelled By User ID, Supervisory Approval ID, Mandatory Cancellation Reason.
- **Business Rule:** Every cancellation automatically reverses inventory deductions and restores job card status to active WIP.

### Report 10: Bill Revision & Reopening History
- **Query Param:** `#/mis-reports?report=REVISION_HISTORY`
- **Purpose:** Complete audit trail of invoices unfinalized, amended, or reopened after initial closure.
- **Data Columns:** Invoice No, Revision Number (Rev 1, Rev 2), Modification Timestamp, Modified By, Parts Added/Removed, Price Adjustments, Reason for Revision.
- **Business Rule:** Prevents silent post-billing tampering by preserving all prior versions in database history.

### Report 11: Billing Audit Trail Report
- **Query Param:** `#/mis-reports?report=BILLING_AUDIT_TRAIL`
- **Purpose:** Dedicated billing subsystem activity log tracking draft saves, estimate approvals, invoice prints, and receipt dispatches.
- **Data Columns:** Event Timestamp, User ID, Client Terminal IP, Event Action, Document Type, Record Reference, Payload Summary.
- **Business Rule:** Used during external statutory auditor reviews to demonstrate transactional integrity.

### Report 12: Revenue & Facility Performance Report
- **Query Param:** `#/mis-reports?report=REVENUE_FACILITY_PERFORMANCE`
- **Purpose:** Comparative multi-branch workshop benchmarking.
- **Data Columns:** Facility Code, Facility Name, Total Job Cards Completed, Parts Revenue, Labour Revenue, Total Revenue, Average Ticket Value, Customer Satisfaction Index, Bay Occupancy %.
- **Business Rule:** Enables executive management to evaluate workshop profitability across branches.

---

*Next Module Reference: [11_OPERATIONS_DASHBOARD_AND_AUTH.md](11_OPERATIONS_DASHBOARD_AND_AUTH.md)*

