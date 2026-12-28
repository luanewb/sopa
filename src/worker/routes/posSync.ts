import { Hono } from 'hono';
import type {
  Category,
  Customer,
  ProductUnit,
  ProductWithUnits,
  Promotion,
  StoreSettings,
  UserRole,
} from '../../shared/types';
import { getVietnamDateKey } from '../lib/dates';
import { sanitizeEinvoiceConfigForClient } from '../lib/einvoice';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const posSyncRoutes = new Hono<AppEnv>();

posSyncRoutes.use('*', requireAuth, requireRole('admin', 'cashier'));

function sanitizeProduct<T extends { cost_price?: number }>(product: T, role: UserRole): T {
  if (role === 'cashier') {
    const { cost_price: _hidden, ...rest } = product;
    return rest as T;
  }
  return product;
}

async function attachUnits(
  db: D1Database,
  products: Omit<ProductWithUnits, 'units'>[],
  role: UserRole
): Promise<ProductWithUnits[]> {
  if (products.length === 0) return [];

  const ids = products.map((p) => p.id);
  const unitsByProduct = new Map<string, ProductUnit[]>();

  const chunkSize = 90;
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

async function getStoreForRole(db: D1Database, role: UserRole): Promise<StoreSettings | null> {
  const row = await db.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  if (!row) return null;
  if (role !== 'admin') {
    const { einvoice_config_json: _hidden, ...safe } = row;
    return safe;
  }
  return {
    ...row,
    einvoice_config_json: sanitizeEinvoiceConfigForClient(row.einvoice_config_json),
  };
}

posSyncRoutes.get('/sync/meta', async (c) => {
  const user = c.get('user');
  const serverTime = new Date().toISOString();
  const todayVn = getVietnamDateKey();

  const [catRes, promoRes, store, latestProdRow, latestCustRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, name, description, parent_id, sort_order, product_count, created_at
       FROM categories
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
    ).all<Category>(),
    c.env.DB.prepare(
      `SELECT pr.*, c.name as category_name
       FROM promotions pr
       LEFT JOIN categories c ON c.id = pr.category_id
       WHERE pr.is_active = 1 AND pr.start_date <= ? AND pr.end_date >= ?
       ORDER BY pr.is_active DESC, pr.start_date DESC`
    )
      .bind(todayVn, todayVn)
      .all<Promotion>(),
    getStoreForRole(c.env.DB, user.role),
    c.env.DB.prepare('SELECT updated_at FROM products ORDER BY updated_at DESC LIMIT 1').first<{
      updated_at: string;
    }>(),
    c.env.DB.prepare('SELECT updated_at FROM customers ORDER BY updated_at DESC LIMIT 1').first<{
      updated_at: string;
    }>(),
  ]);

  return c.json({
    server_time: serverTime,
    categories: catRes.results,
    promotions: promoRes.results,
    store,
    latest_product_updated_at: latestProdRow?.updated_at ?? null,
    latest_customer_updated_at: latestCustRow?.updated_at ?? null,
  });
});

posSyncRoutes.get('/sync/products', async (c) => {
  const user = c.get('user');
  const since = (c.req.query('since') ?? '').trim();
  const afterRowidRaw = Number(c.req.query('after_rowid') ?? 0);
  let afterRowid = Number.isInteger(afterRowidRaw) && afterRowidRaw > 0 ? afterRowidRaw : 0;
  const afterUpdatedAt = (c.req.query('after_updated_at') ?? '').trim();
  const afterId = (c.req.query('after_id') ?? '').trim();
  const limit = Math.min(1000, Math.max(1, Number(c.req.query('limit') ?? 1000) || 1000));
  const serverTime = new Date().toISOString();

  const selectCols = `p.rowid as _rowid, p.id, p.sku, p.name, p.category_id, c.name as category_name, p.brand,
            p.base_unit, p.cost_price, p.vat_rate, p.min_stock, p.max_stock,
            p.allow_negative_stock, p.show_on_pos, p.image_url, p.last_sold_at,
            p.track_batch, p.is_active, p.notes,
            p.product_type, p.track_inventory, p.is_serial, p.variant_group_id,
            p.attributes_json, p.web_info_json,
            p.created_at, p.updated_at,
            p.stock_qty as total_stock`;

  type ProductSyncRow = Omit<ProductWithUnits, 'units'> & { _rowid: number };

  let sql: string;
  let params: (string | number)[];

  if (since) {
    if (afterUpdatedAt && afterRowid > 0) {
      sql = `SELECT ${selectCols}
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE (p.updated_at, p.rowid) > (?, ?)
             ORDER BY p.updated_at ASC, p.rowid ASC
             LIMIT ?`;
      params = [afterUpdatedAt, afterRowid, limit + 1];
    } else {
      sql = `SELECT ${selectCols}
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE p.updated_at >= ?
             ORDER BY p.updated_at ASC, p.rowid ASC
             LIMIT ?`;
      params = [since, limit + 1];
    }
  } else {
    if (afterRowid === 0 && afterId) {
      const legacy = await c.env.DB.prepare('SELECT rowid FROM products WHERE id = ?')
        .bind(afterId)
        .first<{ rowid: number }>();
      if (legacy?.rowid) {
        afterRowid = legacy.rowid;
      }
    }
    if (afterRowid > 0) {
      sql = `SELECT ${selectCols}
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE p.rowid > ?
             ORDER BY p.rowid ASC
             LIMIT ?`;
      params = [afterRowid, limit + 1];
    } else {
      sql = `SELECT ${selectCols}
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             ORDER BY p.rowid ASC
             LIMIT ?`;
      params = [limit + 1];
    }
  }

  const { results } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all<ProductSyncRow>();

  const hasMore = results.length > limit;
  const pageRows = hasMore ? results.slice(0, limit) : results;
  const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;

  const activeRows: Omit<ProductWithUnits, 'units'>[] = [];
  const removedIds: string[] = [];
  for (const row of pageRows) {
    const { _rowid: _ignored, ...cleanRow } = row;
    if (cleanRow.is_active === 1) {
      activeRows.push(cleanRow);
    } else {
      removedIds.push(cleanRow.id);
    }
  }

  const products = await attachUnits(c.env.DB, activeRows, user.role);

  return c.json({
    products,
    removed_ids: removedIds,
    has_more: hasMore,
    next_after_id: hasMore && lastRow ? lastRow.id : null,
    next_after_rowid: hasMore && lastRow ? lastRow._rowid : null,
    next_after_updated_at: hasMore && lastRow ? lastRow.updated_at : null,
    server_time: serverTime,
  });
});

