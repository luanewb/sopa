import { Hono } from 'hono';
import { z } from 'zod';
import type {
  CashbookTransaction,
  Customer,
  CustomerDetailResponse,
  CustomerGroup,
  Order,
} from '../../shared/types';
import { logAudit } from '../lib/audit';
import { compactDateKey, getVietnamDateKey } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const customersRoutes = new Hono<AppEnv>();

function normalizeNullable(val?: string | null): string | null {
  const s = (val ?? '').trim();
  return s.length > 0 ? s : null;
}

async function generateNextCustomerCode(db: D1Database): Promise<string> {
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(code, 3) AS INTEGER)) as max_num
       FROM customers
       WHERE code GLOB 'KH[0-9]*'`
    )
    .first<{ max_num: number | null }>();
  const next = (row?.max_num ?? 0) + 1;
  return `KH${String(next).padStart(4, '0')}`;
}

async function generatePtCode(db: D1Database, txDate: string): Promise<string> {
  const prefix = `PT${compactDateKey(txDate)}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(tx_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM cashbook_transactions WHERE tx_code LIKE ?`
    )
    .bind(prefix, `${prefix}%`)
    .first<{ max_num: number | null }>();
  return `${prefix}${String((row?.max_num ?? 0) + 1).padStart(4, '0')}`;
}

// ===== Customer Groups =====
customersRoutes.get('/groups', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT cg.*, (SELECT COUNT(*) FROM customers cu WHERE cu.group_id = cg.id) as member_count
     FROM customer_groups cg
     ORDER BY cg.name COLLATE NOCASE ASC`
  ).all<CustomerGroup>();
  return c.json({ groups: results });
});

customersRoutes.post('/groups', requireAuth, requireRole('admin'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().trim().min(1, 'Vui lòng nhập tên nhóm KH').max(100),
      description: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }
  const dup = await c.env.DB.prepare('SELECT id FROM customer_groups WHERE name = ?')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (dup) {
    return c.json({ error: 'Tên nhóm khách hàng đã tồn tại.' }, 409);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'INSERT INTO customer_groups (id, name, description, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(id, parsed.data.name, parsed.data.description, now)
    .run();
  return c.json({ id, message: 'Đã tạo nhóm khách hàng.' }, 201);
});

customersRoutes.put('/groups/:id', requireAuth, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      name: z.string().trim().min(1, 'Vui lòng nhập tên nhóm KH').max(100),
      description: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }
  await c.env.DB.prepare('UPDATE customer_groups SET name = ?, description = ? WHERE id = ?')
    .bind(parsed.data.name, parsed.data.description, id)
    .run();
  return c.json({ ok: true, message: 'Đã cập nhật nhóm khách hàng.' });
});

customersRoutes.delete('/groups/:id', requireAuth, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE customers SET group_id = NULL WHERE group_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM customer_groups WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true, message: 'Đã xóa nhóm khách hàng.' });
});

