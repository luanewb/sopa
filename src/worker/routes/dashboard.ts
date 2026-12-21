import { Hono } from 'hono';
import type { DashboardSummary } from '../../shared/types';
import { requireAuth, type AppEnv } from '../middleware/auth';

const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/summary', requireAuth, async (c) => {
  const [prodRow, lowStockRow, catRow, custRow, supRow] = await Promise.all([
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
  ]);

  const summary: DashboardSummary = {
    total_products: prodRow?.c ?? 0,
    low_stock_products: lowStockRow?.c ?? 0,
    total_categories: catRow?.c ?? 0,
    total_customers: custRow?.c ?? 0,
    total_suppliers: supRow?.c ?? 0,
    today_sales: 0,
    today_orders: 0,
  };

  return c.json(summary);
});

export default dashboardRoutes;
