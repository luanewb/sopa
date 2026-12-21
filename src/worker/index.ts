import { Hono } from 'hono';
import { APP_VERSION } from '../shared/version';
import type { AppEnv } from './middleware/auth';
import authRoutes from './routes/auth';
import settingsRoutes from './routes/settings';
import usersRoutes from './routes/users';

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      level: 'error',
      message: err.message,
      path: c.req.path,
      method: c.req.method,
      timestamp: new Date().toISOString(),
    })
  );
  return c.json({ error: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại.' }, 500);
});

app.get('/api/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first();
    return c.json({
      ok: true,
      version: APP_VERSION,
      db: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'health_check_failed',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return c.json({ ok: false, version: APP_VERSION, db: 'error' }, 500);
  }
});

app.route('/api/auth', authRoutes);
app.route('/api/settings', settingsRoutes);
app.route('/api/users', usersRoutes);

app.all('/api/*', (c) => {
  return c.json({ error: 'API không tồn tại.' }, 404);
});

export default app;
