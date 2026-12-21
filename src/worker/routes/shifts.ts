import { Hono } from 'hono';
import { z } from 'zod';
import type { Shift, ShiftLiveSummary } from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const shiftsRoutes = new Hono<AppEnv>();

shiftsRoutes.use('*', requireAuth, requireRole('admin', 'cashier'));

export async function computeShiftStats(
  db: D1Database,
  shift: Shift
): Promise<ShiftLiveSummary> {
  const { results } = await db
    .prepare(
      `SELECT order_type, total_amount, paid_cash, paid_transfer, paid_card, change_amount
       FROM orders
       WHERE shift_id = ? AND status != 'cancelled'`
    )
    .bind(shift.id)
    .all<{
      order_type: 'sale' | 'return';
      total_amount: number;
      paid_cash: number;
      paid_transfer: number;
      paid_card: number;
      change_amount: number;
    }>();

  let saleCount = 0;
  let returnCount = 0;
  let totalSales = 0;
  let totalCashSales = 0;
  let totalTransferSales = 0;
  let totalCardSales = 0;
  let totalReturns = 0;
  let totalCashReturns = 0;
  let totalTransferReturns = 0;

  for (const o of results) {
    if (o.order_type === 'sale') {
      saleCount++;
      totalSales += o.total_amount;
      totalCashSales += Math.max(0, o.paid_cash - o.change_amount);
      totalTransferSales += o.paid_transfer;
      totalCardSales += o.paid_card;
    } else {
      returnCount++;
      totalReturns += o.total_amount;
      totalCashReturns += o.paid_cash;
      totalTransferReturns += o.paid_transfer;
    }
  }

  const expectedCash = shift.opening_cash + totalCashSales - totalCashReturns;

  return {
    ...shift,
    sale_count: saleCount,
    return_count: returnCount,
    total_sales: totalSales,
    total_cash_sales: totalCashSales,
    total_transfer_sales: totalTransferSales,
    total_card_sales: totalCardSales,
    total_returns: totalReturns,
    total_cash_returns: totalCashReturns,
    total_transfer_returns: totalTransferReturns,
    expected_cash: expectedCash,
  };
}

shiftsRoutes.get('/current', async (c) => {
  const user = c.get('user');
  const shift = await c.env.DB.prepare(
    `SELECT s.*, u.full_name as user_name
     FROM shifts s
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s.user_id = ? AND s.status = 'open'
     ORDER BY s.opened_at DESC
     LIMIT 1`
  )
    .bind(user.id)
    .first<Shift>();

  if (!shift) {
    return c.json({ shift: null });
  }

  const live = await computeShiftStats(c.env.DB, shift);
  return c.json({ shift: live });
});

shiftsRoutes.post('/open', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      opening_cash: z.coerce.number().int().min(0, 'Tiền đầu ca không được âm'),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id FROM shifts WHERE user_id = ? AND status = 'open' LIMIT 1"
  )
    .bind(user.id)
    .first<{ id: string }>();
  if (existing) {
    return c.json({ error: 'Bạn đang có một ca làm việc chưa kết ca.' }, 409);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const openingCash = parsed.data.opening_cash;

  await c.env.DB.prepare(
    `INSERT INTO shifts (id, user_id, opened_at, opening_cash, expected_cash, status, notes)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`
  )
    .bind(id, user.id, now, openingCash, openingCash, parsed.data.notes)
    .run();

  const created: ShiftLiveSummary = {
    id,
    user_id: user.id,
    user_name: user.full_name,
    opened_at: now,
    closed_at: null,
    opening_cash: openingCash,
    expected_cash: openingCash,
    actual_cash: null,
    cash_diff: null,
    total_sales: 0,
    total_cash_sales: 0,
    total_transfer_sales: 0,
    total_card_sales: 0,
    status: 'open',
    notes: parsed.data.notes,
    sale_count: 0,
    return_count: 0,
    total_returns: 0,
    total_cash_returns: 0,
    total_transfer_returns: 0,
  };

  return c.json({ shift: created, message: 'Đã mở ca làm việc.' }, 201);
});

shiftsRoutes.post('/close', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      actual_cash: z.coerce.number().int().min(0, 'Tiền mặt thực đếm không được âm'),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const shift = await c.env.DB.prepare(
    `SELECT s.*, u.full_name as user_name
     FROM shifts s
     LEFT JOIN users u ON u.id = s.user_id
     WHERE s.user_id = ? AND s.status = 'open'
     ORDER BY s.opened_at DESC
     LIMIT 1`
  )
    .bind(user.id)
    .first<Shift>();

  if (!shift) {
    return c.json({ error: 'Không có ca làm việc nào đang mở.' }, 404);
  }

  const live = await computeShiftStats(c.env.DB, shift);
  const actualCash = parsed.data.actual_cash;
  const cashDiff = actualCash - live.expected_cash;
  const closedAt = new Date().toISOString();
  const notes = parsed.data.notes || shift.notes;

  await c.env.DB.prepare(
    `UPDATE shifts
     SET closed_at = ?,
         expected_cash = ?,
         actual_cash = ?,
         cash_diff = ?,
         total_sales = ?,
         total_cash_sales = ?,
         total_transfer_sales = ?,
         total_card_sales = ?,
         status = 'closed',
         notes = ?
     WHERE id = ?`
  )
    .bind(
      closedAt,
      live.expected_cash,
      actualCash,
      cashDiff,
      live.total_sales,
      live.total_cash_sales,
      live.total_transfer_sales,
      live.total_card_sales,
      notes,
      shift.id
    )
    .run();

  return c.json({
    shift: {
      ...live,
      closed_at: closedAt,
      actual_cash: actualCash,
      cash_diff: cashDiff,
      status: 'closed',
      notes,
    },
    message: 'Đã kết ca làm việc.',
  });
});

shiftsRoutes.get('/', async (c) => {
  const user = c.get('user');
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));

  const where = user.role === 'admin' ? '' : 'WHERE s.user_id = ?';
  const stmt = c.env.DB.prepare(
    `SELECT s.*, u.full_name as user_name
     FROM shifts s
     LEFT JOIN users u ON u.id = s.user_id
     ${where}
     ORDER BY s.opened_at DESC
     LIMIT ?`
  );

  const { results } =
    user.role === 'admin'
      ? await stmt.bind(limit).all<Shift>()
      : await stmt.bind(user.id, limit).all<Shift>();

  return c.json({ shifts: results });
});

export default shiftsRoutes;
