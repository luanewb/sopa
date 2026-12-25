-- SOPA POS v2.0.0 — Suno.vn UI & System Overhaul Schema Extensions
-- Strictly additive & backwards-compatible; keeps all 0002 FTS5 & stats triggers intact.

-- 1. Products extensions
ALTER TABLE products ADD COLUMN max_stock REAL NOT NULL DEFAULT 100;
ALTER TABLE products ADD COLUMN allow_negative_stock INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN show_on_pos INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN last_sold_at TEXT;

-- 2. Orders extensions (channels & workflow statuses)
ALTER TABLE orders ADD COLUMN order_channel TEXT NOT NULL DEFAULT 'pos';
ALTER TABLE orders ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'completed';

-- 3. Customers extensions
ALTER TABLE customers ADD COLUMN group_id TEXT;
ALTER TABLE customers ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN gender TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN dob TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN id_card TEXT NOT NULL DEFAULT '';

-- 4. Promotions extensions
ALTER TABLE promotions ADD COLUMN code TEXT NOT NULL DEFAULT '';
ALTER TABLE promotions ADD COLUMN apply_scope TEXT NOT NULL DEFAULT 'order';
ALTER TABLE promotions ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN require_code INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN rules_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE promotions ADD COLUMN notes TEXT NOT NULL DEFAULT '';

-- 5. Store settings extensions
ALTER TABLE store_settings ADD COLUMN store_code TEXT NOT NULL DEFAULT 'CN01';
ALTER TABLE store_settings ADD COLUMN representative TEXT NOT NULL DEFAULT '';
ALTER TABLE store_settings ADD COLUMN website TEXT NOT NULL DEFAULT '';
ALTER TABLE store_settings ADD COLUMN industry TEXT NOT NULL DEFAULT 'Siêu thị mini / Tạp hóa';
ALTER TABLE store_settings ADD COLUMN sales_config_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE store_settings ADD COLUMN print_templates_json TEXT NOT NULL DEFAULT '{}';

-- 6. New tables
CREATE TABLE IF NOT EXISTS customer_groups (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stocktake_sessions (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  total_items INTEGER NOT NULL DEFAULT 0,
  total_diff REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  balanced_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  balanced_at TEXT
);

CREATE TABLE IF NOT EXISTS stocktake_items (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES stocktake_sessions(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  system_qty REAL NOT NULL DEFAULT 0,
  actual_qty REAL NOT NULL DEFAULT 0,
  diff_qty REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 7. Indexes for new filters & screens
CREATE INDEX IF NOT EXISTS idx_orders_channel_status ON orders(order_channel, workflow_status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stocktake_sessions_created_at ON stocktake_sessions(created_at DESC);
