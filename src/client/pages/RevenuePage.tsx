import { useCallback, useEffect, useState } from 'react';
import {
  DollarSign,
  ShoppingCart,
  Download,
  BarChart2,
  RotateCcw,
} from 'lucide-react';
import type { Category, RevenueReport } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoInfoboxCircle,
  todayDateInput,
} from '../components/SunoUI';

interface StaffOption {
  id: string;
  full_name: string;
}

export default function RevenuePage() {
  const [view, setView] = useState<'time' | 'staff' | 'store' | 'product'>('staff');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());
  const [userId, setUserId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [showChart, setShowChart] = useState(false);

  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [data, setData] = useState<RevenueReport | null>(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ view, from, to });
    if (userId) qs.set('user_id', userId);
    if (categoryId) qs.set('category_id', categoryId);
    try {
      const r = await apiFetch<RevenueReport>(`/api/reports/revenue?${qs.toString()}`);
      setData(r);
    } catch {
      // ignore
    }
  }, [categoryId, from, to, userId, view]);

  useEffect(() => {
    apiFetch<{ users: StaffOption[] }>('/api/users/list-brief').then((r) => setStaff(r.users)).catch(() => {});
    apiFetch<{ categories: Category[] }>('/api/categories').then((r) => setCategories(r.categories)).catch(() => {});
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const kpis = data?.kpis;
  const maxSales = Math.max(1, ...(data?.chart.map((c) => c.sales) ?? [1]));

  return (
    <div className="space-y-3">
      {/* Header Row with 4 inline radios */}
      <div className="flex flex-wrap items-center gap-4 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Tiền bán hàng</h3>
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          {[
            { id: 'time' as const, label: 'Theo thời gian' },
            { id: 'staff' as const, label: 'Theo người bán' },
            { id: 'store' as const, label: 'Theo cửa hàng' },
            { id: 'product' as const, label: 'Theo hàng hóa' },
          ].map((r) => (
            <label key={r.id} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="radio" checked={view === r.id} onChange={() => setView(r.id)} />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SunoDateRangeBar
            from={from}
            to={to}
            onChange={(nf, nt) => { setFrom(nf); setTo(nt); }}
          />
          {view === 'time' && (
            <select value={userId} onChange={(e) => setUserId(e.target.value)} className="suno-select">
              <option value="">Tất cả nhân viên</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
          )}
          {view === 'product' && (
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="suno-select">
              <option value="">-- Tất cả nhóm hàng --</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button type="button" onClick={() => setShowChart((v) => !v)} className="suno-btn suno-btn-primary">
            <BarChart2 className="w-3.5 h-3.5" /> {showChart ? 'Ẩn biểu đồ' : 'Xem biểu đồ'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => data && exportRowsToExcel(data.rows, `doanh-so-${view}-${from}-${to}.xlsx`, 'DoanhSo')}
          className="suno-btn suno-btn-success"
        >
          <Download className="w-3.5 h-3.5" /> Xuất excel
        </button>
      </div>

      {/* 4 Ace Circular-Icon KPI Cards */}
      <div className="flex flex-wrap gap-2">
        <SunoInfoboxCircle circleColor="#6fb3e0" icon={<DollarSign className="w-5 h-5" />} value={formatMoney(kpis?.total_sales)} label="Tiền bán hàng" />
        <SunoInfoboxCircle
          circleColor="#428bca"
          icon={<ShoppingCart className="w-5 h-5" />}
          value={formatMoney(view === 'product' ? kpis?.items_sold : kpis?.order_count)}
          label={view === 'product' ? 'Hàng hóa bán' : 'Số đơn hàng'}
        />
        <SunoInfoboxCircle circleColor="#e8b110" icon={<DollarSign className="w-5 h-5" />} value={formatMoney(kpis?.total_returns)} label="Tiền trả hàng" />
        <SunoInfoboxCircle
          circleColor="#d53f40"
          icon={<RotateCcw className="w-5 h-5" />}
          value={formatMoney(view === 'product' ? kpis?.items_returned : kpis?.return_count)}
          label={view === 'product' ? 'Hàng hóa trả' : 'Đơn hàng trả'}
        />
      </div>

      {/* Breakdown strip on time view */}
      {view === 'time' && kpis && (
        <div className="px-3 py-2 bg-[#eff3f8] border border-[#dce4ec] text-[12.5px] flex flex-wrap gap-x-6 gap-y-1">
          <span>Tiền thu về: <strong className="text-[#0b87c9]">{formatMoney(kpis.total_sales - kpis.total_returns)} đ</strong></span>
          <span>Tiền mặt: <strong>{formatMoney(kpis.cash_collected)}</strong></span>
          <span>Chuyển khoản: <strong>{formatMoney(kpis.transfer_collected)}</strong></span>
          <span>Thẻ: <strong>{formatMoney(kpis.card_collected)}</strong></span>
        </div>
      )}

      {/* Optional inline chart */}
      {showChart && data && data.chart.length > 0 && (
        <div className="suno-widget p-3">
          <div className="flex items-end gap-1.5 h-[180px] overflow-x-auto pb-5 px-2">
            {data.chart.map((pt) => (
              <div key={pt.label} className="flex flex-col items-center flex-1 min-w-[28px] h-full justify-end">
                <div
                  className="w-full max-w-[32px] bg-[#0b87c9] rounded-t-[2px]"
                  style={{ height: `${Math.max(2, (pt.sales / maxSales) * 140)}px` }}
                  title={`${pt.label}: ${formatMoney(pt.sales)} đ`}
                />
                <span className="text-[10px] text-[#666] mt-1 whitespace-nowrap">{pt.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="suno-table-wrap">
        <table className="suno-table">
          <thead>
            {view === 'time' && (
              <tr>
                <th>Đơn hàng</th>
                <th>Ngày bán</th>
                <th>Thu ngân</th>
                <th>Khách hàng</th>
                <th className="text-right">SL</th>
                <th className="text-right">Thành tiền</th>
                <th className="text-right">Tổng tiền</th>
              </tr>
            )}
            {(view === 'staff' || view === 'store') && (
              <tr>
                <th>{view === 'staff' ? 'Người bán' : 'Cửa hàng'}</th>
                <th className="text-right">Tiền bán hàng</th>
                <th className="text-right">Số đơn hàng</th>
                <th className="text-right">Hàng hóa bán</th>
                <th className="text-right">Tiền trả hàng</th>
                <th className="text-right">Đơn hàng trả</th>
                <th className="text-right">Hàng hóa trả</th>
              </tr>
            )}
            {view === 'product' && (
              <tr>
                <th>Mã hàng hóa</th>
                <th>Tên hàng hóa</th>
                <th className="text-right">SL bán</th>
                <th className="text-right">Tiền bán hàng</th>
                <th className="text-right">SL trả</th>
                <th className="text-right">Tiền trả hàng</th>
              </tr>
            )}
          </thead>
          <tbody>
            {(data?.rows ?? []).length === 0 ? (
              <tr><td colSpan={7} className="text-center py-8 text-[#999]">Không có dữ liệu doanh số trong kỳ đã chọn.</td></tr>
            ) : (
              data!.rows.map((r, i) => {
                if (view === 'time') {
                  return (
                    <tr key={i}>
                      <td className="font-semibold text-[#428bca]">{r.order_code}</td>
                      <td>{formatVnDate(String(r.created_at), true)}</td>
                      <td>{r.staff_name}</td>
                      <td>{r.customer_name}</td>
                      <td className="text-right">{r.qty}</td>
                      <td className="text-right">{formatMoney(Number(r.subtotal))}</td>
                      <td className="text-right font-bold">{formatMoney(Number(r.total_amount))}</td>
                    </tr>
                  );
                }
                if (view === 'staff' || view === 'store') {
                  return (
                    <tr key={i}>
                      <td className="font-semibold text-[#428bca]">{view === 'staff' ? r.staff_name : r.store_name}</td>
                      <td className="text-right font-bold">{formatMoney(Number(r.sales))}</td>
                      <td className="text-right">{r.order_count}</td>
                      <td className="text-right">{r.items_sold}</td>
                      <td className="text-right text-[#d15b47]">{formatMoney(Number(r.returns))}</td>
                      <td className="text-right">{r.return_count}</td>
                      <td className="text-right">{r.items_returned}</td>
                    </tr>
                  );
                }
                return (
                  <tr key={i}>
                    <td>{r.product_sku}</td>
                    <td className="font-medium">{r.product_name}</td>
                    <td className="text-right">{r.qty_sold}</td>
                    <td className="text-right font-bold">{formatMoney(Number(r.sales))}</td>
                    <td className="text-right">{r.qty_returned}</td>
                    <td className="text-right text-[#d15b47]">{formatMoney(Number(r.returns))}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
