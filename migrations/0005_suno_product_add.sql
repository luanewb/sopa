-- SOPA POS v2.0.10 — Suno.vn Add/Edit Product Page Full Parity Schema Extensions
-- Strictly additive & backwards-compatible; keeps all 0002 FTS5 & stats triggers intact.

-- 1. Products extensions
ALTER TABLE products ADD COLUMN product_type TEXT NOT NULL DEFAULT 'basic';
ALTER TABLE products ADD COLUMN track_inventory INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN is_serial INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN variant_group_id TEXT;
ALTER TABLE products ADD COLUMN attributes_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN web_info_json TEXT NOT NULL DEFAULT '{}';

-- 2. Categories extensions
ALTER TABLE categories ADD COLUMN parent_id TEXT;
ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

-- 3. Master units table
CREATE TABLE IF NOT EXISTS product_units_master (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO product_units_master (id, name, is_system, created_at) VALUES
  ('sys-unit-hop', 'Hộp', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-loc', 'Lốc', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-thung', 'Thùng', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-chai', 'Chai', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-lon', 'Lon', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-ket', 'Két', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-goi', 'Gói', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-dieu', 'Điếu', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-met', 'Mét', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-cuon', 'Cuộn', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-vien', 'Viên', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-vi', 'Vỉ', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-gam', 'Gam', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-kilogam', 'Kilogam', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-miligam', 'Miligam', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-tan', 'Tấn', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-ta', 'Tạ', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-yen', 'Yến', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-ky', 'Ký', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-milimet', 'Milimét', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-mililit', 'Mililít', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-lit', 'Lít', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-cai', 'Cái', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-qua', 'Quả', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-chiec', 'Chiếc', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-con', 'Con', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-trai', 'Trái', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-cay', 'Cây', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-bo', 'Bộ', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-mieng', 'Miếng', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-doi', 'Đôi', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-unit-phan', 'Phần', 1, '2026-01-01T00:00:00.000Z');

-- 4. Manufacturers table (backfilled from existing products.brand)
CREATE TABLE IF NOT EXISTS manufacturers (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO manufacturers (id, name, created_at)
SELECT 'mfr-' || hex(randomblob(8)), TRIM(brand), '2026-01-01T00:00:00.000Z'
FROM products
WHERE TRIM(brand) != ''
GROUP BY TRIM(brand);

-- 5. Product attributes table
CREATE TABLE IF NOT EXISTS product_attributes (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);

-- 6. Unit conversion presets table
CREATE TABLE IF NOT EXISTS unit_conversion_presets (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  items_json TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO unit_conversion_presets (id, name, items_json, is_system, created_at) VALUES
  ('sys-preset-hop-loc-thung', 'Hộp – Lốc – Thùng', '[{"unit_name":"Hộp","conversion_rate":1,"is_base":true},{"unit_name":"Lốc","conversion_rate":4,"is_base":false},{"unit_name":"Thùng","conversion_rate":48,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-preset-lon-thung', 'Lon - Thùng', '[{"unit_name":"Lon","conversion_rate":1,"is_base":true},{"unit_name":"Thùng","conversion_rate":24,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-preset-chai-ket', 'Chai - Két', '[{"unit_name":"Chai","conversion_rate":1,"is_base":true},{"unit_name":"Két","conversion_rate":24,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-preset-goi-thung', 'Gói - Thùng', '[{"unit_name":"Gói","conversion_rate":1,"is_base":true},{"unit_name":"Thùng","conversion_rate":30,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-preset-dieu-goi', 'Điếu - Gói', '[{"unit_name":"Điếu","conversion_rate":1,"is_base":true},{"unit_name":"Gói","conversion_rate":20,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z'),
  ('sys-preset-met-cuon', 'Mét - Cuộn', '[{"unit_name":"Mét","conversion_rate":1,"is_base":true},{"unit_name":"Cuộn","conversion_rate":100,"is_base":false}]', 1, '2026-01-01T00:00:00.000Z');

-- 7. Product collections table
CREATE TABLE IF NOT EXISTS product_collections (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);

-- 8. Product materials (BOM) table for processed / manufactured products
CREATE TABLE IF NOT EXISTS product_materials (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  material_product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 1,
  unit_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 9. Indexes
CREATE INDEX IF NOT EXISTS idx_product_materials_product ON product_materials(product_id);
CREATE INDEX IF NOT EXISTS idx_products_variant_group ON products(variant_group_id);
