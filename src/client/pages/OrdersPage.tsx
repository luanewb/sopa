import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Printer,
  RotateCcw,
  ReceiptText,
  Clock,
  X,
  FileCheck2,
} from 'lucide-react';
import type { Order, OrderDetail, Shift } from '../../shared/types';
import { ApiError, apiFetch, formatDateTime, formatVnd } from '../lib/api';
import ReceiptPrintModal from '../components/ReceiptPrintModal';

type DatePreset = 'today' | 'week' | 'month' | 'all';

function getDateKeyOffset(daysOffset: number): string {
  const vnNow = new Date(Date.now() + 7 * 3600 * 1000 + daysOffset * 86400 * 1000);
  return `${vnNow.getUTCFullYear()}-${String(vnNow.getUTCMonth() + 1).padStart(2, '0')}-${String(
    vnNow.getUTCDate()
  ).padStart(2, '0')}`;
}

export default function OrdersPage() {
  const [tab, setTab] = useState<'orders' | 'shifts'>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState({
    sale_count: 0,
    return_count: 0,
    total_sales: 0,
    total_returns: 0,
  });
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sale' | 'return'>('all');
  const [preset, setPreset] = useState<DatePreset>('today');

  const [printOrder, setPrintOrder] = useState<OrderDetail | null>(null);
  const [returnTarget, setReturnTarget] = useState<OrderDetail | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [refundMethod, setRefundMethod] = useState<'cash' | 'transfer'>('cash');
  const [returnNotes, setReturnNotes] = useState('');
  const [returning, setReturning] = useState(false);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('type', typeFilter);
      if (preset === 'today') {
        const d = getDateKeyOffset(0);
        params.set('from', d);
        params.set('to', d);
      } else if (preset === 'week') {
        params.set('from', getDateKeyOffset(-6));
        params.set('to', getDateKeyOffset(0));
      } else if (preset === 'month') {
        const today = getDateKeyOffset(0);
        params.set('from', `${today.slice(0, 7)}-01`);
        params.set('to', today);
      }
      const res = await apiFetch<{
        orders: Order[];
        summary: {
          sale_count: number;
          return_count: number;
          total_sales: number;
          total_returns: number;
        };
      }>(`/api/orders?${params.toString()}`);
      setOrders(res.orders);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được danh sách đơn hàng.');
    } finally {
      setLoading(false);
    }
  }, [query, typeFilter, preset]);

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ shifts: Shift[] }>('/api/shifts?limit=100');
      setShifts(res.shifts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được lịch sử ca.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'orders') {
      const t = setTimeout(() => void loadOrders(), 160);
      return () => clearTimeout(t);
    } else {
      void loadShifts();
    }
  }, [tab, loadOrders, loadShifts]);

  async function openPrint(orderId: string) {
    setError('');
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${orderId}`);
      setPrintOrder(res.order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được chi tiết hóa đơn.');
    }
  }

  async function openReturn(orderId: string) {
    setError('');
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${orderId}`);
      setReturnTarget(res.order);
      setReturnQtys({});
      setRefundMethod('cash');
      setReturnNotes('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được chi tiết hóa đơn.');
    }
  }

  async function handleIssueEinvoice(orderId: string) {
    setError('');
    setNotice('');
    setIssuingId(orderId);
    try {
      const res = await apiFetch<{ order: OrderDetail; message: string }>(
        `/api/orders/${orderId}/einvoice`,
        { method: 'POST' }
      );
      setNotice(res.message);
      setTimeout(() => setNotice(''), 4000);
      void loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể phát hành HĐĐT.');
    } finally {
      setIssuingId(null);
    }
  }

  async function submitReturn() {
    if (!returnTarget) return;
    const items = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([order_item_id, quantity]) => ({ order_item_id, quantity }));
    if (items.length === 0) {
      setError('Vui lòng nhập số lượng trả cho ít nhất 1 sản phẩm.');
      return;
    }

    setReturning(true);
    setError('');
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${returnTarget.id}/return`, {
        method: 'POST',
        body: JSON.stringify({
          items,
          refund_method: refundMethod,
          notes: returnNotes,
        }),
      });
      setReturnTarget(null);
      setPrintOrder(res.order);
      void loadOrders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lập phiếu trả hàng.');
    } finally {
      setReturning(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Đơn hàng & Ca làm việc</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tra cứu hóa đơn, in lại phiếu K80/K58, xử lý trả hàng và đối soát ca thu ngân.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setTab('orders')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'orders'
                ? 'bg-[#0088ff] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ReceiptText className="w-4 h-4" />
            Đơn hàng
          </button>
          <button
            onClick={() => setTab('shifts')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              tab === 'shifts'
                ? 'bg-[#0088ff] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Clock className="w-4 h-4" />
            Lịch sử ca
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700 font-medium">
          {notice}
        </div>
      )}

      {tab === 'orders' ? (
        <>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Tổng đơn bán</div>
              <div className="text-xl font-bold text-slate-900 mt-1">
                {summary.sale_count} đơn • {formatVnd(summary.total_sales)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Đơn trả hàng</div>
              <div className="text-xl font-bold text-red-600 mt-1">
                {summary.return_count} đơn • {formatVnd(summary.total_returns)}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Doanh thu thuần</div>
              <div className="text-xl font-bold text-emerald-700 mt-1">
                {formatVnd(summary.total_sales - summary.total_returns)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm mã đơn, tên khách hoặc SĐT..."
                className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { k: 'today', l: 'Hôm nay' },
                  { k: 'week', l: '7 ngày' },
                  { k: 'month', l: 'Tháng này' },
                  { k: 'all', l: 'Tất cả' },
                ] as { k: DatePreset; l: string }[]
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
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'sale' | 'return')}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="all">Tất cả loại đơn</option>
              <option value="sale">Hóa đơn bán</option>
              <option value="return">Phiếu trả hàng</option>
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Mã đơn</th>
                    <th className="px-4 py-3 font-semibold">Thời gian</th>
                    <th className="px-4 py-3 font-semibold">Khách hàng</th>
                    <th className="px-4 py-3 font-semibold">Thu ngân</th>
                    <th className="px-4 py-3 font-semibold text-right">Tổng tiền</th>
                    <th className="px-4 py-3 font-semibold">Trạng thái</th>
                    <th className="px-4 py-3 font-semibold">HĐĐT</th>
                    <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        Đang tải đơn hàng...
                      </td>
                    </tr>
                  ) : orders.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        Không có đơn hàng nào trong khoảng thời gian này.
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                          {o.order_code}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {formatDateTime(o.created_at)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {o.customer_name || <span className="text-slate-400">Khách lẻ</span>}
                        </td>
                        <td className="px-4 py-3 text-slate-600 text-xs">{o.cashier_name}</td>
                        <td
                          className={`px-4 py-3 text-right font-bold ${
                            o.order_type === 'return' ? 'text-red-600' : 'text-slate-900'
                          }`}
                        >
                          {o.order_type === 'return' ? '-' : ''}
                          {formatVnd(o.total_amount)}
                        </td>
                        <td className="px-4 py-3">
                          {o.order_type === 'return' ? (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-medium">
                              Trả hàng
                            </span>
                          ) : o.status === 'refunded' ? (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-medium">
                              Đã hoàn toàn bộ
                            </span>
                          ) : (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
                              Hoàn thành
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {o.order_type === 'sale' ? (
                            o.einvoice_status === 'issued' || o.einvoice_status === 'issued_sandbox' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">
                                  <FileCheck2 className="w-3 h-3" />
                                  #{o.einvoice_number}
                                  {o.einvoice_status === 'issued_sandbox' ? ' (Test)' : ''}
                                </span>
                                {o.einvoice_cqt_code && (
                                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                    {o.einvoice_cqt_code}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <button
                                onClick={() => handleIssueEinvoice(o.id)}
                                disabled={issuingId === o.id}
                                className="px-2 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[#0070d6] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {issuingId === o.id ? 'Đang xuất...' : 'Xuất HĐĐT'}
                              </button>
                            )
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          <button
                            onClick={() => openPrint(o.id)}
                            title="In lại hóa đơn"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            In
                          </button>
                          {o.order_type === 'sale' && o.status !== 'refunded' && (
                            <button
                              onClick={() => openReturn(o.id)}
                              title="Trả hàng / Hoàn tiền"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Trả
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Thu ngân</th>
                  <th className="px-4 py-3 font-semibold">Mở ca</th>
                  <th className="px-4 py-3 font-semibold">Đóng ca</th>
                  <th className="px-4 py-3 font-semibold text-right">Đầu ca</th>
                  <th className="px-4 py-3 font-semibold text-right">Doanh thu</th>
                  <th className="px-4 py-3 font-semibold text-right">Lý thuyết</th>
                  <th className="px-4 py-3 font-semibold text-right">Thực đếm</th>
                  <th className="px-4 py-3 font-semibold text-right">Chênh lệch</th>
                  <th className="px-4 py-3 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      Đang tải lịch sử ca...
                    </td>
                  </tr>
                ) : shifts.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                      Chưa có ca làm việc nào.
                    </td>
                  </tr>
                ) : (
                  shifts.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-slate-900">{s.user_name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(s.opened_at)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {s.closed_at ? formatDateTime(s.closed_at) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">{formatVnd(s.opening_cash)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#0070d6]">
                        {formatVnd(s.total_sales)}
                      </td>
                      <td className="px-4 py-3 text-right">{formatVnd(s.expected_cash)}</td>
                      <td className="px-4 py-3 text-right">
                        {s.actual_cash !== null ? formatVnd(s.actual_cash) : '—'}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          s.cash_diff === null
                            ? 'text-slate-400'
                            : s.cash_diff === 0
                            ? 'text-emerald-700'
                            : 'text-red-600'
                        }`}
                      >
                        {s.cash_diff === null ? '—' : formatVnd(s.cash_diff)}
                      </td>
                      <td className="px-4 py-3">
                        {s.status === 'open' ? (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                            Đang mở
                          </span>
                        ) : (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                            Đã chốt
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {printOrder && (
        <ReceiptPrintModal order={printOrder} onClose={() => setPrintOrder(null)} />
      )}

      {/* Return Modal */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Trả hàng từ hóa đơn {returnTarget.order_code}
              </h3>
              <button
                onClick={() => setReturnTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Sản phẩm</th>
                      <th className="px-3 py-2 text-center">Đã mua</th>
                      <th className="px-3 py-2 text-center">Đã trả</th>
                      <th className="px-3 py-2 text-center w-24">SL trả</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {returnTarget.items.map((it) => {
                      const key = `${it.product_id}::${it.unit_id ?? ''}`;
                      const returned = returnTarget.returned_quantities[key] ?? 0;
                      const maxReturn = Math.max(0, Number((it.quantity - returned).toFixed(4)));
                      return (
                        <tr key={it.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-900">
                              {it.product_name} ({it.unit_name})
                            </div>
                            <div className="text-xs text-slate-500">
                              {formatVnd(it.unit_price)} / {it.unit_name}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center">{it.quantity}</td>
                          <td className="px-3 py-2.5 text-center text-slate-500">{returned}</td>
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="number"
                              min={0}
                              max={maxReturn}
                              step="any"
                              disabled={maxReturn === 0}
                              value={returnQtys[it.id] ?? 0}
                              onChange={(e) =>
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [it.id]: Math.min(maxReturn, Math.max(0, Number(e.target.value) || 0)),
                                }))
                              }
                              className="w-20 text-center px-2 py-1 rounded border border-slate-300 text-sm disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Phương thức hoàn tiền
                  </label>
                  <select
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as 'cash' | 'transfer')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="cash">Tiền mặt (trừ két ca)</option>
                    <option value="transfer">Chuyển khoản</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Lý do trả hàng
                  </label>
                  <input
                    type="text"
                    value={returnNotes}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    placeholder="VD: Khách đổi loại khác..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setReturnTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                disabled={returning}
                onClick={submitReturn}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {returning ? 'Đang xử lý...' : 'Xác nhận trả hàng & hoàn tiền'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
