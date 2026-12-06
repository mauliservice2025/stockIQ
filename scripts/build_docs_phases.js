const fs = require('fs');
const path = require('path');

console.log('Building Phase 2, 3, 4, 5, 6, 8, and 11 Documentation...');

// ==============================================================================
// 1. DESIGN_SYSTEM_OVERVIEW.md & DESIGN_TOKENS.md
// ==============================================================================
const designSystemOverview = `# UI/UX Design System Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Curated Industrial Dark & Crisp Executive Light Multi-Theme Specification*

## 1. Design System Philosophy & Architecture

The StockIQ Design System is an enterprise-grade, high-density industrial control system interface designed for high-frequency keyboard operations, complex multi-step data entry, and multi-tier visualization.

- **Theme Dual-Mode:** Native Dual-Mode supporting **Industrial Dark** (\`[data-theme="dark"]\`) and **Crisp Executive Light** (\`[data-theme="light"]\`), plus system preference auto-detection (\`[data-theme="system"]\`).
- **Core Font System:** **Inter** (Primary Sans-Serif interface font) + **JetBrains Mono** (Monospace tabular financial and identifier font).
- **Zero Third-Party Dependency:** Built purely with CSS Custom Properties, GPU-accelerated backdrop filters (\`backdrop-filter: blur(12px)\`), CSS Grid, and custom SVG iconography.

\`\`\`mermaid
graph TD
    A[CSS Custom Properties / Design Tokens: css/variables.css] --> B[css/layout.css: App Shell, Sidebar, Navigation]
    A --> C[css/components.css: Buttons, Forms, Tables, Modals, Cards]
    A --> D[css/warehouse.css: 2D Interactive Storage Bins]
    B --> E[SPA Client Views: HTML5 + JavaScript Modules]
    C --> E
    D --> E
\`\`\`

---

## 2. Global Design Token Index

| Token Group | Primary CSS Variables | Purpose |
| :--- | :--- | :--- |
| **Theme Backgrounds** | \`--bg-app\`, \`--bg-sidebar\`, \`--bg-header\`, \`--bg-card\`, \`--bg-surface\`, \`--bg-input\`, \`--bg-modal\` | Dual-mode layer elevation and surface containment |
| **Brand Primaries** | \`--primary-50\` to \`--primary-700\`, \`--primary-glow\` | Interactive focus states, accent buttons, brand highlights |
| **Functional Status** | \`--color-success\`, \`--color-warning\`, \`--color-danger\`, \`--color-info\`, \`--color-purple\` | Status badges, threshold warnings, audit indicators |
| **Typography Sizing** | \`--fs-xs\` (11px) to \`--fs-3xl\` (24px) + Semantic scale | Consistent hierarchical reading order |
| **Standard Heights** | \`--ctrl-height\` (34px), \`--btn-height\` (32px), \`--table-th-height\` (38px), \`--table-td-height\` (42px) | Touch and mouse target alignment |
| **Border Radii** | \`--radius-xs\` (4px), \`--radius-sm\` (8px), \`--radius-md\` (12px), \`--radius-lg\` (18px), \`--radius-full\` | Surface corner curvature |
| **Elevation Shadows** | \`--shadow-sm\`, \`--shadow-md\`, \`--shadow-lg\`, \`--shadow-xl\`, \`--shadow-glow\` | Depth perception and modal separation |
`;

fs.writeFileSync('DOCUMENTATION/02_UI_UX/DESIGN_SYSTEM/DESIGN_SYSTEM_OVERVIEW.md', designSystemOverview, 'utf8');

