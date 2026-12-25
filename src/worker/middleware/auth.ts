import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AuthUser, UserRole } from '../../shared/types';
import { generateSessionToken, sha256Hex } from '../lib/crypto';

export const SESSION_COOKIE_NAME = 'sopa_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: AuthUser;
    sessionTokenHash: string;
  };
};

function isHttpsRequest(c: Context<AppEnv>): boolean {
  const forwarded = c.req.header('x-forwarded-proto');
  if (forwarded) {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  return new URL(c.req.url).protocol === 'https:';
}

export async function createSession(
  c: Context<AppEnv>,
  userId: string
): Promise<string> {
  const rawToken = generateSessionToken();
  const tokenHash = await sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();

  await c.env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(tokenHash, userId, expiresAt, now.toISOString())
    .run();

  const isHttps = isHttpsRequest(c);
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isHttps,
  });

  return tokenHash;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    const tokenHash = await sha256Hex(rawToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  const isHttps = isHttpsRequest(c);
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: isHttps,
  });
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) {
    return c.json({ error: 'Vui lòng đăng nhập để tiếp tục.' }, 401);
  }

  const tokenHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();

  const row = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.full_name, u.phone, u.role, u.is_active, u.created_at, u.updated_at, s.expires_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`
  )
    .bind(tokenHash, nowIso)
    .first<AuthUser & { expires_at: string }>();

  if (!row) {
    return c.json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401);
  }

  c.set('user', {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    phone: row.phone,
    role: row.role,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
  c.set('sessionTokenHash', tokenHash);

  await next();
};

export function requireRole(...roles: UserRole[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user || !roles.includes(user.role)) {
      return c.json({ error: 'Bạn không có quyền thực hiện thao tác này.' }, 403);
    }
    await next();
  };
}
