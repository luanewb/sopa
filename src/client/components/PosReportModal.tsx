import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Download,
  MinusCircle,
  PlusCircle,
  Printer,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import type { Order, OrderDetail } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { formatMoney, getQuickRange, todayDateInput } from './SunoUI';

interface ReportSummary {
  sale_count: number;
  return_count: number;
  total_sales: number;
  total_returns: number;
  total_debt: number;
  items_sold: number;
  items_returned: number;
  cash_sales: number;
  transfer_sales: number;
  card_sales: number;
  cash_returns: number;
  transfer_returns: number;
}

interface StaffOption {
  id: string;
  full_name: string;
  role: string;
  is_active: number;
}

interface OrdersResponse {
  orders: Order[];
  total: number;
  page: number;
  limit: number;
  summary: Partial<ReportSummary>;
}

const EMPTY_SUMMARY: ReportSummary = {
  sale_count: 0,
  return_count: 0,
  total_sales: 0,
  total_returns: 0,
  total_debt: 0,
  items_sold: 0,
  items_returned: 0,
  cash_sales: 0,
  transfer_sales: 0,
  card_sales: 0,
  cash_returns: 0,
  transfer_returns: 0,
};

type PeriodPreset = 'today' | 'this_week' | 'this_month' | 'custom';

