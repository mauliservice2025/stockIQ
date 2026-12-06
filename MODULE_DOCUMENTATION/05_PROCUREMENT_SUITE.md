# 05. Procurement Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Vendor Onboarding, Purchase Order Execution, Goods Receipt Inwarding (GRN), and Returns (RTV)*

---

## 1. Suite Overview & Role in System

The **Procurement Suite** manages the entire upstream supply chain: sourcing spare parts and workshop consumables from vendors, issuing legally binding Purchase Orders (POs), inspecting and inwarding physical stock via Goods Receipt Notes (GRN), and processing warranty/defect returns via Return to Vendor (RTV) debit notes.

It directly drives physical inventory replenishment in the [Inventory Management](06_INVENTORY_MANAGEMENT.md) suite.

```mermaid
graph TD
    SUP[Supplier & Vendor Master] --> PO[Purchase Orders: PO-xxxx]
    ITEM[Item Master] --> PO
    FAC[Facility Master] --> PO
    STORE[Store Master] --> PO
    SERIES[Doc Number Series Master] --> PO
    
    PO --> GRN[Goods Receipt Notes: GRN-xxxx]
    GRN --> STOCK[Stock Balances: Instant Inward Increment]
    GRN --> LEDGER[Stock Ledger & Valuation]
    
    STOCK --> RTV[Return to Vendor & Debit Notes]
    SUP --> RTV
```

---

## 2. Sub-Modules Detailed Specifications

### 5.1 Supplier & Vendor Master
- **Hash Route:** `#/suppliers` (Alias: `#/supplier-master`)
- **Primary View:** Vendor Directory, KYC Profile & Commercial Terms Editor.
- **Purpose:** Central repository of suppliers, distributors, parts manufacturers, and sub-contractors:
  - Commercial terms: Credit Period (Days, e.g., 30 Days), Credit Limit ($), Payment Terms (Advance, Net 30, COD).
  - Statutory details: GSTIN, PAN, MSME Registration Number, Bank Account IFSC/Branch.
  - Performance telemetry: On-time delivery rate, quality rejection rate, active orders count.
