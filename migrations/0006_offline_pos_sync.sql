-- SOPA POS v2.0.19 — Offline POS sync support (idempotent client_order_id + delta sync indexes & triggers)

-- 1. Idempotent offline order identifier
ALTER TABLE orders ADD COLUMN client_order_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_client_order_id
  ON orders(client_order_id) WHERE client_order_id IS NOT NULL;

-- 2. Indexes for fast delta sync queries
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products(updated_at);
CREATE INDEX IF NOT EXISTS idx_customers_updated_at ON customers(updated_at);

-- 3. Recreate batch triggers so inventory changes also bump products.updated_at for delta sync
DROP TRIGGER IF EXISTS trg_batches_after_insert;
CREATE TRIGGER trg_batches_after_insert
AFTER INSERT ON inventory_batches
BEGIN
  UPDATE products
  SET stock_qty = stock_qty + NEW.quantity,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = NEW.product_id;
END;

DROP TRIGGER IF EXISTS trg_batches_after_update;
CREATE TRIGGER trg_batches_after_update
AFTER UPDATE OF quantity ON inventory_batches
BEGIN
  UPDATE products
  SET stock_qty = stock_qty + (NEW.quantity - OLD.quantity),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = NEW.product_id;
END;

DROP TRIGGER IF EXISTS trg_batches_after_delete;
CREATE TRIGGER trg_batches_after_delete
AFTER DELETE ON inventory_batches
BEGIN
  UPDATE products
  SET stock_qty = stock_qty - OLD.quantity,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = OLD.product_id;
END;
