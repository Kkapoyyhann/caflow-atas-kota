# Caflow — Cafe Operations, Atomic Inventory & POS Platform

[![Caflow CI](https://github.com/Kkapoyyhann/caflow-atas-kota/actions/workflows/ci.yml/badge.svg)](https://github.com/Kkapoyyhann/caflow-atas-kota/actions/workflows/ci.yml)
![Node.js 24](https://img.shields.io/badge/Node.js-%3E%3D24.0.0-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)

**Caflow** is a fullstack TypeScript web application built for **Atas Kota Coffee & Space** (Patemon, Gunungpati, Semarang — field study & interview on **14 November 2026**) as a university software engineering portfolio project. It unifies **warehouse stock receiving**, **bar/kitchen operational inventory**, **POS checkout & simulated payments**, **kitchen ticket queues**, **cashier shift reconciliation**, and **WIB (`Asia/Jakarta`) daily/monthly Excel reporting** into a single auditable transactional flow.

> **Simulated Dataset Notice:** All menu catalogs (**64 Atas Kota GoFood menu items + 1 demo fixture = 65 menus**), ingredient definitions (**27 ingredients**), recipes, stock balances, staff demo accounts, and simulated payment transactions are synthetic demonstration data — no real confidential business records are stored in this repository.

---

## Interface Preview

| Role-Based Login (`HttpOnly` Session Auth) | Cashier POS (Role-Filtered & Session-Backed Identity) |
| :---: | :---: |
| ![Caflow Login Page](docs/screenshots/login.png) | ![Caflow Cashier View](docs/screenshots/cashier.png) |

---

## Engineering & Security Highlights

Caflow was designed and hardened around real-world backend and fullstack engineering challenges:

- **Stateful `HttpOnly` Session Authentication + `scrypt` Hashing (Zero Extra Auth Dependencies):**
  - Passwords are salted and hashed with Node 24's built-in `crypto.scrypt` and verified with `crypto.timingSafeEqual`.
  - Sessions store only SHA-256 token hashes in SQLite (`sessions`) and issue `HttpOnly; SameSite=Lax` cookies — resistant to `localStorage` XSS token theft, supporting instant logout/revocation and native cookie auth for `.xlsx` report downloads.
- **Server-Enforced RBAC & Anti-IDOR (Broken Access Control Protection):**
  - Every `/api/*` endpoint (except `/api/health` and `/api/auth/login`) enforces `requireAuth` and `requireRole(...)` on the server — never relying solely on frontend UI hiding.
  - **Object-Level Ownership (Anti-IDOR):** `shifts` and `orders` store `opened_by_user_id` / `created_by_user_id`. A cashier (`kasir2`) attempting to close another cashier's (`kasir1`) shift is rejected with `403 SHIFT_OWNERSHIP_DENIED`, and attempting to read or pay another cashier's order returns `404 ORDER_NOT_FOUND` (anti-enumeration).
  - **Anti-Spoofing:** Actor names (`openedBy`, `closedBy`, `cashierAlias`, `recordedBy`, `actedBy`) are derived exclusively from the authenticated server session, ignoring spoofed request body fields.
- **Atomic Concurrency, Idempotency & Void Transparency:**
  - Stock transfers, checkouts, and payment confirmations execute inside SQLite `BEGIN IMMEDIATE` transactions with `CHECK (quantity >= 0)` constraints and `requestId` idempotency keys.
  - Two concurrent checkouts racing for the final available serving are guaranteed to produce exactly one `201 Created` and one `409 Conflict` without negative stock.
  - Cancelled, failed, or expired orders immediately release reserved stock back to operations with `Rp0` gross sales, while still surfacing `cancelledOrFailedOrderCount` in both Shift summaries and Owner daily/monthly reports for audit transparency.
- **Security Hardening & Clean Code:**
  - Baseline security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `x-powered-by` disabled), sliding-window IP login rate limiter (`429 Too Many Requests`), strict positive-integer & `YYYY-MM-DD` date validation, modular domain routers (`server/routes/*`), and batched SQL hydration in `kitchenService.ts` (eliminating N+1 queries).

---

## Architecture Overview

```mermaid
flowchart LR
  UI["React 19 + Vite SPA\n(Role-Aware UI)"] -->|"HttpOnly Session Cookie\nJSON / XLSX"| MW["Express 4 API\nSecurity Headers · Rate Limit\nrequireAuth · requireRole"]
  MW --> Routes["Modular Domain Routers\nauth · inventory · shift\ncashier · kitchen · report"]
  Routes --> Services["Transactional Services\nAnti-IDOR Ownership\nBEGIN IMMEDIATE · Idempotency"]
  Services --> DB[("SQLite (node:sqlite)\nVersioned Migrations 001–004")]
  Services --> XLSX["ExcelJS Workbook\nDaily & Monthly .xlsx"]
```

### Role-Based Access Control (RBAC) Matrix

| Capability / Endpoint Group | `owner` | `warehouse` | `cashier` | `kitchen` | Ownership / Notes |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Inventory & Movements (Read) | Yes | Yes | Yes | Yes | Operational stock & available servings |
| Warehouse Stock Receiving (`POST /api/inventory/receipts`) | Yes | Yes | No | No | Restricted to Owner & Warehouse Staff (`RCV`) |
| Warehouse → Operations Transfer (`POST /api/inventory/transfers`) | Yes | Yes | No | Yes | Attributed to `Barista` or `Kitchen` (`TRF`) |
| Shifts (`GET/POST /api/shifts*`) | Yes | No | Yes | No | **Anti-IDOR:** Cashiers can only close their own shift (`403`) |
| POS Checkout & Payments (`GET/POST /api/orders*`, `/payments*`) | Yes | No | Yes | No | **Anti-IDOR:** Cashiers only see/pay own orders (`404` anti-enumeration) |
| Kitchen Queue Advance (`PATCH /api/kitchen/tickets/:id/advance`) | Yes | No | No | Yes | Cashiers have read-only queue visibility |
| Daily/Monthly Reports & `.xlsx` Exports (`/api/reports/*`) | Yes | No | No | No | Strictly owner-only financial reporting |
| Reset Demo Dataset (`POST /api/demo/reset`) | Yes | No | No | No | Preserves seeded users & active sessions |

---

## Demo Accounts

Five demo accounts across **4 roles** (`owner`, `warehouse`, `cashier`, `kitchen`) are idempotently seeded for immediate local testing (also available as one-click buttons on the Login screen):

| Username | Password | Role | Display Name | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `owner` | `caflow-owner` | `owner` | Rina (Owner) | Full access: Reports, Excel export, Warehouse, POS, Kitchen, Demo Reset |
| `gudang` | `caflow-gudang` | `warehouse` | Dimas (Staf Gudang) | Warehouse stock receiving (`RCV`) & warehouse-to-operations transfers (`TRF`) |
| `kasir1` | `caflow-kasir` | `cashier` | Budi (Kasir 1) | Primary cashier for shifts, checkout & simulated payments |
| `kasir2` | `caflow-kasir` | `cashier` | Sari (Kasir 2) | Second cashier to test/verify Anti-IDOR across shifts & orders |
| `kitchen` | `caflow-kitchen` | `kitchen` | Dina (Barista & Kitchen) | Kitchen ticket progression & warehouse-to-operations transfers |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Runtime** | Node.js `>= 20.0.0` (built-in `node:crypto`, `node:test`) |
| **Frontend** | React 19, TypeScript 5.8, Vite 6, custom CSS (*Alabaster & Deep Burgundy*), self-hosted fonts (`Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono`) |
| **Backend** | Express 4 (modular domain routers, centralized error handling, single-process local build & Vercel serverless `api/index.ts`) |
| **Database** | libSQL / SQLite (`@libsql/client`): local `data/caflow.sqlite` file offline or cloud **Turso** (`TURSO_DATABASE_URL`) in production, parameterized SQL, foreign keys, `CHECK` constraints, bundled versioned migrations (`001`–`004`) |
| **Reporting** | `exceljs` for WIB daily detail, daily summary, and monthly recap `.xlsx` workbooks |
| **Testing & CI** | `node:test` + `tsx` against isolated temporary SQLite databases, automated in GitHub Actions |

---

## Project Structure

```text
caflow-atas-kota/
├── client/                         # React 19 + TypeScript + Vite frontend
│   └── src/
│       ├── api/                    # Typed HTTP client (same-origin cookie auth)
│       ├── components/             # Shared UI components (Modal, SVG icons)
│       ├── pages/                  # LoginPage, InventoryPage, CashierPage, KitchenPage, ShiftPage, ReportPage
│       └── styles/                 # Alabaster & Deep Burgundy responsive stylesheet
├── server/                         # Express 4 API, SQLite migrations & business services
│   ├── db/
│   │   ├── connection.ts           # node:sqlite connection & BEGIN IMMEDIATE helper
│   │   ├── migrate.ts              # Versioned SQL migration runner
│   │   ├── migrations/             # 001–004 schema (inventory, movements, POS, users/sessions/ownership)
│   │   └── seed.ts                 # Idempotent demo seed (65 menus, 27 ingredients, 5 demo users)
│   ├── middleware/                 # authMiddleware (requireAuth/requireRole), securityMiddleware (headers/rate limit)
│   ├── routes/                     # Modular routers: auth, system, inventory, shift, cashier, kitchen, report
│   ├── services/                   # Transactional business logic + Excel export + authService
│   └── utils/                      # Strict validators, unit conversion, WIB time helpers, reference codes, errors
├── tests/                          # 6 integration, concurrency, Excel & security test suites
├── docs/                           # UI screenshots
└── .github/workflows/ci.yml        # GitHub Actions CI (typecheck, migrations/seed, tests, build)
```

---

## Getting Started Locally

> **Windows PowerShell Note:** If `npm` is blocked by PowerShell Execution Policy, use `npm.cmd` (as shown below). On macOS/Linux/Git Bash, use `npm`.

```powershell
# 1. Install dependencies from lockfile
npm.cmd ci

# 2. Apply SQLite migrations (001–004)
npm.cmd run db:migrate

# 3. Seed simulated catalog (65 menus, 27 ingredients) and 5 demo accounts across 4 roles
npm.cmd run db:seed

# 4. Run development mode (API on localhost:3001 + Vite UI on localhost:5173)
npm.cmd run dev
```

Open **`http://127.0.0.1:5173`** in your browser and sign in with any demo account.

To run the single-process production build:

```powershell
npm.cmd run build
npm.cmd start
```

Then open **`http://127.0.0.1:3001`**. By default the server binds strictly to `127.0.0.1`. Database location can be configured via `CAFLOW_DB_PATH` (or `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` for Turso cloud; see `.env.example`).

### Deploying to Vercel + Turso (Free Tier)

1. Create a free SQLite database on [Turso](https://turso.tech) and generate a **Read & Write** token.
2. Import this repository in [Vercel](https://vercel.com) (`vercel.json` builds the Vite SPA to `dist/client` and routes `/api/*` to `api/index.ts`).
3. Set two Environment Variables in Vercel Project Settings:
   - `TURSO_DATABASE_URL` (`libsql://...`)
   - `TURSO_AUTH_TOKEN`
4. Click **Deploy** — on first request, `api/index.ts` automatically runs migrations (`001`–`004`) and idempotently seeds the simulated catalog & 5 demo accounts.

---

## Testing & Verification

```powershell
# TypeScript typecheck (server & client)
npm.cmd run typecheck

# Run all 6 integration, concurrency, Excel, and security test suites
npm.cmd test

# Build production server and client bundles
npm.cmd run build
```

Test suite coverage in `tests/`:
- `01-migrations-and-seed.test.ts` — Idempotent migrations & seeding, demo reset, and restart persistence.
- `02-inventory-transfer.test.ts` — Warehouse-to-operations transfers, `requestId` idempotency, insufficient stock rejection, unit conversions (`kg`/`L`), and fractional `pcs` rejection.
- `03-cashier-payment-kitchen.test.ts` — Atomic checkout reservations, pending-payment shift close blocking, idempotent payment confirmation, failed payment reservation release, kitchen status transitions, and permanent shift close snapshots.
- `04-reports-and-excel.test.ts` — WIB date bucketing across midnight boundaries (`00:05 WIB`), separation of transfers vs. recipe usage, and `.xlsx` cell verification via `exceljs`.
- `05-e2e-concurrency-and-restart.test.ts` — Full authenticated HTTP workflow, parallel checkout race for the last available portion (`201` vs. `409`), and session + data persistence across server restart.
- `06-auth-rbac-idor-security.test.ts` — `scrypt` password hashing, `HttpOnly; SameSite=Lax` cookies, session expiry & instant logout revocation, 4-role RBAC (`owner`, `warehouse`, `cashier`, `kitchen`), Anti-IDOR across `kasir1` & `kasir2` (`403` shift close, `404` anti-enumeration order access/payment), void/cancelled order transparency, anti-spoofing actor names, strict security headers (CSP, HSTS, `Cache-Control: no-store`), same-origin CSRF guard (`403`), strict query/date validation (`400`), and login rate limiting (`429`).

---

## Scope & Limitations

- **Simulated Payments:** Cash, Transfer, and QRIS flows are simulated for operational/inventory verification and are not connected to a live payment gateway or EDC terminal.
- **Financial Metrics:** Reports track gross sales (omzet) and recipe ingredient consumption; COGS/HPP, purchase cost, operating expenses, taxes, and net profit are outside the current scope.
- **Deployment Model:** Supports both single-node local execution (`file:data/caflow.sqlite` on `127.0.0.1`) and serverless cloud deployment on **Vercel + Turso** (`@libsql/client`).

---

## Credits & Attribution

Developed for **Atas Kota Coffee & Space** (Patemon, Gunungpati, Semarang) as a **Sistem Informasi Manajemen** group project (*Teknik Informatika, Universitas Negeri Semarang — UNNES 2026*) and hardened with `HttpOnly` session auth, 4-role RBAC, anti-IDOR ownership checks, CSRF/CSP security headers, void transparency, and Vercel + Turso cloud support.

All Rights Reserved — shared for educational and portfolio review purposes.
