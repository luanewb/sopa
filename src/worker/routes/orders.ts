import { Hono } from 'hono';
import { z } from 'zod';
import type {
  AuthUser,
  Order,
  OrderDetail,
  OrderItem,
  StoreSettings,
  UserRole,
} from '../../shared/types';
import { logAudit } from '../lib/audit';
import {
  compactDateKey,
  getVietnamDateKey,
  parseVietnamDateTimeToUtcIso,
} from '../lib/dates';
import { issueEinvoice } from '../lib/einvoice';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const ordersRoutes = new Hono<AppEnv>();

ordersRoutes.use('*', requireAuth, requireRole('admin', 'cashier'));

async function generateOrderCode(
  db: D1Database,
  prefix: 'HD' | 'TH',
  dateKey = getVietnamDateKey()
): Promise<string> {
  const datePart = compactDateKey(dateKey);
  const basePrefix = `${prefix}${datePart}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(order_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM orders
       WHERE order_code LIKE ?`
    )
    .bind(basePrefix, `${basePrefix}%`)
    .first<{ max_num: number | null }>();
  const next = (row?.max_num ?? 0) + 1;
  return `${basePrefix}${String(next).padStart(4, '0')}`;
}

async function generateTxCode(
  db: D1Database,
  prefix: 'PT' | 'PC',
  dateKey = getVietnamDateKey()
): Promise<string> {
  const datePart = compactDateKey(dateKey);
  const basePrefix = `${prefix}${datePart}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(tx_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM cashbook_transactions
       WHERE tx_code LIKE ?`
    )
    .bind(basePrefix, `${basePrefix}%`)
    .first<{ max_num: number | null }>();
  const next = (row?.max_num ?? 0) + 1;
  return `${basePrefix}${String(next).padStart(4, '0')}`;
}

function sanitizeItemsForRole(items: OrderItem[], role: UserRole): OrderItem[] {
  if (role === 'cashier') {
    return items.map(({ cost_price: _hidden, ...rest }) => rest);
  }
  return items;
}

async function loadOrderDetail(
  db: D1Database,
  orderId: string,
  role: UserRole
): Promise<OrderDetail | null> {
  const order = await db
    .prepare(
      `SELECT o.*, c.name as customer_name, c.phone as customer_phone, u.full_name as cashier_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN users u ON u.id = o.user_id
       WHERE o.id = ?`
    )
    .bind(orderId)
    .first<Order>();

  if (!order) return null;

  const { results: items } = await db
    .prepare(
      `SELECT oi.*, p.name as product_name, p.sku as product_sku
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`
    )
    .bind(orderId)
    .all<OrderItem>();

  // Calculate already-returned quantities per product_id + unit_id (for sale orders)
  const returnedQuantities: Record<string, number> = {};
  if (order.order_type === 'sale') {
    const { results: retRows } = await db
      .prepare(
        `SELECT ri.product_id, ri.unit_id, SUM(ri.quantity) as returned_qty
         FROM order_items ri
         INNER JOIN orders ro ON ro.id = ri.order_id
         WHERE ro.original_order_id = ? AND ro.order_type = 'return' AND ro.status != 'cancelled'
         GROUP BY ri.product_id, ri.unit_id`
      )
      .bind(orderId)
      .all<{ product_id: string; unit_id: string | null; returned_qty: number }>();

    for (const r of retRows) {
      const key = `${r.product_id}::${r.unit_id ?? ''}`;
      returnedQuantities[key] = Number(r.returned_qty ?? 0);
    }
  }

  return {
    ...order,
    items: sanitizeItemsForRole(items, role),
    returned_quantities: returnedQuantities,
  };
}

const createOrderSchema = z.object({
  customer_id: z.string().trim().optional().nullable(),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        unit_id: z.string().min(1),
        quantity: z.coerce.number().positive('Số lượng phải lớn hơn 0'),
        unit_price: z.coerce.number().int().min(0, 'Đơn giá không hợp lệ'),
        discount_amount: z.coerce.number().int().min(0).optional().default(0),
      })
    )
    .min(1, 'Giỏ hàng đang trống'),
  discount_amount: z.coerce.number().int().min(0).optional().default(0),
  points_used: z.coerce.number().int().min(0).optional().default(0),
  paid_cash: z.coerce.number().int().min(0).optional().default(0),
  paid_transfer: z.coerce.number().int().min(0).optional().default(0),
  paid_card: z.coerce.number().int().min(0).optional().default(0),
  notes: z.string().trim().max(400).optional().default(''),
  order_channel: z.enum(['pos', 'online', 'supplier_return']).optional().default('pos'),
  workflow_status: z.enum(['draft', 'ordered', 'confirmed', 'shipping', 'completed']).optional().default('completed'),
  client_order_id: z.string().trim().max(80).optional().nullable(),
  offline_created_at: z.string().trim().max(40).optional().nullable(),
  offline_order_code: z.string().trim().max(40).optional().nullable(),
});

ordersRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const type = (c.req.query('type') ?? 'all').trim();
  const channel = (c.req.query('channel') ?? 'all').trim();
  const filter = (c.req.query('filter') ?? 'all').trim();
  const cashierId = (c.req.query('cashier_id') ?? '').trim();
  const workflowStatus = (c.req.query('workflow_status') ?? '').trim();
  const excludeCancelled = c.req.query('exclude_cancelled') === '1';
  const searchBy = (c.req.query('search_by') ?? 'order').trim();
  const from = (c.req.query('from') ?? '').trim();
  const to = (c.req.query('to') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(300, Math.max(1, Number(c.req.query('limit') ?? 25) || 25));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (type === 'sale' || type === 'return') {
    where.push('o.order_type = ?');
    params.push(type);
  }
  if (channel === 'pos' || channel === 'online' || channel === 'supplier_return') {
    where.push('o.order_channel = ?');
    params.push(channel);
  }
  if (excludeCancelled) {
    where.push("o.status != 'cancelled'");
  }
  if (filter === 'deleted') {
    where.push("(o.status = 'cancelled' OR o.workflow_status = 'cancelled')");
  } else if (filter === 'debt') {
    where.push('o.debt_amount > 0');
  } else if (filter === 'supplier_return') {
    where.push("o.order_channel = 'supplier_return'");
  }
  if (cashierId) {
    where.push('o.user_id = ?');
    params.push(cashierId);
  }
  if (workflowStatus) {
    where.push('o.workflow_status = ?');
    params.push(workflowStatus);
  }
  if (from) {
    where.push('o.created_at >= ?');
    params.push(parseVietnamDateTimeToUtcIso(from, false));
  }
  if (to) {
    where.push('o.created_at < ?');
    params.push(parseVietnamDateTimeToUtcIso(to, true));
  }
  if (q) {
    const like = `%${q}%`;
    if (searchBy === 'product') {
      where.push(
        `EXISTS (
          SELECT 1 FROM order_items oi
          LEFT JOIN products p ON p.id = oi.product_id
          LEFT JOIN product_units pu ON pu.id = oi.unit_id
          WHERE oi.order_id = o.id
            AND (p.sku LIKE ? OR p.name LIKE ? OR pu.barcode LIKE ?)
        )`
      );
      params.push(like, like, like);
    } else if (searchBy === 'serial') {
      where.push(
        `(o.notes LIKE ? OR EXISTS (
          SELECT 1 FROM order_items oi
          LEFT JOIN products p ON p.id = oi.product_id
          LEFT JOIN product_units pu ON pu.id = oi.unit_id
          WHERE oi.order_id = o.id
            AND (p.sku LIKE ? OR pu.barcode LIKE ? OR p.name LIKE ?)
        ))`
      );
      params.push(like, like, like, like);
    } else {
      where.push('(o.order_code LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
      params.push(like, like, like);
    }
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [listRes, summaryRow, breakdownRes, itemQtyRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT o.*, c.name as customer_name, c.phone as customer_phone, u.full_name as cashier_name,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id = o.id), 0) as item_qty
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN users u ON u.id = o.user_id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all<Order>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as total_count,
              SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN 1 ELSE 0 END) as sale_count,
              SUM(CASE WHEN o.order_type = 'return' AND o.status != 'cancelled' THEN 1 ELSE 0 END) as return_count,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN o.total_amount ELSE 0 END), 0) as total_sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' AND o.status != 'cancelled' THEN o.total_amount ELSE 0 END), 0) as total_returns,
              COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.debt_amount ELSE 0 END), 0) as total_debt,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN MAX(0, o.paid_cash - o.change_amount) ELSE 0 END), 0) as cash_sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN o.paid_transfer ELSE 0 END), 0) as transfer_sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN o.paid_card ELSE 0 END), 0) as card_sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' AND o.status != 'cancelled' THEN o.paid_cash ELSE 0 END), 0) as cash_returns,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' AND o.status != 'cancelled' THEN o.paid_transfer ELSE 0 END), 0) as transfer_returns
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereClause}`
    )
      .bind(...params)
      .first<{
        total_count: number;
        sale_count: number | null;
        return_count: number | null;
        total_sales: number;
        total_returns: number;
        total_debt: number;
        cash_sales: number;
        transfer_sales: number;
        card_sales: number;
        cash_returns: number;
        transfer_returns: number;
      }>(),
    c.env.DB.prepare(
      `SELECT o.order_channel, o.workflow_status, COUNT(*) as cnt
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereClause}
       GROUP BY o.order_channel, o.workflow_status`
    )
      .bind(...params)
      .all<{ order_channel: string; workflow_status: string; cnt: number }>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' AND o.status != 'cancelled' THEN oi.quantity ELSE 0 END), 0) as items_sold,
         COALESCE(SUM(CASE WHEN o.order_type = 'return' AND o.status != 'cancelled' THEN oi.quantity ELSE 0 END), 0) as items_returned
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       ${whereClause}`
    )
      .bind(...params)
      .first<{ items_sold: number; items_returned: number }>(),
  ]);

  const breakdown: Record<string, number> = {};
  for (const r of breakdownRes.results) {
    breakdown[`${r.order_channel}:${r.workflow_status}`] = r.cnt;
  }

  return c.json({
    orders: listRes.results,
    total: summaryRow?.total_count ?? 0,
    page,
    limit,
    summary: {
      sale_count: summaryRow?.sale_count ?? 0,
      return_count: summaryRow?.return_count ?? 0,
      total_sales: summaryRow?.total_sales ?? 0,
      total_returns: summaryRow?.total_returns ?? 0,
      total_debt: summaryRow?.total_debt ?? 0,
      items_sold: itemQtyRow?.items_sold ?? 0,
      items_returned: itemQtyRow?.items_returned ?? 0,
      cash_sales: summaryRow?.cash_sales ?? 0,
      transfer_sales: summaryRow?.transfer_sales ?? 0,
      card_sales: summaryRow?.card_sales ?? 0,
      cash_returns: summaryRow?.cash_returns ?? 0,
      transfer_returns: summaryRow?.transfer_returns ?? 0,
      breakdown,
    },
  });
});

