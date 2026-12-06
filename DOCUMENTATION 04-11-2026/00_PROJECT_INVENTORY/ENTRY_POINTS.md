# System Entry Points & Bootstrapping Sequence
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Runtime Lifecycle & Execution Ingestion*

## 1. Application Execution Boundaries

StockIQ features two primary runtime entry points:
1. **Backend Server Entry Point:** `server.js`
2. **Frontend Client Entry Point:** `index.html` + `js/app.js`

---

## 2. Backend Bootstrapping Lifecycle (`server.js`)

```mermaid
sequenceDiagram
    autonumber
    participant Node as Node.js Runtime
    participant Env as dotenv (.env)
    participant Server as HTTP Server (server.js)
    participant PG as PostgreSQL Pool (database/pg.js)
    participant DB as PostgreSQL 17.11 Server

    Node->>Env: Load environment variables (PORT, DATABASE_URL, etc.)
    Node->>Server: Initialize http.createServer(requestHandler)
    Server->>Server: Register MIME types & route handlers (/api/* and static)
    Server->>Server: Preload mock data fallback (js/data/mock-data.js)
    Node->>Server: server.listen(PORT, HOST)
    Server->>PG: pg.testConnection()
    PG->>DB: SELECT version(), current_database(), NOW()
    alt PostgreSQL Connected
        DB-->>PG: Returns DB metadata
        PG-->>Server: Mode = POSTGRESQL_LIVE
        Server-->>Node: Log Connected to [stockiq] on localhost:5432
    else PostgreSQL Unreachable
        PG-->>Server: Error (ECONNREFUSED / Offline)
        Server-->>Node: Log OFFLINE (Using in-memory & browser storage fallback)
    end
```

### Execution Details:
- **Command:** `node server.js` (or `npm start`)
- **Port:** Configurable via `process.env.PORT` (default `3000`)
- **Host:** Configurable via `process.env.HOST` (default `0.0.0.0`)
- **Static File Serving:** Serves `index.html`, `css/*`, `js/*`, and media directly via streaming read streams.
- **REST API Dispatching:** Routes requests starting with `/api/` through dedicated URL pattern matchers.

---

## 3. Frontend Client Bootstrapping Lifecycle (`index.html` + Client Scripts)

```mermaid
sequenceDiagram
    autonumber
    participant Browser as User Browser
    participant HTML as index.html
    participant State as js/state.js
    participant DB as js/data/db.js
    participant Router as js/app.js
    participant Module as Active Domain Module

    Browser->>HTML: Loads index.html
    HTML->>HTML: Loads stylesheets (variables.css, layout.css, components.css, warehouse.css)
    HTML->>State: Loads js/state.js (Initializes window.State, Auth, RBAC & Modal helpers)
    HTML->>DB: Loads js/data/db.js (Initializes window.DB, hydrates from localStorage or API)
    HTML->>HTML: Loads all 40 modules in js/modules/*.js
    HTML->>Router: Loads js/app.js (Initializes window.AppController)
    Router->>State: Check authentication session
    alt User Authenticated
        Router->>Router: Read window.location.hash (default: #/dashboard)
        Router->>Router: Set Breadcrumbs & Top Header Title
        Router->>Module: Call window.[ActiveModule].render(viewContainer)
        Module-->>Browser: Injects dynamic HTML template literals into #view-container
    else User Not Authenticated
        Router->>Router: Redirect to #/login
        Router-->>Browser: Injects Login Screen
    end
```

### Client Route Dispatch Table (`js/app.js`):
- Initial Hash: `#/dashboard` (maps to `window.DashboardModule`)
- Over 45 distinct hash routes coordinated through `AppController.routes` object dictionary.
