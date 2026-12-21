import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Minus,
  Wallet,
  CreditCard,
  TrendingUp,
  TrendingDown,
  Trash2,
  X,
} from 'lucide-react';
import {
  CASHBOOK_CATEGORIES,
  type CashbookSummary,
  type CashbookTransaction,
} from '../../shared/types';
import { ApiError, apiFetch, formatVnd } from '../lib/api';

function dateKeyOffset(daysOffset: number): string {
  const vn = new Date(Date.now() + 7 * 3600 * 1000 + daysOffset * 86400 * 1000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(
    vn.getUTCDate()
  ).padStart(2, '0')}`;
}

const INCOME_CATS = ['thu_khac', 'thu_no_kh'];
const EXPENSE_CATS = ['dien_nuoc', 'mat_bang', 'luong', 'phi_giao_dich', 'chi_khac'];

export default function CashbookPage() {
  const [transactions, setTransactions] = useState<CashbookTransaction[]>([]);
  const [summary, setSummary] = useState<CashbookSummary>({
    total_income: 0,
    total_expense: 0,
    net_flow: 0,
    cash_balance: 0,
    transfer_balance: 0,
    card_balance: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [preset, setPreset] = useState<'today' | 'week' | 'month' | 'all'>('month');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'cash' | 'transfer' | 'card'>('all');

  const [modalType, setModalType] = useState<'income' | 'expense' | null>(null);
  const [category, setCategory] = useState('dien_nuoc');
  const [amount, setAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer' | 'card'>('cash');
  const [txDate, setTxDate] = useState(dateKeyOffset(0));
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (preset === 'today') {
        const d = dateKeyOffset(0);
        params.set('from', d);
        params.set('to', d);
      } else if (preset === 'week') {
        params.set('from', dateKeyOffset(-6));
        params.set('to', dateKeyOffset(0));
      } else if (preset === 'month') {
        const d = dateKeyOffset(0);
        params.set('from', `${d.slice(0, 7)}-01`);
        params.set('to', d);
      }
      params.set('type', typeFilter);
      params.set('method', methodFilter);
      const res = await apiFetch<{
        transactions: CashbookTransaction[];
        summary: CashbookSummary;
      }>(`/api/cashbook?${params.toString()}`);
      setTransactions(res.transactions);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được sổ quỹ.');
    } finally {
      setLoading(false);
    }
  }, [preset, typeFilter, methodFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreate(type: 'income' | 'expense') {
    setModalType(type);
    setCategory(type === 'income' ? 'thu_khac' : 'dien_nuoc');
    setAmount(0);
    setPaymentMethod('cash');
    setTxDate(dateKeyOffset(0));
    setDescription('');
    setError('');
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!modalType) return;
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/cashbook', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: modalType,
          category,
          amount: Math.round(amount),
          payment_method: paymentMethod,
          tx_date: txDate,
          description: description.trim(),
        }),
      });
      setModalType(null);
      void loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lập phiếu.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tx: CashbookTransaction) {
    if (!confirm(`Xóa phiếu ${tx.tx_code} (${formatVnd(tx.amount)})?`)) return;
    setError('');
    try {
      await apiFetch(`/api/cashbook/${tx.id}`, { method: 'DELETE' });
      void loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa phiếu.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Sổ quỹ Thu – Chi & Chi phí</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Theo dõi dòng tiền và ghi nhận chi phí điện, nước, mặt bằng, lương, phí thẻ / giao hàng.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => openCreate('income')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Lập phiếu thu
          </button>
          <button
            onClick={() => openCreate('expense')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer"
          >
            <Minus className="w-4 h-4" />
            Lập phiếu chi
          </button>
        </div>
      </div>

      {/* Balances */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tồn quỹ tiền mặt</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{formatVnd(summary.cash_balance)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
            <Wallet className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tồn CK / Thẻ</p>
            <p className="text-xl font-bold text-slate-900 mt-1">
              {formatVnd(summary.transfer_balance + summary.card_balance)}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-50 text-[#0088ff]">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng thu trong kỳ</p>
            <p className="text-xl font-bold text-emerald-700 mt-1">
              +{formatVnd(summary.total_income)}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng chi trong kỳ</p>
            <p className="text-xl font-bold text-red-600 mt-1">
              -{formatVnd(summary.total_expense)}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-red-50 text-red-600">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { k: 'today', l: 'Hôm nay' },
              { k: 'week', l: '7 ngày' },
              { k: 'month', l: 'Tháng này' },
              { k: 'all', l: 'Tất cả' },
            ] as const
          ).map((p) => (
            <button
              key={p.k}
              onClick={() => setPreset(p.k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                preset === p.k
                  ? 'bg-[#0088ff] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p.l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="all">Thu & Chi</option>
            <option value="income">Chỉ phiếu thu</option>
            <option value="expense">Chỉ phiếu chi</option>
          </select>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as typeof methodFilter)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="all">Mọi hình thức</option>
            <option value="cash">Tiền mặt</option>
            <option value="transfer">Chuyển khoản</option>
            <option value="card">Quẹt thẻ</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Ngày</th>
                <th className="px-4 py-3 font-semibold">Mã phiếu</th>
                <th className="px-4 py-3 font-semibold">Loại</th>
                <th className="px-4 py-3 font-semibold">Diễn giải</th>
                <th className="px-4 py-3 font-semibold">Hình thức</th>
                <th className="px-4 py-3 font-semibold text-right">Số tiền</th>
                <th className="px-4 py-3 font-semibold text-right">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Đang tải sổ quỹ...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Chưa có giao dịch thu chi nào trong kỳ này.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{tx.tx_date}</td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                      {tx.tx_code}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          tx.tx_type === 'income'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {CASHBOOK_CATEGORIES[tx.category] ?? tx.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{tx.description}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {tx.payment_method === 'cash'
                        ? 'Tiền mặt'
                        : tx.payment_method === 'transfer'
                        ? 'Chuyển khoản'
                        : 'Quẹt thẻ'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-bold whitespace-nowrap ${
                        tx.tx_type === 'income' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {tx.tx_type === 'income' ? '+' : '-'}
                      {formatVnd(tx.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!tx.reference_id ? (
                        <button
                          onClick={() => handleDelete(tx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Xóa phiếu thủ công"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400 font-mono">Tự động</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Modal */}
      {modalType && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {modalType === 'income' ? 'Lập phiếu thu' : 'Lập phiếu chi vận hành'}
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Khoản mục</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {(modalType === 'income' ? INCOME_CATS : EXPENSE_CATS).map((c) => (
                  <option key={c} value={c}>
                    {CASHBOOK_CATEGORIES[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Số tiền (₫)</label>
                <input
                  type="number"
                  required
                  min={1}
                  step={1000}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Ngày</label>
                <input
                  type="date"
                  required
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Hình thức</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="cash">Tiền mặt</option>
                <option value="transfer">Chuyển khoản</option>
                <option value="card">Quẹt thẻ</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Nội dung diễn giải <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="VD: Tiền điện tháng 12, tiền thuê mặt bằng..."
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`px-5 py-2 rounded-lg text-white text-sm font-semibold disabled:opacity-60 cursor-pointer ${
                  modalType === 'income'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {saving ? 'Đang lưu...' : 'Xác nhận lưu'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