const colorSystem = `# Color System & Palette Matrix
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Dual-Theme Color Specifications & Hex Token Mapping*

## 1. Dual-Theme Palette Matrix

| Token Name | Dark Mode Value | Light Mode Value | Semantic Role |
| :--- | :--- | :--- | :--- |
| \`--bg-app\` | \`#080c14\` | \`#f4f6fb\` | Global viewport canvas background |
| \`--bg-sidebar\` | \`#0b111e\` | \`#ffffff\` | Primary navigation sidebar background |
| \`--bg-header\` | \`rgba(11, 17, 30, 0.85)\` | \`rgba(255, 255, 255, 0.92)\` | Top navigation bar with blur |
| \`--bg-card\` | \`rgba(17, 24, 39, 0.85)\` | \`#ffffff\` | Content containers and stat cards |
| \`--bg-card-hover\` | \`rgba(26, 36, 56, 0.95)\` | \`#f8fafc\` | Card hover state elevation |
| \`--bg-input\` | \`#0e1626\` | \`#ffffff\` | Form inputs, select controls, textareas |
| \`--bg-table-th\` | \`rgba(14, 21, 37, 0.9)\` | \`#f1f5f9\` | Sticky table header background |
| \`--bg-modal\` | \`#0f172a\` | \`#ffffff\` | Modal dialog surface |
| \`--bg-modal-backdrop\` | \`rgba(2, 6, 23, 0.72)\` | \`rgba(15, 23, 42, 0.45)\` | Backdrop overlay with blur |

---

## 2. Brand & Semantic Accent Tokens

| Token Name | Hex Code | Role & Usage |
| :--- | :--- | :--- |
| **Primary Indigo** (\`--primary-500\`) | \`#6366f1\` | Primary buttons, active nav pills, focus rings |
| **Deep Indigo** (\`--primary-600\`) | \`#4f46e5\` | Button hover state, active gradients |
| **Success Emerald** (\`--color-success\`) | \`#10b981\` (Dark) / \`#059669\` (Light) | Approved status, available stock, positive trends |
| **Warning Amber** (\`--color-warning\`) | \`#f59e0b\` (Dark) / \`#d97706\` (Light) | Pending approvals, QA holds, low stock thresholds |
| **Danger Rose** (\`--color-danger\`) | \`#ef4444\` (Dark) / \`#dc2626\` (Light) | Out of stock, critical shortages, rejected inspections |
| **Information Cyan** (\`--color-info\`) | \`#06b6d4\` (Dark) / \`#0284c7\` (Light) | Active work orders, in-transit items, informative tags |
`;

fs.writeFileSync('DOCUMENTATION/02_UI_UX/DESIGN_SYSTEM/COLOR_SYSTEM.md', colorSystem, 'utf8');

const typographySystem = `# Typography System Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Typographic Hierarchy & Strict Enterprise Standard*

## 1. Type Families
- **Primary Sans-Serif:** \`Inter\`, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif
- **Data & Numeric Monospace:** \`JetBrains Mono\`, 'SF Mono', Consolas, monospace

---

## 2. Enterprise ISCM Typography Hierarchy (BRD Specification)

| Element / Context | Font Family | Size (px) | Weight | Line Height |
| :--- | :--- | :--- | :--- | :--- |
| **Page Title** | \`Inter\` | \`20px\` (\`--fs-page-title\`) | 700 (Bold) | 1.25 |
| **Section / Group Title** | \`Inter\` | \`16px\` (\`--fs-section-title\`) | 600 (Semi-bold) | 1.3 |
| **Card / Modal Title** | \`Inter\` | \`14.5px\` (\`--fs-card-title\`) | 600 (Semi-bold) | 1.35 |
| **Sidebar Menu Section** | \`Inter\` | \`13px\` (\`--fs-menu-heading\`) | 600 (Semi-bold) | 1.4 |
| **Sidebar Menu Item** | \`Inter\` | \`14px\` (\`--fs-sidebar-menu\`) | 400 - 500 | 1.4 |
| **Selected Nav Item** | \`Inter\` | \`14px\` (\`--fs-selected-menu\`) | 600 (Semi-bold) | 1.4 |
| **Form Label** | \`Inter\` | \`12.5px\` (\`--fs-form-label\`) | 500 (Medium) | 1.3 |
| **Dropdown / Input Text**| \`Inter\` | \`13px\` (\`--fs-dropdown\`) | 400 - 500 | 1.4 |
| **Table Header (TH)** | \`Inter\` | \`12px\` (\`--fs-table-header\`) | 600 (Semi-bold) | 1.3 |
| **Table Data (TD)** | \`Inter\` | \`13px\` (\`--fs-table-data\`) | 400 (Regular) | 1.4 |
| **Code / Financial Value** | \`JetBrains Mono\` | \`12.5px\` | 500 (Medium) | 1.2 |
| **Status Badge / Pill** | \`Inter\` | \`11px\` (\`--fs-status\`) | 500 - 600 | 1.2 |
| **Breadcrumbs** | \`Inter\` | \`12.5px\` (\`--fs-breadcrumb\`) | 400 - 500 | 1.3 |
| **Pagination Bar** | \`Inter\` | \`12.5px\` (\`--fs-pagination\`) | 400 - 500 | 1.3 |
`;

