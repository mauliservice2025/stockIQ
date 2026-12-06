# 04. Item Master Setup Suite

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Parts Catalogue, Workshop Labour Codes, Vehicle Model Fitment, Statutory HSN/SAC, and Valuation*

---

## 1. Suite Overview & Role in System

The **Item Master Setup Suite** manages the products, spare parts, consumables, workshop services, and labour tariffs offered or consumed across the enterprise. It establishes the catalog classification, pricing tiers, vehicle compatibility fitment matrices, and tax linkages.

```mermaid
graph TD
    TAX[Tax Master: GST-18, GST-28] --> HSN[HSN / SAC Master]
    UOM[UOM Master: Pcs, Litres, Sets] --> ITEM[Item Master: Spare Parts & Consumables]
    HSN --> ITEM
    CAT[Item Category & Sub-Category Master] --> ITEM
    BRAND[Brand Master] --> ITEM
    MFR[Manufacturer Master] --> ITEM
    
    HSN --> SERVICE[Service Master: Workshop Labour Codes]
    ITEM --> FITMENT[Vehicle Model Compatibility Master]
    
    ITEM --> INV[Downstream: Stock Balances & PO/GRN]
    ITEM --> BILLING[Downstream: Job Card Parts & Customer Bills]
    SERVICE --> BILLING_LABOUR[Downstream: Job Card Labour Charges]
    ITEM --> LEDGER[Stock Ledger & Valuation]
```

---

## 2. Sub-Modules Detailed Specifications

### 4.1 Item Master Dashboard
- **Hash Route:** `#/item-dashboard` (Alias: `#/item-master-dashboard`)
- **Primary View:** Catalogue Health, SKU Distribution & Inventory Valuation Telemetry.
- **Purpose:** Analytical overview of the item catalogue. Tracks total active SKUs, items missing HSN codes, items below safety reorder levels, category breakdown, fast/slow-moving SKU ratios, and total portfolio valuation.
- **Dependencies:**
  - **Inward Dependencies:** Aggregates `items`, `services`, `item_categories`, and `inventory_balances`.
  - **Outward Dependencies:** Quick drill-down navigation to items requiring catalogue maintenance.

---

### 4.2 Item Master (Spare Parts & Materials)
- **Hash Route:** `#/item-master` (Alias: `#/item-master-setup`)
- **Primary View:** Central Spare Parts Catalogue & Technical Specification Editor.
- **Purpose:** Manages tangible physical materials, replacement parts, accessories, and workshop fluids:
  - Part numbers (OEM Part Number, Internal SKU, Barcode).
  - Multi-tier pricing: Landed Cost, Dealer/Distributor Price, Customer MRP.
  - Tracking flags: `is_batch_tracked`, `is_serial_tracked`, `is_serviceable`.
  - Safety thresholds: Minimum Stock, Maximum Stock, Reorder Point, Standard Lead Time (Days).
