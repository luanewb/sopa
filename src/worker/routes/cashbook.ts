import { Hono } from 'hono';
import { z } from 'zod';
import type { CashbookSummary, CashbookTransaction } from '../../shared/types';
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

cashbookRoutes.get('/', async (c) => {
  const from = (c.req.query('from') ?? '').trim();
  const to = (c.req.query('to') ?? '').trim();
  const type = (c.req.query('type') ?? 'all').trim();
  const method = (c.req.query('method') ?? 'all').trim();
  const category = (c.req.query('category') ?? '').trim();
  const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 200) || 200));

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

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [listRes, periodRes, balanceRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT ct.*, u.full_name as user_name
       FROM cashbook_transactions ct
       LEFT JOIN users u ON u.id = ct.user_id
       ${whereClause}
       ORDER BY ct.tx_date DESC, ct.created_at DESC
       LIMIT ?`
    )
      .bind(...params, limit)
      .all<CashbookTransaction>(),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN ct.tx_type = 'income' THEN ct.amount ELSE 0 END), 0) as total_income,
         COALESCE(SUM(CASE WHEN ct.tx_type = 'expense' THEN ct.amount ELSE 0 END), 0) as total_expense
       FROM cashbook_transactions ct
       ${whereClause}`
    )
      .bind(...params)
      .first<{ total_income: number; total_expense: number }>(),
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

  return c.json({ transactions: listRes.results, summary });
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
  return c.json({ ok: true, message: `Đã xóa phiếu ${existing.tx_code}.` });
});

export default cashbookRoutes;
