import { Hono } from 'hono';
import { z } from 'zod';
import type {
  InventoryBatch,
  Manufacturer,
  MasterUnit,
  ProductAttribute,
  ProductCollection,
  ProductDetail,
  ProductMaterialItem,
  ProductType,
  ProductUnit,
  ProductWithUnits,
  UnitConversionPreset,
  UserRole,
} from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const productsRoutes = new Hono<AppEnv>();

const VALID_VAT_RATES = [-1, 0, 5, 8, 10] as const;
const VALID_PRODUCT_TYPES = [
  'basic',
  'variant',
  'multi_unit',
  'processed',
  'manufactured',
] as const;

function isValidVatRate(v: number): boolean {
  return v === -1 || (Number.isFinite(v) && v >= 0 && v <= 100);
}

function extractFirstImageUrl(imageUrl: string | undefined, webInfoJson: string | undefined): string {
  const trimmed = (imageUrl ?? '').trim();
  if (trimmed) return trimmed;
  if (!webInfoJson) return '';
  try {
    const parsed = JSON.parse(webInfoJson) as { images?: unknown };
    if (Array.isArray(parsed.images) && typeof parsed.images[0] === 'string') {
      return parsed.images[0].trim();
    }
  } catch {
    // ignore malformed json
  }
  return '';
}

function normalizeNullable(value?: string | null): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

function reverseLower(value?: string | null): string | null {
  const trimmed = (value ?? '').trim().toLowerCase();
  if (!trimmed) return null;
  return [...trimmed].reverse().join('');
}

function nextPrefixBound(prefix: string): string {
  const last = prefix.charCodeAt(prefix.length - 1);
  return prefix.slice(0, -1) + String.fromCharCode(last + 1);
}