function formatVnDateTimeSec(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const vn = new Date(d.getTime() + 7 * 3600 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  const ss = String(vn.getUTCSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
}

function formatQty(val: number | undefined): string {
  const num = Number(val ?? 0);
  if (Number.isInteger(num)) return num.toLocaleString('vi-VN');
  return num.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

interface PosReportModalProps {
  onClose: () => void;
  onReprintOrder: (detail: OrderDetail) => void;
}

export default function PosReportModal({ onClose, onReprintOrder }: PosReportModalProps) {
  const today = todayDateInput();
  const [period, setPeriod] = useState<PeriodPreset>('today');
  const [fromDt, setFromDt] = useState(`${today}T00:00`);
  const [toDt, setToDt] = useState(`${today}T23:59`);
  const [staffId, setStaffId] = useState('');
  const [staffList, setStaffList] = useState<StaffOption[]>([]);

  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState<ReportSummary>(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pageInput, setPageInput] = useState('1');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [detailCache, setDetailCache] = useState<Record<string, OrderDetail>>({});
  const [loadingDetailIds, setLoadingDetailIds] = useState<Set<string>>(() => new Set());

  const resolveRange = useCallback(
    (p: PeriodPreset, fDt: string, tDt: string): { from: string; to: string } => {
      if (p === 'today') {
        const d = todayDateInput();
        return { from: d, to: d };
      }
      if (p === 'this_week') return getQuickRange('this_week');
      if (p === 'this_month') return getQuickRange('this_month');
      return { from: fDt, to: tDt };
    },
    []
  );

  const fetchReport = useCallback(
    async (
      targetPage: number,
      targetLimit: number,
      opts?: { period?: PeriodPreset; fromDt?: string; toDt?: string; staffId?: string }
    ) => {
      const p = opts?.period ?? period;
      const f = opts?.fromDt ?? fromDt;
      const t = opts?.toDt ?? toDt;
      const s = opts?.staffId ?? staffId;
      const range = resolveRange(p, f, t);

      const qs = new URLSearchParams({
        from: range.from,
        to: range.to,
        exclude_cancelled: '1',
        page: String(targetPage),
        limit: String(targetLimit),
      });
      if (s) qs.set('cashier_id', s);

      setLoading(true);
      setError('');
      try {
        const res = await apiFetch<OrdersResponse>(`/api/orders?${qs.toString()}`);
        setOrders(res.orders);
        setTotal(res.total);
        setPage(targetPage);
        setPageInput(String(targetPage));
        setSummary({
          ...EMPTY_SUMMARY,
          ...res.summary,
        });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Không tải được dữ liệu báo cáo.');
      } finally {
        setLoading(false);
      }
    },
    [fromDt, period, resolveRange, staffId, toDt]
  );

  useEffect(() => {
    apiFetch<{ users: StaffOption[] }>('/api/users/list-brief')
      .then((r) => setStaffList(r.users))
      .catch(() => {});
    void fetchReport(1, 10, { period: 'today', fromDt: `${today}T00:00`, toDt: `${today}T23:59`, staffId: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleExpand(orderId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      return next;
    });

    if (detailCache[orderId] || loadingDetailIds.has(orderId)) return;
    setLoadingDetailIds((prev) => new Set(prev).add(orderId));
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${orderId}`);
      setDetailCache((prev) => ({ ...prev, [orderId]: res.order }));
    } catch {
      // ignore inline
    } finally {
      setLoadingDetailIds((prev) => {
        const next = new Set(prev);
        next.delete(orderId);
        return next;
      });
    }
  }

  async function handleReprint(orderId: string) {
    const cached = detailCache[orderId];
    if (cached) {
      onReprintOrder(cached);
      return;
    }
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${orderId}`);
      setDetailCache((prev) => ({ ...prev, [orderId]: res.order }));
      onReprintOrder(res.order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được chi tiết đơn hàng để in.');
    }
  }

  async function handleExportExcel() {
    setExporting(true);
    setError('');
    try {
      const range = resolveRange(period, fromDt, toDt);
      const allOrders: Order[] = [];
      let curPage = 1;
      const chunk = 300;
      let totalCount = 0;

      while (true) {
        const qs = new URLSearchParams({
          from: range.from,
          to: range.to,
          exclude_cancelled: '1',
          page: String(curPage),
          limit: String(chunk),
        });
        if (staffId) qs.set('cashier_id', staffId);
        const res = await apiFetch<OrdersResponse>(`/api/orders?${qs.toString()}`);
        allOrders.push(...res.orders);
        totalCount = res.total;
        if (allOrders.length >= totalCount || res.orders.length === 0) break;
        curPage++;
      }

      const rows = allOrders.map((o) => ({
        Mã: o.order_code,
        Loại: o.order_type === 'return' ? 'Trả hàng' : 'Bán hàng',
        'Ngày bán': formatVnDateTimeSec(o.created_at),
        'Người bán': o.cashier_name || '',
        'Thu ngân': o.cashier_name || '',
        'Khách hàng': o.customer_name || '',
        'Số lượng': Number(o.item_qty ?? 0),
        'Thành tiền': o.subtotal,
        'Tổng tiền': o.total_amount,
      }));
      exportRowsToExcel(rows, `bao-cao-pos-${todayDateInput()}.xlsx`, 'BaoCaoPOS');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Xuất Excel thất bại.');
    } finally {
      setExporting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
  const pageNumbers: number[] = [];
  const startP = Math.max(1, page - 2);
  const endP = Math.min(totalPages, page + 2);
  for (let i = startP; i <= endP; i++) pageNumbers.push(i);

  const salesCollected = summary.cash_sales + summary.transfer_sales + summary.card_sales;
  const netCollected = salesCollected - summary.total_returns;

  const commitPageJump = () => {
    const parsed = Math.max(1, Math.min(totalPages, parseInt(pageInput, 10) || 1));
    setPageInput(String(parsed));
    if (parsed !== page) {
      void fetchReport(parsed, limit);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <div className="bg-white border border-[#d5d5d5] rounded-[3px] shadow-2xl w-[96vw] max-w-[1200px] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#e5e5e5] flex items-center justify-between shrink-0">
          <h3 className="text-[20px] font-normal text-[#555] m-0 leading-tight">Báo cáo</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[#999] hover:text-[#333] p-1 cursor-pointer bg-transparent border-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as PeriodPreset)}
              className="suno-select h-[34px] min-w-[140px]"
            >
              <option value="today">Hôm nay</option>
              <option value="this_week">Tuần này</option>
              <option value="this_month">Tháng này</option>
              <option value="custom">Theo khoảng thời gian</option>
            </select>

            {period === 'custom' && (
              <>
                <input
                  type="datetime-local"
                  value={fromDt}
                  onChange={(e) => setFromDt(e.target.value)}
                  className="suno-input h-[34px] text-[12.5px]"
                  aria-label="Từ thời điểm"
                />
                <input
                  type="datetime-local"
                  value={toDt}
                  onChange={(e) => setToDt(e.target.value)}
                  className="suno-input h-[34px] text-[12.5px]"
                  aria-label="Đến thời điểm"
                />
              </>
            )}

            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="suno-select h-[34px] min-w-[155px]"
            >
              <option value="">Tất cả nhân viên</option>
              {staffList.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchReport(1, limit)}
              className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[3px] bg-[#6fb3e0] hover:bg-[#4f99c6] text-white text-[13px] font-medium cursor-pointer border-0 disabled:opacity-60"
            >
              <Search className="w-3.5 h-3.5" />
              Xem
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[3px] bg-[#87b87f] hover:bg-[#6fa368] text-white text-[13px] font-medium cursor-pointer border-0 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Đang xuất...' : 'Xuất excel'}
            </button>
          </div>

          {error && (
            <div className="px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px]">
              {error}
            </div>
          )}

          {/* 6 Ace Infobox KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {[
              {
                label: 'Số đơn hàng',
                value: formatMoney(summary.sale_count),
                color: '#6fb3e0',
                icon: <ShoppingCart className="w-5 h-5" />,
              },
              {
                label: 'Hàng hóa bán',
                value: formatQty(summary.items_sold),
                color: '#6fb3e0',
                icon: <Barcode className="w-5 h-5" />,
              },
              {
                label: 'Tiền bán hàng',
                value: formatMoney(summary.total_sales),
                color: '#9abc32',
                icon: <DollarSign className="w-5 h-5" />,
              },
              {
                label: 'Đơn hàng trả',
                value: formatMoney(summary.return_count),
                color: '#e8b110',
                icon: <ShoppingCart className="w-5 h-5" />,
              },
              {
                label: 'Hàng hóa trả',
                value: formatQty(summary.items_returned),
                color: '#e8b110',
                icon: <Barcode className="w-5 h-5" />,
              },
              {
                label: 'Tiền trả hàng',
                value: formatMoney(summary.total_returns),
                color: '#f79263',
                icon: <DollarSign className="w-5 h-5" />,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="flex items-center gap-2.5 px-3 py-2.5 bg-white border border-dotted border-[#d8d8d8] min-w-0"
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white"
                  style={{ backgroundColor: card.color }}
                >
                  {card.icon}
                </div>
                <div className="min-w-0">
                  <div
                    className="text-[20px] font-normal leading-tight truncate"
                    style={{ color: card.color }}
                  >
                    {card.value}
                  </div>
                  <div className="text-[12.5px] text-[#555] truncate">{card.label}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Net Cash Summary Banner */}
          <div className="bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] px-3.5 py-2.5 rounded-[2px] text-[13.5px] flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <strong>Tiền thu về:</strong>{' '}
              <strong className="text-[#ff0000]">{formatMoney(netCollected)}</strong>
            </span>
            <span>
              Thu bán hàng : <span className="text-[#ff0000]">{formatMoney(salesCollected)}</span>{' '}
              ( Tiền mặt: <span className="text-[#ff0000]">{formatMoney(summary.cash_sales)}</span>
              {summary.transfer_sales > 0 && (
                <>
                  , CK:{' '}
                  <span className="text-[#ff0000]">{formatMoney(summary.transfer_sales)}</span>
                </>
              )}
              {summary.card_sales > 0 && (
                <>
                  , Thẻ: <span className="text-[#ff0000]">{formatMoney(summary.card_sales)}</span>
                </>
              )}{' '}
              )
            </span>
            <span>
              Chi trả hàng:{' '}
              <span className="text-[#ff0000]">{formatMoney(summary.total_returns)}</span>
            </span>
          </div>

          {/* 9-column Orders & Returns Table */}
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-[34px] text-center" />
                  <th>Mã</th>
                  <th>Ngày bán</th>
                  <th>Người bán</th>
                  <th>Thu ngân</th>
                  <th>Khách hàng</th>
                  <th className="text-right">Số lượng</th>
                  <th className="text-right">Thành tiền</th>
                  <th className="text-right">Tổng tiền</th>
                </tr>
              </thead>
              <tbody>
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-center text-[#888] py-8">
                      Đang tải báo cáo...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-center text-[#999] py-8">
                      Không có đơn hàng nào trong khoảng thời gian đã chọn.
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const isReturn = o.order_type === 'return';
                    const isExpanded = expandedIds.has(o.id);
                    const detail = detailCache[o.id];
                    const isLoadingDetail = loadingDetailIds.has(o.id);
                    const rowClass = isReturn ? 'text-[#e53935]' : '';
                    return (
                      <Fragment key={o.id}>
                        <tr className={rowClass}>
                          <td className="text-center">
                            <button
                              type="button"
                              onClick={() => void toggleExpand(o.id)}
                              className="text-[#428bca] hover:text-[#2b7dbc] bg-transparent border-0 p-0 inline-flex items-center justify-center cursor-pointer"
                              title={isExpanded ? 'Thu gọn' : 'Xem chi tiết'}
                            >
                              {isExpanded ? (
                                <MinusCircle className="w-4 h-4" />
                              ) : (
                                <PlusCircle className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="whitespace-nowrap">
                            <span className={isReturn ? 'font-medium' : 'font-normal'}>
                              {o.order_code}
                            </span>
                            {!isReturn && (
                              <button
                                type="button"
                                onClick={() => void handleReprint(o.id)}
                                title="In lại đơn hàng"
                                className="ml-2 text-[#428bca] hover:text-[#2b7dbc] bg-transparent border-0 p-0 inline-flex items-center align-middle cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                          <td className="whitespace-nowrap">{formatVnDateTimeSec(o.created_at)}</td>
                          <td>{o.cashier_name || ''}</td>
                          <td>{o.cashier_name || ''}</td>
                          <td>{o.customer_name || ''}</td>
                          <td className="text-right">{formatQty(o.item_qty)}</td>
                          <td className="text-right">{formatMoney(o.subtotal)}</td>
                          <td className="text-right font-medium">{formatMoney(o.total_amount)}</td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#f9fbfd]">
                            <td colSpan={9} className="p-2.5">
                              {isLoadingDetail || !detail ? (
                                <div className="text-[12px] text-[#777] px-2 py-1">
                                  Đang tải chi tiết sản phẩm...
                                </div>
                              ) : (
                                <div className="border border-[#d8e3ee] bg-white rounded-[2px] overflow-x-auto">
                                  <table className="w-full text-[12px] border-collapse">
                                    <thead>
                                      <tr className="bg-[#eef4f9] text-[#555]">
                                        <th className="px-2.5 py-1.5 text-left border-b border-[#d8e3ee]">
                                          Mã hàng
                                        </th>
                                        <th className="px-2.5 py-1.5 text-left border-b border-[#d8e3ee]">
                                          Hàng hóa
                                        </th>
                                        <th className="px-2.5 py-1.5 text-left border-b border-[#d8e3ee]">
                                          ĐVT
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right border-b border-[#d8e3ee]">
                                          SL
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right border-b border-[#d8e3ee]">
                                          Đơn giá
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right border-b border-[#d8e3ee]">
                                          Giảm giá
                                        </th>
                                        <th className="px-2.5 py-1.5 text-right border-b border-[#d8e3ee]">
                                          Thành tiền
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {detail.items.map((it) => (
                                        <tr key={it.id} className="border-t border-[#eee]">
                                          <td className="px-2.5 py-1.5 text-[#666]">
                                            {it.product_sku || '—'}
                                          </td>
                                          <td className="px-2.5 py-1.5 font-medium">
                                            {it.product_name || 'Sản phẩm'}
                                          </td>
                                          <td className="px-2.5 py-1.5">{it.unit_name}</td>
                                          <td className="px-2.5 py-1.5 text-right">
                                            {formatQty(it.quantity)}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right">
                                            {formatMoney(it.unit_price)}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right">
                                            {formatMoney(it.discount_amount)}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-right font-semibold">
                                            {formatMoney(it.line_total)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Footer Pagination (right-aligned) */}
          <div className="bg-[#eff3f8] border border-[#ddd] px-3 py-2 flex flex-wrap items-center justify-end gap-2 text-[12.5px]">
            <div className="inline-flex items-center border border-[#d5d5d5] bg-white rounded-[2px] overflow-hidden">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => void fetchReport(page - 1, limit)}
                className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed border-r border-[#e5e5e5] cursor-pointer bg-transparent"
                aria-label="Trang trước"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {pageNumbers.map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => void fetchReport(num, limit)}
                  className={`px-2.5 py-1 text-[12px] border-r border-[#e5e5e5] cursor-pointer ${
                    num === page
                      ? 'bg-[#6fb3e0] text-white font-bold'
                      : 'text-[#428bca] hover:bg-[#eef5fb] bg-white'
                  }`}
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => void fetchReport(page + 1, limit)}
                className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed cursor-pointer bg-transparent"
                aria-label="Trang sau"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 text-[#555]">
              <span>Trang</span>
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                onBlur={commitPageJump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitPageJump();
                  }
                }}
                className="w-[46px] h-[28px] border border-[#d5d5d5] rounded-[2px] bg-white text-center text-[12.5px] focus:outline-none focus:border-[#0b87c9]"
              />
              <span>/ {totalPages}</span>
            </div>

            <select
              value={limit}
              onChange={(e) => {
                const nextLimit = Number(e.target.value);
                setLimit(nextLimit);
                void fetchReport(1, nextLimit);
              }}
              className="suno-select suno-select-sm"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
