# Project Directory Structure
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Reverse Engineering Directory Topology*

## 1. High-Level Directory Overview

```
ISCM/
├── .env                              # Production Environment Configuration
├── .env.example                      # Template Environment Configuration
├── index.html                        # Single Page Application (SPA) HTML5 Shell
├── server.js                         # Native Node.js REST API Server & Static Server
├── package.json                      # Node Package Manifest & Scripts
├── package-lock.json                 # Dependency Lockfile
├── README.md                         # Repository Initial Readme
├── Technology details.docx           # Architecture & Technology Stack Specification
├── EXECUTIVE_OPERATIONS_DASHBOARD.md # Functional Specification for Dashboard
├── *.png                             # Visual Validation Screenshots & Evidence
├── css/                              # Core Design System & Layout Stylesheets
│   ├── components.css                # Modular UI Components (Cards, Modals, Forms, Tables)
│   ├── layout.css                    # App Shell, Sidebar, Headers, Multi-Tab Grids
│   ├── variables.css                 # CSS Custom Properties / Design Tokens
│   └── warehouse.css                 # Warehouse Bin Matrix & Storage Layout Styles
├── database/                         # PostgreSQL & SQLite Data Schema & Migration Layer
│   ├── export-sqlite.js              # SQLite Exporter for Portable Viewing (sql.js)
│   ├── init-db.js                    # Database Schema Initializer
│   ├── pg.js                         # PostgreSQL 17 Connection Pool & Query Wrapper
│   ├── schema.sql                    # Comprehensive DDL Schema (70+ Relational Tables)
│   ├── seed.js                       # Node.js Database Seeding Script
│   ├── seed.sql                      # Master SQL Seed Data Script
│   ├── stockiq.db                    # Standalone SQLite Database File
│   └── test-conn.js                  # Database Diagnostic & Connectivity Verification
├── js/                               # Client-Side Application Source Code
│   ├── app.js                        # AppController, Hash Router, Global Action Icons
│   ├── pagination.js                 # Reusable Client-Side Table Pagination Engine
│   ├── state.js                      # Centralized Reactive Global State, RBAC & Modals
│   ├── html2pdf.bundle.min.js        # PDF Document Generation Engine
│   ├── data/                         # Data Access & Mock Store
│   │   ├── db.js                     # In-Browser Reactive Data Engine & LocalStorage Sync
│   │   └── mock-data.js              # Comprehensive Offline Mock Data Store
│   └── modules/                      # Modular Business Domain Logic (40 Domain Modules)
│       ├── adjustments.js            # Physical Stock Counts & Adjustments
│       ├── audit.js                  # Immutable System Audit Trail
│       ├── auth.js                   # Authentication & Session Handlers
│       ├── billing.js                # Workshop, Customer Invoicing, Estimates & Job Cards (26.7k lines)
│       ├── common-lookup-master.js   # Lookups & Enumeration Master
│       ├── common-master.js          # Consolidated Address Masters (Country/State/City/Pin)
│       ├── customer-reminders.js     # Service Reminders & Automated CRM
│       ├── dashboard.js              # Executive Operations Dashboard & KPI Visualizer
│       ├── dispatch.js               # Sales Order Dispatch & Outward Gate Passes
│       ├── doc-print-config.js       # Document Print Template Configuration Engine
│       ├── doc-series-master.js      # Auto-Numbering Series & Document Codes
│       ├── financial-calendar.js     # Fiscal Calendar, Periods & Year-End Closures
│       ├── goods-receipt.js          # Goods Receipt Notes (GRN) Inwarding
│       ├── holiday-master.js         # Facility Holiday Calendars & Working Days
│       ├── inventory.js              # Stock Balances & Real-Time On-Hand Quantities
│       ├── item-dashboard.js         # Item Master Telemetry & Two-Wheeler Vehicle Fitment
│       ├── item-setup-master.js      # SKU Masters, Categories, Brands & Vehicle Compatibility
│       ├── masters.js                # Supplier / Vendor Master Suite
│       ├── mis-reports.js            # Analytical Reports & Export Engine
│       ├── opening-balance.js        # Opening Balance Setup & Bulk Migration
│       ├── org-location.js           # Multi-Company, Facility & Branch Master
│       ├── organizations.js          # Corporate Entity Management
│       ├── pinned-submodules.js      # Dynamic Navigation Quick-Access Bar
│       ├── production.js             # Manufacturing Work Orders & Bill of Materials (BOM)
│       ├── purchase-orders.js        # Vendor Purchase Orders (PO)
│       ├── purchase-planning.js      # Material Requirements Planning (MRP) & Replenishment
│       ├── putaway.js                # Warehouse Putaway & Bin Assignment Engine
│       ├── quality-inspection.js     # Quality Assurance & Testing (QA/QC Gate)
│       ├── receive-transfers.js      # Inter-Branch Stock Receiving & Reconciliation
│       ├── registration-config.js    # Vehicle & System Registration Form Parameters
│       ├── reports.js                # Operational Summary Reports
│       ├── requisitions.js           # Internal Purchase Requisitions (PR)
│       ├── returns.js                # Purchase & Sales Return Logistics
│       ├── service-master.js         # Workshop Service & Labor Operation Master
│       ├── store-inventory.js        # Multi-Store, Storage Location, Rack, Shelf & Bin Master (6.2k lines)
│       ├── tax-master.js             # GST / VAT Tax Slabs & Regime Configuration
│       ├── traceability.js           # Batch & Serial Traceability Forward/Backward Tree
│       ├── transfers.js              # Inter-Facility & Inter-Store Stock Transfer Orders
│       ├── user-management.js        # RBAC User Master, Roles, Granular Matrix & Security (7.7k lines)
│       └── warehouse-visualizer.js   # 2D Interactive Warehouse Grid Visualizer
├── scripts/                          # DevOps & Verification Utility Scripts (12 scripts)
│   ├── check_db.js                   # DB Connectivity Checker
│   ├── check_perms.js                # Permission Inspector
│   ├── generate_105_users.js         # Multi-Role User Seed Generator
│   ├── migrate_users.js              # User Data Normalizer
│   ├── test_branch_codes_removal.js  # Branch Code DOM Regression Test
│   ├── test_dom_sidebar_hiding.js    # RBAC DOM Visibility Test
│   ├── test_profile_cleanup.js       # Profile Menu Regression Test
│   ├── test_rbac_hiding.js           # RBAC Access Control Validator
│   ├── test_user_api.js              # User Management REST API Test
│   ├── test_user_persistence.js      # Disk Sync & Persistence Test
│   ├── verify_submodules_clean.js    # Navigation Cleanliness Verifier
│   └── verify_user_master_dropdown.js# User Master Dropdown Integrity Verifier
├── scratch/                          # Diagnostic & BRD Regression Scripts (~550 files)
└── DOCUMENTATION/                    # Centralized Reverse Engineering Documentation
```

