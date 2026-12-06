# 14. Purchase Request (PR) Module Specification

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Procurement Suite — Standalone Purchase Request (PR) Creation, Approval & PO Conversion*  
**Status:** Proposed Specification (Pending Implementation Approval)

---

## 1. Objective & Workflow Overview

Provide a dedicated **Purchase Request (PR)** screen under **Procurement** (`#/purchase-requests` / `#/pr`) so workshop/store staff can raise material requests first, get them approved, and **redirect directly into Purchase Order (PO) creation** with pre-filled items — while still allowing buyers to create a **Direct PO (`Without PR`)** whenever needed.

```mermaid
flowchart LR
    PR_CREATE["Create Purchase Request (PR)<br>DRAFT / PENDING_APPROVAL"] -->|Manager Approves| PR_APP["PR APPROVED"]
    PR_APP -->|Click 'Create PO' / Redirect| PO_WITH["PO Screen (With PR)<br>Auto-populated from PR"]
    DIRECT["Direct Purchase Order"] -->|Select 'Without PR'| PO_DIRECT["PO Screen (Without PR)"]
    PO_WITH --> PO_FLOW["PO: Save Draft / Submit for Approval -> Approved -> GRN"]
    PO_DIRECT --> PO_FLOW
```

---

## 2. Navigation & Screen Placement
- **Sidebar Placement:** Under **Procurement** (before **Purchase Orders**):
  - `Purchase Requests (PR)` (`#/purchase-requests`)
  - `Purchase Orders (PO)` (`#/orders`)
  - `Goods Receipt (GRN)` (`#/grn`)
- **RBAC Permission Key:** `PURCHASE_REQUISITION` (View, Create, Edit, Approve, Convert to PO).

---

## 3. Purchase Request (PR) List View

### 3.1 KPI Summary Strip
- Total PRs
- Pending Approval
- Approved (Ready for PO)
- Converted to PO (`PO_CREATED`)

### 3.2 Filter & Search Bar
- Search by PR #, Requested By, Facility, or Item.
- Status filter: `ALL`, `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PO_CREATED`, `REJECTED`.
- Priority filter: `ALL`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`.

### 3.3 PR Table Columns & Row Actions
- Columns: `PR #`, `Date`, `Facility / Store`, `Requested By`, `Required Date`, `Priority`, `Items Count`, `Est. Value (₹)`, `Status`, `Actions`.
- Row Actions:
  - `View` / `Edit` (when `DRAFT` or `PENDING_APPROVAL`)
  - `Approve` / `Reject` (when `PENDING_APPROVAL`, per user's approval authority)
  - **`Create PO →`** (when `APPROVED`): redirects to **Purchase Orders (`#/orders`)** and automatically opens the enhanced PO Creation modal in **`With PR`** mode pre-selected with that PR!

---

## 4. Create / Edit Purchase Request (PR) Form

Uses the same clean 2-row header + searchable item table layout:

### 4.1 Header Fields
- **Facility \*** (auto-defaulted from active facility)
- **Target Store / Warehouse \***
- **Department** (e.g., Workshop Service, Spare Parts Store, General)
- **Requested By \*** (auto-filled with logged-in user)
- **Required By Date \***
- **Priority** (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`)
- **Justification / Purpose** (text input)
- **Search & Add Item** (searchable dropdown with Item Code, Name & Live Current Stock)

### 4.2 PR Line-Item Table
| # | Column | Behaviour |
| :---: | :--- | :--- |
| 1 | **Sr. No.** | Auto-numbered |
| 2 | **Item (Code & Name) \*** | Selected item |
| 3 | **Current Stock** | Live available stock in selected store (helps requester decide qty) |
| 4 | **UOM** | Auto-populated |
| 5 | **Requested Qty \*** | Numeric input |
| 6 | **Estimated Rate (₹)** | Auto-populated from Item Master `purchase_price` (editable) |
| 7 | **Estimated Amount (₹)** | `Requested Qty × Estimated Rate` |
| 8 | **Suggested Supplier** | Optional preferred vendor dropdown |
| 9 | **Delete (`×`)** | Remove line |

### 4.3 Footer Actions
- **Cancel**
- **Save as Draft** (`DRAFT`)
- **Submit PR for Approval** (`PENDING_APPROVAL`)

---

## 5. Database & API Alignment

Uses existing tables in `database/schema.sql`:
- `purchase_requisitions` (`id`, `pr_number`, `plant_id`, `department_id`, `requested_by`, `required_date`, `priority`, `status`, `justification`, `approved_by`, `approved_at`)
- `purchase_requisition_items` (`id`, `pr_id`, `item_id`, `quantity`, `uom`, `estimated_rate`, `suggested_supplier_id`, `status`)

**Proposed API Endpoints (`/api/purchase-requisitions`):**
- `GET /api/purchase-requisitions` (list with filters `?status=APPROVED`)
- `GET /api/purchase-requisitions/:id` (with line items)
- `POST /api/purchase-requisitions` (create `DRAFT` or `PENDING_APPROVAL`)
- `PUT /api/purchase-requisitions/:id` (update draft/pending PR)
- `POST /api/purchase-requisitions/:id/approve` & `POST /api/purchase-requisitions/:id/reject`
