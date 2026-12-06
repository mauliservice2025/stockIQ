# Unused or Unreferenced Files Audit
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Dead Code, Unreferenced Assets & Diagnostic Files*

## 1. Audit Summary

Every file in the repository was analyzed for active references in `index.html`, `server.js`, `package.json`, and across the module dependency graph.

| Category | File Path | Status | Recommendation for Migration |
| :--- | :--- | :--- | :--- |
| **Diagnostic Test Scripts** | `scratch/*.js` (550+ files) | Non-production artifacts | Exclude from production Angular/Node build; retain as automated test specifications |
| **Verification Scripts** | `scripts/*.js` (12 files) | Internal verification | Exclude from frontend; migrate database scripts to npm lifecycle scripts |
| **Documentation Word File** | `Technology details.docx` | Binary documentation | Migrate content into markdown documentation files |
| **Historical Screenshots** | `*.png` in root directory (8 files) | Visual evidence artifacts | Relocate to `DOCUMENTATION/02_UI_UX/assets/` for design system verification |
| **Minimal Stub Module** | `js/modules/traceability.js` (12 lines) | Stub / placeholder | Fully implement batch/serial genealogical tree in target Angular application |

---

## 2. Unreachable Routes or Dead Endpoints
- All 45+ hash routes declared in `js/app.js` map directly to active exported modules in `js/modules/`.
- No orphan modules were discovered.