- **Key Fields & Data Model (`items`):**
  - `item_id` (PK, e.g., `ITM-0042`), `part_number`, `item_name`, `category_id` (FK), `sub_category_id` (FK), `brand_id` (FK), `manufacturer_id` (FK), `uom_id` (FK), `hsn_code` (FK), `tax_id` (FK), `mrp`, `dealer_price`, `cost_price`, `reorder_level`, `safety_stock`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Item Category Master](#44-item-category--sub-category-master).
    - [Brand Master](#45-brand-master) and [Manufacturer Master](#46-manufacturer-master).
    - [UOM Master](#48-uom-master).
    - [HSN / SAC Master](#49-hsn--sac-master).
    - [Tax Master](01_ORGANIZATION_AND_FACILITIES.md).
  - **Outward Dependencies:**
    - [Procurement Suite](05_PROCUREMENT_SUITE.md): Purchase Order line items and GRN intake.
    - [Inventory Management](06_INVENTORY_MANAGEMENT.md): Stock balances, adjustments, and transfers.
    - [Job Cards & Billing](07_BILLING_AND_JOB_CARD.md): Parts issued to customer vehicles or sold at retail counter.

---

### 4.3 Service Master (Labour & Workshop Codes)
- **Hash Route:** `#/service-master`
- **Primary View:** Workshop Labour Catalogue and Standard Operation Times.
- **Purpose:** Manages intangible repair services, scheduled maintenance packages, and mechanic operations (e.g., `Oil Change & Filter Replacement`, `Carburettor Cleaning & Tuning`, `Front Fork Overhaul`, `General Periodic Service`):
  - Standard Flat-Rate Hours / Book Time (e.g., 1.5 Hours).
  - Tariff billing rates per vehicle class (Commuter, Sports, Premium).
  - Skill level required (Helper, Junior Mechanic, Master Technician).
  - Statutory Service Accounting Code (SAC 9987).
- **Key Fields & Data Model (`services` / `labour_master`):**
  - `service_id` (PK, e.g., `SRV-010`), `service_code`, `service_name`, `sac_code`, `tax_id` (FK), `standard_hours`, `rate_amount`, `skill_level_required`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [HSN / SAC Master](#49-hsn--sac-master): Governs statutory GST (SAC 9987 - Maintenance and repair services of motor vehicles).
    - [Tax Master](01_ORGANIZATION_AND_FACILITIES.md): Determines GST percentage (standard 18%).
  - **Outward Dependencies:**
    - [Estimate & Quotation](07_BILLING_AND_JOB_CARD.md): Quoting repair labour to customers.
    - [Job Cards](07_BILLING_AND_JOB_CARD.md): Booking labour tasks to assigned mechanics.
    - [Customer Billing](07_BILLING_AND_JOB_CARD.md): Calculating labour line items and GST on repair services.

---

### 4.4 Item Category & Sub-Category Master
- **Hash Route:** `#/item-categories` (Alias: `#/item-subcategories`)
- **Primary View:** Two-Tier Hierarchical Classification Manager.
- **Purpose:** Organizes parts into structured operational categories and subcategories:
  - *Categories:* `Engine Components`, `Electrical & Ignition`, `Braking System`, `Body Parts & Fairings`, `Suspension & Steering`, `Oils, Lubricants & Chemicals`.
  - *Sub-Categories:* Under `Braking System` $\rightarrow$ `Disc Brake Pads`, `Brake Shoes`, `Master Cylinders`, `Brake Lines`.
- **Key Fields & Data Model (`item_categories`, `item_sub_categories`):**
  - `category_id` (PK), `category_name`, `category_code`, `sub_category_id` (PK), `sub_category_name`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - [Item Master](#42-item-master): Mandatory classification for every item.
    - [Inventory Reports](10_MIS_REPORTS_AND_AUDIT.md): Category-wise stock valuation and sales velocity.

---

### 4.5 Brand Master
- **Hash Route:** `#/item-brands`
- **Primary View:** Commercial Product Brands Directory.
- **Purpose:** Maintains commercial brand names under which parts are marketed (e.g., `Hero Genuine`, `Bajaj Original`, `Castrol`, `Motul`, `Bosch`, `MRF`, `Exide`, `Brembo`).
- **Key Fields & Data Model (`item_brands`):**
  - `brand_id` (PK), `brand_name`, `brand_code`, `country_of_origin`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - [Item Master](#42-item-master): Tagged to parts to distinguish OEM vs. aftermarket brands.

---

### 4.6 Manufacturer Master
- **Hash Route:** `#/item-manufacturers`
- **Primary View:** Parts Manufacturer & Production Entity Directory.
- **Purpose:** Identifies manufacturing corporations producing automotive components, maintaining technical contact details and warranty return authorization procedures.
- **Key Fields & Data Model (`item_manufacturers`):**
  - `manufacturer_id` (PK), `manufacturer_name`, `manufacturer_code`, `support_email`, `warranty_policy_summary`, `is_active`.
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - [Item Master](#42-item-master): Tracks manufacturing provenance.
    - [Return to Vendor (RTV)](05_PROCUREMENT_SUITE.md): Resolves warranty return routing.

---

### 4.7 Vehicle Model Compatibility Master
- **Hash Route:** `#/vehicle-compatibility`
- **Primary View:** Part-to-Vehicle Fitment Matrix Builder.
- **Purpose:** Maps specific spare parts to compatible two-wheeler vehicle makes, models, engine displacements, and manufacture year ranges (e.g., *Spark Plug ITM-0089 is compatible with Honda Activa 6G (2020-2024), Honda Dio BS6, and Hero Maestro 110*).
- **Key Fields & Data Model (`vehicle_compatibility`):**
  - `compatibility_id` (PK), `item_id` (FK), `vehicle_make` (`HONDA`, `HERO`, `BAJAJ`, `TVS`, `ROYAL_ENFIELD`, `YAMAHA`), `vehicle_model` (`Activa 6G`), `engine_cc` (`110cc`), `year_from` (`2020`), `year_to` (`2024`), `notes`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Item Master](#42-item-master).
  - **Outward Dependencies:**
    - [Job Cards & Estimates](07_BILLING_AND_JOB_CARD.md): Automatically filters and highlights compatible spare parts matching the customer's vehicle model during repair billing, preventing mechanic fitment errors.

---

### 4.8 UOM Master (Unit of Measurement & Conversions)
- **Hash Route:** `#/uom-master`
- **Primary View:** Units of Measurement & Dimensional Conversion Ratios.
- **Purpose:** Maintains stock keeping units (`PCS`, `NOS`, `LTR`, `ML`, `SET`, `KGS`, `MTR`) and conversion ratios (e.g., *1 Box = 10 Pcs; 1 Barrel = 210 Litres*). Ensures procurement can purchase in bulk (Barrels/Boxes) while workshop consumption issues in discrete units (Litres/Pieces).
- **Key Fields & Data Model (`uom_master`, `uom_conversions`):**
  - `uom_id` (PK), `uom_code`, `uom_name`, `base_uom_id` (FK), `conversion_factor`, `allow_fractional_quantities` (Boolean).
- **Dependencies:**
  - **Inward Dependencies:** None.
  - **Outward Dependencies:**
    - [Item Master](#42-item-master): Mandatory primary UOM on every SKU.
    - [Purchase Orders & GRN](05_PROCUREMENT_SUITE.md): Conversion between purchase UOM and stocking UOM.

---

### 4.9 HSN / SAC & Tax Code Master
- **Hash Route:** `#/hsn-master`
- **Primary View:** Statutory GST Classification Explorer.
- **Purpose:** Maps 4-digit, 6-digit, and 8-digit Harmonized System of Nomenclature (HSN) codes for goods (e.g., `8714` for parts & accessories of motorcycles, `2710` for lubricating oils) and Service Accounting Codes (SAC, e.g., `9987` for repair labour) to statutory Tax Codes.
- **Key Fields & Data Model (`hsn_sac_master`):**
  - `hsn_id` (PK), `hsn_sac_code` (e.g., `87141000`), `description`, `code_type` (`HSN_GOODS`, `SAC_SERVICES`), `tax_id` (FK), `is_active`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Tax Master](01_ORGANIZATION_AND_FACILITIES.md): Maps code to tax percentage.
  - **Outward Dependencies:**
    - [Item Master](#42-item-master) and [Service Master](#43-service-master).
    - [Customer Billing & Invoices](07_BILLING_AND_JOB_CARD.md): Printed on tax invoice tables as required by Indian GST laws.

---

### 4.10 Live Stock Valuation & Audit Ledger
- **Hash Route:** `#/stock-ledger`
- **Primary View:** Chronological Stock Movement Ledger & FIFO/Weighted Valuation.
- **Purpose:** The immutable financial and transactional ledger recording every single stock movement across the enterprise. Captures transaction reference codes, inward quantity, outward quantity, balance on hand, unit cost, and cumulative valuation.
- **Key Fields & Data Model (`stock_ledger`):**
  - `ledger_id` (PK), `facility_id` (FK), `store_id` (FK), `item_id` (FK), `transaction_date`, `transaction_type` (`GRN_RECEIPT`, `JOB_CARD_ISSUE`, `JOB_CARD_RETURN`, `STOCK_ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`), `voucher_number`, `qty_in`, `qty_out`, `balance_qty`, `unit_cost`, `total_valuation`, `created_at`.
- **Dependencies:**
  - **Inward Dependencies:**
    - [Item Master](#42-item-master), [Store Master](03_STORE_MASTER_SETUP.md), [Facility Master](01_ORGANIZATION_AND_FACILITIES.md).
    - Auto-generated by all transactional mutations (GRN, Job Card, Transfers, Adjustments).
  - **Outward Dependencies:**
    - Consumed by Financial Year audits, MIS valuation reports, and executive dashboards.

---

*Next Module Reference: [05_PROCUREMENT_SUITE.md](05_PROCUREMENT_SUITE.md)*