posSyncRoutes.get('/sync/customers', async (c) => {
  const since = (c.req.query('since') ?? '').trim();
  const afterRowidRaw = Number(c.req.query('after_rowid') ?? 0);
  let afterRowid = Number.isInteger(afterRowidRaw) && afterRowidRaw > 0 ? afterRowidRaw : 0;
  const afterUpdatedAt = (c.req.query('after_updated_at') ?? '').trim();
  const afterId = (c.req.query('after_id') ?? '').trim();
  const limit = Math.min(1000, Math.max(1, Number(c.req.query('limit') ?? 1000) || 1000));
  const serverTime = new Date().toISOString();

  type CustomerSyncRow = Customer & { _rowid: number };

  let sql: string;
  let params: (string | number)[];

  if (since) {
    if (afterUpdatedAt && afterRowid > 0) {
      sql = `SELECT c.rowid as _rowid, c.*, cg.name as group_name
             FROM customers c
             LEFT JOIN customer_groups cg ON cg.id = c.group_id
             WHERE (c.updated_at, c.rowid) > (?, ?)
             ORDER BY c.updated_at ASC, c.rowid ASC
             LIMIT ?`;
      params = [afterUpdatedAt, afterRowid, limit + 1];
    } else {
      sql = `SELECT c.rowid as _rowid, c.*, cg.name as group_name
             FROM customers c
             LEFT JOIN customer_groups cg ON cg.id = c.group_id
             WHERE c.updated_at >= ?
             ORDER BY c.updated_at ASC, c.rowid ASC
             LIMIT ?`;
      params = [since, limit + 1];
    }
  } else {
    if (afterRowid === 0 && afterId) {
      const legacy = await c.env.DB.prepare('SELECT rowid FROM customers WHERE id = ?')
        .bind(afterId)
        .first<{ rowid: number }>();
      if (legacy?.rowid) {
        afterRowid = legacy.rowid;
      }
    }
    if (afterRowid > 0) {
      sql = `SELECT c.rowid as _rowid, c.*, cg.name as group_name
             FROM customers c
             LEFT JOIN customer_groups cg ON cg.id = c.group_id
             WHERE c.rowid > ?
             ORDER BY c.rowid ASC
             LIMIT ?`;
      params = [afterRowid, limit + 1];
    } else {
      sql = `SELECT c.rowid as _rowid, c.*, cg.name as group_name
             FROM customers c
             LEFT JOIN customer_groups cg ON cg.id = c.group_id
             ORDER BY c.rowid ASC
             LIMIT ?`;
      params = [limit + 1];
    }
  }

  const { results } = await c.env.DB.prepare(sql)
    .bind(...params)
    .all<CustomerSyncRow>();

  const hasMore = results.length > limit;
  const pageRows = hasMore ? results.slice(0, limit) : results;
  const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
  const customers: Customer[] = pageRows.map(({ _rowid: _ignored, ...rest }) => rest);

  return c.json({
    customers,
    has_more: hasMore,
    next_after_id: hasMore && lastRow ? lastRow.id : null,
    next_after_rowid: hasMore && lastRow ? lastRow._rowid : null,
    next_after_updated_at: hasMore && lastRow ? lastRow.updated_at : null,
    server_time: serverTime,
  });
});

export default posSyncRoutes;