function buildFtsQuery(q: string): string | null {
  const tokens = q.match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

function sanitizeProduct<T extends { cost_price?: number }>(product: T, role: UserRole): T {
  if (role === 'cashier') {
    const { cost_price: _hidden, ...rest } = product;
    return rest as T;
  }
  return product;
}

function sanitizeBatches(batches: InventoryBatch[], role: UserRole): InventoryBatch[] {
  if (role === 'cashier') {
    return batches.map(({ cost_price: _hidden, ...rest }) => rest);
  }
  return batches;
}

async function generateNextSku(db: D1Database): Promise<string> {
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(sku, 3) AS INTEGER)) as max_num
       FROM products
       WHERE sku GLOB 'SP[0-9]*'`
    )
    .first<{ max_num: number | null }>();
  const next = (row?.max_num ?? 0) + 1;
  return `SP${String(next).padStart(4, '0')}`;
}

function todayCompact(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

const materialInputSchema = z.object({
  material_product_id: z.string().trim().min(1),
  quantity: z.coerce.number().positive('Định lượng nguyên vật liệu phải lớn hơn 0'),
  unit_name: z.string().trim().max(40).optional().default(''),
});

const variantInputSchema = z.object({
  name: z.string().trim().min(1, 'Tên biến thể không được để trống').max(200),
  sku: z.string().trim().max(50).optional().default(''),
  cost_price: z.coerce.number().int().min(0, 'Giá vốn không được âm').optional().default(0),
  sell_price: z.coerce.number().int().min(0, 'Giá bán không được âm').optional().default(0),
  initial_stock: z.coerce.number().min(0).optional().default(0),
  attributes_json: z.string().optional().default('{}'),
});

const unitInputSchema = z.object({
  id: z.string().optional(),
  unit_name: z.string().trim().min(1, 'Tên đơn vị tính không được trống').max(40),
  conversion_rate: z.coerce.number().positive('Hệ số quy đổi phải lớn hơn 0'),
  barcode: z.string().trim().max(64).optional().nullable(),
  sell_price: z.coerce.number().int().min(0, 'Giá bán không được âm'),
  is_base: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(false),
});

const productCreateSchema = z.object({
  sku: z.string().trim().max(50).optional().default(''),
  name: z.string().trim().min(1, 'Tên hàng hóa không được để trống').max(200),
  category_id: z.string().trim().optional().nullable(),
  brand: z.string().trim().max(80).optional().default(''),
  cost_price: z.coerce.number().int().min(0, 'Giá vốn không được âm').default(0),
  vat_rate: z.coerce
    .number()
    .refine(isValidVatRate, {
      message: 'Thuế suất VAT phải là Không tính thuế hoặc từ 0% đến 100%',
    })
    .default(-1),
  min_stock: z.coerce.number().min(0).default(0),
  max_stock: z.coerce.number().min(0).optional().default(100),
  allow_negative_stock: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(1),
  show_on_pos: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(1),
  image_url: z.string().trim().max(1_000_000).optional().default(''),
  track_batch: z.union([z.boolean(), z.number().int().min(0).max(1)]).default(0),
  is_active: z.union([z.boolean(), z.number().int().min(0).max(1)]).default(1),
  notes: z.string().trim().max(500).optional().default(''),
  product_type: z.enum(VALID_PRODUCT_TYPES).optional().default('basic'),
  track_inventory: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(1),
  is_serial: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(0),
  attributes_json: z.string().max(100_000).optional().default('{}'),
  web_info_json: z.string().max(2_500_000).optional().default('{}'),
  initial_stock: z.coerce.number().min(0).optional().default(0),
  units: z.array(unitInputSchema).optional().default([]),
  materials: z.array(materialInputSchema).optional().default([]),
  variants: z.array(variantInputSchema).optional().default([]),
});

const productUpdateSchema = productCreateSchema
  .omit({ initial_stock: true, variants: true })
  .extend({
    units: z.array(unitInputSchema).min(1, 'Phải có ít nhất 1 đơn vị tính'),
    materials: z.array(materialInputSchema).optional(),
  });

function validateUnits(
  units: z.infer<typeof unitInputSchema>[]
): { ok: true; normalized: { id?: string; unit_name: string; conversion_rate: number; barcode: string | null; sell_price: number; is_base: number }[] } | { ok: false; error: string } {
  const normalized = units.map((u) => ({
    id: u.id,
    unit_name: u.unit_name.trim(),
    conversion_rate: Number(u.conversion_rate),
    barcode: normalizeNullable(u.barcode),
    sell_price: Math.round(Number(u.sell_price)),
    is_base: u.is_base === true || u.is_base === 1 ? 1 : 0,
  }));

  const baseUnits = normalized.filter((u) => u.is_base === 1);
  if (baseUnits.length !== 1) {
    return { ok: false, error: 'Phải có đúng 1 đơn vị tính cơ bản.' };
  }
  baseUnits[0].conversion_rate = 1;

  for (const u of normalized) {
    if (u.is_base === 0 && u.conversion_rate <= 0) {
      return {
        ok: false,
        error: `Đơn vị quy đổi "${u.unit_name}" phải có hệ số quy đổi lớn hơn 0.`,
      };
    }
  }

  const seenNames = new Set<string>();
  for (const u of normalized) {
    const key = u.unit_name.toLowerCase();
    if (seenNames.has(key)) {
      return { ok: false, error: `Tên đơn vị "${u.unit_name}" bị trùng lặp.` };
    }
    seenNames.add(key);
  }

  const seenBarcodes = new Set<string>();
  for (const u of normalized) {
    if (u.barcode) {
      if (seenBarcodes.has(u.barcode)) {
        return { ok: false, error: `Mã vạch "${u.barcode}" bị trùng lặp trong cùng sản phẩm.` };
      }
      seenBarcodes.add(u.barcode);
    }
  }

  return { ok: true, normalized };
}

async function attachUnits(
  db: D1Database,
  products: Omit<ProductWithUnits, 'units'>[],
  role: UserRole
): Promise<ProductWithUnits[]> {
  if (products.length === 0) return [];

  const ids = products.map((p) => p.id);
  const unitsByProduct = new Map<string, ProductUnit[]>();

  // Chunk IN (...) safely below SQLite parameter limits
  const chunkSize = 80;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const { results } = await db
      .prepare(
        `SELECT id, product_id, unit_name, conversion_rate, barcode, sell_price, is_base
         FROM product_units
         WHERE product_id IN (${placeholders})
         ORDER BY is_base DESC, conversion_rate ASC`
      )
      .bind(...chunk)
      .all<ProductUnit>();

    for (const u of results) {
      const list = unitsByProduct.get(u.product_id) ?? [];
      list.push(u);
      unitsByProduct.set(u.product_id, list);
    }
  }

  return products.map((p) => ({
    ...sanitizeProduct(p, role),
    units: unitsByProduct.get(p.id) ?? [],
  }));
}

const nameOnlySchema = z.object({
  name: z.string().trim().min(1, 'Tên không được để trống').max(120),
});

const presetItemSchema = z.object({
  unit_name: z.string().trim().min(1, 'Tên đơn vị không được để trống').max(40),
  conversion_rate: z.coerce.number().positive('Hệ số quy đổi phải lớn hơn 0'),
  is_base: z.boolean(),
});

const presetSchema = z.object({
  name: z.string().trim().min(1, 'Tên quy đổi không được để trống').max(120),
  items: z.array(presetItemSchema).min(2, 'Cần ít nhất 2 đơn vị trong bộ quy đổi'),
});

const quickMaterialSchema = z.object({
  name: z.string().trim().min(1, 'Tên nguyên vật liệu không được để trống').max(200),
  unit_name: z.string().trim().max(40).optional().default('Cái'),
  initial_stock: z.coerce.number().min(0).optional().default(0),
  cost_price: z.coerce.number().int().min(0).optional().default(0),
  sell_price: z.coerce.number().int().min(0).optional().default(0),
});

productsRoutes.get('/brands', requireAuth, async (c) => {
  const [mfrRes, brandRes] = await Promise.all([
    c.env.DB.prepare('SELECT name FROM manufacturers ORDER BY name COLLATE NOCASE ASC LIMIT 300').all<{ name: string }>(),
    c.env.DB.prepare("SELECT DISTINCT brand as name FROM products WHERE TRIM(brand) != '' ORDER BY brand COLLATE NOCASE ASC LIMIT 300").all<{ name: string }>(),
  ]);
  const set = new Map<string, string>();
  for (const r of [...mfrRes.results, ...brandRes.results]) {
    const trimmed = r.name.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!set.has(key)) set.set(key, trimmed);
  }
  const brands = [...set.values()].sort((a, b) => a.localeCompare(b, 'vi'));
  return c.json({ brands });
});

// ===== Product Master Data Endpoints (registered BEFORE /:id) =====
productsRoutes.get('/meta', requireAuth, async (c) => {
  const [unitsRes, mfrRes, attrRes, presetRes, colRes] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, name, is_system, created_at FROM product_units_master ORDER BY is_system DESC, name COLLATE NOCASE ASC'
    ).all<MasterUnit>(),
    c.env.DB.prepare(
      'SELECT id, name, created_at FROM manufacturers ORDER BY name COLLATE NOCASE ASC'
    ).all<Manufacturer>(),
    c.env.DB.prepare(
      'SELECT id, name, created_at FROM product_attributes ORDER BY name COLLATE NOCASE ASC'
    ).all<ProductAttribute>(),
    c.env.DB.prepare(
      'SELECT id, name, items_json, is_system, created_at FROM unit_conversion_presets ORDER BY is_system DESC, name COLLATE NOCASE ASC'
    ).all<UnitConversionPreset>(),
    c.env.DB.prepare(
      'SELECT id, name, created_at FROM product_collections ORDER BY name COLLATE NOCASE ASC'
    ).all<ProductCollection>(),
  ]);

  return c.json({
    units: unitsRes.results,
    manufacturers: mfrRes.results,
    attributes: attrRes.results,
    conversion_presets: presetRes.results,
    collections: colRes.results,
  });
});

// Units master CRUD
productsRoutes.post('/meta/units', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_units_master WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Đơn vị tính này đã tồn tại.' }, 409);
  const item: MasterUnit = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    is_system: 0,
    created_at: new Date().toISOString(),
  };
  await c.env.DB.prepare('INSERT INTO product_units_master (id, name, is_system, created_at) VALUES (?, ?, 0, ?)')
    .bind(item.id, item.name, item.created_at)
    .run();
  return c.json({ unit: item }, 201);
});

productsRoutes.put('/meta/units/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const target = await c.env.DB.prepare('SELECT id, is_system FROM product_units_master WHERE id = ?')
    .bind(id)
    .first<{ id: string; is_system: number }>();
  if (!target) return c.json({ error: 'Không tìm thấy đơn vị tính.' }, 404);
  if (target.is_system === 1) return c.json({ error: 'Không thể sửa đơn vị mặc định của hệ thống.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_units_master WHERE LOWER(name) = LOWER(?) AND id != ?')
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Tên đơn vị tính này đã tồn tại.' }, 409);
  await c.env.DB.prepare('UPDATE product_units_master SET name = ? WHERE id = ?')
    .bind(parsed.data.name, id)
    .run();
  return c.json({ ok: true });
});

productsRoutes.delete('/meta/units/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT id, is_system FROM product_units_master WHERE id = ?')
    .bind(id)
    .first<{ id: string; is_system: number }>();
  if (!target) return c.json({ error: 'Không tìm thấy đơn vị tính.' }, 404);
  if (target.is_system === 1) return c.json({ error: 'Không thể xóa đơn vị mặc định của hệ thống.' }, 400);
  await c.env.DB.prepare('DELETE FROM product_units_master WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Manufacturers CRUD
productsRoutes.post('/meta/manufacturers', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM manufacturers WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Nhà sản xuất này đã tồn tại.' }, 409);
  const item: Manufacturer = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    created_at: new Date().toISOString(),
  };
  await c.env.DB.prepare('INSERT INTO manufacturers (id, name, created_at) VALUES (?, ?, ?)')
    .bind(item.id, item.name, item.created_at)
    .run();
  return c.json({ manufacturer: item }, 201);
});

productsRoutes.put('/meta/manufacturers/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM manufacturers WHERE LOWER(name) = LOWER(?) AND id != ?')
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Tên nhà sản xuất đã tồn tại.' }, 409);
  await c.env.DB.prepare('UPDATE manufacturers SET name = ? WHERE id = ?')
    .bind(parsed.data.name, id)
    .run();
  return c.json({ ok: true });
});

productsRoutes.delete('/meta/manufacturers/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM manufacturers WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Product attributes CRUD
productsRoutes.post('/meta/attributes', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_attributes WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Thuộc tính này đã tồn tại.' }, 409);
  const item: ProductAttribute = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    created_at: new Date().toISOString(),
  };
  await c.env.DB.prepare('INSERT INTO product_attributes (id, name, created_at) VALUES (?, ?, ?)')
    .bind(item.id, item.name, item.created_at)
    .run();
  return c.json({ attribute: item }, 201);
});

productsRoutes.put('/meta/attributes/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_attributes WHERE LOWER(name) = LOWER(?) AND id != ?')
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Tên thuộc tính đã tồn tại.' }, 409);
  await c.env.DB.prepare('UPDATE product_attributes SET name = ? WHERE id = ?')
    .bind(parsed.data.name, id)
    .run();
  return c.json({ ok: true });
});

productsRoutes.delete('/meta/attributes/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM product_attributes WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Unit conversion presets CRUD
productsRoutes.post('/meta/conversion-presets', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const parsed = presetSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  const baseCount = parsed.data.items.filter((i) => i.is_base).length;
  if (baseCount !== 1) return c.json({ error: 'Phải chọn đúng 1 đơn vị nhỏ nhất.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM unit_conversion_presets WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Bộ quy đổi này đã tồn tại.' }, 409);
  const normalizedItems = parsed.data.items.map((it) => ({
    unit_name: it.unit_name,
    conversion_rate: it.is_base ? 1 : Number(it.conversion_rate),
    is_base: it.is_base,
  }));
  const item: UnitConversionPreset = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    items_json: JSON.stringify(normalizedItems),
    is_system: 0,
    created_at: new Date().toISOString(),
  };
  await c.env.DB.prepare(
    'INSERT INTO unit_conversion_presets (id, name, items_json, is_system, created_at) VALUES (?, ?, ?, 0, ?)'
  )
    .bind(item.id, item.name, item.items_json, item.created_at)
    .run();
  return c.json({ preset: item }, 201);
});

productsRoutes.put('/meta/conversion-presets/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT id, is_system FROM unit_conversion_presets WHERE id = ?')
    .bind(id)
    .first<{ id: string; is_system: number }>();
  if (!target) return c.json({ error: 'Không tìm thấy bộ quy đổi.' }, 404);
  if (target.is_system === 1) return c.json({ error: 'Không thể sửa bộ quy đổi mặc định.' }, 400);
  const parsed = presetSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  const baseCount = parsed.data.items.filter((i) => i.is_base).length;
  if (baseCount !== 1) return c.json({ error: 'Phải chọn đúng 1 đơn vị nhỏ nhất.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM unit_conversion_presets WHERE LOWER(name) = LOWER(?) AND id != ?')
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Tên bộ quy đổi đã tồn tại.' }, 409);
  const normalizedItems = parsed.data.items.map((it) => ({
    unit_name: it.unit_name,
    conversion_rate: it.is_base ? 1 : Number(it.conversion_rate),
    is_base: it.is_base,
  }));
  await c.env.DB.prepare('UPDATE unit_conversion_presets SET name = ?, items_json = ? WHERE id = ?')
    .bind(parsed.data.name, JSON.stringify(normalizedItems), id)
    .run();
  return c.json({ ok: true });
});

productsRoutes.delete('/meta/conversion-presets/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT id, is_system FROM unit_conversion_presets WHERE id = ?')
    .bind(id)
    .first<{ id: string; is_system: number }>();
  if (!target) return c.json({ error: 'Không tìm thấy bộ quy đổi.' }, 404);
  if (target.is_system === 1) return c.json({ error: 'Không thể xóa bộ quy đổi mặc định.' }, 400);
  await c.env.DB.prepare('DELETE FROM unit_conversion_presets WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// Collections CRUD
productsRoutes.post('/meta/collections', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_collections WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Bộ sưu tập này đã tồn tại.' }, 409);
  const item: ProductCollection = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    created_at: new Date().toISOString(),
  };
  await c.env.DB.prepare('INSERT INTO product_collections (id, name, created_at) VALUES (?, ?, ?)')
    .bind(item.id, item.name, item.created_at)
    .run();
  return c.json({ collection: item }, 201);
});

productsRoutes.put('/meta/collections/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const parsed = nameOnlySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Tên không hợp lệ.' }, 400);
  const dup = await c.env.DB.prepare('SELECT id FROM product_collections WHERE LOWER(name) = LOWER(?) AND id != ?')
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (dup) return c.json({ error: 'Tên bộ sưu tập đã tồn tại.' }, 409);
  await c.env.DB.prepare('UPDATE product_collections SET name = ? WHERE id = ?')
    .bind(parsed.data.name, id)
    .run();
  return c.json({ ok: true });
});

productsRoutes.delete('/meta/collections/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM product_collections WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ===== Material (NVL) Endpoints (registered BEFORE /:id) =====
productsRoutes.get('/materials/search', requireAuth, async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const excludeId = (c.req.query('exclude_id') ?? '').trim();
  const user = c.get('user');

  const excludeSql = excludeId ? 'AND p.id != ?' : '';
  const excludeParams = excludeId ? [excludeId] : [];

  type MaterialRow = {
    id: string;
    sku: string;
    barcode: string | null;
    name: string;
    base_unit: string;
    cost_price: number;
    sell_price: number;
  };

  let results: MaterialRow[] = [];
  if (!q) {
    const res = await c.env.DB.prepare(
      `SELECT p.id, p.sku,
              (SELECT pu.barcode FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1) as barcode,
              p.name, p.base_unit, p.cost_price,
              COALESCE((SELECT pu.sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0) as sell_price
       FROM products p
       WHERE p.is_active = 1 ${excludeSql}
       ORDER BY p.updated_at DESC
       LIMIT 20`
    )
      .bind(...excludeParams)
      .all<MaterialRow>();
    results = res.results;
  } else {
    const like = `%${q}%`;
    const res = await c.env.DB.prepare(
      `SELECT p.id, p.sku,
              (SELECT pu.barcode FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1) as barcode,
              p.name, p.base_unit, p.cost_price,
              COALESCE((SELECT pu.sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0) as sell_price
       FROM products p
       WHERE p.is_active = 1 ${excludeSql}
         AND (
           p.name LIKE ? COLLATE NOCASE
           OR p.sku LIKE ? COLLATE NOCASE
           OR EXISTS (SELECT 1 FROM product_units pu WHERE pu.product_id = p.id AND pu.barcode LIKE ? COLLATE NOCASE)
         )
       ORDER BY p.name COLLATE NOCASE ASC
       LIMIT 20`
    )
      .bind(...excludeParams, like, like, like)
      .all<MaterialRow>();
    results = res.results;
  }

  return c.json({
    materials: results.map((r) => ({
      ...r,
      cost_price: user.role === 'cashier' ? 0 : r.cost_price,
    })),
  });
});

productsRoutes.post('/materials/quick-create', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const user = c.get('user');
  const parsed = quickMaterialSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu nguyên vật liệu không hợp lệ.' }, 400);
  }
  const dupName = await c.env.DB.prepare(
    'SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND is_active = 1'
  )
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dupName) {
    return c.json({ error: `Tên hàng hóa "${parsed.data.name}" đã tồn tại.` }, 409);
  }

  const sku = await generateNextSku(c.env.DB);
  const productId = crypto.randomUUID();
  const unitId = crypto.randomUUID();
  const now = new Date().toISOString();
  const unitName = parsed.data.unit_name.trim() || 'Cái';
  const costPrice = Math.round(parsed.data.cost_price);
  const sellPrice = Math.round(parsed.data.sell_price);
  const initialStock = Number(parsed.data.initial_stock ?? 0);

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO products (
        id, sku, sku_rev, name, category_id, brand, base_unit, cost_price, vat_rate,
        min_stock, max_stock, allow_negative_stock, show_on_pos, image_url,
        track_batch, is_active, notes, product_type, track_inventory, is_serial,
        attributes_json, web_info_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, NULL, '', ?, ?, -1, 0, 100, 1, 0, '', 0, 1, '', 'basic', 1, 0, '{}', '{}', ?, ?)`
    ).bind(productId, sku, reverseLower(sku) ?? '', parsed.data.name, unitName, costPrice, now, now),
    c.env.DB.prepare(
      `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
       VALUES (?, ?, ?, 1, ?, ?, ?, 1)`
    ).bind(unitId, productId, unitName, sku, reverseLower(sku), sellPrice),
  ];

  if (initialStock > 0) {
    const batchId = crypto.randomUUID();
    const batchCode = `INIT-${todayCompact()}`;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).bind(batchId, productId, batchCode, initialStock, costPrice, now, now),
      c.env.DB.prepare(
        `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
         VALUES (?, ?, ?, 'adjust', ?, ?, ?, 'Tồn kho ban đầu NVL', ?, ?)`
      ).bind(crypto.randomUUID(), productId, batchId, initialStock, costPrice, batchCode, user.id, now)
    );
  }

  await c.env.DB.batch(stmts);

  return c.json(
    {
      material: {
        id: productId,
        sku,
        barcode: sku,
        name: parsed.data.name,
        base_unit: unitName,
        cost_price: costPrice,
        sell_price: sellPrice,
      },
    },
    201
  );
});

