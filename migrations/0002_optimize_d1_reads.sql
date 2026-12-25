-- SOPA POS v1.0.4 — Optimize D1 row reads with FTS5, suffix indexes, denormalized stock & stats triggers

-- 1. Add denormalized columns
ALTER TABLE products ADD COLUMN stock_qty REAL NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN sku_rev TEXT NOT NULL DEFAULT '';
ALTER TABLE product_units ADD COLUMN barcode_rev TEXT;
ALTER TABLE categories ADD COLUMN product_count INTEGER NOT NULL DEFAULT 0;

-- 2. Single-row store stats table for instant counts
CREATE TABLE IF NOT EXISTS store_stats (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active_products_count INTEGER NOT NULL DEFAULT 0,
  low_stock_products_count INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO store_stats (id, active_products_count, low_stock_products_count) VALUES (1, 0, 0);

-- 3. Backfill products.stock_qty and products.sku_rev in ONE pass (minimizes rows_written)
UPDATE products
SET stock_qty = COALESCE((SELECT SUM(b.quantity) FROM inventory_batches b WHERE b.product_id = products.id), 0),
    sku_rev = (
    CASE WHEN length(sku) >= 1 THEN substr(lower(sku), -1, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 2 THEN substr(lower(sku), -2, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 3 THEN substr(lower(sku), -3, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 4 THEN substr(lower(sku), -4, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 5 THEN substr(lower(sku), -5, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 6 THEN substr(lower(sku), -6, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 7 THEN substr(lower(sku), -7, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 8 THEN substr(lower(sku), -8, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 9 THEN substr(lower(sku), -9, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 10 THEN substr(lower(sku), -10, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 11 THEN substr(lower(sku), -11, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 12 THEN substr(lower(sku), -12, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 13 THEN substr(lower(sku), -13, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 14 THEN substr(lower(sku), -14, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 15 THEN substr(lower(sku), -15, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 16 THEN substr(lower(sku), -16, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 17 THEN substr(lower(sku), -17, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 18 THEN substr(lower(sku), -18, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 19 THEN substr(lower(sku), -19, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 20 THEN substr(lower(sku), -20, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 21 THEN substr(lower(sku), -21, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 22 THEN substr(lower(sku), -22, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 23 THEN substr(lower(sku), -23, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 24 THEN substr(lower(sku), -24, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 25 THEN substr(lower(sku), -25, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 26 THEN substr(lower(sku), -26, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 27 THEN substr(lower(sku), -27, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 28 THEN substr(lower(sku), -28, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 29 THEN substr(lower(sku), -29, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 30 THEN substr(lower(sku), -30, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 31 THEN substr(lower(sku), -31, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 32 THEN substr(lower(sku), -32, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 33 THEN substr(lower(sku), -33, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 34 THEN substr(lower(sku), -34, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 35 THEN substr(lower(sku), -35, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 36 THEN substr(lower(sku), -36, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 37 THEN substr(lower(sku), -37, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 38 THEN substr(lower(sku), -38, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 39 THEN substr(lower(sku), -39, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 40 THEN substr(lower(sku), -40, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 41 THEN substr(lower(sku), -41, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 42 THEN substr(lower(sku), -42, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 43 THEN substr(lower(sku), -43, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 44 THEN substr(lower(sku), -44, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 45 THEN substr(lower(sku), -45, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 46 THEN substr(lower(sku), -46, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 47 THEN substr(lower(sku), -47, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 48 THEN substr(lower(sku), -48, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 49 THEN substr(lower(sku), -49, 1) ELSE '' END ||
    CASE WHEN length(sku) >= 50 THEN substr(lower(sku), -50, 1) ELSE '' END
    );

-- 4. Backfill product_units.barcode_rev for non-empty barcodes
UPDATE product_units
SET barcode_rev = (
    CASE WHEN length(barcode) >= 1 THEN substr(lower(barcode), -1, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 2 THEN substr(lower(barcode), -2, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 3 THEN substr(lower(barcode), -3, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 4 THEN substr(lower(barcode), -4, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 5 THEN substr(lower(barcode), -5, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 6 THEN substr(lower(barcode), -6, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 7 THEN substr(lower(barcode), -7, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 8 THEN substr(lower(barcode), -8, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 9 THEN substr(lower(barcode), -9, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 10 THEN substr(lower(barcode), -10, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 11 THEN substr(lower(barcode), -11, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 12 THEN substr(lower(barcode), -12, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 13 THEN substr(lower(barcode), -13, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 14 THEN substr(lower(barcode), -14, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 15 THEN substr(lower(barcode), -15, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 16 THEN substr(lower(barcode), -16, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 17 THEN substr(lower(barcode), -17, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 18 THEN substr(lower(barcode), -18, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 19 THEN substr(lower(barcode), -19, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 20 THEN substr(lower(barcode), -20, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 21 THEN substr(lower(barcode), -21, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 22 THEN substr(lower(barcode), -22, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 23 THEN substr(lower(barcode), -23, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 24 THEN substr(lower(barcode), -24, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 25 THEN substr(lower(barcode), -25, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 26 THEN substr(lower(barcode), -26, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 27 THEN substr(lower(barcode), -27, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 28 THEN substr(lower(barcode), -28, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 29 THEN substr(lower(barcode), -29, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 30 THEN substr(lower(barcode), -30, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 31 THEN substr(lower(barcode), -31, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 32 THEN substr(lower(barcode), -32, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 33 THEN substr(lower(barcode), -33, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 34 THEN substr(lower(barcode), -34, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 35 THEN substr(lower(barcode), -35, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 36 THEN substr(lower(barcode), -36, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 37 THEN substr(lower(barcode), -37, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 38 THEN substr(lower(barcode), -38, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 39 THEN substr(lower(barcode), -39, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 40 THEN substr(lower(barcode), -40, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 41 THEN substr(lower(barcode), -41, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 42 THEN substr(lower(barcode), -42, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 43 THEN substr(lower(barcode), -43, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 44 THEN substr(lower(barcode), -44, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 45 THEN substr(lower(barcode), -45, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 46 THEN substr(lower(barcode), -46, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 47 THEN substr(lower(barcode), -47, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 48 THEN substr(lower(barcode), -48, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 49 THEN substr(lower(barcode), -49, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 50 THEN substr(lower(barcode), -50, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 51 THEN substr(lower(barcode), -51, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 52 THEN substr(lower(barcode), -52, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 53 THEN substr(lower(barcode), -53, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 54 THEN substr(lower(barcode), -54, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 55 THEN substr(lower(barcode), -55, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 56 THEN substr(lower(barcode), -56, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 57 THEN substr(lower(barcode), -57, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 58 THEN substr(lower(barcode), -58, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 59 THEN substr(lower(barcode), -59, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 60 THEN substr(lower(barcode), -60, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 61 THEN substr(lower(barcode), -61, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 62 THEN substr(lower(barcode), -62, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 63 THEN substr(lower(barcode), -63, 1) ELSE '' END ||
    CASE WHEN length(barcode) >= 64 THEN substr(lower(barcode), -64, 1) ELSE '' END
    )
WHERE barcode IS NOT NULL AND barcode != '';

-- 5. Backfill categories.product_count and store_stats
UPDATE categories
SET product_count = (SELECT COUNT(*) FROM products p WHERE p.category_id = categories.id AND p.is_active = 1);

UPDATE store_stats
SET active_products_count = (SELECT COUNT(*) FROM products WHERE is_active = 1),
    low_stock_products_count = (SELECT COUNT(*) FROM products WHERE is_active = 1 AND stock_qty <= min_stock)
WHERE id = 1;

-- 6. Create FTS5 virtual table for accent-insensitive full-text search
CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(
  name,
  sku,
  brand,
  content='products',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
INSERT INTO products_fts(products_fts) VALUES('rebuild');

-- 7. Performance indexes
CREATE INDEX IF NOT EXISTS idx_products_active_updated ON products(is_active, updated_at DESC, name COLLATE NOCASE ASC);
CREATE INDEX IF NOT EXISTS idx_products_active_category_updated ON products(is_active, category_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_low_stock ON products(updated_at DESC, name COLLATE NOCASE ASC) WHERE is_active = 1 AND stock_qty <= min_stock;
CREATE INDEX IF NOT EXISTS idx_products_sku_rev ON products(sku_rev);
CREATE INDEX IF NOT EXISTS idx_product_units_barcode_rev ON product_units(barcode_rev) WHERE barcode_rev IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_batches_expiry_active ON inventory_batches(expiry_date, created_at DESC) WHERE quantity > 0 AND expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_batches_in_stock_created ON inventory_batches(created_at DESC) WHERE quantity != 0;

-- 8. Triggers to keep stock_qty, store_stats, categories.product_count, and products_fts in sync
CREATE TRIGGER IF NOT EXISTS trg_batches_after_insert
AFTER INSERT ON inventory_batches
BEGIN
  UPDATE products SET stock_qty = stock_qty + NEW.quantity WHERE id = NEW.product_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_batches_after_update
AFTER UPDATE OF quantity ON inventory_batches
BEGIN
  UPDATE products SET stock_qty = stock_qty + (NEW.quantity - OLD.quantity) WHERE id = NEW.product_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_batches_after_delete
AFTER DELETE ON inventory_batches
BEGIN
  UPDATE products SET stock_qty = stock_qty - OLD.quantity WHERE id = OLD.product_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_stats_insert
AFTER INSERT ON products
BEGIN
  UPDATE store_stats
  SET active_products_count = active_products_count + (CASE WHEN NEW.is_active = 1 THEN 1 ELSE 0 END),
      low_stock_products_count = low_stock_products_count + (CASE WHEN NEW.is_active = 1 AND NEW.stock_qty <= NEW.min_stock THEN 1 ELSE 0 END)
  WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_stats_update
AFTER UPDATE OF is_active, stock_qty, min_stock ON products
BEGIN
  UPDATE store_stats
  SET active_products_count = active_products_count
        + (CASE WHEN NEW.is_active = 1 THEN 1 ELSE 0 END)
        - (CASE WHEN OLD.is_active = 1 THEN 1 ELSE 0 END),
      low_stock_products_count = low_stock_products_count
        + (CASE WHEN NEW.is_active = 1 AND NEW.stock_qty <= NEW.min_stock THEN 1 ELSE 0 END)
        - (CASE WHEN OLD.is_active = 1 AND OLD.stock_qty <= OLD.min_stock THEN 1 ELSE 0 END)
  WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_stats_delete
AFTER DELETE ON products
BEGIN
  UPDATE store_stats
  SET active_products_count = MAX(0, active_products_count - (CASE WHEN OLD.is_active = 1 THEN 1 ELSE 0 END)),
      low_stock_products_count = MAX(0, low_stock_products_count - (CASE WHEN OLD.is_active = 1 AND OLD.stock_qty <= OLD.min_stock THEN 1 ELSE 0 END))
  WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_cat_insert
AFTER INSERT ON products
WHEN NEW.category_id IS NOT NULL AND NEW.is_active = 1
BEGIN
  UPDATE categories SET product_count = product_count + 1 WHERE id = NEW.category_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_cat_update
AFTER UPDATE OF category_id, is_active ON products
BEGIN
  UPDATE categories SET product_count = MAX(0, product_count - 1)
  WHERE id = OLD.category_id AND OLD.category_id IS NOT NULL AND OLD.is_active = 1;
  UPDATE categories SET product_count = product_count + 1
  WHERE id = NEW.category_id AND NEW.category_id IS NOT NULL AND NEW.is_active = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_cat_delete
AFTER DELETE ON products
WHEN OLD.category_id IS NOT NULL AND OLD.is_active = 1
BEGIN
  UPDATE categories SET product_count = MAX(0, product_count - 1) WHERE id = OLD.category_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_products_fts_insert
AFTER INSERT ON products
BEGIN
  INSERT INTO products_fts(rowid, name, sku, brand) VALUES (NEW.rowid, NEW.name, NEW.sku, NEW.brand);
END;

CREATE TRIGGER IF NOT EXISTS trg_products_fts_update
AFTER UPDATE OF name, sku, brand ON products
BEGIN
  INSERT INTO products_fts(products_fts, rowid, name, sku, brand) VALUES ('delete', OLD.rowid, OLD.name, OLD.sku, OLD.brand);
  INSERT INTO products_fts(rowid, name, sku, brand) VALUES (NEW.rowid, NEW.name, NEW.sku, NEW.brand);
END;

CREATE TRIGGER IF NOT EXISTS trg_products_fts_delete
AFTER DELETE ON products
BEGIN
  INSERT INTO products_fts(products_fts, rowid, name, sku, brand) VALUES ('delete', OLD.rowid, OLD.name, OLD.sku, OLD.brand);
END;
