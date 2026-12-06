# REST API Inventory & Service Catalog
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Dual-Mode HTTP REST API Specification*

## 1. API Architecture & Overview

- **Protocol:** HTTP/1.1 RESTful JSON
- **Base URL:** `http://localhost:3000/api`
- **Response Format:** `application/json; charset=utf-8`
- **Authentication:** Bearer token / Session cookie validated on protected endpoints
- **Data Mode:** Dual-Mode architecture (`POSTGRESQL_LIVE` with fallback to in-memory/mock store)

---

## 2. Comprehensive Endpoint Catalog

| HTTP Method | Endpoint | Description | Calling Frontend Module |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | System health, uptime, and database connection status | Global Health Checker |
| `GET` | `/api/db-status` | Detailed PostgreSQL connection diagnostics | Database Monitor |
| `POST` | `/api/login` | User authentication, password verification & session creation | `auth.js` |
| `GET` | `/api/users` | Paginated user accounts with role associations | `user-management.js` |
| `POST` | `/api/users` | Create new user account with role & facility access | `user-management.js` |
| `GET` | `/api/users/:id` | Retrieve user account profile and security metadata | `user-management.js` |
| `PUT` | `/api/users/:id` | Update user profile, password, or plant assignment | `user-management.js` |
| `DELETE` | `/api/users/:id` | Soft-delete / deactivate user account | `user-management.js` |
| `GET` | `/api/roles` | Role definitions & permission hierarchies | `user-management.js` |
| `POST` | `/api/roles` | Create custom organizational role | `user-management.js` |
| `DELETE` | `/api/roles/:id` | Delete / deactivate custom role | `user-management.js` |
| `GET` | `/api/permissions` | Master permission matrix (Modules, Functions, Actions)| `user-management.js` |
| `GET` | `/api/role-permissions` | Get granular permissions assigned to specific role | `user-management.js` |
| `POST` | `/api/role-permissions`| Update permission grants for a role | `user-management.js` |
| `GET` | `/api/sod-rules` | Segregation of Duties conflict matrix | `user-management.js` |
| `GET` | `/api/approval-authorities` | Multi-tier financial approval authority levels | `user-management.js` |
| `GET` | `/api/delegations` | Temporary authority delegation assignments | `user-management.js` |
| `GET` | `/api/access-requests` | User permission elevation requests & approvals | `user-management.js` |
| `GET` | `/api/items` | SKU catalog, pricing, and category mappings | `inventory.js`, `billing.js` |
| `GET` | `/api/inventory` | Real-time stock balances across plants and warehouses | `inventory.js`, `dashboard.js` |
| `POST` | `/api/inventory/deduct` | Deduct stock for workshop job card / sales invoice | `billing.js` |
| `POST` | `/api/inventory/restock`| Restore stock on invoice cancellation or return | `billing.js`, `returns.js` |
| `GET` | `/api/organizations` | Corporate entities, GSTIN, and company addresses | `organizations.js` |
| `POST` | `/api/organizations` | Create new legal company entity | `organizations.js` |
| `PUT` | `/api/organizations/:id`| Update company registration parameters | `organizations.js` |
| `DELETE` | `/api/organizations/:id`| Deactivate corporate entity | `organizations.js` |
| `GET` | `/api/warehouses` | Storage facilities, stores, and plant assignments | `store-inventory.js` |
| `POST` | `/api/warehouses` | Create warehouse / store | `store-inventory.js` |
| `GET` | `/api/facilities` | Operating plants, branches, and regional locations | `org-location.js` |
| `POST` | `/api/facilities` | Register new operating facility / plant | `org-location.js` |
| `GET` | `/api/holidays` | Operating holiday calendar by plant | `holiday-master.js` |
| `POST` | `/api/holidays` | Register annual holiday schedule | `holiday-master.js` |
| `GET` | `/api/document-print-configurations` | Document print templates and formatting rules | `doc-print-config.js` |
| `POST` | `/api/document-print-configurations` | Save print layout template | `doc-print-config.js` |
