import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart2,
  DollarSign,
  RotateCcw,
  Gift,
  Download,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
} from 'lucide-react';
import {
  formatVatLabel,
  type Category,
  type ProfitReport,
  type Tt88Report,
  type VatReport,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import {
  exportRowsToExcel,
  exportTt88Workbook,
  exportVatReportToExcel,
} from '../lib/excel';
import {
  formatMoney,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoInfoboxCircle,
  todayDateInput,
} from '../components/SunoUI';

type ProfitView = 'time' | 'product' | 'store' | 'pnl' | 'tax';

export default function ReportsPage() {
  const { store } = useAuth();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState<ProfitView>(
    searchParams.get('view') === 'tax' ? 'tax' : 'time'
  );
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
  const [categoryId, setCategoryId] = useState('');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());
  const [showChart, setShowChart] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [vat, setVat] = useState<VatReport | null>(null);
  const [tt88, setTt88] = useState<Tt88Report | null>(null);
  const [taxSubTab, setTaxSubTab] = useState<'vat' | 's1' | 's2' | 's3' | 's6'>('vat');

  const loadProfit = useCallback(async () => {
    if (view === 'tax') return;
    const qs = new URLSearchParams({ view, granularity, from, to });
    if (categoryId) qs.set('category_id', categoryId);
    try {
      const r = await apiFetch<ProfitReport>(`/api/reports/profit?${qs.toString()}`);
      setProfit(r);
    } catch {
      // ignore
    }
  }, [categoryId, from, granularity, to, view]);

  const loadTax = useCallback(async () => {
    if (view !== 'tax') return;
    try {
      const [vRes, tRes] = await Promise.all([
        apiFetch<VatReport>(`/api/reports/vat?from=${from}&to=${to}`),
        apiFetch<Tt88Report>(`/api/reports/tt88?from=${from}&to=${to}`),
      ]);
      setVat(vRes);
      setTt88(tRes);
    } catch {
      // ignore
    }
  }, [from, to, view]);

  useEffect(() => {
    apiFetch<{ categories: Category[] }>('/api/categories').then((r) => setCategories(r.categories)).catch(() => {});
  }, []);

  useEffect(() => {
    void loadProfit();
    void loadTax();
  }, [loadProfit, loadTax]);

  const kpis = profit?.kpis;
  const maxVal = Math.max(1, ...(profit?.chart.map((c) => Math.max(c.revenue, c.profit)) ?? [1]));

  return (
    <div className="space-y-3">
      {/* Header Row with 5 inline radios (4 Suno + 1 Tax/TT88) */}
      <div className="flex flex-wrap items-center gap-4 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Lợi nhuận</h3>
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          {[
            { id: 'time' as const, label: 'Theo thời gian' },
            { id: 'product' as const, label: 'Theo hàng hóa' },
            { id: 'store' as const, label: 'Theo cửa hàng' },
            { id: 'pnl' as const, label: 'Báo cáo lãi lỗ' },
            { id: 'tax' as const, label: 'Thuế VAT & Sổ TT88' },
          ].map((r) => (
            <label key={r.id} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" checked={view === r.id} onChange={() => setView(r.id)} />
              <span className={r.id === 'tax' ? 'font-semibold text-[#2b7dbc]' : ''}>{r.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {view === 'time' && (
            <select value={granularity} onChange={(e) => setGranularity(e.target.value as typeof granularity)} className="suno-select">
              <option value="day">Theo ngày</option>
              <option value="week">Theo tuần</option>
              <option value="month">Theo tháng</option>
            </select>
          )}
          {view === 'product' && (
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="suno-select">
              <option value="">-- Tất cả nhóm hàng --</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <SunoDateRangeBar from={from} to={to} onChange={(nf, nt) => { setFrom(nf); setTo(nt); }} />
          {['time', 'product', 'store'].includes(view) && (
            <button type="button" onClick={() => setShowChart((v) => !v)} className="suno-btn suno-btn-primary">
              <BarChart2 className="w-3.5 h-3.5" /> {showChart ? 'Ẩn biểu đồ' : 'Xem biểu đồ'}
            </button>
          )}
        </div>

        <div className="flex gap-1.5">
          {view === 'tax' ? (
            <>
              <button
                type="button"
                disabled={!vat}
                onClick={() => vat && exportVatReportToExcel(vat)}
                className="suno-btn suno-btn-success"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Xuất Bảng kê VAT
              </button>
              <button
                type="button"
                disabled={!tt88}
                onClick={() => tt88 && exportTt88Workbook(tt88, store?.store_name ?? 'SOPA')}
                className="suno-btn suno-btn-primary"
              >
                <Download className="w-3.5 h-3.5" /> Xuất 4 Sổ TT88
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() =>
                profit &&
                exportRowsToExcel(
                  view === 'pnl'
                    ? (profit.pnl_rows ?? []).map((r) => ({
                        'Chỉ tiêu': r.label,
                        'Kỳ trước': r.previous,
                        'Kỳ này': r.current,
                        'Thay đổi (%)': r.change_pct ?? '',
                      }))
                    : profit.rows,
                  `loi-nhuan-${view}-${from}-${to}.xlsx`,
                  'LoiNhuan'
                )
              }
              className="suno-btn suno-btn-success"
            >
              <Download className="w-3.5 h-3.5" /> Xuất excel
            </button>
          )}
        </div>
      </div>

      {/* Views 1-3: 5 Ace Circular KPI Cards */}
      {['time', 'product', 'store'].includes(view) && (
        <>
          <div className="flex flex-wrap gap-2">
            <SunoInfoboxCircle circleColor="#e8b110" icon={<BarChart2 className="w-5 h-5" />} value={formatMoney(kpis?.revenue)} label="Doanh thu" />
            <SunoInfoboxCircle circleColor="#9abc32" icon={<DollarSign className="w-5 h-5" />} value={formatMoney(kpis?.gross_profit)} label="Lãi gộp" />
            <SunoInfoboxCircle circleColor="#d53f40" icon={<RotateCcw className="w-5 h-5" />} value={formatMoney(kpis?.returns)} label="Tiền trả hàng" />
            <SunoInfoboxCircle circleColor="#6fb3e0" icon={<DollarSign className="w-5 h-5" />} value={formatMoney(kpis?.cogs)} label="Tiền vốn" />
            <SunoInfoboxCircle circleColor="#d15b47" icon={<Gift className="w-5 h-5" />} value={formatMoney(kpis?.discounts)} label="Tiền giảm giá" />
          </div>

          {showChart && profit && profit.chart.length > 0 && (
            <div className="suno-widget p-3">
              <div className="flex items-end gap-2 h-[180px] overflow-x-auto pb-5 px-2">
                {profit.chart.map((pt) => (
                  <div key={pt.label} className="flex flex-col items-center flex-1 min-w-[40px] h-full justify-end">
                    <div className="flex items-end gap-0.5">
                      <div
                        className="w-3.5 bg-[#0b87c9]"
                        style={{ height: `${Math.max(2, (pt.revenue / maxVal) * 140)}px` }}
                        title={`Doanh thu: ${formatMoney(pt.revenue)}`}
                      />
                      <div
                        className="w-3.5 bg-[#9abc32]"
                        style={{ height: `${Math.max(2, (Math.max(0, pt.profit) / maxVal) * 140)}px` }}
                        title={`Lãi gộp: ${formatMoney(pt.profit)}`}
                      />
                    </div>
                    <span className="text-[10px] text-[#666] mt-1 whitespace-nowrap">{pt.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  {view === 'product' ? (
                    <>
                      <th>Mã hàng hóa</th>
                      <th>Tên hàng hóa</th>
                    </>
                  ) : (
                    <th>{view === 'time' ? 'Thời gian' : 'Cửa hàng'}</th>
                  )}
                  <th className="text-right">SL bán</th>
                  <th className="text-right">SL trả</th>
                  <th className="text-right">Giảm giá</th>
                  <th className="text-right">Doanh thu</th>
                  <th className="text-right">Trả hàng</th>
                  <th className="text-right">Vốn</th>
                  <th className="text-right">Lãi</th>
                </tr>
              </thead>
              <tbody>
                {(profit?.rows ?? []).length === 0 ? (
                  <tr><td colSpan={9} className="text-center py-8 text-[#999]">Không có dữ liệu lợi nhuận.</td></tr>
                ) : (
                  profit!.rows.map((r, i) => (
                    <tr key={i}>
                      {view === 'product' ? (
                        <>
                          <td>{r.product_sku}</td>
                          <td className="font-medium">{r.product_name}</td>
                        </>
                      ) : (
                        <td className="font-semibold text-[#428bca]">{r.label}</td>
                      )}
                      <td className="text-right">{r.qty_sold}</td>
                      <td className="text-right">{r.qty_returned}</td>
                      <td className="text-right">{formatMoney(Number(r.discount))}</td>
                      <td className="text-right">{formatMoney(Number(r.revenue))}</td>
                      <td className="text-right text-[#d15b47]">{formatMoney(Number(r.returns))}</td>
                      <td className="text-right">{formatMoney(Number(r.cogs))}</td>
                      <td className={`text-right font-bold ${Number(r.profit) < 0 ? 'text-[#d15b47]' : 'text-[#3c763d]'}`}>
                        {formatMoney(Number(r.profit))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* View 4: Exact 13-Row Suno Comparative P&L */}
      {view === 'pnl' && profit && (
        <div className="suno-table-wrap">
          <table className="suno-table">
            <thead>
              <tr>
                <th>Chỉ tiêu</th>
                <th className="text-right">Kỳ trước ({profit.prev_from} → {profit.prev_to})</th>
                <th className="text-right">Kỳ này ({profit.from} → {profit.to})</th>
                <th className="text-right w-36">Thay đổi (%)</th>
              </tr>
            </thead>
            <tbody>
              {(profit.pnl_rows ?? []).map((r) => (
                <tr key={r.code} className={r.is_bold ? 'bg-[#f5f9fc] font-bold' : ''}>
                  <td>{r.label}</td>
                  <td className="text-right">
                    {r.is_percent ? `${r.previous}%` : formatMoney(r.previous)}
                  </td>
                  <td className="text-right">
                    {r.is_percent ? `${r.current}%` : formatMoney(r.current)}
                  </td>
                  <td className="text-right">
                    {r.change_pct === null ? (
                      <span className="text-[#999]">—</span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          r.change_pct > 0 ? 'text-[#3c763d]' : r.change_pct < 0 ? 'text-[#d15b47]' : 'text-[#777]'
                        }`}
                      >
                        {r.change_pct > 0 && <TrendingUp className="w-3.5 h-3.5" />}
                        {r.change_pct < 0 && <TrendingDown className="w-3.5 h-3.5" />}
                        {r.change_pct}%
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* View 5: Thuế VAT & 4 Sổ kế toán TT88 (Preserved 100%) */}
      {view === 'tax' && (
        <div className="space-y-3">
          <div className="suno-tabs">
            {[
              { id: 'vat' as const, label: 'Bảng kê Thuế VAT' },
              { id: 's1' as const, label: 'S1-HKD Doanh thu' },
              { id: 's2' as const, label: 'S2-HKD Tồn kho' },
              { id: 's3' as const, label: 'S3-HKD Chi phí' },
              { id: 's6' as const, label: 'S6-HKD Quỹ tiền mặt' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTaxSubTab(t.id)}
                className={`suno-tab ${taxSubTab === t.id ? 'active' : ''}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {taxSubTab === 'vat' && vat && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="suno-widget">
                <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold">
                  VAT Đầu ra: {formatMoney(vat.total_output_vat)} đ
                </div>
                <table className="suno-table">
                  <thead><tr><th>Thuế suất</th><th className="text-right">Doanh thu</th><th className="text-right">Tiền thuế</th></tr></thead>
                  <tbody>
                    {vat.output_by_rate.map((r) => (
                      <tr key={r.vat_rate}>
                        <td>{formatVatLabel(r.vat_rate)}</td>
                        <td className="text-right">{formatMoney(r.taxable_amount)}</td>
                        <td className="text-right font-bold">{formatMoney(r.vat_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="suno-widget">
                <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold">
                  VAT Đầu vào: {formatMoney(vat.total_input_vat)} đ (Phải nộp: {formatMoney(vat.net_vat_payable)} đ)
                </div>
                <table className="suno-table">
                  <thead><tr><th>Thuế suất</th><th className="text-right">Giá trị mua</th><th className="text-right">Tiền thuế</th></tr></thead>
                  <tbody>
                    {vat.input_by_rate.map((r) => (
                      <tr key={r.vat_rate}>
                        <td>{formatVatLabel(r.vat_rate)}</td>
                        <td className="text-right">{formatMoney(r.taxable_amount)}</td>
                        <td className="text-right font-bold">{formatMoney(r.vat_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {taxSubTab === 's1' && tt88 && (
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead><tr><th>Ngày</th><th>Số CT</th><th>Diễn giải</th><th className="text-right">Doanh thu</th><th className="text-right">VAT</th></tr></thead>
                <tbody>
                  {tt88.s1_revenue.map((r, i) => (
                    <tr key={i}><td>{r.tx_date}</td><td>{r.order_code}</td><td>{r.description}</td><td className="text-right font-bold">{formatMoney(r.revenue)}</td><td className="text-right">{formatMoney(r.vat_amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {taxSubTab === 's2' && tt88 && (
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead><tr><th>Mã</th><th>Tên hàng</th><th className="text-right">Đầu kỳ</th><th className="text-right">Nhập</th><th className="text-right">Xuất</th><th className="text-right">Cuối kỳ</th><th className="text-right">Giá trị</th></tr></thead>
                <tbody>
                  {tt88.s2_inventory.map((r, i) => (
                    <tr key={i}><td>{r.sku}</td><td>{r.name}</td><td className="text-right">{r.opening_qty}</td><td className="text-right">{r.in_qty}</td><td className="text-right">{r.out_qty}</td><td className="text-right font-bold">{r.closing_qty}</td><td className="text-right">{formatMoney(r.closing_value)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {taxSubTab === 's3' && tt88 && (
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead><tr><th>Ngày</th><th>Số phiếu</th><th>Nội dung</th><th className="text-right">Số tiền</th></tr></thead>
                <tbody>
                  {tt88.s3_expenses.map((r, i) => (
                    <tr key={i}><td>{r.tx_date}</td><td>{r.tx_code}</td><td>{r.description}</td><td className="text-right font-bold text-[#d15b47]">{formatMoney(r.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {taxSubTab === 's6' && tt88 && (
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead><tr><th>Ngày</th><th>Số phiếu</th><th>Diễn giải</th><th className="text-right">Thu</th><th className="text-right">Chi</th><th className="text-right">Tồn quỹ</th></tr></thead>
                <tbody>
                  <tr className="bg-[#f5f9fc] font-semibold"><td colSpan={5}>Tồn đầu kỳ tiền mặt</td><td className="text-right">{formatMoney(tt88.opening_cash)}</td></tr>
                  {tt88.s6_cash.map((r, i) => (
                    <tr key={i}><td>{r.tx_date}</td><td>{r.tx_code}</td><td>{r.description}</td><td className="text-right text-[#3c763d]">{r.income ? formatMoney(r.income) : ''}</td><td className="text-right text-[#d15b47]">{r.expense ? formatMoney(r.expense) : ''}</td><td className="text-right font-bold">{formatMoney(r.balance)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