## 2. Quantitative File Statistics

| Directory / Layer | File Count | Approximate Lines of Code | Primary Role |
| :--- | :--- | :--- | :--- |
| **Root (App Shell & Config)** | 12 files | 3,550 lines | Environment, packaging, web server, SPA shell |
| **Styling (`css/`)** | 4 files | 6,155 lines | Theme variables, design tokens, layout, components |
| **Database (`database/`)** | 8 files | 3,365 lines | PostgreSQL schema (70+ tables), seeds, connection pooling |
| **Core Framework (`js/`)** | 4 files | 2,821 lines | Hash routing, state management, pagination, PDF generator |
| **Data Engine (`js/data/`)**| 2 files | 14,084 lines | In-memory DB layer, localStorage sync, mock data |
| **Domain Modules (`js/modules/`)**| 40 files | 80,000+ lines | Business logic across procurement, inventory, billing, workshop |
| **Automation Scripts (`scripts/`)**| 12 files | 1,000 lines | Data generators, RBAC regression, DB migration tests |
| **Diagnostic Scripts (`scratch/`)**| 550+ files | 45,000+ lines | Historical headless tests, DOM assertions, BRD audits |
| **Visual Evidence (`*.png`)**| 8 images | N/A | UI/UX screen captures, modal backdrops, dropdowns |
| **Total Codebase** | **624 files** | **~155,000+ lines** | Enterprise ISCM Platform |

