# 03. Store Master Setup Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Physical Warehouse Topography, Store Categorization, Bin Coordinates, and Transaction Limits*

---

## 1. Suite Overview & Role in System

The **Store Master Setup Suite** translates physical workshop warehouses and parts storage areas into a structured digital layout. It governs where inventory is legally and physically held, how it is picked, and the transaction boundaries enforced upon store operations.

It establishes the 5-tier storage hierarchy:
`Facility` $\rightarrow$ `Store` $\rightarrow$ `Storage Location (Zone)` $\rightarrow$ `Rack` $\rightarrow$ `Shelf` $\rightarrow$ `Bin`.

```mermaid
graph TD
    FAC[Facility Master: MSC-001] --> STORE[Store Master: Main Store, Service Store]
    STORE --> LIMITS[Transaction Limits: Min/Max Qty, Decimals]
    STORE --> LOC[Storage Location Master: Staging, Quarantine, Picking]
    LOC --> RACK[Rack Master: Aisle & Vertical Racks]
    RACK --> SHELF[Shelf Master: Levels 1, 2, 3]
    SHELF --> BIN[Bin Master: Precision Pick Coordinates]
    
    BIN --> INV[Downstream: Stock Balances & Putaway]
    LIMITS --> TX[Downstream: Stock Adjustments, Transfers, Job Card Parts Issue]
```

---

## 2. Sub-Modules Detailed Specifications

### 3.1 Store Master
- **Hash Route:** `#/store-master` (Alias: `#/stores`, `#/store-transactions`, `#/store-inventory`)
- **Primary View:** Workshop Stores Directory with Store Transaction Limit Configuration.
- **Purpose:** Manages designated storage departments within a facility (e.g., `Main Spare Parts Store`, `Fast-Moving Workshop Store`, `Lubricants & Oils Store`, `Quarantine / Inspection Store`, `Scrap / Disposal Store`).
- **Store Transaction Limit Configuration:**
  - Configures store-specific and transaction-specific quantity bounds:
    - `Min Qty Limit` (e.g., Default: 1, up to 6 digits).
    - `Max Qty Limit` (e.g., Configurable from 99 to 99999).
    - `Allow Decimal Quantities` (Checkbox: Enforces whole numbers only for discrete parts vs. allowing decimals for liquid lubricants/bulk wire).
    - `Decimal Places` (Configurable precision: 1 to 3 decimal digits).
- **Key Fields & Data Model (`stores`, `store_transaction_limits`):**
  - `store_id` (PK, e.g., `MSC-001-STR-01`), `facility_id` (FK), `store_code`, `store_name`, `store_type` (`MAIN_STORE`, `SERVICE_STORE`, `SCRAP_STORE`, `TRANSIT_STORE`), `is_active`, `min_qty_limit`, `max_qty_limit`, `allow_decimals`, `decimal_places`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Facility Master](01_ORGANIZATION_AND_FACILITIES.md): Every store is anchored to a specific physical facility.
  - **Outward Dependencies:**
    - [User Master](02_USER_ROLES_AND_SECURITY.md): Users are assigned access to specific stores within their facility.
    - [Stock Balances](06_INVENTORY_MANAGEMENT.md): Stock balances are tracked per `store_id`.
    - [Stock Adjustments](06_INVENTORY_MANAGEMENT.md): Enforces the store's configured Min/Max Qty and decimal rules.
    - [Job Card Parts Issue](07_BILLING_AND_JOB_CARD.md): Parts are deducted from a designated store.
    - [Goods Receipt Notes (GRN)](05_PROCUREMENT_SUITE.md): Materials are received into a specific store.

---

### 3.2 Storage Location Master
- **Hash Route:** `#/storage-locations`
- **Primary View:** Warehouse Operational Zones and Staging Areas.
- **Purpose:** Segregates a store into specialized operational sections:
  - `RECEIVING_STAGING`: Temporary holding area for newly arrived vendor shipments.
  - `QUARANTINE_INSPECTION`: Quality testing and defect review zone.
  - `REGULAR_PICKING`: High-density picking zone for active workshop consumption.
  - `BULK_OVERFLOW`: High-bay storage for slow-moving or large volumetric parts.
  - `DAMAGED_SCRAP`: Decommissioned parts awaiting vendor warranty return or write-off.
- **Key Fields & Data Model (`storage_locations`):**
  - `location_id` (PK), `store_id` (FK), `location_code` (e.g., `LOC-RCV-01`), `location_name`, `location_type`, `is_quarantine` (Boolean), `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Store Master](#31-store-master).
  - **Outward Dependencies:**
    - [Goods Receipt Notes (GRN)](05_PROCUREMENT_SUITE.md): Determines initial putaway dock.
    - [Stock Adjustments](06_INVENTORY_MANAGEMENT.md): Movement of stock to scrap or quarantine locations.

---

### 3.3 Rack Master
- **Hash Route:** `#/racks`
- **Primary View:** Physical Rack Structure and Aisle Layout Manager.
- **Purpose:** Identifies structural storage units within warehouse zones (e.g., `Aisle A - Heavy Components`, `Rack R-01`). Supports tracking weight capacity, dimensions, and fire-safety categorization.
- **Key Fields & Data Model (`racks`):**
  - `rack_id` (PK), `location_id` (FK), `rack_code` (e.g., `RACK-A01`), `rack_label`, `max_weight_capacity_kg`, `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Storage Location Master](#32-storage-location-master).
  - **Outward Dependencies:**
    - [Shelf Master](#34-shelf-master): Racks hold vertical shelves.

---

### 3.4 Shelf Master
- **Hash Route:** `#/shelves`
- **Primary View:** Vertical Shelf Tiers and Compartment Manager.
- **Purpose:** Subdivides racks into vertical tiers (e.g., `Tier 1 (Ground)`, `Tier 2 (Eye-Level)`, `Tier 3 (Top Rack)`). Ensures fast-moving parts can be positioned at ergonomically accessible levels.
- **Key Fields & Data Model (`shelves`):**
  - `shelf_id` (PK), `rack_id` (FK), `shelf_code` (e.g., `SH-01`), `shelf_tier_number`, `max_load_kg`, `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Rack Master](#33-rack-master).
  - **Outward Dependencies:**
    - [Bin Master](#35-bin-master): Shelves are partitioned into precision bins.

---

### 3.5 Bin Master
- **Hash Route:** `#/bins`
- **Primary View:** Individual Bin Coordinates and Barcode Label Generator.
- **Purpose:** The most granular storage coordinate in the enterprise. Each bin represents a physical tote, plastic box, or designated bay (e.g., `BIN-A1-S2-B05`). Supports generating scannable QR/barcodes printed onto shelf lips for barcode-scanner-assisted parts picking and cycle counts.
- **Key Fields & Data Model (`bins`):**
  - `bin_id` (PK), `shelf_id` (FK), `bin_code` (Unique), `bin_barcode`, `volume_capacity_cm3`, `is_occupied`, `status`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Shelf Master](#34-shelf-master).
  - **Outward Dependencies:**
    - [Stock Balances](06_INVENTORY_MANAGEMENT.md): Stock balances can optionally map to exact bin coordinates.
    - [Job Card Picking](07_BILLING_AND_JOB_CARD.md): Pick lists display the target bin coordinate to accelerate mechanic turnaround.

---

*Next Module Reference: [04_ITEM_MASTER_SETUP.md](04_ITEM_MASTER_SETUP.md)*

