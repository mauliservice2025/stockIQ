# 06. Inventory Management Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Live Stock Tracking, Physical Discrepancy Adjustments, Opening Balances, and Multi-Store Logistics*

---

## 1. Suite Overview & Role in System

The **Inventory Management Suite** maintains real-time quantitative and valuation control of physical spare parts, accessories, and fluids. It acts as the central clearinghouse between procurement inwarding (GRN), inter-store transit transfers, physical audits (Stock Adjustments), and workshop consumption (Job Cards & Billing).

```mermaid
graph TD
    GRN[Goods Receipt: GRN] --> STOCK[Stock Balances: Live On-Hand]
    OPENING[Opening Balance Management] --> STOCK
    
    STOCK --> ADJ[Stock Adjustment: Variance & Write-Off]
    LIMITS[Store Limits: Min/Max Qty, Decimals] --> ADJ
    
    STOCK --> XFER_OUT[Stock Transfer: Outward Dispatch]
    XFER_OUT --> XFER_IN[Receive Stock Transfer: Inward Receipt]
    XFER_IN --> STOCK
    
    STOCK --> JOBCARD[Job Card: Parts Issue & Returns]
    STOCK --> COUNTER[Customer Billing: Counter Sales]
    STOCK --> LEDGER[Stock Ledger & FIFO Valuation]
```

---

## 2. Sub-Modules Detailed Specifications

### 6.1 Stock Balances
- **Hash Route:** `#/inventory`
- **Primary View:** Live Multi-Facility & Multi-Store Inventory Grid.
- **Purpose:** Central real-time visibility of stock on hand:
  - Multi-dimension filtering: Facility, Store, Category, Brand, Stock Status (In Stock, Low Stock, Out of Stock, Overstocked).
  - Calculated inventory metrics:
    $$\text{Available Stock} = \text{Total On-Hand} - \text{Reserved (Allocated to Active Job Cards)}$$
  - Financial valuation: Shows Unit Cost, MRP, and Total Inventory Asset Value per SKU and Store.
- **Key Fields & Data Model (`inventory_balances`):**
  - `balance_id` (PK), `facility_id` (FK), `store_id` (FK), `item_id` (FK), `bin_id` (FK, nullable), `on_hand_qty`, `reserved_qty`, `available_qty`, `unit_cost`, `total_valuation`, `last_movement_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md).
    - [Store Master](03_STORE_MASTER_SETUP.md).
    - [Item Master](04_ITEM_MASTER_SETUP.md).
    - Populated/mutated by [GRN](05_PROCUREMENT_SUITE.md), [Opening Balance](#63-opening-balance-management), [Stock Adjustment](#62-stock-adjustment), [Transfers](#64-stock-transfer-dispatch), and [Job Card Issues](07_BILLING_AND_JOB_CARD.md).
  - **Outward Dependencies:**
    - [Job Cards](07_BILLING_AND_JOB_CARD.md): Validates availability before issuing parts.
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md): Prevents selling stock when available quantity is zero.
    - [Purchase Planning & Reorders](05_PROCUREMENT_SUITE.md): Triggers purchase orders when `available_qty <= reorder_level`.

---

### 6.2 Stock Adjustment
- **Hash Route:** `#/adjustments` (Alias: `#/stock-adjustments`, `#/stock-adjustment`)
- **Primary View:** Physical Inventory Discrepancy Reconciliation & Store Limit Enforcement.
- **Purpose:** Corrects differences between physical warehouse shelf counts and digital system balances (e.g., physical count found 12 pcs vs system showing 10 pcs; or scrap/damage write-offs):
  - Adjustment types: `INCREASE` (Found excess stock), `DECREASE` (Damaged, expired, lost, shrinkage).
  - Mandatory reason code linkage from [Common Master](01_ORGANIZATION_AND_FACILITIES.md) (`EXPIRY`, `DAMAGE`, `THEFT`, `COUNTING_ERROR`).
  - **Store Transaction Limit Enforcement:**
    - Before saving, the backend synchronously checks the target store's configured limits:
      - Enforces `Min Qty Limit` (e.g., cannot adjust 0 or negative quantities).
      - Enforces `Max Qty Limit` (e.g., strictly blocks inputs exceeding 99 or 99999 as configured in Store Master).
      - Enforces `Allow Decimals` and `Decimal Places` (rejects fractions on whole-unit parts).
