-- SOPA POS v0.1.0 — Full Database Schema for Phases 1 to 5
PRAGMA foreign_keys = ON;

-- 1. Store settings (singleton row id = 1)
CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_name TEXT NOT NULL DEFAULT 'Siêu thị Mini SOPA',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  business_type TEXT NOT NULL DEFAULT 'hkd' CHECK (business_type IN ('hkd', 'company')),
  vat_included_in_price INTEGER NOT NULL DEFAULT 1,
  paper_size TEXT NOT NULL DEFAULT 'K80' CHECK (paper_size IN ('K80', 'K58')),
  receipt_header TEXT NOT NULL DEFAULT 'HÓA ĐƠN BÁN HÀNG',
  receipt_footer TEXT NOT NULL DEFAULT 'Cảm ơn quý khách & hẹn gặp lại!',
  bank_code TEXT NOT NULL DEFAULT '',
  bank_account TEXT NOT NULL DEFAULT '',
  bank_owner TEXT NOT NULL DEFAULT '',
  points_earn_rate INTEGER NOT NULL DEFAULT 10000,
  points_redeem_value INTEGER NOT NULL DEFAULT 1000,
  einvoice_provider TEXT NOT NULL DEFAULT '',
  einvoice_config_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT OR IGNORE INTO store_settings (id, store_name) VALUES (1, 'Siêu thị Mini SOPA');

-- 2. Users & RBAC
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'warehouse', 'cashier')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 3. Auth sessions (stores SHA-256 hash of random token)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 4. Product categories
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 5. Products
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  brand TEXT NOT NULL DEFAULT '',
  base_unit TEXT NOT NULL DEFAULT 'Cái',
  cost_price INTEGER NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL DEFAULT 8,
  min_stock REAL NOT NULL DEFAULT 5,
  track_batch INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 6. Product multi-units & barcodes
CREATE TABLE IF NOT EXISTS product_units (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_name TEXT NOT NULL,
  conversion_rate REAL NOT NULL DEFAULT 1,
  barcode TEXT UNIQUE,
  sell_price INTEGER NOT NULL DEFAULT 0,
  is_base INTEGER NOT NULL DEFAULT 0
);

-- 7. Inventory batches (FEFO & expiry tracking)
CREATE TABLE IF NOT EXISTS inventory_batches (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  batch_code TEXT NOT NULL,
  expiry_date TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  cost_price INTEGER NOT NULL DEFAULT 0,
  received_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 8. Customers
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  debt INTEGER NOT NULL DEFAULT 0,
  total_spent INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 9. Suppliers
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  tax_code TEXT NOT NULL DEFAULT '',
  debt INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 10. Cashier shifts
CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_cash INTEGER NOT NULL DEFAULT 0,
  expected_cash INTEGER NOT NULL DEFAULT 0,
  actual_cash INTEGER,
  cash_diff INTEGER,
  total_sales INTEGER NOT NULL DEFAULT 0,
  total_cash_sales INTEGER NOT NULL DEFAULT 0,
  total_transfer_sales INTEGER NOT NULL DEFAULT 0,
  total_card_sales INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  notes TEXT NOT NULL DEFAULT ''
);

-- 11. Sales & return orders
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_code TEXT UNIQUE NOT NULL,
  order_type TEXT NOT NULL DEFAULT 'sale' CHECK (order_type IN ('sale', 'return')),
  original_order_id TEXT REFERENCES orders(id),
  customer_id TEXT REFERENCES customers(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  shift_id TEXT REFERENCES shifts(id),
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  points_used INTEGER NOT NULL DEFAULT 0,
  points_discount INTEGER NOT NULL DEFAULT 0,
  vat_amount INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL DEFAULT 0,
  paid_cash INTEGER NOT NULL DEFAULT 0,
  paid_transfer INTEGER NOT NULL DEFAULT 0,
  paid_card INTEGER NOT NULL DEFAULT 0,
  change_amount INTEGER NOT NULL DEFAULT 0,
  debt_amount INTEGER NOT NULL DEFAULT 0,
  points_earned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled', 'refunded')),
  einvoice_status TEXT NOT NULL DEFAULT 'none',
  einvoice_number TEXT NOT NULL DEFAULT '',
  einvoice_cqt_code TEXT NOT NULL DEFAULT '',
  einvoice_lookup_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 12. Order line items
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  unit_id TEXT REFERENCES product_units(id),
  unit_name TEXT NOT NULL,
  conversion_rate REAL NOT NULL DEFAULT 1,
  quantity REAL NOT NULL,
  base_quantity REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  cost_price INTEGER NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL DEFAULT 0,
  vat_amount INTEGER NOT NULL DEFAULT 0,
  line_total INTEGER NOT NULL,
  batch_id TEXT REFERENCES inventory_batches(id)
);

-- 13. Purchase orders (inbound from suppliers)
CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  po_code TEXT UNIQUE NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  vat_amount INTEGER NOT NULL DEFAULT 0,
  total_amount INTEGER NOT NULL DEFAULT 0,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  debt_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('draft', 'completed', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 14. Purchase order line items
CREATE TABLE IF NOT EXISTS purchase_order_items (
  id TEXT PRIMARY KEY,
  purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  unit_id TEXT REFERENCES product_units(id),
  unit_name TEXT NOT NULL,
  conversion_rate REAL NOT NULL DEFAULT 1,
  quantity REAL NOT NULL,
  base_quantity REAL NOT NULL,
  unit_cost INTEGER NOT NULL,
  vat_rate REAL NOT NULL DEFAULT 0,
  vat_amount INTEGER NOT NULL DEFAULT 0,
  line_total INTEGER NOT NULL,
  batch_code TEXT NOT NULL DEFAULT '',
  expiry_date TEXT,
  batch_id TEXT REFERENCES inventory_batches(id)
);

-- 15. Stock movement ledger
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  batch_id TEXT REFERENCES inventory_batches(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'sale', 'return', 'adjust', 'disposal')),
  quantity_change REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  reference_id TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- 16. Promotions
CREATE TABLE IF NOT EXISTS promotions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  promo_type TEXT NOT NULL CHECK (promo_type IN ('percent', 'fixed')),
  value INTEGER NOT NULL DEFAULT 0,
  min_order_amount INTEGER NOT NULL DEFAULT 0,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- 17. Cashbook transactions (income / expenses / operating fees)
CREATE TABLE IF NOT EXISTS cashbook_transactions (
  id TEXT PRIMARY KEY,
  tx_code TEXT UNIQUE NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('income', 'expense')),
  category TEXT NOT NULL DEFAULT 'khac',
  amount INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'transfer', 'card')),
  reference_id TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id),
  tx_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_product_units_barcode ON product_units(barcode);
CREATE INDEX IF NOT EXISTS idx_product_units_product ON product_units(product_id);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_batches_product_expiry ON inventory_batches(product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_po_items_po ON purchase_order_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_cashbook_tx_date ON cashbook_transactions(tx_date);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
