# StockIQ Enterprise ISCM — Master Module & Sub-Module Technical Documentation

**StockIQ Enterprise Inventory & Supply Chain Management System**  
*System Architecture, Module Specifications, and Cross-Functional Dependency Reference*  
**Date:** November 21, 2026 | **Version:** 2.4.0 (Enterprise Live Edition)

---

## 1. Executive System Overview

StockIQ ISCM is an enterprise-grade ERP, Supply Chain, Workshop Management, and Human Resource Management solution built specifically for multi-facility automotive workshops, parts distributors, and industrial dealerships.

The platform is designed around strict **data integrity**, **role-based access governance (RBAC)**, **immutable auditability**, and **topological dependency ordering**. No transactional document (such as a Goods Receipt, Stock Transfer, Job Card, or Payroll Close) can be executed without its foundational masters, operational constraints, and security authorizations being satisfied.

---

## 2. Master Module Directory Navigation

| Module # | Functional Domain | Primary Route | Key Sub-Modules Count | Documentation Link |
| :---: | :--- | :--- | :---: | :--- |
| **00** | **Global Architecture & Dependency Engine** | N/A | System Topology | [00_GLOBAL_DEPENDENCY_ARCHITECTURE.md](00_GLOBAL_DEPENDENCY_ARCHITECTURE.md) |
| **01** | **Organization & Facility Setup Suite** | `#/organizations` | 10 Sub-Modules | [01_ORGANIZATION_AND_FACILITIES.md](01_ORGANIZATION_AND_FACILITIES.md) |
| **02** | **User Roles & Security (RBAC) Suite** | `#/users` | 12 Sub-Modules | [02_USER_ROLES_AND_SECURITY.md](02_USER_ROLES_AND_SECURITY.md) |
| **03** | **Store Master Setup Suite** | `#/store-master` | 5 Sub-Modules | [03_STORE_MASTER_SETUP.md](03_STORE_MASTER_SETUP.md) |
| **04** | **Item Master Setup Suite** | `#/item-master` | 10 Sub-Modules | [04_ITEM_MASTER_SETUP.md](04_ITEM_MASTER_SETUP.md) |
| **05** | **Procurement Suite** | `#/orders` | 4 Sub-Modules | [05_PROCUREMENT_SUITE.md](05_PROCUREMENT_SUITE.md) |
| **06** | **Inventory Management Suite** | `#/inventory` | 5 Sub-Modules | [06_INVENTORY_MANAGEMENT.md](06_INVENTORY_MANAGEMENT.md) |
| **07** | **Billing & Job Card Suite** | `#/job-cards` | 6 Sub-Modules | [07_BILLING_AND_JOB_CARD.md](07_BILLING_AND_JOB_CARD.md) |
| **08** | **Customer Relationship Management (CRM)**| `#/reminder-dashboard` | 6 Sub-Modules | [08_CUSTOMER_RELATIONSHIP_CRM.md](08_CUSTOMER_RELATIONSHIP_CRM.md) |
| **09** | **Human Resources (HR) Management Suite** | `#/hr-dashboard` | 13 Sub-Modules | [09_HUMAN_RESOURCES_HR.md](09_HUMAN_RESOURCES_HR.md) |
| **10** | **MIS Reports & Governance Suite** | `#/mis-reports` | 14 Reports & Logs | [10_MIS_REPORTS_AND_AUDIT.md](10_MIS_REPORTS_AND_AUDIT.md) |
| **11** | **Operations Dashboard & Authentication** | `#/dashboard` | 2 Sub-Modules | [11_OPERATIONS_DASHBOARD_AND_AUTH.md](11_OPERATIONS_DASHBOARD_AND_AUTH.md) |

---

## 3. System Dependency Hierarchy (Topological Order)

The system enforces a 6-tier hierarchical architecture. Any operation in a higher tier strictly depends on the entities and configurations established in the lower tiers:

```mermaid
graph TD
    classDef foundation fill:#e0e7ff,stroke:#4338ca,stroke-width:2px;
    classDef masters fill:#dcfce7,stroke:#15803d,stroke-width:2px;
    classDef security fill:#fef3c7,stroke:#b45309,stroke-width:2px;
    classDef operations fill:#ffedd5,stroke:#c2410c,stroke-width:2px;
    classDef transactions fill:#f3e8ff,stroke:#7e22ce,stroke-width:2px;
    classDef reporting fill:#fee2e2,stroke:#b91c1c,stroke-width:2px;

    L0["Level 0: Foundation Setup<br>(Organization, Tax, Addresses, Financial Calendar, Common Masters)"]:::foundation
    L1["Level 1: Operational Physical Infrastructure<br>(Facilities, Store Master, Storage Locations, Racks, Shelves, Bins)"]:::masters
    L2["Level 2: Entity & Security Masters<br>(Item Master, Services, Compatibility, RBAC Roles, User Master, Shifts, HR Application Rules)"]:::security
    L3["Level 3: Core Transactional Engines<br>(Procurement Orders, GRN, Stock Balances, Attendance Punch Ledger)"]:::operations
    L4["Level 4: Execution, Workshop & Workforce<br>(Job Cards, Parts Issue, Labour Tracking, Billing, Customer Invoices, Leave Approvals)"]:::transactions
    L5["Level 5: Post-Processing, Closure & Analytics<br>(Gate Pass, Service Reminders, Payroll Monthly Close, Statutory MIS Reports)"]:::reporting

    L0 --> L1
    L1 --> L2
    L2 --> L3
    L3 --> L4
    L4 --> L5
```

---

## 4. Key Cross-Cutting Architecture Highlights

1. **Multi-Facility & Store Scoping:**
   - Users are assigned to a primary Facility and a scoped set of Stores.
   - When a user logs in, inventory lookups, job card issuance, and attendance punching are strictly constrained by their assigned facility and store scopes.
2. **Master Configuration — Attendance & Leave Application Rules:**
   - Independent rule definitions for Missed Punch corrections and Leave applications (`Within 7 Days`, `Within 15 Days`, `Within 30 Days`, `Current Month Only`, `Previous Month + Current Month`).
   - Server-enforced submission boundaries with reporting-manager bypass and segregated audit tracking (`employee_id` vs `applied_by_user_id`).
3. **Store Transaction Limits & Decimal Enforcements:**
   - Every store supports granular bounds (`min_qty`, `max_qty`, `allow_decimals`, `decimal_places`) enforced across Stock Adjustments, Job Card part issues, and Transfers.
4. **Biometric 3D Face Recognition & Geofencing:**
   - Facial feature vector enrollment linked to both User Master and Employee Master with anti-spoofing liveness checks.
   - GPS geofencing radius validation anchored to facility latitude/longitude coordinates.
5. **Immutable System Audit Trail:**
   - All state transitions across Inventory, Billing, HR punches, and RBAC matrix revisions write immutable append-only audit entries.

---

*Refer to the respective markdown files in this directory for comprehensive sub-module specifications, database schemas, API parameters, and workflow dependency mappings.*