// ===== Customers CRUD =====
const customerSchema = z.object({
  code: z.string().trim().max(40).optional().default(''),
  name: z.string().trim().min(1, 'Tên khách hàng không được để trống').max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().max(255).optional().default(''),
  tax_code: z.string().trim().max(30).optional().default(''),
  group_id: z.string().trim().optional().nullable(),
  email: z.string().trim().max(120).optional().default(''),
  gender: z.string().trim().max(20).optional().default(''),
  dob: z.string().trim().max(20).optional().default(''),
  id_card: z.string().trim().max(40).optional().default(''),
  points: z.coerce.number().int().min(0).optional(),
  debt: z.coerce.number().int().optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

customersRoutes.get('/', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const filter = (c.req.query('filter') ?? 'all').trim();
  const groupId = (c.req.query('group_id') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (q) {
    where.push('(cu.name LIKE ? OR cu.code LIKE ? OR cu.phone LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (filter === 'purchased') {
    where.push('cu.total_spent > 0');
  } else if (filter === 'debt') {
    where.push('cu.debt > 0');
  }
  if (groupId) {
    where.push('cu.group_id = ?');
    params.push(groupId);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const stats = await c.env.DB.prepare(
    `SELECT COUNT(*) as total,
            COALESCE(SUM(cu.points), 0) as total_points,
            COALESCE(SUM(cu.debt), 0) as total_debt,
            COALESCE(SUM(cu.total_spent), 0) as total_spent
     FROM customers cu ${whereClause}`
  )
    .bind(...params)
    .first<{ total: number; total_points: number; total_debt: number; total_spent: number }>();

  const { results } = await c.env.DB.prepare(
    `SELECT cu.*, cg.name as group_name,
            (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = cu.id AND o.order_type = 'sale' AND o.status != 'cancelled') as last_order_at,
            COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.customer_id = cu.id AND o.order_type = 'return' AND o.status != 'cancelled'), 0) as total_returned
     FROM customers cu
     LEFT JOIN customer_groups cg ON cg.id = cu.group_id
     ${whereClause}
     ORDER BY cu.updated_at DESC, cu.name COLLATE NOCASE ASC
     LIMIT ? OFFSET ?`
  )
    .bind(...params, limit, offset)
    .all<Customer>();

  return c.json({
    customers: results,
    total: stats?.total ?? 0,
    total_points: stats?.total_points ?? 0,
    total_debt: stats?.total_debt ?? 0,
    total_spent: stats?.total_spent ?? 0,
    page,
    limit,
  });
});

customersRoutes.get('/:id/detail', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const id = c.req.param('id');
  const customer = await c.env.DB.prepare(
    `SELECT cu.*, cg.name as group_name,
            (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = cu.id AND o.order_type = 'sale' AND o.status != 'cancelled') as last_order_at,
            COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.customer_id = cu.id AND o.order_type = 'return' AND o.status != 'cancelled'), 0) as total_returned
     FROM customers cu
     LEFT JOIN customer_groups cg ON cg.id = cu.group_id
     WHERE cu.id = ?`
  )
    .bind(id)
    .first<Customer>();

  if (!customer) {
    return c.json({ error: 'Không tìm thấy khách hàng.' }, 404);
  }

  const [ordersRes, prodsRes, paymentsRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT o.*, u.full_name as cashier_name
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC
       LIMIT 100`
    )
      .bind(id)
      .all<Order>(),
    c.env.DB.prepare(
      `SELECT oi.product_id, p.sku as product_sku, p.name as product_name,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE -oi.quantity END) as total_qty,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE -oi.line_total END) as total_amount,
              MAX(o.created_at) as last_purchased_at
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE o.customer_id = ? AND o.status != 'cancelled'
       GROUP BY oi.product_id
       ORDER BY last_purchased_at DESC
       LIMIT 100`
    )
      .bind(id)
      .all<CustomerDetailResponse['purchased_products'][number]>(),
    c.env.DB.prepare(
      `SELECT ct.*, u.full_name as user_name
       FROM cashbook_transactions ct
       LEFT JOIN users u ON u.id = ct.user_id
       WHERE ct.reference_id = ? OR ct.reference_id IN (SELECT order_code FROM orders WHERE customer_id = ?)
       ORDER BY ct.created_at DESC
       LIMIT 100`
    )
      .bind(customer.code, id)
      .all<CashbookTransaction>(),
  ]);

  const totalItemsBought = prodsRes.results.reduce((s, r) => s + Number(r.total_qty ?? 0), 0);

  const res: CustomerDetailResponse = {
    customer,
    purchased_products: prodsRes.results,
    orders: ordersRes.results,
    payments: paymentsRes.results,
    total_items_bought: Math.round(totalItemsBought),
  };

  return c.json(res);
});

customersRoutes.post('/:id/pay-debt', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      amount: z.coerce.number().int().positive('Số tiền thu nợ phải lớn hơn 0'),
      payment_method: z.enum(['cash', 'transfer', 'card']).default('cash'),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const customer = await c.env.DB.prepare('SELECT id, code, name, debt FROM customers WHERE id = ?')
    .bind(id)
    .first<{ id: string; code: string; name: string; debt: number }>();
  if (!customer) {
    return c.json({ error: 'Không tìm thấy khách hàng.' }, 404);
  }
  if (parsed.data.amount > customer.debt) {
    return c.json({ error: `Số tiền thu vượt quá dư nợ hiện tại (${customer.debt.toLocaleString('vi-VN')}đ).` }, 400);
  }

  const now = new Date().toISOString();
  const todayVn = getVietnamDateKey();
  const ptCode = await generatePtCode(c.env.DB, todayVn);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE customers SET debt = debt - ?, updated_at = ? WHERE id = ?').bind(
      parsed.data.amount,
      now,
      id
    ),
    c.env.DB.prepare(
      `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
       VALUES (?, ?, 'income', 'thu_no_kh', ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      ptCode,
      parsed.data.amount,
      parsed.data.payment_method,
      customer.code,
      parsed.data.notes || `Thu nợ khách hàng ${customer.name} (${customer.code})`,
      user.id,
      todayVn,
      now
    ),
  ]);

  await logAudit(
    c.env.DB,
    user,
    'Khách hàng',
    'Thu nợ',
    `Thu nợ ${customer.name}: ${parsed.data.amount.toLocaleString('vi-VN')}đ (${ptCode})`
  );

  return c.json({ ok: true, tx_code: ptCode, message: `Đã thu nợ ${parsed.data.amount.toLocaleString('vi-VN')}đ (${ptCode}).` });
});

