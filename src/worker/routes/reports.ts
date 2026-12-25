import { Hono } from 'hono';
import type {
  PnlReport,
  ProfitPnlRow,
  ProfitReport,
  RevenueReport,
  Tt88Report,
  VatRateRow,
  VatReport,
} from '../../shared/types';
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

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function diffDaysInclusive(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.max(1, Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1);
}

function calcChangePct(prev: number, curr: number): number | null {
  if (prev === 0) return curr === 0 ? 0 : null;
  return Number((((curr - prev) / Math.abs(prev)) * 100).toFixed(2));
}

// ===== Suno Doanh số (/revenue) =====
reportsRoutes.get('/revenue', async (c) => {
  const viewRaw = (c.req.query('view') ?? 'staff').trim();
  const view = (['time', 'staff', 'store', 'product'].includes(viewRaw)
    ? viewRaw
    : 'staff') as RevenueReport['view'];
  const { from, to, startIso, endIso } = resolveRange(c.req.query('from'), c.req.query('to'));
  const userId = (c.req.query('user_id') ?? '').trim();
  const categoryId = (c.req.query('category_id') ?? '').trim();

  const orderWhere: string[] = [
    'o.created_at >= ?',
    'o.created_at < ?',
    "o.status != 'cancelled'",
    "o.workflow_status = 'completed'",
  ];
  const orderParams: (string | number)[] = [startIso, endIso];
  if (userId) {
    orderWhere.push('o.user_id = ?');
    orderParams.push(userId);
  }
  const orderWhereSql = orderWhere.join(' AND ');

  const [kpiRow, itemsKpiRow, chartRows, storeRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.total_amount ELSE 0 END), 0) as total_sales,
         SUM(CASE WHEN o.order_type = 'sale' THEN 1 ELSE 0 END) as order_count,
         COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN o.total_amount ELSE 0 END), 0) as total_returns,
         SUM(CASE WHEN o.order_type = 'return' THEN 1 ELSE 0 END) as return_count,
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.paid_cash - o.change_amount ELSE 0 END), 0) as cash_collected,
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.paid_transfer ELSE 0 END), 0) as transfer_collected,
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.paid_card ELSE 0 END), 0) as card_collected
       FROM orders o
       WHERE ${orderWhereSql}`
    )
      .bind(...orderParams)
      .first<{
        total_sales: number;
        order_count: number | null;
        total_returns: number;
        return_count: number | null;
        cash_collected: number;
        transfer_collected: number;
        card_collected: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE 0 END), 0) as items_sold,
         COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.quantity ELSE 0 END), 0) as items_returned
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE ${orderWhereSql}`
    )
      .bind(...orderParams)
      .first<{ items_sold: number; items_returned: number }>(),
    c.env.DB.prepare(
      `SELECT strftime('%Y-%m-%d', datetime(o.created_at, '+7 hours')) as label,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.total_amount ELSE 0 END), 0) as sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN o.total_amount ELSE 0 END), 0) as returns
       FROM orders o
       WHERE ${orderWhereSql}
       GROUP BY label
       ORDER BY label ASC`
    )
      .bind(...orderParams)
      .all<{ label: string; sales: number; returns: number }>(),
    c.env.DB.prepare('SELECT store_name FROM store_settings WHERE id = 1').first<{
      store_name: string;
    }>(),
  ]);

  let rows: Record<string, string | number | null>[] = [];

  if (view === 'time') {
    const { results } = await c.env.DB.prepare(
      `SELECT o.id, o.order_code, o.order_type, o.created_at, u.full_name as staff_name,
              COALESCE(c.name, 'Khách lẻ') as customer_name,
              COALESCE((SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id = o.id), 0) as qty,
              o.subtotal, o.total_amount
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE ${orderWhereSql}
       ORDER BY o.created_at DESC
       LIMIT 300`
    )
      .bind(...orderParams)
      .all<Record<string, string | number | null>>();
    rows = results;
  } else if (view === 'staff') {
    const { results } = await c.env.DB.prepare(
      `SELECT u.id as staff_id, COALESCE(u.full_name, 'Không rõ') as staff_name,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN o.total_amount ELSE 0 END), 0) as sales,
              SUM(CASE WHEN o.order_type = 'sale' THEN 1 ELSE 0 END) as order_count,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN (SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id = o.id) ELSE 0 END), 0) as items_sold,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN o.total_amount ELSE 0 END), 0) as returns,
              SUM(CASE WHEN o.order_type = 'return' THEN 1 ELSE 0 END) as return_count,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN (SELECT SUM(oi.quantity) FROM order_items oi WHERE oi.order_id = o.id) ELSE 0 END), 0) as items_returned
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       WHERE ${orderWhereSql}
       GROUP BY o.user_id
       ORDER BY sales DESC`
    )
      .bind(...orderParams)
      .all<Record<string, string | number | null>>();
    rows = results;
  } else if (view === 'store') {
    rows = [
      {
        store_name: storeRow?.store_name ?? 'Cửa hàng chính',
        sales: Math.round(kpiRow?.total_sales ?? 0),
        order_count: kpiRow?.order_count ?? 0,
        items_sold: Math.round(itemsKpiRow?.items_sold ?? 0),
        returns: Math.round(kpiRow?.total_returns ?? 0),
        return_count: kpiRow?.return_count ?? 0,
        items_returned: Math.round(itemsKpiRow?.items_returned ?? 0),
      },
    ];
  } else if (view === 'product') {
    const pWhere = [...orderWhere];
    const pParams = [...orderParams];
    if (categoryId) {
      pWhere.push('p.category_id = ?');
      pParams.push(categoryId);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT p.sku as product_sku, p.name as product_name,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE 0 END), 0) as qty_sold,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE 0 END), 0) as sales,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.quantity ELSE 0 END), 0) as qty_returned,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.line_total ELSE 0 END), 0) as returns
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       INNER JOIN products p ON p.id = oi.product_id
       WHERE ${pWhere.join(' AND ')}
       GROUP BY oi.product_id
       ORDER BY sales DESC
       LIMIT 300`
    )
      .bind(...pParams)
      .all<Record<string, string | number | null>>();
    rows = results;
  }

  const report: RevenueReport = {
    view,
    from,
    to,
    kpis: {
      total_sales: Math.round(kpiRow?.total_sales ?? 0),
      order_count: kpiRow?.order_count ?? 0,
      total_returns: Math.round(kpiRow?.total_returns ?? 0),
      return_count: kpiRow?.return_count ?? 0,
      items_sold: Math.round(itemsKpiRow?.items_sold ?? 0),
      items_returned: Math.round(itemsKpiRow?.items_returned ?? 0),
      cash_collected: Math.round(kpiRow?.cash_collected ?? 0),
      transfer_collected: Math.round(kpiRow?.transfer_collected ?? 0),
      card_collected: Math.round(kpiRow?.card_collected ?? 0),
    },
    rows,
    chart: chartRows.results.map((r) => ({
      label: r.label.slice(5),
      sales: Math.round(r.sales),
      returns: Math.round(r.returns),
    })),
  };

  return c.json(report);
});

// ===== Suno Lợi nhuận (/profit) =====
async function getPeriodPnlStats(db: D1Database, from: string, to: string) {
  const { startIso } = getVietnamDayRangeUtc(from);
  const { endIso } = getVietnamDayRangeUtc(to);

  const [revRow, cogsRow, expRow, dispRow] = await Promise.all([
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN order_type = 'sale' THEN subtotal ELSE 0 END), 0) as gross_revenue,
           COALESCE(SUM(CASE WHEN order_type = 'sale' THEN discount_amount ELSE 0 END), 0) as discounts,
           COALESCE(SUM(CASE WHEN order_type = 'sale' THEN points_discount ELSE 0 END), 0) as points_discount,
           COALESCE(SUM(CASE WHEN order_type = 'return' THEN total_amount ELSE 0 END), 0) as returns
         FROM orders
         WHERE created_at >= ? AND created_at < ? AND status != 'cancelled' AND workflow_status = 'completed'`
      )
      .bind(startIso, endIso)
      .first<{ gross_revenue: number; discounts: number; points_discount: number; returns: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(
           CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price
                ELSE -oi.quantity * oi.cost_price END
         ), 0) as cogs
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
      )
      .bind(startIso, endIso)
      .first<{ cogs: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as exp
         FROM cashbook_transactions
         WHERE tx_type = 'expense'
           AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang', 'rut_von')
           AND tx_date >= ? AND tx_date <= ?`
      )
      .bind(from, to)
      .first<{ exp: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(ABS(quantity_change) * unit_cost), 0) as loss
         FROM stock_movements
         WHERE movement_type = 'disposal' AND created_at >= ? AND created_at < ?`
      )
      .bind(startIso, endIso)
      .first<{ loss: number }>(),
  ]);

  const gross = Math.round(revRow?.gross_revenue ?? 0);
  const discounts = Math.round(revRow?.discounts ?? 0);
  const pointsDiscount = Math.round(revRow?.points_discount ?? 0);
  const returns = Math.round(revRow?.returns ?? 0);
  const netRevenue = Math.max(0, gross - discounts - pointsDiscount - returns);
  const cogs = Math.round(cogsRow?.cogs ?? 0);
  const grossProfit = netRevenue - cogs;
  const expenses = Math.round(expRow?.exp ?? 0) + Math.round(dispRow?.loss ?? 0);
  const netProfit = grossProfit - expenses;

  return {
    gross,
    discounts,
    pointsDiscount,
    returns,
    netRevenue,
    cogs,
    grossProfit,
    expenses,
    netProfit,
  };
}

