-- 004_users_sessions_and_ownership.sql
-- Adds authenticated user accounts, server-backed HTTP session storage,
-- and user ownership columns on shifts and orders for anti-IDOR enforcement.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier', 'kitchen', 'warehouse')),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

ALTER TABLE shifts ADD COLUMN opened_by_user_id INTEGER REFERENCES users(id);
ALTER TABLE shifts ADD COLUMN closed_by_user_id INTEGER REFERENCES users(id);
ALTER TABLE orders ADD COLUMN created_by_user_id INTEGER REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_shifts_opened_by_user ON shifts(opened_by_user_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_by_user ON orders(created_by_user_id);
