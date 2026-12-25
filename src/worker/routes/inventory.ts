import { Hono } from 'hono';
import { z } from 'zod';
import type {
  BatchAlertItem,
  PurchaseOrder,
  PurchaseOrderDetail,
  PurchaseOrderItem,
  StockMovement,
} from '../../shared/types';
import { compactDateKey, getVietnamDateKey } from '../lib/dates';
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
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (supplierId) {
    where.push('po.supplier_id = ?');
    params.push(supplierId);
  }
  if (q) {
    const like = `%${q}%`;
    where.push('(po.po_code LIKE ? OR s.name LIKE ?)');
    params.push(like, like);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT po.*, s.name as supplier_name, u.full_name as user_name,
            (SELECT COUNT(*) FROM purchase_order_items poi WHERE poi.purchase_order_id = po.id) as item_count
     FROM purchase_orders po
     LEFT JOIN suppliers s ON s.id = po.supplier_id
     LEFT JOIN users u ON u.id = po.user_id
     ${whereClause}
     ORDER BY po.created_at DESC
     LIMIT ?`
  )
    .bind(...params, limit)
    .all<PurchaseOrder>();

  return c.json({ purchase_orders: results });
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
  payment_method: z.enum(['cash', 'transfer']).optional().default('cash'),
  received_at: z.string().trim().optional(),
  notes: z.string().trim().max(400).optional().default(''),
  items: z
    .array(
      z.object({
        product_id: z.string().min(1),
        unit_id: z.string().min(1),
        quantity: z.coerce.number().positive('Số lượng nhập phải lớn hơn 0'),
        unit_cost: z.coerce.number().int().min(0, 'Đơn giá nhập không được âm'),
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

  let subtotal = 0;
  let totalVat = 0;
  const stmts: D1PreparedStatement[] = [];
  const itemStmts: D1PreparedStatement[] = [];

  for (const item of data.items) {
    const row = await c.env.DB.prepare(
      `SELECT p.id as product_id, p.cost_price, p.stock_qty as current_stock,
              pu.id as unit_id, pu.unit_name, pu.conversion_rate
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
    const batchCode = item.batch_code || `LO-${compactDateKey(todayVn)}`;
    const expiryDate =
      item.expiry_date && item.expiry_date.trim().length >= 8
        ? item.expiry_date.trim().slice(0, 10)
        : null;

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

  if (debtAmount > 0 && !supplierId) {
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
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`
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
      data.notes,
      receivedAt,
      now
    )
  );

  stmts.push(...itemStmts);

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

  await c.env.DB.batch(stmts);

  return c.json(
    {
      purchase_order: {
        id: poId,
        po_code: poCode,
        subtotal,
        discount_amount: data.discount_amount,
        vat_amount: totalVat,
        total_amount: totalAmount,
        paid_amount: data.paid_amount,
        debt_amount: debtAmount,
      },
      message: `Đã tạo phiếu nhập ${poCode}.`,
    },
    201
  );
});

inventoryRoutes.get('/batches', async (c) => {
  const filter = (c.req.query('filter') ?? 'in_stock').trim();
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

  return c.json({
    batches: enriched,
    alerts: {
      expired_count: alertsRow?.expired_count ?? 0,
      expiring_15_count: alertsRow?.expiring_15_count ?? 0,
      expiring_30_count: alertsRow?.expiring_30_count ?? 0,
    },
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
