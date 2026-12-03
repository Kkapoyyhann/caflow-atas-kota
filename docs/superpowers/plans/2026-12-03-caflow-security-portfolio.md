# Caflow Security Upgrade, Clean Code Refactoring & Portfolio Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade `caflow-atas-kota` with `HttpOnly` session authentication (`scrypt`), 3-role RBAC, server-enforced Anti-IDOR ownership checks, security hardening, clean modular routes, N+1 query fix, comprehensive security tests, and an English portfolio-grade GitHub presentation with UI screenshots.

**Architecture:** Use Node 24's built-in `node:crypto` (`scrypt`, `randomBytes`, `timingSafeEqual`, `createHash`) and `node:sqlite` for stateful `HttpOnly; SameSite=Lax` cookie sessions backed by SQLite `users` and `sessions` tables. Enforce authentication and RBAC via Express middleware across domain-split routers, enforce object-level ownership (Anti-IDOR) inside shift and cashier services, and expose a role-aware React frontend with a dedicated `LoginPage`.

**Tech Stack:** Node.js 24 (`node:sqlite`, `node:crypto`, `node:test`), TypeScript 5.8, Express 4, React 19, Vite 6, ExcelJS.

**Spec:** `docs/superpowers/specs/2026-12-03-caflow-security-portfolio-design.md`

## Global Constraints

- Runtime: Node.js `>= 24.0.0`, ESM (`"type": "module"`), zero unnecessary external runtime dependencies.
- Language: Code, comments, commit messages, and `README.md` in English; UI copy and user-facing API error messages in Indonesian.
- Preserve all existing atomic stock reservation, idempotency (`requestId`), WIB reporting, and concurrency guarantees.
- Verification commands (`npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run build`) must pass cleanly.

## Review Focus

- `POST /api/demo/reset` must NOT delete `users` or active `sessions`, otherwise the owner gets logged out immediately after resetting demo data.
- Expired sessions in `sessions` must be rejected by `requireAuth` (returning `401 UNAUTHENTICATED`) and cleaned up rather than accepted.
- Invalid query parameters (e.g., `?ingredientId=abc`, `?limit=-5`, `?shiftId=xyz`) and malformed export dates (`?date=../../etc/passwd`) must return `400` instead of `NaN` or header injection.
- A cashier attempting to access or pay another cashier's order by ID must receive `404 ORDER_NOT_FOUND` (anti-enumeration), whereas closing another cashier's shift returns `403 FORBIDDEN`.
- Direct service unit tests that invoke `shiftService` / `cashierService` without HTTP middleware must remain clean and deterministic by accepting explicit optional `actor` / `userId` parameters.

---

### Task 1: Auth Schema Migration, Password Hashing & Session Service

**Files:**
- Create: `server/db/migrations/004_users_sessions_and_ownership.sql`
- Create: `server/services/authService.ts`
- Modify: `server/db/seed.ts`
- Test: `tests/06-auth-rbac-idor-security.test.ts` (initial unit tests for hashing, login, logout, session expiry, demo reset preservation)

**Interfaces:**
- Consumes: `openDatabase`, `runImmediateTransaction` (`server/db/connection.ts`), `AppError` (`server/utils/errors.ts`), `getNowUtcIso` (`server/utils/time.ts`).
- Produces:
  - `export type UserRole = 'owner' | 'cashier' | 'kitchen'`
  - `export interface AuthenticatedUser { id: number; username: string; displayName: string; role: UserRole }`
  - `export const DEMO_USERS: ReadonlyArray<{ username: string; password: string; displayName: string; role: UserRole }>`
  - `export function hashPassword(password: string): string`
  - `export function verifyPassword(password: string, storedHash: string): boolean`
  - `export function hashSessionToken(rawToken: string): string`
  - `export function seedDemoUsers(db: DatabaseSync): number`
  - `export function authenticateUser(db: DatabaseSync, username: string, password: string, nowUtc?: string): { user: AuthenticatedUser; sessionToken: string; expiresAtUtc: string }`
  - `export function getUserBySessionToken(db: DatabaseSync, rawToken: string, nowUtc?: string): AuthenticatedUser | null`
  - `export function revokeSessionToken(db: DatabaseSync, rawToken: string): void`

- [ ] **Step 1: Create `server/db/migrations/004_users_sessions_and_ownership.sql`**
  Define `users` table (`id`, `username UNIQUE`, `display_name`, `role CHECK IN ('owner','cashier','kitchen')`, `password_hash`, `is_active`, `created_at`), `sessions` table (`id`, `token_hash UNIQUE`, `user_id REFERENCES users(id) ON DELETE CASCADE`, `expires_at`, `created_at`) with indexes on `user_id` and `expires_at`, plus `ALTER TABLE` statements adding `opened_by_user_id`, `closed_by_user_id` to `shifts` and `created_by_user_id` to `orders`.

