import { Hono } from 'hono';
import type { DashboardSummary } from '../../shared/types';
import { getVietnamDateKey, getVietnamDayRangeUtc } from '../lib/dates';
import { requireAuth, type AppEnv } from '../middleware/auth';

const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/summary', requireAuth, async (c) => {
  const { startIso, endIso } = getVietnamDayRangeUtc(getVietnamDateKey());

  const [prodRow, lowStockRow, catRow, custRow, supRow, salesRow] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) as c FROM products WHERE is_active = 1').first<{
      c: number;
    }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as c FROM products p
       WHERE p.is_active = 1
         AND COALESCE((SELECT SUM(b.quantity) FROM inventory_batches b WHERE b.product_id = p.id), 0) <= p.min_stock`
    ).first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM categories').first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM customers').first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM suppliers').first<{ c: number }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' THEN 1 ELSE 0 END) as today_orders,
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as today_sales
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(startIso, endIso)
      .first<{ today_orders: number | null; today_sales: number | null }>(),
  ]);

  const summary: DashboardSummary = {
    total_products: prodRow?.c ?? 0,
    low_stock_products: lowStockRow?.c ?? 0,
    total_categories: catRow?.c ?? 0,
    total_customers: custRow?.c ?? 0,
    total_suppliers: supRow?.c ?? 0,
    today_sales: salesRow?.today_sales ?? 0,
    today_orders: salesRow?.today_orders ?? 0,
  };

  return c.json(summary);
});

export default dashboardRoutes;
