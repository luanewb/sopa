import { Hono } from 'hono';
import { z } from 'zod';
import type { Supplier } from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const suppliersRoutes = new Hono<AppEnv>();

suppliersRoutes.use('*', requireAuth, requireRole('admin', 'warehouse'));

suppliersRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const where = q ? 'WHERE name LIKE ? OR code LIKE ? OR phone LIKE ?' : '';
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];

  const { results } = await c.env.DB.prepare(
    `SELECT id, code, name, phone, email, address, tax_code, debt, notes, created_at, updated_at
     FROM suppliers
     ${where}
     ORDER BY updated_at DESC, name COLLATE NOCASE ASC`
  )
    .bind(...params)
    .all<Supplier>();

  return c.json({ suppliers: results });
});

const importSupplierRowSchema = z.object({
  code: z.string().trim().optional().default(''),
  name: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  email: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  tax_code: z.string().trim().optional().default(''),
  debt: z.coerce.number().int().optional().default(0),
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
