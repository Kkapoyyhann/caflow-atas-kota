# Design Doc: Caflow Security Upgrade, Clean Code Refactoring & Portfolio Polish

**Date:** 2026-12-03  
**Project:** `caflow-atas-kota`  
**Status:** Approved (English code, comments, commits, and README; Indonesian UI)

---

## 1. Intent & Why

Caflow (`caflow-atas-kota`) is a college software development project for **Atas Kota Coffee & Space** that already has a strong transactional foundation (React 19 + TypeScript + Express + `node:sqlite`, atomic inventory/POS transactions, WIB timezone reporting, Excel export, and CI).

The user wants to showcase Caflow on GitHub as a **Fullstack Software Engineer portfolio project** while learning real-world backend security and clean code practices. Currently:
1. All API endpoints are open without authentication or authorization (no login, no RBAC, no ownership/IDOR checks, no security headers or login rate limiting).
2. Route handling is concentrated in a single `apiRoutes.ts` file, `listKitchenTickets` performs an N+1 query, and some query parameters lack strict validation.
3. The GitHub presentation (`README.md`, `package.json`, repo metadata) lacks UI screenshots, architecture diagrams, a `LICENSE`, CI badges, and is out of sync with the latest 64-menu / 26-ingredient seed data.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Implement real, production-style **Authentication** (`scrypt` password hashing + `HttpOnly` session cookie stored in SQLite) with zero heavy external auth dependencies.
- Implement server-enforced **Role-Based Access Control (RBAC)** across 3 café roles (`owner`, `cashier`, `kitchen`).
- Implement **Anti-IDOR (Object-Level Authorization)** and **Anti-Spoofing** checks so staff cannot access or mutate other staff members' shifts/orders and cannot spoof actor names in request bodies.
- Add **Security Hardening** (security headers, login rate limiting, strict query/header validation).
- Apply **Clean Code Refactoring** (modular domain routers, shared validation helpers, fix N+1 query in `kitchenService.ts`).
- Add a dedicated **automated security test suite** (`06-auth-rbac-idor-security.test.ts`) while keeping all existing tests (`01`–`05`), typecheck, build, and CI green.
- Upgrade **GitHub Portfolio Presentation**: UI screenshots, Mermaid architecture & RBAC overview, synced 64-menu/26-ingredient docs, security highlights, MIT `LICENSE`, and professional framing.

### Non-Goals
- External OAuth/SSO providers or email-based password reset (SMTP).
- Multi-branch / multi-tenant architecture.
- Real payment gateway / QRIS / EDC integration.
- Cloud deployment setup (remains optimized for local single-process Node 24 + SQLite execution).

### Anti-Goals
- Never break existing atomic stock reservation, idempotency (`requestId`), WIB reporting, or concurrency guarantees.
- Never rely solely on hiding UI tabs/buttons for authorization; every rule must be enforced on the backend.
- Never make the app hard for recruiters to try locally (demo login shortcuts must be immediately accessible on the login screen).

---

## 3. Constraints

- **Runtime:** Node.js `>= 24.0.0` with ESM (`"type": "module"`), built-in `node:sqlite` and `node:crypto`.
- **Dependencies:** Prefer built-in Node APIs (`node:crypto` for `scrypt`, `randomBytes`, `timingSafeEqual`, `createHash`) to avoid adding unnecessary runtime dependencies.
- **Language:** Keep code, comments, commit messages, and `README.md` in English (international portfolio standard); keep UI copy and user-facing error messages in natural Indonesian consistent with the café context.
- **Verification:** `npm run typecheck`, `npm test`, `npm run build`, and `.github/workflows/ci.yml` must all pass.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A. `HttpOnly` Session Cookie + `scrypt` in SQLite** | Password hashed with `crypto.scrypt`. Login issues a random 32-byte token whose SHA-256 hash is stored in SQLite `sessions` and sent via `HttpOnly; SameSite=Lax` cookie. | Stateful (1 indexed SQLite lookup per request, <1 ms), but zero extra dependencies, immune to `localStorage` XSS theft, instant logout/revocation, and native auth for Excel file downloads. | **Selected** |
| **B. Stateless JWT in `localStorage`** | Login returns HMAC-SHA256 JWT stored in `localStorage` and sent via `Authorization: Bearer`. | Familiar for mobile/microservices, but vulnerable to `localStorage` XSS, cannot revoke instantly without a DB blacklist, and requires `fetch` + `Blob` refactoring for Excel downloads. | Rejected |

