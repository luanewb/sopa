import { Hono } from 'hono';
import type { PnlReport, Tt88Report, VatRateRow, VatReport } from '../../shared/types';
import { getVietnamDateKey, getVietnamDayRangeUtc } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const reportsRoutes = new Hono<AppEnv>();

reportsRoutes.use('*', requireAuth, requireRole('admin'));

function resolveRange(fromQ?: string, toQ?: string): {
  from: string;
  to: string;
  startIso: string;
  endIso: string;
} {
  const today = getVietnamDateKey();
  const from = fromQ && /^\d{4}-\d{2}-\d{2}$/.test(fromQ) ? fromQ : `${today.slice(0, 7)}-01`;
  const to = toQ && /^\d{4}-\d{2}-\d{2}$/.test(toQ) ? toQ : today;
  return {
    from,
    to,
    startIso: getVietnamDayRangeUtc(from).startIso,
    endIso: getVietnamDayRangeUtc(to).endIso,
  };
}

reportsRoutes.get('/pnl', async (c) => {
  const { from, to, startIso, endIso } = resolveRange(c.req.query('from'), c.req.query('to'));

  const [revRow, cogsRow, expRows, dispRow, dailyRows, topRows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as gross_revenue,
         COALESCE(SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN total_amount ELSE 0 END), 0) as returns_total,
         SUM(CASE WHEN order_type = 'sale' AND status != 'cancelled' THEN 1 ELSE 0 END) as order_count,
         SUM(CASE WHEN order_type = 'return' AND status != 'cancelled' THEN 1 ELSE 0 END) as return_count
       FROM orders
       WHERE created_at >= ? AND created_at < ?`
    )
      .bind(startIso, endIso)
      .first<{
        gross_revenue: number;
        returns_total: number;
        order_count: number | null;
        return_count: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(
         CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price
              ELSE -oi.quantity * oi.cost_price END
       ), 0) as cogs
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'`
    )
      .bind(startIso, endIso)
      .first<{ cogs: number }>(),
    c.env.DB.prepare(
      `SELECT category, COALESCE(SUM(amount), 0) as amount
       FROM cashbook_transactions
       WHERE tx_type = 'expense'
         AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang')
         AND tx_date >= ? AND tx_date <= ?
       GROUP BY category
       ORDER BY amount DESC`
    )
      .bind(from, to)
      .all<{ category: string; amount: number }>(),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(ABS(quantity_change) * unit_cost), 0) as disposal_loss
       FROM stock_movements
       WHERE movement_type = 'disposal' AND created_at >= ? AND created_at < ?`
    )
      .bind(startIso, endIso)
      .first<{ disposal_loss: number }>(),
    c.env.DB.prepare(
      `SELECT
         strftime('%Y-%m-%d', datetime(created_at, '+7 hours')) as date,
         COALESCE(SUM(CASE WHEN order_type = 'sale' THEN total_amount ELSE -total_amount END), 0) as revenue,
         SUM(CASE WHEN order_type = 'sale' THEN 1 ELSE 0 END) as orders
       FROM orders
       WHERE created_at >= ? AND created_at < ? AND status != 'cancelled'
       GROUP BY date
       ORDER BY date ASC`
    )
      .bind(startIso, endIso)
      .all<{ date: string; revenue: number; orders: number }>(),
    c.env.DB.prepare(
      `SELECT p.name as product_name, p.sku as product_sku,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.base_quantity ELSE -oi.base_quantity END) as qty_sold,
              SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE -oi.line_total END) as revenue
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       INNER JOIN products p ON p.id = oi.product_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
       GROUP BY oi.product_id
       ORDER BY revenue DESC
       LIMIT 10`
    )
      .bind(startIso, endIso)
      .all<{ product_name: string; product_sku: string; qty_sold: number; revenue: number }>(),
  ]);

  const grossRevenue = Math.round(revRow?.gross_revenue ?? 0);
  const returnsTotal = Math.round(revRow?.returns_total ?? 0);
  const netRevenue = grossRevenue - returnsTotal;
  const cogs = Math.round(cogsRow?.cogs ?? 0);
  const grossProfit = netRevenue - cogs;
  const operatingExpenses = expRows.results.reduce((s, r) => s + Math.round(r.amount), 0);
  const disposalLoss = Math.round(dispRow?.disposal_loss ?? 0);
  const netProfit = grossProfit - operatingExpenses - disposalLoss;

  const report: PnlReport = {
    from,
    to,
    gross_revenue: grossRevenue,
    returns_total: returnsTotal,
    net_revenue: netRevenue,
    cogs,
    gross_profit: grossProfit,
    operating_expenses: operatingExpenses,
    disposal_loss: disposalLoss,
    net_profit: netProfit,
    order_count: revRow?.order_count ?? 0,
    return_count: revRow?.return_count ?? 0,
    expense_breakdown: expRows.results,
    daily: dailyRows.results,
    top_products: topRows.results,
  };

  return c.json(report);
});

reportsRoutes.get('/vat', async (c) => {
  const { from, to, startIso, endIso } = resolveRange(c.req.query('from'), c.req.query('to'));

  const [outRes, inRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT oi.vat_rate,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE -oi.line_total END), 0) as taxable_amount,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.vat_amount ELSE -oi.vat_amount END), 0) as vat_amount
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
       GROUP BY oi.vat_rate
       ORDER BY oi.vat_rate ASC`
    )
      .bind(startIso, endIso)
      .all<VatRateRow>(),
    c.env.DB.prepare(
      `SELECT poi.vat_rate,
              COALESCE(SUM(poi.line_total - poi.vat_amount), 0) as taxable_amount,
              COALESCE(SUM(poi.vat_amount), 0) as vat_amount
       FROM purchase_order_items poi
       INNER JOIN purchase_orders po ON po.id = poi.purchase_order_id
       WHERE po.created_at >= ? AND po.created_at < ? AND po.status = 'completed'
       GROUP BY poi.vat_rate
       ORDER BY poi.vat_rate ASC`
    )
      .bind(startIso, endIso)
      .all<VatRateRow>(),
  ]);

  const totalOut = outRes.results.reduce((s, r) => s + Math.round(r.vat_amount), 0);
  const totalIn = inRes.results.reduce((s, r) => s + Math.round(r.vat_amount), 0);

  const report: VatReport = {
    from,
    to,
    output_by_rate: outRes.results,
    input_by_rate: inRes.results,
    total_output_vat: totalOut,
    total_input_vat: totalIn,
    net_vat_payable: totalOut - totalIn,
  };

  return c.json(report);
});

