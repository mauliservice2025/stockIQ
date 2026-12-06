# Charts, Reporting & Data Visualizations
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Visual Analytics Catalog & Chart.js Migration Blueprint*

## 1. Existing SVG Visualization Inventory

| Chart Name | Type | Source Module | Visual Target in Target Stack |
| :--- | :--- | :--- | :--- |
| **Inventory Valuation by Category** | Multi-Segment Donut Chart | `dashboard.js` | **Chart.js Doughnut Chart** (Cutout: 70%, Legend: Right) |
| **Weekly Material Flow Trend** | Comparative Dual-Bar Chart | `dashboard.js` | **Chart.js Grouped Bar Chart** (Inward vs Production) |
| **Vehicle Compatibility Fitment Telemetry**| Radial Gauge & Fitment Matrix | `item-dashboard.js` | **Chart.js Polar Area / Bar Chart** |
| **Monthly Workshop Revenue & Inflow** | Time Series Line Chart | `mis-reports.js` | **Chart.js Smooth Line Chart** (Tension: 0.35) |

---

## 2. Chart.js Implementation Configuration for Valuation Donut

```javascript
// Target Angular Chart.js Configuration
export const valuationDonutConfig = {
  type: 'doughnut',
  data: {
    labels: ['Raw Alloys & Steels', 'Mechanical & Bearings', 'Finished Actuators & FG', 'Controller Boards'],
    datasets: [{
      data: [42, 28, 18, 12],
      backgroundColor: ['#4f46e5', '#06b6d4', '#10b981', '#f59e0b'],
      borderWidth: 0,
      hoverOffset: 6
    }]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '72%',
    plugins: {
      legend: { position: 'right', labels: { font: { family: 'Inter', size: 12 }, color: '#94a3b8' } }
    }
  }
};
```