- **Key Fields & Data Model (`stock_adjustments`, `stock_adjustment_items`):**
  - `adjustment_id` (PK, e.g., `ADJ-2026-0031`), `adjustment_number`, `facility_id` (FK), `store_id` (FK), `adjustment_date`, `reason_code` (FK), `total_adjusted_qty`, `total_valuation_delta`, `approved_by_user_id` (FK), `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Store Master](03_STORE_MASTER_SETUP.md) (loads store-specific transaction limit configuration).
    - [Item Master](04_ITEM_MASTER_SETUP.md) and [Stock Balances](#61-stock-balances).
    - [Common Master](01_ORGANIZATION_AND_FACILITIES.md) (adjustment reasons).
  - **Outward Dependencies:**
    - Mutates [Stock Balances](#61-stock-balances).
    - Writes audit record to [Stock Ledger](04_ITEM_MASTER_SETUP.md).

---

### 6.3 Opening Balance Management
- **Hash Route:** `#/opening-balance` (Alias: `#/inventory-opening`)
- **Primary View:** Initial Stock Onboarding & Historical Batch Upload.
- **Purpose:** Commissioning new workshops or onboarding acquired dealerships by migrating initial physical stock without requiring legacy Purchase Orders:
  - Captures historical batch numbers, original acquisition unit cost, initial on-hand quantity, and bin coordinates.
  - Automatically establishes initial baseline rows in `inventory_balances` and `stock_ledger`.
- **Key Fields & Data Model (`inventory_opening_balances`):**
  - `opening_id` (PK), `facility_id` (FK), `store_id` (FK), `item_id` (FK), `opening_qty`, `opening_unit_cost`, `opening_valuation`, `batch_number`, `onboarding_date`, `created_by_user_id` (FK).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md).
    - [Store Master](03_STORE_MASTER_SETUP.md).
    - [Item Master](04_ITEM_MASTER_SETUP.md).
  - **Outward Dependencies:**
    - Initializes [Stock Balances](#61-stock-balances).
    - Establishes base inventory valuation in [Financial Calendar](01_ORGANIZATION_AND_FACILITIES.md).

---

### 6.4 Stock Transfer (Dispatch)
- **Hash Route:** `#/transfers` (Alias: `#/stock-transfers`)
- **Primary View:** Inter-Branch & Inter-Store Outward Dispatch Workbench.
- **Purpose:** Initiating and authorizing stock movements between different physical stores (e.g., from `Central Parts Warehouse` to `Workshop Fast-Moving Store` or between `Branch MSC-001` and `Branch MSC-002`):
  - Validates source store available stock.
  - Generates Delivery Challan / Transfer Dispatch Note.
  - Automatically transitions stock from `On-Hand` to `In-Transit`, preventing double-allocation while goods are on the road.
- **Key Fields & Data Model (`stock_transfers`, `stock_transfer_items`):**
  - `transfer_id` (PK, e.g., `TRF-2026-0056`), `transfer_number`, `source_facility_id` (FK), `source_store_id` (FK), `dest_facility_id` (FK), `dest_store_id` (FK), `dispatch_date`, `carrier_name`, `tracking_ref`, `status` (`DISPATCHED`, `IN_TRANSIT`, `RECEIVED`, `PARTIALLY_RECEIVED`, `REJECTED`).
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md) (Source and Destination branches).
    - [Store Master](03_STORE_MASTER_SETUP.md) (Source and Destination stores).
    - [Stock Balances](#61-stock-balances) (Must possess sufficient unreserved stock).
  - **Outward Dependencies:**
    - Consumed by [Receive Stock Transfer](#65-receive-stock-transfer).

---

### 6.5 Receive Stock Transfer
- **Hash Route:** `#/receive-transfers` (Alias: `#/receive-stock-transfer`)
- **Primary View:** Inward Transfer Receipt & Discrepancy Verification.
- **Purpose:** Inwarding transferred consignments at the destination facility/store:
  - Displays pending `IN_TRANSIT` consignments.
  - Inward count verification: Allows confirming actual received quantity vs dispatched quantity.
  - Variance recording: If transit breakage or loss occurs, records shortage variance note and clears in-transit holding.
  - Instantly increments `On-Hand` balance at destination store.
- **Key Fields & Data Model (`stock_transfer_receipts`):**
  - `receipt_id` (PK), `transfer_id` (FK), `dest_store_id` (FK), `received_qty`, `shortage_qty`, `damage_qty`, `received_date`, `received_by_user_id` (FK), `variance_reason`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Stock Transfer (Dispatch)](#64-stock-transfer-dispatch).
  - **Outward Dependencies:**
    - Increments destination [Stock Balances](#61-stock-balances).
    - Writes destination inward line to [Stock Ledger](04_ITEM_MASTER_SETUP.md).

---

*Next Module Reference: [07_BILLING_AND_JOB_CARD.md](07_BILLING_AND_JOB_CARD.md)*

