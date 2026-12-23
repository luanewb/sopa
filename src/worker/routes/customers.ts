import { Hono } from 'hono';
import { z } from 'zod';
import type { Customer } from '../../shared/types';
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

const customerSchema = z.object({
  code: z.string().trim().max(40).optional().default(''),
  name: z.string().trim().min(1, 'Tên khách hàng không được để trống').max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().max(255).optional().default(''),
  tax_code: z.string().trim().max(30).optional().default(''),
  points: z.coerce.number().int().min(0).optional(),
  debt: z.coerce.number().int().optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

customersRoutes.get('/', requireAuth, requireRole('admin', 'cashier'), async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
  const offset = (page - 1) * limit;

  const where = q ? 'WHERE name LIKE ? OR code LIKE ? OR phone LIKE ?' : '';
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  const stats = await c.env.DB.prepare(
    `SELECT COUNT(*) as total,
            COALESCE(SUM(points), 0) as total_points,
            COALESCE(SUM(debt), 0) as total_debt
     FROM customers ${where}`
  )
    .bind(...params)
    .first<{ total: number; total_points: number; total_debt: number }>();

  const { results } = await c.env.DB.prepare(
    `SELECT id, code, name, phone, address, tax_code, points, debt, total_spent, notes, created_at, updated_at
     FROM customers
     ${where}
     ORDER BY updated_at DESC, name COLLATE NOCASE ASC
     LIMIT ? OFFSET ?`
  )
    .bind(...params, limit, offset)
    .all<Customer>();

  return c.json({
    customers: results,
    total: stats?.total ?? 0,
    total_points: stats?.total_points ?? 0,
    total_debt: stats?.total_debt ?? 0,
    page,
    limit,
  });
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
    `INSERT INTO customers (id, code, name, phone, address, tax_code, points, debt, total_spent, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  )
    .bind(id, code, data.name, phone, data.address, data.tax_code, points, debt, data.notes, now, now)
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
     SET code = ?, name = ?, phone = ?, address = ?, tax_code = ?,
         points = ?, debt = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(code, data.name, phone, data.address, data.tax_code, points, debt, data.notes, now, id)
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
