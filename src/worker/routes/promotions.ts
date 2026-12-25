import { Hono } from 'hono';
import { z } from 'zod';
import type { CalendarEvent, Promotion } from '../../shared/types';
import { logAudit } from '../lib/audit';
import { getVietnamDateKey } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const promotionsRoutes = new Hono<AppEnv>();

const promotionSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên chương trình không được để trống').max(150),
    code: z.string().trim().max(40).optional().default(''),
    apply_scope: z.enum(['product', 'order']).optional().default('order'),
    promo_type: z.enum(['percent', 'fixed']),
    value: z.coerce.number().int().min(0, 'Mức giảm không hợp lệ'),
    min_order_amount: z.coerce.number().int().min(0).optional().default(0),
    category_id: z.string().trim().optional().nullable(),
    max_uses: z.coerce.number().int().min(0).optional().default(0),
    require_code: z.union([z.boolean(), z.number().int().min(0).max(1)]).optional().default(0),
    rules_json: z.string().max(10000).optional().default('[]'),
    notes: z.string().trim().max(400).optional().default(''),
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
  const q = (c.req.query('q') ?? '').trim();
  const statusFilter = (c.req.query('status') ?? '').trim();
  const todayVn = getVietnamDateKey();

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (activeOnly) {
    where.push('pr.is_active = 1 AND pr.start_date <= ? AND pr.end_date >= ?');
    params.push(todayVn, todayVn);
  }
  if (q) {
    where.push('(pr.name LIKE ? OR pr.code LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (statusFilter === 'running') {
    where.push('pr.is_active = 1 AND pr.start_date <= ? AND pr.end_date >= ?');
    params.push(todayVn, todayVn);
  } else if (statusFilter === 'draft' || statusFilter === 'paused') {
    where.push('pr.is_active = 0');
  } else if (statusFilter === 'upcoming') {
    where.push('pr.is_active = 1 AND pr.start_date > ?');
    params.push(todayVn);
  } else if (statusFilter === 'expired') {
    where.push('pr.end_date < ?');
    params.push(todayVn);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT pr.*, c.name as category_name
     FROM promotions pr
     LEFT JOIN categories c ON c.id = pr.category_id
     ${whereClause}
     ORDER BY pr.is_active DESC, pr.start_date DESC`
  )
    .bind(...params)
    .all<Promotion>();

  return c.json({ promotions: results, today: todayVn });
});

promotionsRoutes.get('/events', requireAuth, async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM calendar_events ORDER BY event_date ASC LIMIT 50'
  ).all<CalendarEvent>();
  return c.json({ events: results });
});

promotionsRoutes.post('/events', requireAuth, requireRole('admin'), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      title: z.string().trim().min(1, 'Vui lòng nhập tên sự kiện').max(150),
      event_date: z.string().trim().min(8, 'Vui lòng chọn ngày'),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    'INSERT INTO calendar_events (id, title, event_date, notes, created_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(id, parsed.data.title, parsed.data.event_date.slice(0, 10), parsed.data.notes, now)
    .run();
  return c.json({ id, message: 'Đã thêm sự kiện.' }, 201);
});

promotionsRoutes.delete('/events/:id', requireAuth, requireRole('admin'), async (c) => {
  await c.env.DB.prepare('DELETE FROM calendar_events WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true, message: 'Đã xóa sự kiện.' });
});

promotionsRoutes.post('/', requireAuth, requireRole('admin'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = promotionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const isActive = d.is_active === true || d.is_active === 1 ? 1 : 0;
  const requireCode = d.require_code === true || d.require_code === 1 ? 1 : 0;
  const categoryId = d.category_id?.trim() ? d.category_id.trim() : null;
  const code = d.code || `KM${String(Date.now()).slice(-6)}`;

  await c.env.DB.prepare(
    `INSERT INTO promotions (
      id, name, code, apply_scope, promo_type, value, min_order_amount, category_id,
      max_uses, used_count, require_code, rules_json, notes,
      start_date, end_date, is_active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      d.name,
      code,
      d.apply_scope,
      d.promo_type,
      d.value,
      d.min_order_amount,
      categoryId,
      d.max_uses,
      requireCode,
      d.rules_json,
      d.notes,
      d.start_date.slice(0, 10),
      d.end_date.slice(0, 10),
      isActive,
      now
    )
    .run();

  await logAudit(c.env.DB, user, 'Khuyến mãi', 'Tạo mới', `Tạo CTKM ${d.name} (${code})`);

  return c.json({ id, code, message: 'Đã tạo chương trình khuyến mãi.' }, 201);
});

promotionsRoutes.put('/:id', requireAuth, requireRole('admin'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT id, code FROM promotions WHERE id = ?')
    .bind(id)
    .first<{ id: string; code?: string }>();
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
  const requireCode = d.require_code === true || d.require_code === 1 ? 1 : 0;
  const categoryId = d.category_id?.trim() ? d.category_id.trim() : null;
  const code = d.code || existing.code || `KM${String(Date.now()).slice(-6)}`;

  await c.env.DB.prepare(
    `UPDATE promotions
     SET name = ?, code = ?, apply_scope = ?, promo_type = ?, value = ?,
         min_order_amount = ?, category_id = ?, max_uses = ?, require_code = ?,
         rules_json = ?, notes = ?, start_date = ?, end_date = ?, is_active = ?
     WHERE id = ?`
  )
    .bind(
      d.name,
      code,
      d.apply_scope,
      d.promo_type,
      d.value,
      d.min_order_amount,
      categoryId,
      d.max_uses,
      requireCode,
      d.rules_json,
      d.notes,
      d.start_date.slice(0, 10),
      d.end_date.slice(0, 10),
      isActive,
      id
    )
    .run();

  await logAudit(c.env.DB, user, 'Khuyến mãi', 'Cập nhật', `Cập nhật CTKM ${d.name} (${code})`);

  return c.json({ ok: true, message: 'Đã cập nhật khuyến mãi.' });
});

promotionsRoutes.delete('/:id', requireAuth, requireRole('admin'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM promotions WHERE id = ?').bind(id).run();
  await logAudit(c.env.DB, user, 'Khuyến mãi', 'Xóa', `Xóa CTKM ${id}`);
  return c.json({ ok: true, message: 'Đã xóa chương trình khuyến mãi.' });
});

export default promotionsRoutes;