async function buildOrderReversalStatements(
  db: D1Database,
  order: Order,
  origOrder: { total_amount: number; points_earned: number } | undefined,
  deletingIds: Set<string>,
  now: string,
  options?: { restoreInventory?: boolean }
): Promise<D1PreparedStatement[]> {
  const restoreInventory = options?.restoreInventory ?? true;
  const stmts: D1PreparedStatement[] = [];
  const { results: movements } = await db
    .prepare(
      'SELECT id, batch_id, quantity_change FROM stock_movements WHERE reference_id = ?'
    )
    .bind(order.order_code)
    .all<{ id: string; batch_id: string | null; quantity_change: number }>();

  const hasUnreversedEffects = movements.length > 0;

  if (restoreInventory) {
    for (const mv of movements) {
      if (mv.batch_id && mv.quantity_change !== 0) {
        stmts.push(
          db
            .prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?')
            .bind(mv.quantity_change, mv.batch_id)
        );
      }
    }
  }

  if (hasUnreversedEffects) {
    stmts.push(
      db.prepare('DELETE FROM stock_movements WHERE reference_id = ?').bind(order.order_code)
    );
  }

  stmts.push(
    db.prepare('DELETE FROM cashbook_transactions WHERE reference_id = ?').bind(order.order_code)
  );

  if (hasUnreversedEffects && order.customer_id) {
    if (order.order_type === 'sale') {
      stmts.push(
        db
          .prepare(
            `UPDATE customers
             SET points = MAX(0, points + ? - ?),
                 debt = MAX(0, debt - ?),
                 total_spent = MAX(0, total_spent - ?),
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(
            order.points_used,
            order.points_earned,
            order.debt_amount,
            order.total_amount,
            now,
            order.customer_id
          )
      );
    } else if (order.order_type === 'return') {
      const pointsToRestore =
        origOrder && origOrder.total_amount > 0
          ? Math.round((origOrder.points_earned * order.total_amount) / origOrder.total_amount)
          : 0;
      stmts.push(
        db
          .prepare(
            `UPDATE customers
             SET total_spent = total_spent + ?,
                 points = points + ?,
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(order.total_amount, pointsToRestore, now, order.customer_id)
      );
    }
  }

  if (
    hasUnreversedEffects &&
    order.order_type === 'return' &&
    order.original_order_id &&
    !deletingIds.has(order.original_order_id)
  ) {
    stmts.push(
      db
        .prepare("UPDATE orders SET status = 'completed' WHERE id = ? AND status = 'refunded'")
        .bind(order.original_order_id)
    );
  }

  return stmts;
}

async function deleteOrders(
  db: D1Database,
  rawIds: string[],
  user: AuthUser,
  restoreInventory = true
): Promise<
  | { ok: true; deleted_count: number; deleted_codes: string[]; message: string }
  | { ok: false; status: 400 | 404 | 409; error: string }
> {
  const uniqueIds = Array.from(new Set(rawIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { ok: false, status: 400, error: 'Vui lòng chọn ít nhất 1 đơn hàng để xóa.' };
  }
  if (uniqueIds.length > 300) {
    return { ok: false, status: 400, error: 'Chỉ có thể xóa tối đa 300 đơn hàng mỗi lần.' };
  }

  const targetOrders: Order[] = [];
  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await db
      .prepare(`SELECT * FROM orders WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<Order>();
    targetOrders.push(...results);
  }

  if (targetOrders.length === 0) {
    return { ok: false, status: 404, error: 'Không tìm thấy đơn hàng cần xóa.' };
  }

  const idSet = new Set(targetOrders.map((o) => o.id));
  const saleIds = targetOrders.filter((o) => o.order_type === 'sale').map((o) => o.id);

  if (saleIds.length > 0) {
    const blockingReturns: { id: string; order_code: string; original_order_id: string | null }[] = [];
    for (let i = 0; i < saleIds.length; i += 50) {
      const chunk = saleIds.slice(i, i + 50);
      const placeholders = chunk.map(() => '?').join(', ');
      const { results } = await db
        .prepare(
          `SELECT id, order_code, original_order_id
           FROM orders
           WHERE original_order_id IN (${placeholders}) AND order_type = 'return'`
        )
        .bind(...chunk)
        .all<{ id: string; order_code: string; original_order_id: string | null }>();
      for (const r of results) {
        if (!idSet.has(r.id)) {
          blockingReturns.push(r);
        }
      }
    }

    if (blockingReturns.length > 0) {
      const codes = blockingReturns
        .slice(0, 10)
        .map((r) => r.order_code)
        .join(', ');
      const suffix =
        blockingReturns.length > 10 ? ` và ${blockingReturns.length - 10} phiếu khác` : '';
      return {
        ok: false,
        status: 409,
        error: `Không thể xóa vì còn phiếu trả hàng liên kết chưa được chọn xóa: ${codes}${suffix}. Vui lòng xóa phiếu trả hàng trước hoặc chọn xóa cùng lúc.`,
      };
    }
  }

  // Delete return orders before sale orders to satisfy original_order_id FK constraint
  const sortedOrders = [...targetOrders].sort((a, b) => {
    if (a.order_type === b.order_type) return 0;
    return a.order_type === 'return' ? -1 : 1;
  });

  const origOrderCache = new Map<string, { total_amount: number; points_earned: number }>();
  for (const o of targetOrders) {
    origOrderCache.set(o.id, { total_amount: o.total_amount, points_earned: o.points_earned });
  }

  const missingOrigIds = Array.from(
    new Set(
      sortedOrders
        .filter(
          (o) =>
            o.order_type === 'return' &&
            o.original_order_id &&
            !origOrderCache.has(o.original_order_id)
        )
        .map((o) => o.original_order_id as string)
    )
  );
  for (let i = 0; i < missingOrigIds.length; i += 50) {
    const chunk = missingOrigIds.slice(i, i + 50);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await db
      .prepare(`SELECT id, total_amount, points_earned FROM orders WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .all<{ id: string; total_amount: number; points_earned: number }>();
    for (const r of results) {
      origOrderCache.set(r.id, { total_amount: r.total_amount, points_earned: r.points_earned });
    }
  }

  const stmts: D1PreparedStatement[] = [];
  const now = new Date().toISOString();

  for (const order of sortedOrders) {
    const orig = order.original_order_id
      ? origOrderCache.get(order.original_order_id)
      : undefined;
    const reversalStmts = await buildOrderReversalStatements(db, order, orig, idSet, now, {
      restoreInventory,
    });
    stmts.push(
      ...reversalStmts,
      db.prepare('DELETE FROM order_items WHERE order_id = ?').bind(order.id),
      db.prepare('DELETE FROM orders WHERE id = ?').bind(order.id)
    );
  }

  await db.batch(stmts);

  const deletedCodes = sortedOrders.map((o) => o.order_code);
  const previewCodes = deletedCodes.slice(0, 10).join(', ');
  const moreSuffix = deletedCodes.length > 10 ? ` ... (+${deletedCodes.length - 10})` : '';
  const invAuditLabel = restoreInventory ? 'có hoàn kho' : 'không hoàn kho';
  await logAudit(
    db,
    user,
    'Đơn hàng',
    'Xóa đơn hàng',
    `Đã xóa vĩnh viễn ${deletedCodes.length} đơn hàng (${invAuditLabel}): ${previewCodes}${moreSuffix}`
  );

  const invMsgLabel = restoreInventory ? 'đã hoàn kho' : 'không hoàn kho';
  const message =
    deletedCodes.length === 1
      ? `Đã xóa vĩnh viễn đơn hàng ${deletedCodes[0]} (${invMsgLabel}).`
      : `Đã xóa vĩnh viễn ${deletedCodes.length} đơn hàng (${invMsgLabel}).`;

  return {
    ok: true,
    deleted_count: deletedCodes.length,
    deleted_codes: deletedCodes,
    message,
  };
}

const bulkDeleteSchema = z.object({
  ids: z
    .array(z.string().min(1))
    .min(1, 'Vui lòng chọn ít nhất 1 đơn hàng để xóa.')
    .max(300, 'Chỉ có thể xóa tối đa 300 đơn hàng mỗi lần.'),
  restore_inventory: z.boolean().optional().default(true),
});

ordersRoutes.post('/bulk-delete', requireRole('admin'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = bulkDeleteSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Danh sách đơn hàng không hợp lệ.' },
      400
    );
  }
  const result = await deleteOrders(
    c.env.DB,
    parsed.data.ids,
    user,
    parsed.data.restore_inventory
  );
  if (!result.ok) {
    return c.json({ error: result.error }, result.status);
  }
  return c.json({
    deleted_count: result.deleted_count,
    deleted_codes: result.deleted_codes,
    message: result.message,
  });
});

