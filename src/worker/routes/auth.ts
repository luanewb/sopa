import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthUser, StoreSettings } from '../../shared/types';
import { hashPassword, verifyPassword } from '../lib/crypto';
import { sanitizeEinvoiceConfigForClient } from '../lib/einvoice';
import {
  createSession,
  destroySession,
  requireAuth,
  type AppEnv,
} from '../middleware/auth';

const authRoutes = new Hono<AppEnv>();

const setupSchema = z.object({
  store_name: z.string().trim().min(2, 'Tên cửa hàng tối thiểu 2 ký tự').max(120),
  phone: z.string().trim().max(30).optional().default(''),
  address: z.string().trim().max(255).optional().default(''),
  tax_code: z.string().trim().max(30).optional().default(''),
  full_name: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Tên đăng nhập tối thiểu 3 ký tự')
    .max(40)
    .regex(/^[a-z0-9._-]+$/, 'Tên đăng nhập chỉ gồm chữ không dấu, số, ., _, -'),
  password: z.string().min(6, 'Mật khẩu tối thiểu 6 ký tự').max(100),
});

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Vui lòng nhập tên đăng nhập'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại'),
  new_password: z.string().min(6, 'Mật khẩu mới tối thiểu 6 ký tự').max(100),
});

async function getStoreForRole(db: D1Database, role: string): Promise<StoreSettings | null> {
  const row = await db.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  if (!row) return null;
  if (role !== 'admin') {
    const { einvoice_config_json: _hidden, ...safe } = row;
    return safe;
  }
  return {
    ...row,
    einvoice_config_json: sanitizeEinvoiceConfigForClient(row.einvoice_config_json),
  };
}

authRoutes.get('/status', async (c) => {
  const row = await c.env.DB.prepare('SELECT COUNT(*) as count FROM users').first<{
    count: number;
  }>();
  return c.json({ initialized: (row?.count ?? 0) > 0 });
});

authRoutes.post('/setup', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.',
        details: parsed.error.flatten().fieldErrors,
      },
      400
    );
  }

  const countRow = await c.env.DB.prepare('SELECT COUNT(*) as count FROM users').first<{
    count: number;
  }>();
  if ((countRow?.count ?? 0) > 0) {
    return c.json({ error: 'Hệ thống đã được khởi tạo trước đó. Vui lòng đăng nhập.' }, 409);
  }

  const data = parsed.data;
  const now = new Date().toISOString();
  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(data.password);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO users (id, username, password_hash, full_name, phone, role, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'admin', 1, ?, ?)`
    ).bind(userId, data.username, passwordHash, data.full_name, data.phone, now, now),
    c.env.DB.prepare(
      `UPDATE store_settings
       SET store_name = ?, phone = ?, address = ?, tax_code = ?, updated_at = ?
       WHERE id = 1`
    ).bind(data.store_name, data.phone, data.address, data.tax_code, now),
  ]);

  await createSession(c, userId);

  const user: AuthUser = {
    id: userId,
    username: data.username,
    full_name: data.full_name,
    phone: data.phone,
    role: 'admin',
    is_active: 1,
    created_at: now,
    updated_at: now,
  };
  const store = await getStoreForRole(c.env.DB, 'admin');

  return c.json({ user, store }, 201);
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Dữ liệu đăng nhập không hợp lệ.' },
      400
    );
  }

  const { username, password } = parsed.data;
  const row = await c.env.DB.prepare(
    `SELECT id, username, password_hash, full_name, phone, role, is_active, created_at, updated_at
     FROM users
     WHERE username = ?`
  )
    .bind(username)
    .first<AuthUser & { password_hash: string }>();

  if (!row) {
    return c.json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' }, 401);
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) {
    return c.json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' }, 401);
  }

  if (row.is_active !== 1) {
    return c.json({ error: 'Tài khoản này đã bị khóa. Vui lòng liên hệ chủ cửa hàng.' }, 403);
  }

  await createSession(c, row.id);

  const { password_hash: _pw, ...user } = row;
  const store = await getStoreForRole(c.env.DB, user.role);

  return c.json({ user, store });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  const store = await getStoreForRole(c.env.DB, user.role);
  return c.json({ user, store });
});

authRoutes.put('/password', requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? 'Dữ liệu mật khẩu không hợp lệ.' },
      400
    );
  }

  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ password_hash: string }>();

  if (!row) {
    return c.json({ error: 'Không tìm thấy tài khoản.' }, 404);
  }

  const valid = await verifyPassword(parsed.data.current_password, row.password_hash);
  if (!valid) {
    return c.json({ error: 'Mật khẩu hiện tại không chính xác.' }, 400);
  }

  const newHash = await hashPassword(parsed.data.new_password);
  const now = new Date().toISOString();
  await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .bind(newHash, now, user.id)
    .run();

  return c.json({ ok: true, message: 'Đổi mật khẩu thành công.' });
});

export default authRoutes;
