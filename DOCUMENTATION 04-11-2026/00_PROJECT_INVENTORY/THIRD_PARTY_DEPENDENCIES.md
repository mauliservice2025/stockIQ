# Third-Party Dependencies & Libraries
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*External Packages, Bundled Libraries & Licensing*

## 1. Backend Runtime Dependencies (npm)

| Package | Version | Purpose | Target Angular / Node Replacement |
| :--- | :--- | :--- | :--- |
| `dotenv` | `^16.4.5` | Loads `.env` variables into `process.env` | Retain in Node.js / Express backend |
| `pg` (node-postgres) | `^8.12.0` | PostgreSQL client with connection pooling | Retain in Node.js / Express backend (or TypeORM / Prisma) |
| `sql.js` | `^1.14.2` | SQLite compiled to WebAssembly for standalone DB export | Optional development utility |

---

## 2. Frontend Bundled Libraries

| Library | Distribution File | Size | Purpose | Target Angular Replacement |
| :--- | :--- | :--- | :--- | :--- |
| **html2pdf.js** | `js/html2pdf.bundle.min.js` | 905 KB | Client-side HTML to PDF document generation (invoices, job cards, PO prints) | Angular PDF generator (e.g. `jspdf` + `html2canvas`) or server-side Puppeteer |

---

## 3. Native & Zero-Dependency Implementations

The existing codebase was intentionally constructed with minimal third-party dependencies:
- **Zero UI Framework Dependency:** No React, Vue, or Angular is present in the legacy version; pure Vanilla JS ES6+ modules with template literal rendering.
- **Zero External CSS Framework:** No Bootstrap, Tailwind, or Material UI in the legacy version; pure custom CSS3 variables and Flexbox/Grid.
- **Native SVG Visualizations:** Custom pure SVG components for Donut Charts and Bar Flow Charts without Chart.js or D3.js.
- **Native HTTP Dispatcher:** Backend uses Node.js `http.createServer` without Express.