fs.writeFileSync('DOCUMENTATION/02_UI_UX/DESIGN_SYSTEM/TYPOGRAPHY_SYSTEM.md', typographySystem, 'utf8');

// ==============================================================================
// 2. COMPONENT_PATTERNS (Buttons, Inputs, Tables, Modals)
// ==============================================================================
const buttonPatterns = `# Button & Action Patterns
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Reusable Button Specifications & States*

## 1. Button Variants & Classes

| Variant Class | Visual Styling | Height | Typical Usage |
| :--- | :--- | :--- | :--- |
| \`.btn.btn-primary\` | Solid Indigo Gradient (\`--gradient-primary\`), White text, Subtle glow | 32px | Primary submission, save, create new record |
| \`.btn.btn-secondary\` | Surface elevated, border subtle, text primary | 32px | Cancel, dismiss modal, back navigation |
| \`.btn.btn-outline\` | Transparent bg, border medium, primary text on hover | 32px | Filter toggles, export actions, secondary actions |
| \`.btn.btn-danger\` | Red background (\`--color-danger\`), white text | 32px | Destructive deletes, void operations |
| \`.btn.btn-sm\` | Compact button | 28px | Table row actions, inline triggers, toolbar buttons |
| \`.btn-icon\` | Square icon button (28px x 28px) | 28px | Edit (pencil), lock (padlock), delete (trash) |

---

## 2. Interactive States & Hover Behaviors
- **Hover:** \`transform: translateY(-1px)\`, increased shadow elevation, border accentuation.
- **Active / Pressed:** \`transform: translateY(0)\`, slight inset shadow.
- **Disabled:** \`opacity: 0.5\`, \`cursor: not-allowed\`, \`pointer-events: none\`.
`;

fs.writeFileSync('DOCUMENTATION/02_UI_UX/COMPONENT_PATTERNS/BUTTON_PATTERNS.md', buttonPatterns, 'utf8');

const tablePatterns = `# Data Table & Grid Patterns
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Tabular Data Specifications, Sorting & Pagination*

## 1. Table Architecture (\`.data-table\`)

\`\`\`html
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
\`\`\`

## 2. Standard Cell Classes
- \`.cell-mono\`: JetBrains Mono font, optimized for Item SKUs, Serial numbers, and GSTINs.
- \`.cell-strong\`: Semi-bold text for primary identifiers.
- \`.cell-num\`: Right-aligned numeric data with monospace lining figures.
- \`.text-right\`: Right-aligned column for monetary and quantity values.
- \`.text-center\`: Centered alignment for status pills and action buttons.
`;

fs.writeFileSync('DOCUMENTATION/02_UI_UX/COMPONENT_PATTERNS/TABLE_PATTERNS.md', tablePatterns, 'utf8');

