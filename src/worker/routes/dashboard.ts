import { Hono } from 'hono';
import type { DashboardSummary, SalesConfig } from '../../shared/types';
import { getVietnamDateKey, getVietnamDayRangeUtc } from '../lib/dates';
import { requireAuth, type AppEnv } from '../middleware/auth';

const dashboardRoutes = new Hono<AppEnv>();

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function getMondayOfWeek(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  return shiftDateKey(dateKey, diffToMon);
}

function getLastDayOfMonth(year: number, month1Based: number): string {
  const dt = new Date(Date.UTC(year, month1Based, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function resolvePeriodRange(
  period: string,
  todayVn: string
): {
  key: 'this_week' | 'last_week' | 'this_month' | 'last_month';
  from: string;
  to: string;
} {
  const thisMon = getMondayOfWeek(todayVn);
  if (period === 'last_week') {
    const prevMon = shiftDateKey(thisMon, -7);
    return { key: 'last_week', from: prevMon, to: shiftDateKey(prevMon, 6) };
  }
  if (period === 'this_month') {
    return { key: 'this_month', from: `${todayVn.slice(0, 7)}-01`, to: todayVn };
  }
  if (period === 'last_month') {
    const y = Number(todayVn.slice(0, 4));
    const m = Number(todayVn.slice(5, 7));
    const prevY = m === 1 ? y - 1 : y;
    const prevM = m === 1 ? 12 : m - 1;
    const from = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
    return { key: 'last_month', from, to: getLastDayOfMonth(prevY, prevM) };
  }
  return { key: 'this_week', from: thisMon, to: shiftDateKey(thisMon, 6) };
}

dashboardRoutes.get('/summary', requireAuth, async (c) => {
  const user = c.get('user');
  const todayVn = getVietnamDateKey();
  const { startIso, endIso } = getVietnamDayRangeUtc(todayVn);
  const periodInfo = resolvePeriodRange(c.req.query('period') ?? 'this_week', todayVn);
  const periodStartIso = getVietnamDayRangeUtc(periodInfo.from).startIso;
  const periodEndIso = getVietnamDayRangeUtc(periodInfo.to).endIso;

  const monthFrom = `${todayVn.slice(0, 7)}-01`;
  const monthStartIso = getVietnamDayRangeUtc(monthFrom).startIso;

  const thisMon = getMondayOfWeek(todayVn);
  const lastMon = shiftDateKey(thisMon, -7);
  const lastMonStartIso = getVietnamDayRangeUtc(lastMon).startIso;
  const thisSunEndIso = getVietnamDayRangeUtc(shiftDateKey(thisMon, 6)).endIso;

  const plus30Key = shiftDateKey(todayVn, 30);
  const sevenStartKey = shiftDateKey(todayVn, -6);
  const sevenStartIso = getVietnamDayRangeUtc(sevenStartKey).startIso;

  // Read slow_moving_days from sales_config_json
  let slowMovingDays = 60;
  try {
    const cfgRow = await c.env.DB.prepare(
      'SELECT sales_config_json FROM store_settings WHERE id = 1'
    ).first<{ sales_config_json?: string }>();
    if (cfgRow?.sales_config_json) {
      const cfg = JSON.parse(cfgRow.sales_config_json) as Partial<SalesConfig>;
      if (typeof cfg.slow_moving_days === 'number' && cfg.slow_moving_days > 0) {
        slowMovingDays = cfg.slow_moving_days;
      }
    }
  } catch {
    // ignore malformed json
  }
  const slowCutoffIso = getVietnamDayRangeUtc(shiftDateKey(todayVn, -slowMovingDays)).startIso;

  const [
    statsRow,
    warehouseStatsRow,
    productQualityRow,
    expiringRow,
    catRow,
    custRow,
    supRow,
    todaySalesRow,
    todayItemsRow,
    periodSalesRow,
    monthSalesRow,
    weeklyRows,
    dailyRows,
    topRows,
  ] = await Promise.all([
    c.env.DB.prepare(
      'SELECT active_products_count, low_stock_products_count FROM store_stats WHERE id = 1'
    ).first<{ active_products_count: number; low_stock_products_count: number }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END) as out_of_stock_count,
         SUM(CASE WHEN stock_qty > 0 AND stock_qty <= min_stock THEN 1 ELSE 0 END) as low_stock_only_count,
         SUM(CASE WHEN max_stock > 0 AND stock_qty > max_stock THEN 1 ELSE 0 END) as over_stock_count,
         SUM(CASE WHEN stock_qty > 0 AND (last_sold_at IS NULL OR last_sold_at < ?) AND created_at < ? THEN 1 ELSE 0 END) as slow_moving_count
       FROM products
       WHERE is_active = 1`
    )
      .bind(slowCutoffIso, slowCutoffIso)
      .first<{
        out_of_stock_count: number | null;
        low_stock_only_count: number | null;
        over_stock_count: number | null;
        slow_moving_count: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN p.cost_price <= 0 THEN 1 ELSE 0 END) as no_cost_count,
         SUM(CASE WHEN p.category_id IS NULL THEN 1 ELSE 0 END) as uncategorized_count,
         SUM(CASE WHEN COALESCE((SELECT MAX(pu.sell_price) FROM product_units pu WHERE pu.product_id = p.id), 0) <= 0 THEN 1 ELSE 0 END) as no_sell_count
       FROM products p
       WHERE p.is_active = 1`
    ).first<{
      no_cost_count: number | null;
      uncategorized_count: number | null;
      no_sell_count: number | null;
    }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) as c FROM inventory_batches
       WHERE quantity > 0 AND expiry_date IS NOT NULL AND expiry_date <= ?`
    )
      .bind(`${plus30Key}T23:59:59`)
      .first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM categories').first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM customers').first<{ c: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) as c FROM suppliers').first<{ c: number }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' AND workflow_status NOT IN ('draft','cancelled') THEN 1 ELSE 0 END) as today_orders,
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' AND workflow_status = 'completed' THEN total_amount ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as today_sales,
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as today_returns,
         SUM(CASE WHEN order_channel = 'online' AND workflow_status IN ('ordered','confirmed','shipping') THEN 1 ELSE 0 END) as online_total,
         SUM(CASE WHEN order_channel = 'online' AND workflow_status = 'confirmed' THEN 1 ELSE 0 END) as online_confirmed,
         SUM(CASE WHEN order_channel = 'online' AND workflow_status = 'shipping' THEN 1 ELSE 0 END) as online_shipping
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(startIso, endIso)
      .first<{
        today_orders: number | null;
        today_sales: number | null;
        today_returns: number | null;
        online_total: number | null;
        online_confirmed: number | null;
        online_shipping: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(oi.quantity), 0) as items_sold
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at < ?
         AND o.order_type = 'sale' AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
    )
      .bind(startIso, endIso)
      .first<{ items_sold: number | null }>(),
    c.env.DB.prepare(
      `SELECT
         SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' AND workflow_status = 'completed' THEN 1 ELSE 0 END) as period_orders,
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' AND workflow_status = 'completed' THEN total_amount ELSE 0 END), 0) as period_gross,
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as period_returns
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(periodStartIso, periodEndIso)
      .first<{ period_orders: number | null; period_gross: number | null; period_returns: number | null }>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' AND workflow_status = 'completed' THEN total_amount ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as month_sales
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(monthStartIso, endIso)
      .first<{ month_sales: number | null }>(),
    c.env.DB.prepare(
      `SELECT
         strftime('%Y-%m-%d', datetime(created_at, '+7 hours')) as date,
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND workflow_status = 'completed' THEN total_amount WHEN order_type = 'return' THEN -total_amount ELSE 0 END), 0) as sales
       FROM orders
       WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
       GROUP BY date`
    )
      .bind(lastMonStartIso, thisSunEndIso)
      .all<{ date: string; sales: number }>(),
    c.env.DB.prepare(
      `SELECT
         strftime('%Y-%m-%d', datetime(created_at, '+7 hours')) as date,
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND workflow_status = 'completed' THEN total_amount WHEN order_type = 'return' THEN -total_amount ELSE 0 END), 0) as sales,
         SUM(CASE WHEN order_type = 'sale' AND workflow_status = 'completed' THEN 1 ELSE 0 END) as orders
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
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'
       GROUP BY oi.product_id
       ORDER BY revenue DESC
       LIMIT 5`
    )
      .bind(monthStartIso, endIso)
      .all<{ product_name: string; qty_sold: number; revenue: number }>(),
  ]);

  const weeklyMap = new Map(weeklyRows.results.map((r) => [r.date, Math.round(r.sales)]));
  const dayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const weeklyComparison = dayLabels.map((label, idx) => ({
    day_label: label,
    this_week: weeklyMap.get(shiftDateKey(thisMon, idx)) ?? 0,
    last_week: weeklyMap.get(shiftDateKey(lastMon, idx)) ?? 0,
  }));

  const dailyMap = new Map(dailyRows.results.map((r) => [r.date, r]));
  const last7Days: DashboardSummary['last_7_days'] = [];
  for (let i = 6; i >= 0; i--) {
    const key = shiftDateKey(todayVn, -i);
    const label = `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    const hit = dailyMap.get(key);
    last7Days.push({
      date: key,
      label,
      sales: Math.round(hit?.sales ?? 0),
      orders: hit?.orders ?? 0,
    });
  }

  const periodGross = Math.round(periodSalesRow?.period_gross ?? 0);
  const periodReturns = Math.round(periodSalesRow?.period_returns ?? 0);
  const periodSales = periodGross - periodReturns;
  const periodOrders = periodSalesRow?.period_orders ?? 0;
  const periodAvgOrder = periodOrders > 0 ? Math.round(periodSales / periodOrders) : 0;

  let monthNetProfit: number | undefined;
  let periodGrossProfit: number | undefined;
  if (user.role === 'admin') {
    const [cogsRow, periodCogsRow, expRow, dispRow] = await Promise.all([
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(
           CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price
                ELSE -oi.quantity * oi.cost_price END
         ), 0) as cogs
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
      )
        .bind(monthStartIso, endIso)
        .first<{ cogs: number }>(),
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(
           CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price
                ELSE -oi.quantity * oi.cost_price END
         ), 0) as cogs
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
      )
        .bind(periodStartIso, periodEndIso)
        .first<{ cogs: number }>(),
      c.env.DB.prepare(
        `SELECT COALESCE(SUM(amount), 0) as exp
         FROM cashbook_transactions
         WHERE tx_type = 'expense'
           AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang', 'rut_von')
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
    periodGrossProfit = periodSales - Math.round(periodCogsRow?.cogs ?? 0);
    monthNetProfit =
      Math.round(monthSalesRow?.month_sales ?? 0) -
      Math.round(cogsRow?.cogs ?? 0) -
      Math.round(expRow?.exp ?? 0) -
      Math.round(dispRow?.loss ?? 0);
  }

  const summary: DashboardSummary = {
    total_products: statsRow?.active_products_count ?? 0,
    low_stock_products: warehouseStatsRow?.low_stock_only_count ?? 0,
    out_of_stock_count: warehouseStatsRow?.out_of_stock_count ?? 0,
    over_stock_count: warehouseStatsRow?.over_stock_count ?? 0,
    slow_moving_count: warehouseStatsRow?.slow_moving_count ?? 0,
    no_sell_price_count: productQualityRow?.no_sell_count ?? 0,
    no_cost_price_count: productQualityRow?.no_cost_count ?? 0,
    uncategorized_count: productQualityRow?.uncategorized_count ?? 0,
    expiring_batches_count: expiringRow?.c ?? 0,
    total_categories: catRow?.c ?? 0,
    total_customers: custRow?.c ?? 0,
    total_suppliers: supRow?.c ?? 0,
    today_sales: Math.round(todaySalesRow?.today_sales ?? 0),
    today_orders: todaySalesRow?.today_orders ?? 0,
    today_items_sold: Math.round(todayItemsRow?.items_sold ?? 0),
    today_returns: Math.round(todaySalesRow?.today_returns ?? 0),
    today_online_orders: todaySalesRow?.online_total ?? 0,
    today_online_confirmed: todaySalesRow?.online_confirmed ?? 0,
    today_online_shipping: todaySalesRow?.online_shipping ?? 0,
    period: periodInfo.key,
    period_sales: periodSales,
    ...(periodGrossProfit !== undefined ? { period_gross_profit: periodGrossProfit } : {}),
    period_orders: periodOrders,
    period_avg_order: periodAvgOrder,
    period_returns: periodReturns,
    weekly_comparison: weeklyComparison,
    month_sales: Math.round(monthSalesRow?.month_sales ?? 0),
    ...(monthNetProfit !== undefined ? { month_net_profit: monthNetProfit } : {}),
    last_7_days: last7Days,
    top_products_month: topRows.results,
  };

  return c.json(summary);
});

export default dashboardRoutes;
