import { Hono } from 'hono';
import { z } from 'zod';
import type { Category } from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const categoriesRoutes = new Hono<AppEnv>();

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Tên nhóm hàng không được để trống').max(100),
  description: z.string().trim().max(255).optional().default(''),
  parent_id: z.string().trim().optional().nullable(),
  sort_order: z.coerce.number().int().optional().default(0),
});

function normalizeParentId(value?: string | null): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

categoriesRoutes.get('/', requireAuth, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, name, description, parent_id, sort_order, product_count, created_at
     FROM categories
     ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
  ).all<Category>();

  return c.json({ categories: results });
});

categoriesRoutes.post('/', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = categorySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)')
    .bind(parsed.data.name)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: 'Nhóm hàng này đã tồn tại.' }, 409);
  }

  const parentId = normalizeParentId(parsed.data.parent_id);
  const sortOrder = parsed.data.sort_order ?? 0;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'INSERT INTO categories (id, name, description, parent_id, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(id, parsed.data.name, parsed.data.description, parentId, sortOrder, now)
    .run();

  return c.json(
    {
      category: {
        id,
        name: parsed.data.name,
        description: parsed.data.description,
        parent_id: parentId,
        sort_order: sortOrder,
        product_count: 0,
        created_at: now,
      },
      message: 'Đã thêm nhóm hàng mới.',
    },
    201
  );
});

categoriesRoutes.put('/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = categorySchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const target = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!target) {
    return c.json({ error: 'Không tìm thấy nhóm hàng.' }, 404);
  }

  const duplicate = await c.env.DB.prepare(
    'SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?'
  )
    .bind(parsed.data.name, id)
    .first<{ id: string }>();
  if (duplicate) {
    return c.json({ error: 'Tên nhóm hàng này đã được sử dụng.' }, 409);
  }

  const rawParentId = normalizeParentId(parsed.data.parent_id);
  const parentId = rawParentId === id ? null : rawParentId;
  const sortOrder = parsed.data.sort_order ?? 0;

  await c.env.DB.prepare(
    'UPDATE categories SET name = ?, description = ?, parent_id = ?, sort_order = ? WHERE id = ?'
  )
    .bind(parsed.data.name, parsed.data.description, parentId, sortOrder, id)
    .run();

  return c.json({ ok: true, message: 'Đã cập nhật nhóm hàng.' });
});

categoriesRoutes.delete('/:id', requireAuth, requireRole('admin', 'warehouse'), async (c) => {
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT id FROM categories WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!target) {
    return c.json({ error: 'Không tìm thấy nhóm hàng.' }, 404);
  }

  await c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
  return c.json({ ok: true, message: 'Đã xóa nhóm hàng.' });
});

export default categoriesRoutes;
