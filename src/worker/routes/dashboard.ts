import { Hono } from 'hono';
import type { DashboardSummary } from '../../shared/types';
import { getVietnamDateKey, getVietnamDayRangeUtc } from '../lib/dates';
import { requireAuth, type AppEnv } from '../middleware/auth';

const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/summary', requireAuth, async (c) => {
  const user = c.get('user');
  const todayVn = getVietnamDateKey();
  const { startIso, endIso } = getVietnamDayRangeUtc(todayVn);

  const monthFrom = `${todayVn.slice(0, 7)}-01`;
  const monthStartIso = getVietnamDayRangeUtc(monthFrom).startIso;

  const plus30Date = new Date(Date.now() + 7 * 3600 * 1000 + 30 * 86400 * 1000);
  const plus30Key = `${plus30Date.getUTCFullYear()}-${String(plus30Date.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}-${String(plus30Date.getUTCDate()).padStart(2, '0')}`;

  const sevenDaysAgoDate = new Date(Date.now() + 7 * 3600 * 1000 - 6 * 86400 * 1000);
  const sevenStartKey = `${sevenDaysAgoDate.getUTCFullYear()}-${String(
    sevenDaysAgoDate.getUTCMonth() + 1
  ).padStart(2, '0')}-${String(sevenDaysAgoDate.getUTCDate()).padStart(2, '0')}`;
  const sevenStartIso = getVietnamDayRangeUtc(sevenStartKey).startIso;

  const [
    prodRow,
    lowStockRow,
    expiringRow,
    catRow,
    custRow,
    supRow,
    salesRow,
    monthSalesRow,
    dailyRows,
    topRows,
  ] = await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) as c FROM products WHERE is_active = 1').first<{ c: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as c FROM products p
       WHERE p.is_active = 1
         AND COALESCE((SELECT SUM(b.quantity) FROM inventory_batches b WHERE b.product_id = p.id), 0) <= p.min_stock`
    ).first<{ c: number }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as c FROM inventory_batches
       WHERE quantity > 0 AND expiry_date IS NOT NULL AND SUBSTR(expiry_date, 1, 10) <= ?`
    )
      .bind(plus30Key)
      .first<{ c: number }>(),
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
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as month_sales
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(monthStartIso, endIso)
      .first<{ month_sales: number | null }>(),
    c.env.DB.prepare(
      `SELECT
         strftime('%Y-%m-%d', datetime(created_at, '+7 hours')) as date,
         COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_amount ELSE -total_amount END), 0) as sales,
         SUM(CASE WHEN order_type = 'sale' THEN 1 ELSE 0 END) as orders
       FROM orders
       WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
       GROUP BY date`
    )
      .bind(sevenStartIso, endIso)
      .all<{ date: string; sales: number; orders: number }>(),
    c.env.DB.prepare(
      `SELECT p.name as product_name,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.base_quantity ELSE -oi.base_quantity END) as qty_sold,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE -oi.line_total END) as revenue
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       INNER JOIN products p ON p.id = oi.product_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
       GROUP BY oi.product_id
       ORDER BY revenue DESC
       LIMIT 5`
    )
      .bind(monthStartIso, endIso)
      .all<{ product_name: string; qty_sold: number; revenue: number }>(),
  ]);

  // Fill all 7 days sequentially so the chart always has 7 bars
  const dailyMap = new Map(dailyRows.results.map((r) => [r.date, r]));
  const last7Days: DashboardSummary['last_7_days'] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() + 7 * 3600 * 1000 - i * 86400 * 1000);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
    const label = `${String(d.getUTCDate()).padStart(2, '0')}/${String(
      d.getUTCMonth() + 1
    ).padStart(2, '0')}`;
    const hit = dailyMap.get(key);
    last7Days.push({
      date: key,
      label,
      sales: Math.round(hit?.sales ?? 0),
      orders: hit?.orders ?? 0,
    });
  }

  let monthNetProfit: number | undefined;
  if (user.role === 'admin') {
    const [cogsRow, expRow, dispRow] = await Promise.all([
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(
           CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price
                ELSE -oi.quantity * oi.cost_price END
         ), 0) as cogs
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'`
      )
        .bind(monthStartIso, endIso)
        .first<{ cogs: number }>(),
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(amount), 0) as exp
         FROM cashbook_transactions
         WHERE tx_type = 'expense'
           AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang')
           AND tx_date >= ? AND tx_date <= ?`
      )
        .bind(monthFrom, todayVn)
        .first<{ exp: number }>(),
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(ABS(quantity_change) * unit_cost), 0) as loss
         FROM stock_movements
         WHERE movement_type = 'disposal' AND created_at >= ? AND created_at < ?`
      )
        .bind(monthStartIso, endIso)
        .first<{ loss: number }>(),
    ]);
    monthNetProfit =
      Math.round(monthSalesRow?.month_sales ?? 0) -
      Math.round(cogsRow?.cogs ?? 0) -
      Math.round(expRow?.exp ?? 0) -
      Math.round(dispRow?.loss ?? 0);
  }

  const summary: DashboardSummary = {
    total_products: prodRow?.c ?? 0,
    low_stock_products: lowStockRow?.c ?? 0,
    expiring_batches_count: expiringRow?.c ?? 0,
    total_categories: catRow?.c ?? 0,
    total_customers: custRow?.c ?? 0,
    total_suppliers: supRow?.c ?? 0,
    today_sales: salesRow?.today_sales ?? 0,
    today_orders: salesRow?.today_orders ?? 0,
    month_sales: monthSalesRow?.month_sales ?? 0,
    ...(monthNetProfit !== undefined ? { month_net_profit: monthNetProfit } : {}),
    last_7_days: last7Days,
    top_products_month: topRows.results,
  };

  return c.json(summary);
});

export default dashboardRoutes;
