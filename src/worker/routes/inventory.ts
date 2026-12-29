import { Hono } from 'hono';
import { z } from 'zod';
import type {
  BatchAlertItem,
  PurchaseOrder,
  PurchaseOrderDetail,
  PurchaseOrderItem,
  StockMovement,
  StocktakeDetail,
  StocktakeItem,
  StocktakeSession,
} from '../../shared/types';
import { logAudit } from '../lib/audit';
import { compactDateKey, getVietnamDateKey, getVietnamDayRangeUtc } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const inventoryRoutes = new Hono<AppEnv>();

inventoryRoutes.use('*', requireAuth, requireRole('admin', 'warehouse'));

function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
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

async function generatePoCode(db: D1Database): Promise<string> {
  const prefix = `PN${compactDateKey()}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(po_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM purchase_orders WHERE po_code LIKE ?`
    )
    .bind(prefix, `${prefix}%`)
    .first<{ max_num: number | null }>();
  return `${prefix}${String((row?.max_num ?? 0) + 1).padStart(4, '0')}`;
}

async function generatePcCode(db: D1Database): Promise<string> {
  const prefix = `PC${compactDateKey()}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(tx_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM cashbook_transactions WHERE tx_code LIKE ?`
    )
    .bind(prefix, `${prefix}%`)
    .first<{ max_num: number | null }>();
  return `${prefix}${String((row?.max_num ?? 0) + 1).padStart(4, '0')}`;
}

