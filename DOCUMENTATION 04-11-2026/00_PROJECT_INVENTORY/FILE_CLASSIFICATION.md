# File Classification Taxonomy
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Structural Taxonomy & Architectural Classification*

## 1. Classification by Technology & Architectural Layer

| Architectural Tier | File Types | File Count | Lines of Code | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Presentation Tier (HTML5 SPA)** | `.html` | 1 (index.html) | 1,118 | Single-page application shell, static navigation bar, modal containers, and breadcrumbs |
| **Design System & Styling** | `.css` | 4 files | 6,155 | Custom CSS variables (design tokens), component classes, responsive layouts, and warehouse grids |
| **Client-Side Framework & State** | `.js` | 4 files | 2,821 | Router (`app.js`), Global State & RBAC (`state.js`), Client Pagination (`pagination.js`), PDF generator |
| **Client-Side Domain Modules** | `.js` | 40 files | 80,000+ | High-density business logic implementing all modules from procurement to workshop billing |
| **Data Access & Mock Store** | `.js` | 2 files | 14,084 | In-browser reactive DB engine (`db.js`) and offline master mock data (`mock-data.js`) |
| **Backend REST API Server** | `.js` | 1 (server.js) | 2,305 | Native Node.js HTTP server handling dual-mode REST endpoints and static assets |
| **Database DDL, Seeds & Tooling** | `.sql`, `.db`, `.js` | 8 files | 3,365 | PostgreSQL 17 schema (70+ tables), seed datasets, pool connection manager, and SQLite export |
| **DevOps & Verification Scripts** | `.js` | 12 files | 1,000 | User generators, migration scripts, RBAC validation utilities |
| **Diagnostic & Regression Suites** | `.js` | 550+ files | 45,000+ | Automated Puppeteer and DOM regression test scripts |
| **Visual Validation Assets** | `.png` | 8 files | N/A | UI/UX screen captures validating modal backdrops, dropdowns, and dashboards |
| **Architecture Documentation** | `.docx`, `.md` | 3 files | N/A | High-level technology overview and dashboard functional specifications |

---

## 2. File Criticality Matrix

| Criticality Level | Scope | Criteria | Maintenance Strategy |
| :--- | :--- | :--- | :--- |
| **Tier 1: Core Mission-Critical** | `server.js`, `index.html`, `schema.sql`, `db.js`, `state.js`, `app.js`, `billing.js`, `user-management.js`, `store-inventory.js` | Direct blockers for app execution, business logic, data persistence, and RBAC | 100% feature-parity mandatory during Angular + Node/Express migration |
| **Tier 2: Domain Functional** | Remaining 37 modules in `js/modules/`, `components.css`, `layout.css`, `variables.css` | Feature-specific business workflows, masters, and styling | Direct 1:1 translation to Angular components and services |
| **Tier 3: Auxiliary & Tooling** | `scripts/`, `database/export-sqlite.js`, `database/init-db.js` | Build utilities, database seeding, test data generators | Migrate to Angular/Node CLI scripts and PostgreSQL migrations |
| **Tier 4: Diagnostic Artifacts** | `scratch/` files | Historical test scripts and assertions | Use as validation oracle to build Angular unit and integration test suites |
