import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart2,
  ShoppingCart,
  RotateCcw,
  Truck,
  Tag,
  Barcode,
  PlayCircle,
  Rss,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import type { DashboardSummary } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { formatMoney, SunoSolidKpi } from '../components/SunoUI';

type PeriodKey = 'this_week' | 'last_week' | 'this_month' | 'last_month';

const PERIOD_LABELS: Record<PeriodKey, string> = {
  this_week: 'Tuần này',
  last_week: 'Tuần trước',
  this_month: 'Tháng này',
  last_month: 'Tháng trước',
};

function WeeklyComparisonChart({
  data,
}: {
  data: { day_label: string; this_week: number; last_week: number }[];
}) {
  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.this_week, d.last_week])
  );
  // Round up nicely for Y-axis ticks
  const stepCount = 4;
  const magnitude = Math.pow(10, Math.max(0, Math.floor(Math.log10(maxVal)) - 1));
  const niceMax = Math.max(stepCount * 1000, Math.ceil(maxVal / (magnitude * stepCount)) * magnitude * stepCount);

  const w = 460;
  const h = 210;
  const padL = 68;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(20, (groupW - 14) / 2);

  return (
    <div>
      <div className="flex items-center justify-center gap-5 text-[12px] mb-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 inline-block bg-[#0b87c9]" />
          Tuần này
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 inline-block bg-[#999999]" />
          Tuần trước
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[210px]">
        {Array.from({ length: stepCount + 1 }).map((_, idx) => {
          const val = (niceMax / stepCount) * idx;
          const y = padT + plotH - (val / niceMax) * plotH;
          return (
            <g key={idx}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="#e5e5e5" strokeWidth="1" />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10.5"
                fill="#555"
              >
                {formatMoney(val)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const cx = padL + i * groupW + groupW / 2;
          const hThis = (d.this_week / niceMax) * plotH;
          const hLast = (d.last_week / niceMax) * plotH;
          return (
            <g key={d.day_label}>
              <rect
                x={cx - barW - 1.5}
                y={padT + plotH - hThis}
                width={barW}
                height={Math.max(0, hThis)}
                fill="#0b87c9"
                stroke="#076496"
                strokeWidth="0.6"
              >
                <title>{`${d.day_label} (Tuần này): ${formatMoney(d.this_week)} đ`}</title>
              </rect>
              <rect
                x={cx + 1.5}
                y={padT + plotH - hLast}
                width={barW}
                height={Math.max(0, hLast)}
                fill="#a6a6a6"
                stroke="#7f7f7f"
                strokeWidth="0.6"
              >
                <title>{`${d.day_label} (Tuần trước): ${formatMoney(d.last_week)} đ`}</title>
              </rect>
              <text
                x={cx}
                y={h - 9}
                textAnchor="middle"
                fontSize="11.5"
                fill="#444"
              >
                {d.day_label}
              </text>
            </g>
          );
        })}
        <line x1={padL} x2={w - padR} y1={padT + plotH} y2={padT + plotH} stroke="#999" strokeWidth="1" />
      </svg>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<PeriodKey>('this_week');
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async (p: PeriodKey, refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardSummary>(
        `/api/dashboard/summary?period=${p}${refresh ? '&refresh=1' : ''}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được dữ liệu tổng quan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(period);
  }, [loadSummary, period]);

  const weekly = data?.weekly_comparison ?? [
    { day_label: 'T2', this_week: 0, last_week: 0 },
    { day_label: 'T3', this_week: 0, last_week: 0 },
    { day_label: 'T4', this_week: 0, last_week: 0 },
    { day_label: 'T5', this_week: 0, last_week: 0 },
    { day_label: 'T6', this_week: 0, last_week: 0 },
    { day_label: 'T7', this_week: 0, last_week: 0 },
    { day_label: 'CN', this_week: 0, last_week: 0 },
  ];

  return (
    <div className="space-y-4">
      {/* Section Heading */}
      <div>
        <div className="suno-dashboard-title flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart2 className="w-[18px] h-[18px]" />
            <span>Hoạt động hôm nay</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSummary(period, true)}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-normal bg-white border border-[#cccccc] rounded-[2px] text-[#333333] hover:bg-[#f5f5f5] disabled:opacity-60 cursor-pointer"
            title="Tính lại số liệu tổng quan"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>

        {error && (
          <div className="mb-3 p-2.5 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] rounded-[2px] text-[13px]">
            {error}
          </div>
        )}

        {/* Row 1: 4 Solid-Color KPI Boxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <SunoSolidKpi
            bg="#9abc32"
            icon={<BarChart2 className="w-9 h-9 stroke-[2]" />}
          >
            <div className="text-[13.5px] opacity-95">Tiền bán hàng</div>
            <div className="text-[22px] font-normal leading-tight mt-0.5">
              {loading && !data ? '...' : formatMoney(data?.today_sales)}
            </div>
          </SunoSolidKpi>

          <SunoSolidKpi
            bg="#6fb3e0"
            icon={<ShoppingCart className="w-9 h-9 stroke-[2]" />}
          >
            <div className="text-[13.5px]">
              Số đơn hàng:{' '}
              <Link to="/orders" className="underline text-white font-semibold hover:opacity-85">
                {data?.today_orders ?? 0}
              </Link>
            </div>
            <div className="text-[13.5px] mt-0.5">
              Số hàng hóa:{' '}
              <Link to="/orders" className="underline text-white font-semibold hover:opacity-85">
                {data?.today_items_sold ?? 0}
              </Link>
            </div>
          </SunoSolidKpi>

          <SunoSolidKpi
            bg="#d53f40"
            icon={<RotateCcw className="w-9 h-9 stroke-[2]" />}
          >
            <div className="text-[13.5px] opacity-95">Hàng khách trả</div>
            <div className="text-[22px] font-normal leading-tight mt-0.5">
              {formatMoney(data?.today_returns)}
            </div>
          </SunoSolidKpi>

          <SunoSolidKpi
            bg="#e8b110"
            icon={<Truck className="w-9 h-9 stroke-[2]" />}
          >
            <div className="text-[13.5px] font-semibold">
              Đơn đặt hàng:{' '}
              <Link to="/orders?channel=online" className="text-white underline">
                {data?.today_online_orders ?? 0}
              </Link>
            </div>
            <div className="text-[12.5px] mt-0.5 opacity-95">
              Xác nhận: {data?.today_online_confirmed ?? 0} | Giao hàng: {data?.today_online_shipping ?? 0}
            </div>
          </SunoSolidKpi>
        </div>
      </div>

      {/* Row 2: 3 Colored-Header Summary Cards inside light gray strip */}
      <div className="bg-[#f0f0f0] border border-[#e2e2e2] p-3">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Card 1: Hoạt động (Blue) */}
          <div className="border border-[#6fb3e0] bg-white rounded-[2px] flex flex-col">
            <div className="bg-[#6fb3e0] text-white px-3 py-1.5 flex items-center justify-between min-h-[38px]">
              <span className="inline-flex items-center gap-1.5 text-[15.5px]">
                <BarChart2 className="w-4 h-4" />
                Hoạt động
              </span>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodKey)}
                className="bg-[#428bca] text-white text-[12px] border border-[#357ebd] rounded-[2px] px-2 py-0.5 outline-none cursor-pointer"
                aria-label="Chọn kỳ hoạt động"
              >
                {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((k) => (
                  <option key={k} value={k}>
                    {PERIOD_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="p-3 space-y-1.5 text-[13px]">
              <div className="flex justify-between">
                <span>Tiền bán hàng</span>
                <Link to="/revenue" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.period_sales)}
                </Link>
              </div>
              {user?.role === 'admin' && (
                <div className="flex justify-between">
                  <span>Lãi gộp</span>
                  <Link to="/profit" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                    {formatMoney(data?.period_gross_profit)}
                  </Link>
                </div>
              )}
              <div className="flex justify-between">
                <span>Số đơn hàng</span>
                <Link to="/orders" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.period_orders)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Tiền bán hàng/Số đơn hàng</span>
                <span className="font-bold text-[#393939]">
                  {formatMoney(data?.period_avg_order)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Hàng khách trả</span>
                <Link to="/orders?type=return" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.period_returns)}
                </Link>
              </div>
            </div>
          </div>

          {/* Card 2: Thông tin kho (Amber) */}
          <div className="border border-[#e8b110] bg-white rounded-[2px] flex flex-col">
            <div className="bg-[#e8b110] text-white px-3 py-1.5 flex items-center gap-1.5 min-h-[38px] text-[15.5px]">
              <Tag className="w-4 h-4" />
              Thông tin kho
            </div>
            <div className="p-3 space-y-1.5 text-[13px]">
              <div className="flex justify-between">
                <span>Tồn kho lâu</span>
                <Link to="/stock?filter=slow_moving" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.slow_moving_count)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Hết hàng</span>
                <Link to="/stock?filter=out_of_stock" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.out_of_stock_count)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Sắp hết hàng</span>
                <Link to="/stock?filter=low_stock" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.low_stock_products)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Vượt định mức</span>
                <Link to="/stock?filter=over_stock" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.over_stock_count)}
                </Link>
              </div>
            </div>
          </div>

          {/* Card 3: Thông tin hàng hóa (Green) */}
          <div className="border border-[#9abc32] bg-white rounded-[2px] flex flex-col">
            <div className="bg-[#9abc32] text-white px-3 py-1.5 flex items-center gap-1.5 min-h-[38px] text-[15.5px]">
              <Barcode className="w-4 h-4" />
              Thông tin hàng hóa
            </div>
            <div className="p-3 space-y-1.5 text-[13px]">
              <div className="flex justify-between">
                <span>Hàng hóa/Chủng loại</span>
                <Link to="/products" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.total_products)} / {formatMoney(data?.total_categories)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Chưa có giá bán</span>
                <Link to="/products?filter=no_sell_price" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.no_sell_price_count)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Chưa có giá vốn</span>
                <Link to="/products?filter=no_cost_price" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.no_cost_price_count)}
                </Link>
              </div>
              <div className="flex justify-between">
                <span>Hàng chưa phân loại</span>
                <Link to="/products?filter=uncategorized" className="font-bold text-[#393939] underline hover:text-[#2b7dbc]">
                  {formatMoney(data?.uncategorized_count)}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: 3 Gray-Header Flat Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Weekly comparison bar chart */}
        <div className="suno-widget">
          <div className="suno-widget-header suno-widget-header-flat">
            <span className="inline-flex items-center gap-1.5">
              <BarChart2 className="w-4 h-4" />
              Biểu đồ doanh số tuần
            </span>
          </div>
          <div className="p-3">
            <WeeklyComparisonChart data={weekly} />
          </div>
        </div>

        {/* FEFO / Quick Guide Card */}
        <div className="suno-widget">
          <div className="suno-widget-header suno-widget-header-flat">
            <span className="inline-flex items-center gap-1.5">
              <PlayCircle className="w-4 h-4" />
              Thao tác & Tiện ích nhanh
            </span>
          </div>
          <div className="p-3 space-y-2 text-[13px]">
            {[
              { to: '/pos', label: 'Mở màn hình POS - Bán hàng' },
              { to: '/products', label: 'Import Excel Sapo & In mã vạch' },
              { to: '/purchases', label: 'Tạo phiếu nhập hàng NCC (Lô/HSD)' },
              { to: '/stock?tab=fefo', label: 'Kiểm tra hàng cận date (FEFO)' },
              { to: '/customers?tab=points', label: 'Cấu hình tích lũy điểm khách hàng' },
              ...(user?.role === 'admin'
                ? [
                    { to: '/profit?view=tax', label: 'Bảng kê Thuế VAT & Sổ kế toán TT88' },
                    { to: '/settings', label: 'Thiết lập VietQR, HĐĐT & Mẫu in' },
                  ]
                : []),
            ].map((item) => {
              const cls = 'flex items-center gap-2 text-[#428bca] hover:underline';
              const inner = (
                <>
                  <span className="w-4 h-3 bg-[#d15b47] text-white rounded-[2px] inline-flex items-center justify-center text-[8px] font-bold shrink-0">
                    ▶
                  </span>
                  <span>{item.label}</span>
                </>
              );
              return item.to === '/pos' ? (
                <a
                  key={item.label}
                  href="/pos"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cls}
                >
                  {inner}
                </a>
              ) : (
                <Link key={item.label} to={item.to} className={cls}>
                  {inner}
                </Link>
              );
            })}
          </div>
        </div>

        {/* Alerts & Top products */}
        <div className="suno-widget">
          <div className="suno-widget-header suno-widget-header-flat">
            <span className="inline-flex items-center gap-1.5">
              <Rss className="w-4 h-4" />
              Cảnh báo & Bán chạy tháng này
            </span>
          </div>
          <div className="p-3 space-y-2.5 text-[13px]">
            {(data?.expiring_batches_count ?? 0) > 0 && (
              <Link
                to="/stock?tab=fefo"
                className="flex items-center gap-2 p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] rounded-[2px] hover:opacity-90"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#f0ad4e]" />
                <span>
                  Có <strong>{data?.expiring_batches_count}</strong> lô hàng sắp hết hạn (≤ 30 ngày) hoặc đã hết hạn.
                </span>
              </Link>
            )}

            <div className="space-y-2">
              {(data?.top_products_month ?? []).length === 0 ? (
                <div className="text-[#888] py-4 text-center">Chưa có dữ liệu bán hàng tháng này.</div>
              ) : (
                data!.top_products_month.map((tp, idx) => (
                  <div key={idx} className="border-b border-[#f0f0f0] pb-1.5 last:border-b-0">
                    <div className="text-[#428bca] font-medium truncate">
                      {idx + 1}. {tp.product_name}
                    </div>
                    <div className="text-[12px] text-[#707070] flex justify-between">
                      <span>Đã bán: {tp.qty_sold}</span>
                      <span className="font-semibold text-[#393939]">{formatMoney(tp.revenue)} đ</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
