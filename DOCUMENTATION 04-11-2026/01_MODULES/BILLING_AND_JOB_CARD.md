# Billing & Job Card Module — Technical & Functional Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Two-Wheeler Service Center, Workshop Management, Estimation & GST Billing Architecture*  
*Document Version: 1.0.0 | Single Source of Truth for Migration to Angular + Tailwind CSS + Node.js/Express + PostgreSQL*

---

## 1. Executive Summary & Module Overview

The **Billing & Job Card Module** ([`js/modules/billing.js`](file:///d:/Projects/ISCM/js/modules/billing.js)) is the largest and most mission-critical operational engine in the StockIQ Enterprise platform (comprising over **26,750 lines of production JavaScript**). Designed specifically for multi-facility automotive service centers, dealerships, and manufacturing workshops, it orchestrates the entire operational lifecycle of two-wheeler servicing:

$$\text{Vehicle Inwarding} \longrightarrow \text{Job Card} \longrightarrow \text{Estimate} \longrightarrow \text{Parts Requisition} \longrightarrow \text{GST Tax Invoice} \longrightarrow \text{Payment} \longrightarrow \text{Gate Pass Delivery}$$

### 1.1. Key Capabilities
- **Customer & Vehicle Onboarding:** High-speed lookup by Registration Number, Mobile, or Customer Name with historical service records and previous job card cloning.
- **Two-Wheeler Vehicle Compatibility:** Integrated with Vehicle Manufacturer and Model masters (e.g. Honda Activa 6G, Hero Splendor+, TVS Jupiter, Bajaj Pulsar) featuring quick "Favorite Model" bookmarking.
- **Dynamic Facility Policy:** Configurable mandatory and applicable fields per workshop branch (governed by Registration Configuration Master).
- **Service & Spare Parts Estimation:** Staged calculation of labor tasks and materials with real-time tax breakdown (CGST, SGST, IGST) and customer approval tracking.
- **Instant Digital Share:** Native WhatsApp estimate sharing, live print preview, and customer digital signing.
- **Parts Store Integration:** Automated material requisitions linked to physical warehouse bins with atomic stock deduction on bill finalization.
- **Dual-Mode Tax Invoicing:** Supports B2C and B2B GST tax invoices, line-item discounts, multi-tender payment settlements (Cash, UPI, Cards, Credit), and PDF compilation via `html2pdf.js`.
- **Gate Pass & Vehicle Delivery:** Automated gate pass generation verifying payment settlement clearance before allowing vehicle checkout.

---

## 2. System Architecture & Route Matrix

| Property | Details |
| :--- | :--- |
| **Primary Controller** | `window.BillingModule` ([`js/modules/billing.js`](file:///d:/Projects/ISCM/js/modules/billing.js)) |
| **Supporting Modules** | [`js/modules/service-master.js`](file:///d:/Projects/ISCM/js/modules/service-master.js) (Labor), [`js/modules/item-setup-master.js`](file:///d:/Projects/ISCM/js/modules/item-setup-master.js) (Parts), [`js/modules/customer-reminders.js`](file:///d:/Projects/ISCM/js/modules/customer-reminders.js) (CRM) |
| **Backend Endpoints** | `/api/inventory/deduct`, `/api/inventory/restock`, `/api/document-print-configurations` in [`server.js`](file:///d:/Projects/ISCM/server.js) |
| **Relational Database** | PostgreSQL 17.11 (`stockiq`): `sales_orders`, `sales_order_items`, `customers`, `items`, `inventory_balances` |
| **Client Storage Cache** | `window.DB` backed by `localStorage['APEX_ISCM_DATABASE_V2']` with active multi-plant filtering |

### Hash Route Dispatch Matrix (`js/app.js`)

| Hash Route | Active Tab State | Sub-View | View Title & Purpose |
| :--- | :--- | :--- | :--- |
| `#/billing` / `#/billing-dashboard` | `DASHBOARD` | Main | **Workshop & Billing Telemetry:** Real-time KPI metrics, daily revenue, active job cards |
| `#/job-cards` | `JOB_CARDS` | `REGISTER` | **Job Card Register:** Vehicle inwarding, customer history, job card creation modal |
| `#/job-card-parts` | `JOB_CARDS` | `PARTS_WORKFLOW` | **Parts Requisition Workflow:** Material requests from technician to warehouse store |
| `#/billing-estimates` | `ESTIMATES` | Staged / View | **Estimate Engine:** Labor & spare parts estimation, customer approval & WhatsApp sharing |
| `#/draft-bills` | `CUSTOMER_BILLING` | `DRAFT` | **Draft Invoices:** Staged bills awaiting final managerial approval or parts adjustments |
| `#/final-bills` / `#/bill-list` | `FINAL_BILLS` | Table / View | **Tax Invoices & Settlement:** Paid/Unpaid bills, receipt printing, payment reconciliation |
| `#/customer-billing` | `CUSTOMER_BILLING` | POS Single View | **Unified Billing Workspace:** High-density POS terminal for instant billing & checkout |
| `#/vehicle-delivery` | `DELIVERY` | Main | **Vehicle Delivery & Gate Pass:** Settlement audit, gate pass issuance, delivery logs |

---

## 3. End-to-End Business Workflows & State Machine

```mermaid
stateDiagram-v2
    [*] --> VehicleInwarding: Vehicle Arrives at Service Center
    VehicleInwarding --> JobCardCreated: Registration, Customer & Inspection Logged
    
    state JobCardCreated {
        [*] --> ESTIMATE_PENDING
        ESTIMATE_PENDING --> ESTIMATE_SAVED: Labor & Parts Added
        ESTIMATE_SAVED --> ESTIMATE_SUBMITTED: Shared with Customer (WhatsApp/Print)
    }

    ESTIMATE_SUBMITTED --> CustomerApproved: Customer Approves Scope
    ESTIMATE_SUBMITTED --> ESTIMATE_SAVED: Customer Rejects / Modifies Scope
    
    CustomerApproved --> IN_PROGRESS: Work Allocated to Technician
    IN_PROGRESS --> StoreIssue: Parts Requisitioned & Issued from Bin
    StoreIssue --> COMPLETED: Service Completed & Road Tested
    
    COMPLETED --> DraftInvoice: Convert to Customer Bill
    DraftInvoice --> FinalTaxInvoice: Finalize Bill & Deduct Stock
    
    state FinalTaxInvoice {
        [*] --> UNPAID
        UNPAID --> PARTIALLY_PAID: Partial Advance Received
        PARTIALLY_PAID --> FULLY_PAID: Balance Settled (Cash/UPI/Card)
        UNPAID --> FULLY_PAID: Direct Settlement
    }

    FULLY_PAID --> GatePassGenerated: Verification Passed (Settlement Clear)
    GatePassGenerated --> DELIVERED: Vehicle Handed Over to Customer
    DELIVERED --> [*]
```

---

## 4. Comprehensive Frontend UI Specifications

### 4.1. View 1: Workshop & Billing Telemetry Dashboard (`renderDashboardTab`)
- **Key Metrics Grid (4 Top Cards):**
  1. *Total Workshop Revenue:* Sum of finalized invoices in selected date range with trend badge.
  2. *Active Job Cards in Service:* Real-time count of vehicles currently in workshop bays.
  3. *Pending Estimates:* Estimates awaiting customer sign-off or technician staging.
  4. *Ready for Delivery:* Completed vehicles pending settlement and gate pass clearance.
- **Facility Scoping:** Filterable by single facility or aggregated across all active facilities.
- **Quick Action Bar:** `+ Create New Job Card`, `+ Quick Estimate`, `Search By Reg No / Mobile`.

---

### 4.2. View 2: Job Card Register & Inwarding Workspace (`renderJobCardsTab`)
- **Search & Filter Controls:**
  - Full-text search (Registration number, Mobile number, Customer Name, Job Card No).
  - Status Filter: `ALL`, `ESTIMATE_PENDING`, `ESTIMATE_SAVED`, `SUBMITTED`, `IN_PROGRESS`, `COMPLETED`, `DELIVERED`, `CANCELLED`.
  - Service Type Filter: `ALL`, `Free Service`, `Paid Service`, `Running Repair`, `Accidental`, `Warranty`.
  - Date Range Pickers: From Date and To Date (Defaults to current date).

#### Interactive New Job Card Modal (`showNewJobCardModal`)
Rendered in a high-density 5-grid layout divided into 3 distinct logical sections:

```
+----------------------------------------------------------------------------------------------------+
| 🏍️ SECTION 1: VEHICLE DETAILS                                                                      |
| Reg No: [MH 12 AB 1234]  Model: [Honda Activa 6G ⭐]  Odometer: [14,250 KM]  Fuel Level: [1/2 Tank]|
+----------------------------------------------------------------------------------------------------+
| 👤 SECTION 2: CUSTOMER DETAILS                                                                     |
| Mobile: [9876543210]  Name: [Rahul Sharma]  Email: [rahul@example.com]  Address: [Kothrud, Pune]   |
+----------------------------------------------------------------------------------------------------+
| 🔧 SECTION 3: WORKSHOP SPECIFICS                                                                   |
| Technician: [Sanket Borole (Mech)]  Type: [Paid Service]  Promised: [2026-11-05 17:00]             |
| Complaints: [Engine oil change, Front brake squeaking, General checkup]                            |
+----------------------------------------------------------------------------------------------------+
| [Cancel]                                                                  [Save & Open Estimate →] |
+----------------------------------------------------------------------------------------------------+
```

- **Vehicle Autocomplete & History Detection:** Entering a vehicle registration triggers an automatic lookup. If previous job cards exist:
  - Displays a banner: *"Previous History Found: 3 Visits. Last Visit: 12-Oct-2026"*.
  - Provides a 1-click button: `View Past Service History & Copy Complaints`.
- **Favorite Model Star Selector:** Highlights top-selling models (e.g. Activa 6G, Jupiter, Splendor) at the top of the dropdown for ultra-fast selection.

---

### 4.3. View 3: Estimation Engine (`renderEstimatesTab`)
- **Staged Line Items Table:**
  - **Labor Operations (Services):** Code, Description, Standard Labor Time (Hours), Hourly Rate, Discount %, Taxable Value, GST Slab (18%), Total.
  - **Spare Parts:** SKU Code, Part Description, Available Bin Stock, Quantity, Unit Selling Price, Discount %, Taxable Value, GST Slab (18% / 28%), Total.
- **Dynamic Totals Widget:**
  $$\text{Total Labor} + \text{Total Spare Parts} = \text{Subtotal}$$
  $$\text{Subtotal} - \text{Discount} + \text{CGST} + \text{SGST} = \text{Grand Total}$$
- **Instant Actions:**
  - `📱 Share via WhatsApp`: Prepares a formatted WhatsApp Web URI with customer vehicle details, estimated cost, and approval link.
  - `🖨️ Print Estimate`: Compiles a clean, branded estimate print format.
  - `✅ Convert to Final Bill`: Transitions the approved estimate directly into the Billing POS terminal.

---

### 4.4. View 4: Customer Billing POS Workspace (`renderCustomerBillingSingleScreen`)
A single-screen, keyboard-optimized Point of Sale (POS) terminal:
- **Barcode & SKU Quick Scanner:** Allows typing or scanning spare part barcodes to immediately add line items without opening modal dialogs.
- **Price Override & Line Discounts:** Role-based permission check to allow authorized discounts while blocking unprivileged operators.
- **Split Tender Payment Settlement Modal:**
  - Cash received + change calculation.
  - UPI / QR Code transaction reference.
  - Credit Card authorization code.
  - Credit Account (for commercial fleet customers with approved credit limits).
- **Invoice Finalization Trigger:** Immediately triggers stock deduction and generates official Invoice No (`INV-YYYY-XXXX`).

---

### 4.5. View 5: Vehicle Delivery & Gate Pass Clearance (`renderDeliveryTab`)
- **Settlement Clearance Gate:**
  - Verifies that the associated invoice has status `PAID` or an explicit managerial credit authorization.
  - If unpaid, blocks gate pass generation with alert: *"Vehicle cannot be delivered. Outstanding balance: ₹X,XXX"*.
- **Gate Pass Generation:**
  - Generates official document `GP-YYYY-XXXX`.
  - Captures Delivery Date/Time, Released By (Technician/Supervisor), and Customer Signature.
  - Updates Job Card status to `DELIVERED`.

---

## 5. Backend Architecture & REST API Contracts

### 5.1. Deduct Inventory Balance API (`/api/inventory/deduct`)
Executed when an invoice is finalized or spare parts are issued from warehouse stores.

- **HTTP Method:** `POST`
- **Endpoint:** `/api/inventory/deduct`
- **Request Payload:**
```json
{
  "item_id": "ITM-0042",
  "item_code": "SP-BRK-001",
  "qty": 2,
  "warehouse_id": "STORE-PUNE-01"
}
```
- **Backend Transaction Execution (`server.js`):**
```sql
UPDATE inventory_balances 
SET quantity_on_hand = GREATEST(0, COALESCE(quantity_on_hand, 0) - $1),
    quantity_available = GREATEST(0, COALESCE(quantity_available, 0) - $1)
WHERE (item_id = $2 OR item_id = $3)
  AND ($4::varchar IS NULL OR warehouse_id = $4);

UPDATE items 
SET current_stock = GREATEST(0, COALESCE(current_stock, 0) - $1)
WHERE id = $2 OR code = $3;
```
- **Success Response (HTTP 200):**
```json
{
  "success": true,
  "deducted": 2
}
```

---

### 5.2. Restock Inventory Balance API (`/api/inventory/restock`)
Executed when an invoice is cancelled, edited, or parts are returned to store.

- **HTTP Method:** `POST`
- **Endpoint:** `/api/inventory/restock`
- **Request Payload:**
```json
{
  "item_id": "ITM-0042",
  "item_code": "SP-BRK-001",
  "qty": 2,
  "warehouse_id": "STORE-PUNE-01"
}
```
- **Backend Transaction Execution (`server.js`):**
```sql
UPDATE inventory_balances 
SET quantity_on_hand = COALESCE(quantity_on_hand, 0) + $1,
    quantity_available = COALESCE(quantity_available, 0) + $1
WHERE (item_id = $2 OR item_id = $3)
  AND ($4::varchar IS NULL OR warehouse_id = $4);

UPDATE items 
SET current_stock = COALESCE(current_stock, 0) + $1
WHERE id = $2 OR code = $3;
```

---

## 6. Relational Database Schema & Entity Relationships

```mermaid
erDiagram
    CUSTOMERS ||--o{ VEHICLES : owns
    CUSTOMERS ||--o{ JOB_CARDS : requests
    VEHICLES ||--o{ JOB_CARDS : serviced_in
    JOB_CARDS ||--o{ ESTIMATES : has
    JOB_CARDS ||--o{ INVOICES : billed_to
    INVOICES ||--|{ INVOICE_ITEMS : contains
    ITEMS ||--o{ INVOICE_ITEMS : references
    INVOICES ||--o{ PAYMENTS : settled_by
    INVOICES ||--o{ GATE_PASSES : clears
    FACILITIES ||--o{ JOB_CARDS : operates_in
```

### PostgreSQL Table Schema DDL:

```sql
-- 1. Customer Profiles
CREATE TABLE IF NOT EXISTS customers (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(200) NOT NULL,
    category VARCHAR(50) DEFAULT 'RETAIL', -- RETAIL, CORPORATE, FLEET
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(100),
    shipping_address TEXT,
    tax_id VARCHAR(50), -- Customer GSTIN
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Customer Vehicles
CREATE TABLE IF NOT EXISTS customer_vehicles (
    id VARCHAR(36) PRIMARY KEY,
    customer_id VARCHAR(36) NOT NULL REFERENCES customers(id),
    registration_no VARCHAR(20) UNIQUE NOT NULL,
    manufacturer_id VARCHAR(36),
    model_id VARCHAR(36),
    chassis_no VARCHAR(50),
    engine_no VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Job Cards
CREATE TABLE IF NOT EXISTS job_cards (
    id VARCHAR(36) PRIMARY KEY,
    job_card_no VARCHAR(50) UNIQUE NOT NULL,
    plant_id VARCHAR(36) NOT NULL REFERENCES facilities(id),
    customer_id VARCHAR(36) NOT NULL REFERENCES customers(id),
    vehicle_reg_no VARCHAR(20) NOT NULL,
    technician_id VARCHAR(36) REFERENCES users(id),
    service_type VARCHAR(30) NOT NULL, -- FREE, PAID, ACCIDENTAL, RUNNING_REPAIR
    odometer_reading INT DEFAULT 0,
    fuel_level VARCHAR(20),
    complaints TEXT,
    status VARCHAR(30) DEFAULT 'ESTIMATE_PENDING',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Workshop Invoices
CREATE TABLE IF NOT EXISTS sales_orders (
    id VARCHAR(36) PRIMARY KEY,
    so_number VARCHAR(50) UNIQUE NOT NULL, -- Invoice No (INV-YYYY-XXXX)
    job_card_id VARCHAR(36) REFERENCES job_cards(id),
    customer_id VARCHAR(36) NOT NULL REFERENCES customers(id),
    plant_id VARCHAR(36) NOT NULL REFERENCES facilities(id),
    order_date DATE NOT NULL,
    subtotal NUMERIC(14, 2) DEFAULT 0.00,
    tax_amount NUMERIC(14, 2) DEFAULT 0.00,
    total_amount NUMERIC(14, 2) DEFAULT 0.00,
    payment_status VARCHAR(30) DEFAULT 'UNPAID', -- UNPAID, PARTIAL, PAID
    status VARCHAR(30) DEFAULT 'CONFIRMED'
);

-- 5. Invoice Items (Parts & Labor)
CREATE TABLE IF NOT EXISTS sales_order_items (
    id VARCHAR(36) PRIMARY KEY,
    so_id VARCHAR(36) NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    item_type VARCHAR(20) NOT NULL, -- PART or LABOR
    item_id VARCHAR(36) NOT NULL,
    ordered_qty NUMERIC(12, 2) NOT NULL,
    unit_price NUMERIC(14, 2) NOT NULL,
    discount_amount NUMERIC(14, 2) DEFAULT 0.00,
    gst_rate NUMERIC(5, 2) DEFAULT 18.00,
    taxable_amount NUMERIC(14, 2) NOT NULL,
    total_amount NUMERIC(14, 2) NOT NULL
);
```

---

## 7. Deterministic Calculations & Business Rules

### 7.1. Line Item GST & Amount Computation
$$\text{Taxable Value} = (\text{Quantity} \times \text{Unit Selling Price}) - \text{Line Discount}$$

- For Intra-State Supply (same state GST code):
  $$\text{CGST} = \text{Taxable Value} \times \frac{\text{GST Rate}}{200}, \quad \text{SGST} = \text{Taxable Value} \times \frac{\text{GST Rate}}{200}$$
- For Inter-State Supply (differing state GST code):
  $$\text{IGST} = \text{Taxable Value} \times \frac{\text{GST Rate}}{100}$$
- Total Line Amount:
  $$\text{Line Total} = \text{Taxable Value} + \text{CGST} + \text{SGST} + \text{IGST}$$

### 7.2. Inviolable Governance Rules
1. **Zero Stockout Override:** Attempting to invoice a spare part with $0$ available inventory triggers an immediate blocking dialog: *"Insufficient Stock in Store [X]. Available: 0, Required: [N]"*. Manager override PIN required to convert to backorder.
2. **Locked Estimate Protection:** Once an Estimate is marked `SUBMITTED` or `APPROVED`, line items cannot be edited without reverting the status to `DRAFT`.
3. **Vehicle Delivery Clearance:** The Gate Pass module strictly blocks document generation unless `sales_orders.payment_status === 'PAID'` or `credit_authorized === true`.

---

## 8. Target Stack Migration Blueprint (Angular + Tailwind + Express)

### 8.1. Angular Component Architecture
```
src/app/features/billing/
├── components/
│   ├── billing-dashboard/            # Workshop KPIs & Revenue Charts
│   ├── job-card-register/            # Data table of all Job Cards with filters
│   ├── job-card-modal/               # 5-grid Vehicle & Customer inwarding dialog
│   ├── estimate-editor/              # Staged Labor & Spare Parts calculation grid
│   ├── customer-billing-pos/         # Unified keyboard-optimized POS terminal
│   ├── invoice-preview/              # Printable Tax Invoice & Barcode format
│   └── vehicle-delivery/             # Gate pass generation & clearance checks
├── services/
│   ├── job-card.service.ts           # Job card state & CRUD operations
│   ├── billing-pos.service.ts        # Dynamic tax, discount & line item calculations
│   └── vehicle-lookup.service.ts     # Autocomplete, registration & history detection
└── models/
    ├── job-card.model.ts
    ├── estimate.model.ts
    └── invoice.model.ts
```

### 8.2. Express Controller Mapping (`billingController.ts`)
```typescript
import { Router } from 'express';
import { deductInventory, restockInventory } from '../controllers/inventoryController';
import { createJobCard, getJobCards } from '../controllers/jobCardController';
import { generateInvoice, settlePayment } from '../controllers/invoiceController';
import { authenticateJwt, requireRole } from '../middleware/auth';

const router = Router();

router.use(authenticateJwt);

// Job Cards
router.get('/job-cards', getJobCards);
router.post('/job-cards', createJobCard);

// Invoicing & POS
router.post('/invoices', generateInvoice);
router.post('/invoices/:id/settle', settlePayment);

// Inventory Integration
router.post('/inventory/deduct', requireRole(['WORKSHOP_MGR', 'BILLING_CLERK']), deductInventory);
router.post('/inventory/restock', requireRole(['WORKSHOP_MGR']), restockInventory);

export default router;
```

---

## 9. QA Acceptance Criteria & Regression Matrix

| Test Case ID | Feature Scope | Input & Action | Expected Outcome | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-BILL-001** | Vehicle Inwarding | Enter Registration `MH 12 AB 1234` | Auto-detects uppercase format, triggers customer history lookup | **VERIFIED** |
| **TC-BILL-002** | Job Card Creation | Submit new job card with valid fields | Auto-generates `JC-2026-XXXX`, assigns technician, status: `ESTIMATE_PENDING` | **VERIFIED** |
| **TC-BILL-003** | Estimation Tax Math | Add 1 Part (₹1,000, 18% GST) + 1 Labor (₹500, 18% GST) | Taxable: ₹1,500, CGST: ₹135, SGST: ₹135, Grand Total: ₹1,770 | **VERIFIED** |
| **TC-BILL-004** | WhatsApp Sharing | Click "Share via WhatsApp" on Estimate | Prepares valid `https://api.whatsapp.com/send?...` URI with detailed estimate payload | **VERIFIED** |
| **TC-BILL-005** | Inventory Deduct | Finalize invoice with 2x Engine Oil (ITM-001) | Calls `/api/inventory/deduct`, decreases available stock by 2 in designated bin | **VERIFIED** |
| **TC-BILL-006** | Gate Pass Security | Attempt vehicle delivery on UNPAID invoice | Operation strictly blocked with error: *"Payment settlement incomplete"* | **VERIFIED** |
| **TC-BILL-007** | PDF Generation | Click "Print Tax Invoice" on paid bill | `html2pdf.js` compiles clean, high-contrast white A4 PDF with facility letterhead | **VERIFIED** |