- [ ] **Step 2: Implement `server/services/authService.ts`**
  Implement `hashPassword` / `verifyPassword` using `crypto.scryptSync` + `crypto.timingSafeEqual`, `hashSessionToken` using SHA-256 hex, `DEMO_USERS` (`owner`, `kasir1`, `kasir2`, `kitchen`), `seedDemoUsers` (idempotent `INSERT OR IGNORE`), `authenticateUser` (12-hour TTL), `getUserBySessionToken` (rejects expired or inactive users), and `revokeSessionToken`.

- [ ] **Step 3: Update `server/db/seed.ts`**
  Call `seedDemoUsers(db)` inside `seedDemoData(db)` and ensure `resetDemoDatabase(db)` preserves `users` and `sessions` (re-ensuring demo users exist without wiping active sessions).

- [ ] **Step 4: Write unit tests in `tests/06-auth-rbac-idor-security.test.ts` for auth service & migration**
  Assert password hash/verify roundtrip, login creates valid session, expired session returns `null`, logout revokes session, and `resetDemoDatabase` preserves active owner session.

- [ ] **Step 5: Run tests and typecheck**
  Run: `npm.cmd run typecheck && npm.cmd test`
  Expected: PASS.

- [ ] **Step 6: Commit**
  `git commit -m "feat(auth): add users/sessions migration, scrypt hashing, and session service"`

---

### Task 2: Auth Middleware, Security Headers, Rate Limiter & Validation Utils

**Files:**
- Create: `server/middleware/authMiddleware.ts`
- Create: `server/middleware/securityMiddleware.ts`
- Create: `server/utils/validation.ts`
- Test: `tests/06-auth-rbac-idor-security.test.ts` (unit assertions for validation helpers)

**Interfaces:**
- Consumes: `AuthenticatedUser`, `UserRole`, `getUserBySessionToken` (`server/services/authService.ts`), `AppError` (`server/utils/errors.ts`).
- Produces:
  - `export const SESSION_COOKIE_NAME = 'caflow_session'`
  - `export function parseCookies(cookieHeader: string | undefined): Record<string, string>`
  - `export function buildSessionCookieHeader(token: string, options?: { maxAgeSeconds?: number; secure?: boolean }): string`
  - `export function buildClearSessionCookieHeader(secure?: boolean): string`
  - `export function requireAuth(db: DatabaseSync): express.RequestHandler`
  - `export function requireRole(...roles: UserRole[]): express.RequestHandler`
  - `export function securityHeadersMiddleware(): express.RequestHandler`
  - `export function createLoginRateLimiter(options?: { maxAttempts?: number; windowMs?: number }): { middleware: express.RequestHandler; recordFailure: (ip: string) => void; reset: (ip: string) => void }`
  - `export function parsePositiveIntParam(raw: string, label: string): number`
  - `export function parseOptionalPositiveIntQuery(raw: unknown, label: string): number | undefined`
  - `export function parseWibDateQuery(raw: unknown, fallback: string): string`
  - `export function parseWibMonthQuery(raw: unknown, fallback: string): string`

- [ ] **Step 1: Implement `server/utils/validation.ts`**
  Strict positive integer param/query parsers (rejecting `NaN`, non-integers, `<= 0` with `400 INVALID_PARAM`) and strict `YYYY-MM-DD` / `YYYY-MM` regex validators to prevent malformed dates and header injection.

- [ ] **Step 2: Implement `server/middleware/authMiddleware.ts`**
  Augment `Express.Request` with `user?: AuthenticatedUser`. Implement `parseCookies`, cookie header builders (`HttpOnly; SameSite=Lax; Path=/`), `requireAuth(db)` (`401 UNAUTHENTICATED`), and `requireRole(...roles)` (`403 FORBIDDEN`).

- [ ] **Step 3: Implement `server/middleware/securityMiddleware.ts`**
  Set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Implement sliding-window IP-based login rate limiter returning `429 TOO_MANY_REQUESTS` with `Retry-After`.

- [ ] **Step 4: Run typecheck**
  Run: `npm.cmd run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat(security): add auth/RBAC middleware, security headers, rate limiter, and strict validators"`

---

### Task 3: Anti-IDOR Ownership Enforcement & Kitchen N+1 Fix

**Files:**
- Modify: `server/services/shiftService.ts`
- Modify: `server/services/cashierService.ts`
- Modify: `server/services/kitchenService.ts`