customersRoutes.post('/', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = customerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const data = parsed.data;
  const code = data.code || (await generateNextCustomerCode(c.env.DB));
  const phone = normalizeNullable(data.phone);
  const groupId = normalizeNullable(data.group_id);

  const dupCode = await c.env.DB.prepare('SELECT id FROM customers WHERE code = ?')
    .bind(code)
    .first<{ id: string }>();
  if (dupCode) {
    return c.json({ error: `Mã khách hàng "${code}" đã tồn tại.` }, 409);
  }
  if (phone) {
    const dupPhone = await c.env.DB.prepare('SELECT id FROM customers WHERE phone = ?')
      .bind(phone)
      .first<{ id: string }>();
    if (dupPhone) {
      return c.json({ error: `Số điện thoại "${phone}" đã được đăng ký.` }, 409);
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const points = user.role === 'admin' ? data.points ?? 0 : 0;
  const debt = user.role === 'admin' ? data.debt ?? 0 : 0;

  await c.env.DB.prepare(
    `INSERT INTO customers (
      id, code, name, phone, address, tax_code, group_id, email, gender, dob, id_card,
      points, debt, total_spent, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  )
    .bind(
      id,
      code,
      data.name,
      phone,
      data.address,
      data.tax_code,
      groupId,
      data.email,
      data.gender,
      data.dob,
      data.id_card,
      points,
      debt,
      data.notes,
      now,
      now
    )
    .run();

  return c.json(
    {
      customer: {
        id,
        code,
        name: data.name,
        phone,
        address: data.address,
        tax_code: data.tax_code,
        group_id: groupId,
        email: data.email,
        gender: data.gender,
        dob: data.dob,
        id_card: data.id_card,
        points,
        debt,
        total_spent: 0,
        notes: data.notes,
        created_at: now,
        updated_at: now,
      },
      message: 'Đã thêm khách hàng mới.',
    },
    201
  );
});

customersRoutes.put('/:id', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(id)
    .first<Customer>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy khách hàng.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = customerSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const data = parsed.data;
  const code = data.code || existing.code;
  const phone = normalizeNullable(data.phone);
  const groupId = normalizeNullable(data.group_id);

  const dupCode = await c.env.DB.prepare('SELECT id FROM customers WHERE code = ? AND id != ?')
    .bind(code, id)
    .first<{ id: string }>();
  if (dupCode) {
    return c.json({ error: `Mã khách hàng "${code}" đã tồn tại.` }, 409);
  }
  if (phone) {
    const dupPhone = await c.env.DB.prepare('SELECT id FROM customers WHERE phone = ? AND id != ?')
      .bind(phone, id)
      .first<{ id: string }>();
    if (dupPhone) {
      return c.json({ error: `Số điện thoại "${phone}" đã được đăng ký.` }, 409);
    }
  }

  const points = user.role === 'admin' && data.points !== undefined ? data.points : existing.points;
  const debt = user.role === 'admin' && data.debt !== undefined ? data.debt : existing.debt;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE customers
     SET code = ?, name = ?, phone = ?, address = ?, tax_code = ?, group_id = ?,
         email = ?, gender = ?, dob = ?, id_card = ?,
         points = ?, debt = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      code,
      data.name,
      phone,
      data.address,
      data.tax_code,
      groupId,
      data.email,
      data.gender,
      data.dob,
      data.id_card,
      points,
      debt,
      data.notes,
      now,
      id
    )
    .run();

  return c.json({ ok: true, message: 'Đã cập nhật khách hàng.' });
});

customersRoutes.delete('/:id', requireAuth, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM customers WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy khách hàng.' }, 404);
  }

  const used = await c.env.DB.prepare('SELECT COUNT(*) as c FROM orders WHERE customer_id = ?')
    .bind(id)
    .first<{ c: number }>();
  if ((used?.c ?? 0) > 0) {
    return c.json({ error: 'Không thể xóa khách hàng đã có lịch sử mua hàng.' }, 400);
  }

  await c.env.DB.prepare('DELETE FROM customers WHERE id = ?').bind(id).run();
  return c.json({ ok: true, message: 'Đã xóa khách hàng.' });
});

const safeNumber = (fallback = 0) =>
  z.preprocess((val) => {
    if (val === '' || val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }, z.number());

const importCustomerRowSchema = z.object({
  code: z.string().trim().optional().default(''),
  name: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  tax_code: z.string().trim().optional().default(''),
  points: safeNumber(0).transform((v) => Math.max(0, Math.round(v))).optional().default(0),
  debt: safeNumber(0).transform((v) => Math.round(v)).optional().default(0),
  notes: z.string().trim().optional().default(''),
});

customersRoutes.post('/import', requireAuth, requireRole('admin'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      mode: z.enum(['upsert', 'skip_existing']).default('upsert'),
      rows: z.array(importCustomerRowSchema).min(1).max(500),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Dữ liệu import khách hàng không hợp lệ.' }, 400);
  }

  const { mode, rows } = parsed.data;
  const now = new Date().toISOString();
  const maxRow = await c.env.DB.prepare(
    `SELECT MAX(CAST(SUBSTR(code, 3) AS INTEGER)) as max_num FROM customers WHERE code GLOB 'KH[0-9]*'`
  ).first<{ max_num: number | null }>();
  let nextNum = (maxRow?.max_num ?? 0) + 1;

  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: { row: number; message: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = i + 1;
    try {
      if (!r.name) {
        errors.push({ row: rowNum, message: 'Thiếu tên khách hàng' });
        continue;
      }
      const phone = normalizeNullable(r.phone);
      let existingId: string | null = null;

      if (phone) {
        const byPhone = await c.env.DB.prepare('SELECT id FROM customers WHERE phone = ?')
          .bind(phone)
          .first<{ id: string }>();
        if (byPhone) existingId = byPhone.id;
      }
      if (!existingId && r.code) {
        const byCode = await c.env.DB.prepare('SELECT id FROM customers WHERE code = ?')
          .bind(r.code)
          .first<{ id: string }>();
        if (byCode) existingId = byCode.id;
      }

      if (existingId) {
        if (mode === 'skip_existing') {
          skipped++;
          continue;
        }
        await c.env.DB.prepare(
          `UPDATE customers
           SET name = ?, address = CASE WHEN ? != '' THEN ? ELSE address END,
               tax_code = CASE WHEN ? != '' THEN ? ELSE tax_code END,
               points = ?, debt = ?,
               notes = CASE WHEN ? != '' THEN ? ELSE notes END,
               updated_at = ?
           WHERE id = ?`
        )
          .bind(
            r.name,
            r.address,
            r.address,
            r.tax_code,
            r.tax_code,
            r.points,
            r.debt,
            r.notes,
            r.notes,
            now,
            existingId
          )
          .run();
        updated++;
      } else {
        const code = r.code || `KH${String(nextNum++).padStart(4, '0')}`;
        await c.env.DB.prepare(
          `INSERT INTO customers (id, code, name, phone, address, tax_code, points, debt, total_spent, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            code,
            r.name,
            phone,
            r.address,
            r.tax_code,
            r.points,
            r.debt,
            r.notes,
            now,
            now
          )
          .run();
        created++;
      }
    } catch (err) {
      errors.push({
        row: rowNum,
        message: err instanceof Error ? err.message : 'Lỗi không xác định',
      });
    }
  }

  return c.json({ created, updated, skipped, errors });
});

export default customersRoutes;