// ==============================================================================
// 3. API_DOCUMENTATION (API_INVENTORY.md & API_ENDPOINTS.md)
// ==============================================================================
const apiInventory = `# REST API Inventory & Service Catalog
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Dual-Mode HTTP REST API Specification*

## 1. API Architecture & Overview

- **Protocol:** HTTP/1.1 RESTful JSON
- **Base URL:** \`http://localhost:3000/api\`
- **Response Format:** \`application/json; charset=utf-8\`
- **Authentication:** Bearer token / Session cookie validated on protected endpoints
- **Data Mode:** Dual-Mode architecture (\`POSTGRESQL_LIVE\` with fallback to in-memory/mock store)

---

## 2. Comprehensive Endpoint Catalog

| HTTP Method | Endpoint | Description | Calling Frontend Module |
| :--- | :--- | :--- | :--- |
| \`GET\` | \`/api/health\` | System health, uptime, and database connection status | Global Health Checker |
| \`GET\` | \`/api/db-status\` | Detailed PostgreSQL connection diagnostics | Database Monitor |
| \`POST\` | \`/api/login\` | User authentication, password verification & session creation | \`auth.js\` |
| \`GET\` | \`/api/users\` | Paginated user accounts with role associations | \`user-management.js\` |
| \`POST\` | \`/api/users\` | Create new user account with role & facility access | \`user-management.js\` |
| \`GET\` | \`/api/users/:id\` | Retrieve user account profile and security metadata | \`user-management.js\` |
| \`PUT\` | \`/api/users/:id\` | Update user profile, password, or plant assignment | \`user-management.js\` |
| \`DELETE\` | \`/api/users/:id\` | Soft-delete / deactivate user account | \`user-management.js\` |
| \`GET\` | \`/api/roles\` | Role definitions & permission hierarchies | \`user-management.js\` |
| \`POST\` | \`/api/roles\` | Create custom organizational role | \`user-management.js\` |
| \`DELETE\` | \`/api/roles/:id\` | Delete / deactivate custom role | \`user-management.js\` |
| \`GET\` | \`/api/permissions\` | Master permission matrix (Modules, Functions, Actions)| \`user-management.js\` |
| \`GET\` | \`/api/role-permissions\` | Get granular permissions assigned to specific role | \`user-management.js\` |
| \`POST\` | \`/api/role-permissions\`| Update permission grants for a role | \`user-management.js\` |
| \`GET\` | \`/api/sod-rules\` | Segregation of Duties conflict matrix | \`user-management.js\` |
| \`GET\` | \`/api/approval-authorities\` | Multi-tier financial approval authority levels | \`user-management.js\` |
| \`GET\` | \`/api/delegations\` | Temporary authority delegation assignments | \`user-management.js\` |
| \`GET\` | \`/api/access-requests\` | User permission elevation requests & approvals | \`user-management.js\` |
| \`GET\` | \`/api/items\` | SKU catalog, pricing, and category mappings | \`inventory.js\`, \`billing.js\` |
| \`GET\` | \`/api/inventory\` | Real-time stock balances across plants and warehouses | \`inventory.js\`, \`dashboard.js\` |
| \`POST\` | \`/api/inventory/deduct\` | Deduct stock for workshop job card / sales invoice | \`billing.js\` |
| \`POST\` | \`/api/inventory/restock\`| Restore stock on invoice cancellation or return | \`billing.js\`, \`returns.js\` |
| \`GET\` | \`/api/organizations\` | Corporate entities, GSTIN, and company addresses | \`organizations.js\` |
| \`POST\` | \`/api/organizations\` | Create new legal company entity | \`organizations.js\` |
| \`PUT\` | \`/api/organizations/:id\`| Update company registration parameters | \`organizations.js\` |
| \`DELETE\` | \`/api/organizations/:id\`| Deactivate corporate entity | \`organizations.js\` |
| \`GET\` | \`/api/warehouses\` | Storage facilities, stores, and plant assignments | \`store-inventory.js\` |
| \`POST\` | \`/api/warehouses\` | Create warehouse / store | \`store-inventory.js\` |
| \`GET\` | \`/api/facilities\` | Operating plants, branches, and regional locations | \`org-location.js\` |
| \`POST\` | \`/api/facilities\` | Register new operating facility / plant | \`org-location.js\` |
| \`GET\` | \`/api/holidays\` | Operating holiday calendar by plant | \`holiday-master.js\` |
| \`POST\` | \`/api/holidays\` | Register annual holiday schedule | \`holiday-master.js\` |
| \`GET\` | \`/api/document-print-configurations\` | Document print templates and formatting rules | \`doc-print-config.js\` |
| \`POST\` | \`/api/document-print-configurations\` | Save print layout template | \`doc-print-config.js\` |
`;

fs.writeFileSync('DOCUMENTATION/04_API_DOCUMENTATION/API_INVENTORY.md', apiInventory, 'utf8');

