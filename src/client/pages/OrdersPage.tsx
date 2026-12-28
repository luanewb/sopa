import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Minus,
  Search,
  Download,
  Printer,
  Copy,
  Trash2,
  Monitor,
  ShoppingCart,
  ArrowLeft,
  RotateCcw,
  FileCheck,
  ChevronDown,
} from 'lucide-react';
import type { Order, OrderDetail } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoModal,
  SunoPaginationFooter,
  todayDateInput,
} from '../components/SunoUI';
import ReceiptPrintModal from '../components/ReceiptPrintModal';

interface StaffOption {
  id: string;
  full_name: string;
}

const WORKFLOW_LABELS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Lưu tạm', cls: 'suno-badge suno-badge-orange' },
  ordered: { label: 'Đã đặt', cls: 'suno-badge suno-badge-blue' },
  confirmed: { label: 'Xác nhận', cls: 'suno-badge suno-badge-blue' },
  shipping: { label: 'Giao hàng', cls: 'suno-badge suno-badge-orange' },
  completed: { label: 'Hoàn thành', cls: 'suno-badge suno-badge-green' },
  cancelled: { label: 'Đã hủy', cls: 'suno-badge suno-badge-red' },
};

export default function OrdersPage() {
  const { user, store } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams] = useSearchParams();

  const [channel, setChannel] = useState<'all' | 'pos' | 'online'>(() =>
    searchParams.get('channel') === 'online' ? 'online' : 'all'
  );
  const [orderFilter, setOrderFilter] = useState<'all' | 'deleted' | 'debt' | 'supplier_return'>('all');
  const [q, setQ] = useState('');
  const [cashierId, setCashierId] = useState('');
  const [workflowFilter, setWorkflowFilter] = useState('');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<{
    sale_count: number;
    return_count: number;
    total_sales: number;
    total_returns: number;
    total_debt: number;
    breakdown?: Record<string, number>;
  }>({ sale_count: 0, return_count: 0, total_sales: 0, total_returns: 0, total_debt: 0 });
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetail, setExpandedDetail] = useState<OrderDetail | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [printOrder, setPrintOrder] = useState<OrderDetail | null>(null);

  const [returnModalOrder, setReturnModalOrder] = useState<OrderDetail | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [refundMethod, setRefundMethod] = useState<'cash' | 'transfer'>('cash');
  const [returnNotes, setReturnNotes] = useState('');

  const [showQtyPop, setShowQtyPop] = useState(false);
  const [showMoneyPop, setShowMoneyPop] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgType, setMsgType] = useState<'success' | 'error'>('success');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ ids: string[]; codes: string[] } | null>(null);
  const [restoreInventoryOnDelete, setRestoreInventoryOnDelete] = useState(true);
  const [deleting, setDeleting] = useState(false);

  function openDeleteModal(ids: string[], codes: string[]) {
    setRestoreInventoryOnDelete(true);
    setDeleteTarget({ ids, codes });
  }
  const [cancelTarget, setCancelTarget] = useState<{ id: string; code: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const allSelected = orders.length > 0 && orders.every((o) => selectedIds.includes(o.id));
  const someSelected = orders.some((o) => selectedIds.includes(o.id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [allSelected, someSelected]);

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o.id));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        from,
        to,
        page: String(page),
        limit: String(limit),
      });
      if (q.trim()) qs.set('q', q.trim());
      if (channel !== 'all') qs.set('channel', channel);
      if (orderFilter !== 'all') qs.set('filter', orderFilter);
      if (cashierId) qs.set('cashier_id', cashierId);
      if (workflowFilter) qs.set('workflow_status', workflowFilter);
      if (searchParams.get('type') === 'return') qs.set('type', 'return');

      const res = await apiFetch<{
        orders: Order[];
        total: number;
        summary: typeof summary;
      }>(`/api/orders?${qs.toString()}`);
      setOrders(res.orders);
      setSelectedIds([]);
      setTotal(res.total);
      setSummary(res.summary);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [cashierId, channel, from, limit, orderFilter, page, q, searchParams, to, workflowFilter]);

  useEffect(() => {
    apiFetch<{ users: StaffOption[] }>('/api/users/list-brief')
      .then((r) => setStaff(r.users))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const openId = searchParams.get('open');
    if (openId) {
      void openDetail(openId);
    }
  }, [searchParams]);

  async function openDetail(id: string) {
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${id}`);
      setSelectedOrder(res.order);
      setNoteDraft(res.order.notes || '');
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Không tải được chi tiết đơn.');
    }
  }

  async function toggleExpand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedDetail(null);
      return;
    }
    setExpandedId(id);
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${id}`);
      setExpandedDetail(res.order);
    } catch {
      setExpandedDetail(null);
    }
  }

  async function handlePrint(id: string) {
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${id}`);
      setPrintOrder(res.order);
    } catch {
      // ignore
    }
  }

  async function handleUpdateStatus(id: string, nextStatus: string) {
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ workflow_status: nextStatus }),
      });
      if (selectedOrder?.id === id) setSelectedOrder(res.order);
      setMsgType('success');
      setMsg('Đã cập nhật trạng thái đơn hàng.');
      void loadOrders();
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Lỗi cập nhật trạng thái.');
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const res = await apiFetch<{ order: OrderDetail; message: string }>(
        `/api/orders/${cancelTarget.id}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ workflow_status: 'cancelled' }),
        }
      );
      if (selectedOrder?.id === cancelTarget.id) setSelectedOrder(res.order);
      setCancelTarget(null);
      setMsgType('success');
      setMsg(res.message);
      await loadOrders();
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Không thể hủy đơn hàng.');
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  }

  async function handleSaveNote() {
    if (!selectedOrder) return;
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${selectedOrder.id}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: noteDraft }),
      });
      setSelectedOrder(res.order);
      setMsgType('success');
      setMsg('Đã lưu ghi chú đơn hàng.');
      setTimeout(() => setMsg(''), 2500);
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu ghi chú.');
    }
  }

  async function handleIssueEinvoice(id: string) {
    try {
      const res = await apiFetch<{ order: OrderDetail; message: string }>(
        `/api/orders/${id}/einvoice`,
        { method: 'POST' }
      );
      if (selectedOrder?.id === id) setSelectedOrder(res.order);
      setMsgType('success');
      setMsg(res.message);
      void loadOrders();
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Lỗi xuất HĐĐT.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleteTarget.ids.length === 0) return;
    setDeleting(true);
    try {
      const res =
        deleteTarget.ids.length === 1
          ? await apiFetch<{ message: string }>(
              `/api/orders/${deleteTarget.ids[0]}?restore_inventory=${restoreInventoryOnDelete ? '1' : '0'}`,
              {
                method: 'DELETE',
              }
            )
          : await apiFetch<{ message: string }>('/api/orders/bulk-delete', {
              method: 'POST',
              body: JSON.stringify({
                ids: deleteTarget.ids,
                restore_inventory: restoreInventoryOnDelete,
              }),
            });
      const deletedSet = new Set(deleteTarget.ids);
      setDeleteTarget(null);
      setSelectedIds([]);
      if (selectedOrder && deletedSet.has(selectedOrder.id)) {
        setSelectedOrder(null);
      }
      if (expandedId && deletedSet.has(expandedId)) {
        setExpandedId(null);
        setExpandedDetail(null);
      }
      setMsgType('success');
      setMsg(res.message);
      await loadOrders();
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Không thể xóa đơn hàng.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  function openReturnModal(order: OrderDetail) {
    const initial: Record<string, number> = {};
    for (const it of order.items) {
      const key = `${it.product_id}::${it.unit_id ?? ''}`;
      const returned = order.returned_quantities[key] ?? 0;
      const remain = Math.max(0, it.quantity - returned);
      if (remain > 0) initial[it.id] = 0;
    }
    setReturnQtys(initial);
    setReturnNotes('');
    setReturnModalOrder(order);
  }

  async function submitReturn() {
    if (!returnModalOrder) return;
    const items = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([order_item_id, quantity]) => ({ order_item_id, quantity }));
    if (items.length === 0) {
      setMsgType('error');
      setMsg('Vui lòng nhập số lượng trả cho ít nhất 1 mặt hàng.');
      return;
    }
    try {
      const res = await apiFetch<{ order: OrderDetail; message: string }>(
        `/api/orders/${returnModalOrder.id}/return`,
        {
          method: 'POST',
          body: JSON.stringify({ items, refund_method: refundMethod, notes: returnNotes }),
        }
      );
      setReturnModalOrder(null);
      setSelectedOrder(null);
      setPrintOrder(res.order);
      setMsgType('success');
      setMsg(res.message);
      void loadOrders();
    } catch (err) {
      setMsgType('error');
      setMsg(err instanceof ApiError ? err.message : 'Lỗi tạo phiếu trả hàng.');
    }
  }

  function handleExportExcel() {
    exportRowsToExcel(
      orders.map((o) => ({
        'Mã phiếu': o.order_code,
        'Ngày bán': formatVnDate(o.created_at, true),
        'Loại': o.order_type === 'return' ? 'Trả hàng' : 'Bán hàng',
        'Khách hàng': o.customer_name || 'Khách lẻ',
        'Thu ngân': o.cashier_name || '',
        'Trạng thái': WORKFLOW_LABELS[o.workflow_status ?? 'completed']?.label ?? 'Hoàn thành',
        'Tổng tiền': o.total_amount,
        'Nợ': o.debt_amount,
        'HĐĐT': o.einvoice_number || '',
      })),
      `don-hang-${from}-${to}.xlsx`,
      'DonHang'
    );
  }

  const cancelModal = cancelTarget ? (
    <SunoModal
      title="Xác nhận hủy đơn hàng"
      onClose={() => {
        if (!cancelling) setCancelTarget(null);
      }}
      maxWidth="max-w-md"
      footer={
        <>
          <button
            type="button"
            disabled={cancelling}
            onClick={() => setCancelTarget(null)}
            className="suno-btn suno-btn-default"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={cancelling}
            onClick={() => void handleConfirmCancel()}
            className="suno-btn suno-btn-danger"
          >
            {cancelling ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
          </button>
        </>
      }
    >
      <div className="space-y-2 text-[13px] text-[#333]">
        <p>
          Bạn có chắc muốn hủy đơn hàng <strong className="text-[#428bca]">{cancelTarget.code}</strong>?
        </p>
        <p className="text-[#666] text-[12.5px]">
          Đơn hàng sẽ chuyển sang trạng thái <strong>Đã hủy</strong> và vẫn được lưu trong danh sách
          để Admin kiểm tra. Hệ thống sẽ tự hoàn lại tồn kho, xóa phiếu thu/chi liên quan và cập
          nhật lại công nợ/điểm tích lũy của khách hàng.
        </p>
      </div>
    </SunoModal>
  ) : null;

  const deleteModal = deleteTarget ? (
    <SunoModal
      title="Xác nhận xóa đơn hàng"
      onClose={() => {
        if (!deleting) setDeleteTarget(null);
      }}
      maxWidth="max-w-md"
      footer={
        <>
          <button
            type="button"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
            className="suno-btn suno-btn-default"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
            className="suno-btn suno-btn-danger"
          >
            {deleting ? 'Đang xóa...' : 'Xóa vĩnh viễn'}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[13px] text-[#333]">
        <p>
          Bạn có chắc muốn xóa vĩnh viễn <strong>{deleteTarget.ids.length}</strong> đơn hàng sau?
        </p>
        <div className="p-2 bg-[#f9f9f9] border border-[#e5e5e5] rounded-[2px] text-[12.5px] font-medium text-[#428bca] break-words">
          {deleteTarget.codes.slice(0, 10).join(', ')}
          {deleteTarget.codes.length > 10 && ` và ${deleteTarget.codes.length - 10} đơn khác`}
        </div>
        <div className="space-y-2 p-2.5 bg-[#fcfcfc] border border-[#e5e5e5] rounded-[2px]">
          <div className="text-[12.5px] font-semibold text-[#555]">Xử lý tồn kho hàng hóa:</div>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name="restoreInventoryOnDelete"
              checked={restoreInventoryOnDelete}
              disabled={deleting}
              onChange={() => setRestoreInventoryOnDelete(true)}
              className="mt-0.5 cursor-pointer"
            />
            <span>
              <strong className="block text-[#333]">Cho hàng hóa về kho</strong>
              <span className="block text-[12px] text-[#666]">
                Hoàn lại số lượng sản phẩm của đơn hàng vào tồn kho.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="radio"
              name="restoreInventoryOnDelete"
              checked={!restoreInventoryOnDelete}
              disabled={deleting}
              onChange={() => setRestoreInventoryOnDelete(false)}
              className="mt-0.5 cursor-pointer"
            />
            <span>
              <strong className="block text-[#333]">Không cho hàng hóa về kho</strong>
              <span className="block text-[12px] text-[#666]">
                Giữ nguyên tồn kho hiện tại, chỉ xóa đơn hàng khỏi dữ liệu.
              </span>
            </span>
          </label>
          <div className="text-[11.5px] text-[#777] pt-1 border-t border-[#eee]">
            Lưu ý: Với đơn đã ở trạng thái &quot;Đã hủy&quot;, hàng hóa đã được hoàn về kho lúc hủy
            nên sẽ không cộng thêm tồn kho.
          </div>
        </div>
        <p className="text-[#a94442] text-[12.5px]">
          Thao tác này không thể hoàn tác. Hệ thống sẽ{' '}
          {restoreInventoryOnDelete ? 'hoàn lại tồn kho, ' : 'giữ nguyên tồn kho, '}xóa phiếu
          thu/chi liên quan và tính lại công nợ/điểm tích lũy của khách hàng.
        </p>
      </div>
    </SunoModal>
  ) : null;

  // ===== 2-COLUMN ORDER DETAIL VIEW (Suno #/order/edit/{id}) =====
  if (selectedOrder) {
    const wf = WORKFLOW_LABELS[selectedOrder.workflow_status ?? 'completed'] ?? WORKFLOW_LABELS.completed;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title">
            Đơn hàng » <span className="font-semibold">{selectedOrder.order_code}</span>{' '}
            <span className={`${wf.cls} ml-2`}>{wf.label}</span>
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedOrder.order_type === 'sale' && selectedOrder.status !== 'cancelled' && (
              <>
                <button
                  type="button"
                  onClick={() => openReturnModal(selectedOrder)}
                  className="suno-btn suno-btn-warning"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Trả hàng
                </button>
                {selectedOrder.einvoice_status === 'none' && (
                  <button
                    type="button"
                    onClick={() => void handleIssueEinvoice(selectedOrder.id)}
                    className="suno-btn suno-btn-success"
                  >
                    <FileCheck className="w-3.5 h-3.5" /> Xuất HĐĐT
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => window.open('/pos', '_blank', 'noopener,noreferrer')}
              className="suno-btn suno-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" /> Tạo đơn hàng
            </button>
            <button
              type="button"
              onClick={() => setPrintOrder(selectedOrder)}
              className="suno-btn suno-btn-primary"
            >
              <Printer className="w-3.5 h-3.5" /> In đơn hàng
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => openDeleteModal([selectedOrder.id], [selectedOrder.order_code])}
                className="suno-btn suno-btn-danger"
              >
                <Trash2 className="w-3.5 h-3.5" /> Xóa đơn hàng
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedOrder(null)}
              className="suno-btn suno-btn-default"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trở về
            </button>
          </div>
        </div>

        {msg && (
          <div
            className={`p-2 border text-[13px] rounded-[2px] ${
              msgType === 'error'
                ? 'bg-[#f2dede] border-[#ebccd1] text-[#a94442]'
                : 'bg-[#dff0d8] border-[#d6e9c6] text-[#3c763d]'
            }`}
          >
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left 65% items table */}
          <div className="lg:col-span-8 suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">STT</th>
                  <th>Mã hàng hóa</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-center">Số lượng</th>
                  <th className="text-right">Giá bán</th>
                  <th className="text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {selectedOrder.items.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="text-center">{idx + 1}</td>
                    <td>{it.product_sku || '—'}</td>
                    <td>
                      <div className="font-medium">{it.product_name}</div>
                      <div className="text-[11.5px] text-[#777]">ĐVT: {it.unit_name}</div>
                    </td>
                    <td className="text-center font-semibold">{it.quantity}</td>
                    <td className="text-right">{formatMoney(it.unit_price)}</td>
                    <td className="text-right font-bold">{formatMoney(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Right 35% Order Info + Payment */}
          <div className="lg:col-span-4 space-y-3">
            <div className="suno-widget">
              <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
                TT đơn hàng
              </div>
              <div className="p-3 space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#707070]">Mã phiếu:</span>
                  <strong>{selectedOrder.order_code}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#707070]">Khách hàng:</span>
                  <strong>{selectedOrder.customer_name || 'Khách lẻ'}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#707070]">Ngày bán:</span>
                  <span>{formatVnDate(selectedOrder.created_at, true)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#707070]">Người bán:</span>
                  <span>{selectedOrder.cashier_name || '—'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#707070]">Trạng thái:</span>
                  <select
                    disabled={selectedOrder.status === 'cancelled'}
                    value={
                      selectedOrder.status === 'cancelled'
                        ? 'cancelled'
                        : selectedOrder.workflow_status ?? 'completed'
                    }
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next === 'cancelled') {
                        setCancelTarget({
                          id: selectedOrder.id,
                          code: selectedOrder.order_code,
                        });
                        return;
                      }
                      void handleUpdateStatus(selectedOrder.id, next);
                    }}
                    className="suno-select suno-select-sm disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <option value="draft">Lưu tạm</option>
                    <option value="ordered">Đã đặt</option>
                    <option value="confirmed">Xác nhận</option>
                    <option value="shipping">Giao hàng</option>
                    <option value="completed">Hoàn thành</option>
                    <option value="cancelled">Đã hủy</option>
                  </select>
                </div>
                {selectedOrder.einvoice_number && (
                  <div className="flex justify-between text-[#3c763d]">
                    <span>Số HĐĐT:</span>
                    <strong>{selectedOrder.einvoice_number}</strong>
                  </div>
                )}
                <div className="pt-2 border-t border-[#eee]">
                  <label className="block text-[12px] text-[#707070] mb-1">Ghi chú</label>
                  <textarea
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    className="w-full border border-[#d5d5d5] rounded-[3px] p-2 text-[12.5px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveNote()}
                    className="suno-btn suno-btn-primary suno-btn-sm mt-1"
                  >
                    Thêm ghi chú
                  </button>
                </div>
              </div>
            </div>

            <div className="suno-widget">
              <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
                Thông tin thanh toán
              </div>
              <div className="p-3 space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span>Tiền hàng:</span>
                  <strong>{formatMoney(selectedOrder.subtotal)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Giảm giá:</span>
                  <span className="text-[#d15b47]">
                    {formatMoney(selectedOrder.discount_amount + selectedOrder.points_discount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Thuế VAT:</span>
                  <span>{formatMoney(selectedOrder.vat_amount)}</span>
                </div>
                <div className="flex justify-between text-[15px] font-bold border-t pt-2">
                  <span>Tổng tiền:</span>
                  <span className="text-[#0b87c9]">{formatMoney(selectedOrder.total_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Tiền mặt:</span>
                  <span>{formatMoney(selectedOrder.paid_cash - selectedOrder.change_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Chuyển khoản:</span>
                  <span>{formatMoney(selectedOrder.paid_transfer)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Thẻ:</span>
                  <span>{formatMoney(selectedOrder.paid_card)}</span>
                </div>
                <div className="flex justify-between border-t pt-1.5 font-semibold">
                  <span>Còn lại (Nợ):</span>
                  <span className={selectedOrder.debt_amount > 0 ? 'text-[#d15b47]' : 'text-[#3c763d]'}>
                    {formatMoney(selectedOrder.debt_amount)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {returnModalOrder && (
          <SunoModal
            title={`Trả hàng từ đơn ${returnModalOrder.order_code}`}
            onClose={() => setReturnModalOrder(null)}
            maxWidth="max-w-2xl"
            footer={
              <>
                <button type="button" onClick={() => setReturnModalOrder(null)} className="suno-btn suno-btn-default">
                  Đóng
                </button>
                <button type="button" onClick={() => void submitReturn()} className="suno-btn suno-btn-warning">
                  Xác nhận trả hàng
                </button>
              </>
            }
          >
            <div className="space-y-3">
              <table className="suno-table">
                <thead>
                  <tr>
                    <th>Hàng hóa</th>
                    <th className="text-center">Đã mua</th>
                    <th className="text-center">Đã trả</th>
                    <th className="text-center w-24">SL trả</th>
                  </tr>
                </thead>
                <tbody>
                  {returnModalOrder.items.map((it) => {
                    const key = `${it.product_id}::${it.unit_id ?? ''}`;
                    const ret = returnModalOrder.returned_quantities[key] ?? 0;
                    const maxRet = Math.max(0, it.quantity - ret);
                    return (
                      <tr key={it.id}>
                        <td>{it.product_name} ({it.unit_name})</td>
                        <td className="text-center">{it.quantity}</td>
                        <td className="text-center">{ret}</td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0}
                            max={maxRet}
                            value={returnQtys[it.id] ?? 0}
                            onChange={(e) =>
                              setReturnQtys((prev) => ({
                                ...prev,
                                [it.id]: Math.min(maxRet, Math.max(0, Number(e.target.value) || 0)),
                              }))
                            }
                            className="suno-input suno-input-sm w-20 text-center"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex flex-wrap gap-3 items-center text-[13px]">
                <label className="font-semibold">Hoàn tiền bằng:</label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" checked={refundMethod === 'cash'} onChange={() => setRefundMethod('cash')} /> Tiền mặt
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" checked={refundMethod === 'transfer'} onChange={() => setRefundMethod('transfer')} /> Chuyển khoản
                </label>
              </div>
              <input
                type="text"
                value={returnNotes}
                onChange={(e) => setReturnNotes(e.target.value)}
                placeholder="Lý do trả hàng..."
                className="suno-input w-full"
              />
            </div>
          </SunoModal>
        )}

        {printOrder && (
          <ReceiptPrintModal order={printOrder} onClose={() => setPrintOrder(null)} />
        )}
        {cancelModal}
        {deleteModal}
      </div>
    );
  }

  // ===== ORDERS LIST VIEW (Suno #/order) =====
  return (
    <div className="space-y-3">
      {/* Top header row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <div className="flex flex-wrap items-center gap-4">
          <h3 className="suno-page-title">Đơn hàng</h3>
          <div className="flex items-center gap-3 text-[13px]">
            {[
              { id: 'all' as const, label: 'Tất cả' },
              { id: 'pos' as const, label: 'POS' },
              { id: 'online' as const, label: 'Đặt hàng' },
            ].map((r) => (
              <label key={r.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="orderChannel"
                  checked={channel === r.id}
                  onChange={() => {
                    setChannel(r.id);
                    setPage(1);
                  }}
                />
                <span>{r.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isAdmin && selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const picked = orders.filter((o) => selectedIds.includes(o.id));
                openDeleteModal(
                  picked.map((o) => o.id),
                  picked.map((o) => o.order_code)
                );
              }}
              className="suno-btn suno-btn-danger"
            >
              <Trash2 className="w-3.5 h-3.5" /> Xóa đơn đã chọn ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => window.open('/pos', '_blank', 'noopener,noreferrer')}
            className="suno-btn suno-btn-primary"
          >
            <ShoppingCart className="w-3.5 h-3.5" /> Đặt hàng
          </button>
          <button
            type="button"
            onClick={() => window.open('/pos', '_blank', 'noopener,noreferrer')}
            className="suno-btn suno-btn-primary"
          >
            <Monitor className="w-3.5 h-3.5" /> Bán hàng
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="suno-btn suno-btn-success"
          >
            <Download className="w-3.5 h-3.5" /> Xuất excel
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[260px]">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void loadOrders()}
            placeholder="Nhập mã đơn hoặc mã/họ tên/SĐT khách hàng và enter"
            className="suno-input flex-1 min-w-[230px] max-w-[360px]"
          />
          <select
            value={orderFilter}
            onChange={(e) => {
              setOrderFilter(e.target.value as typeof orderFilter);
              setPage(1);
            }}
            className="suno-select"
          >
            <option value="all">Đơn hàng</option>
            <option value="deleted">Đơn hàng đã hủy</option>
            <option value="debt">Đơn hàng còn nợ</option>
            <option value="supplier_return">Đơn xuất trả NCC</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setPage(1);
              void loadOrders();
            }}
            className="suno-btn suno-btn-primary"
          >
            <Search className="w-3.5 h-3.5" /> Tìm kiếm
          </button>
        </div>

        <SunoDateRangeBar
          from={from}
          to={to}
          onChange={(nf, nt) => {
            setFrom(nf);
            setTo(nt);
            setPage(1);
          }}
        />
      </div>

      {msg && (
        <div
          className={`p-2 border text-[13px] rounded-[2px] ${
            msgType === 'error'
              ? 'bg-[#f2dede] border-[#ebccd1] text-[#a94442]'
              : 'bg-[#fcf8e3] border-[#faebcc] text-[#8a6d3b]'
          }`}
        >
          {msg}
        </div>
      )}

      {/* Table */}
      <div className="suno-table-wrap">
        <table className="suno-table">
          <thead>
            <tr>
              <th className="w-8 text-center" />
              <th className="w-8 text-center">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allSelected}
                  disabled={orders.length === 0}
                  onChange={toggleSelectAll}
                  aria-label="Chọn tất cả đơn hàng"
                  className="cursor-pointer"
                />
              </th>
              <th>Mã phiếu</th>
              <th>Ngày bán</th>
              <th>Khách hàng/NCC</th>
              <th>
                <select
                  value={cashierId}
                  onChange={(e) => {
                    setCashierId(e.target.value);
                    setPage(1);
                  }}
                  className="suno-select suno-select-sm font-normal max-w-[130px]"
                >
                  <option value="">Thu ngân</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </th>
              <th>Cửa hàng</th>
              <th>
                <select
                  value={workflowFilter}
                  onChange={(e) => {
                    setWorkflowFilter(e.target.value);
                    setPage(1);
                  }}
                  className="suno-select suno-select-sm font-normal max-w-[130px]"
                >
                  <option value="">Trạng thái</option>
                  <option value="draft">Lưu tạm</option>
                  <option value="ordered">Đã đặt</option>
                  <option value="confirmed">Xác nhận</option>
                  <option value="shipping">Giao hàng</option>
                  <option value="completed">Hoàn thành</option>
                  <option value="cancelled">Đã hủy</option>
                </select>
              </th>
              <th className="text-right">Tổng tiền</th>
              <th className="text-right">Nợ</th>
              <th className="text-center">HĐĐT</th>
              <th className="w-24 text-center" />
            </tr>
          </thead>
          <tbody>
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={12} className="text-center py-8 text-[#888]">
                  Đang tải danh sách đơn hàng...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={12} className="text-center py-8 text-[#888]">
                  Không tìm thấy đơn hàng nào trong khoảng thời gian đã chọn.
                </td>
              </tr>
            ) : (
              orders.map((o) => {
                const isExp = expandedId === o.id;
                const isSelected = selectedIds.includes(o.id);
                const wf =
                  o.status === 'cancelled'
                    ? WORKFLOW_LABELS.cancelled
                    : WORKFLOW_LABELS[o.workflow_status ?? 'completed'] ?? WORKFLOW_LABELS.completed;
                return (
                  <Fragment key={o.id}>
                    <tr className={isSelected ? '!bg-[#eef5fb]' : undefined}>
                      <td className="text-center">
                        <button
                          type="button"
                          onClick={() => void toggleExpand(o.id)}
                          className="w-5 h-5 rounded-full bg-[#428bca] text-white inline-flex items-center justify-center cursor-pointer"
                          title="Xem chi tiết đơn hàng"
                        >
                          {isExp ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                        </button>
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(o.id)}
                          aria-label={`Chọn đơn ${o.order_code}`}
                          className="cursor-pointer"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => void openDetail(o.id)}
                          className="text-[#428bca] hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {o.order_code}
                        </button>
                        {o.order_type === 'return' && (
                          <span className="ml-1 suno-badge suno-badge-red">Trả</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">{formatVnDate(o.created_at, true)}</td>
                      <td className={o.customer_name ? '' : 'text-[#999] italic'}>
                        {o.customer_name || '(chưa nhập)'}
                      </td>
                      <td>{o.cashier_name || '—'}</td>
                      <td className="text-[#666]">{store?.store_name ?? 'CN01'}</td>
                      <td>
                        <span className={wf.cls}>{wf.label}</span>
                      </td>
                      <td className="text-right font-bold">{formatMoney(o.total_amount)}</td>
                      <td className={`text-right ${o.debt_amount > 0 ? 'text-[#d15b47] font-semibold' : ''}`}>
                        {formatMoney(o.debt_amount)}
                      </td>
                      <td className="text-center text-[11.5px]">
                        {o.einvoice_number ? (
                          <span className="text-[#3c763d] font-semibold">{o.einvoice_number}</span>
                        ) : (
                          <span className="text-[#bbb]">—</span>
                        )}
                      </td>
                      <td className="text-center">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void openDetail(o.id)}
                            className="text-[#428bca] hover:opacity-75 cursor-pointer"
                            title="Sao chép / Xem"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePrint(o.id)}
                            className="text-[#428bca] hover:opacity-75 cursor-pointer"
                            title="In đơn hàng"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={o.status === 'cancelled'}
                            onClick={() => setCancelTarget({ id: o.id, code: o.order_code })}
                            className={
                              o.status === 'cancelled'
                                ? 'text-[#ccc] cursor-not-allowed'
                                : 'text-[#dd5a43] hover:opacity-75 cursor-pointer'
                            }
                            title={o.status === 'cancelled' ? 'Đơn đã hủy' : 'Hủy đơn'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExp && (
                      <tr className="bg-[#f5f9fc]">
                        <td colSpan={12} className="p-3">
                          {expandedDetail && expandedDetail.id === o.id ? (
                            <div className="space-y-2">
                              <div className="font-semibold text-[#2b7dbc]">
                                Chi tiết mặt hàng ({expandedDetail.items.length} dòng)
                              </div>
                              <table className="suno-table bg-white">
                                <thead>
                                  <tr>
                                    <th>Mã</th>
                                    <th>Tên hàng</th>
                                    <th className="text-center">SL</th>
                                    <th className="text-right">Đơn giá</th>
                                    <th className="text-right">Thành tiền</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {expandedDetail.items.map((it) => (
                                    <tr key={it.id}>
                                      <td>{it.product_sku}</td>
                                      <td>{it.product_name} ({it.unit_name})</td>
                                      <td className="text-center">{it.quantity}</td>
                                      <td className="text-right">{formatMoney(it.unit_price)}</td>
                                      <td className="text-right font-bold">{formatMoney(it.line_total)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="text-[#888]">Đang tải chi tiết...</div>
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

      {/* Footer summary & pagination bar */}
      <SunoPaginationFooter
        page={page}
        limit={limit}
        total={total}
        onPageChange={setPage}
        onLimitChange={(l) => {
          setLimit(l);
          setPage(1);
        }}
        left={
          <>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowQtyPop((v) => !v);
                  setShowMoneyPop(false);
                }}
                className="inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
              >
                <span>Số lượng hóa đơn:</span>
                <strong className="text-[#d15b47]">{formatMoney(total)}</strong>
                <ChevronDown className="w-3.5 h-3.5 text-[#f0ad4e]" />
              </button>
              {showQtyPop && (
                <div className="absolute left-0 bottom-7 w-56 bg-white border border-[#999] shadow-lg rounded-[2px] p-2.5 z-30 text-[12px] space-y-1">
                  <div className="font-bold border-b pb-1">Phân loại đơn</div>
                  <div className="flex justify-between"><span>Bán hàng:</span><strong>{summary.sale_count}</strong></div>
                  <div className="flex justify-between"><span>Khách trả hàng:</span><strong>{summary.return_count}</strong></div>
                  <div className="flex justify-between"><span>POS Hoàn thành:</span><strong>{summary.breakdown?.['pos:completed'] ?? 0}</strong></div>
                  <div className="flex justify-between"><span>Đặt hàng online:</span><strong>{summary.breakdown?.['online:ordered'] ?? 0}</strong></div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowMoneyPop((v) => !v);
                  setShowQtyPop(false);
                }}
                className="inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
              >
                <span>Tổng tiền:</span>
                <strong className="text-[#d15b47]">{formatMoney(summary.total_sales)}</strong>
                <ChevronDown className="w-3.5 h-3.5 text-[#f0ad4e]" />
              </button>
              {showMoneyPop && (
                <div className="absolute left-0 bottom-7 w-56 bg-white border border-[#999] shadow-lg rounded-[2px] p-2.5 z-30 text-[12px] space-y-1">
                  <div className="flex justify-between"><span>Thu bán hàng:</span><strong>{formatMoney(summary.total_sales)}</strong></div>
                  <div className="flex justify-between"><span>Hoàn trả hàng:</span><strong className="text-[#d15b47]">-{formatMoney(summary.total_returns)}</strong></div>
                </div>
              )}
            </div>

            <div>
              Nợ: <strong className="text-[#d15b47]">{formatMoney(summary.total_debt)}</strong>
            </div>
          </>
        }
      />

      {printOrder && (
        <ReceiptPrintModal order={printOrder} onClose={() => setPrintOrder(null)} />
      )}
      {cancelModal}
      {deleteModal}
    </div>
  );
}
