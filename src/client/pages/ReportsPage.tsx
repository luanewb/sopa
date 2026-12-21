import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Receipt,
  FileSpreadsheet,
  Download,
} from 'lucide-react';
import {
  CASHBOOK_CATEGORIES,
  formatVatLabel,
  type PnlReport,
  type Tt88Report,
  type VatReport,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, formatVnd } from '../lib/api';
import { exportTt88Workbook, exportVatReportToExcel } from '../lib/excel';

function dateKeyOffset(daysOffset: number): string {
  const vn = new Date(Date.now() + 7 * 3600 * 1000 + daysOffset * 86400 * 1000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(
    vn.getUTCDate()
  ).padStart(2, '0')}`;
}

export default function ReportsPage() {
  const { store } = useAuth();
  const [tab, setTab] = useState<'pnl' | 'vat' | 'tt88'>('pnl');
  const today = dateKeyOffset(0);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [pnl, setPnl] = useState<PnlReport | null>(null);
  const [vat, setVat] = useState<VatReport | null>(null);
  const [tt88, setTt88] = useState<Tt88Report | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      if (tab === 'pnl') {
        setPnl(await apiFetch<PnlReport>(`/api/reports/pnl${qs}`));
      } else if (tab === 'vat') {
        setVat(await apiFetch<VatReport>(`/api/reports/vat${qs}`));
      } else {
        setTt88(await apiFetch<Tt88Report>(`/api/reports/tt88${qs}`));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được báo cáo.');
    } finally {
      setLoading(false);
    }
  }, [tab, from, to]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  function applyPreset(preset: 'today' | 'week' | 'month' | 'prev_month') {
    if (preset === 'today') {
      const d = dateKeyOffset(0);
      setFrom(d);
      setTo(d);
    } else if (preset === 'week') {
      setFrom(dateKeyOffset(-6));
      setTo(dateKeyOffset(0));
    } else if (preset === 'month') {
      const d = dateKeyOffset(0);
      setFrom(`${d.slice(0, 7)}-01`);
      setTo(d);
    } else {
      const vn = new Date(Date.now() + 7 * 3600 * 1000);
      const y = vn.getUTCMonth() === 0 ? vn.getUTCFullYear() - 1 : vn.getUTCFullYear();
      const m = vn.getUTCMonth() === 0 ? 12 : vn.getUTCMonth();
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      setFrom(`${y}-${String(m).padStart(2, '0')}-01`);
      setTo(`${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    }
  }

  const maxDaily = Math.max(1, ...(pnl?.daily.map((d) => d.revenue) ?? [1]));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Báo cáo Lãi – Lỗ, Thuế VAT & Thông tư 88</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Tổng hợp doanh thu, giá vốn, chi phí, thuế VAT và xuất sổ sách kế toán Hộ kinh doanh.
        </p>
      </div>

      {/* Date range bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => applyPreset('today')}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Hôm nay
          </button>
          <button
            onClick={() => applyPreset('week')}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            7 ngày
          </button>
          <button
            onClick={() => applyPreset('month')}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Tháng này
          </button>
          <button
            onClick={() => applyPreset('prev_month')}
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Tháng trước
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm"
          />
          <span className="text-slate-400">→</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { k: 'pnl', l: 'Lãi – Lỗ (P&L)', icon: BarChart3 },
          { k: 'vat', l: 'Thuế VAT', icon: Receipt },
          { k: 'tt88', l: 'Sổ sách Thông tư 88', icon: FileSpreadsheet },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.k;
          return (
            <button
              key={t.k}
              onClick={() => setTab(t.k as typeof tab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                active
                  ? 'bg-[#0088ff] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.l}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-400">
          Đang tổng hợp báo cáo...
        </div>
      ) : tab === 'pnl' && pnl ? (
        <div className="space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Doanh thu thuần</div>
              <div className="text-xl font-bold text-[#0070d6] mt-1">{formatVnd(pnl.net_revenue)}</div>
              <div className="text-xs text-slate-400 mt-0.5">{pnl.order_count} đơn bán</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Giá vốn hàng bán</div>
              <div className="text-xl font-bold text-slate-800 mt-1">{formatVnd(pnl.cogs)}</div>
              <div className="text-xs text-slate-400 mt-0.5">
                Lãi gộp: {formatVnd(pnl.gross_profit)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Chi phí & Xuất hủy</div>
              <div className="text-xl font-bold text-red-600 mt-1">
                {formatVnd(pnl.operating_expenses + pnl.disposal_loss)}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                Hao hụt hủy: {formatVnd(pnl.disposal_loss)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Lợi nhuận ròng thực tế</div>
              <div
                className={`text-xl font-extrabold mt-1 ${
                  pnl.net_profit >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatVnd(pnl.net_profit)}
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                Biên lãi ròng:{' '}
                {pnl.net_revenue > 0
                  ? `${((pnl.net_profit / pnl.net_revenue) * 100).toFixed(1)}%`
                  : '0%'}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-4">Biểu đồ doanh thu theo ngày</h3>
              {pnl.daily.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">Chưa có doanh thu trong kỳ.</p>
              ) : (
                <div className="flex items-end gap-2 h-48 overflow-x-auto pb-2">
                  {pnl.daily.map((d) => {
                    const pct = Math.max(4, Math.round((Math.max(0, d.revenue) / maxDaily) * 100));
                    return (
                      <div
                        key={d.date}
                        className="flex-1 min-w-[34px] flex flex-col items-center gap-1 h-full justify-end"
                        title={`${d.date}: ${formatVnd(d.revenue)} (${d.orders} đơn)`}
                      >
                        <div className="text-[10px] font-semibold text-slate-600 whitespace-nowrap">
                          {d.revenue >= 1000000
                            ? `${(d.revenue / 1000000).toFixed(1)}tr`
                            : d.revenue >= 1000
                            ? `${Math.round(d.revenue / 1000)}k`
                            : d.revenue}
                        </div>
                        <div
                          className="w-full bg-[#0088ff] rounded-t-md transition-all"
                          style={{ height: `${pct}%` }}
                        />
                        <div className="text-[10px] text-slate-500 font-mono">
                          {d.date.slice(8)}/{d.date.slice(5, 7)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Bóc tách chi phí vận hành</h3>
              {pnl.expense_breakdown.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">Không có chi phí trong kỳ.</p>
              ) : (
                <div className="space-y-2.5 text-sm">
                  {pnl.expense_breakdown.map((e) => (
                    <div key={e.category} className="flex justify-between gap-2 pb-2 border-b border-slate-100">
                      <span className="text-slate-600">
                        {CASHBOOK_CATEGORIES[e.category] ?? e.category}
                      </span>
                      <span className="font-bold text-red-600">{formatVnd(e.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm text-slate-900">
              Top 10 sản phẩm bán chạy trong kỳ
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">#</th>
                    <th className="px-4 py-2.5 text-left">Sản phẩm</th>
                    <th className="px-4 py-2.5 text-right">SL bán (ĐV gốc)</th>
                    <th className="px-4 py-2.5 text-right">Doanh thu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pnl.top_products.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        Chưa có dữ liệu bán hàng.
                      </td>
                    </tr>
                  ) : (
                    pnl.top_products.map((p, idx) => (
                      <tr key={p.product_sku}>
                        <td className="px-4 py-2.5 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {p.product_name}{' '}
                          <span className="text-xs font-mono text-slate-400 font-normal">
                            ({p.product_sku})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">{p.qty_sold}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-[#0070d6]">
                          {formatVnd(p.revenue)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'vat' && vat ? (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              onClick={() => exportVatReportToExcel(vat)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Xuất Excel Bảng kê VAT
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Tổng VAT đầu ra (bán hàng)</div>
              <div className="text-xl font-bold text-[#0070d6] mt-1">
                {formatVnd(vat.total_output_vat)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">Tổng VAT đầu vào (nhập hàng)</div>
              <div className="text-xl font-bold text-emerald-700 mt-1">
                {formatVnd(vat.total_input_vat)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs text-slate-500">
                {vat.net_vat_payable >= 0 ? 'VAT dự kiến phải nộp' : 'VAT còn được khấu trừ'}
              </div>
              <div
                className={`text-xl font-extrabold mt-1 ${
                  vat.net_vat_payable >= 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {formatVnd(Math.abs(vat.net_vat_payable))}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
                Thuế VAT đầu ra theo mức thuế suất
              </div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-2 text-left">Thuế suất</th>
                    <th className="px-4 py-2 text-right">Doanh số</th>
                    <th className="px-4 py-2 text-right">Tiền thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vat.output_by_rate.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-400">
                        Chưa phát sinh VAT đầu ra.
                      </td>
                    </tr>
                  ) : (
                    vat.output_by_rate.map((r) => (
                      <tr key={r.vat_rate}>
                        <td className="px-4 py-2.5 font-semibold">{formatVatLabel(r.vat_rate)}</td>
                        <td className="px-4 py-2.5 text-right">{formatVnd(r.taxable_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-[#0070d6]">
                          {formatVnd(r.vat_amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
                Thuế VAT đầu vào theo mức thuế suất
              </div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-2 text-left">Thuế suất</th>
                    <th className="px-4 py-2 text-right">Tiền hàng</th>
                    <th className="px-4 py-2 text-right">Tiền thuế</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vat.input_by_rate.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-400">
                        Chưa phát sinh VAT đầu vào.
                      </td>
                    </tr>
                  ) : (
                    vat.input_by_rate.map((r) => (
                      <tr key={r.vat_rate}>
                        <td className="px-4 py-2.5 font-semibold">{formatVatLabel(r.vat_rate)}</td>
                        <td className="px-4 py-2.5 text-right">{formatVnd(r.taxable_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-bold text-emerald-700">
                          {formatVnd(r.vat_amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'tt88' && tt88 ? (
        <div className="space-y-5">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h3 className="font-bold text-blue-900">
                Trọn bộ 4 sổ kế toán Hộ kinh doanh (Thông tư 88/2021/TT-BTC)
              </h3>
              <p className="text-sm text-blue-800 mt-0.5">
                File Excel gồm 4 sheet chuẩn: <strong>S1-HKD</strong> (Doanh thu),{' '}
                <strong>S2-HKD</strong> (Hàng hóa), <strong>S3-HKD</strong> (Chi phí),{' '}
                <strong>S6-HKD</strong> (Quỹ tiền mặt) — sẵn sàng gửi kế toán hoặc cơ quan thuế.
              </p>
            </div>
            <button
              onClick={() => exportTt88Workbook(tt88, store?.store_name ?? 'SOPA')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm cursor-pointer shrink-0"
            >
              <Download className="w-4 h-4" />
              Xuất Excel TT88
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-[#0070d6]">S1-HKD • Doanh thu</div>
              <div className="text-lg font-bold text-slate-900 mt-1">
                {tt88.s1_revenue.length} dòng chứng từ
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-emerald-700">S2-HKD • Hàng hóa</div>
              <div className="text-lg font-bold text-slate-900 mt-1">
                {tt88.s2_inventory.length} mặt hàng
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-red-600">S3-HKD • Chi phí</div>
              <div className="text-lg font-bold text-slate-900 mt-1">
                {tt88.s3_expenses.length} phiếu chi
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-amber-700">S6-HKD • Quỹ tiền mặt</div>
              <div className="text-lg font-bold text-slate-900 mt-1">
                {tt88.s6_cash.length} giao dịch
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
