import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthUser } from '../../shared/types';
import { hashPassword } from '../lib/crypto';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const usersRoutes = new Hono<AppEnv>();

// Brief list accessible to authenticated users for inline table filters
usersRoutes.get('/list-brief', requireAuth, async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, full_name, role, is_active FROM users ORDER BY full_name COLLATE NOCASE ASC'
  ).all<{ id: string; full_name: string; role: string; is_active: number }>();
  return c.json({ users: results });
});

usersRoutes.use('*', requireAuth, requireRole('admin'));

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Tên đăng nhập tối thiểu 3 ký tự')
    .max(40)
    .regex(/^[a-z0-9._-]+$/, 'Tên đăng nhập chỉ gồm chữ không dấu, số, ., _, -'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(100),
  full_name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(100),
  phone: z.string().trim().max(30).optional().default(''),
  role: z.enum(['admin', 'warehouse', 'cashier']),
});

const updateUserSchema = z.object({
  full_name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(100),
  phone: z.string().trim().max(30).optional().default(''),
  role: z.enum(['admin', 'warehouse', 'cashier']),
  is_active: z.union([z.number().int().min(0).max(1), z.boolean()]),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(100).optional().or(z.literal('')),
});

usersRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, username, full_name, phone, role, is_active, created_at, updated_at
     FROM users
     ORDER BY created_at ASC`
  ).all<AuthUser>();

  return c.json({ users: results });
});

usersRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Thông tin nhân viên không hợp lệ.',
        details: parsed.error.flatten().fieldErrors,
      },
      400
    );
  }

  const data = parsed.data;
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE username = ?')
    .bind(data.username)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: 'Tên đăng nhập này đã tồn tại.' }, 409);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(data.password);

  await c.env.DB.prepare(
    `INSERT INTO users (id, username, password_hash, full_name, phone, role, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  )
    .bind(id, data.username, passwordHash, data.full_name, data.phone, data.role, now, now)
    .run();

  const user: AuthUser = {
    id,
    username: data.username,
    full_name: data.full_name,
    phone: data.phone,
    role: data.role,
    is_active: 1,
    created_at: now,
    updated_at: now,
  };

  return c.json({ user, message: 'Đã thêm nhân viên mới.' }, 201);
});

usersRoutes.put('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Thông tin cập nhật không hợp lệ.',
        details: parsed.error.flatten().fieldErrors,
      },
      400
    );
  }

  const target = await c.env.DB.prepare(
    'SELECT id, username, full_name, phone, role, is_active, created_at, updated_at FROM users WHERE id = ?'
  )
    .bind(id)
    .first<AuthUser>();
  if (!target) {
    return c.json({ error: 'Không tìm thấy nhân viên.' }, 404);
  }

  const data = parsed.data;
  const nextActive = typeof data.is_active === 'boolean' ? (data.is_active ? 1 : 0) : data.is_active;

  // Prevent locking or demoting the last active admin
  if (target.role === 'admin' && target.is_active === 1 && (data.role !== 'admin' || nextActive === 0)) {
    const activeAdmins = await c.env.DB.prepare(
      "SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND is_active = 1"
    ).first<{ count: number }>();
    if ((activeAdmins?.count ?? 0) <= 1) {
      return c.json(
        { error: 'Không thể khóa hoặc hạ quyền Chủ cửa hàng đang hoạt động cuối cùng.' },
        400
      );
    }
  }

  const now = new Date().toISOString();
  if (data.password && data.password.length >= 6) {
    const passwordHash = await hashPassword(data.password);
    await c.env.DB.prepare(
      `UPDATE users
       SET full_name = ?, phone = ?, role = ?, is_active = ?, password_hash = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(data.full_name, data.phone, data.role, nextActive, passwordHash, now, id)
      .run();
  } else {
    await c.env.DB.prepare(
      `UPDATE users
       SET full_name = ?, phone = ?, role = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(data.full_name, data.phone, data.role, nextActive, now, id)
      .run();
  }

  // If user is deactivated, revoke all their sessions immediately
  if (nextActive === 0) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  }

  const updated = await c.env.DB.prepare(
    'SELECT id, username, full_name, phone, role, is_active, created_at, updated_at FROM users WHERE id = ?'
  )
    .bind(id)
    .first<AuthUser>();

  return c.json({ user: updated, message: 'Đã cập nhật thông tin nhân viên.' });
});

export default usersRoutes;