ordersRoutes.delete('/:id', requireRole('admin'), async (c) => {
  const user = c.get('user');
  const restoreParam = (c.req.query('restore_inventory') ?? '1').trim().toLowerCase();
  const restoreInventory = !(restoreParam === '0' || restoreParam === 'false');
  const result = await deleteOrders(c.env.DB, [c.req.param('id')], user, restoreInventory);
  if (!result.ok) {
    return c.json({ error: result.error }, result.status);
  }
  return c.json({
    deleted_count: result.deleted_count,
    deleted_codes: result.deleted_codes,
    message: result.message,
  });
});

ordersRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const detail = await loadOrderDetail(c.env.DB, c.req.param('id'), user.role);
  if (!detail) {
    return c.json({ error: 'Không tìm thấy đơn hàng.' }, 404);
  }
  return c.json({ order: detail });
});

ordersRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Thông tin đơn hàng không hợp lệ.' },
      400
    );
  }

  const data = parsed.data;
  const clientOrderId = data.client_order_id?.trim() || null;

  if (clientOrderId) {
    const existing = await c.env.DB.prepare(
      'SELECT id FROM orders WHERE client_order_id = ? LIMIT 1'
    )
      .bind(clientOrderId)
      .first<{ id: string }>();
    if (existing) {
      const detail = await loadOrderDetail(c.env.DB, existing.id, user.role);
      if (detail) {
        return c.json(
          {
            order: detail,
            deduplicated: true,
            message: `Hóa đơn ${detail.order_code} đã được đồng bộ trước đó.`,
          },
          200
        );
      }
    }
  }

  const settings = await c.env.DB.prepare(
    'SELECT vat_included_in_price, points_earn_rate, points_redeem_value FROM store_settings WHERE id = 1'
  ).first<Pick<StoreSettings, 'vat_included_in_price' | 'points_earn_rate' | 'points_redeem_value'>>();

  const vatIncluded = (settings?.vat_included_in_price ?? 1) === 1;
  const pointsEarnRate = settings?.points_earn_rate ?? 10000;
  const pointsRedeemValue = settings?.points_redeem_value ?? 1000;

  // Resolve customer
  let customer: { id: string; points: number; debt: number; total_spent: number } | null = null;
  if (data.customer_id) {
    customer = await c.env.DB.prepare(
      'SELECT id, points, debt, total_spent FROM customers WHERE id = ?'
    )
      .bind(data.customer_id)
      .first<{ id: string; points: number; debt: number; total_spent: number }>();
    if (!customer) {
      return c.json({ error: 'Không tìm thấy khách hàng đã chọn.' }, 404);
    }
  }

  if (data.points_used > 0) {
    if (!customer) {
      return c.json({ error: 'Vui lòng chọn khách hàng để sử dụng điểm tích lũy.' }, 400);
    }
    if (data.points_used > customer.points) {
      return c.json(
        { error: `Khách hàng chỉ còn ${customer.points} điểm tích lũy.` },
        400
      );
    }
  }

  // Lookup current open shift for this cashier (optional)
  const openShift = await c.env.DB.prepare(
    "SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1"
  )
    .bind(user.id)
    .first<{ id: string }>();

  // Load products & units from DB
  interface PreparedItem {
    product_id: string;
    unit_id: string;
    unit_name: string;
    conversion_rate: number;
    quantity: number;
    base_quantity: number;
    unit_price: number;
    cost_price: number;
    discount_amount: number;
    net_line: number;
    vat_rate: number;
    vat_amount: number;
    line_total: number;
  }

  const preparedItems: PreparedItem[] = [];
  for (const item of data.items) {
    const row = await c.env.DB.prepare(
      `SELECT p.id as product_id, p.cost_price, p.vat_rate,
              pu.id as unit_id, pu.unit_name, pu.conversion_rate
       FROM products p
       INNER JOIN product_units pu ON pu.product_id = p.id
       WHERE p.id = ? AND pu.id = ?`
    )
      .bind(item.product_id, item.unit_id)
      .first<{
        product_id: string;
        cost_price: number;
        vat_rate: number;
        unit_id: string;
        unit_name: string;
        conversion_rate: number;
      }>();

    if (!row) {
      return c.json({ error: 'Một sản phẩm hoặc đơn vị tính trong giỏ hàng không còn tồn tại.' }, 400);
    }

    const gross = Math.round(item.unit_price * item.quantity);
    const lineDiscount = Math.min(gross, Math.round(item.discount_amount));
    const netLine = gross - lineDiscount;
    const baseQty = Number((item.quantity * row.conversion_rate).toFixed(4));

    preparedItems.push({
      product_id: row.product_id,
      unit_id: row.unit_id,
      unit_name: row.unit_name,
      conversion_rate: row.conversion_rate,
      quantity: item.quantity,
      base_quantity: baseQty,
      unit_price: item.unit_price,
      cost_price: Math.round(row.cost_price * row.conversion_rate),
      discount_amount: lineDiscount,
      net_line: netLine,
      vat_rate: row.vat_rate,
      vat_amount: 0,
      line_total: netLine,
    });
  }

  const subtotal = preparedItems.reduce((sum, it) => sum + it.net_line, 0);
  const orderDiscount = Math.min(subtotal, Math.round(data.discount_amount));
  const pointsDiscount = customer
    ? Math.min(subtotal - orderDiscount, data.points_used * pointsRedeemValue)
    : 0;
  const discountRatio =
    subtotal > 0 ? Math.max(0, subtotal - orderDiscount - pointsDiscount) / subtotal : 1;

  let totalVat = 0;
  for (const it of preparedItems) {
    if (it.vat_rate <= 0) {
      it.vat_amount = 0;
      it.line_total = it.net_line;
    } else if (vatIncluded) {
      const taxable = it.net_line * discountRatio;
      it.vat_amount = Math.round(taxable - taxable / (1 + it.vat_rate / 100));
      it.line_total = it.net_line;
    } else {
      const taxable = it.net_line * discountRatio;
      it.vat_amount = Math.round((taxable * it.vat_rate) / 100);
      it.line_total = it.net_line + Math.round((it.net_line * it.vat_rate) / 100);
    }
    totalVat += it.vat_amount;
  }

  const totalAmount = vatIncluded
    ? Math.max(0, subtotal - orderDiscount - pointsDiscount)
    : Math.max(0, subtotal - orderDiscount - pointsDiscount + totalVat);

  const nonCash = data.paid_transfer + data.paid_card;
  if (nonCash > totalAmount) {
    return c.json(
      { error: 'Tiền chuyển khoản và thẻ không được vượt quá tổng tiền hóa đơn.' },
      400
    );
  }

  const totalPaid = data.paid_cash + nonCash;
  const isCompletedNow = data.workflow_status === 'completed';
  let changeAmount = 0;
  let debtAmount = 0;
  if (isCompletedNow) {
    if (totalPaid >= totalAmount) {
      changeAmount = totalPaid - totalAmount;
    } else {
      debtAmount = totalAmount - totalPaid;
      if (!customer) {
        return c.json(
          { error: 'Vui lòng chọn khách hàng khi thanh toán thiếu (ghi công nợ).' },
          400
        );
      }
    }
  } else {
    debtAmount = Math.max(0, totalAmount - totalPaid);
  }

  const pointsEarned =
    isCompletedNow && customer && pointsEarnRate > 0 ? Math.floor(totalAmount / pointsEarnRate) : 0;

  const nowMs = Date.now();
  let effectiveDate = new Date(nowMs);
  if (data.offline_created_at) {
    const candidate = new Date(data.offline_created_at);
    const ms = candidate.getTime();
    const minMs = nowMs - 90 * 24 * 60 * 60 * 1000;
    const maxMs = nowMs + 5 * 60 * 1000;
    if (!Number.isNaN(ms) && ms >= minMs && ms <= maxMs) {
      effectiveDate = candidate;
    }
  }

  const now = effectiveDate.toISOString();
  const todayVn = getVietnamDateKey(effectiveDate);
  const offlineTag = data.offline_order_code?.trim()
    ? `[Offline: ${data.offline_order_code.trim()}]`
    : '';
  let orderNotes = data.notes;
  if (offlineTag && !orderNotes.includes(offlineTag)) {
    const joined = orderNotes ? `${orderNotes} ${offlineTag}` : offlineTag;
    orderNotes = joined.length > 400 ? `${joined.slice(0, 400 - offlineTag.length - 1)} ${offlineTag}`.trim() : joined;
  }

  const orderId = crypto.randomUUID();
  const orderCode = await generateOrderCode(c.env.DB, 'HD', todayVn);

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO orders (
        id, order_code, order_type, original_order_id, customer_id, user_id, shift_id,
        subtotal, discount_amount, points_used, points_discount, vat_amount, total_amount,
        paid_cash, paid_transfer, paid_card, change_amount, debt_amount, points_earned,
        status, order_channel, workflow_status, notes, created_at, client_order_id
      ) VALUES (?, ?, 'sale', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?)`
    ).bind(
      orderId,
      orderCode,
      customer?.id ?? null,
      user.id,
      openShift?.id ?? null,
      subtotal,
      orderDiscount,
      customer ? data.points_used : 0,
      pointsDiscount,
      totalVat,
      totalAmount,
      data.paid_cash,
      data.paid_transfer,
      data.paid_card,
      changeAmount,
      debtAmount,
      pointsEarned,
      data.order_channel,
      data.workflow_status,
      orderNotes,
      now,
      clientOrderId
    ),
  ];

  // For draft / online non-completed orders, save items only without deducting inventory
  if (!isCompletedNow) {
    for (const it of preparedItems) {
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO order_items (
            id, order_id, product_id, unit_id, unit_name, conversion_rate,
            quantity, base_quantity, unit_price, cost_price, discount_amount,
            vat_rate, vat_amount, line_total, batch_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
        ).bind(
          crypto.randomUUID(),
          orderId,
          it.product_id,
          it.unit_id,
          it.unit_name,
          it.conversion_rate,
          it.quantity,
          it.base_quantity,
          it.unit_price,
          it.cost_price,
          it.discount_amount,
          it.vat_rate,
          it.vat_amount,
          it.line_total
        )
      );
    }
    try {
      await c.env.DB.batch(stmts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (clientOrderId && msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('client_order_id')) {
        const existing = await c.env.DB.prepare(
          'SELECT id FROM orders WHERE client_order_id = ? LIMIT 1'
        )
          .bind(clientOrderId)
          .first<{ id: string }>();
        if (existing) {
          const detail = await loadOrderDetail(c.env.DB, existing.id, user.role);
          if (detail) {
            return c.json(
              {
                order: detail,
                deduplicated: true,
                message: `Hóa đơn ${detail.order_code} đã được đồng bộ trước đó.`,
              },
              200
            );
          }
        }
      }
      throw err;
    }
    await logAudit(c.env.DB, user, 'Đơn hàng', 'Tạo đơn tạm/đặt', `Tạo ${orderCode} (${data.workflow_status})`);
    const detail = await loadOrderDetail(c.env.DB, orderId, user.role);
    return c.json({ order: detail, message: `Đã lưu đơn ${orderCode}.` }, 201);
  }

  // Update last_sold_at for sold products (helps slow-moving inventory report)
  for (const it of preparedItems) {
    stmts.push(
      c.env.DB.prepare('UPDATE products SET last_sold_at = ? WHERE id = ?').bind(now, it.product_id)
    );
  }

  // Deduct inventory batches via FEFO
  for (const it of preparedItems) {
    const { results: batches } = await c.env.DB.prepare(
      `SELECT id, quantity, cost_price
       FROM inventory_batches
       WHERE product_id = ? AND quantity > 0
       ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, received_at ASC`
    )
      .bind(it.product_id)
      .all<{ id: string; quantity: number; cost_price: number }>();

    let remaining = it.base_quantity;
    let primaryBatchId: string | null = null;
    const perUnitCost = Math.round(it.cost_price / it.conversion_rate);

    for (const b of batches) {
      if (remaining <= 0) break;
      const take = Math.min(b.quantity, remaining);
      if (!primaryBatchId) primaryBatchId = b.id;
      stmts.push(
        c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?').bind(
          take,
          b.id
        ),
        c.env.DB.prepare(
          `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
           VALUES (?, ?, ?, 'sale', ?, ?, ?, 'Xuất bán POS', ?, ?)`
        ).bind(crypto.randomUUID(), it.product_id, b.id, -take, perUnitCost, orderCode, user.id, now)
      );
      remaining = Number((remaining - take).toFixed(4));
    }

    // Allow negative stock gracefully so checkout is never blocked
    if (remaining > 0) {
      const negBatchCode = `NEG-${compactDateKey(todayVn)}`;
      const negBatch = await c.env.DB.prepare(
        'SELECT id FROM inventory_batches WHERE product_id = ? AND batch_code = ? LIMIT 1'
      )
        .bind(it.product_id, negBatchCode)
        .first<{ id: string }>();

      const negBatchId = negBatch?.id ?? crypto.randomUUID();
      if (!primaryBatchId) primaryBatchId = negBatchId;

      if (negBatch) {
        stmts.push(
          c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity - ? WHERE id = ?').bind(
            remaining,
            negBatchId
          )
        );
      } else {
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
          ).bind(negBatchId, it.product_id, negBatchCode, -remaining, perUnitCost, now, now)
        );
      }

      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
           VALUES (?, ?, ?, 'sale', ?, ?, ?, 'Xuất bán POS (âm kho)', ?, ?)`
        ).bind(
          crypto.randomUUID(),
          it.product_id,
          negBatchId,
          -remaining,
          perUnitCost,
          orderCode,
          user.id,
          now
        )
      );
    }

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO order_items (
          id, order_id, product_id, unit_id, unit_name, conversion_rate,
          quantity, base_quantity, unit_price, cost_price, discount_amount,
          vat_rate, vat_amount, line_total, batch_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        orderId,
        it.product_id,
        it.unit_id,
        it.unit_name,
        it.conversion_rate,
        it.quantity,
        it.base_quantity,
        it.unit_price,
        it.cost_price,
        it.discount_amount,
        it.vat_rate,
        it.vat_amount,
        it.line_total,
        primaryBatchId
      )
    );
  }

  // Update customer points, debt & total spent
  if (customer) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE customers
         SET points = MAX(0, points - ? + ?),
             debt = debt + ?,
             total_spent = total_spent + ?,
             updated_at = ?
         WHERE id = ?`
      ).bind(data.points_used, pointsEarned, debtAmount, totalAmount, now, customer.id)
    );
  }

  // Cashbook income records
  const netCash = Math.max(0, data.paid_cash - changeAmount);
  const paymentEntries: { method: 'cash' | 'transfer' | 'card'; amount: number; label: string }[] = [
    { method: 'cash', amount: netCash, label: 'Thu tiền mặt bán hàng' },
    { method: 'transfer', amount: data.paid_transfer, label: 'Thu chuyển khoản bán hàng' },
    { method: 'card', amount: data.paid_card, label: 'Thu thẻ bán hàng' },
  ];

  const baseTxCode = await generateTxCode(c.env.DB, 'PT', todayVn);
  let txSeq = Number(baseTxCode.slice(-4));
  const txPrefix = baseTxCode.slice(0, -4);

  for (const pe of paymentEntries) {
    if (pe.amount > 0) {
      const txCode = `${txPrefix}${String(txSeq++).padStart(4, '0')}`;
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
           VALUES (?, ?, 'income', 'ban_hang', ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(),
          txCode,
          pe.amount,
          pe.method,
          orderCode,
          `${pe.label} ${orderCode}`,
          user.id,
          todayVn,
          now
        )
      );
    }
  }

  try {
    await c.env.DB.batch(stmts);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (clientOrderId && msg.toLowerCase().includes('unique') && msg.toLowerCase().includes('client_order_id')) {
      const existing = await c.env.DB.prepare(
        'SELECT id FROM orders WHERE client_order_id = ? LIMIT 1'
      )
        .bind(clientOrderId)
        .first<{ id: string }>();
      if (existing) {
        const detail = await loadOrderDetail(c.env.DB, existing.id, user.role);
        if (detail) {
          return c.json(
            {
              order: detail,
              deduplicated: true,
              message: `Hóa đơn ${detail.order_code} đã được đồng bộ trước đó.`,
            },
            200
          );
        }
      }
    }
    throw err;
  }
  await logAudit(c.env.DB, user, 'Đơn hàng', 'Bán hàng', `Hoàn thành hóa đơn ${orderCode}: ${totalAmount.toLocaleString('vi-VN')}đ`);

  const detail = await loadOrderDetail(c.env.DB, orderId, user.role);
  return c.json({ order: detail, message: `Đã tạo hóa đơn ${orderCode}.` }, 201);
});

ordersRoutes.patch('/:id/status', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      workflow_status: z.enum(['draft', 'ordered', 'confirmed', 'shipping', 'completed', 'cancelled']),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Trạng thái không hợp lệ.' }, 400);
  }
  const existing = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?')
    .bind(id)
    .first<Order>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy đơn hàng.' }, 404);
  }

  if (existing.status === 'cancelled') {
    if (parsed.data.workflow_status === 'cancelled') {
      return c.json({ error: 'Đơn hàng này đã ở trạng thái đã hủy.' }, 409);
    }
    return c.json({ error: 'Đơn hàng đã hủy không thể đổi sang trạng thái khác.' }, 400);
  }

  if (parsed.data.workflow_status === 'cancelled') {
    if (existing.order_type === 'sale') {
      const { results: activeReturns } = await c.env.DB.prepare(
        "SELECT order_code FROM orders WHERE original_order_id = ? AND order_type = 'return' AND status != 'cancelled'"
      )
        .bind(existing.id)
        .all<{ order_code: string }>();

      if (activeReturns.length > 0) {
        const codes = activeReturns
          .slice(0, 10)
          .map((r) => r.order_code)
          .join(', ');
        const suffix =
          activeReturns.length > 10 ? ` và ${activeReturns.length - 10} phiếu khác` : '';
        return c.json(
          {
            error: `Không thể hủy đơn vì còn phiếu trả hàng chưa hủy: ${codes}${suffix}. Vui lòng hủy phiếu trả hàng trước.`,
          },
          409
        );
      }
    }

    let origOrder: { total_amount: number; points_earned: number } | undefined;
    if (existing.order_type === 'return' && existing.original_order_id) {
      const row = await c.env.DB.prepare(
        'SELECT total_amount, points_earned FROM orders WHERE id = ?'
      )
        .bind(existing.original_order_id)
        .first<{ total_amount: number; points_earned: number }>();
      if (row) origOrder = row;
    }

    const now = new Date().toISOString();
    const stmts = await buildOrderReversalStatements(
      c.env.DB,
      existing,
      origOrder,
      new Set([existing.id]),
      now
    );
    stmts.push(
      c.env.DB.prepare(
        "UPDATE orders SET workflow_status = 'cancelled', status = 'cancelled', debt_amount = 0 WHERE id = ?"
      ).bind(existing.id)
    );
    await c.env.DB.batch(stmts);

    await logAudit(
      c.env.DB,
      user,
      'Đơn hàng',
      'Hủy đơn hàng',
      `Hủy đơn ${existing.order_code} (đã hoàn kho, xóa thu chi và cập nhật công nợ)`
    );
    const updated = await loadOrderDetail(c.env.DB, id, user.role);
    return c.json({
      order: updated,
      message: `Đã hủy đơn ${existing.order_code} và hoàn lại tồn kho, thu chi liên quan.`,
    });
  }

  await c.env.DB.prepare('UPDATE orders SET workflow_status = ? WHERE id = ?')
    .bind(parsed.data.workflow_status, id)
    .run();
  await logAudit(
    c.env.DB,
    user,
    'Đơn hàng',
    'Đổi trạng thái',
    `${existing.order_code}: ${existing.workflow_status} → ${parsed.data.workflow_status}`
  );
  const updated = await loadOrderDetail(c.env.DB, id, user.role);
  return c.json({ order: updated, message: 'Đã cập nhật trạng thái đơn hàng.' });
});

ordersRoutes.patch('/:id/notes', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ notes: z.string().trim().max(500) }).safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Ghi chú không hợp lệ.' }, 400);
  }
  await c.env.DB.prepare('UPDATE orders SET notes = ? WHERE id = ?').bind(parsed.data.notes, id).run();
  const updated = await loadOrderDetail(c.env.DB, id, user.role);
  return c.json({ order: updated, message: 'Đã lưu ghi chú.' });
});

const returnOrderSchema = z.object({
  items: z
    .array(
      z.object({
        order_item_id: z.string().min(1),
        quantity: z.coerce.number().positive('Số lượng trả phải lớn hơn 0'),
        refund_unit_price: z.coerce.number().int().min(0).optional(),
      })
    )
    .min(1, 'Vui lòng chọn ít nhất 1 sản phẩm để trả'),
  refund_method: z.enum(['cash', 'transfer']).default('cash'),
  notes: z.string().trim().max(400).optional().default(''),
  return_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày trả không hợp lệ')
    .optional()
    .or(z.literal('')),
});

ordersRoutes.post('/:id/return', async (c) => {
  const user = c.get('user');
  const origId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = returnOrderSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Dữ liệu trả hàng không hợp lệ.' },
      400
    );
  }

  const orig = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?')
    .bind(origId)
    .first<Order>();
  if (!orig || orig.order_type !== 'sale' || orig.status === 'cancelled') {
    return c.json({ error: 'Không tìm thấy hóa đơn bán hàng hợp lệ để trả.' }, 404);
  }

  const { results: origItems } = await c.env.DB.prepare(
    'SELECT * FROM order_items WHERE order_id = ?'
  )
    .bind(origId)
    .all<OrderItem>();
  const origMap = new Map(origItems.map((it) => [it.id, it]));

  // Already returned per product+unit
  const { results: retRows } = await c.env.DB.prepare(
    `SELECT ri.product_id, ri.unit_id, SUM(ri.quantity) as returned_qty
     FROM order_items ri
     INNER JOIN orders ro ON ro.id = ri.order_id
     WHERE ro.original_order_id = ? AND ro.order_type = 'return' AND ro.status != 'cancelled'
     GROUP BY ri.product_id, ri.unit_id`
  )
    .bind(origId)
    .all<{ product_id: string; unit_id: string | null; returned_qty: number }>();

  const returnedByKey = new Map<string, number>();
  for (const r of retRows) {
    returnedByKey.set(`${r.product_id}::${r.unit_id ?? ''}`, Number(r.returned_qty ?? 0));
  }

  // Ratio of actual paid total vs sum of line_total (to handle order-level discount/points fairly)
  const sumLineTotals = origItems.reduce((s, it) => s + it.line_total, 0);
  const effectiveRatio = sumLineTotals > 0 ? orig.total_amount / sumLineTotals : 1;

  let refundSubtotal = 0;
  let refundVat = 0;
  let refundTotal = 0;

  const returnItems: {
    orig: OrderItem;
    qty: number;
    baseQty: number;
    unitPrice: number;
    lineTotal: number;
    lineVat: number;
  }[] = [];

  for (const reqItem of parsed.data.items) {
    const origIt = origMap.get(reqItem.order_item_id);
    if (!origIt) {
      return c.json({ error: 'Sản phẩm trả không thuộc hóa đơn gốc.' }, 400);
    }
    const key = `${origIt.product_id}::${origIt.unit_id ?? ''}`;
    const alreadyReturned = returnedByKey.get(key) ?? 0;
    const remaining = Number((origIt.quantity - alreadyReturned).toFixed(4));
    if (reqItem.quantity > remaining) {
      return c.json(
        {
          error: `Số lượng trả (${reqItem.quantity}) vượt quá số lượng còn có thể trả (${remaining}).`,
        },
        400
      );
    }
    returnedByKey.set(key, alreadyReturned + reqItem.quantity);

    let lineSub: number;
    let lineVat: number;
    let lineRefund: number;
    let unitPrice: number;

    if (reqItem.refund_unit_price !== undefined) {
      lineSub = Math.round(reqItem.quantity * reqItem.refund_unit_price);
      lineRefund = lineSub;
      lineVat =
        origIt.vat_rate > 0
          ? Math.round(lineRefund - lineRefund / (1 + origIt.vat_rate / 100))
          : 0;
      unitPrice = reqItem.refund_unit_price;
    } else {
      const proportion = origIt.quantity > 0 ? reqItem.quantity / origIt.quantity : 0;
      lineSub = Math.round(origIt.line_total * proportion);
      lineVat = Math.round(origIt.vat_amount * proportion);
      lineRefund = Math.round(lineSub * effectiveRatio);
      unitPrice = origIt.unit_price;
    }

    const baseQty = Number((reqItem.quantity * origIt.conversion_rate).toFixed(4));

    refundSubtotal += lineSub;
    refundVat += lineVat;
    refundTotal += lineRefund;
    returnItems.push({
      orig: origIt,
      qty: reqItem.quantity,
      baseQty,
      unitPrice,
      lineTotal: lineRefund,
      lineVat,
    });
  }

  const openShift = await c.env.DB.prepare(
    "SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1"
  )
    .bind(user.id)
    .first<{ id: string }>();

  const retOrderId = crypto.randomUUID();
  const retOrderCode = await generateOrderCode(c.env.DB, 'TH');
  const now = new Date().toISOString();
  const todayVn = getVietnamDateKey();
  const txDate = parsed.data.return_date || todayVn;

  const paidCash = parsed.data.refund_method === 'cash' ? refundTotal : 0;
  const paidTransfer = parsed.data.refund_method === 'transfer' ? refundTotal : 0;

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO orders (
        id, order_code, order_type, original_order_id, customer_id, user_id, shift_id,
        subtotal, discount_amount, points_used, points_discount, vat_amount, total_amount,
        paid_cash, paid_transfer, paid_card, change_amount, debt_amount, points_earned,
        status, notes, created_at
      ) VALUES (?, ?, 'return', ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, 0, 0, 0, 0, 'completed', ?, ?)`
    ).bind(
      retOrderId,
      retOrderCode,
      orig.id,
      orig.customer_id,
      user.id,
      openShift?.id ?? null,
      refundSubtotal,
      refundVat,
      refundTotal,
      paidCash,
      paidTransfer,
      parsed.data.notes || `Trả hàng từ đơn ${orig.order_code}`,
      now
    ),
  ];

  for (const ri of returnItems) {
    const perUnitCost = Math.round((ri.orig.cost_price ?? 0) / ri.orig.conversion_rate);
    let targetBatchId = ri.orig.batch_id;

    if (targetBatchId) {
      stmts.push(
        c.env.DB.prepare('UPDATE inventory_batches SET quantity = quantity + ? WHERE id = ?').bind(
          ri.baseQty,
          targetBatchId
        )
      );
    } else {
      targetBatchId = crypto.randomUUID();
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO inventory_batches (id, product_id, batch_code, expiry_date, quantity, cost_price, received_at, created_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
        ).bind(
          targetBatchId,
          ri.orig.product_id,
          `RET-${compactDateKey(todayVn)}`,
          ri.baseQty,
          perUnitCost,
          now,
          now
        )
      );
    }

    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO order_items (
          id, order_id, product_id, unit_id, unit_name, conversion_rate,
          quantity, base_quantity, unit_price, cost_price, discount_amount,
          vat_rate, vat_amount, line_total, batch_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        retOrderId,
        ri.orig.product_id,
        ri.orig.unit_id,
        ri.orig.unit_name,
        ri.orig.conversion_rate,
        ri.qty,
        ri.baseQty,
        ri.unitPrice,
        ri.orig.cost_price ?? 0,
        ri.orig.vat_rate,
        ri.lineVat,
        ri.lineTotal,
        targetBatchId
      ),
      c.env.DB.prepare(
        `INSERT INTO stock_movements (id, product_id, batch_id, movement_type, quantity_change, unit_cost, reference_id, notes, user_id, created_at)
         VALUES (?, ?, ?, 'return', ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        ri.orig.product_id,
        targetBatchId,
        ri.baseQty,
        perUnitCost,
        retOrderCode,
        `Hoàn kho từ đơn ${orig.order_code}`,
        user.id,
        now
      )
    );
  }

  // Update original order status if all items returned
  const allReturned = origItems.every((it) => {
    const key = `${it.product_id}::${it.unit_id ?? ''}`;
    return (returnedByKey.get(key) ?? 0) >= it.quantity;
  });
  if (allReturned) {
    stmts.push(
      c.env.DB.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").bind(orig.id)
    );
  }

  // Adjust customer total_spent & earned points proportionally
  if (orig.customer_id) {
    const pointsToDeduct =
      orig.total_amount > 0
        ? Math.round((orig.points_earned * refundTotal) / orig.total_amount)
        : 0;
    stmts.push(
      c.env.DB.prepare(
        `UPDATE customers
         SET total_spent = MAX(0, total_spent - ?),
             points = MAX(0, points - ?),
             updated_at = ?
         WHERE id = ?`
      ).bind(refundTotal, pointsToDeduct, now, orig.customer_id)
    );
  }

  // Cashbook refund expense
  const txCode = await generateTxCode(c.env.DB, 'PC');
  stmts.push(
    c.env.DB.prepare(
      `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
       VALUES (?, ?, 'expense', 'tra_hang', ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      txCode,
      refundTotal,
      parsed.data.refund_method,
      retOrderCode,
      `Hoàn tiền trả hàng ${retOrderCode} (đơn ${orig.order_code})`,
      user.id,
      txDate,
      now
    )
  );

  await c.env.DB.batch(stmts);
  await logAudit(
    c.env.DB,
    user,
    'Đơn hàng',
    'Trả hàng',
    `Lập phiếu trả hàng ${retOrderCode} từ đơn ${orig.order_code}: ${refundTotal.toLocaleString('vi-VN')}đ`
  );
  const detail = await loadOrderDetail(c.env.DB, retOrderId, user.role);
  return c.json({ order: detail, message: `Đã lập phiếu trả hàng ${retOrderCode}.` }, 201);
});

ordersRoutes.post('/:id/einvoice', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const order = await loadOrderDetail(c.env.DB, id, user.role);
  if (!order || order.order_type !== 'sale' || order.status === 'cancelled') {
    return c.json({ error: 'Không tìm thấy hóa đơn bán hàng hợp lệ.' }, 404);
  }
  if (order.einvoice_status === 'issued' || order.einvoice_status === 'issued_sandbox') {
    return c.json({ error: `Đơn hàng này đã xuất HĐĐT số ${order.einvoice_number}.` }, 409);
  }

  const store = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  if (!store) {
    return c.json({ error: 'Chưa tìm thấy cài đặt cửa hàng.' }, 500);
  }

  const result = await issueEinvoice(store, order);
  if (!result.ok) {
    return c.json({ error: result.error }, 400);
  }

  await c.env.DB.prepare(
    `UPDATE orders
     SET einvoice_status = ?, einvoice_number = ?, einvoice_cqt_code = ?, einvoice_lookup_url = ?
     WHERE id = ?`
  )
    .bind(result.status, result.number, result.cqt_code, result.lookup_url, id)
    .run();

  const updated = await loadOrderDetail(c.env.DB, id, user.role);
  return c.json({ order: updated, message: result.message });
});

export default ordersRoutes;
