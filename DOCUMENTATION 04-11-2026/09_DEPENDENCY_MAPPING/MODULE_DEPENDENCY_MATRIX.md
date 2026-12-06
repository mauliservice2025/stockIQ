# Module Interconnection & Dependency Matrix
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Global Inter-Module Topology & Cross-Cutting Architecture*

## 1. Core Dependency Graph

```mermaid
graph TD
    AUTH[Authentication & RBAC: auth.js, user-management.js] --> STATE[Global State: state.js]
    STATE --> DB[In-Memory & PostgreSQL Adapter: db.js, pg.js]
    DB --> MASTERS[Organization & Common Masters: org-location.js, masters.js]
    MASTERS --> STORES[Store & Warehouse Master: store-inventory.js]
    MASTERS --> ITEMS[Item Master & Compatibility: item-setup-master.js]
    STORES --> INVENTORY[Inventory Balances: inventory.js]
    ITEMS --> INVENTORY
    INVENTORY --> PROCUREMENT[Procurement Suite: planning, requisitions, orders, grn, quality]
    INVENTORY --> MANUFACTURING[Production Orders & BOM: production.js]
    INVENTORY --> BILLING[Workshop & Billing Suite: billing.js]
    PROCUREMENT --> DASHBOARD[Executive Operations Dashboard: dashboard.js]
    MANUFACTURING --> DASHBOARD
    INVENTORY --> DASHBOARD
    BILLING --> REPORTS[MIS Reports: mis-reports.js, reports.js]
```

---

## 2. Inter-Module Dependency Table

| Consumer Module | Depends On | Dependency Type | Data Exchange Mechanism |
| :--- | :--- | :--- | :--- |
| `dashboard.js` | `inventory.js`, `requisitions.js`, `purchase-orders.js`, `quality-inspection.js` | Telemetry Ingestion | `window.DB.getAll()` filtered by `currentPlantId` |
| `billing.js` | `store-inventory.js`, `item-setup-master.js`, `tax-master.js` | Master Lookup & Stock Deduction | Stock reservation and transactional inventory write |
| `goods-receipt.js`| `purchase-orders.js`, `masters.js`, `quality-inspection.js` | Document Lineage & Gate Pass | Reference PO items and trigger QA inspection task |
| `putaway.js` | `goods-receipt.js`, `store-inventory.js`, `warehouse-visualizer.js` | Bin Allocation | Transfer from Quarantine bin to target Shelf/Bin |
| `transfers.js` | `org-location.js`, `store-inventory.js`, `inventory.js` | Inter-Plant Stock Logistics | Transit tracking and reconciliation in `receive-transfers.js` |
