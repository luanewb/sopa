import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Download,
  Search,
  Trash2,
  Wallet,
  ArrowDownCircle,
  ArrowUpCircle,
  Clock,
} from 'lucide-react';
import {
  CASHBOOK_CATEGORIES,
  type CashbookOverview,
  type CashbookSummary,
  type CashbookTransaction,
} from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoModal,
  SunoPaginationFooter,
  SunoSolidKpi,
  todayDateInput,
} from '../components/SunoUI';

type PayTab = 'overview' | 'income' | 'expense' | 'ledger';

const INCOME_CATS = ['gop_von', 'thu_khac', 'thu_no_kh'];
const EXPENSE_CATS = ['rut_von', 'chi_khac', 'dien_nuoc', 'mat_bang', 'luong', 'phi_giao_dich', 'chi_phi'];

export default function CashbookPage() {
  const [tab, setTab] = useState<PayTab>('overview');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());
  const [q, setQ] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [overview, setOverview] = useState<CashbookOverview | null>(null);
  const [txs, setTxs] = useState<CashbookTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<CashbookSummary>({
    total_income: 0,
    total_expense: 0,
    net_flow: 0,
    cash_balance: 0,
    transfer_balance: 0,
    card_balance: 0,
  });

  const [modalType, setModalType] = useState<'income' | 'expense' | 'cost' | null>(null);
  const [formCat, setFormCat] = useState('thu_khac');
  const [formMethod, setFormMethod] = useState<'cash' | 'transfer' | 'card'>('cash');
  const [formDate, setFormDate] = useState(todayDateInput());
  const [formAmount, setFormAmount] = useState(0);
  const [formDesc, setFormDesc] = useState('');
  const [msg, setMsg] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const r = await apiFetch<CashbookOverview>(`/api/cashbook/overview?from=${from}&to=${to}`);
      setOverview(r);
    } catch {
      // ignore
    }
  }, [from, to]);

  const loadList = useCallback(async () => {
    const qs = new URLSearchParams({
      from,
      to,
      type: tab === 'income' ? 'income' : tab === 'expense' ? 'expense' : 'all',
      method: methodFilter,
      page: String(page),
      limit: String(limit),
    });
    if (catFilter) qs.set('category', catFilter);
    if (q.trim()) qs.set('q', q.trim());
    try {
      const r = await apiFetch<{ transactions: CashbookTransaction[]; summary: CashbookSummary; total: number }>(
        `/api/cashbook?${qs.toString()}`
      );
      setTxs(r.transactions);
      setSummary(r.summary);
      setTotal(r.total);
    } catch {
      // ignore
    }
  }, [catFilter, from, limit, methodFilter, page, q, tab, to]);

  useEffect(() => {
    if (tab === 'overview') void loadOverview();
    else void loadList();
  }, [loadList, loadOverview, tab]);

  function openModal(type: 'income' | 'expense' | 'cost') {
    setModalType(type);
    setFormCat(type === 'income' ? 'thu_khac' : type === 'cost' ? 'dien_nuoc' : 'chi_khac');
    setFormMethod('cash');
    setFormDate(todayDateInput());
    setFormAmount(0);
    setFormDesc('');
  }

  async function submitVoucher() {
    if (!modalType || formAmount <= 0 || !formDesc.trim()) {
      setMsg('Vui lòng nhập đầy đủ số tiền và ghi chú.');
      return;
    }
    try {
      const r = await apiFetch<{ message: string }>('/api/cashbook', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: modalType === 'income' ? 'income' : 'expense',
          category: formCat,
          payment_method: formMethod,
          tx_date: formDate,
          amount: formAmount,
          description: formDesc.trim(),
        }),
      });
      setMsg(r.message);
      setModalType(null);
      if (tab === 'overview') void loadOverview();
      else void loadList();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lập phiếu.');
    }
  }

  return (
    <div className="space-y-3">
      {/* 4 Classic Suno Tabs */}
      <div className="suno-tabs">
        {[
          { id: 'overview' as const, label: 'Tổng quan' },
          { id: 'income' as const, label: 'Thu' },
          { id: 'expense' as const, label: 'Chi' },
          { id: 'ledger' as const, label: 'Sổ quỹ' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTab(t.id); setPage(1); setCatFilter(''); }}
            className={`suno-tab ${tab === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer font-bold">×</button>
        </div>
      )}

      {/* TAB 1: TỔNG QUAN */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <SunoDateRangeBar from={from} to={to} onChange={(nf, nt) => { setFrom(nf); setTo(nt); }} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <SunoSolidKpi bg="#9abc32" icon={<Wallet className="w-8 h-8" />}>
              <div className="text-[13px]">Tồn quỹ</div>
              <div className="text-[22px] font-normal">{formatMoney(overview?.closing_balance)}</div>
            </SunoSolidKpi>
            <SunoSolidKpi bg="#6fb3e0" icon={<Clock className="w-8 h-8" />}>
              <div className="text-[13px]">Đầu kỳ</div>
              <div className="text-[22px] font-normal">{formatMoney(overview?.opening_balance)}</div>
            </SunoSolidKpi>
            <SunoSolidKpi bg="#d53f40" icon={<ArrowDownCircle className="w-8 h-8" />}>
              <div className="text-[13px]">Thu</div>
              <div className="text-[22px] font-normal">{formatMoney(overview?.total_income)}</div>
            </SunoSolidKpi>
            <SunoSolidKpi bg="#e8b110" icon={<ArrowUpCircle className="w-8 h-8" />}>
              <div className="text-[13px]">Chi</div>
              <div className="text-[22px] font-normal">{formatMoney(overview?.total_expense)}</div>
            </SunoSolidKpi>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="suno-widget">
                <div className="suno-widget-header suno-widget-header-flat text-[14px] font-bold text-[#555]">
                  DÒNG TIỀN THEO SỔ
                </div>
                <table className="suno-table">
                  <thead>
                    <tr>
                      <th>Sổ quỹ</th>
                      <th className="text-right">Đầu kỳ</th>
                      <th className="text-right">Thu</th>
                      <th className="text-right">Chi</th>
                      <th className="text-right">Tồn cuối</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="font-semibold">Tiền mặt</td>
                      <td className="text-right">{formatMoney(overview?.by_method.cash.opening)}</td>
                      <td className="text-right text-[#3c763d]">{formatMoney(overview?.by_method.cash.income)}</td>
                      <td className="text-right text-[#f0ad4e]">({formatMoney(overview?.by_method.cash.expense)})</td>
                      <td className="text-right font-bold">{formatMoney(overview?.by_method.cash.closing)}</td>
                    </tr>
                    <tr>
                      <td className="font-semibold">Tài khoản / Thẻ</td>
                      <td className="text-right">{formatMoney(overview?.by_method.account.opening)}</td>
                      <td className="text-right text-[#3c763d]">{formatMoney(overview?.by_method.account.income)}</td>
                      <td className="text-right text-[#f0ad4e]">({formatMoney(overview?.by_method.account.expense)})</td>
                      <td className="text-right font-bold">{formatMoney(overview?.by_method.account.closing)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="suno-widget">
                <div className="suno-widget-header suno-widget-header-flat text-[14px] font-bold text-[#555]">
                  PHẢI THU / PHẢI TRẢ
                </div>
                <div className="p-3 space-y-2 text-[13px]">
                  <div className="flex justify-between">
                    <span>Khoản phải thu (Khách nợ)</span>
                    <strong className="text-[#3c763d]">{formatMoney(overview?.receivables)} đ</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Khoản phải trả (Nợ NCC)</span>
                    <strong className="text-[#d15b47]">{formatMoney(overview?.payables)} đ</strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="suno-widget">
              <div className="suno-widget-header suno-widget-header-flat text-[14px] font-bold text-[#555]">
                DÒNG TIỀN THEO HẠNG MỤC
              </div>
              <div className="p-3 space-y-3 text-[13px]">
                <div>
                  <div className="font-bold text-[#3c763d] mb-1.5">Thu</div>
                  {(overview?.income_by_category ?? []).length === 0 ? (
                    <div className="text-[#999] text-[12px]">Chưa có khoản thu.</div>
                  ) : (
                    overview!.income_by_category.map((c) => (
                      <div key={c.category} className="flex justify-between py-1 border-b border-[#f0f0f0]">
                        <span>{c.label}</span>
                        <strong className="text-[#3c763d]">{formatMoney(c.amount)}</strong>
                      </div>
                    ))
                  )}
                </div>
                <div>
                  <div className="font-bold text-[#d15b47] mb-1.5">Chi</div>
                  {(overview?.expense_by_category ?? []).length === 0 ? (
                    <div className="text-[#999] text-[12px]">Chưa có khoản chi.</div>
                  ) : (
                    overview!.expense_by_category.map((c) => (
                      <div key={c.category} className="flex justify-between py-1 border-b border-[#f0f0f0]">
                        <span>{c.label}</span>
                        <strong className="text-[#d15b47]">{formatMoney(c.amount)}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TABS 2, 3, 4: THU / CHI / SỔ QUỸ */}
      {tab !== 'overview' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadList()}
                placeholder="Nhập mã hóa đơn hoặc ghi chú để tìm kiếm"
                className="suno-input min-w-[230px]"
              />
              <button type="button" onClick={() => void loadList()} className="suno-btn suno-btn-primary">
                <Search className="w-3.5 h-3.5" /> Tìm kiếm
              </button>
              <SunoDateRangeBar from={from} to={to} onChange={(nf, nt) => { setFrom(nf); setTo(nt); setPage(1); }} />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {tab === 'income' && (
                <button type="button" onClick={() => openModal('income')} className="suno-btn suno-btn-primary">
                  <Plus className="w-3.5 h-3.5" /> Tạo phiếu thu
                </button>
              )}
              {tab === 'expense' && (
                <>
                  <button type="button" onClick={() => openModal('expense')} className="suno-btn suno-btn-primary">
                    <Plus className="w-3.5 h-3.5" /> Tạo phiếu chi
                  </button>
                  <button type="button" onClick={() => openModal('cost')} className="suno-btn suno-btn-warning">
                    <Plus className="w-3.5 h-3.5" /> Tạo chi phí
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  exportRowsToExcel(
                    txs.map((t) => ({
                      'Ngày': t.tx_date,
                      'Mã phiếu': t.tx_code,
                      'Loại': t.tx_type === 'income' ? 'Thu' : 'Chi',
                      'Hạng mục': CASHBOOK_CATEGORIES[t.category] ?? t.category,
                      'Hình thức': t.payment_method,
                      'Số tiền': t.amount,
                      'Nhân viên': t.user_name || '',
                      'Ghi chú': t.description,
                    })),
                    `so-quy-${tab}-${from}-${to}.xlsx`,
                    'SoQuy'
                  )
                }
                className="suno-btn suno-btn-success"
              >
                <Download className="w-3.5 h-3.5" /> Xuất excel
              </button>
            </div>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Mã phiếu</th>
                  <th className="text-right">Số tiền</th>
                  <th>Nhân viên</th>
                  <th>
                    <select value={methodFilter} onChange={(e) => { setMethodFilter(e.target.value); setPage(1); }} className="suno-select suno-select-sm font-normal">
                      <option value="all">--Hình thức--</option>
                      <option value="cash">Tiền mặt</option>
                      <option value="transfer">Chuyển khoản</option>
                      <option value="card">Thẻ</option>
                    </select>
                  </th>
                  <th>
                    <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="suno-select suno-select-sm font-normal">
                      <option value="">--Loại phiếu--</option>
                      {Object.entries(CASHBOOK_CATEGORIES).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </th>
                  <th>Ghi chú</th>
                  <th className="w-12 text-center" />
                </tr>
              </thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.id}>
                    <td>{t.tx_date}</td>
                    <td className="font-semibold text-[#428bca]">{t.tx_code}</td>
                    <td className={`text-right font-bold ${t.tx_type === 'income' ? 'text-[#3c763d]' : 'text-[#d15b47]'}`}>
                      {t.tx_type === 'income' ? '+' : '-'}{formatMoney(t.amount)}
                    </td>
                    <td>{t.user_name || '—'}</td>
                    <td>{t.payment_method === 'cash' ? 'Tiền mặt' : t.payment_method === 'transfer' ? 'CK' : 'Thẻ'}</td>
                    <td>{CASHBOOK_CATEGORIES[t.category] ?? t.category}</td>
                    <td>{t.description}</td>
                    <td className="text-center">
                      {!t.reference_id && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!confirm(`Xóa phiếu ${t.tx_code}?`)) return;
                            try {
                              await apiFetch(`/api/cashbook/${t.id}`, { method: 'DELETE' });
                              void loadList();
                            } catch (err) {
                              setMsg(err instanceof ApiError ? err.message : 'Không thể xóa.');
                            }
                          }}
                          className="text-[#dd5a43] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {txs.length === 0 && (
                  <tr><td colSpan={8} className="text-center py-8 text-[#999]">Không có chứng từ thu chi nào.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <SunoPaginationFooter
            page={page}
            limit={limit}
            total={total}
            onPageChange={setPage}
            onLimitChange={(l) => { setLimit(l); setPage(1); }}
            left={
              <>
                <span>Tổng thu: <strong className="text-[#3c763d]">{formatMoney(summary.total_income)} đ</strong></span>
                <span>Tổng chi: <strong className="text-[#d15b47]">{formatMoney(summary.total_expense)} đ</strong></span>
              </>
            }
          />
        </div>
      )}

      {/* Voucher Modal */}
      {modalType && (
        <SunoModal
          title={modalType === 'income' ? 'Tạo phiếu thu' : modalType === 'cost' ? 'Tạo chi phí vận hành' : 'Tạo phiếu chi'}
          onClose={() => setModalType(null)}
          maxWidth="max-w-md"
          footer={
            <>
              <button type="button" onClick={() => setModalType(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void submitVoucher()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div>
              <label className="block font-semibold mb-1">Loại phiếu</label>
              <select value={formCat} onChange={(e) => setFormCat(e.target.value)} className="suno-select w-full">
                {(modalType === 'income' ? INCOME_CATS : EXPENSE_CATS).map((k) => (
                  <option key={k} value={k}>{CASHBOOK_CATEGORIES[k] ?? k}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-4 items-center">
              <span className="font-semibold">Hình thức:</span>
              {(['cash', 'transfer', 'card'] as const).map((m) => (
                <label key={m} className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" checked={formMethod === m} onChange={() => setFormMethod(m)} />
                  {m === 'cash' ? 'Tiền mặt' : m === 'transfer' ? 'CK' : 'Thẻ'}
                </label>
              ))}
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày</label>
              <input type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Số tiền (VNĐ)</label>
              <input type="number" min={0} value={formAmount} onChange={(e) => setFormAmount(Number(e.target.value) || 0)} className="suno-input w-full text-right font-bold" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ghi chú / Nội dung</label>
              <textarea rows={2} value={formDesc} onChange={(e) => setFormDesc(e.target.value)} className="w-full border border-[#d5d5d5] rounded-[3px] p-2" />
            </div>
          </div>
        </SunoModal>
      )}
    </div>
  );
}
