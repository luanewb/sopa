import { Hono } from 'hono';
import { z } from 'zod';
import type { Category } from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const categoriesRoutes = new Hono<AppEnv>();

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Tên nhóm hàng không được để trống').max(100),
  description: z.string().trim().max(255).optional().default(''),
});

categoriesRoutes.get('/', requireAuth, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.description, c.created_at,
            COUNT(CASE WHEN p.is_active = 1 THEN 1 END) as product_count
     FROM categories c
     LEFT JOIN products p ON p.category_id = c.id
     GROUP BY c.id
     ORDER BY c.name COLLATE NOCASE ASC`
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

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(id, parsed.data.name, parsed.data.description, now)
    .run();

  return c.json(
    {
      category: {
        id,
        name: parsed.data.name,
        description: parsed.data.description,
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

  await c.env.DB.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?')
    .bind(parsed.data.name, parsed.data.description, id)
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
