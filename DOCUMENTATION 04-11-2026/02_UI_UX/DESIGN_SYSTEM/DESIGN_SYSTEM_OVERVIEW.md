# UI/UX Design System Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Curated Industrial Dark & Crisp Executive Light Multi-Theme Specification*

## 1. Design System Philosophy & Architecture

The StockIQ Design System is an enterprise-grade, high-density industrial control system interface designed for high-frequency keyboard operations, complex multi-step data entry, and multi-tier visualization.

- **Theme Dual-Mode:** Native Dual-Mode supporting **Industrial Dark** (`[data-theme="dark"]`) and **Crisp Executive Light** (`[data-theme="light"]`), plus system preference auto-detection (`[data-theme="system"]`).
- **Core Font System:** **Inter** (Primary Sans-Serif interface font) + **JetBrains Mono** (Monospace tabular financial and identifier font).
- **Zero Third-Party Dependency:** Built purely with CSS Custom Properties, GPU-accelerated backdrop filters (`backdrop-filter: blur(12px)`), CSS Grid, and custom SVG iconography.

```mermaid
graph TD
    A[CSS Custom Properties / Design Tokens: css/variables.css] --> B[css/layout.css: App Shell, Sidebar, Navigation]
    A --> C[css/components.css: Buttons, Forms, Tables, Modals, Cards]
    A --> D[css/warehouse.css: 2D Interactive Storage Bins]
    B --> E[SPA Client Views: HTML5 + JavaScript Modules]
    C --> E
    D --> E
```

---

## 2. Global Design Token Index

| Token Group | Primary CSS Variables | Purpose |
| :--- | :--- | :--- |
| **Theme Backgrounds** | `--bg-app`, `--bg-sidebar`, `--bg-header`, `--bg-card`, `--bg-surface`, `--bg-input`, `--bg-modal` | Dual-mode layer elevation and surface containment |
| **Brand Primaries** | `--primary-50` to `--primary-700`, `--primary-glow` | Interactive focus states, accent buttons, brand highlights |
| **Functional Status** | `--color-success`, `--color-warning`, `--color-danger`, `--color-info`, `--color-purple` | Status badges, threshold warnings, audit indicators |
| **Typography Sizing** | `--fs-xs` (11px) to `--fs-3xl` (24px) + Semantic scale | Consistent hierarchical reading order |
| **Standard Heights** | `--ctrl-height` (34px), `--btn-height` (32px), `--table-th-height` (38px), `--table-td-height` (42px) | Touch and mouse target alignment |
| **Border Radii** | `--radius-xs` (4px), `--radius-sm` (8px), `--radius-md` (12px), `--radius-lg` (18px), `--radius-full` | Surface corner curvature |
| **Elevation Shadows** | `--shadow-sm`, `--shadow-md`, `--shadow-lg`, `--shadow-xl`, `--shadow-glow` | Depth perception and modal separation |
