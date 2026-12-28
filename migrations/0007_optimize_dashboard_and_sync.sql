-- SOPA POS v2.0.21 — Optimize D1 reads for Dashboard stats cache & disposal movements
ALTER TABLE store_stats ADD COLUMN dashboard_cache_json TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_stock_movements_disposal_created
  ON stock_movements(created_at)
  WHERE movement_type = 'disposal';