---

## 5. Detailed Design

### 5.1 Database Schema (`server/db/migrations/004_users_sessions_and_ownership.sql`)
- **`users` table:**
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `username TEXT NOT NULL UNIQUE`
  - `display_name TEXT NOT NULL`
  - `role TEXT NOT NULL CHECK (role IN ('owner', 'cashier', 'kitchen'))`
  - `password_hash TEXT NOT NULL` (format: `scrypt$<saltHex>$<derivedKeyHex>`)
  - `is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))`
  - `created_at TEXT NOT NULL`
- **`sessions` table:**
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `token_hash TEXT NOT NULL UNIQUE` (SHA-256 hex of raw cookie token)
  - `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
  - `expires_at TEXT NOT NULL`
  - `created_at TEXT NOT NULL`
  - Indexes: `idx_sessions_user_id(user_id)`, `idx_sessions_expires_at(expires_at)`
- **Ownership columns on existing tables:**
  - `ALTER TABLE shifts ADD COLUMN opened_by_user_id INTEGER REFERENCES users(id);`
  - `ALTER TABLE shifts ADD COLUMN closed_by_user_id INTEGER REFERENCES users(id);`
  - `ALTER TABLE orders ADD COLUMN created_by_user_id INTEGER REFERENCES users(id);`

### 5.2 Seeded Demo Accounts (`server/db/seed.ts`)
Idempotently seeded on `seedDemoData(db)` and preserved (re-seeded) during `resetDemoDatabase(db)`:
| Username | Password (Demo) | Role | Display Name | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `owner` | `caflow-owner` | `owner` | `Rina (Owner)` | Full access, reports, Excel export, demo reset |
| `kasir1` | `caflow-kasir` | `cashier` | `Budi (Kasir 1)` | POS & shift owner #1 |
| `kasir2` | `caflow-kasir` | `cashier` | `Sari (Kasir 2)` | Second cashier for testing/demonstrating Anti-IDOR |
| `kitchen` | `caflow-kitchen` | `kitchen` | `Dina (Barista & Kitchen)` | Kitchen queue & operational stock transfers |

### 5.3 Authentication & Session Flow (`server/services/authService.ts`, `server/middleware/authMiddleware.ts`)
- **Password hashing:** `crypto.scryptSync` with 16-byte random salt and 64-byte key; verification uses `crypto.timingSafeEqual`.
- **Cookie:** Name `caflow_session`, attributes `HttpOnly; SameSite=Lax; Path=/; Max-Age=43200` (12 hours). Add `Secure` automatically when `NODE_ENV === 'production'` and request is HTTPS (or `CAFLOW_COOKIE_SECURE=true`).
- **Endpoints:**
  - `POST /api/auth/login` — Public (rate-limited). Validates `{ username, password }`, creates session row, sets cookie, returns `{ user }`.
  - `POST /api/auth/logout` — Deletes session row if present, clears cookie, returns `{ status: 'ok' }`.
  - `GET /api/auth/me` — Requires valid session; returns `{ user }` or `401 UNAUTHENTICATED`.
  - `GET /api/health` — Remains public (health probe).
- **Middleware:**
  - `requireAuth(db)` — Reads `caflow_session` cookie, hashes token, looks up active non-expired session joined with active `users`, attaches `req.user = { id, username, displayName, role }`. Returns `401 UNAUTHENTICATED` otherwise.
  - `requireRole(...roles)` — Checks `req.user.role`; returns `403 FORBIDDEN` otherwise.

### 5.4 RBAC Matrix & Anti-IDOR Rules

| Endpoint Group | Allowed Roles | Anti-IDOR & Anti-Spoofing Rules |
| :--- | :--- | :--- |
| `GET /api/inventory`, `GET /api/inventory/movements`, `GET /api/menus` | `owner`, `cashier`, `kitchen` | Read-only operational catalog & balances |
| `POST /api/inventory/receipts` | `owner` | `recordedBy` forced from `req.user.displayName` |
| `POST /api/inventory/transfers` | `owner`, `kitchen` | `recordedBy` forced from `req.user.displayName` |
| `GET /api/shifts` | `owner`, `cashier` | Lists shifts (includes `openedByUserId`) |
| `POST /api/shifts/open` | `owner`, `cashier` | `openedBy` and `openedByUserId` forced from `req.user` |
| `POST /api/shifts/:id/close` | `owner`, `cashier` | **Anti-IDOR:** If `cashier` and `shift.opened_by_user_id !== req.user.id` → `403 FORBIDDEN` (`SHIFT_OWNERSHIP_DENIED`). `closedBy` & `closedByUserId` forced from `req.user`. |
| `POST /api/orders/checkout` | `owner`, `cashier` | **Anti-IDOR:** If `cashier`, active shift must belong to `req.user.id` (else `403`). `cashierAlias` & `createdByUserId` forced from `req.user`. |
| `GET /api/orders/pending` | `owner`, `cashier` | For `cashier`, filtered to `created_by_user_id = req.user.id`. For `owner`, all pending orders. |
| `GET /api/orders/:id` | `owner`, `cashier` | **Anti-IDOR + Anti-Enumeration:** If `cashier` and `order.created_by_user_id !== req.user.id` → `404 ORDER_NOT_FOUND`. |
| `POST /api/payments/:orderId/confirm`, `POST /api/payments/:orderId/fail` | `owner`, `cashier` | **Anti-IDOR + Anti-Enumeration:** If `cashier` and `order.created_by_user_id !== req.user.id` → `404 ORDER_NOT_FOUND`. |
| `GET /api/kitchen/tickets` | `owner`, `cashier`, `kitchen` | Read-only queue view |
| `PATCH /api/kitchen/tickets/:id/advance` | `owner`, `kitchen` | `actedBy` forced from `req.user.displayName` |
| `GET /api/reports/*` (JSON & Excel exports) | `owner` | Strictly owner-only financial/operational reporting |
| `POST /api/demo/reset` | `owner` | Preserves seeded demo users and keeps current owner session valid (or re-authenticates cleanly; specifically: `resetDemoDatabase` must NOT wipe the `users` or active `sessions` tables, only operational data). |

### 5.5 Security Hardening
- **`server/middleware/securityMiddleware.ts`:**
  - `app.disable('x-powered-by')`
  - Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Login Rate Limiter (`createLoginRateLimiter`):**
  - Sliding-window in-memory tracker keyed by client IP (default: max 10 failed login attempts per 15 minutes → `429 TOO_MANY_REQUESTS` with `Retry-After` header). Successful login resets the counter for that IP. Configurable options via `createApp(db, options)` so tests can verify `429` cleanly without waiting 15 minutes.
- **Strict Validation (`server/utils/validation.ts`):**
  - `parsePositiveIntParam(raw, label)` and `parseOptionalPositiveIntQuery(raw, label)` — reject `NaN`, non-integers, or `<= 0` with `400 INVALID_PARAM`.
  - Validate `date` (`^\d{4}-\d{2}-\d{2}$`) and `month` (`^\d{4}-\d{2}$`) before using in `Content-Disposition` headers.

### 5.6 Clean Code Refactoring
- **Modularize `server/routes/`:** Replace single `apiRoutes.ts` with:
  - `authRoutes.ts`
  - `inventoryRoutes.ts`
  - `shiftRoutes.ts`
  - `cashierRoutes.ts`
  - `kitchenRoutes.ts`
  - `reportRoutes.ts`
  - `systemRoutes.ts` (`/health`, `/demo/reset`)
  - `index.ts` (composes sub-routers and applies `requireAuth` / `requireRole`)
- **Fix N+1 query in `server/services/kitchenService.ts`:** Update `listKitchenTickets` to fetch all `order_items` for the returned ticket `order_id`s in one batched SQL query (`WHERE order_id IN (...)`) instead of querying per ticket row.
- **Service actor typing:** Define `AuthenticatedUser` type (`{ id: number; username: string; displayName: string; role: UserRole }`) shared across middleware and services; keep direct service unit tests working cleanly by accepting optional `userId?: number` / `actor` parameters.

### 5.7 Frontend Auth & Role-Aware UI (`client/src/`)
- **`LoginPage.tsx`:** Styled in Caflow's *Alabaster & Deep Burgundy* palette. Displays username/password form + 4 one-click **Akun Demo** cards (`Owner`, `Kasir 1`, `Kasir 2`, `Kitchen`) that fill & sign in cleanly for portfolio evaluators.
- **`App.tsx`:**
  - Calls `GET /api/auth/me` on mount (shows clean loading state while checking).
  - If unauthenticated, renders `LoginPage`.
  - Once authenticated, filters `NAV_ITEMS` by `user.role` (and redirects active tab to the user's default allowed tab if needed).
  - Shows user badge (display name + role pill) and **Keluar (Logout)** button in the sidebar rail.
  - Shows **Reset Data Simulasi** button only for `owner`.
  - Handles `401` responses gracefully by clearing user state back to `LoginPage`.
- **Pages (`ShiftPage`, `CashierPage`, `InventoryPage`, `KitchenPage`):**
  - Pass `currentUser` prop; replace free-text staff alias inputs with read-only display of `currentUser.displayName` (matching server-enforced identity).
  - Hide warehouse receipt form on `InventoryPage` for non-`owner` roles and hide transfer form for `cashier` (while backend enforces the same rules).

### 5.8 Testing Strategy
- Update `tests/helpers.ts` with a lightweight cookie-jar helper (`createAuthenticatedClient(baseUrl, username, password)`).
- Update existing tests `01`–`05` so HTTP calls authenticate appropriately while preserving 100% of their original assertions.
- Add **`tests/06-auth-rbac-idor-security.test.ts`** covering:
  1. Unauthenticated requests to protected routes return `401`.
  2. Login sets `HttpOnly; SameSite=Lax` cookie; `/api/auth/me` returns user; logout invalidates session immediately.
  3. Invalid credentials return `401`; repeated failed logins trigger `429 TOO_MANY_REQUESTS`.
  4. RBAC: `cashier` gets `403` on `/api/reports/daily`, `/api/demo/reset`, `/api/inventory/receipts`; `kitchen` gets `403` on `/api/orders/checkout`, `/api/shifts/open`, `/api/reports/daily`.
  5. **Anti-IDOR:** `kasir1` opens a shift and creates an order → `kasir2` gets `403` trying to close `kasir1`'s shift, gets `404` on `GET /api/orders/:id`, and gets `404` on `POST /api/payments/:orderId/confirm`; `owner` can still manage/close and view.
  6. **Anti-Spoofing:** Client sending fake `openedBy` / `cashierAlias` in request body is ignored; server records the authenticated user's `displayName`.
  7. Security headers present (`x-content-type-options`, `x-frame-options`, no `x-powered-by`) and invalid query params return `400`.

### 5.9 GitHub Portfolio Polish
- Start the app locally and capture clean desktop screenshots (`docs/screenshots/login.png`, `cashier.png`, `inventory.png`, `kitchen.png`, `report.png`).
- Update `README.md`:
  - GitHub Actions CI badge & tech stack badges.
  - Professional portfolio framing (still honest about simulated data & college origin, framed as a fullstack software engineering showcase).
  - Embedded UI screenshots.
  - Mermaid architecture diagram + RBAC & Anti-IDOR security section (explaining *why* `HttpOnly` session cookies + `scrypt` + object-level ownership checks were chosen).
  - Synced catalog stats (**64 menu & 26 bahan**), demo accounts table, and updated test suite list (`01`–`06`).
- Add `LICENSE` (MIT) and refine `package.json` description.

---

## 6. What's Left to the Builder

- Exact CSS class names and spacing for `LoginPage.tsx` and the sidebar user card (must reuse existing CSS custom properties in `client/src/styles/app.css`).
- Exact internal implementation of the test cookie-jar helper in `tests/helpers.ts`.
- Exact wording of Indonesian UI labels/tooltips on the login screen and role badges.
