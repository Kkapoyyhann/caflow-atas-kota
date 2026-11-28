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
