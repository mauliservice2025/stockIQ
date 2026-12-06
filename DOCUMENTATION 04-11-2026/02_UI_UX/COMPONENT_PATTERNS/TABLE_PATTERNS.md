# Data Table & Grid Patterns
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Tabular Data Specifications, Sorting & Pagination*

## 1. Table Architecture (`.data-table`)

```html
<div class="table-responsive">
  <table class="data-table">
    <thead>
      <tr>
        <th class="cell-checkbox"><input type="checkbox"></th>
        <th class="sortable" onclick="sortTable('code')">Item Code & Desc</th>
        <th>Category</th>
        <th class="text-right">Available Qty</th>
        <th>Status</th>
        <th class="text-center">Actions</th>
      </tr>
    </thead>
    <tbody>
      <!-- Iterated Rows -->
    </tbody>
  </table>
</div>
```

## 2. Standard Cell Classes
- `.cell-mono`: JetBrains Mono font, optimized for Item SKUs, Serial numbers, and GSTINs.
- `.cell-strong`: Semi-bold text for primary identifiers.
- `.cell-num`: Right-aligned numeric data with monospace lining figures.
- `.text-right`: Right-aligned column for monetary and quantity values.
- `.text-center`: Centered alignment for status pills and action buttons.