inventoryRoutes.get('/purchase-orders', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const supplierId = (c.req.query('supplier_id') ?? '').trim();
  const userId = (c.req.query('user_id') ?? '').trim();
  const filter = (c.req.query('filter') ?? 'all').trim();
  const from = (c.req.query('from') ?? '').trim();
  const to = (c.req.query('to') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 25) || 25));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (supplierId) {
    where.push('po.supplier_id = ?');
    params.push(supplierId);
  }
  if (userId) {
    where.push('po.user_id = ?');
    params.push(userId);
  }
  if (filter === 'deleted') {
    where.push("po.status = 'cancelled'");
  } else if (filter === 'debt') {
    where.push('po.debt_amount > 0');
  } else if (filter === 'draft') {
    where.push("po.status = 'draft'");
  } else if (filter === 'missing_cost') {
    where.push('po.total_amount <= 0');
  }
  if (from) {
    where.push('po.created_at >= ?');
    params.push(getVietnamDayRangeUtc(from).startIso);
  }
  if (to) {
    where.push('po.created_at < ?');
    params.push(getVietnamDayRangeUtc(to).endIso);
  }
  if (q) {
    const like = `%${q}%`;
    where.push('(po.po_code LIKE ? OR s.name LIKE ?)');
    params.push(like, like);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [listRes, sumRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT po.*, s.name as supplier_name, u.full_name as user_name,
              (SELECT COUNT(*) FROM purchase_order_items poi WHERE poi.purchase_order_id = po.id) as item_count,
              COALESCE((SELECT SUM(poi.quantity) FROM purchase_order_items poi WHERE poi.purchase_order_id = po.id), 0) as total_qty
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN users u ON u.id = po.user_id
       ${whereClause}
       ORDER BY po.created_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all<PurchaseOrder & { total_qty: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as total_count,
              COALESCE(SUM(po.total_amount), 0) as total_amount,
              COALESCE(SUM(po.debt_amount), 0) as total_debt
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       ${whereClause}`
    )
      .bind(...params)
      .first<{ total_count: number; total_amount: number; total_debt: number }>(),
  ]);

  return c.json({
    purchase_orders: listRes.results,
    total: sumRow?.total_count ?? 0,
    total_amount: sumRow?.total_amount ?? 0,
    total_debt: sumRow?.total_debt ?? 0,
    page,
    limit,
  });
});

inventoryRoutes.get('/stock-summary', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const categoryId = (c.req.query('category_id') ?? '').trim();
  const brand = (c.req.query('brand') ?? '').trim();
  const stockFilter = (c.req.query('stock_filter') ?? 'in_stock').trim();
  const status = (c.req.query('status') ?? 'active').trim();
  const sortBy = (c.req.query('sort_by') ?? 'name').trim();
  const sortDir = c.req.query('sort_dir') === 'desc' ? 'DESC' : 'ASC';
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 25) || 25));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (status === 'active') where.push('p.is_active = 1');
  else if (status === 'inactive') where.push('p.is_active = 0');

  if (categoryId === '__none__') where.push('p.category_id IS NULL');
  else if (categoryId) {
    where.push('p.category_id = ?');
    params.push(categoryId);
  }
  if (brand) {
    where.push('p.brand = ?');
    params.push(brand);
  }
  if (q) {
    where.push('(p.name LIKE ? OR p.sku LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (stockFilter === 'in_stock') where.push('p.stock_qty > 0');
  else if (stockFilter === 'out_of_stock') where.push('p.stock_qty <= 0');
  else if (stockFilter === 'low_stock') where.push('p.stock_qty > 0 AND p.stock_qty <= p.min_stock');
  else if (stockFilter === 'over_stock') where.push('p.max_stock > 0 AND p.stock_qty > p.max_stock');
  else if (stockFilter === 'slow_moving') {
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
    where.push('p.stock_qty > 0 AND (p.last_sold_at IS NULL OR p.last_sold_at < ?) AND p.created_at < ?');
    params.push(cutoff, cutoff);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const orderCol =
    sortBy === 'stock'
      ? `p.stock_qty ${sortDir}`
      : sortBy === 'cost_value'
      ? `(p.stock_qty * p.cost_price) ${sortDir}`
      : sortBy === 'sell_value'
      ? `(p.stock_qty * COALESCE((SELECT sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0)) ${sortDir}`
      : `p.name COLLATE NOCASE ${sortDir}`;

  const [kpiRow, listRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) as total_count,
              COALESCE(SUM(CASE WHEN p.stock_qty > 0 THEN p.stock_qty ELSE 0 END), 0) as total_qty,
              COALESCE(SUM(CASE WHEN p.stock_qty > 0 THEN p.stock_qty * p.cost_price ELSE 0 END), 0) as total_cost_value,
              COALESCE(SUM(CASE WHEN p.stock_qty > 0 THEN p.stock_qty * COALESCE((SELECT sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0) ELSE 0 END), 0) as total_sell_value
       FROM products p
       ${whereClause}`
    )
      .bind(...params)
      .first<{
        total_count: number;
        total_qty: number;
        total_cost_value: number;
        total_sell_value: number;
      }>(),
    c.env.DB.prepare(
      `SELECT p.id, p.sku, p.name, p.base_unit, p.stock_qty, p.cost_price,
              COALESCE((SELECT sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0) as sell_price,
              (p.stock_qty * p.cost_price) as cost_value,
              (p.stock_qty * COALESCE((SELECT sell_price FROM product_units pu WHERE pu.product_id = p.id AND pu.is_base = 1 LIMIT 1), 0)) as sell_value
       FROM products p
       ${whereClause}
       ORDER BY ${orderCol}
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all(),
  ]);

  return c.json({
    date: getVietnamDateKey(),
    total: kpiRow?.total_count ?? 0,
    total_qty: Math.round(kpiRow?.total_qty ?? 0),
    total_cost_value: Math.round(kpiRow?.total_cost_value ?? 0),
    total_sell_value: Math.round(kpiRow?.total_sell_value ?? 0),
    items: listRes.results,
    page,
    limit,
  });
});

inventoryRoutes.get('/in-out-stock', async (c) => {
  const today = getVietnamDateKey();
  const from = (c.req.query('from') ?? `${today.slice(0, 7)}-01`).slice(0, 10);
  const to = (c.req.query('to') ?? today).slice(0, 10);
  const q = (c.req.query('q') ?? '').trim();
  const categoryId = (c.req.query('category_id') ?? '').trim();
  const brand = (c.req.query('brand') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 25) || 25));
  const offset = (page - 1) * limit;

  const startIso = getVietnamDayRangeUtc(from).startIso;
  const endIso = getVietnamDayRangeUtc(to).endIso;

  const where: string[] = ['p.is_active = 1'];
  const params: (string | number)[] = [];
  if (q) {
    where.push('(p.name LIKE ? OR p.sku LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (categoryId) {
    where.push('p.category_id = ?');
    params.push(categoryId);
  }
  if (brand) {
    where.push('p.brand = ?');
    params.push(brand);
  }
  const whereClause = `WHERE ${where.join(' AND ')}`;

  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.sku, p.name, p.base_unit,
            COALESCE((SELECT SUM(m.quantity_change) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at < ?), 0) as opening_qty,
            COALESCE((SELECT SUM(m.quantity_change) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at >= ? AND m.created_at < ? AND m.quantity_change > 0), 0) as in_qty,
            COALESCE((SELECT SUM(ABS(m.quantity_change)) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at >= ? AND m.created_at < ? AND m.quantity_change < 0), 0) as out_qty
     FROM products p
     ${whereClause}
     ORDER BY p.name COLLATE NOCASE ASC
     LIMIT 500`
  )
    .bind(startIso, startIso, endIso, startIso, endIso, ...params)
    .all<{
      id: string;
      sku: string;
      name: string;
      base_unit: string;
      opening_qty: number;
      in_qty: number;
      out_qty: number;
    }>();

  let sumOpen = 0;
  let sumIn = 0;
  let sumOut = 0;
  let sumClose = 0;
  const rows = results.map((r) => {
    const close = Number((r.opening_qty + r.in_qty - r.out_qty).toFixed(4));
    sumOpen += r.opening_qty;
    sumIn += r.in_qty;
    sumOut += r.out_qty;
    sumClose += close;
    return { ...r, closing_qty: close };
  });

  return c.json({
    from,
    to,
    kpis: {
      opening_qty: Math.round(sumOpen),
      in_qty: Math.round(sumIn),
      out_qty: Math.round(sumOut),
      closing_qty: Math.round(sumClose),
    },
    total: rows.length,
    items: rows.slice(offset, offset + limit),
    page,
    limit,
  });
});

inventoryRoutes.get('/stocktakes', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const status = (c.req.query('status') ?? '').trim();
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q) {
    where.push('st.code LIKE ?');
    params.push(`%${q}%`);
  }
  if (status === 'draft' || status === 'completed') {
    where.push('st.status = ?');
    params.push(status);
  }
  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT st.*, u1.full_name as created_by_name, u2.full_name as balanced_by_name
     FROM stocktake_sessions st
     LEFT JOIN users u1 ON u1.id = st.created_by
     LEFT JOIN users u2 ON u2.id = st.balanced_by
     ${whereClause}
     ORDER BY st.created_at DESC
     LIMIT 100`
  )
    .bind(...params)
    .all<StocktakeSession>();
  return c.json({ sessions: results });
});

inventoryRoutes.get('/stocktakes/:id', async (c) => {
  const id = c.req.param('id');
  const session = await c.env.DB.prepare(
    `SELECT st.*, u1.full_name as created_by_name, u2.full_name as balanced_by_name
     FROM stocktake_sessions st
     LEFT JOIN users u1 ON u1.id = st.created_by
     LEFT JOIN users u2 ON u2.id = st.balanced_by
     WHERE st.id = ?`
  )
    .bind(id)
    .first<StocktakeSession>();
  if (!session) return c.json({ error: 'Không tìm thấy phiếu kiểm kê.' }, 404);
  const { results: items } = await c.env.DB.prepare(
    `SELECT si.*, p.sku as product_sku, p.name as product_name, p.base_unit
     FROM stocktake_items si
     LEFT JOIN products p ON p.id = si.product_id
     WHERE si.session_id = ?`
  )
    .bind(id)
    .all<StocktakeItem>();
  return c.json({ session: { ...session, items } satisfies StocktakeDetail });
});

inventoryRoutes.post('/stocktakes', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      notes: z.string().trim().max(400).optional().default(''),
      balance_now: z.boolean().optional().default(true),
      items: z
        .array(
          z.object({
            product_id: z.string().min(1),
            actual_qty: z.coerce.number().min(0),
            notes: z.string().trim().max(200).optional().default(''),
          })
        )
        .min(1, 'Vui lòng chọn ít nhất 1 sản phẩm để kiểm kê'),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const now = new Date().toISOString();
  const sessionId = crypto.randomUUID();
  const prefix = `PKK${compactDateKey()}-`;
  const maxRow = await c.env.DB.prepare(
    `SELECT MAX(CAST(SUBSTR(code, LENGTH(?) + 1) AS INTEGER)) as max_num FROM stocktake_sessions WHERE code LIKE ?`
  )
    .bind(prefix, `${prefix}%`)
    .first<{ max_num: number | null }>();
  const code = `${prefix}${String((maxRow?.max_num ?? 0) + 1).padStart(4, '0')}`;

  const stmts: D1PreparedStatement[] = [];
  let totalDiff = 0;

  const prepared: { productId: string; sysQty: number; actQty: number; diff: number; notes: string; cost: number }[] = [];
  for (const item of parsed.data.items) {
    const prod = await c.env.DB.prepare(
      'SELECT id, stock_qty, cost_price FROM products WHERE id = ?'
    )
      .bind(item.product_id)
      .first<{ id: string; stock_qty: number; cost_price: number }>();
    if (!prod) continue;
    const diff = Number((item.actual_qty - prod.stock_qty).toFixed(4));
    totalDiff += diff;
    prepared.push({
      productId: prod.id,
      sysQty: prod.stock_qty,
      actQty: item.actual_qty,
      diff,
      notes: item.notes,
      cost: prod.cost_price,
    });
  }

  const status = parsed.data.balance_now ? 'completed' : 'draft';
  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO stocktake_sessions (
        id, code, status, total_items, total_diff, notes, created_by, balanced_by, created_at, balanced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      sessionId,
      code,
      status,
      prepared.length,
      totalDiff,
      parsed.data.notes,
      user.id,
      status === 'completed' ? user.id : null,
      now,
      status === 'completed' ? now : null
    )
  );

  for (const p of prepared) {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO stocktake_items (id, session_id, product_id, system_qty, actual_qty, diff_qty, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(crypto.randomUUID(), sessionId, p.productId, p.sysQty, p.actQty, p.diff, p.notes)
    );

    if (status === 'completed' && p.diff !== 0) {
      if (p.diff > 0) {
        const batchId = crypto.randomUUID();
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
          ).bind(batchId, p.productId, `KK-${compactDateKey()}`, p.diff, p.cost, now, now),
          c.env.DB.prepare(
            `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
             VALUES (?, ?, ?, 'adjust', ?, ?, ?, ?, ?, ?)`
          ).bind(crypto.randomUUID(), p.productId, batchId, p.diff, p.cost, code, `Kiểm kê thừa (+${p.diff})`, user.id, now)
        );
      } else {
        const { results: batches } = await c.env.DB.prepare(
          `SELECT id, quantity FROM inventory_batches WHERE product_id = ? AND quantity > 0
           ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC`
        )
          .bind(p.productId)
          .all<{ id: string; quantity: number }>();
        let rem = Math.abs(p.diff);
        for (const b of batches) {
          if (rem <= 0) break;
          const take = Math.min(b.quantity, rem);
          stmts.push(
            c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?').bind(take, b.id),
            c.env.DB.prepare(
              `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
               VALUES (?, ?, ?, 'adjust', ?, ?, ?, ?, ?, ?)`
            ).bind(crypto.randomUUID(), p.productId, b.id, -take, p.cost, code, `Kiểm kê thiếu (-${take})`, user.id, now)
          );
          rem = Number((rem - take).toFixed(4));
        }
      }
    }
  }

  await c.env.DB.batch(stmts);
  await logAudit(c.env.DB, user, 'Tồn kho', 'Kiểm kê', `Lập phiếu kiểm kê ${code} (${prepared.length} mặt hàng)`);

  return c.json({ id: sessionId, code, message: `Đã lưu phiếu kiểm kê ${code}.` }, 201);
});

inventoryRoutes.get('/purchase-orders/:id', async (c) => {
  const id = c.req.param('id');
  const po = await c.env.DB.prepare(
    `SELECT po.*, s.name as supplier_name, u.full_name as user_name
     FROM purchase_orders po
     LEFT JOIN suppliers s ON s.id = po.supplier_id
     LEFT JOIN users u ON u.id = po.user_id
     WHERE po.id = ?`
  )
    .bind(id)
    .first<PurchaseOrder>();

  if (!po) {
    return c.json({ error: 'Không tìm thấy phiếu nhập hàng.' }, 404);
  }

  const { results: items } = await c.env.DB.prepare(
    `SELECT poi.*, p.name as product_name, p.sku as product_sku
     FROM purchase_order_items poi
     LEFT JOIN products p ON p.id = poi.product_id
     WHERE poi.purchase_order_id = ?`
  )
    .bind(id)
    .all<PurchaseOrderItem>();

  const detail: PurchaseOrderDetail = { ...po, items };
  return c.json({ purchase_order: detail });
});

const createPoSchema = z.object({
  supplier_id: z.string().trim().optional().nullable(),
  discount_amount: z.coerce.number().int().min(0).optional().default(0),
  paid_amount: z.coerce.number().int().min(0).optional().default(0),
  payment_method: z.enum(['cash', 'transfer', 'card']).optional().default('cash'),
  status: z.enum(['completed', 'draft']).optional().default('completed'),
  received_at: z.string().trim().optional(),
  notes: z.string().trim().max(400).optional().default(''),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        unit_id: z.string().min(1),
        quantity: z.coerce.number().positive('Số lượng nhập phải lớn hơn 0'),
        unit_cost: z.coerce.number().int().min(0, 'Đơn giá nhập không được âm'),
        sell_price: z.coerce.number().int().min(0).optional(),
        vat_rate: z.coerce.number().optional().default(0),
        batch_code: z.string().trim().max(60).optional().default(''),
        expiry_date: z.string().trim().optional().nullable(),
      })
    )
    .min(1, 'Phiếu nhập phải có ít nhất 1 sản phẩm'),
});

inventoryRoutes.post('/purchase-orders', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = createPoSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Thông tin phiếu nhập không hợp lệ.' },
      400
    );
  }

  const data = parsed.data;
  const isDraft = data.status === 'draft';
  const supplierId = data.supplier_id?.trim() ? data.supplier_id.trim() : null;
  if (supplierId) {
    const sup = await c.env.DB.prepare('SELECT id FROM suppliers WHERE id = ?')
      .bind(supplierId)
      .first<{ id: string }>();
    if (!sup) {
      return c.json({ error: 'Không tìm thấy nhà cung cấp đã chọn.' }, 404);
    }
  }

  const poId = crypto.randomUUID();
  const poCode = await generatePoCode(c.env.DB);
  const now = new Date().toISOString();
  const todayVn = getVietnamDateKey();
  const receivedAt = data.received_at?.trim() || now;

  // Track running stock & cost per product inside this PO (handles duplicate product lines)
  const runningState = new Map<string, { stock: number; cost: number }>();
  const unitSellPriceUpdates = new Map<string, number>();

  let subtotal = 0;
  let totalVat = 0;
  const stmts: D1PreparedStatement[] = [];
  const itemStmts: D1PreparedStatement[] = [];

  for (const item of data.items) {
    const row = await c.env.DB.prepare(
      `SELECT p.id as product_id, p.cost_price, p.stock_qty as current_stock,
              pu.id as unit_id, pu.unit_name, pu.conversion_rate, pu.sell_price as current_sell_price
       FROM products p
       INNER JOIN product_units pu ON pu.product_id = p.id
       WHERE p.id = ? AND pu.id = ?`
    )
      .bind(item.product_id, item.unit_id)
      .first<{
        product_id: string;
        cost_price: number;
        current_stock: number;
        unit_id: string;
        unit_name: string;
        conversion_rate: number;
        current_sell_price: number;
      }>();

    if (!row) {
      return c.json({ error: 'Sản phẩm hoặc đơn vị tính không tồn tại.' }, 400);
    }

    const baseQty = Number((item.quantity * row.conversion_rate).toFixed(4));
    const baseUnitCost = Math.round(item.unit_cost / row.conversion_rate);
    const lineSub = Math.round(item.unit_cost * item.quantity);
    const vatRate = item.vat_rate > 0 ? item.vat_rate : 0;
    const lineVat = vatRate > 0 ? Math.round((lineSub * vatRate) / 100) : 0;
    const lineTotal = lineSub + lineVat;

    subtotal += lineSub;
    totalVat += lineVat;

    if (item.sell_price !== undefined && item.sell_price !== row.current_sell_price) {
      unitSellPriceUpdates.set(row.unit_id, item.sell_price);
    }

    const batchCode = item.batch_code || `LO-${compactDateKey(todayVn)}`;
    const expiryDate =
      item.expiry_date && item.expiry_date.trim().length >= 8
        ? item.expiry_date.trim().slice(0, 10)
        : null;

    if (isDraft) {
      itemStmts.push(
        c.env.DB.prepare(
          `INSERT INTO purchase_order_items (
            id, purchase_order_id, product_id, unit_id, unit_name, conversion_rate,
            quantity, base_quantity, unit_cost, vat_rate, vat_amount, line_total,
            batch_code, expiry_date, batch_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
        ).bind(
          crypto.randomUUID(),
          poId,
          row.product_id,
          row.unit_id,
          row.unit_name,
          row.conversion_rate,
          item.quantity,
          baseQty,
          item.unit_cost,
          item.vat_rate,
          lineVat,
          lineTotal,
          batchCode,
          expiryDate
        )
      );
      continue;
    }

    // Weighted average cost calculation
    const prev = runningState.get(row.product_id) ?? {
      stock: Math.max(0, Number(row.current_stock ?? 0)),
      cost: row.cost_price,
    };
    const nextTotalQty = prev.stock + baseQty;
    const newAvgCost =
      nextTotalQty > 0
        ? Math.round((prev.stock * prev.cost + baseQty * baseUnitCost) / nextTotalQty)
        : baseUnitCost;
    runningState.set(row.product_id, { stock: nextTotalQty, cost: newAvgCost });

    const batchId = crypto.randomUUID();

    itemStmts.push(
      c.env.DB.prepare(
        `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(batchId, row.product_id, batchCode, expiryDate, baseQty, baseUnitCost, receivedAt, now),
      c.env.DB.prepare(
        `INSERT INTO purchase_order_items (
          id, purchase_order_id, product_id, unit_id, unit_name, conversion_rate,
          quantity, base_quantity, unit_cost, vat_rate, vat_amount, line_total,
          batch_code, expiry_date, batch_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        poId,
        row.product_id,
        row.unit_id,
        row.unit_name,
        row.conversion_rate,
        item.quantity,
        baseQty,
        item.unit_cost,
        item.vat_rate,
        lineVat,
        lineTotal,
        batchCode,
        expiryDate,
        batchId
      ),
      c.env.DB.prepare(
        `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
         VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        row.product_id,
        batchId,
        baseQty,
        baseUnitCost,
        poCode,
        `Nhập hàng ${poCode} (${item.quantity} ${row.unit_name})`,
        user.id,
        now
      )
    );
  }

  const totalAmount = Math.max(0, subtotal - data.discount_amount + totalVat);
  if (data.paid_amount > totalAmount) {
    return c.json({ error: 'Số tiền thanh toán không được vượt quá tổng phiếu nhập.' }, 400);
  }
  const debtAmount = totalAmount - data.paid_amount;

  if (!isDraft && debtAmount > 0 && !supplierId) {
    return c.json(
      { error: 'Vui lòng chọn nhà cung cấp khi ghi công nợ phiếu nhập.' },
      400
    );
  }

  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO purchase_orders (
        id, po_code, supplier_id, user_id, subtotal, discount_amount, vat_amount,
        total_amount, paid_amount, debt_amount, status, notes, received_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      poId,
      poCode,
      supplierId,
      user.id,
      subtotal,
      data.discount_amount,
      totalVat,
      totalAmount,
      data.paid_amount,
      debtAmount,
      isDraft ? 'draft' : 'completed',
      data.notes,
      receivedAt,
      now
    )
  );

  stmts.push(...itemStmts);

  if (!isDraft) {
    // Update weighted average cost on each product
    for (const [productId, state] of runningState.entries()) {
      stmts.push(
        c.env.DB.prepare('UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?').bind(
          state.cost,
          now,
          productId
        )
      );
    }

    // Update sell price on units if user modified them in purchase form
    for (const [unitId, newSellPrice] of unitSellPriceUpdates.entries()) {
      stmts.push(
        c.env.DB.prepare('UPDATE product_units SET sell_price = ? WHERE id = ?').bind(
          newSellPrice,
          unitId
        )
      );
    }

    // Update supplier debt
    if (debtAmount > 0 && supplierId) {
      stmts.push(
        c.env.DB.prepare('UPDATE suppliers SET debt = debt + ?, updated_at = ? WHERE id = ?').bind(
          debtAmount,
          now,
          supplierId
        )
      );
    }

    // Cashbook expense for paid portion
    if (data.paid_amount > 0) {
      const pcCode = await generatePcCode(c.env.DB);
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
           VALUES (?, ?, 'expense', 'nhap_hang', ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          pcCode,
          data.paid_amount,
          data.payment_method,
          poCode,
          `Thanh toán phiếu nhập ${poCode}`,
          user.id,
          todayVn,
          now
        )
      );
    }
  }

  await c.env.DB.batch(stmts);

  return c.json(
    {
      purchase_order: {
        id: poId,
        po_code: poCode,
        status: isDraft ? 'draft' : 'completed',
        subtotal,
        discount_amount: data.discount_amount,
        vat_amount: totalVat,
        total_amount: totalAmount,
        paid_amount: data.paid_amount,
        debt_amount: debtAmount,
        received_at: receivedAt,
      },
      message: isDraft ? `Đã lưu tạm phiếu nhập ${poCode}.` : `Đã tạo phiếu nhập ${poCode}.`,
    },
    201
  );
});

inventoryRoutes.post('/purchase-orders/:id/complete', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const parsedBody = z
    .object({
      payment_method: z.enum(['cash', 'transfer', 'card']).optional().default('cash'),
    })
    .safeParse(body);
  const paymentMethod = parsedBody.success ? parsedBody.data.payment_method : 'cash';

  const po = await c.env.DB.prepare('SELECT * FROM purchase_orders WHERE id = ?')
    .bind(id)
    .first<PurchaseOrder>();
  if (!po) {
    return c.json({ error: 'Không tìm thấy phiếu nhập hàng.' }, 404);
  }
  if (po.status !== 'draft') {
    return c.json({ error: 'Chỉ có thể hoàn thành phiếu nhập đang ở trạng thái lưu tạm.' }, 400);
  }
  if (po.debt_amount > 0 && !po.supplier_id) {
    return c.json(
      { error: 'Vui lòng chọn nhà cung cấp khi ghi công nợ phiếu nhập.' },
      400
    );
  }

  const { results: items } = await c.env.DB.prepare(
    'SELECT * FROM purchase_order_items WHERE purchase_order_id = ?'
  )
    .bind(id)
    .all<PurchaseOrderItem>();
  if (items.length === 0) {
    return c.json({ error: 'Phiếu nhập tạm không có sản phẩm nào.' }, 400);
  }

  const now = new Date().toISOString();
  const todayVn = getVietnamDateKey();
  const runningState = new Map<string, { stock: number; cost: number }>();
  const stmts: D1PreparedStatement[] = [];

  for (const item of items) {
    const prod = await c.env.DB.prepare(
      'SELECT id, cost_price, stock_qty as current_stock FROM products WHERE id = ?'
    )
      .bind(item.product_id)
      .first<{ id: string; cost_price: number; current_stock: number }>();
    if (!prod) continue;

    const convRate = item.conversion_rate > 0 ? item.conversion_rate : 1;
    const baseQty = item.base_quantity > 0 ? item.base_quantity : Number((item.quantity * convRate).toFixed(4));
    const baseUnitCost = Math.round(item.unit_cost / convRate);
    const prev = runningState.get(prod.id) ?? {
      stock: Math.max(0, Number(prod.current_stock ?? 0)),
      cost: prod.cost_price,
    };
    const nextTotalQty = prev.stock + baseQty;
    const newAvgCost =
      nextTotalQty > 0
        ? Math.round((prev.stock * prev.cost + baseQty * baseUnitCost) / nextTotalQty)
        : baseUnitCost;
    runningState.set(prod.id, { stock: nextTotalQty, cost: newAvgCost });

    const batchId = crypto.randomUUID();
    const batchCode = item.batch_code || `LO-${compactDateKey(todayVn)}`;

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(batchId, prod.id, batchCode, item.expiry_date || null, baseQty, baseUnitCost, po.received_at || now, now),
      c.env.DB.prepare('UPDATE purchase_order_items SET batch_id = ? WHERE id = ?').bind(
        batchId,
        item.id
      ),
      c.env.DB.prepare(
        `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
         VALUES (?, ?, ?, 'purchase', ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        prod.id,
        batchId,
        baseQty,
        baseUnitCost,
        po.po_code,
        `Nhập hàng ${po.po_code} (${item.quantity} ${item.unit_name})`,
        user.id,
        now
      )
    );
  }

  for (const [productId, state] of runningState.entries()) {
    stmts.push(
      c.env.DB.prepare('UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?').bind(
        state.cost,
        now,
        productId
      )
    );
  }

  if (po.debt_amount > 0 && po.supplier_id) {
    stmts.push(
      c.env.DB.prepare('UPDATE suppliers SET debt = debt + ?, updated_at = ? WHERE id = ?').bind(
        po.debt_amount,
        now,
        po.supplier_id
      )
    );
  }

  if (po.paid_amount > 0) {
    const pcCode = await generatePcCode(c.env.DB);
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
         VALUES (?, ?, 'expense', 'nhap_hang', ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        pcCode,
        po.paid_amount,
        paymentMethod,
        po.po_code,
        `Thanh toán phiếu nhập ${po.po_code}`,
        user.id,
        todayVn,
        now
      )
    );
  }

  stmts.push(
    c.env.DB.prepare("UPDATE purchase_orders SET status = 'completed' WHERE id = ?").bind(id)
  );

  await c.env.DB.batch(stmts);
  return c.json({ ok: true, message: `Đã hoàn thành phiếu nhập ${po.po_code}.` });
});

