# Database Architecture & Schema Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Relational Database Architecture, Normalization & Entity Relationship*

## 1. Relational Database Overview

- **Engine:** PostgreSQL 17.11 (x86_64-windows)
- **Database Name:** `stockiq`
- **Default Port:** 5432
- **Tables Count:** 65 Primary DDL Tables
- **Connection Pooling:** `node-postgres` (`pg`) Pool with maximum 20 clients, 30s idle timeout
- **Schema Topology:** Fully relational, foreign-key enforced, with audit trails and temporal tracking.

```mermaid
erDiagram
    COMPANIES ||--o{ FACILITIES : operates
    FACILITIES ||--o{ WAREHOUSES : contains
    WAREHOUSES ||--o{ WAREHOUSE_ZONES : partitions
    WAREHOUSE_ZONES ||--o{ WAREHOUSE_BINS : allocates
    ITEMS ||--o{ INVENTORY_BALANCES : tracks
    FACILITIES ||--o{ INVENTORY_BALANCES : holds
    PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : contains
    GOODS_RECEIPT_NOTES ||--|{ GRN_ITEMS : details
    USERS ||--o{ USER_ROLES : assigns
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PRODUCTION_ORDERS ||--|{ PRODUCTION_ORDER_MATERIALS : requires
```

---

## 2. Table Categorization Matrix

| Domain Category | Primary Tables | Purpose |
| :--- | :--- | :--- |
| **Enterprise Structure** | `companies`, `facilities`, `departments` | Corporate hierarchy, multi-plant physical locations |
| **Warehouse Master** | `warehouses`, `warehouse_zones`, `warehouse_bins` | Multi-store hierarchy, rack/shelf/bin matrix |
| **Product & Masters** | `items`, `item_categories`, `uom_master`, `suppliers`, `customers` | SKUs, units of measure, vendor catalogs, customer CRM |
| **Procurement** | `purchase_requisitions`, `purchase_orders`, `goods_receipt_notes` | PR $ightarrow$ PO $ightarrow$ GRN lifecycle tracking |
| **Quality & Putaway** | `quality_inspections`, `quality_inspection_tests`, `putaway_tasks` | Inward QA/QC testing, bin allocation rules |
| **Inventory Ledger** | `inventory_balances`, `inventory_transactions`, `item_batches` | Weighted-average valuation, batch/serial tracking |
| **Manufacturing** | `bom_headers`, `bom_items`, `production_orders`, `production_consumptions` | Bill of materials, work in progress (WIP) tracking |
| **Logistics & Sales** | `stock_transfers`, `sales_orders`, `shipments`, `returns_log` | Inter-plant transfers, dispatch gate passes, reverse logistics |
| **Security & RBAC** | `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `audit_logs` | Fine-grained authorization, segregation of duties, audit trail |
| **Document Engine** | `document_print_configurations`, `document_print_template_versions` | Dynamic print templates and layout definitions |
