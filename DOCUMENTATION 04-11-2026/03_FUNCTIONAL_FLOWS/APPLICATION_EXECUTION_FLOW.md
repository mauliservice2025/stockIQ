# Application Execution & Functional Flows
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*End-to-End Execution Sequence & Event Tracing*

## 1. Universal Execution Chain

Every user interaction in the StockIQ platform follows this rigorous deterministic pipeline:

```
USER ACTION 
    ↓
UI EVENT (click, change, keyup, submit)
    ↓
EVENT HANDLER (e.g. onclick="window.DashboardModule.createQuickPR('ITM-001')")
    ↓
CONTROLLER / FUNCTION CALL (window.[Module].[function])
    ↓
BUSINESS LOGIC & DOM VALIDATION (Required fields, stock balance checks, role permissions)
    ↓
API REQUEST / DUAL-MODE DISPATCH (fetch('/api/...') or window.DB.insert/update)
    ↓
BACKEND PROCESSING (Node.js server.js / database/pg.js)
    ↓
DATABASE TRANSACTION (PostgreSQL query execution or localStorage write)
    ↓
RESPONSE / PAYLOAD RETURN (JSON status and record data)
    ↓
DATA TRANSFORMATION & CACHE SYNC (window.DB memory cache updated)
    ↓
REACTIVE UI UPDATE (DOM innerHTML re-render, Toast notification, Modal close)
```

---

## 2. Core Functional Lifecycles

### 2.1. Procurement & Goods Inwarding Cycle
1. **Purchase Planning:** Evaluates available stock vs reorder levels. Generates automated replenishment recommendations.
2. **Requisition (PR):** Departmental user raises PR $ightarrow$ Manager approval $ightarrow$ Status: `APPROVED`.
3. **Purchase Order (PO):** Purchasing team binds approved PR to vendor $ightarrow$ Status: `ISSUED`.
4. **Goods Receipt Note (GRN):** Gate inwarding of physical stock $ightarrow$ Stock quarantined pending inspection.
5. **Quality Assurance (QA/QC):** Inspector conducts tests $ightarrow$ Approved quantity released to Putaway; Rejected quantity routed to return.
6. **Putaway Allocation:** Physical bin assignment in warehouse $ightarrow$ Stock balance updated to `AVAILABLE`.

### 2.2. Workshop Billing & Job Card Lifecycle
1. **Vehicle Inwarding & Customer Registration:** Customer & two-wheeler vehicle compatibility profile created.
2. **Job Card & Estimate:** Technician assigned, labor operations and required spare parts selected.
3. **Estimate Approval:** Customer approves via digital signature or WhatsApp preview.
4. **Service Execution & Parts Issue:** Materials deducted from active store bin ledger.
5. **Final Invoice Generation:** GST calculations, discount rules, payment settlement, and automated PDF invoice generation via `html2pdf.js`.