inventoryRoutes.delete('/purchase-orders/:id', async (c) => {
  const id = c.req.param('id');
  const po = await c.env.DB.prepare('SELECT id, po_code, status FROM purchase_orders WHERE id = ?')
    .bind(id)
    .first<{ id: string; po_code: string; status: string }>();
  if (!po) {
    return c.json({ error: 'Không tìm thấy phiếu nhập hàng.' }, 404);
  }
  if (po.status !== 'draft') {
    return c.json({ error: 'Chỉ được phép xóa phiếu nhập đang lưu tạm.' }, 400);
  }
  await c.env.DB.prepare('DELETE FROM purchase_orders WHERE id = ?').bind(id).run();
  return c.json({ ok: true, message: `Đã xóa phiếu tạm ${po.po_code}.` });
});

inventoryRoutes.get('/batches', async (c) => {
  const rawFilter = (c.req.query('filter') ?? 'in_stock').trim();
  const filter =
    rawFilter === 'all'
      ? 'in_stock'
      : rawFilter === '15'
      ? 'expiring_15'
      : rawFilter === '30'
      ? 'expiring_30'
      : rawFilter;
  const q = (c.req.query('q') ?? '').trim();
  const limit = Math.min(300, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
  const offset = Math.max(0, Number(c.req.query('offset') ?? 0) || 0);
  const todayVn = getVietnamDateKey();
  const plus15End = `${addDaysToDateKey(todayVn, 15)}T23:59:59`;
  const plus30End = `${addDaysToDateKey(todayVn, 30)}T23:59:59`;

  const alertsPromise = c.env.DB.prepare(
    `SELECT
       SUM(CASE WHEN expiry_date < ? THEN 1 ELSE 0 END) as expired_count,
       SUM(CASE WHEN expiry_date >= ? AND expiry_date <= ? THEN 1 ELSE 0 END) as expiring_15_count,
       SUM(CASE WHEN expiry_date >= ? AND expiry_date <= ? THEN 1 ELSE 0 END) as expiring_30_count
     FROM inventory_batches
     WHERE quantity > 0 AND expiry_date IS NOT NULL AND expiry_date <= ?`
  )
    .bind(todayVn, todayVn, plus15End, todayVn, plus30End, plus30End)
    .first<{
      expired_count: number | null;
      expiring_15_count: number | null;
      expiring_30_count: number | null;
    }>();

  const where: string[] = [];
  const params: (string | number)[] = [];
  let orderBy = 'ORDER BY b.created_at DESC';

  if (filter === 'in_stock') {
    where.push('b.quantity != 0');
    orderBy = 'ORDER BY b.created_at DESC';
  } else if (filter === 'expired') {
    where.push('b.quantity > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date < ?');
    params.push(todayVn);
    orderBy = 'ORDER BY b.expiry_date ASC, b.created_at DESC';
  } else if (filter === 'expiring_15') {
    where.push(
      'b.quantity > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date >= ? AND b.expiry_date <= ?'
    );
    params.push(todayVn, plus15End);
    orderBy = 'ORDER BY b.expiry_date ASC, b.created_at DESC';
  } else if (filter === 'expiring_30') {
    where.push(
      'b.quantity > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date >= ? AND b.expiry_date <= ?'
    );
    params.push(todayVn, plus30End);
    orderBy = 'ORDER BY b.expiry_date ASC, b.created_at DESC';
  }

  if (q) {
    const matchedIds = new Set<string>();
    const hasWhitespace = /\s/.test(q);
    const ftsQuery = buildFtsQuery(q);
    const lookups: Promise<void>[] = [
      c.env.DB.prepare('SELECT product_id as id FROM product_units WHERE barcode = ? LIMIT 10')
        .bind(q)
        .all<{ id: string }>()
        .then((r) => {
          for (const row of r.results) matchedIds.add(row.id);
        }),
      c.env.DB.prepare('SELECT id FROM products WHERE sku = ? LIMIT 10')
        .bind(q)
        .all<{ id: string }>()
        .then((r) => {
          for (const row of r.results) matchedIds.add(row.id);
        }),
    ];

    if (!hasWhitespace && q.length >= 3) {
      const rev = reverseLower(q);
      if (rev) {
        const revEnd = nextPrefixBound(rev);
        lookups.push(
          c.env.DB.prepare(
            'SELECT product_id as id FROM product_units WHERE barcode_rev IS NOT NULL AND barcode_rev >= ? AND barcode_rev < ? LIMIT 50'
          )
            .bind(rev, revEnd)
            .all<{ id: string }>()
            .then((r) => {
              for (const row of r.results) matchedIds.add(row.id);
            }),
          c.env.DB.prepare('SELECT id FROM products WHERE sku_rev >= ? AND sku_rev < ? LIMIT 50')
            .bind(rev, revEnd)
            .all<{ id: string }>()
            .then((r) => {
              for (const row of r.results) matchedIds.add(row.id);
            })
        );
      }
    }

    if (ftsQuery) {
      lookups.push(
        c.env.DB.prepare(
          `SELECT p.id
           FROM products_fts
           INNER JOIN products p ON p.rowid = products_fts.rowid
           WHERE products_fts MATCH ?
           LIMIT 100`
        )
          .bind(ftsQuery)
          .all<{ id: string }>()
          .then((r) => {
            for (const row of r.results) matchedIds.add(row.id);
          })
      );
    }

    await Promise.all(lookups);
    const idList = [...matchedIds].slice(0, 80);
    const like = `%${q}%`;
    if (idList.length > 0) {
      const placeholders = idList.map(() => '?').join(',');
      where.push(`(b.batch_code LIKE ? OR b.product_id IN (${placeholders}))`);
      params.push(like, ...idList);
    } else {
      where.push('b.batch_code LIKE ?');
      params.push(like);
    }
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [alertsRow, batchesRes] = await Promise.all([
    alertsPromise,
    c.env.DB.prepare(
      `SELECT b.*, p.name as product_name, p.sku as product_sku, p.base_unit
       FROM inventory_batches b
       INNER JOIN products p ON p.id = b.product_id
       ${whereClause}
       ${orderBy}
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all<Omit<BatchAlertItem, 'days_until_expiry'>>(),
  ]);

  const enriched: BatchAlertItem[] = batchesRes.results.map((b) => ({
    ...b,
    days_until_expiry: b.expiry_date ? daysBetweenDateKeys(todayVn, b.expiry_date.slice(0, 10)) : null,
  }));

  const alerts = {
    expired_count: alertsRow?.expired_count ?? 0,
    expiring_15_count: alertsRow?.expiring_15_count ?? 0,
    expiring_30_count: alertsRow?.expiring_30_count ?? 0,
  };

  return c.json({
    batches: enriched,
    alerts,
    summary: alerts,
  });
});

inventoryRoutes.post('/stocktake', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      notes: z.string().trim().max(300).optional().default(''),
      items: z
        .array(
          z.object({
            product_id: z.string().min(1),
            actual_stock: z.coerce.number().min(0, 'Tồn thực tế không được âm'),
          })
        )
        .min(1, 'Vui lòng chọn ít nhất 1 sản phẩm kiểm kho'),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu kiểm kho không hợp lệ.' }, 400);
  }

  const now = new Date().toISOString();
  const todayCompact = compactDateKey();
  const refCode = `KK${todayCompact}-${String(Math.floor(Date.now() % 10000)).padStart(4, '0')}`;
  const stmts: D1PreparedStatement[] = [];
  let adjustedCount = 0;
  let totalSurplus = 0;
  let totalShortage = 0;

  for (const item of parsed.data.items) {
    const prod = await c.env.DB.prepare(
      'SELECT id, cost_price, stock_qty as sys_stock FROM products WHERE id = ?'
    )
      .bind(item.product_id)
      .first<{ id: string; cost_price: number; sys_stock: number }>();

    if (!prod) continue;
    const diff = Number((item.actual_stock - prod.sys_stock).toFixed(4));
    if (diff === 0) continue;
    adjustedCount++;

    if (diff > 0) {
      totalSurplus += diff;
      const batchId = crypto.randomUUID();
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
        ).bind(batchId, prod.id, refCode, diff, prod.cost_price, now, now),
        c.env.DB.prepare(
          `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
           VALUES (?, ?, ?, 'adjust', ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          prod.id,
          batchId,
          diff,
          prod.cost_price,
          refCode,
          parsed.data.notes || `Kiểm kho thừa (+${diff})`,
          user.id,
          now
        )
      );
    } else {
      totalShortage += Math.abs(diff);
      let rem = Math.abs(diff);
      const { results: batches } = await c.env.DB.prepare(
        `SELECT id, quantity FROM inventory_batches
         WHERE product_id = ? AND quantity > 0
         ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, received_at ASC`
      )
        .bind(prod.id)
        .all<{ id: string; quantity: number }>();

      for (const b of batches) {
        if (rem <= 0) break;
        const take = Math.min(b.quantity, rem);
        stmts.push(
          c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?').bind(
            take,
            b.id
          ),
          c.env.DB.prepare(
            `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
             VALUES (?, ?, ?, 'adjust', ?, ?, ?, ?, ?, ?)`
          ).bind(
            crypto.randomUUID(),
            prod.id,
            b.id,
            -take,
            prod.cost_price,
            refCode,
            parsed.data.notes || `Kiểm kho thiếu (-${take})`,
            user.id,
            now
          )
        );
        rem = Number((rem - take).toFixed(4));
      }
    }
  }

  if (stmts.length > 0) {
    await c.env.DB.batch(stmts);
  }

  return c.json({
    ok: true,
    reference_code: refCode,
    adjusted_count: adjustedCount,
    total_surplus: totalSurplus,
    total_shortage: totalShortage,
    message:
      adjustedCount > 0
        ? `Đã cân bằng kho ${adjustedCount} sản phẩm (${refCode}).`
        : 'Tồn kho thực tế khớp 100% với hệ thống.',
  });
});

inventoryRoutes.post('/disposal', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      batch_id: z.string().min(1),
      quantity: z.coerce.number().positive('Số lượng xuất hủy phải lớn hơn 0'),
      reason: z.string().trim().min(1, 'Vui lòng nhập lý do xuất hủy').max(300),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const batch = await c.env.DB.prepare('SELECT * FROM inventory_batches WHERE id = ?')
    .bind(parsed.data.batch_id)
    .first<{ id: string; product_id: string; quantity: number; cost_price: number; batch_code: string }>();
  if (!batch) {
    return c.json({ error: 'Không tìm thấy lô hàng.' }, 404);
  }
  if (parsed.data.quantity > batch.quantity) {
    return c.json({ error: `Số lượng hủy vượt quá tồn lô (${batch.quantity}).` }, 400);
  }

  const now = new Date().toISOString();
  const refCode = `XH${compactDateKey()}-${String(Math.floor(Date.now() % 10000)).padStart(4, '0')}`;
  const disposedValue = Math.round(parsed.data.quantity * batch.cost_price);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?').bind(
      parsed.data.quantity,
      batch.id
    ),
    c.env.DB.prepare(
      `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
       VALUES (?, ?, ?, 'disposal', ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      batch.product_id,
      batch.id,
      -parsed.data.quantity,
      batch.cost_price,
      refCode,
      `Xuất hủy lô ${batch.batch_code}: ${parsed.data.reason}`,
      user.id,
      now
    ),
  ]);

  return c.json({
    ok: true,
    reference_code: refCode,
    disposed_value: disposedValue,
    message: `Đã lập phiếu xuất hủy ${refCode}.`,
  });
});

inventoryRoutes.get('/movements', async (c) => {
  const type = (c.req.query('type') ?? '').trim();
  const productId = (c.req.query('product_id') ?? '').trim();
  const limit = Math.min(300, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (type) {
    where.push('sm.movement_type = ?');
    params.push(type);
  }
  if (productId) {
    where.push('sm.product_id = ?');
    params.push(productId);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT sm.*, p.name as product_name, p.sku as product_sku, p.base_unit,
            b.batch_code, u.full_name as user_name
     FROM stock_movements sm
     LEFT JOIN products p ON p.id = sm.product_id
     LEFT JOIN inventory_batches b ON b.id = sm.batch_id
     LEFT JOIN users u ON u.id = sm.user_id
     ${whereClause}
     ORDER BY sm.created_at DESC
     LIMIT ?`
  )
    .bind(...params, limit)
    .all<StockMovement>();

  return c.json({ movements: results });
});

export default inventoryRoutes;