**Interfaces:**
- Consumes: `AuthenticatedUser` (`server/services/authService.ts`).
- Produces:
  - `ShiftView` includes `openedByUserId: number | null` and `closedByUserId: number | null`.
  - `openShift(db, input: { openedBy: unknown; openingCashIdr?: unknown; openedByUserId?: number }, nowUtc?)`
  - `closeShift(db, shiftId, input: { closedBy: unknown; actualCashIdr?: unknown; notes?: unknown; closedByUserId?: number; actorRole?: UserRole }, nowUtc?)` — throws `403 SHIFT_OWNERSHIP_DENIED` if `actorRole === 'cashier'` and `row.opened_by_user_id !== closedByUserId`.
  - `OrderDetailView` includes `createdByUserId: number | null`.
  - `checkoutOrder(db, input: { ..., createdByUserId?: number; actorRole?: UserRole }, nowUtc?)` — throws `403 SHIFT_OWNERSHIP_DENIED` if `actorRole === 'cashier'` and active shift's `opened_by_user_id !== createdByUserId`.
  - `listPendingOrders(db, shiftId?, ownerFilter?: { userId: number; role: UserRole })` — filters by `created_by_user_id = userId` when `role === 'cashier'`.
  - `getOrderDetail(db, orderId, actor?: { userId: number; role: UserRole })` — returns `null` (so route throws `404 ORDER_NOT_FOUND`, anti-enumeration) if `role === 'cashier'` and `order.created_by_user_id !== userId`.
  - `confirmSimulatedPayment(db, orderId, input, nowUtc?, actor?: { userId: number; role: UserRole })` and `cancelOrFailPayment(db, orderId, input, nowUtc?, actor?: { userId: number; role: UserRole })` — throw `404 ORDER_NOT_FOUND` if `role === 'cashier'` and `order.created_by_user_id !== userId`.
  - `listKitchenTickets` batches all `order_items` into a single `WHERE order_id IN (...)` query (zero N+1 queries).

- [ ] **Step 1: Update `server/services/shiftService.ts`**
  Persist and return `opened_by_user_id` and `closed_by_user_id`; enforce `SHIFT_OWNERSHIP_DENIED` (`403`) in `closeShift` when a `cashier` tries to close another user's shift.

- [ ] **Step 2: Update `server/services/cashierService.ts`**
  Persist and return `created_by_user_id` on `orders`; enforce shift ownership on `checkoutOrder`, ownership filtering on `listPendingOrders`, and anti-enumeration `404 ORDER_NOT_FOUND` on `getOrderDetail`, `confirmSimulatedPayment`, and `cancelOrFailPayment` for `cashier` actors.

- [ ] **Step 3: Refactor `server/services/kitchenService.ts` to eliminate N+1 query**
  In `listKitchenTickets`, collect all `orderId`s from the ticket rows and load all matching `order_items` in one SQL query, grouping by `order_id` in a `Map`.

- [ ] **Step 4: Run typecheck & existing service-level tests**
  Run: `npm.cmd run typecheck && npm.cmd test`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git commit -m "feat(security): enforce anti-IDOR ownership checks and fix kitchen N+1 query"`

---

### Task 4: Modular Domain Routers, App Wiring & Full Security Test Suite

**Files:**
- Create: `server/routes/authRoutes.ts`
- Create: `server/routes/systemRoutes.ts`
- Create: `server/routes/inventoryRoutes.ts`
- Create: `server/routes/shiftRoutes.ts`
- Create: `server/routes/cashierRoutes.ts`
- Create: `server/routes/kitchenRoutes.ts`
- Create: `server/routes/reportRoutes.ts`
- Create: `server/routes/index.ts`
- Delete: `server/routes/apiRoutes.ts`
- Modify: `server/app.ts`
- Modify: `tests/helpers.ts`, `tests/01-migrations-and-seed.test.ts`, `tests/04-reports-and-excel.test.ts`, `tests/05-e2e-concurrency-and-restart.test.ts`
- Modify: `tests/06-auth-rbac-idor-security.test.ts`

**Interfaces:**
- Consumes: Task 1–3 services, middleware, and validators.
- Produces:
  - `createApp(db, options?: { staticClientDir?: string; loginRateLimit?: { maxAttempts?: number; windowMs?: number } })`
  - `createAuthenticatedClient(baseUrl, username, password)` in `tests/helpers.ts`

- [ ] **Step 1: Create modular domain routers in `server/routes/`**
  Implement `authRoutes`, `systemRoutes`, `inventoryRoutes`, `shiftRoutes`, `cashierRoutes`, `kitchenRoutes`, `reportRoutes`, and compose them in `server/routes/index.ts` with `requireAuth` and `requireRole` per the RBAC matrix, forcing actor display names/IDs from `req.user` (anti-spoofing) and using strict validators from `server/utils/validation.ts`.

- [ ] **Step 2: Update `server/app.ts` and remove `server/routes/apiRoutes.ts`**
  Disable `x-powered-by`, attach `securityHeadersMiddleware()`, pass configurable `loginRateLimit` option to `createApiRouter(db, options)`.

- [ ] **Step 3: Update `tests/helpers.ts` and existing HTTP tests (`01`, `04`, `05`)**
  Add `createAuthenticatedClient` cookie-jar helper and authenticate HTTP calls in existing tests while keeping all existing assertions intact.

- [ ] **Step 4: Expand `tests/06-auth-rbac-idor-security.test.ts`**
  Add end-to-end HTTP tests for: unauthenticated `401`, login cookie flags (`HttpOnly`, `SameSite=Lax`), `/api/auth/me`, logout revocation, invalid password `401`, login rate limit `429`, RBAC `403` for `cashier` & `kitchen`, Anti-IDOR (`kasir2` blocked `403` closing `kasir1`'s shift, blocked `404` reading/paying `kasir1`'s order, `owner` allowed), anti-spoofing actor names, security headers, and invalid query param/date `400`.

- [ ] **Step 5: Run typecheck and full test suite**
  Run: `npm.cmd run typecheck && npm.cmd test`
  Expected: All 6 test files PASS.

- [ ] **Step 6: Commit**
  `git commit -m "refactor(api): split domain routers, enforce RBAC/anti-IDOR, and add security test suite"`

---

### Task 5: Frontend Login Page, Role-Aware Shell & Server-Derived Identity UI

**Files:**
- Create: `client/src/pages/LoginPage.tsx`
- Modify: `client/src/api/client.ts`
- Modify: `client/src/App.tsx`
- Modify: `client/src/pages/InventoryPage.tsx`
- Modify: `client/src/pages/ShiftPage.tsx`
- Modify: `client/src/pages/CashierPage.tsx`
- Modify: `client/src/pages/KitchenPage.tsx`
- Modify: `client/src/styles/app.css`

**Interfaces:**
- Consumes: `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, role-protected `/api/*` endpoints.
- Produces: Complete role-aware frontend with `LoginPage` and sidebar profile/logout controls.

