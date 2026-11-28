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