reportsRoutes.get('/tt88', async (c) => {
  const { from, to, startIso, endIso } = resolveRange(c.req.query('from'), c.req.query('to'));

  // S1-HKD: Revenue ledger
  const { results: s1Rows } = await c.env.DB.prepare(
    `SELECT strftime('%Y-%m-%d', datetime(o.created_at, '+7 hours')) as tx_date,
            o.order_code,
            CASE WHEN o.order_type = 'sale' THEN 'Bán hàng siêu thị' ELSE 'Khách trả hàng' END as description,
            CASE WHEN o.order_type = 'sale' THEN o.total_amount ELSE -o.total_amount END as revenue,
            CASE WHEN o.order_type = 'sale' THEN o.vat_amount ELSE -o.vat_amount END as vat_amount,
            o.notes
     FROM orders o
     WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled'
     ORDER BY o.created_at ASC`
  )
    .bind(startIso, endIso)
    .all<Tt88Report['s1_revenue'][number]>();

  // S2-HKD: Inventory summary
  const { results: s2Raw } = await c.env.DB.prepare(
    `SELECT p.sku, p.name, p.base_unit as unit, p.cost_price as unit_cost,
            COALESCE((SELECT SUM(m.quantity_change) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at < ?), 0) as opening_qty,
            COALESCE((SELECT SUM(m.quantity_change) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at >= ? AND m.created_at < ? AND m.quantity_change > 0), 0) as in_qty,
            COALESCE((SELECT SUM(ABS(m.quantity_change)) FROM stock_movements m WHERE m.product_id = p.id AND m.created_at >= ? AND m.created_at < ? AND m.quantity_change < 0), 0) as out_qty
     FROM products p
     WHERE p.is_active = 1
     ORDER BY p.sku ASC`
  )
    .bind(startIso, startIso, endIso, startIso, endIso)
    .all<{
      sku: string;
      name: string;
      unit: string;
      unit_cost: number;
      opening_qty: number;
      in_qty: number;
      out_qty: number;
    }>();

  const s2Inventory: Tt88Report['s2_inventory'] = s2Raw.map((r) => {
    const closing = Number((r.opening_qty + r.in_qty - r.out_qty).toFixed(4));
    return {
      sku: r.sku,
      name: r.name,
      unit: r.unit,
      opening_qty: r.opening_qty,
      in_qty: r.in_qty,
      out_qty: r.out_qty,
      closing_qty: closing,
      unit_cost: r.unit_cost,
      closing_value: Math.round(closing * r.unit_cost),
    };
  });

  // S3-HKD: Operating expenses
  const { results: s3Rows } = await c.env.DB.prepare(
    `SELECT tx_date, tx_code, category, description, amount, payment_method
     FROM cashbook_transactions
     WHERE tx_type = 'expense'
       AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang')
       AND tx_date >= ? AND tx_date <= ?
     ORDER BY tx_date ASC, created_at ASC`
  )
    .bind(from, to)
    .all<Tt88Report['s3_expenses'][number]>();

  // S6-HKD: Cashbook (cash only) with opening balance and running balance
  const openingCashRow = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN tx_type = 'income' THEN amount ELSE -amount END), 0) as opening_cash
     FROM cashbook_transactions
     WHERE payment_method = 'cash' AND tx_date < ?`
  )
    .bind(from)
    .first<{ opening_cash: number }>();

  const openingCash = Math.round(openingCashRow?.opening_cash ?? 0);
  const { results: s6Raw } = await c.env.DB.prepare(
    `SELECT tx_date, tx_code, description, tx_type, amount
     FROM cashbook_transactions
     WHERE payment_method = 'cash' AND tx_date >= ? AND tx_date <= ?
     ORDER BY tx_date ASC, created_at ASC`
  )
    .bind(from, to)
    .all<{ tx_date: string; tx_code: string; description: string; tx_type: 'income' | 'expense'; amount: number }>();

  let running = openingCash;
  const s6Cash: Tt88Report['s6_cash'] = s6Raw.map((r) => {
    const income = r.tx_type === 'income' ? r.amount : 0;
    const expense = r.tx_type === 'expense' ? r.amount : 0;
    running += income - expense;
    return {
      tx_date: r.tx_date,
      tx_code: r.tx_code,
      description: r.description,
      income,
      expense,
      balance: running,
    };
  });

  const report: Tt88Report = {
    from,
    to,
    s1_revenue: s1Rows,
    s2_inventory: s2Inventory,
    s3_expenses: s3Rows,
    opening_cash: openingCash,
    s6_cash: s6Cash,
  };

  return c.json(report);
});

export default reportsRoutes;
