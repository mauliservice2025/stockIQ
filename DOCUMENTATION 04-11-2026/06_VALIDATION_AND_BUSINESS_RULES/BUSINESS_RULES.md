# Validation & Business Rules Audit
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Deterministic Business Logic, Calculations & Boundary Conditions*

## 1. Core Financial & Stock Calculation Formulas

### 1.1. Weighted Average Inventory Valuation Rate
$$\text{New Average Rate} = \frac{(\text{Existing Stock} \times \text{Existing Rate}) + (\text{Inward Qty} \times \text{Inward Unit Rate})}{\text{Existing Stock} + \text{Inward Qty}}$$

### 1.2. Reorder & Replenishment Trigger
$$\text{Shortfall} = \max(0, \text{Reorder Level} - \text{Current Available Stock})$$
When $\text{Current Available Stock} \le \text{Reorder Level}$, the system automatically flags the item in the Executive Dashboard and MRP replenishment engine.

### 1.3. Workshop Invoice Tax & Line Item Calculations
$$\text{Taxable Amount} = \text{Item Qty} \times \text{Unit Price} - \text{Line Discount}$$
$$\text{CGST} = \text{Taxable Amount} \times \frac{\text{GST Rate}}{2}$$
$$\text{SGST} = \text{Taxable Amount} \times \frac{\text{GST Rate}}{2}$$
$$\text{Total Invoice Amount} = \sum \text{Taxable Amount} + \sum \text{CGST} + \sum \text{SGST} - \text{Overall Invoice Discount}$$

---

## 2. Inviolable Governance Rules
1. **Negative Stock Prohibition:** Stock balances cannot be deducted below zero unless explicitly overridden with emergency managerial authorization.
2. **Single-Store Transfer Isolation:** An inter-store transfer cannot have identical Source Store and Destination Store within the same facility.
3. **Deactivated Facility Isolation:** Inactive plants (`is_active = false`) are immediately excluded from all active transactions, stock valuations, and reporting views.
4. **Job Card Status Immutability:** Once a Job Card reaches `DELIVERED` or `INVOICED`, labor and spare part lines become strictly read-only.