productsRoutes.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const q = (c.req.query('q') ?? '').trim();
  const categoryId = (c.req.query('category_id') ?? '').trim();
  const brand = (c.req.query('brand') ?? '').trim();
  const stockFilter = (c.req.query('stock_filter') ?? '').trim();
  const showOnPos = (c.req.query('show_on_pos') ?? '').trim();
  const sortBy = (c.req.query('sort_by') ?? '').trim();
  const sortDir = c.req.query('sort_dir') === 'asc' ? 'ASC' : 'DESC';
  const status = (c.req.query('status') ?? 'active').trim();
  const lowStock = c.req.query('low_stock') === '1';
  const skipCount = c.req.query('skip_count') === '1';
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
  const offset = (page - 1) * limit;

  const baseWhere: string[] = [];
  const baseParams: (string | number)[] = [];

  if (status === 'active') {
    baseWhere.push('p.is_active = 1');
  } else if (status === 'inactive') {
    baseWhere.push('p.is_active = 0');
  }

  if (categoryId === '__none__') {
    baseWhere.push('p.category_id IS NULL');
  } else if (categoryId) {
    baseWhere.push('p.category_id = ?');
    baseParams.push(categoryId);
  }

  if (brand) {
    baseWhere.push('p.brand = ?');
    baseParams.push(brand);
  }

  if (showOnPos === '1') {
    baseWhere.push('p.show_on_pos = 1');
  }

  if (lowStock || stockFilter === 'low_stock') {
    baseWhere.push('p.stock_qty > 0 AND p.stock_qty <= p.min_stock');
  } else if (stockFilter === 'in_stock') {
    baseWhere.push('p.stock_qty > 0');
  } else if (stockFilter === 'out_of_stock') {
    baseWhere.push('p.stock_qty <= 0');
  } else if (stockFilter === 'over_stock') {
    baseWhere.push('p.max_stock > 0 AND p.stock_qty > p.max_stock');
  } else if (stockFilter === 'no_cost_price') {
    baseWhere.push('p.cost_price <= 0');
  } else if (stockFilter === 'no_sell_price') {
    baseWhere.push(
      'COALESCE((SELECT MAX(pu.sell_price) FROM product_units pu WHERE pu.product_id = p.id), 0) <= 0'
    );
  } else if (stockFilter === 'uncategorized') {
    baseWhere.push('p.category_id IS NULL');
  } else if (stockFilter === 'slow_moving') {
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
    baseWhere.push('p.stock_qty > 0 AND (p.last_sold_at IS NULL OR p.last_sold_at < ?) AND p.created_at < ?');
    baseParams.push(cutoff, cutoff);
  }

  const orderClause =
    sortBy === 'name'
      ? `ORDER BY p.name COLLATE NOCASE ${sortDir}`
      : sortBy === 'stock'
      ? `ORDER BY p.stock_qty ${sortDir}, p.name COLLATE NOCASE ASC`
      : sortBy === 'price'
      ? `ORDER BY COALESCE((SELECT MIN(pu.sell_price) FROM product_units pu WHERE pu.product_id = p.id), 0) ${sortDir}`
      : `ORDER BY p.updated_at DESC, p.name COLLATE NOCASE ASC`;

  const selectCols = `p.id, p.sku, p.name, p.category_id, c.name as category_name, p.brand,
            p.base_unit, p.cost_price, p.vat_rate, p.min_stock, p.max_stock,
            p.allow_negative_stock, p.show_on_pos, p.image_url, p.last_sold_at,
            p.track_batch, p.is_active, p.notes,
            p.product_type, p.track_inventory, p.is_serial, p.variant_group_id,
            p.attributes_json, p.web_info_json,
            p.created_at, p.updated_at,
            p.stock_qty as total_stock`;

  const canUseFastStats =
    !brand && !stockFilter && !showOnPos && !sortBy && !q;

  if (!q) {
    const whereClause = baseWhere.length > 0 ? `WHERE ${baseWhere.join(' AND ')}` : '';
    const { results } = await c.env.DB.prepare(
      `SELECT ${selectCols}
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ${whereClause}
       ${orderClause}
       LIMIT ? OFFSET ?`
    )
      .bind(...baseParams, limit, offset)
      .all<Omit<ProductWithUnits, 'units'>>();

    let total = results.length;
    if (!skipCount) {
      if (canUseFastStats && status === 'active' && !categoryId && !lowStock) {
        const stats = await c.env.DB.prepare(
          'SELECT active_products_count as total FROM store_stats WHERE id = 1'
        ).first<{ total: number }>();
        total = stats?.total ?? results.length;
      } else if (canUseFastStats && status === 'active' && categoryId && categoryId !== '__none__' && !lowStock) {
        const cat = await c.env.DB.prepare(
          'SELECT product_count as total FROM categories WHERE id = ?'
        )
          .bind(categoryId)
          .first<{ total: number }>();
        total = cat?.total ?? results.length;
      } else {
        const countRow = await c.env.DB.prepare(
          `SELECT COUNT(*) as total FROM products p ${whereClause}`
        )
          .bind(...baseParams)
          .first<{ total: number }>();
        total = countRow?.total ?? 0;
      }
    }

    const products = await attachUnits(c.env.DB, results, user.role);
    return c.json({ products, total, page, limit });
  }

  // Indexed search using exact, reversed suffix, prefix, and FTS5
  const scoreMap = new Map<string, number>();
  const addScore = (id: string, score: number) => {
    const prev = scoreMap.get(id);
    if (prev === undefined || score < prev) scoreMap.set(id, score);
  };

  const hasWhitespace = /\s/.test(q);
  const ftsQuery = buildFtsQuery(q);
  const tasks: Promise<void>[] = [
    c.env.DB.prepare('SELECT product_id as id FROM product_units WHERE barcode = ? LIMIT 10')
      .bind(q)
      .all<{ id: string }>()
      .then((r) => {
        for (const row of r.results) addScore(row.id, 0);
      }),
    c.env.DB.prepare('SELECT id FROM products WHERE sku = ? LIMIT 10')
      .bind(q)
      .all<{ id: string }>()
      .then((r) => {
        for (const row of r.results) addScore(row.id, 0);
      }),
  ];

  if (!hasWhitespace && q.length >= 3) {
    const rev = reverseLower(q);
    if (rev) {
      const revEnd = nextPrefixBound(rev);
      tasks.push(
        c.env.DB.prepare(
          'SELECT product_id as id FROM product_units WHERE barcode_rev IS NOT NULL AND barcode_rev >= ? AND barcode_rev < ? LIMIT 60'
        )
          .bind(rev, revEnd)
          .all<{ id: string }>()
          .then((r) => {
            for (const row of r.results) addScore(row.id, 1);
          }),
        c.env.DB.prepare('SELECT id FROM products WHERE sku_rev >= ? AND sku_rev < ? LIMIT 60')
          .bind(rev, revEnd)
          .all<{ id: string }>()
          .then((r) => {
            for (const row of r.results) addScore(row.id, 1);
          })
      );
    }
  }

  if (!hasWhitespace) {
    const qEnd = nextPrefixBound(q);
    tasks.push(
      c.env.DB.prepare(
        'SELECT product_id as id FROM product_units WHERE barcode >= ? AND barcode < ? LIMIT 60'
      )
        .bind(q, qEnd)
        .all<{ id: string }>()
        .then((r) => {
          for (const row of r.results) addScore(row.id, 2);
        }),
      c.env.DB.prepare('SELECT id FROM products WHERE sku >= ? AND sku < ? LIMIT 60')
        .bind(q, qEnd)
        .all<{ id: string }>()
        .then((r) => {
          for (const row of r.results) addScore(row.id, 2);
        })
    );
  }

  if (ftsQuery) {
    tasks.push(
      c.env.DB.prepare(
        `SELECT p.id
         FROM products_fts
         INNER JOIN products p ON p.rowid = products_fts.rowid
         WHERE products_fts MATCH ?
         LIMIT 200`
      )
        .bind(ftsQuery)
        .all<{ id: string }>()
        .then((r) => {
          for (const row of r.results) addScore(row.id, 3);
        })
    );
  }

  await Promise.all(tasks);

  if (scoreMap.size === 0) {
    return c.json({ products: [], total: 0, page, limit });
  }

  const candidateIds = [...scoreMap.keys()];
  const matched: Omit<ProductWithUnits, 'units'>[] = [];
  const chunkSize = 80;
  for (let i = 0; i < candidateIds.length; i += chunkSize) {
    const chunk = candidateIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const conds = [`p.id IN (${placeholders})`, ...baseWhere];
    const { results } = await c.env.DB.prepare(
      `SELECT ${selectCols}
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${conds.join(' AND ')}`
    )
      .bind(...chunk, ...baseParams)
      .all<Omit<ProductWithUnits, 'units'>>();
    matched.push(...results);
  }

  matched.sort((a, b) => {
    const sa = scoreMap.get(a.id) ?? 9;
    const sb = scoreMap.get(b.id) ?? 9;
    if (sa !== sb) return sa - sb;
    return a.name.localeCompare(b.name, 'vi');
  });

  const total = matched.length;
  const pageRows = matched.slice(offset, offset + limit);
  const products = await attachUnits(c.env.DB, pageRows, user.role);

  return c.json({
    products,
    total,
    page,
    limit,
  });
});

