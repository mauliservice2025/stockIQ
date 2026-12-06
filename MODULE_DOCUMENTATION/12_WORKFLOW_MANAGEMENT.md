# 12. Workflow Management Suite

**StockIQ Enterprise Inventory & Supply Chain Management System (Two-Wheeler Garage Management)**  
*Configurable Business Workflow Engine, GST Applicability Workflow, and Advance Payment Applicability Workflow*  
**Status:** Approved Specification (In Implementation)

---

## 1. Executive Overview & Purpose

The **Workflow Management Suite** provides a centralized, configurable governance layer that allows workshop administrators and business owners to **define, enable, disable, and parameterize operational workflows** without code changes.

By decoupling business rules from hardcoded UI/billing logic, multi-branch two-wheeler dealerships and independent garages can tailor system behavior to their statutory registration (e.g., GST-registered vs. non-GST/composition workshops) and cash-flow practices (e.g., advance collection for special-order spare parts or major engine overhauls).

### 1.1 Architectural Fit in StockIQ

Based on the existing StockIQ architecture:
- **Level 0 / Level 1 Configuration (`Organization & Facility Setup`):** Workflow definitions and facility-level overrides sit alongside `Tax Master` (`#/tax-master`), `Document Number Series` (`#/doc-series`), and `Registration Configuration` (`#/registration-config`).
- **Existing Foundation Reused:**
  - **GST:** `facilities.is_gst_applicable`, `TaxMasterModule` (`js/modules/tax-master.js`), `Item Master` item-wise GST rates, and `ServiceMasterModule` (`js/modules/service-master.js`, SAC `998729` / `tax_rate`).
  - **Advance Payments:** `customer_advance_receipts`, `customer_advance_adjustments`, and `customer_advance_refunds` tables in `database/schema.sql` and `/api/advances/*` endpoints in `server.js`.
  - **Billing & Job Cards:** `BillingModule` (`js/modules/billing.js`, `#/job-cards`, `#/customer-billing`).

```mermaid
graph TD
    WF["Workflow Management Master<br>(#/workflow-management)"] --> WF_GST["1. GST Applicability Workflow"]
    WF --> WF_ADV["2. Advance Payment Applicability Workflow"]

    WF_GST -->|Parts GST Flag| ITEM["Item Master<br>(Item-wise GST Rates)"]
    WF_GST -->|Labour GST Flag| LABOUR["Service Master / Labour<br>(Configured Labour GST %)"]
    ITEM --> BILL["Customer Billing & Tax Invoice<br>(Separate Parts & Labour GST Breakup)"]
    LABOUR --> BILL

    WF_ADV -->|Enabled/Disabled| JCL["Job Card List<br>(Collect Advance Button)"]
    JCL --> ADV_REC["Advance Collection<br>(Multiple Receipts per Job Card / Vehicle)"]
    ADV_REC --> SETTLE["Final Bill Settlement<br>(Auto-Retrieve & Adjust Advances)"]
    SETTLE -->|Advance > Bill| CHOICE{"Remaining Balance Action"}
    CHOICE -->|Refund| REFUND["Advance Refund Workflow<br>(Refund Receipt & Audit)"]
    CHOICE -->|Keep as Advance| KEEP["Retain Balance on<br>Job Card / Vehicle"]
    SETTLE -->|Advance < Bill| PAY["Collect Remaining Payable<br>(Cash / UPI / Card / NEFT)"]
```

---

## 2. Workflow Management Framework (Master Provision)

### 2.1 Hash Route & Navigation
- **Proposed Hash Route:** `#/workflow-management` (under **Organization & Facility Setup** / **System Configuration**).
- **RBAC Permission Key:** `WORKFLOW_MANAGEMENT` (View, Edit, Enable/Disable actions governed by [User Roles & Security](02_USER_ROLES_AND_SECURITY.md)).

### 2.2 Core Capabilities
1. **Workflow Registry (`workflow_definitions`):**
   - Stores system-defined and extensible workflow templates (`workflow_code`, `workflow_name`, `module_domain`, `description`, `config_schema`, `is_system_defined`).
2. **Workflow Activation & Configuration (`workflow_configurations`):**
   - Master enable/disable toggle (`is_enabled`: `true` / `false`) per workflow.
   - Sub-options / parameters stored as structured configuration (e.g., JSONB `config_values`) scoped at Organization or Facility level.
3. **Runtime Evaluation:**
   - Frontend UI modules (e.g., `BillingModule`) fetch active workflow flags on load/route entry to show/hide controls (such as the **Collect Advance** button) and adjust tax calculation previews.
   - Backend APIs (`server.js`) enforce workflow rules server-side during invoice generation, advance collection, adjustment, and refund so UI state cannot be bypassed.
4. **Configuration Audit Trail:**
   - Every toggle or parameter change logs `changed_by`, `changed_at`, `previous_state`, and `new_state` in `audit_logs`.