reportsRoutes.get('/profit', async (c) => {
  const viewRaw = (c.req.query('view') ?? 'time').trim();
  const view = (['time', 'product', 'store', 'pnl'].includes(viewRaw)
    ? viewRaw
    : 'time') as ProfitReport['view'];
  const granularity = (c.req.query('granularity') ?? 'day').trim();
  const { from, to, startIso, endIso } = resolveRange(c.req.query('from'), c.req.query('to'));
  const categoryId = (c.req.query('category_id') ?? '').trim();

  const curr = await getPeriodPnlStats(c.env.DB, from, to);

  if (view === 'pnl') {
    const days = diffDaysInclusive(from, to);
    const prevTo = shiftDateKey(from, -1);
    const prevFrom = shiftDateKey(prevTo, -(days - 1));
    const prev = await getPeriodPnlStats(c.env.DB, prevFrom, prevTo);

    const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(2)) : 0);

    const pnlRows: ProfitPnlRow[] = [
      { code: 1, label: '1. Doanh thu', previous: prev.gross, current: curr.gross, change_pct: calcChangePct(prev.gross, curr.gross), is_bold: true },
      { code: 2, label: '2. Tiền giảm giá', previous: prev.discounts, current: curr.discounts, change_pct: calcChangePct(prev.discounts, curr.discounts) },
      { code: 3, label: '3. Tiền quy đổi điểm', previous: prev.pointsDiscount, current: curr.pointsDiscount, change_pct: calcChangePct(prev.pointsDiscount, curr.pointsDiscount) },
      { code: 4, label: '4. Tiền trả hàng', previous: prev.returns, current: curr.returns, change_pct: calcChangePct(prev.returns, curr.returns) },
      { code: 5, label: '5. Doanh thu thuần = [1] - [2] - [3] - [4]', previous: prev.netRevenue, current: curr.netRevenue, change_pct: calcChangePct(prev.netRevenue, curr.netRevenue), is_bold: true },
      { code: 6, label: '6. Tiền vốn mua hàng hóa', previous: prev.cogs, current: curr.cogs, change_pct: calcChangePct(prev.cogs, curr.cogs) },
      { code: 7, label: '7. Lãi gộp = [5] - [6]', previous: prev.grossProfit, current: curr.grossProfit, change_pct: calcChangePct(prev.grossProfit, curr.grossProfit), is_bold: true },
      { code: 8, label: '8. Chi phí & Xuất hủy', previous: prev.expenses, current: curr.expenses, change_pct: calcChangePct(prev.expenses, curr.expenses) },
      { code: 9, label: '9. Lãi ròng = [7] - [8]', previous: prev.netProfit, current: curr.netProfit, change_pct: calcChangePct(prev.netProfit, curr.netProfit), is_bold: true },
      { code: 10, label: '10. Tiền giảm giá / Doanh thu (%) = [2] / [1]', previous: pct(prev.discounts, prev.gross), current: pct(curr.discounts, curr.gross), change_pct: calcChangePct(pct(prev.discounts, prev.gross), pct(curr.discounts, curr.gross)), is_percent: true },
      { code: 11, label: '11. Tiền trả hàng / Doanh thu (%) = [4] / [1]', previous: pct(prev.returns, prev.gross), current: pct(curr.returns, curr.gross), change_pct: calcChangePct(pct(prev.returns, prev.gross), pct(curr.returns, curr.gross)), is_percent: true },
      { code: 12, label: '12. Lãi gộp / Doanh thu (%) = [7] / [1]', previous: pct(prev.grossProfit, prev.gross), current: pct(curr.grossProfit, curr.gross), change_pct: calcChangePct(pct(prev.grossProfit, prev.gross), pct(curr.grossProfit, curr.gross)), is_percent: true },
      { code: 13, label: '13. Lãi ròng / Doanh thu (%) = [9] / [1]', previous: pct(prev.netProfit, prev.gross), current: pct(curr.netProfit, curr.gross), change_pct: calcChangePct(pct(prev.netProfit, prev.gross), pct(curr.netProfit, curr.gross)), is_percent: true },
    ];

    return c.json({
      view,
      from,
      to,
      prev_from: prevFrom,
      prev_to: prevTo,
      kpis: {
        revenue: curr.netRevenue,
        gross_profit: curr.grossProfit,
        returns: curr.returns,
        cogs: curr.cogs,
        discounts: curr.discounts,
      },
      rows: [],
      pnl_rows: pnlRows,
      chart: [],
    } satisfies ProfitReport);
  }

  let rows: Record<string, string | number | null>[] = [];
  let chart: ProfitReport['chart'] = [];

  if (view === 'time') {
    const bucketExpr =
      granularity === 'month'
        ? "strftime('%Y-%m', datetime(o.created_at, '+7 hours'))"
        : granularity === 'week'
        ? "strftime('%Y-W%W', datetime(o.created_at, '+7 hours'))"
        : "strftime('%Y-%m-%d', datetime(o.created_at, '+7 hours'))";
    const { results } = await c.env.DB.prepare(
      `SELECT ${bucketExpr} as label,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE 0 END), 0) as qty_sold,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.quantity ELSE 0 END), 0) as qty_returned,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.discount_amount ELSE 0 END), 0) as discount,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE 0 END), 0) as revenue,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.line_total ELSE 0 END), 0) as returns,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price ELSE -oi.quantity * oi.cost_price END), 0) as cogs
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'
       GROUP BY label
       ORDER BY label ASC`
    )
      .bind(startIso, endIso)
      .all<{
        label: string;
        qty_sold: number;
        qty_returned: number;
        discount: number;
        revenue: number;
        returns: number;
        cogs: number;
      }>();

    rows = results.map((r) => {
      const profit = Math.round(r.revenue - r.returns - r.cogs);
      return {
        label: r.label,
        qty_sold: Math.round(r.qty_sold),
        qty_returned: Math.round(r.qty_returned),
        discount: Math.round(r.discount),
        points_discount: 0,
        revenue: Math.round(r.revenue),
        returns: Math.round(r.returns),
        cogs: Math.round(r.cogs),
        profit,
      };
    });
    chart = results.map((r) => ({
      label: r.label.length >= 10 ? r.label.slice(5) : r.label,
      revenue: Math.round(r.revenue - r.returns),
      cogs: Math.round(r.cogs),
      profit: Math.round(r.revenue - r.returns - r.cogs),
    }));
  } else if (view === 'product') {
    const conds = [
      'o.created_at >= ?',
      'o.created_at < ?',
      "o.status != 'cancelled'",
      "o.workflow_status = 'completed'",
    ];
    const params: (string | number)[] = [startIso, endIso];
    if (categoryId) {
      conds.push('p.category_id = ?');
      params.push(categoryId);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT p.sku as product_sku, p.name as product_name,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE 0 END), 0) as qty_sold,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.quantity ELSE 0 END), 0) as qty_returned,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.discount_amount ELSE 0 END), 0) as discount,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.line_total ELSE 0 END), 0) as revenue,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.line_total ELSE 0 END), 0) as returns,
              COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity * oi.cost_price ELSE -oi.quantity * oi.cost_price END), 0) as cogs
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       INNER JOIN products p ON p.id = oi.product_id
       WHERE ${conds.join(' AND ')}
       GROUP BY oi.product_id
       ORDER BY (revenue - returns - cogs) DESC
       LIMIT 300`
    )
      .bind(...params)
      .all<{
        product_sku: string;
        product_name: string;
        qty_sold: number;
        qty_returned: number;
        discount: number;
        revenue: number;
        returns: number;
        cogs: number;
      }>();

    rows = results.map((r) => ({
      product_sku: r.product_sku,
      product_name: r.product_name,
      qty_sold: Math.round(r.qty_sold),
      qty_returned: Math.round(r.qty_returned),
      discount: Math.round(r.discount),
      points_discount: 0,
      revenue: Math.round(r.revenue),
      returns: Math.round(r.returns),
      cogs: Math.round(r.cogs),
      profit: Math.round(r.revenue - r.returns - r.cogs),
    }));
    chart = results.slice(0, 10).map((r) => ({
      label: r.product_name.slice(0, 14),
      revenue: Math.round(r.revenue - r.returns),
      cogs: Math.round(r.cogs),
      profit: Math.round(r.revenue - r.returns - r.cogs),
    }));
  } else if (view === 'store') {
    const storeRow = await c.env.DB.prepare('SELECT store_name FROM store_settings WHERE id = 1').first<{
      store_name: string;
    }>();
    const qtyRow = await c.env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN o.order_type = 'sale' THEN oi.quantity ELSE 0 END), 0) as qty_sold,
              COALESCE(SUM(CASE WHEN o.order_type = 'return' THEN oi.quantity ELSE 0 END), 0) as qty_returned
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
    )
      .bind(startIso, endIso)
      .first<{ qty_sold: number; qty_returned: number }>();

    rows = [
      {
        label: storeRow?.store_name ?? 'Cửa hàng chính',
        qty_sold: Math.round(qtyRow?.qty_sold ?? 0),
        qty_returned: Math.round(qtyRow?.qty_returned ?? 0),
        discount: curr.discounts,
        points_discount: curr.pointsDiscount,
        revenue: curr.gross,
        returns: curr.returns,
        cogs: curr.cogs,
        profit: curr.grossProfit,
      },
    ];
    chart = [
      {
        label: storeRow?.store_name ?? 'Cửa hàng chính',
        revenue: curr.netRevenue,
        cogs: curr.cogs,
        profit: curr.grossProfit,
      },
    ];
  }

  return c.json({
    view,
    from,
    to,
    kpis: {
      revenue: curr.netRevenue,
      gross_profit: curr.grossProfit,
      returns: curr.returns,
      cogs: curr.cogs,
      discounts: curr.discounts,
    },
    rows,
    chart,
  } satisfies ProfitReport);
});

// ===== Existing P&L, VAT & TT88 endpoints (preserved 100%) =====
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
       WHERE created_at >= ? AND created_at < ? AND workflow_status = 'completed'`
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
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'`
    )
      .bind(startIso, endIso)
      .first<{ cogs: number }>(),
    c.env.DB.prepare(
      `SELECT category, COALESCE(SUM(amount), 0) as amount
       FROM cashbook_transactions
       WHERE tx_type = 'expense'
         AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang', 'rut_von')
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
       WHERE created_at >= ? AND created_at < ? AND status != 'cancelled' AND workflow_status = 'completed'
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
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'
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
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'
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

  const { results: s1Rows } = await c.env.DB.prepare(
    `SELECT strftime('%Y-%m-%d', datetime(o.created_at, '+7 hours')) as tx_date,
            o.order_code,
            CASE WHEN o.order_type = 'sale' THEN 'Bán hàng siêu thị' ELSE 'Khách trả hàng' END as description,
            CASE WHEN o.order_type = 'sale' THEN o.total_amount ELSE -o.total_amount END as revenue,
            CASE WHEN o.order_type = 'sale' THEN o.vat_amount ELSE -o.vat_amount END as vat_amount,
            o.notes
     FROM orders o
     WHERE o.created_at >= ? AND o.created_at < ? AND o.status != 'cancelled' AND o.workflow_status = 'completed'
     ORDER BY o.created_at ASC`
  )
    .bind(startIso, endIso)
    .all<Tt88Report['s1_revenue'][number]>();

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

  const { results: s3Rows } = await c.env.DB.prepare(
    `SELECT tx_date, tx_code, category, description, amount, payment_method
     FROM cashbook_transactions
     WHERE tx_type = 'expense'
       AND category NOT IN ('nhap_hang', 'tra_no_ncc', 'tra_hang', 'rut_von')
       AND tx_date >= ? AND tx_date <= ?
     ORDER BY tx_date ASC, created_at ASC`
  )
    .bind(from, to)
    .all<Tt88Report['s3_expenses'][number]>();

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
