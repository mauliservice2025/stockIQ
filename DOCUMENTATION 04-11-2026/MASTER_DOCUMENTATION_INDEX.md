# Master Documentation Index & Migration Blueprint
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Single Source of Truth (SSOT) for System Reverse Engineering & Angular + Node/Express Migration*

---

## Complete Documentation Directory Navigation

### [00. Project Inventory](00_PROJECT_INVENTORY/)
- [Project Directory Structure](00_PROJECT_INVENTORY/PROJECT_DIRECTORY_STRUCTURE.md)
- [Complete File Inventory](00_PROJECT_INVENTORY/COMPLETE_FILE_INVENTORY.md)
- [File Classification Taxonomy](00_PROJECT_INVENTORY/FILE_CLASSIFICATION.md)
- [System Entry Points & Bootstrapping](00_PROJECT_INVENTORY/ENTRY_POINTS.md)
- [Configuration Inventory](00_PROJECT_INVENTORY/CONFIGURATION_INVENTORY.md)
- [Third-Party Dependencies](00_PROJECT_INVENTORY/THIRD_PARTY_DEPENDENCIES.md)
- [Unused or Unreferenced Files Audit](00_PROJECT_INVENTORY/UNUSED_OR_UNREFERENCED_FILES.md)
- [Unknown or Unclassified Files](00_PROJECT_INVENTORY/UNKNOWN_OR_UNCLASSIFIED_FILES.md)

### [01. Domain Modules Documentation (40 Modules)](01_MODULES/)
Each module contains 15 standardized technical specifications covering Features, Components, Business Logic, Validations, UI, APIs, DB Dependencies, and Migration Requirements.
- **Overview:** Executive Operations Dashboard (`MOD-01`)
- **Procurement:** Purchase Planning (`MOD-02`), Requisitions (`MOD-03`), Purchase Orders (`MOD-04`), Goods Receipt (`MOD-05`), Supplier Master (`MOD-06`)
- **Quality & Warehousing:** Quality Inspection (`MOD-07`), Putaway (`MOD-08`), Warehouse Visualizer (`MOD-09`)
- **Inventory & Logistics:** Balances (`MOD-10`), Opening Balance (`MOD-11`), Transfers (`MOD-12`), Receive Transfers (`MOD-13`)
- **Manufacturing & Outbound:** Production Orders & BOM (`MOD-14`), Dispatch & Gate Pass (`MOD-15`)
- **Control & Audit:** Reverse Returns (`MOD-16`), Stock Adjustments (`MOD-17`), Reports (`MOD-18`), System Audit Trail (`MOD-19`)
- **Organization Setup:** Org & Facilities (`MOD-20`), Organizations (`MOD-21`), Print Config (`MOD-22`), Financial Calendar (`MOD-23`), Doc Series (`MOD-24`), Holidays (`MOD-25`), Registration Config (`MOD-26`), Address Master (`MOD-27`), Common Master (`MOD-28`), Tax Master (`MOD-29`)
- **Store Setup:** Multi-Store, Rack, Shelf, Bin Hierarchy (`MOD-30`)
- **Billing & Workshop Suite:** Job Cards, Estimates, Invoices (`MOD-31`), Service Master (`MOD-32`), Reminders (`MOD-33`)
- **Item Masters:** Item Dashboard (`MOD-34`), Vehicle Fitment & Item Setup (`MOD-35`)
- **Administration & Security:** User Management & RBAC (`MOD-36`), Auth Controller (`MOD-37`), MIS Reports (`MOD-38`), Navigation Bar (`MOD-39`), Traceability (`MOD-40`)

### [02. UI/UX Design System Reverse Engineering](02_UI_UX/)
- **Design System:** Design Tokens, Colors, Typography, Spacing, Shadows, Border Radii, Icons
- **Component Patterns:** Buttons, Inputs, Selects, Modals, Drawers, Cards, Tables, Badges, Tabs
- **Layout Patterns:** Application Shell, Sidebar, Sticky Page Headers, Responsive Breakpoints
- **Data Display & Interaction Patterns:** Data Tables, Sorting, Filters, Action Menus, Toast Notifications
- **UI Consistency Audit:** Standardization Recommendations & Component Variance Analysis

### [03. Functional Flows & Workflows](03_FUNCTIONAL_FLOWS/)
- Application Execution Flow, User Journeys, End-to-End Business Lifecycles, and Data Transformation Pipelines

### [04. REST API Documentation](04_API_DOCUMENTATION/)
- Dual-Mode API Contracts, Request/Response Payloads, Authentication & Authorization Headers, HTTP Status Codes

### [05. Database Architecture & Schema](05_DATABASE/)
- 70+ Relational PostgreSQL Tables, Foreign Key Graph, Indexes, Constraints, DDL Mapping, and Data Flow

### [06. Validations & Business Rules](06_VALIDATION_AND_BUSINESS_RULES/)
- Form Validations, Calculation Engines (Tax, Discount, Stock Deduction, Valuation), and Cross-Field Rules

### [07. Reporting & Data Visualizations](07_REPORTING_AND_CHARTS/)
- Native SVG Chart Specifications, KPI Calculations, Chart.js Migration Blueprint

### [08. Security & RBAC](08_SECURITY/)
- Granular Role-Based Access Control Matrix, Permission Enforcement, Password Security & Session Handling

### [09. Dependency & Inter-Module Mapping](09_DEPENDENCY_MAPPING/)
- Global Dependency Graph, Shared Functions, Cross-Module Data Pipelines, and Impact Matrices

### [10. QA & Testing Matrix](10_QA_AND_TESTING/)
- Comprehensive Test Cases, Acceptance Criteria, Boundary Conditions, and Regression Scenarios

### [11. Target Stack Migration Blueprint](11_MIGRATION_BLUEPRINT/)
- Angular Standalone Component Architecture, Tailwind CSS Mapping, Node.js/Express Controllers, PostgreSQL Blueprints

### [12. Traceability & Completeness Audit](12_AUDIT_AND_COMPLETENESS/)
- Source-to-Document Traceability Matrix & Zero-Functionality-Loss Certification

### [13. Progress Tracking & Session Checkpoints](13_PROGRESS_TRACKING/)
- Persistent progress tables, file analysis trackers, and session resume checkpoints