productsRoutes.get('/barcode/:code', requireAuth, async (c) => {
  const user = c.get('user');
  const code = c.req.param('code').trim();
  if (!code) {
    return c.json({ error: 'Mã vạch không hợp lệ.' }, 400);
  }

  let matchedUnit = await c.env.DB.prepare(
    `SELECT id, product_id, unit_name, conversion_rate, barcode, sell_price, is_base
     FROM product_units
     WHERE barcode = ?`
  )
    .bind(code)
    .first<ProductUnit>();

  if (!matchedUnit) {
    const bySku = await c.env.DB.prepare('SELECT id FROM products WHERE sku = ?')
      .bind(code)
      .first<{ id: string }>();
    if (bySku) {
      matchedUnit = await c.env.DB.prepare(
        `SELECT id, product_id, unit_name, conversion_rate, barcode, sell_price, is_base
         FROM product_units
         WHERE product_id = ?
         ORDER BY is_base DESC, conversion_rate ASC
         LIMIT 1`
      )
        .bind(bySku.id)
        .first<ProductUnit>();
    }
  }

  if (!matchedUnit && code.length >= 4) {
    const rev = reverseLower(code);
    if (rev) {
      const revEnd = nextPrefixBound(rev);
      const { results: suffixUnits } = await c.env.DB.prepare(
        `SELECT pu.id, pu.product_id, pu.unit_name, pu.conversion_rate, pu.barcode, pu.sell_price, pu.is_base
         FROM product_units pu
         INNER JOIN products p ON p.id = pu.product_id
         WHERE pu.barcode_rev IS NOT NULL AND pu.barcode_rev >= ? AND pu.barcode_rev < ? AND p.is_active = 1
         LIMIT 2`
      )
        .bind(rev, revEnd)
        .all<ProductUnit>();

      if (suffixUnits.length === 1) {
        matchedUnit = suffixUnits[0];
      } else if (suffixUnits.length === 0) {
        const { results: suffixSkus } = await c.env.DB.prepare(
          `SELECT id FROM products WHERE sku_rev >= ? AND sku_rev < ? AND is_active = 1 LIMIT 2`
        )
          .bind(rev, revEnd)
          .all<{ id: string }>();
        if (suffixSkus.length === 1) {
          matchedUnit = await c.env.DB.prepare(
            `SELECT id, product_id, unit_name, conversion_rate, barcode, sell_price, is_base
             FROM product_units
             WHERE product_id = ?
             ORDER BY is_base DESC, conversion_rate ASC
             LIMIT 1`
          )
            .bind(suffixSkus[0].id)
            .first<ProductUnit>();
        }
      }
    }
  }

  if (!matchedUnit) {
    return c.json({ error: 'Không tìm thấy sản phẩm với mã vạch này.' }, 404);
  }

  const prodRow = await c.env.DB.prepare(
    `SELECT p.id, p.sku, p.name, p.category_id, c.name as category_name, p.brand,
            p.base_unit, p.cost_price, p.vat_rate, p.min_stock, p.max_stock,
            p.allow_negative_stock, p.show_on_pos, p.image_url, p.last_sold_at,
            p.track_batch, p.is_active, p.notes,
            p.product_type, p.track_inventory, p.is_serial, p.variant_group_id,
            p.attributes_json, p.web_info_json,
            p.created_at, p.updated_at,
            p.stock_qty as total_stock
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = ?`
  )
    .bind(matchedUnit.product_id)
    .first<Omit<ProductWithUnits, 'units'>>();

  if (!prodRow) {
    return c.json({ error: 'Không tìm thấy sản phẩm.' }, 404);
  }

  const [product] = await attachUnits(c.env.DB, [prodRow], user.role);
  return c.json({
    product,
    matched_unit: matchedUnit,
  });
});

