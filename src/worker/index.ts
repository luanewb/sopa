import { Hono } from 'hono';
import { APP_VERSION } from '../shared/version';
import type { AppEnv } from './middleware/auth';
import authRoutes from './routes/auth';
import settingsRoutes from './routes/settings';
import usersRoutes from './routes/users';
import categoriesRoutes from './routes/categories';
import productsRoutes from './routes/products';
import customersRoutes from './routes/customers';
import suppliersRoutes from './routes/suppliers';
import dashboardRoutes from './routes/dashboard';
import shiftsRoutes from './routes/shifts';
import ordersRoutes from './routes/orders';
import inventoryRoutes from './routes/inventory';
import promotionsRoutes from './routes/promotions';
import cashbookRoutes from './routes/cashbook';
import reportsRoutes from './routes/reports';
import posSyncRoutes from './routes/posSync';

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
  const msg = (err.message ?? '').toLowerCase();
  if (
    msg.includes('free tier') ||
    msg.includes('daily row read limit') ||
    msg.includes('daily row write limit') ||
    msg.includes('code: 7500')
  ) {
    return c.json(
      {
        error:
          'Cơ sở dữ liệu Cloudflare D1 đã hết hạn mức miễn phí trong ngày (tự mở lại lúc 07:00 sáng giờ VN, hoặc cần nâng cấp gói Cloudflare Workers Paid).',
      },
      503
    );
  }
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
app.route('/api/categories', categoriesRoutes);
app.route('/api/products', productsRoutes);
app.route('/api/customers', customersRoutes);
app.route('/api/suppliers', suppliersRoutes);
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/shifts', shiftsRoutes);
app.route('/api/orders', ordersRoutes);
app.route('/api/inventory', inventoryRoutes);
app.route('/api/promotions', promotionsRoutes);
app.route('/api/cashbook', cashbookRoutes);
app.route('/api/reports', reportsRoutes);
app.route('/api/pos', posSyncRoutes);

app.all('/api/*', (c) => {
  return c.json({ error: 'API không tồn tại.' }, 404);
});

export default app;
