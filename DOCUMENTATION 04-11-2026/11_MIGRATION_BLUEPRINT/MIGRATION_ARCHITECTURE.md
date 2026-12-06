# Target Stack Migration Blueprint
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Architecture Blueprint for Angular (Latest) + Tailwind CSS + Node.js/Express + PostgreSQL*

## 1. Migration Architecture Overview

| Architectural Tier | Legacy Implementation | Target Stack Technology | Architecture Strategy |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | Vanilla JS ES6+ (window modules) | **Angular (Latest Stable)** | Standalone Components, Signal-based State, Typed Services |
| **UI Design System** | Custom CSS3 Variables (`variables.css`) | **Tailwind CSS + Custom Theme** | Direct token translation into `tailwind.config.js` |
| **Client Routing** | Client-side hash router (`js/app.js`) | **Angular Router** | Lazy-loaded routes with `canActivate` RBAC auth guards |
| **Backend Runtime** | Native Node.js `http.createServer` | **Node.js + Express.js** | Modular Express Routers, Controllers, Services, Middleware |
| **Database** | PostgreSQL 17.11 + sql.js | **PostgreSQL 17.11** | Direct relational DDL schema migration via Prisma / TypeORM |
| **Visualizations** | Native SVG template strings | **Chart.js + ng2-charts** | Native responsive canvas charts preserving exact color palettes |

```mermaid
graph TD
    subgraph Target Angular Client
        A[App Component Shell] --> B[Core Services: Auth, State, API]
        B --> C[Feature Modules: Procurement, Inventory, Billing, Masters]
        C --> D[Tailwind CSS Design System + Design Tokens]
        C --> E[Chart.js Visualizations]
    end

    subgraph Target Node/Express Server
        F[Express Application: server.ts] --> G[Middleware: JWT Auth, CORS, RBAC, Validation]
        G --> H[Express Routers: /api/v1/*]
        H --> I[Service Controllers & Business Logic]
        I --> J[ORM / PostgreSQL Query Layer]
    end

    subgraph Database Tier
        K[(PostgreSQL 17.11 Database)]
    end

    Target Angular Client <-->|Typed HTTP REST Requests| Target Node/Express Server
    Target Node/Express Server <-->|Connection Pool| Database Tier
```

---

## 2. Tailwind CSS Design Token Configuration Blueprint (`tailwind.config.js`)

```javascript
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        app: {
          bg: 'var(--bg-app)',
          sidebar: 'var(--bg-sidebar)',
          header: 'var(--bg-header)',
          card: 'var(--bg-card)',
          surface: 'var(--bg-surface)'
        },
        primary: {
          50: '#eef2ff',
          100: '#e0e7ff',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca'
        },
        status: {
          success: '#10b981',
          warning: '#f59e0b',
          danger: '#ef4444',
          info: '#06b6d4'
        }
      },
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace']
      },
      borderRadius: {
        xs: '4px',
        sm: '8px',
        md: '12px',
        lg: '18px',
        xl: '24px'
      }
    }
  },
  plugins: []
};
```

---

## 3. Step-by-Step Migration Execution Sequence

1. **Step 1: Database Baseline:** Deploy PostgreSQL 17 schema from `database/schema.sql` and verify integrity with seed scripts.
2. **Step 2: Backend Express Refactoring:** Wrap existing REST endpoints from `server.js` into structured Express controllers (`/api/v1/auth`, `/api/v1/users`, `/api/v1/inventory`, `/api/v1/billing`).
3. **Step 3: Angular Shell & Design System:** Initialize Angular standalone project, configure Tailwind CSS with documented tokens, and build the Application Shell (Sidebar, Header, Breadcrumbs).
4. **Step 4: Core Services & RBAC Guards:** Implement Angular Auth, State, and API services with RxJS/Signals matching `state.js` and `auth.js`.
5. **Step 5: Feature Migration (Ordered by Dependency):**
   - Masters & Setup (Org, Location, Suppliers, Common Masters, Address, Tax)
   - Store Hierarchy (Stores, Racks, Shelves, Bins)
   - Items & Vehicle Fitment (SKU Master, Fitment Matrix)
   - Procurement & Quality (Planning, PR, PO, GRN, QA/QC, Putaway)
   - Inventory & Manufacturing (Balances, Transfers, WIP Production Orders)
   - Billing & Workshop Suite (Job Cards, Estimates, Invoices)
   - Dashboard & Reports (Executive Dashboard with Chart.js, MIS Reports)
6. **Step 6: End-to-End Validation & Acceptance:** Execute regression matrix from Phase 11 to certify zero functionality loss.