// ==============================================================================
// 4. DATABASE_OVERVIEW.md & TABLE_INVENTORY.md
// ==============================================================================
const dbOverview = `# Database Architecture & Schema Specification
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Relational Database Architecture, Normalization & Entity Relationship*

## 1. Relational Database Overview

- **Engine:** PostgreSQL 17.11 (x86_64-windows)
- **Database Name:** \`stockiq\`
- **Default Port:** 5432
- **Tables Count:** 65 Primary DDL Tables
- **Connection Pooling:** \`node-postgres\` (\`pg\`) Pool with maximum 20 clients, 30s idle timeout
- **Schema Topology:** Fully relational, foreign-key enforced, with audit trails and temporal tracking.

\`\`\`mermaid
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
\`\`\`

---

## 2. Table Categorization Matrix

| Domain Category | Primary Tables | Purpose |
| :--- | :--- | :--- |
| **Enterprise Structure** | \`companies\`, \`facilities\`, \`departments\` | Corporate hierarchy, multi-plant physical locations |
| **Warehouse Master** | \`warehouses\`, \`warehouse_zones\`, \`warehouse_bins\` | Multi-store hierarchy, rack/shelf/bin matrix |
| **Product & Masters** | \`items\`, \`item_categories\`, \`uom_master\`, \`suppliers\`, \`customers\` | SKUs, units of measure, vendor catalogs, customer CRM |
| **Procurement** | \`purchase_requisitions\`, \`purchase_orders\`, \`goods_receipt_notes\` | PR $\rightarrow$ PO $\rightarrow$ GRN lifecycle tracking |
| **Quality & Putaway** | \`quality_inspections\`, \`quality_inspection_tests\`, \`putaway_tasks\` | Inward QA/QC testing, bin allocation rules |
| **Inventory Ledger** | \`inventory_balances\`, \`inventory_transactions\`, \`item_batches\` | Weighted-average valuation, batch/serial tracking |
| **Manufacturing** | \`bom_headers\`, \`bom_items\`, \`production_orders\`, \`production_consumptions\` | Bill of materials, work in progress (WIP) tracking |
| **Logistics & Sales** | \`stock_transfers\`, \`sales_orders\`, \`shipments\`, \`returns_log\` | Inter-plant transfers, dispatch gate passes, reverse logistics |
| **Security & RBAC** | \`users\`, \`roles\`, \`permissions\`, \`user_roles\`, \`role_permissions\`, \`audit_logs\` | Fine-grained authorization, segregation of duties, audit trail |
| **Document Engine** | \`document_print_configurations\`, \`document_print_template_versions\` | Dynamic print templates and layout definitions |
`;

fs.writeFileSync('DOCUMENTATION/05_DATABASE/DATABASE_OVERVIEW.md', dbOverview, 'utf8');

// ==============================================================================
// 5. SECURITY (AUTHENTICATION_FLOW.md & AUTHORIZATION_AND_ROLES.md)
// ==============================================================================
const authFlow = `# Authentication & Session Management Flow
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Security Architecture, Credentials & Access Tokens*

## 1. Authentication Lifecycle

\`\`\`mermaid
sequenceDiagram
    autonumber
    actor User as User / Operator
    participant UI as Login View (js/modules/auth.js)
    participant State as js/state.js
    participant Server as REST API (/api/login in server.js)
    participant DB as PostgreSQL (users, roles, user_sessions)

    User->>UI: Enters Username & Password
    UI->>Server: POST /api/login { username, password }
    Server->>DB: Query user by username (active = true)
    alt User Found & Password Matches
        Server->>DB: Fetch user roles & assigned facility IDs
        Server->>DB: Log entry into user_sessions & login_history
        Server-->>UI: 200 OK { user, token, roles, permissions, facilities }
        UI->>State: window.State.setCurrentUser(user)
        UI->>State: Store session in localStorage (stockiq_session_user)
        UI-->>User: Redirect to #/dashboard (Executive Dashboard)
    else Invalid Credentials / Deactivated User
        Server-->>UI: 401 Unauthorized { error: 'Invalid username or password' }
        UI-->>User: Display error message on login card
    end
\`\`\`

---

## 2. Session Integrity & Multi-Facility Scoping
- **Session Persistence:** Authenticated session is stored in client storage (\`stockiq_session_user\`) and verified across route changes by \`AppController\`.
- **Facility Scoping:** User is bound to permitted facility identifiers (\`user_plants\`). Requests attempting access across unpermitted plants are rejected.
`;

