# Configuration Inventory
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*System Settings, Environmental Parameters & Manifests*

## 1. Environment Configurations (`.env` & `.env.example`)

| Key | Default Value | Description | Criticality |
| :--- | :--- | :--- | :--- |
| `PORT` | `3000` | HTTP server listening port | High |
| `HOST` | `0.0.0.0` | Network interface binding host | High |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/stockiq` | Direct PostgreSQL connection string | High |
| `PGHOST` | `localhost` | PostgreSQL host address | Medium |
| `PGPORT` | `5432` | PostgreSQL port | Medium |
| `PGDATABASE` | `stockiq` | Target relational database name | High |
| `PGUSER` | `postgres` | Database user | High |
| `PGPASSWORD` | `postgres` | Database authentication credential | High |
| `PG_MAX_CLIENTS` | `20` | Maximum active clients in pg connection pool | Medium |
| `PG_IDLE_TIMEOUT_MS` | `30000` | Connection pool idle client timeout (30 seconds) | Low |
| `PG_CONN_TIMEOUT_MS` | `5000` | Initial connection attempt timeout (5 seconds) | Medium |
| `DEBUG_SQL` | `false` | Set to `true` to enable verbose SQL logging | Low |

---

## 2. Package Configuration (`package.json`)

```json
{
  "name": "stockiq",
  "version": "1.0.0",
  "description": "StockIQ - Enterprise Inventory Management & Supply Chain Management System for Manufacturing Organizations",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "dev": "node server.js",
    "db:init": "node database/init-db.js",
    "db:seed": "node database/seed.js",
    "db:test": "node database/test-conn.js"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "pg": "^8.12.0",
    "sql.js": "^1.14.2"
  }
}
```

---

## 3. Client Storage Keys

| Key | Storage Engine | Purpose |
| :--- | :--- | :--- |
| `APEX_ISCM_DATABASE_V2` | `localStorage` | Serialized offline database state containing all entity collections |
| `stockiq_session_user` | `localStorage` / `sessionStorage` | Authenticated user profile, active role ID, and permissions |
| `stockiq_active_plant` | `localStorage` | Currently active plant / facility filter identifier |
| `stockiq_pinned_modules` | `localStorage` | User-customized pinned sub-modules in top bar |