---

## 3. Workflow 1: GST Applicability Workflow

### 3.1 Objective
Provide configurable GST applicability options so that, based on the selected configuration, GST is calculated on **Parts**, **Labour**, **both**, or **neither**.

### 3.2 Workflow Configuration
- **Master Configuration Name:** `GST Applicability Workflow` (`workflow_code: GST_APPLICABILITY`)
- **Master Toggle:** Enable / Disable `GST Applicability Workflow`.
- **Sub-Options (displayed when the master workflow is enabled):**
  1. **GST Applicable on Parts** (`gst_on_parts`: Boolean — independent toggle)
  2. **GST Applicable on Labour** (`gst_on_labour`: Boolean — independent toggle)
- **Labour GST Rate Configuration:** Configurable default GST percentage for labour charges (e.g., 18% per SAC `998729`, or service-level rate from Service Master).

### 3.3 System Behaviour

| GST on Parts | GST on Labour | System Calculation Behaviour |
| :---: | :---: | :--- |
| **Enabled** | **Disabled** | Calculates GST **only on Parts** using item-wise GST rates configured in the Item Master. Labour charges carry `0%` / no GST. |
| **Disabled** | **Enabled** | Calculates GST **only on Labour** using the configured labour GST percentage. Parts carry `0%` / no GST. |
| **Enabled** | **Enabled** | Calculates GST on **both Parts and Labour** independently according to their respective rates. |
| **Disabled** | **Disabled** | No GST is applied to either Parts or Labour (or when master workflow is disabled). |

#### Key Calculation & Display Rules
1. **Parts GST:** Calculated per line item using the item-wise GST rate configured in the **Item Master** (split into CGST + SGST for intra-state or IGST for inter-state, as applicable).
2. **Labour GST:** Calculated on labour charges as per the configured labour GST percentage.
3. **Separate GST Display:** Draft Bills, Final Bill Settlement screens, and Printable Invoices must calculate and display:
   - Parts Subtotal & **Parts GST Amount**
   - Labour Subtotal & **Labour GST Amount**
   - **Total GST Amount** (Parts GST + Labour GST) and **Grand Total**
4. **Final Bill Printout:** Displays the itemized/component-wise GST breakup (Parts GST vs. Labour GST) and the total GST amount clearly.

---

## 4. Workflow 2: Advance Payment Applicability Workflow

### 4.1 Objective
Enable workshops to collect one or more advance payments against a specific **Job Card / Vehicle** before generating the final bill, and seamlessly adjust, retain, or refund those advances during or outside final bill settlement.

### 4.2 Workflow Configuration
- **Master Configuration Name:** `Advance Payment Applicability Workflow` (`workflow_code: ADVANCE_PAYMENT_APPLICABILITY`)
- **Behavior When Enabled:**
  - Displays the **Collect Advance** button on the **Job Card List** screen (`#/job-cards`).
  - Enables advance collection, bill settlement advance adjustment, and advance refund actions.
- **Behavior When Disabled:**
  - The **Collect Advance** button and related advance payment collection/adjustment UI controls are hidden/unavailable.
- **Core Rules:**
  - Users can collect advance payments **multiple times** against the same Job Card / Vehicle.
  - Each advance collection generates a **separate payment receipt** (e.g., `ADV/2026-27/00001`).
  - Every advance receipt is linked to the respective **Customer** (`customer_cin` / `customer_id`) and **Vehicle / Job Card** (`vehicle_reg_no`, `job_card_id` / `job_card_no`).

### 4.3 Advance Collection Workflow
1. User navigates to the **Job Card List** (`#/job-cards`) and selects a Job Card.
2. User clicks the **Collect Advance** button.
3. System opens the Advance Collection modal displaying Customer, Vehicle, and Job Card details (plus any previously collected advance balance).
4. User enters the **Advance Amount** (must be > 0) and selects the **Payment Mode** (Cash, UPI, Card, Bank Transfer/NEFT, etc.) and optional payment reference.
5. On submission, the system:
   - Saves the transaction in `customer_advance_receipts` with `available_balance = total_amount`.
   - Generates a separate, printable **Advance Payment Receipt**.
   - Links the receipt to the Customer and Vehicle / Job Card.
6. User may repeat this process to collect additional advances against the same Vehicle / Job Card whenever required.

### 4.4 Advance Adjustment During Final Bill Settlement
During **Final Bill Settlement** (`#/customer-billing`), the system automatically retrieves and displays all available advance receipts (`available_balance > 0`) linked to the respective **Vehicle / Job Card**.

