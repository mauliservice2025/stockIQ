# Authentication & Session Management Flow
**StockIQ Enterprise Inventory & Supply Chain Management System**  
*Security Architecture, Credentials & Access Tokens*

## 1. Authentication Lifecycle

```mermaid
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
```

---

## 2. Session Integrity & Multi-Facility Scoping
- **Session Persistence:** Authenticated session is stored in client storage (`stockiq_session_user`) and verified across route changes by `AppController`.
- **Facility Scoping:** User is bound to permitted facility identifiers (`user_plants`). Requests attempting access across unpermitted plants are rejected.
