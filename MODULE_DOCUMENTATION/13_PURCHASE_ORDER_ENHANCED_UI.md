# 13. Purchase Order Enhanced UI & Purchase Request (PR) Integration

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Procurement Suite — Purchase Order Creation Redesign Matching Goods Receipt (GRN) UI & Functionality*  
**Status:** Updated Specification (Pending Final Confirmation to Develop)

---

## 1. Objective

Redesign the **Purchase Order (PO) Creation / Edit** modal (`js/modules/purchase-orders.js`) to match the full-width, high-productivity layout and live calculation engine of the **Goods Receipt (GRN)** screen (`js/modules/goods-receipt.js`), while replacing **GRN Type** with **PR (Purchase Request)** mode selection (`With PR` / `Without PR`).

---

## 2. Header Layout & Field Mapping (GRN → Purchase Order)

The Purchase Order modal uses the same **2-row structured header card** as the GRN modal, with PO-specific fields:

| Row | Field | Type / Behaviour |
| :---: | :--- | :--- |
| **Row 1** | **PR (Purchase Request) \*** | Dropdown: `With PR` / `Without PR` (Direct PO). When `With PR` is selected (or redirected from PR screen), displays **Select Approved PR #** and auto-populates Facility, Target Store, items, quantities, and suggested supplier. |
| **Row 1** | **Supplier / Vendor \*** | Active vendors from `suppliers` (auto-selected if PR has a suggested supplier, editable). |
| **Row 1** | **Purchase Purpose** | E.g., `Regular Stock Replenishment`, `Urgent Workshop Requirement`, `Special Customer Order`, `Workshop Consumables`, `Other`. |
| **Row 2** | **Facility \*** | Active Facility/Branch selector (filters Target Stores). |
| **Row 2** | **Target Store / Warehouse \*** | Active stores under the selected Facility (enforces Store PO Transaction Limits). |
| **Row 2** | **Expected Delivery Date \*** | Date picker (defaults to +14 days or PR `required_date`). |
| **Row 2** | **Incoterms** | `FOR Destination`, `EXW Facility`, `FOB`, `CIF`. |
| **Row 2** | **Payment Terms** | `Net 30 Days`, `Net 45 Days`, `Net 60 Days`, `Advance against PI`, `COD`. |
| **Row 2** | **Search & Add Item** | Searchable dropdown (`-- Select Item --`) showing Item Code, Name, Category, and Live Available Stock; clicking an item adds a row to the PO table. |

---

## 3. Line-Item Table & Live Calculations

> **Confirmed Scope:** **Bin, Batch / Lot #, and Expiry Date are NOT required on Purchase Order** (they are captured only at GRN time).

The PO Material Items table includes **13 clean columns**:

| # | Column | Behaviour |
| :---: | :--- | :--- |
| 1 | **Sr. No.** | Auto-numbered `1, 2, 3...` |
| 2 | **Item (Code & Name) \*** | Searchable/selectable item dropdown (filtered by Facility/Store). |
| 3 | **Category** | Auto-populated from Item Master (`item_category`). |
| 4 | **UOM** | Auto-populated (`NOS`, `LTR`, `SET`, etc.). |
| 5 | **Order Qty \*** | Numeric input validated against **Store PO Transaction Limits** (`min_qty`, `max_qty`, `allow_decimal`). |
| 6 | **Unit Rate (₹)** | Auto-populated from Item Master `purchase_price` / `standard_cost` (editable). |
| 7 | **Gross Amount (₹)** | Calculated: `Order Qty × Unit Rate`. |
| 8 | **Discount Amount (₹)** | Editable line-level discount (`0 ≤ Discount ≤ Gross Amount`). |
| 9 | **GST %** | Dropdown (`0%`, `5%`, `12%`, `18%`, `28%`) auto-defaulted from Item Master `gst_rate_pct`. |
| 10 | **Taxable Amount (₹)** | Calculated: `Gross Amount - Discount Amount`. |
| 11 | **Tax Amount (₹)** | Calculated (read-only): `Taxable Amount × (GST % / 100)`. |
| 12 | **Net Amount (₹)** | Calculated: `Taxable Amount + Tax Amount`. |
| 13 | **Delete (`×`)** | Removes the line item and recalculates totals. |

### Totals Footer Row
Live aggregated sums for **Total Order Qty**, **Total Gross Amount (₹)**, **Total Discount Amount (₹)**, **Total Taxable Amount (₹)**, **Total Tax Amount (₹)**, and **Total Net Amount (₹)**.

---

## 4. Footer Actions & Approval Workflow

- **Remarks / Notes:** Full-width text input alongside action buttons.
- **Confirmed Action Buttons:**
  1. **Cancel**
  2. **Save as Draft** — saves PO with status `DRAFT` (editable later before submission).
  3. **Submit for Approval** — saves PO with status `PENDING_APPROVAL` (moves to Approval Queue; authorized approver clicks **Approve** to transition to `APPROVED` for GRN inwarding).
- **Downstream GRN Compatibility:**
  - Approved POs remain 100% compatible with **Goods Receipt (GRN) → With PO**, where **Target Bin**, **Batch / Lot #**, and **Expiry Date** are captured upon physical receipt.

---

## 5. Proposed Database & API Extensions

1. **`purchase_orders`:** Persist `po_type` (`WITH_PR` / `WITHOUT_PR`), `pr_id`, `pr_number`, `warehouse_id`, `purpose`, `discount_total`, `taxable_total`, `remarks`.
2. **`purchase_order_items`:** Persist `discount_amount`, `taxable_amount`, `tax_percent`, `tax_amount`, `total_price` (`net_amount`).
