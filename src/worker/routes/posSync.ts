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

  const [catRes, promoRes, store] = await Promise.all([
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
  ]);

  return c.json({
    server_time: serverTime,
    categories: catRes.results,
    promotions: promoRes.results,
    store,
  });
});

posSyncRoutes.get('/sync/products', async (c) => {
  const user = c.get('user');
  const since = (c.req.query('since') ?? '').trim();
  const afterId = (c.req.query('after_id') ?? '').trim();
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 400) || 400));
  const serverTime = new Date().toISOString();

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (since) {
    where.push('p.updated_at >= ?');
    params.push(since);
  } else {
    where.push('p.is_active = 1');
  }

  if (afterId) {
    where.push('p.id > ?');
    params.push(afterId);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const selectCols = `p.id, p.sku, p.name, p.category_id, c.name as category_name, p.brand,
            p.base_unit, p.cost_price, p.vat_rate, p.min_stock, p.max_stock,
            p.allow_negative_stock, p.show_on_pos, p.image_url, p.last_sold_at,
            p.track_batch, p.is_active, p.notes,
            p.product_type, p.track_inventory, p.is_serial, p.variant_group_id,
            p.attributes_json, p.web_info_json,
            p.created_at, p.updated_at,
            p.stock_qty as total_stock`;

  const { results } = await c.env.DB.prepare(
    `SELECT ${selectCols}
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ${whereClause}
     ORDER BY p.id ASC
     LIMIT ?`
  )
    .bind(...params, limit + 1)
    .all<Omit<ProductWithUnits, 'units'>>();

  const hasMore = results.length > limit;
  const pageRows = hasMore ? results.slice(0, limit) : results;
  const nextAfterId = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

  const activeRows: Omit<ProductWithUnits, 'units'>[] = [];
  const removedIds: string[] = [];
  for (const row of pageRows) {
    if (row.is_active === 1) {
      activeRows.push(row);
    } else {
      removedIds.push(row.id);
    }
  }

  const products = await attachUnits(c.env.DB, activeRows, user.role);

  return c.json({
    products,
    removed_ids: removedIds,
    has_more: hasMore,
    next_after_id: nextAfterId,
    server_time: serverTime,
  });
});

posSyncRoutes.get('/sync/customers', async (c) => {
  const since = (c.req.query('since') ?? '').trim();
  const afterId = (c.req.query('after_id') ?? '').trim();
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 500) || 500));
  const serverTime = new Date().toISOString();

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (since) {
    where.push('c.updated_at >= ?');
    params.push(since);
  }
  if (afterId) {
    where.push('c.id > ?');
    params.push(afterId);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT c.*, cg.name as group_name
     FROM customers c
     LEFT JOIN customer_groups cg ON cg.id = c.group_id
     ${whereClause}
     ORDER BY c.id ASC
     LIMIT ?`
  )
    .bind(...params, limit + 1)
    .all<Customer>();

  const hasMore = results.length > limit;
  const pageRows = hasMore ? results.slice(0, limit) : results;
  const nextAfterId = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;

  return c.json({
    customers: pageRows,
    has_more: hasMore,
    next_after_id: nextAfterId,
    server_time: serverTime,
  });
});

export default posSyncRoutes;
