import { Hono } from 'hono';
import { z } from 'zod';
import type { Supplier } from '../../shared/types';
import { compactDateKey, getVietnamDateKey } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const suppliersRoutes = new Hono<AppEnv>();

suppliersRoutes.use('*', requireAuth, requireRole('admin', 'warehouse'));

async function generateNextSupplierCode(db: D1Database): Promise<string> {
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(code, 4) AS INTEGER)) as max_num
       FROM suppliers
       WHERE code GLOB 'NCC[0-9]*'`
    )
    .first<{ max_num: number | null }>();
  const next = (row?.max_num ?? 0) + 1;
  return `NCC${String(next).padStart(4, '0')}`;
}

async function generatePcCode(db: D1Database): Promise<string> {
  const basePrefix = `PC${compactDateKey()}-`;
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

const supplierSchema = z.object({
  code: z.string().trim().max(40).optional().default(''),
  name: z.string().trim().min(1, 'Tên nhà cung cấp không được để trống').max(150),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  address: z.string().trim().max(255).optional().default(''),
  tax_code: z.string().trim().max(30).optional().default(''),
  debt: z.coerce.number().int().optional(),
  notes: z.string().trim().max(500).optional().default(''),
});

suppliersRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const where = q ? 'WHERE name LIKE ? OR code LIKE ? OR phone LIKE ?' : '';
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  const stats = await c.env.DB.prepare(
    `SELECT COUNT(*) as total, COALESCE(SUM(debt), 0) as total_debt FROM suppliers ${where}`
  )
    .bind(...params)
    .first<{ total: number; total_debt: number }>();

  const { results } = await c.env.DB.prepare(
    `SELECT id, code, name, phone, email, address, tax_code, debt, notes, created_at, updated_at
     FROM suppliers
     ${where}
     ORDER BY updated_at DESC, name COLLATE NOCASE ASC`
  )
    .bind(...params)
    .all<Supplier>();

  return c.json({
    suppliers: results,
    stats: {
      total: stats?.total ?? 0,
      total_debt: stats?.total_debt ?? 0,
    },
  });
});

suppliersRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = supplierSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const data = parsed.data;
  const code = data.code || (await generateNextSupplierCode(c.env.DB));
  const dup = await c.env.DB.prepare('SELECT id FROM suppliers WHERE code = ?')
    .bind(code)
    .first<{ id: string }>();
  if (dup) {
    return c.json({ error: `Mã nhà cung cấp "${code}" đã tồn tại.` }, 409);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const debt = user.role === 'admin' ? data.debt ?? 0 : 0;

  await c.env.DB.prepare(
    `INSERT INTO suppliers (id, code, name, phone, email, address, tax_code, debt, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      code,
      data.name,
      data.phone,
      data.email,
      data.address,
      data.tax_code,
      debt,
      data.notes,
      now,
      now
    )
    .run();

  return c.json(
    {
      supplier: {
        id,
        code,
        name: data.name,
        phone: data.phone,
        email: data.email,
        address: data.address,
        tax_code: data.tax_code,
        debt,
        notes: data.notes,
        created_at: now,
        updated_at: now,
      },
      message: 'Đã thêm nhà cung cấp mới.',
    },
    201
  );
});

suppliersRoutes.put('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM suppliers WHERE id = ?')
    .bind(id)
    .first<Supplier>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy nhà cung cấp.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = supplierSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const data = parsed.data;
  const code = data.code || existing.code;
  const dup = await c.env.DB.prepare('SELECT id FROM suppliers WHERE code = ? AND id != ?')
    .bind(code, id)
    .first<{ id: string }>();
  if (dup) {
    return c.json({ error: `Mã nhà cung cấp "${code}" đã tồn tại.` }, 409);
  }

  const debt = user.role === 'admin' && data.debt !== undefined ? data.debt : existing.debt;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE suppliers
     SET code = ?, name = ?, phone = ?, email = ?, address = ?, tax_code = ?, debt = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      code,
      data.name,
      data.phone,
      data.email,
      data.address,
      data.tax_code,
      debt,
      data.notes,
      now,
      id
    )
    .run();

  return c.json({ ok: true, message: 'Đã cập nhật nhà cung cấp.' });
});

suppliersRoutes.delete('/:id', requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM suppliers WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy nhà cung cấp.' }, 404);
  }

  const used = await c.env.DB.prepare(
    'SELECT COUNT(*) as c FROM purchase_orders WHERE supplier_id = ?'
  )
    .bind(id)
    .first<{ c: number }>();
  if ((used?.c ?? 0) > 0) {
    return c.json({ error: 'Không thể xóa nhà cung cấp đã có phiếu nhập hàng.' }, 400);
  }

  await c.env.DB.prepare('DELETE FROM suppliers WHERE id = ?').bind(id).run();
  return c.json({ ok: true, message: 'Đã xóa nhà cung cấp.' });
});