- **Key Fields & Data Model (`suppliers`):**
  - `supplier_id` (PK, e.g., `SUP-0012`), `supplier_name`, `trade_name`, `gstin`, `pan_number`, `contact_person`, `phone`, `email`, `billing_address_id` (FK), `credit_period_days`, `credit_limit_amount`, `msme_type`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Address Master](01_ORGANIZATION_AND_FACILITIES.md): State GST matching depends on vendor address.
  - **Outward Dependencies:**
    - [Purchase Orders (PO)](#52-purchase-orders-po): Mandatory vendor selection.
    - [Goods Receipt Notes (GRN)](#53-goods-receipt-notes-grn): Inward consignments map to vendor.
    - [Return to Vendor (RTV)](#54-return-to-vendor-rtv): Debit notes issued against vendor.

---

### 5.2 Purchase Orders (PO)
- **Hash Route:** `#/orders`
- **Primary View:** Procurement Order Workbench, Approval Queue & Dispatch Tracker.
- **Purpose:** Drafting, authorizing, and dispatching binding purchase contracts to suppliers:
  - Multi-line item procurement: SKU, Purchase UOM, Order Quantity, Negotiated Unit Rate, Discount, Tax Slab.
  - Multi-level spending approvals: Automatically checks user's [Approval Limits](02_USER_ROLES_AND_SECURITY.md).
  - Lineage tracking: Status transitions through `DRAFT` $\rightarrow$ `PENDING_APPROVAL` $\rightarrow$ `APPROVED` $\rightarrow$ `DISPATCHED` $\rightarrow$ `PARTIALLY_RECEIVED` $\rightarrow$ `COMPLETED` $\rightarrow$ `CANCELLED`.
- **Key Fields & Data Model (`purchase_orders`, `purchase_order_items`):**
  - `po_id` (PK, e.g., `PO-2026-0045`), `po_number`, `facility_id` (FK), `supplier_id` (FK), `target_store_id` (FK), `po_date`, `expected_delivery_date`, `subtotal_amount`, `tax_amount`, `grand_total`, `approval_status`, `approved_by_user_id` (FK), `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Supplier Master](#51-supplier-vendor-master).
    - [Item Master](04_ITEM_MASTER_SETUP.md) and [UOM Master](04_ITEM_MASTER_SETUP.md).
    - [Store Master](03_STORE_MASTER_SETUP.md): Designates target receiving warehouse store.
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md) and [Doc Series Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - [Goods Receipt Notes (GRN)](#53-goods-receipt-notes-grn): Fulfilled by one or more inward GRNs.

---

### 5.3 Goods Receipt Notes (GRN)
- **Hash Route:** `#/grn`
- **Primary View:** Inward Material Gate Receipt, Quantity & Quality Reconciliation.
- **Purpose:** Inwarding physical shipments arriving at the workshop warehouse dock:
  - PO 3-Way Matching: Matches Vendor Invoice vs. Purchase Order vs. Physical Count.
  - Discrepancy handling: Flags excess, short, or damaged quantities with QC rejection.
  - Automatic Stock Ingestion: Commits inventory increments directly into [Stock Balances](06_INVENTORY_MANAGEMENT.md) and writes an immutable entry into the [Stock Ledger](04_ITEM_MASTER_SETUP.md).
  - Batch & Landed Cost recording: Captures manufacturing batch number, expiry date (for lubricants/chemicals), and landed purchase cost.
- **Key Fields & Data Model (`goods_receipt_notes`, `grn_items`):**
  - `grn_id` (PK, e.g., `GRN-2026-0089`), `grn_number`, `po_id` (FK, nullable for direct GRN), `facility_id` (FK), `store_id` (FK), `supplier_id` (FK), `vendor_invoice_number`, `vendor_invoice_date`, `grn_date`, `total_received_qty`, `total_rejected_qty`, `grand_total`, `received_by_user_id` (FK), `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Purchase Orders (PO)](#52-purchase-orders-po) (Optional if direct receipt).
    - [Supplier Master](#51-supplier-vendor-master).
    - [Store Master](03_STORE_MASTER_SETUP.md) and [Storage Location Master](03_STORE_MASTER_SETUP.md).
    - [Document Number Series Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - [Stock Balances](06_INVENTORY_MANAGEMENT.md): Instantly updates live on-hand quantity.
    - [Stock Ledger & Valuation](04_ITEM_MASTER_SETUP.md): Records FIFO purchase lot.

---

### 5.4 Return to Vendor (RTV) & Purchase Returns
- **Hash Route:** `#/returns`
- **Primary View:** Defective Stock Return Register & Debit Note Generation.
- **Purpose:** Managing outward return of defective, broken, expired, or non-conforming items back to suppliers:
  - Links to initial GRN reference or direct supplier return.
  - Generates formal Debit Notes reversing vendor accounts payable.
  - Automatically decrements physical stock balance from the quarantine or main store.
- **Key Fields & Data Model (`rtv_returns`, `rtv_items`):**
  - `rtv_id` (PK, e.g., `RTV-2026-0012`), `rtv_number`, `supplier_id` (FK), `facility_id` (FK), `store_id` (FK), `grn_id` (FK), `debit_note_number`, `return_date`, `return_reason`, `grand_total`, `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Supplier Master](#51-supplier-vendor-master).
    - [Goods Receipt Notes (GRN)](#53-goods-receipt-notes-grn) (or Stock Balances).
    - [Store Master](03_STORE_MASTER_SETUP.md).
  - **Outward Dependencies:**
    - [Stock Balances](06_INVENTORY_MANAGEMENT.md): Decrements inventory quantity.
    - [Stock Ledger](04_ITEM_MASTER_SETUP.md): Records negative stock outflow with reason code.

---

*Next Module Reference: [06_INVENTORY_MANAGEMENT.md](06_INVENTORY_MANAGEMENT.md)*