- [ ] **Step 1: Update `client/src/api/client.ts`**
  Add `UserRole`, `AuthUser`, `api.login`, `api.logout`, `api.getMe`, and `credentials: 'same-origin'` on `fetch`.

- [ ] **Step 2: Create `client/src/pages/LoginPage.tsx` and styles in `client/src/styles/app.css`**
  Build clean Alabaster & Deep Burgundy login card with username/password form, Indonesian validation errors, and 4 one-click Demo Account buttons (`Owner`, `Kasir 1`, `Kasir 2`, `Kitchen`).

- [ ] **Step 3: Update `client/src/App.tsx` and pages (`InventoryPage`, `ShiftPage`, `CashierPage`, `KitchenPage`)**
  Check `/api/auth/me` on mount, render `LoginPage` when unauthenticated, filter `NAV_ITEMS` and Reset Demo button by `user.role`, render logged-in user card + Logout button in sidebar, and replace manual staff alias text inputs with read-only display of `currentUser.displayName` (and hide receipt/transfer forms when role lacks permission).

- [ ] **Step 4: Run typecheck, tests, and production build**
  Run: `npm.cmd run typecheck && npm.cmd test && npm.cmd run build`
  Expected: PASS with clean Vite + tsc build.

- [ ] **Step 5: Commit**
  `git commit -m "feat(ui): add LoginPage, role-aware navigation, and session-backed staff identity"`

---

### Task 6: Live Demo, Portfolio Polish (Screenshots, English `README.md`, `LICENSE`) & Final Verification

**Files:**
- Create: `docs/screenshots/login.png`, `docs/screenshots/cashier.png`, `docs/screenshots/inventory.png`, `docs/screenshots/kitchen.png`, `docs/screenshots/report.png`
- Create: `LICENSE`
- Modify: `README.md`
- Modify: `package.json`

- [ ] **Step 1: Start rebuilt production server and demo upgraded UI in browser**
  Restart the local production server (`http://127.0.0.1:3001`), verify LoginPage, role switching (`owner`, `kasir1`, `kitchen`), and capture crisp desktop screenshots into `docs/screenshots/`.

- [ ] **Step 2: Write English portfolio-grade `README.md`, add MIT `LICENSE`, update `package.json`**
  Include CI badge, tech badges, embedded screenshots, Mermaid architecture diagram, Security & RBAC/Anti-IDOR highlights, demo credentials table, synced 65-menu/27-ingredient overview, and full test suite summary (`01`–`06`).

- [ ] **Step 3: Run full CI-equivalent verification**
  Run: `npm.cmd run typecheck && npm.cmd run db:migrate && npm.cmd run db:seed && npm.cmd test && npm.cmd run build`
  Expected: All commands exit 0 with zero errors.

- [ ] **Step 4: Commit & present live demo to user**
  `git commit -m "docs(portfolio): add English README, UI screenshots, architecture diagram, and MIT license"`
