import { Hono } from 'hono';
import { z } from 'zod';
import {
  CASHBOOK_CATEGORIES,
  type CashbookOverview,
  type CashbookSummary,
  type CashbookTransaction,
} from '../../shared/types';
import { logAudit } from '../lib/audit';
import { compactDateKey, getVietnamDateKey } from '../lib/dates';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const cashbookRoutes = new Hono<AppEnv>();

cashbookRoutes.use('*', requireAuth, requireRole('admin'));

async function generateTxCode(db: D1Database, prefix: 'PT' | 'PC', txDate: string): Promise<string> {
  const basePrefix = `${prefix}${compactDateKey(txDate)}-`;
  const row = await db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(tx_code, LENGTH(?) + 1) AS INTEGER)) as max_num
       FROM cashbook_transactions WHERE tx_code LIKE ?`
    )
    .bind(basePrefix, `${basePrefix}%`)
    .first<{ max_num: number | null }>();
  return `${basePrefix}${String((row?.max_num ?? 0) + 1).padStart(4, '0')}`;
}

cashbookRoutes.get('/overview', async (c) => {
  const today = getVietnamDateKey();
  const from = (c.req.query('from') ?? `${today.slice(0, 7)}-01`).slice(0, 10);
  const to = (c.req.query('to') ?? today).slice(0, 10);

  const [openingRow, periodRows, catRows, recRow, payRow] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN (CASE WHEN tx_type = 'income' THEN amount ELSE -amount END) ELSE 0 END), 0) as cash_open,
         COALESCE(SUM(CASE WHEN payment_method != 'cash' THEN (CASE WHEN tx_type = 'income' THEN amount ELSE -amount END) ELSE 0 END), 0) as acc_open
       FROM cashbook_transactions
       WHERE tx_date < ?`
    )
      .bind(from)
      .first<{ cash_open: number; acc_open: number }>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_method = 'cash' AND tx_type = 'income' THEN amount ELSE 0 END), 0) as cash_in,
         COALESCE(SUM(CASE WHEN payment_method = 'cash' AND tx_type = 'expense' THEN amount ELSE 0 END), 0) as cash_out,
         COALESCE(SUM(CASE WHEN payment_method != 'cash' AND tx_type = 'income' THEN amount ELSE 0 END), 0) as acc_in,
         COALESCE(SUM(CASE WHEN payment_method != 'cash' AND tx_type = 'expense' THEN amount ELSE 0 END), 0) as acc_out
       FROM cashbook_transactions
       WHERE tx_date >= ? AND tx_date <= ?`
    )
      .bind(from, to)
      .first<{ cash_in: number; cash_out: number; acc_in: number; acc_out: number }>(),
    c.env.DB.prepare(
      `SELECT tx_type, category, COALESCE(SUM(amount), 0) as amount
       FROM cashbook_transactions
       WHERE tx_date >= ? AND tx_date <= ?
       GROUP BY tx_type, category
       ORDER BY amount DESC`
    )
      .bind(from, to)
      .all<{ tx_type: 'income' | 'expense'; category: string; amount: number }>(),
    c.env.DB.prepare('SELECT COALESCE(SUM(debt), 0) as c FROM customers WHERE debt > 0').first<{
      c: number;
    }>(),
    c.env.DB.prepare('SELECT COALESCE(SUM(debt), 0) as c FROM suppliers WHERE debt > 0').first<{
      c: number;
    }>(),
  ]);

  const cashOpen = Math.round(openingRow?.cash_open ?? 0);
  const accOpen = Math.round(openingRow?.acc_open ?? 0);
  const cashIn = Math.round(periodRows?.cash_in ?? 0);
  const cashOut = Math.round(periodRows?.cash_out ?? 0);
  const accIn = Math.round(periodRows?.acc_in ?? 0);
  const accOut = Math.round(periodRows?.acc_out ?? 0);

  const opening = cashOpen + accOpen;
  const totalIn = cashIn + accIn;
  const totalOut = cashOut + accOut;

  const incomeByCategory = catRows.results
    .filter((r) => r.tx_type === 'income')
    .map((r) => ({
      category: r.category,
      label: CASHBOOK_CATEGORIES[r.category] ?? r.category,
      amount: Math.round(r.amount),
    }));
  const expenseByCategory = catRows.results
    .filter((r) => r.tx_type === 'expense')
    .map((r) => ({
      category: r.category,
      label: CASHBOOK_CATEGORIES[r.category] ?? r.category,
      amount: Math.round(r.amount),
    }));

  const overview: CashbookOverview = {
    from,
    to,
    opening_balance: opening,
    total_income: totalIn,
    total_expense: totalOut,
    closing_balance: opening + totalIn - totalOut,
    by_method: {
      cash: { opening: cashOpen, income: cashIn, expense: cashOut, closing: cashOpen + cashIn - cashOut },
      account: { opening: accOpen, income: accIn, expense: accOut, closing: accOpen + accIn - accOut },
    },
    receivables: Math.round(recRow?.c ?? 0),
    payables: Math.round(payRow?.c ?? 0),
    income_by_category: incomeByCategory,
    expense_by_category: expenseByCategory,
  };

  return c.json(overview);
});

cashbookRoutes.get('/', async (c) => {
  const from = (c.req.query('from') ?? '').trim();
  const to = (c.req.query('to') ?? '').trim();
  const type = (c.req.query('type') ?? 'all').trim();
  const method = (c.req.query('method') ?? 'all').trim();
  const category = (c.req.query('category') ?? '').trim();
  const q = (c.req.query('q') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (from) {
    where.push('ct.tx_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('ct.tx_date <= ?');
    params.push(to);
  }
  if (type === 'income' || type === 'expense') {
    where.push('ct.tx_type = ?');
    params.push(type);
  }
  if (method === 'cash' || method === 'transfer' || method === 'card') {
    where.push('ct.payment_method = ?');
    params.push(method);
  }
  if (category) {
    where.push('ct.category = ?');
    params.push(category);
  }
  if (q) {
    const like = `%${q}%`;
    where.push('(ct.tx_code LIKE ? OR ct.reference_id LIKE ? OR ct.description LIKE ?)');
    params.push(like, like, like);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [listRes, periodRes, balanceRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT ct.*, u.full_name as user_name
       FROM cashbook_transactions ct
       LEFT JOIN users u ON u.id = ct.user_id
       ${whereClause}
       ORDER BY ct.tx_date DESC, ct.created_at DESC
       LIMIT ? OFFSET ?`
    )
      .bind(...params, limit, offset)
      .all<CashbookTransaction>(),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) as total_count,
         SUM(CASE WHEN ct.tx_type = 'income' THEN 1 ELSE 0 END) as income_count,
         SUM(CASE WHEN ct.tx_type = 'expense' THEN 1 ELSE 0 END) as expense_count,
         COALESCE(SUM(CASE WHEN ct.tx_type = 'income' THEN ct.amount ELSE 0 END), 0) as total_income,
         COALESCE(SUM(CASE WHEN ct.tx_type = 'expense' THEN ct.amount ELSE 0 END), 0) as total_expense
       FROM cashbook_transactions ct
       ${whereClause}`
    )
      .bind(...params)
      .first<{
        total_count: number;
        income_count: number | null;
        expense_count: number | null;
        total_income: number;
        total_expense: number;
      }>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN (CASE WHEN tx_type = 'income' THEN amount ELSE -amount END) ELSE 0 END), 0) as cash_balance,
         COALESCE(SUM(CASE WHEN payment_method = 'transfer' THEN (CASE WHEN tx_type = 'income' THEN amount ELSE -amount END) ELSE 0 END), 0) as transfer_balance,
         COALESCE(SUM(CASE WHEN payment_method = 'card' THEN (CASE WHEN tx_type = 'income' THEN amount ELSE -amount END) ELSE 0 END), 0) as card_balance
       FROM cashbook_transactions`
    ).first<{ cash_balance: number; transfer_balance: number; card_balance: number }>(),
  ]);

  const totalIncome = periodRes?.total_income ?? 0;
  const totalExpense = periodRes?.total_expense ?? 0;
  const summary: CashbookSummary = {
    total_income: totalIncome,
    total_expense: totalExpense,
    net_flow: totalIncome - totalExpense,
    cash_balance: balanceRes?.cash_balance ?? 0,
    transfer_balance: balanceRes?.transfer_balance ?? 0,
    card_balance: balanceRes?.card_balance ?? 0,
  };

  return c.json({
    transactions: listRes.results,
    summary,
    total: periodRes?.total_count ?? 0,
    income_count: periodRes?.income_count ?? 0,
    expense_count: periodRes?.expense_count ?? 0,
    page,
    limit,
  });
});

cashbookRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      tx_type: z.enum(['income', 'expense']),
      category: z.string().trim().min(1).max(40),
      amount: z.coerce.number().int().positive('Số tiền phải lớn hơn 0'),
      payment_method: z.enum(['cash', 'transfer', 'card']).default('cash'),
      tx_date: z.string().trim().optional(),
      description: z.string().trim().min(1, 'Vui lòng nhập nội dung thu/chi').max(300),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ.' }, 400);
  }

  const d = parsed.data;
  const txDate = d.tx_date && d.tx_date.length >= 10 ? d.tx_date.slice(0, 10) : getVietnamDateKey();
  const txCode = await generateTxCode(c.env.DB, d.tx_type === 'income' ? 'PT' : 'PC', txDate);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO cashbook_transactions (id, tx_code, tx_type, category, amount, payment_method, reference_id, description, user_id, tx_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`
  )
    .bind(id, txCode, d.tx_type, d.category, d.amount, d.payment_method, d.description, user.id, txDate, now)
    .run();

  await logAudit(
    c.env.DB,
    user,
    'Thu chi',
    d.tx_type === 'income' ? 'Phiếu thu' : 'Phiếu chi',
    `Lập ${txCode}: ${d.amount.toLocaleString('vi-VN')}đ (${d.description})`
  );

  return c.json(
    {
      id,
      tx_code: txCode,
      message: `Đã lập ${d.tx_type === 'income' ? 'phiếu thu' : 'phiếu chi'} ${txCode}.`,
    },
    201
  );
});

cashbookRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id, reference_id, tx_code FROM cashbook_transactions WHERE id = ?'
  )
    .bind(id)
    .first<{ id: string; reference_id: string; tx_code: string }>();

  if (!existing) {
    return c.json({ error: 'Không tìm thấy phiếu thu/chi.' }, 404);
  }
  if (existing.reference_id) {
    return c.json(
      { error: `Không thể xóa phiếu tự động gắn với chứng từ ${existing.reference_id}.` },
      400
    );
  }

  await c.env.DB.prepare('DELETE FROM cashbook_transactions WHERE id = ?').bind(id).run();
  await logAudit(c.env.DB, user, 'Thu chi', 'Xóa', `Xóa phiếu ${existing.tx_code}`);
  return c.json({ ok: true, message: `Đã xóa phiếu ${existing.tx_code}.` });
});

export default cashbookRoutes;