productsRoutes.get('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const prodRow = await c.env.DB.prepare(
    `SELECT p.id, p.sku, p.name, p.category_id, c.name as category_name, p.brand,
            p.base_unit, p.cost_price, p.vat_rate, p.min_stock, p.max_stock,
            p.allow_negative_stock, p.show_on_pos, p.image_url, p.last_sold_at,
            p.track_batch, p.is_active, p.notes,
            p.product_type, p.track_inventory, p.is_serial, p.variant_group_id,
            p.attributes_json, p.web_info_json,
            p.created_at, p.updated_at,
            p.stock_qty as total_stock
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = ?`
  )
    .bind(id)
    .first<Omit<ProductWithUnits, 'units'>>();

  if (!prodRow) {
    return c.json({ error: 'Không tìm thấy sản phẩm.' }, 404);
  }

  const [withUnits] = await attachUnits(c.env.DB, [prodRow], user.role);
  const [{ results: batches }, { results: materials }] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at
       FROM inventory_batches
       WHERE product_id = ?
       ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, created_at ASC`
    )
      .bind(id)
      .all<InventoryBatch>(),
    c.env.DB.prepare(
      `SELECT pm.id, pm.material_product_id, p.name as material_name, p.sku as material_sku,
              pm.quantity, COALESCE(NULLIF(pm.unit_name, ''), p.base_unit) as unit_name,
              p.cost_price as unit_cost
       FROM product_materials pm
       INNER JOIN products p ON p.id = pm.material_product_id
       WHERE pm.product_id = ?
       ORDER BY pm.created_at ASC`
    )
      .bind(id)
      .all<ProductMaterialItem>(),
  ]);

  const detail: ProductDetail = {
    ...withUnits,
    batches: sanitizeBatches(batches, user.role),
    materials:
      user.role === 'cashier'
        ? materials.map((m) => ({ ...m, unit_cost: 0 }))
        : materials,
  };

  return c.json({ product: detail });
});

productsRoutes.post('/', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = productCreateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Thông tin sản phẩm không hợp lệ.' },
      400
    );
  }

  const data = parsed.data;
  const productType: ProductType = data.product_type ?? 'basic';
  const now = new Date().toISOString();
  const categoryId = normalizeNullable(data.category_id);
  const brandTrimmed = data.brand.trim();
  const showOnPos = data.show_on_pos === false || data.show_on_pos === 0 ? 0 : 1;
  const isActive = data.is_active === true || data.is_active === 1 ? 1 : 0;
  const trackBatch = data.track_batch === true || data.track_batch === 1 ? 1 : 0;
  let trackInventory = data.track_inventory === false || data.track_inventory === 0 ? 0 : 1;
  let isSerial = data.is_serial === true || data.is_serial === 1 ? 1 : 0;
  let allowNegative = data.allow_negative_stock === false || data.allow_negative_stock === 0 ? 0 : 1;
  const resolvedImageUrl = extractFirstImageUrl(data.image_url, data.web_info_json);

  // Enforce Suno rules per product type
  if (productType === 'processed') {
    trackInventory = 0;
    allowNegative = 0;
    isSerial = 0;
  } else if (productType === 'manufactured' || productType === 'multi_unit') {
    trackInventory = 1;
    isSerial = 0;
  }
  if (trackInventory === 0) {
    allowNegative = 0;
    isSerial = 0;
  }
  if (isSerial === 1) {
    trackInventory = 1;
    allowNegative = 0;
  }

  // Variant creation mode: creates real product rows sharing variant_group_id
  if (productType === 'variant' && data.variants && data.variants.length > 0) {
    const seenNames = new Set<string>();
    const seenSkus = new Set<string>();
    for (const v of data.variants) {
      const nKey = v.name.trim().toLowerCase();
      if (seenNames.has(nKey)) {
        return c.json({ error: `Tên biến thể "${v.name}" bị trùng lặp.` }, 400);
      }
      seenNames.add(nKey);
      const sKey = v.sku.trim();
      if (sKey) {
        if (seenSkus.has(sKey)) {
          return c.json({ error: `Mã hàng hóa "${sKey}" bị trùng lặp giữa các biến thể.` }, 400);
        }
        seenSkus.add(sKey);
      }
    }

    for (const v of data.variants) {
      const dupName = await c.env.DB.prepare(
        'SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND is_active = 1'
      )
        .bind(v.name.trim())
        .first<{ id: string }>();
      if (dupName) {
        return c.json({ error: `Tên hàng hóa "${v.name}" đã tồn tại.` }, 409);
      }
      if (v.sku.trim()) {
        const dupSku = await c.env.DB.prepare('SELECT id FROM products WHERE sku = ?')
          .bind(v.sku.trim())
          .first<{ id: string }>();
        if (dupSku) {
          return c.json({ error: `Mã hàng hóa "${v.sku.trim()}" đã tồn tại.` }, 409);
        }
        const dupBc = await c.env.DB.prepare('SELECT id FROM product_units WHERE barcode = ?')
          .bind(v.sku.trim())
          .first<{ id: string }>();
        if (dupBc) {
          return c.json({ error: `Mã vạch "${v.sku.trim()}" đã tồn tại.` }, 409);
        }
      }
    }

    const baseUnitName = data.units[0]?.unit_name?.trim() || 'Cái';
    const maxSkuRow = await c.env.DB.prepare(
      `SELECT MAX(CAST(SUBSTR(sku, 3) AS INTEGER)) as max_num FROM products WHERE sku GLOB 'SP[0-9]*'`
    ).first<{ max_num: number | null }>();
    let nextSkuNum = (maxSkuRow?.max_num ?? 0) + 1;

    const variantGroupId = crypto.randomUUID();
    const stmts: D1PreparedStatement[] = [];
    if (brandTrimmed) {
      stmts.push(
        c.env.DB.prepare('INSERT OR IGNORE INTO manufacturers (id, name, created_at) VALUES (?, ?, ?)').bind(
          crypto.randomUUID(),
          brandTrimmed,
          now
        )
      );
    }

    const createdList: Record<string, unknown>[] = [];
    for (const v of data.variants) {
      const productId = crypto.randomUUID();
      const unitId = crypto.randomUUID();
      const vSku = v.sku.trim() || `SP${String(nextSkuNum++).padStart(4, '0')}`;
      const vName = v.name.trim();
      const vCost = Math.round(v.cost_price ?? data.cost_price ?? 0);
      const vSell = Math.round(v.sell_price ?? 0);
      const vStock =
        trackInventory === 1 && isSerial === 0 ? Math.max(0, Number(v.initial_stock ?? 0)) : 0;

      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO products (
            id, sku, sku_rev, name, category_id, brand, base_unit, cost_price, vat_rate,
            min_stock, max_stock, allow_negative_stock, show_on_pos, image_url,
            track_batch, is_active, notes, product_type, track_inventory, is_serial,
            variant_group_id, attributes_json, web_info_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'variant', ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          productId,
          vSku,
          reverseLower(vSku) ?? '',
          vName,
          categoryId,
          brandTrimmed,
          baseUnitName,
          vCost,
          data.vat_rate,
          data.min_stock,
          data.max_stock ?? 100,
          allowNegative,
          showOnPos,
          resolvedImageUrl,
          trackBatch,
          isActive,
          data.notes,
          trackInventory,
          isSerial,
          variantGroupId,
          v.attributes_json || data.attributes_json || '{}',
          data.web_info_json || '{}',
          now,
          now
        ),
        c.env.DB.prepare(
          `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
           VALUES (?, ?, ?, 1, ?, ?, ?, 1)`
        ).bind(unitId, productId, baseUnitName, vSku, reverseLower(vSku), vSell)
      );

      if (vStock > 0) {
        const batchId = crypto.randomUUID();
        const batchCode = `INIT-${todayCompact()}`;
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
          ).bind(batchId, productId, batchCode, vStock, vCost, now, now),
          c.env.DB.prepare(
            `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
             VALUES (?, ?, ?, 'adjust', ?, ?, ?, 'Tồn kho ban đầu', ?, ?)`
          ).bind(crypto.randomUUID(), productId, batchId, vStock, vCost, batchCode, user.id, now)
        );
      }

      createdList.push({
        id: productId,
        sku: vSku,
        name: vName,
        total_stock: vStock,
        variant_group_id: variantGroupId,
      });
    }

    await c.env.DB.batch(stmts);
    return c.json(
      {
        products: createdList,
        variant_group_id: variantGroupId,
        message: `Đã thêm ${createdList.length} hàng hóa biến thể.`,
      },
      201
    );
  }

  // Single / multi_unit / processed / manufactured product
  if (data.units.length === 0) {
    return c.json({ error: 'Phải có ít nhất 1 đơn vị tính.' }, 400);
  }
  const unitCheck = validateUnits(data.units);
  if (!unitCheck.ok) {
    return c.json({ error: unitCheck.error }, 400);
  }

  const dupName = await c.env.DB.prepare(
    'SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND is_active = 1'
  )
    .bind(data.name.trim())
    .first<{ id: string }>();
  if (dupName) {
    return c.json({ error: `Tên hàng hóa "${data.name.trim()}" đã tồn tại.` }, 409);
  }

  const sku = data.sku ? data.sku.trim() : await generateNextSku(c.env.DB);
  const dupSku = await c.env.DB.prepare('SELECT id FROM products WHERE sku = ?')
    .bind(sku)
    .first<{ id: string }>();
  if (dupSku) {
    return c.json({ error: `Mã SKU "${sku}" đã tồn tại.` }, 409);
  }

  for (const u of unitCheck.normalized) {
    if (u.barcode) {
      const dupBc = await c.env.DB.prepare(
        'SELECT id FROM product_units WHERE barcode = ?'
      )
        .bind(u.barcode)
        .first<{ id: string }>();
      if (dupBc) {
        return c.json({ error: `Mã vạch "${u.barcode}" đã được dùng cho sản phẩm khác.` }, 409);
      }
    }
  }

  const baseUnit = unitCheck.normalized.find((u) => u.is_base === 1)!;
  const productId = crypto.randomUUID();

  const stmts: D1PreparedStatement[] = [];
  if (brandTrimmed) {
    stmts.push(
      c.env.DB.prepare('INSERT OR IGNORE INTO manufacturers (id, name, created_at) VALUES (?, ?, ?)').bind(
        crypto.randomUUID(),
        brandTrimmed,
        now
      )
    );
  }

  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO products (
        id, sku, sku_rev, name, category_id, brand, base_unit, cost_price, vat_rate,
        min_stock, max_stock, allow_negative_stock, show_on_pos, image_url,
        track_batch, is_active, notes, product_type, track_inventory, is_serial,
        attributes_json, web_info_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      productId,
      sku,
      reverseLower(sku) ?? '',
      data.name,
      categoryId,
      brandTrimmed,
      baseUnit.unit_name,
      data.cost_price,
      data.vat_rate,
      data.min_stock,
      data.max_stock ?? 100,
      allowNegative,
      showOnPos,
      resolvedImageUrl,
      trackBatch,
      isActive,
      data.notes,
      productType,
      trackInventory,
      isSerial,
      data.attributes_json || '{}',
      data.web_info_json || '{}',
      now,
      now
    )
  );

  const createdUnits: ProductUnit[] = [];
  for (const u of unitCheck.normalized) {
    const unitId = crypto.randomUUID();
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        unitId,
        productId,
        u.unit_name,
        u.conversion_rate,
        u.barcode,
        reverseLower(u.barcode),
        u.sell_price,
        u.is_base
      )
    );
    createdUnits.push({
      id: unitId,
      product_id: productId,
      unit_name: u.unit_name,
      conversion_rate: u.conversion_rate,
      barcode: u.barcode,
      sell_price: u.sell_price,
      is_base: u.is_base,
    });
  }

  if ((productType === 'processed' || productType === 'manufactured') && data.materials.length > 0) {
    for (const m of data.materials) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO product_materials (id, product_id, material_product_id, quantity, unit_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), productId, m.material_product_id, m.quantity, m.unit_name || '', now)
      );
    }
  }

  const initialStock =
    trackInventory === 1 && isSerial === 0 && productType !== 'processed'
      ? Number(data.initial_stock ?? 0)
      : 0;
  if (initialStock > 0) {
    const batchId = crypto.randomUUID();
    const batchCode = `INIT-${todayCompact()}`;
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
      ).bind(batchId, productId, batchCode, initialStock, data.cost_price, now, now),
      c.env.DB.prepare(
        `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
         VALUES (?, ?, ?, 'adjust', ?, ?, ?, 'Tồn kho ban đầu', ?, ?)`
      ).bind(
        crypto.randomUUID(),
        productId,
        batchId,
        initialStock,
        data.cost_price,
        batchCode,
        user.id,
        now
      )
    );
  }

  await c.env.DB.batch(stmts);

  return c.json(
    {
      product: {
        id: productId,
        sku,
        name: data.name,
        category_id: categoryId,
        brand: brandTrimmed,
        base_unit: baseUnit.unit_name,
        cost_price: data.cost_price,
        vat_rate: data.vat_rate,
        min_stock: data.min_stock,
        max_stock: data.max_stock ?? 100,
        track_batch: trackBatch,
        product_type: productType,
        track_inventory: trackInventory,
        is_serial: isSerial,
        is_active: isActive,
        notes: data.notes,
        total_stock: initialStock,
        units: createdUnits,
        created_at: now,
        updated_at: now,
      },
      message: 'Đã thêm sản phẩm mới.',
    },
    201
  );
});

productsRoutes.put('/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, sku FROM products WHERE id = ?')
    .bind(id)
    .first<{ id: string; sku: string }>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy sản phẩm.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = productUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Thông tin sản phẩm không hợp lệ.' },
      400
    );
  }

  const unitCheck = validateUnits(parsed.data.units);
  if (!unitCheck.ok) {
    return c.json({ error: unitCheck.error }, 400);
  }

  const data = parsed.data;
  const dupName = await c.env.DB.prepare(
    'SELECT id FROM products WHERE LOWER(name) = LOWER(?) AND is_active = 1 AND id != ?'
  )
    .bind(data.name.trim(), id)
    .first<{ id: string }>();
  if (dupName) {
    return c.json({ error: `Tên hàng hóa "${data.name.trim()}" đã tồn tại.` }, 409);
  }

  const sku = data.sku ? data.sku.trim() : existing.sku;
  const dupSku = await c.env.DB.prepare('SELECT id FROM products WHERE sku = ? AND id != ?')
    .bind(sku, id)
    .first<{ id: string }>();
  if (dupSku) {
    return c.json({ error: `Mã SKU "${sku}" đã được dùng cho sản phẩm khác.` }, 409);
  }

  for (const u of unitCheck.normalized) {
    if (u.barcode) {
      const dupBc = await c.env.DB.prepare(
        'SELECT id, product_id FROM product_units WHERE barcode = ? AND product_id != ?'
      )
        .bind(u.barcode, id)
        .first<{ id: string; product_id: string }>();
      if (dupBc) {
        return c.json({ error: `Mã vạch "${u.barcode}" đã được dùng cho sản phẩm khác.` }, 409);
      }
    }
  }

  const { results: currentUnits } = await c.env.DB.prepare(
    'SELECT id FROM product_units WHERE product_id = ?'
  )
    .bind(id)
    .all<{ id: string }>();
  const currentIds = new Set(currentUnits.map((u) => u.id));
  const incomingIds = new Set(
    unitCheck.normalized.map((u) => u.id).filter((uid): uid is string => Boolean(uid && currentIds.has(uid)))
  );

  // Check if removed units are referenced in orders or purchase orders
  const toRemove = [...currentIds].filter((uid) => !incomingIds.has(uid));
  for (const remId of toRemove) {
    const usedInOrder = await c.env.DB.prepare(
      'SELECT COUNT(*) as c FROM order_items WHERE unit_id = ?'
    )
      .bind(remId)
      .first<{ c: number }>();
    const usedInPo = await c.env.DB.prepare(
      'SELECT COUNT(*) as c FROM purchase_order_items WHERE unit_id = ?'
    )
      .bind(remId)
      .first<{ c: number }>();
    if ((usedInOrder?.c ?? 0) > 0 || (usedInPo?.c ?? 0) > 0) {
      return c.json(
        { error: 'Không thể xóa đơn vị tính đã phát sinh giao dịch bán/nhập hàng.' },
        400
      );
    }
  }

  const baseUnit = unitCheck.normalized.find((u) => u.is_base === 1)!;
  const now = new Date().toISOString();
  const productType: ProductType = data.product_type ?? 'basic';
  const trackBatch = data.track_batch === true || data.track_batch === 1 ? 1 : 0;
  const isActive = data.is_active === true || data.is_active === 1 ? 1 : 0;
  const showOnPos = data.show_on_pos === false || data.show_on_pos === 0 ? 0 : 1;
  let trackInventory = data.track_inventory === false || data.track_inventory === 0 ? 0 : 1;
  let isSerial = data.is_serial === true || data.is_serial === 1 ? 1 : 0;
  let allowNegative = data.allow_negative_stock === false || data.allow_negative_stock === 0 ? 0 : 1;

  if (productType === 'processed') {
    trackInventory = 0;
    allowNegative = 0;
    isSerial = 0;
  } else if (productType === 'manufactured' || productType === 'multi_unit') {
    trackInventory = 1;
    isSerial = 0;
  }
  if (trackInventory === 0) {
    allowNegative = 0;
    isSerial = 0;
  }
  if (isSerial === 1) {
    trackInventory = 1;
    allowNegative = 0;
  }

  const categoryId = normalizeNullable(data.category_id);
  const brandTrimmed = data.brand.trim();
  const resolvedImageUrl = extractFirstImageUrl(data.image_url, data.web_info_json);

  // Clear barcodes on existing units first to avoid UNIQUE swap conflict within same product
  const stmts: D1PreparedStatement[] = [];
  if (brandTrimmed) {
    stmts.push(
      c.env.DB.prepare('INSERT OR IGNORE INTO manufacturers (id, name, created_at) VALUES (?, ?, ?)').bind(
        crypto.randomUUID(),
        brandTrimmed,
        now
      )
    );
  }

  stmts.push(
    c.env.DB.prepare(
      `UPDATE products
       SET sku = ?, sku_rev = ?, name = ?, category_id = ?, brand = ?, base_unit = ?, cost_price = ?,
           vat_rate = ?, min_stock = ?, max_stock = ?, allow_negative_stock = ?, show_on_pos = ?,
           image_url = ?, track_batch = ?, is_active = ?, notes = ?,
           product_type = ?, track_inventory = ?, is_serial = ?, attributes_json = ?, web_info_json = ?,
           updated_at = ?
       WHERE id = ?`
    ).bind(
      sku,
      reverseLower(sku) ?? '',
      data.name,
      categoryId,
      brandTrimmed,
      baseUnit.unit_name,
      data.cost_price,
      data.vat_rate,
      data.min_stock,
      data.max_stock ?? 100,
      allowNegative,
      showOnPos,
      resolvedImageUrl,
      trackBatch,
      isActive,
      data.notes,
      productType,
      trackInventory,
      isSerial,
      data.attributes_json || '{}',
      data.web_info_json || '{}',
      now,
      id
    ),
    c.env.DB.prepare(
      'UPDATE product_units SET barcode = NULL, barcode_rev = NULL WHERE product_id = ?'
    ).bind(id)
  );

  for (const remId of toRemove) {
    stmts.push(c.env.DB.prepare('DELETE FROM product_units WHERE id = ?').bind(remId));
  }

  for (const u of unitCheck.normalized) {
    if (u.id && currentIds.has(u.id)) {
      stmts.push(
        c.env.DB.prepare(
          `UPDATE product_units
           SET unit_name = ?, conversion_rate = ?, barcode = ?, barcode_rev = ?, sell_price = ?, is_base = ?
           WHERE id = ? AND product_id = ?`
        ).bind(
          u.unit_name,
          u.conversion_rate,
          u.barcode,
          reverseLower(u.barcode),
          u.sell_price,
          u.is_base,
          u.id,
          id
        )
      );
    } else {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          id,
          u.unit_name,
          u.conversion_rate,
          u.barcode,
          reverseLower(u.barcode),
          u.sell_price,
          u.is_base
        )
      );
    }
  }

  if (Array.isArray(data.materials)) {
    stmts.push(c.env.DB.prepare('DELETE FROM product_materials WHERE product_id = ?').bind(id));
    if (productType === 'processed' || productType === 'manufactured') {
      for (const m of data.materials) {
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO product_materials (id, product_id, material_product_id, quantity, unit_name, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).bind(crypto.randomUUID(), id, m.material_product_id, m.quantity, m.unit_name || '', now)
        );
      }
    }
  }

  await c.env.DB.batch(stmts);
  return c.json({ ok: true, message: 'Đã cập nhật sản phẩm.' });
});

productsRoutes.delete('/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM products WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy sản phẩm.' }, 404);
  }

  const orderRef = await c.env.DB.prepare('SELECT COUNT(*) as c FROM order_items WHERE product_id = ?')
    .bind(id)
    .first<{ c: number }>();
  const poRef = await c.env.DB.prepare(
    'SELECT COUNT(*) as c FROM purchase_order_items WHERE product_id = ?'
  )
    .bind(id)
    .first<{ c: number }>();
  const movRef = await c.env.DB.prepare(
    'SELECT COUNT(*) as c FROM stock_movements WHERE product_id = ?'
  )
    .bind(id)
    .first<{ c: number }>();

  if ((orderRef?.c ?? 0) > 0 || (poRef?.c ?? 0) > 0 || (movRef?.c ?? 0) > 0) {
    await c.env.DB.prepare('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), id)
      .run();
    return c.json({
      ok: true,
      soft_deleted: true,
      message: 'Sản phẩm đã phát sinh giao dịch nên đã chuyển sang trạng thái Ngừng kinh doanh.',
    });
  }

  await c.env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
  return c.json({ ok: true, soft_deleted: false, message: 'Đã xóa sản phẩm.' });
});

const safeNumber = (fallback = 0) =>
  z.preprocess((val) => {
    if (val === '' || val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }, z.number());

const importRowSchema = z.object({
  sku: z.string().trim().optional().default(''),
  name: z.string().trim().optional().default(''),
  barcode: z.string().trim().optional().default(''),
  category_name: z.string().trim().optional().default(''),
  brand: z.string().trim().optional().default(''),
  base_unit: z.string().trim().optional().default('Cái'),
  cost_price: safeNumber(0).optional().default(0),
  sell_price: safeNumber(0).optional().default(0),
  initial_stock: safeNumber(0).optional().default(0),
  vat_rate: safeNumber(8).optional().default(8),
  min_stock: safeNumber(5).optional().default(5),
  notes: z.string().trim().optional().default(''),
  extra_unit_name: z.string().trim().optional().default(''),
  extra_conversion_rate: safeNumber(0).optional().default(0),
  extra_sell_price: safeNumber(0).optional().default(0),
  extra_barcode: z.string().trim().optional().default(''),
});

const importSchema = z.object({
  mode: z.enum(['upsert', 'skip_existing']).default('upsert'),
  rows: z.array(importRowSchema).min(1).max(500),
});

function normalizeVatRate(val: number): number {
  if ((VALID_VAT_RATES as readonly number[]).includes(val)) return val;
  if (val < 0) return -1;
  return 8;
}

productsRoutes.post('/import', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu import không hợp lệ.' }, 400);
  }

  const { mode, rows } = parsed.data;
  const now = new Date().toISOString();
  const batchCode = `IMP-${todayCompact()}`;
  const IN_CHUNK = 80;

  // 1. Preload categories cache (lowercase name -> id)
  const loadCatMap = async () => {
    const { results } = await c.env.DB.prepare('SELECT id, name FROM categories').all<{
      id: string;
      name: string;
    }>();
    const map = new Map<string, string>();
    for (const cat of results) {
      map.set(cat.name.toLowerCase(), cat.id);
    }
    return map;
  };
  let catMap = await loadCatMap();

  // Batch-insert any new categories (deduped case-insensitively)
  const missingCats = new Map<string, string>();
  for (const r of rows) {
    const catName = r.category_name.trim();
    if (!catName) continue;
    const key = catName.toLowerCase();
    if (!catMap.has(key) && !missingCats.has(key)) {
      missingCats.set(key, catName);
    }
  }
  if (missingCats.size > 0) {
    const catStmts: D1PreparedStatement[] = [];
    for (const catName of missingCats.values()) {
      catStmts.push(
        c.env.DB.prepare(
          'INSERT OR IGNORE INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), catName, '', now)
      );
    }
    for (let i = 0; i < catStmts.length; i += IN_CHUNK) {
      await c.env.DB.batch(catStmts.slice(i, i + IN_CHUNK));
    }
    catMap = await loadCatMap();
  }

  // 2. Collect distinct SKUs and barcodes for bulk lookup
  const skuSet = new Set<string>();
  const barcodeSet = new Set<string>();
  let needsAutoSku = false;
  for (const r of rows) {
    const sku = r.sku.slice(0, 50);
    if (sku) skuSet.add(sku);
    else needsAutoSku = true;
    const bc = normalizeNullable(r.barcode);
    const ebc = normalizeNullable(r.extra_barcode);
    if (bc) barcodeSet.add(bc);
    if (ebc) barcodeSet.add(ebc);
  }

  const skuToProductId = new Map<string, string>();
  const skuList = [...skuSet];
  for (let i = 0; i < skuList.length; i += IN_CHUNK) {
    const chunk = skuList.slice(i, i + IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(',');
    const { results } = await c.env.DB.prepare(
      `SELECT id, sku FROM products WHERE sku IN (${placeholders})`
    )
      .bind(...chunk)
      .all<{ id: string; sku: string }>();
    for (const row of results) {
      skuToProductId.set(row.sku, row.id);
    }
  }

  const barcodeToProductId = new Map<string, string>();
  const barcodeList = [...barcodeSet];
  for (let i = 0; i < barcodeList.length; i += IN_CHUNK) {
    const chunk = barcodeList.slice(i, i + IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(',');
    const { results } = await c.env.DB.prepare(
      `SELECT product_id, barcode FROM product_units WHERE barcode IN (${placeholders})`
    )
      .bind(...chunk)
      .all<{ product_id: string; barcode: string }>();
    for (const row of results) {
      if (row.barcode) barcodeToProductId.set(row.barcode, row.product_id);
    }
  }

  // Preload existing units for matched products that have extra_unit_name
  const extraLookupIds = new Set<string>();
  for (const r of rows) {
    if (!r.extra_unit_name || r.extra_conversion_rate <= 1) continue;
    const sku = r.sku.slice(0, 50);
    const bc = normalizeNullable(r.barcode);
    const matchedId = (sku ? skuToProductId.get(sku) : undefined) ?? (bc ? barcodeToProductId.get(bc) : undefined);
    if (matchedId) extraLookupIds.add(matchedId);
  }
  const existingUnitsByProduct = new Map<string, string>();
  const extraIdList = [...extraLookupIds];
  for (let i = 0; i < extraIdList.length; i += IN_CHUNK) {
    const chunk = extraIdList.slice(i, i + IN_CHUNK);
    const placeholders = chunk.map(() => '?').join(',');
    const { results } = await c.env.DB.prepare(
      `SELECT id, product_id, unit_name FROM product_units WHERE product_id IN (${placeholders})`
    )
      .bind(...chunk)
      .all<{ id: string; product_id: string; unit_name: string }>();
    for (const u of results) {
      existingUnitsByProduct.set(`${u.product_id}::${u.unit_name.toLowerCase()}`, u.id);
    }
  }

  // Only query max SKU counter if at least one row omits SKU
  let nextSkuNum = 1;
  if (needsAutoSku) {
    const maxSkuRow = await c.env.DB.prepare(
      `SELECT MAX(CAST(SUBSTR(sku, 3) AS INTEGER)) as max_num FROM products WHERE sku GLOB 'SP[0-9]*'`
    ).first<{ max_num: number | null }>();
    nextSkuNum = (maxSkuRow?.max_num ?? 0) + 1;
  }

  // 3. Plan SQL statements in memory (updating maps as we go to avoid in-chunk collisions)
  interface PlannedOp {
    rowNum: number;
    kind: 'create' | 'update';
    stmts: D1PreparedStatement[];
  }
  const ops: PlannedOp[] = [];
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: { row: number; message: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 1;
    try {
      const name = r.name.slice(0, 200);
      if (!name) {
        errors.push({ row: rowNum, message: 'Thiếu tên sản phẩm' });
        continue;
      }

      const skuInput = r.sku.slice(0, 50);
      const brand = r.brand.slice(0, 80);
      const notes = r.notes.slice(0, 500);
      const categoryId = r.category_name
        ? catMap.get(r.category_name.trim().toLowerCase()) ?? null
        : null;
      const cleanBarcode = normalizeNullable(r.barcode);
      const cleanExtraBarcode = normalizeNullable(r.extra_barcode);
      const vatRate = normalizeVatRate(r.vat_rate);
      const costPrice = Math.max(0, Math.round(r.cost_price));
      const sellPrice = Math.max(0, Math.round(r.sell_price));
      const minStock = Math.max(0, r.min_stock);
      const initialStock = Number(r.initial_stock.toFixed(4));
      const baseUnitName = (r.base_unit || 'Cái').slice(0, 40);
      const extraUnitName = r.extra_unit_name.slice(0, 40);
      const extraRate = r.extra_conversion_rate;
      const extraSellPrice = Math.max(0, Math.round(r.extra_sell_price));

      let existingId: string | null = null;
      if (skuInput) {
        existingId = skuToProductId.get(skuInput) ?? null;
      }
      if (!existingId && cleanBarcode) {
        existingId = barcodeToProductId.get(cleanBarcode) ?? null;
      }

      if (existingId) {
        if (mode === 'skip_existing') {
          skipped++;
          continue;
        }

        const stmts: D1PreparedStatement[] = [
          c.env.DB.prepare(
            `UPDATE products
             SET name = ?, category_id = COALESCE(?, category_id),
                 brand = CASE WHEN ? != '' THEN ? ELSE brand END,
                 notes = CASE WHEN ? != '' THEN ? ELSE notes END,
                 base_unit = ?, cost_price = ?, vat_rate = ?, min_stock = ?, updated_at = ?
             WHERE id = ?`
          ).bind(
            name,
            categoryId,
            brand,
            brand,
            notes,
            notes,
            baseUnitName,
            costPrice,
            vatRate,
            minStock,
            now,
            existingId
          ),
        ];

        let safeBaseBc: string | null = cleanBarcode;
        if (safeBaseBc) {
          const owner = barcodeToProductId.get(safeBaseBc);
          if (owner && owner !== existingId) {
            safeBaseBc = null;
          } else {
            barcodeToProductId.set(safeBaseBc, existingId);
          }
        }

        stmts.push(
          c.env.DB.prepare(
            `UPDATE product_units
             SET unit_name = ?, sell_price = ?, barcode = COALESCE(?, barcode), barcode_rev = COALESCE(?, barcode_rev)
             WHERE product_id = ? AND is_base = 1`
          ).bind(baseUnitName, sellPrice, safeBaseBc, reverseLower(safeBaseBc), existingId)
        );

        if (extraUnitName && extraRate > 1) {
          let safeExtraBc: string | null = cleanExtraBarcode;
          if (safeExtraBc) {
            const owner = barcodeToProductId.get(safeExtraBc);
            if ((owner && owner !== existingId) || safeExtraBc === safeBaseBc) {
              safeExtraBc = null;
            } else {
              barcodeToProductId.set(safeExtraBc, existingId);
            }
          }
          const unitKey = `${existingId}::${extraUnitName.toLowerCase()}`;
          const existUnitId = existingUnitsByProduct.get(unitKey);
          if (existUnitId) {
            stmts.push(
              c.env.DB.prepare(
                `UPDATE product_units
                 SET conversion_rate = ?, sell_price = ?, barcode = COALESCE(?, barcode), barcode_rev = COALESCE(?, barcode_rev)
                 WHERE id = ?`
              ).bind(extraRate, extraSellPrice, safeExtraBc, reverseLower(safeExtraBc), existUnitId)
            );
          } else {
            const newUnitId = crypto.randomUUID();
            stmts.push(
              c.env.DB.prepare(
                `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
              ).bind(
                newUnitId,
                existingId,
                extraUnitName,
                extraRate,
                safeExtraBc,
                reverseLower(safeExtraBc),
                extraSellPrice
              )
            );
            existingUnitsByProduct.set(unitKey, newUnitId);
          }
        }

        ops.push({ rowNum, kind: 'update', stmts });
      } else {
        const sku = skuInput || `SP${String(nextSkuNum++).padStart(4, '0')}`;
        const newId = crypto.randomUUID();

        let safeBaseBc: string | null = cleanBarcode;
        if (safeBaseBc && barcodeToProductId.has(safeBaseBc)) {
          safeBaseBc = null;
        }

        const stmts: D1PreparedStatement[] = [
          c.env.DB.prepare(
            `INSERT INTO products (id, sku, sku_rev, name, category_id, brand, base_unit, cost_price, vat_rate, min_stock, track_batch, is_active, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
          ).bind(
            newId,
            sku,
            reverseLower(sku) ?? '',
            name,
            categoryId,
            brand,
            baseUnitName,
            costPrice,
            vatRate,
            minStock,
            notes,
            now,
            now
          ),
          c.env.DB.prepare(
            `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
             VALUES (?, ?, ?, 1, ?, ?, ?, 1)`
          ).bind(crypto.randomUUID(), newId, baseUnitName, safeBaseBc, reverseLower(safeBaseBc), sellPrice),
        ];

        skuToProductId.set(sku, newId);
        if (safeBaseBc) barcodeToProductId.set(safeBaseBc, newId);

        if (extraUnitName && extraRate > 1) {
          let safeExtraBc: string | null = cleanExtraBarcode;
          if (safeExtraBc && (barcodeToProductId.has(safeExtraBc) || safeExtraBc === safeBaseBc)) {
            safeExtraBc = null;
          }
          const newUnitId = crypto.randomUUID();
          stmts.push(
            c.env.DB.prepare(
              `INSERT INTO product_units (id, product_id, unit_name, conversion_rate, barcode, barcode_rev, sell_price, is_base)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
            ).bind(
              newUnitId,
              newId,
              extraUnitName,
              extraRate,
              safeExtraBc,
              reverseLower(safeExtraBc),
              extraSellPrice
            )
          );
          if (safeExtraBc) barcodeToProductId.set(safeExtraBc, newId);
          existingUnitsByProduct.set(`${newId}::${extraUnitName.toLowerCase()}`, newUnitId);
        }

        if (initialStock !== 0) {
          const batchId = crypto.randomUUID();
          stmts.push(
            c.env.DB.prepare(
              `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
               VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
            ).bind(batchId, newId, batchCode, initialStock, costPrice, now, now),
            c.env.DB.prepare(
              `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
               VALUES (?, ?, ?, 'adjust', ?, ?, ?, 'Import từ Excel', ?, ?)`
            ).bind(
              crypto.randomUUID(),
              newId,
              batchId,
              initialStock,
              costPrice,
              batchCode,
              user.id,
              now
            )
          );
        }

        ops.push({ rowNum, kind: 'create', stmts });
      }
    } catch (err) {
      errors.push({
        row: rowNum,
        message: err instanceof Error ? err.message : 'Lỗi không xác định',
      });
    }
  }

  // 4. Execute in sub-batches (~80 SQL statements per DB.batch call), with per-op fallback on error
  const MAX_STMTS_PER_BATCH = 80;
  let batchOps: PlannedOp[] = [];
  let stmtCount = 0;

  const flushBatch = async () => {
    if (batchOps.length === 0) return;
    const toRun = batchOps;
    batchOps = [];
    stmtCount = 0;
    const flatStmts = toRun.flatMap((op) => op.stmts);
    try {
      await c.env.DB.batch(flatStmts);
      for (const op of toRun) {
        if (op.kind === 'create') created++;
        else updated++;
      }
    } catch {
      for (const op of toRun) {
        try {
          await c.env.DB.batch(op.stmts);
          if (op.kind === 'create') created++;
          else updated++;
        } catch (err) {
          errors.push({
            row: op.rowNum,
            message: err instanceof Error ? err.message : 'Lỗi ghi dữ liệu',
          });
        }
      }
    }
  };

  for (const op of ops) {
    if (batchOps.length > 0 && stmtCount + op.stmts.length > MAX_STMTS_PER_BATCH) {
      await flushBatch();
    }
    batchOps.push(op);
    stmtCount += op.stmts.length;
  }
  await flushBatch();

  return c.json({ created, updated, skipped, errors });
});

export default productsRoutes;