suppliersRoutes.post('/:id/pay', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const supplier = await c.env.DB.prepare('SELECT * FROM suppliers WHERE id = ?')
    .bind(id)
    .first<Supplier>();
  if (!supplier) {
    return c.json({ error: 'Không tìm thấy nhà cung cấp.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      amount: z.coerce.number().int().positive('Số tiền thanh toán phải lớn hơn 0'),
      payment_method: z.enum(['cash', 'transfer']).default('cash'),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  if (parsed.data.amount > supplier.debt) {
    return c.json(
      { error: `Số tiền thanh toán vượt quá công nợ hiện tại (${supplier.debt.toLocaleString('vi-VN')} ₫).` },
      400
    );
  }

  const now = new Date().toISOString();
  const txCode = await generatePcCode(c.env.DB);
  const todayVn = getVietnamDateKey();
  const newDebt = supplier.debt - parsed.data.amount;

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE suppliers SET debt = ?, updated_at = ? WHERE id = ?').bind(
      newDebt,
      now,
      id
    ),
    c.env.DB.prepare(
      `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
       VALUES (?, ?, 'expense', 'tra_no_ncc', ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      txCode,
      parsed.data.amount,
      parsed.data.payment_method,
      supplier.code,
      parsed.data.notes || `Thanh toán công nợ NCC ${supplier.name}`,
      user.id,
      todayVn,
      now
    ),
  ]);

  return c.json({
    ok: true,
    tx_code: txCode,
    debt: newDebt,
    message: `Đã lập phiếu chi ${txCode} trả nợ NCC.`,
  });
});

const safeNumber = (fallback = 0) =>
  z.preprocess((val) => {
    if (val === '' || val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }, z.number());

const importSupplierRowSchema = z.object({
  code: z.string().trim().optional().default(''),
  name: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  email: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  tax_code: z.string().trim().optional().default(''),
  debt: safeNumber(0).transform((v) => Math.round(v)).optional().default(0),
  notes: z.string().trim().optional().default(''),
});

suppliersRoutes.post('/import', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      mode: z.enum(['upsert', 'skip_existing']).default('upsert'),
      rows: z.array(importSupplierRowSchema).min(1).max(500),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Dữ liệu import nhà cung cấp không hợp lệ.' }, 400);
  }

  const { mode, rows } = parsed.data;
  const now = new Date().toISOString();
  const maxRow = await c.env.DB.prepare(
    `SELECT MAX(CAST(SUBSTR(code, 4) AS INTEGER)) as max_num FROM suppliers WHERE code GLOB 'NCC[0-9]*'`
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
        errors.push({ row: rowNum, message: 'Thiếu tên nhà cung cấp' });
        continue;
      }

      let existingId: string | null = null;
      if (r.code) {
        const byCode = await c.env.DB.prepare('SELECT id FROM suppliers WHERE code = ?')
          .bind(r.code)
          .first<{ id: string }>();
        if (byCode) existingId = byCode.id;
      }
      if (!existingId) {
        const byName = await c.env.DB.prepare(
          'SELECT id FROM suppliers WHERE LOWER(name) = LOWER(?)'
        )
          .bind(r.name)
          .first<{ id: string }>();
        if (byName) existingId = byName.id;
      }

      if (existingId) {
        if (mode === 'skip_existing') {
          skipped++;
          continue;
        }
        await c.env.DB.prepare(
          `UPDATE suppliers
           SET name = ?,
               phone = CASE WHEN ? != '' THEN ? ELSE phone END,
               email = CASE WHEN ? != '' THEN ? ELSE email END,
               address = CASE WHEN ? != '' THEN ? ELSE address END,
               tax_code = CASE WHEN ? != '' THEN ? ELSE tax_code END,
               debt = ?,
               notes = CASE WHEN ? != '' THEN ? ELSE notes END,
               updated_at = ?
           WHERE id = ?`
        )
          .bind(
            r.name,
            r.phone,
            r.phone,
            r.email,
            r.email,
            r.address,
            r.address,
            r.tax_code,
            r.tax_code,
            r.debt,
            r.notes,
            r.notes,
            now,
            existingId
          )
          .run();
        updated++;
      } else {
        const code = r.code || `NCC${String(nextNum++).padStart(4, '0')}`;
        await c.env.DB.prepare(
          `INSERT INTO suppliers (id, code, name, phone, email, address, tax_code, debt, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            code,
            r.name,
            r.phone,
            r.email,
            r.address,
            r.tax_code,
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

export default suppliersRoutes;
