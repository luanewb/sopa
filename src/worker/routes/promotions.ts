import { Hono } from 'hono';
import { z } from 'zod';
import type { Promotion } from '../../shared/types';
import { getVietnamDateKey } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const promotionsRoutes = new Hono<AppEnv>();

const promotionSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên chương trình không được để trống').max(150),
    promo_type: z.enum(['percent', 'fixed']),
    value: z.coerce.number().int().positive('Mức giảm phải lớn hơn 0'),
    min_order_amount: z.coerce.number().int().min(0).optional().default(0),
    category_id: z.string().trim().optional().nullable(),
    start_date: z.string().trim().min(8, 'Vui lòng chọn ngày bắt đầu'),
    end_date: z.string().trim().min(8, 'Vui lòng chọn ngày kết thúc'),
    is_active: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(1),
  })
  .refine((d) => !(d.promo_type === 'percent' && d.value > 100), {
    message: 'Phần trăm giảm giá không được vượt quá 100%',
  })
  .refine((d) => d.end_date >= d.start_date, {
    message: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu',
  });

promotionsRoutes.get('/', requireAuth, async (c) => {
  const activeOnly = c.req.query('active_only') === '1';
  const todayVn = getVietnamDateKey();

  const where = activeOnly
    ? 'WHERE pr.is_active = 1 AND pr.start_date <= ? AND pr.end_date >= ?'
    : '';
  const stmt = c.env.DB.prepare(
    `SELECT pr.*, c.name as category_name
     FROM promotions pr
     LEFT JOIN categories c ON c.id = pr.category_id
     ${where}
     ORDER BY pr.is_active DESC, pr.start_date DESC`
  );

  const { results } = activeOnly
    ? await stmt.bind(todayVn, todayVn).all<Promotion>()
    : await stmt.all<Promotion>();

  return c.json({ promotions: results, today: todayVn });
});

promotionsRoutes.post('/', requireAuth, requireRole('admin'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = promotionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const isActive = d.is_active === true || d.is_active === 1 ? 1 : 0;
  const categoryId = d.category_id?.trim() ? d.category_id.trim() : null;

  await c.env.DB.prepare(
    `INSERT INTO promotions (id, name, promo_type, value, min_order_amount, category_id, start_date, end_date, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      d.name,
      d.promo_type,
      d.value,
      d.min_order_amount,
      categoryId,
      d.start_date.slice(0, 10),
      d.end_date.slice(0, 10),
      isActive,
      now
    )
    .run();

  return c.json({ id, message: 'Đã tạo chương trình khuyến mãi.' }, 201);
});

promotionsRoutes.put('/:id', requireAuth, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id FROM promotions WHERE id = ?')
    .bind(id)
    .first<{ id: string }>();
  if (!existing) {
    return c.json({ error: 'Không tìm thấy chương trình khuyến mãi.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = promotionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const d = parsed.data;
  const isActive = d.is_active === true || d.is_active === 1 ? 1 : 0;
  const categoryId = d.category_id?.trim() ? d.category_id.trim() : null;

  await c.env.DB.prepare(
    `UPDATE promotions
     SET name = ?, promo_type = ?, value = ?, min_order_amount = ?, category_id = ?,
         start_date = ?, end_date = ?, is_active = ?
     WHERE id = ?`
  )
    .bind(
      d.name,
      d.promo_type,
      d.value,
      d.min_order_amount,
      categoryId,
      d.start_date.slice(0, 10),
      d.end_date.slice(0, 10),
      isActive,
      id
    )
    .run();

  return c.json({ ok: true, message: 'Đã cập nhật khuyến mãi.' });
});

promotionsRoutes.delete('/:id', requireAuth, requireRole('admin'), async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM promotions WHERE id = ?').bind(id).run();
  return c.json({ ok: true, message: 'Đã xóa chương trình khuyến mãi.' });
});

export default promotionsRoutes;
