export interface SqlMigration {
  readonly version: string;
  readonly sql: string;
}

/**
 * Bundled SQL migrations so both local execution and Vercel serverless
 * deployments run identical schemas without relying on runtime .sql file paths.
 */
export const BUNDLED_MIGRATIONS: ReadonlyArray<SqlMigration> = [
  {
    version: '001_initial_inventory_and_catalog.sql',
    sql: `
CREATE TABLE IF NOT EXISTS ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'pcs')),
  low_stock_threshold INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_balances (
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  location TEXT NOT NULL CHECK (location IN ('warehouse', 'operations')),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (ingredient_id, location)
);

CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price_idr INTEGER NOT NULL CHECK (price_idr >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipe_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity_base INTEGER NOT NULL CHECK (quantity_base > 0),
  UNIQUE (menu_item_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_recipe_lines_menu ON recipe_lines(menu_item_id);
CREATE INDEX IF NOT EXISTS idx_recipe_lines_ingredient ON recipe_lines(ingredient_id);
`,
  },
  {
    version: '002_stock_movements.sql',
    sql: `
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_code TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt', 'transfer_out', 'transfer_in', 'sale_usage')),
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  location TEXT NOT NULL CHECK (location IN ('warehouse', 'operations')),
  delta_quantity INTEGER NOT NULL CHECK (delta_quantity != 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  recorded_by TEXT NOT NULL,
  receiving_section TEXT CHECK (receiving_section IS NULL OR receiving_section IN ('Barista', 'Kitchen')),
  notes TEXT,
  request_id TEXT,
  order_id INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (request_id, movement_type)
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at ON stock_movements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_reference ON stock_movements(reference_code);
CREATE INDEX IF NOT EXISTS idx_stock_movements_ingredient ON stock_movements(ingredient_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_sale_order_ingredient
  ON stock_movements(order_id, ingredient_id)
  WHERE movement_type = 'sale_usage';
`,
  },
  {
    version: '003_shifts_orders_payments_kitchen.sql',
    sql: `
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
  opened_by TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  opening_cash_idr INTEGER NOT NULL DEFAULT 0 CHECK (opening_cash_idr >= 0),
  closed_by TEXT,
  closed_at TEXT,
  actual_cash_idr INTEGER CHECK (actual_cash_idr IS NULL OR actual_cash_idr >= 0),
  closing_notes TEXT,
  closing_summary_json TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,
  shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
  cashier_alias TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'paid', 'failed', 'expired', 'cancelled')),
  total_idr INTEGER NOT NULL CHECK (total_idr >= 0),
  created_at TEXT NOT NULL,
  paid_at TEXT,
  cancelled_at TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  menu_code TEXT NOT NULL,
  menu_name TEXT NOT NULL,
  unit_price_idr INTEGER NOT NULL CHECK (unit_price_idr >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  subtotal_idr INTEGER NOT NULL CHECK (subtotal_idr >= 0),
  notes TEXT
);

CREATE TABLE IF NOT EXISTS order_recipe_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  ingredient_code TEXT NOT NULL,
  ingredient_name TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'pcs')),
  quantity_per_unit INTEGER NOT NULL CHECK (quantity_per_unit > 0),
  total_quantity_base INTEGER NOT NULL CHECK (total_quantity_base > 0)
);

CREATE TABLE IF NOT EXISTS stock_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity_base INTEGER NOT NULL CHECK (quantity_base > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'consumed', 'released')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (order_id, ingredient_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'cancelled')),
  method TEXT CHECK (method IS NULL OR method IN ('cash', 'transfer', 'qris')),
  amount_idr INTEGER NOT NULL CHECK (amount_idr >= 0),
  cash_received_idr INTEGER CHECK (cash_received_idr IS NULL OR cash_received_idr >= 0),
  change_idr INTEGER CHECK (change_idr IS NULL OR change_idr >= 0),
  is_simulated INTEGER NOT NULL DEFAULT 1 CHECK (is_simulated = 1),
  created_at TEXT NOT NULL,
  paid_at TEXT,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS kitchen_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_number TEXT NOT NULL UNIQUE,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'preparing', 'ready', 'completed')),
  created_at TEXT NOT NULL,
  waiting_at TEXT NOT NULL,
  preparing_at TEXT,
  preparing_by TEXT,
  ready_at TEXT,
  ready_by TEXT,
  completed_at TEXT,
  completed_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
CREATE INDEX IF NOT EXISTS idx_reservations_ingredient_status ON stock_reservations(ingredient_id, status);
CREATE INDEX IF NOT EXISTS idx_kitchen_tickets_status ON kitchen_tickets(status);
`,
  },
  {
    version: '004_users_sessions_and_ownership.sql',
    sql: `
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
`,
  },
];