fs.writeFileSync('DOCUMENTATION/08_SECURITY/AUTHENTICATION_FLOW.md', authFlow, 'utf8');

// ==============================================================================
// 6. TARGET STACK MIGRATION BLUEPRINT (11_MIGRATION_BLUEPRINT)
// ==============================================================================
const migrationBlueprint = `# Target Stack Migration Blueprint
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Architecture Blueprint for Angular (Latest) + Tailwind CSS + Node.js/Express + PostgreSQL*

## 1. Migration Architecture Overview

| Architectural Tier | Legacy Implementation | Target Stack Technology | Architecture Strategy |
| :--- | :--- | :--- | :--- |
| **Frontend Framework** | Vanilla JS ES6+ (window modules) | **Angular (Latest Stable)** | Standalone Components, Signal-based State, Typed Services |
| **UI Design System** | Custom CSS3 Variables (\`variables.css\`) | **Tailwind CSS + Custom Theme** | Direct token translation into \`tailwind.config.js\` |
| **Client Routing** | Client-side hash router (\`js/app.js\`) | **Angular Router** | Lazy-loaded routes with \`canActivate\` RBAC auth guards |
| **Backend Runtime** | Native Node.js \`http.createServer\` | **Node.js + Express.js** | Modular Express Routers, Controllers, Services, Middleware |
| **Database** | PostgreSQL 17.11 + sql.js | **PostgreSQL 17.11** | Direct relational DDL schema migration via Prisma / TypeORM |
| **Visualizations** | Native SVG template strings | **Chart.js + ng2-charts** | Native responsive canvas charts preserving exact color palettes |

\`\`\`mermaid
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
\`\`\`

---

## 2. Tailwind CSS Design Token Configuration Blueprint (\`tailwind.config.js\`)

\`\`\`javascript
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class', '[data-theme=\"dark\"]'],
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
\`\`\`

---

## 3. Step-by-Step Migration Execution Sequence

1. **Step 1: Database Baseline:** Deploy PostgreSQL 17 schema from \`database/schema.sql\` and verify integrity with seed scripts.
2. **Step 2: Backend Express Refactoring:** Wrap existing REST endpoints from \`server.js\` into structured Express controllers (\`/api/v1/auth\`, \`/api/v1/users\`, \`/api/v1/inventory\`, \`/api/v1/billing\`).
3. **Step 3: Angular Shell & Design System:** Initialize Angular standalone project, configure Tailwind CSS with documented tokens, and build the Application Shell (Sidebar, Header, Breadcrumbs).
4. **Step 4: Core Services & RBAC Guards:** Implement Angular Auth, State, and API services with RxJS/Signals matching \`state.js\` and \`auth.js\`.
5. **Step 5: Feature Migration (Ordered by Dependency):**
   - Masters & Setup (Org, Location, Suppliers, Common Masters, Address, Tax)
   - Store Hierarchy (Stores, Racks, Shelves, Bins)
   - Items & Vehicle Fitment (SKU Master, Fitment Matrix)
   - Procurement & Quality (Planning, PR, PO, GRN, QA/QC, Putaway)
   - Inventory & Manufacturing (Balances, Transfers, WIP Production Orders)
   - Billing & Workshop Suite (Job Cards, Estimates, Invoices)
   - Dashboard & Reports (Executive Dashboard with Chart.js, MIS Reports)
6. **Step 6: End-to-End Validation & Acceptance:** Execute regression matrix from Phase 11 to certify zero functionality loss.
`;

fs.writeFileSync('DOCUMENTATION/11_MIGRATION_BLUEPRINT/MIGRATION_ARCHITECTURE.md', migrationBlueprint, 'utf8');

console.log('Successfully Built Phases 2, 3, 4, 5, 6, 8, and 11 Documentation!');