#### Scenario 1: Advance Amount Is Greater Than the Bill Amount
- *Example:* Advance Collected = ₹1,000 | Final Bill Amount = ₹700 | Remaining Advance = ₹300
- **System Behaviour:**
  1. Consumes **₹700** from the available advance amount against the final bill.
  2. Displays the remaining advance amount of **₹300** during bill settlement.
  3. Presents two explicit options for the remaining ₹300:
     - **Refund** the remaining advance amount to the customer (opens/triggers refund mode selection across available payment modes and generates a refund receipt).
     - **Keep as Advance** against the same Vehicle / Job Card (retains ₹300 in `available_balance` for future adjustment).

#### Scenario 2: Multiple Advance Receipts and Advance Amount Greater Than the Bill Amount
- *Example:* Receipt #1 = ₹1,000, Receipt #2 = ₹1,000 (Total = ₹2,000) | Final Bill Amount = ₹1,800 | Remaining Advance = ₹200
- **System Behaviour:**
  1. Displays **all available advance receipts separately** (receipt number, date, payment mode, available balance).
  2. Allows the user to select and consume the available advance receipts against the final bill (adjusting a total of **₹1,800** across the selected receipts, e.g., ₹1,000 from Receipt #1 + ₹800 from Receipt #2).
  3. Displays the remaining advance amount of **₹200**.
  4. Provides the two options:
     - **Refund** the remaining ₹200 to the customer via available payment modes.
     - **Keep as Advance** so the remaining ₹200 stays available against the Vehicle / Job Card for future adjustment.

#### Scenario 3: Advance Amount Is Less Than the Bill Amount
- *Example:* Advance Collected = ₹1,000 | Final Bill Amount = ₹1,200 | Remaining Payable Amount = ₹200
- **System Behaviour:**
  1. Automatically consumes the available advance amount of **₹1,000** against the final bill.
  2. Displays the remaining payable amount of **₹200**.
  3. Allows the user to collect the remaining ₹200 through the available payment modes (Cash, UPI, Card, etc., including split tender).
  4. Final bill displays the **Advance Adjustment** (₹1,000) and the **Remaining Payment Details** (₹200) separately.

### 4.5 Advance Refund Workflow
Users can initiate an advance refund against a Vehicle / Job Card whenever required (either during bill settlement excess handling or as a standalone refund):
1. System displays the available refundable advance balance per receipt / Job Card / Vehicle.
2. User enters the **Refund Amount** (≤ available refundable balance) and selects the **Payment Mode** (Cash, UPI, Bank Transfer, etc.) and reason/remarks.
3. System processes the refund **immediately** (no separate manager approval gate required), deducts the refunded amount from `available_balance`, and updates `refunded_amount`.
4. System generates a **Refund Receipt** (`REF/YYYY-YY/xxxxx`) and records the transaction in `customer_advance_refunds` with status `PROCESSED`.

### 4.6 Transaction History & Audit Trail
The system maintains a complete, queryable ledger linked to **Customer** and **Vehicle / Job Card** covering:
- All **Advance Collection Receipts** (receipt no., date/time, amount, payment mode, collected by).
- **Multiple Advance Collection Transactions** per Job Card / Vehicle.
- **Advance Adjustments** against final bills (adjustment voucher no., invoice no., amount adjusted, balance before/after).
- **Refund Transactions** (refund voucher no., amount, payment mode, reason, processed/approved by).
- **Remaining Advance Balance** per receipt and cumulative per Vehicle / Job Card.
- **Payment Modes** used for all collections and refunds.

---

## 5. Proposed Data Model & API Extensions (High-Level)

*Note: No schema changes or code have been implemented yet. Below is the proposed technical blueprint for approval.*

### 5.1 New Tables for Workflow Management
1. `workflow_definitions`: `id`, `workflow_code` (UNIQUE), `workflow_name`, `category`, `description`, `default_config` (JSONB), `is_active`.
2. `workflow_configurations`: `id`, `workflow_code` (FK), `facility_id` (nullable for org-wide default), `is_enabled` (BOOLEAN), `config_json` (JSONB), `updated_by`, `updated_at`.

### 5.2 Extensions to Existing Billing & Advance Tables
- **Final Bill / Invoice Records:** Store `parts_subtotal`, `parts_gst_amount`, `labour_subtotal`, `labour_gst_amount`, `total_gst_amount`, `advance_adjusted_amount`, `net_payable_amount`, and `gst_workflow_snapshot` (to preserve historical tax rules applied at the time of billing).
- **Advance Tables (`customer_advance_receipts`, `customer_advance_adjustments`, `customer_advance_refunds`):** Already present in `database/schema.sql`; ensure `vehicle_reg_no` / `job_card_id` / `job_card_no` indexing and linkage are consistently populated and exposed in the Job Card List & Billing Settlement UIs.

---

## 6. Expected Outcome
- Businesses can independently enable/disable **GST Applicability** (Parts vs. Labour) and **Advance Payment Applicability** via **Workflow Management**.
- All GST calculations, separate Parts/Labour GST breakups, multiple advance receipts, bill-time adjustments (excess/deficit/multi-receipt), refunds, and audit histories operate automatically according to the active workflow configuration.
