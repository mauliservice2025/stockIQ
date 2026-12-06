# Item Master Setup Module — Technical & Functional Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Centralized Inventory Masters, 10-Tab SKU Setup & Two-Wheeler Vehicle Compatibility Engine*  
*Document Version: 1.0.0 | Single Source of Truth for Migration to Angular + Tailwind CSS + Node.js/Express + PostgreSQL*

---

## 1. Executive Summary & Module Overview

The **Item Master Setup Module** ([`js/modules/item-setup-master.js`](file:///d:/Projects/ISCM/js/modules/item-setup-master.js) & [`js/modules/item-dashboard.js`](file:///d:/Projects/ISCM/js/modules/item-dashboard.js)) serves as the foundational data backbone for the entire StockIQ Enterprise platform. Comprising over **6,780 lines of production JavaScript**, it governs the centralized definition of all inventory items, spare parts, workshop consumables, lubricants, accessories, batteries, tyres, and specialized garage tools.

$$\text{Category} \longrightarrow \text{Sub-Category} \longrightarrow \text{Brand} \longrightarrow \text{Manufacturer} \longrightarrow \text{Item SKU} \longrightarrow \text{Vehicle Fitment}$$

### 1.1. Key Architectural Capabilities
- **10-Tab Item Setup Architecture (Section 37 BRD):** Comprehensive modal dialog organizing item parameters into 10 structured domains: `[Basic]`, `[Vehicle Compatibility]`, `[UOM]`, `[Tax]`, `[Inventory]`, `[Store/Bin]`, `[Job Card]`, `[Warranty]`, `[Pricing]`, and `[Audit]`.
- **Two-Wheeler Compatibility Engine:** Dynamic fitment matrix linking spare parts to vehicle manufacturers (Honda, Hero, TVS, Bajaj, Yamaha, Royal Enfield, Suzuki, KTM, Ather, Ola), model families, variants (BS4/BS6/EV), and year ranges.
- **7 Master Categories & 58 Subcategories:** Standardized automotive classification pre-seeded to prevent unstructured catalog sprawl.
- **Brand & Manufacturer Governance:** Multi-brand catalog tracking genuine OEM parts vs aftermarket suppliers (Bosch, Castrol, Motul, MRF, CEAT, Exide, NGK, Brembo, Endurance).
- **Multi-Facility Availability:** Configurable facility scoping (`facility_ids`) allowing SKUs to be shared across all workshop branches or restricted to specific plants.
- **Dual-Unit Conversion Engine:** Seamless conversion between Purchase/Packaging UOM (Box, Barrel, Pack, Drum) and Base/Stock UOM (Nos, Ltr, Kg, Set).
- **Bulk Import/Export:** Built-in high-performance CSV import/export with duplicate SKU validation and header reconciliation.

---

## 2. System Architecture & Route Matrix

| Property | Details |
| :--- | :--- |
| **Primary Domain Controller** | `window.ItemSetupModule` ([`js/modules/item-setup-master.js`](file:///d:/Projects/ISCM/js/modules/item-setup-master.js)) |
| **Telemetry & Visualizer** | `window.ItemDashboardModule` ([`js/modules/item-dashboard.js`](file:///d:/Projects/ISCM/js/modules/item-dashboard.js)) |
| **UI Shell Integration** | Delegated via [`js/modules/store-inventory.js`](file:///d:/Projects/ISCM/js/modules/store-inventory.js) and [`js/app.js`](file:///d:/Projects/ISCM/js/app.js) |
| **Backend REST Endpoints** | `/api/items`, `/api/inventory`, `/api/warehouses` in [`server.js`](file:///d:/Projects/ISCM/server.js) |
| **Relational Database** | PostgreSQL 17.11 (`stockiq`): `items`, `item_categories`, `uom_master`, `suppliers`, `supplier_items`, `inventory_balances` |
| **Client Storage Cache** | `window.DB` backed by `localStorage['APEX_ISCM_DATABASE_V2']` with active multi-plant filtering |

### Hash Route Dispatch Matrix (`js/app.js`)

| Hash Route | Active Module Tab | Sub-View Mode | View Title & Purpose |
| :--- | :--- | :--- | :--- |
| `#/item-dashboard` | `ITEM_DASHBOARD` | Analytics Grid | **Item Master Dashboard:** Category telemetry, stock valuation, vehicle fitment drilldown |
| `#/item-master` / `#/item-master-setup` | `ITEM_MASTER` | Table / Modal | **Item Master Catalog:** Comprehensive SKU listing, 10-Tab Item Setup modal, CSV import/export |
| `#/item-categories` | `ITEM_CATEGORIES` | `GROUPED` / `SUBCATS` | **Category & Subcategory Master:** 7 main categories, 58 subcategories, treeview display |
| `#/item-brands` | `ITEM_BRANDS` | Data Table | **Brand Master:** Manufacturer brand definitions, country of origin, specialization |
| `#/item-manufacturers` | `ITEM_MANUFACTURERS`| Data Table | **Manufacturer Master:** OEM vehicle & component fabricators |
| `#/vehicle-compatibility` | `VEHICLE_COMPAT` | Compatibility Grid | **Vehicle Model Compatibility:** Two-wheeler make, model, variant, and year fitment matrix |
| `#/uom-master` | `UOM_MASTER` | Data Table | **UOM Master:** Base UOM, Alternate UOM, and conversion factors |
| `#/hsn-master` | `HSN_MASTER` | Data Table | **HSN / SAC Master:** GST taxation slabs (0%, 5%, 12%, 18%, 28%) and HSN codes |

---

## 3. The 10-Tab Item Setup Architecture (BRD Section 37)

The core creation and editing workspace is an interactive, multi-tab modal dialog (`showItemModal(itemId, initialTab)`):

```
+--------------------------------------------------------------------------------------------------------------------------------+
|  📦 ITEM SETUP & GOVERNANCE: [ ITM-2W-0042 - Front Brake Shoe Set (BS6) ]                                          [✕ Close]   |
+--------------------------------------------------------------------------------------------------------------------------------+
| [1. Basic] | [2. Compatibility] | [3. UOM] | [4. Tax/HSN] | [5. Inventory] | [6. Store/Bin] | [7. Job Card] | [8. Warranty] | [9. Pricing] | [10. Audit] |
+--------------------------------------------------------------------------------------------------------------------------------+
|  (Dynamic Tab Surface rendered based on active selection)                                                                      |
+--------------------------------------------------------------------------------------------------------------------------------+
|  [Delete Item]                                                                                         [Cancel] [Save Item Draft] |
+--------------------------------------------------------------------------------------------------------------------------------+
```

### Detailed Tab Specifications:

```mermaid
graph TD
    A[showItemModal: itemId] --> B{Tab Switcher}
    B --> T1["1. BASIC: Code, Name, Cat, Subcat, Brand, Mfg, Barcode, Facilities"]
    B --> T2["2. COMPATIBILITY: 2W Fitment Matrix, Make, Model, Universal Flag"]
    B --> T3["3. UOM: Stock UOM, Purchase UOM, Dual-Unit Conversion Factor"]
    B --> T4["4. TAX/HSN: HSN Code, GST Rate (0-28%), Tax Category, Inclusive Flag"]
    B --> T5["5. INVENTORY: Min, Max, Reorder Level, Safety Stock, Lead Time, Batch/Serial"]
    B --> T6["6. STORE/BIN: Default Facility, Store, Zone, Shelf, Bin Location"]
    B --> T7["7. JOB CARD: Service Applicability, Direct Issue, Tech Reservation"]
    B --> T8["8. WARRANTY: Warranty Period (Months/KM), Defective Return, Scrap Auth"]
    B --> T9["9. PRICING: Standard Cost, Last Purchase, Workshop Sale Price, MRP, Min Price"]
    B --> T10["10. AUDIT: Created By, Created Date, Last Modified By, Revision History"]
```

#### 1. Tab 1: `BASIC` (Core Item Identity)
- **Item Code (`code`):** Auto-generated unique SKU identifier (`ITM-2W-XXXX`) or custom enterprise part code.
- **Item Name (`name`):** Full technical part name (e.g. *Front Brake Shoe Kit - Asbestos Free*).
- **Short Name (`short_name`):** High-density display label for compact POS billing grids.
- **Item Type (`item_type`):** `Spare Part`, `Consumable`, `Accessory`, `Lubricant`, `Battery`, `Tyre`, `Tool`.
- **Category & Subcategory:** Cascade dropdown linked to the 7 main categories and 58 subcategories.
- **Brand & Manufacturer:** Selection from Brand Master (e.g. Bosch, Brembo, Motul, Exide).
- **Part Numbers:** Manufacturer Part No, OEM Part No (for cross-referencing genuine parts).
- **Barcode / EAN:** Barcode string for high-speed laser/handheld scanner entry in Billing POS.
- **Facility Availability (`facility_ids`):** Multi-select checkboxes assigning SKU to operating facilities.
- **Status:** `Active` or `Inactive` (Inactive items blocked from new Job Cards and POs).

#### 2. Tab 2: `COMPATIBILITY` (Two-Wheeler Fitment Matrix)
- **Universal Fitment Flag (`universal_fitment_yn`):** If checked (e.g. for Engine Oils, 12V Standard Bulbs, Cleaning Sprays), flags the item as compatible with **all** two-wheelers.
- **Target Manufacturer Filter:** Honda, Hero, TVS, Bajaj, Yamaha, Royal Enfield, Suzuki, KTM, Ather, Ola.
- **Vehicle Model Selection:** Searchable multi-select list of models (e.g. Activa 6G, Activa 125, Jupiter 110, Splendor Plus, Pulsar 150).
- **Variant & Year Range:** BS4, BS6, Electric (EV), Year from $\rightarrow$ Year to.

#### 3. Tab 3: `UOM` (Units of Measurement & Conversions)
- **Base / Stock UOM (`base_uom` / `stock_uom`):** Standard inventory tracking unit (`NOS`, `SET`, `LTR`, `KG`, `MTR`).
- **Purchase / Alternate UOM (`purchase_uom` / `alternate_uom`):** Commercial procurement unit (`BOX`, `PACK`, `BARREL`, `CAN`, `DRUM`).
- **Conversion Factor (`conversion_factor`):** Number of Base Units per 1 Purchase Unit:
  $$1 \text{ Purchase Unit (BOX)} = \text{Conversion Factor} \times 1 \text{ Stock Unit (NOS)}$$
  *(e.g., 1 Box of Spark Plugs = 10 Nos; 1 Barrel of 10W30 Engine Oil = 200 Litres).*

#### 4. Tab 4: `TAX` (HSN & GST Slabs)
- **HSN / SAC Code (`hsn_code`):** 8-digit Harmonized System of Nomenclature code (e.g. `87141000` for 2W parts, `27101981` for lubricating oils).
- **GST Rate % (`gst_rate_pct`):** `0%` (Exempt), `5%`, `12%`, `18%` (Standard automotive parts), `28%` (Air conditioners, luxury accessories).
- **Tax Inclusive Flag (`tax_inclusive_yn`):** Configures whether MRP/Selling Price includes tax.

#### 5. Tab 5: `INVENTORY` (Planning & Stock Controls)
- **Minimum Stock Level (`min_stock`):** Absolute lower operating threshold.
- **Maximum Stock Level (`max_stock`):** Storage capacity limit preventing overcapitalization.
- **Reorder Level (`reorder_level`):** Threshold that triggers automated alerts on Executive Dashboard.
- **Safety Stock (`safety_stock`):** Buffer reserve to mitigate supply chain stockouts.
- **Lead Time in Days (`lead_time_days`):** Vendor replenishment turnaround time.
- **Stock Tracking Flags:** `is_batch_controlled` (Batch tracking for lubricants/chemicals), `is_serial_controlled` (Serial tracking for batteries/EV motors), `has_expiry` (Shelf-life tracking), `negative_stock_allowed_yn` (Strictly defaults to `N`).

#### 6. Tab 6: `STORE/BIN` (Warehouse Physical Allocation)
- **Default Store (`default_store_id`):** Primary physical warehouse (e.g. `WH-PUN-MAIN`).
- **Zone (`zone_id`):** Warehouse zone (e.g. `ZONE-A: Fast Moving Spares`).
- **Rack, Shelf & Bin Assignment:** Specific physical coordinate (e.g. `Rack 03` $\rightarrow$ `Shelf B` $\rightarrow$ `Bin 14`).

#### 7. Tab 7: `JOB CARD` (Workshop Service Interlock)
- **Job Card Applicable (`job_card_applicable_yn`):** Enables item to be selected in workshop Job Cards and Estimates.
- **Issue Type (`issue_type`):** `Direct Stock Issue` (Immediate deduction) or `Staged Requisition` (Technician store request).
- **Technician Issue Allowed (`tech_issue_allowed_yn`):** Grants permission for technician self-service issue.
- **Reservation Allowed (`reservation_allowed_yn`):** Allows stock to be reserved for scheduled service bookings.

#### 8. Tab 8: `WARRANTY` (Reverse Logistics & Scrap)
- **Warranty Applicable (`warranty_applicable_yn`):** Flags item as eligible for warranty replacement.
- **Warranty Period (`warranty_period_months`):** Duration in months (e.g. 6 Months for electricals, 24 Months for Batteries).
- **Defective Return Applicable:** Requires failed parts to be quarantined in Warranty Store.
- **Scrap Authorization Required:** Enforces manager sign-off before scrapping worn parts.

#### 9. Tab 9: `PRICING` (Commercial Valuation & Margins)
- **Standard Cost Rate (`standard_cost`):** Benchmark inventory valuation cost.
- **Last Purchase Price (`last_purchase_price`):** Inward rate from most recent GRN.
- **Maximum Retail Price (`mrp`):** Manufacturer printed retail price.
- **Workshop Sale Price (`workshop_sale_price`):** Standard customer billing price.
- **Minimum Sale Price (`min_sale_price`):** Floor price below which discounts are blocked.
- **Discount Allowed Flag (`discount_allowed_yn`):** Permits line-item discount in Billing POS.

#### 10. Tab 10: `AUDIT` (Governance Trail)
- **Created By & Date:** Identity of operator who authored the SKU.
- **Last Modified By & Date:** Historical timestamp of latest parameter update.
- **Revision History:** Read-only changelog documenting attribute modifications.

---

## 4. The 7 Main Categories & 58 Standard Subcategories

To ensure rigorous enterprise taxonomy, the system enforces 7 top-level categories and 58 pre-seeded subcategories (BRD Section 7):

| Category ID | Category Name | Default Item Type | Scope & Description | Subcategory Count |
| :--- | :--- | :--- | :--- | :--- |
| `CAT-SPARE` | **Spare Parts** | Spare Part | Mechanical, electrical, chassis, and body replacement parts | 15 Subcategories |
| `CAT-CONS` | **Consumables** | Consumable | Cleaning sprays, greases, adhesives, cloths, safety gear | 9 Subcategories |
| `CAT-ACC` | **Accessories** | Accessory | Mobile holders, seat covers, crash guards, floor mats, horns | 10 Subcategories |
| `CAT-LUB` | **Lubricants** | Lubricant | 4T Engine oils, gear oils, fork oils, brake fluids, coolants | 8 Subcategories |
| `CAT-BAT` | **Batteries** | Battery | 12V 2-wheeler starter batteries, EV lithium battery packs | 4 Subcategories |
| `CAT-TYR` | **Tyres** | Tyre | Front/Rear tyres, tubes, tubeless tyres, puncture repair kits | 5 Subcategories |
| `CAT-TOOL` | **Tools** | Tool | Hand tools, Special Service Tools (SST), diagnostic scanners | 7 Subcategories |

### Subcategory Taxonomy Breakdown:
- **`CAT-SPARE` (15):** Engine Parts (`SUB-ENG`), Brake Parts (`SUB-BRK`), Clutch Parts (`SUB-CLT`), Transmission Parts (`SUB-TRN`), Suspension Parts (`SUB-SUS`), Steering Parts (`SUB-STR`), Electrical Parts (`SUB-ELC`), Fuel System (`SUB-FUL`), Body Parts (`SUB-BDY`), Chassis (`SUB-CHS`), Cooling Parts (`SUB-COL`), Filters (`SUB-FLT`), Bearings (`SUB-BRG`), Cables (`SUB-CBL`), Fasteners (`SUB-FST`).
- **`CAT-LUB` (8):** Engine Oil (`SUB-EOIL`), Gear Oil (`SUB-GOIL`), Fork Oil (`SUB-FOIL`), Brake Fluid (`SUB-BFLD`), Coolant (`SUB-COOL`), Grease (`SUB-LGRS`), Chain Lube (`SUB-CHNL`), Chain Cleaner (`SUB-CHNC`).
- **`CAT-BAT` (4):** Battery – 2W (`SUB-BAT2W`), Battery – EV (`SUB-BATEV`), Battery Accessories (`SUB-BATACC`), Battery Charger (`SUB-BATCHG`).

---

## 5. Vehicle Compatibility & Fitment Matrix

The Two-Wheeler Compatibility Engine links physical spare parts to vehicle makes and models:

```mermaid
flowchart LR
    A["Spare Part SKU\n(e.g. ITM-2W-0042\nFront Brake Shoe)"] --> B{Compatibility Rule}
    B -->|Universal Flag = true| C["All 2-Wheelers\n(Honda, Hero, TVS, Bajaj, etc.)"]
    B -->|Universal Flag = false| D["Specific Fitment Link"]
    D --> E["Make: Honda (VM-01)"]
    E --> F["Model: Activa 6G (MOD-01)"]
    E --> G["Model: Activa 125 (MOD-02)"]
    E --> H["Model: Dio (MOD-03)"]
```

### Automotive Fitment Database Structure:
- **Vehicle Manufacturers:** Honda Motorcycle & Scooter India (`VM-01`), Hero MotoCorp (`VM-02`), TVS Motor Company (`VM-03`), Bajaj Auto (`VM-04`), Yamaha Motor India (`VM-05`), Royal Enfield (`VM-06`), Suzuki Motorcycle (`VM-07`), KTM India (`VM-08`), Ather Energy (`VM-09`), Ola Electric (`VM-10`).
- **Vehicle Models:** Activa 6G, Activa 125, Dio, Shine 125, Unicorn, Splendor Plus, HF Deluxe, Glamour, Passion Pro, Jupiter 110, Ntorq 125, Apache RTR 160/200, Pulsar 125/150/200, Platina 100, Classic 350, Hunter 350, Bullet 350, Access 125, Burgman Street, Ather 450X, Ola S1 Pro.
- **Favorite Model Quick-Access:** Models frequently serviced can be marked with a Gold Star (`⭐`), causing them to pin to the top of dropdown lists in Job Card inwarding and Estimation.

---

## 6. End-to-End Workflows & Data Flows

### 6.1. Complete SKU Creation Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Store Manager / Inventory Admin
    participant UI as Item Setup UI (item-setup-master.js)
    participant Modal as 10-Tab Modal Layer
    participant DB as window.DB / localStorage
    participant Server as REST API (/api/items in server.js)
    participant PG as PostgreSQL (items table)

    Manager->>UI: Clicks "+ Add New Item"
    UI->>Modal: Open showItemModal() with empty draft (Code auto-generated)
    Manager->>Modal: Enters Basic Info (Name, Cat, Brand, Barcode)
    Manager->>Modal: Selects Compatibility (Make, Models, or Universal)
    Manager->>Modal: Configures UOM & Dual-Unit Conversion Factor
    Manager->>Modal: Sets HSN Code & GST Tax Rate (18%)
    Manager->>Modal: Defines Stock Limits (Min, Max, Reorder Level)
    Manager->>Modal: Assigns Default Store & Bin Location
    Manager->>Modal: Enters Commercial Pricing (Cost, MRP, Sale Price)
    Manager->>Modal: Clicks "Save Item Draft"
    Modal->>DB: Validate unique SKU, Barcode, required fields
    Modal->>DB: window.DB.insert('items', itemRecord)
    Modal->>Server: POST /api/items (Payload JSON)
    Server->>PG: INSERT INTO items (...) VALUES (...)
    PG-->>Server: 201 Created { id, code }
    Server-->>Modal: Response Success
    Modal-->>UI: Close Modal, Refresh Table, Display Toast "Item ITM-XXXX Created"
```

---

### 6.2. Bulk CSV Import Workflow
1. **Template Download:** User clicks `Export Template` to download standard CSV headers:
   `code, name, category, subcategory, brand, uom, hsn, gst_rate, min_stock, reorder_level, mrp, sale_price, vehicle_models`
2. **File Upload & Validation:** User uploads populated CSV. System executes pre-import validation:
   - Validates that `code` is unique and does not collide with existing items.
   - Verifies that referenced `category` and `uom` exist in Master tables.
   - Normalizes numeric values (GST rate, prices, stock limits).
3. **Atomic Import:** Inserts records into client cache and sends batch payload to `/api/items/import`. Displays summary: *"Successfully imported 142 items. 0 errors."*

---

## 7. Backend Architecture & REST API Specifications

### 7.1. Get Items Catalog API (`/api/items`)
- **HTTP Method:** `GET`
- **Query Parameters:** `page`, `limit`, `search`, `category_id`, `brand`, `vehicle_model_id`, `status`
- **Response Payload (HTTP 200):**
```json
{
  "total": 348,
  "page": 1,
  "limit": 10,
  "items": [
    {
      "id": "ITM-0042",
      "code": "ITM-2W-0042",
      "name": "Front Brake Shoe Set (BS6)",
      "short_name": "F-Brake Shoe",
      "category_id": "CAT-SPARE",
      "category_name": "Spare Parts",
      "subcategory_id": "SUB-BRK",
      "brand": "Bosch",
      "stock_uom": "NOS",
      "hsn_code": "87141000",
      "gst_rate_pct": 18,
      "current_stock": 24,
      "reorder_level": 10,
      "mrp": 380.00,
      "workshop_sale_price": 350.00,
      "status": "Active",
      "vehicle_models": ["Activa 6G", "Jupiter 110"]
    }
  ]
}
```

---

### 7.2. Create / Update Item API (`/api/items`)
- **HTTP Method:** `POST` / `PUT`
- **Request Payload:**
```json
{
  "code": "ITM-2W-0042",
  "name": "Front Brake Shoe Set (BS6)",
  "category_id": "CAT-SPARE",
  "subcategory_id": "SUB-BRK",
  "brand": "Bosch",
  "stock_uom": "NOS",
  "alternate_uom": "BOX",
  "conversion_factor": 10,
  "hsn_code": "87141000",
  "gst_rate_pct": 18,
  "min_stock": 5,
  "reorder_level": 10,
  "safety_stock": 3,
  "standard_cost": 210.00,
  "mrp": 380.00,
  "workshop_sale_price": 350.00,
  "facility_ids": ["PLANT-01", "PLANT-02"],
  "vehicle_model_ids": ["MOD-01", "MOD-02"]
}
```
- **Backend Transaction Execution (`server.js`):**
```sql
INSERT INTO items (
    id, code, name, category_id, item_type, base_uom, 
    standard_cost, reorder_level, min_stock_qty, hsn_code, is_active
) VALUES (
    $1, $2, $3, $4, 'SPARE_PART', $5, $6, $7, $8, $9, TRUE
)
ON CONFLICT (code) DO UPDATE SET 
    name = EXCLUDED.name,
    standard_cost = EXCLUDED.standard_cost,
    reorder_level = EXCLUDED.reorder_level,
    updated_at = CURRENT_TIMESTAMP;
```

---

## 8. Relational Database Schema (PostgreSQL 17)

```sql
-- 1. Main Categories
CREATE TABLE IF NOT EXISTS item_categories (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    parent_category_id VARCHAR(36) REFERENCES item_categories(id)
);

-- 2. Units of Measurement
CREATE TABLE IF NOT EXISTS uom_master (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL, -- NOS, SET, LTR, KG, BOX
    name VARCHAR(100) NOT NULL,
    uom_type VARCHAR(50) NOT NULL -- COUNT, VOLUME, WEIGHT, LENGTH
);

-- 3. Items Master Table
CREATE TABLE IF NOT EXISTS items (
    id VARCHAR(36) PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(200) NOT NULL,
    short_name VARCHAR(100),
    description TEXT,
    category_id VARCHAR(36) NOT NULL REFERENCES item_categories(id),
    subcategory_id VARCHAR(36),
    brand VARCHAR(100),
    manufacturer VARCHAR(100),
    part_number VARCHAR(100),
    barcode VARCHAR(100),
    item_type VARCHAR(50) NOT NULL, -- SPARE_PART, CONSUMABLE, LUBRICANT, ACCESSORY, BATTERY, TYRE, TOOL
    base_uom VARCHAR(20) NOT NULL,
    alternate_uom VARCHAR(20),
    conversion_factor NUMERIC(12, 4) DEFAULT 1.0,
    hsn_code VARCHAR(30),
    gst_rate NUMERIC(5, 2) DEFAULT 18.00,
    min_stock_qty NUMERIC(12, 2) DEFAULT 0,
    max_stock_qty NUMERIC(12, 2) DEFAULT 0,
    reorder_level NUMERIC(12, 2) DEFAULT 0,
    safety_stock_qty NUMERIC(12, 2) DEFAULT 0,
    lead_time_days INT DEFAULT 7,
    moq NUMERIC(12, 2) DEFAULT 1,
    standard_cost NUMERIC(14, 4) DEFAULT 0.00,
    last_purchase_price NUMERIC(14, 4) DEFAULT 0.00,
    mrp NUMERIC(14, 2) DEFAULT 0.00,
    workshop_sale_price NUMERIC(14, 2) DEFAULT 0.00,
    universal_fitment BOOLEAN DEFAULT FALSE,
    is_batch_controlled BOOLEAN DEFAULT FALSE,
    is_serial_controlled BOOLEAN DEFAULT FALSE,
    has_expiry BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Vehicle Compatibility Bridge Table
CREATE TABLE IF NOT EXISTS item_vehicle_compatibility (
    id VARCHAR(36) PRIMARY KEY,
    item_id VARCHAR(36) NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    vehicle_model_id VARCHAR(36) NOT NULL,
    variant VARCHAR(50),
    year_from INT,
    year_to INT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(item_id, vehicle_model_id, variant)
);
```

---

## 9. Deterministic Business Rules & Validations

1. **Unique Code & Barcode Enforcement:** Item Code (`code`) and Barcode (`barcode`) must be globally unique across all active items. Duplicate codes are rejected with an explicit validation alert.
2. **Strict Dual-Unit Mathematics:** When issuing from a purchase unit:
   $$\text{Stock Deducted (Base)} = \text{Purchase Qty} \times \text{Conversion Factor}$$
   *(The system prevents fractional base issues if `base_uom === 'NOS'` unless specifically configured).*
3. **Reorder Threshold Interlock:** Whenever `current_stock <= reorder_level`, the item is marked with status pill `BELOW REORDER` and automatically queued into the Executive Dashboard Shortage Table and MRP Purchase Planning module.
4. **Mandatory Fields Validation:** An item cannot be saved without `Code`, `Name`, `Category`, `Base UOM`, `HSN Code`, and at least one assigned `Facility ID`.

---

## 10. Target Stack Migration Blueprint (Angular + Tailwind + Express)

### 10.1. Angular Component Architecture
```
src/app/features/item-master/
├── components/
│   ├── item-dashboard/               # Telemetry charts & fitment drilldown
│   ├── item-list/                    # Paginated data table with search & filters
│   ├── item-modal/                   # 10-Tab Item Setup dialog
│   │   ├── tab-basic/
│   │   ├── tab-compatibility/
│   │   ├── tab-uom/
│   │   ├── tab-tax/
│   │   ├── tab-inventory/
│   │   ├── tab-store-bin/
│   │   ├── tab-jobcard/
│   │   ├── tab-warranty/
│   │   ├── tab-pricing/
│   │   └── tab-audit/
│   ├── category-treeview/            # 7 Categories & 58 Subcategories manager
│   ├── vehicle-compatibility/        # 2-Wheeler Fitment matrix & Star bookmarks
│   └── csv-import-modal/             # Bulk upload, parsing & validation
├── services/
│   ├── item.service.ts               # CRUD API service & Signals store
│   ├── vehicle-compatibility.service.ts
│   └── category.service.ts
└── models/
    ├── item.model.ts
    └── vehicle-compatibility.model.ts
```

### 10.2. Express Controller Mapping (`itemController.ts`)
```typescript
import { Router } from 'express';
import { getItems, getItemById, createItem, updateItem, deleteItem, importItemsCsv } from '../controllers/itemController';
import { authenticateJwt, requireRole } from '../middleware/auth';

const router = Router();
router.use(authenticateJwt);

router.get('/items', getItems);
router.get('/items/:id', getItemById);
router.post('/items', requireRole(['STORE_MGR', 'ADMIN']), createItem);
router.put('/items/:id', requireRole(['STORE_MGR', 'ADMIN']), updateItem);
router.delete('/items/:id', requireRole(['ADMIN']), deleteItem);
router.post('/items/import', requireRole(['STORE_MGR', 'ADMIN']), importItemsCsv);

export default router;
```

---

## 11. QA Acceptance Criteria & Regression Matrix

| Test Case ID | Feature Scope | Input & Action | Expected Outcome | Verification Status |
| :--- | :--- | :--- | :--- | :--- |
| **TC-ITEM-001** | Item Creation | Submit item with code `ITM-2W-0099`, Name `Clutch Plate Set` | Validates required fields, saves record, displays in table | **VERIFIED** |
| **TC-ITEM-002** | Duplicate Code Block | Attempt creating item with existing code `ITM-2W-0042` | Operation blocked with alert: *"Item Code already exists"* | **VERIFIED** |
| **TC-ITEM-003** | 10-Tab Navigation | Switch across all 10 tabs in Item Modal | Values captured seamlessly across tabs without losing state | **VERIFIED** |
| **TC-ITEM-004** | Universal Fitment | Check "Universal Fitment" on Engine Oil | Flags item as compatible across all vehicle manufacturers | **VERIFIED** |
| **TC-ITEM-005** | Model Fitment Link | Map Part to Honda Activa 6G and TVS Jupiter | In Job Card modal, selecting Activa 6G lists this part in catalog | **VERIFIED** |
| **TC-ITEM-006** | UOM Conversion Math | Set 1 Box = 10 Nos; Inward 5 Boxes in GRN | Available stock increases by exactly 50 Nos in bin ledger | **VERIFIED** |
| **TC-ITEM-007** | Reorder Level Alert | Reduce stock below reorder level (10 Nos) | Item flagged as `BELOW REORDER` in Executive Operations Dashboard | **VERIFIED** |
| **TC-ITEM-008** | CSV Export/Import | Export items to CSV, modify prices, re-import | System parses CSV, updates rates, reports 0 errors | **VERIFIED** |

