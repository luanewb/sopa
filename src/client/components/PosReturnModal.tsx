import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, Search, X } from 'lucide-react';
import type { Order, OrderDetail } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { formatMoney, todayDateInput } from './SunoUI';

type SearchByMode = 'order' | 'product' | 'serial';

interface ReturnLineState {
  order_item_id: string;
  sku: string;
  product_name: string;
  unit_name: string;
  remaining: number;
  sale_price: number;
  checked: boolean;
  quantity: number;
  refund_unit_price: number;
}

function formatDropdownDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const vn = new Date(d.getTime() + 7 * 3600 * 1000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  let hh = vn.getUTCHours();
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return `${dd}/${mm}/${yyyy} ${String(hh).padStart(2, '0')}:${mi}:${ampm}`;
}

interface PosReturnModalProps {
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export default function PosReturnModal({
  onClose,
  onSuccess,
  onError,
}: PosReturnModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBy, setSearchBy] = useState<SearchByMode>('order');
  const [results, setResults] = useState<Order[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [searching, setSearching] = useState(false);

  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [lines, setLines] = useState<ReturnLineState[]>([]);
  const [returnDate, setReturnDate] = useState('');
  const [notes, setNotes] = useState('');
  const [refundMethod, setRefundMethod] = useState<'cash' | 'transfer'>('cash');
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);

  const placeholder =
    searchBy === 'product'
      ? 'Nhập tên hoặc mã hàng và nhấn Tìm kiếm'
      : searchBy === 'serial'
        ? 'Nhập serial và enter'
        : 'Nhập mã đơn hàng, số điện thoại KH';

  const runSearch = useCallback(
    async (qText: string, mode: SearchByMode) => {
      const trimmed = qText.trim();
      if (!trimmed) {
        setResults([]);
        return;
      }
      setSearching(true);
      setInlineError('');
      try {
        const qs = new URLSearchParams({
          type: 'sale',
          exclude_cancelled: '1',
          search_by: mode,
          q: trimmed,
          limit: '15',
        });
        const res = await apiFetch<{ orders: Order[] }>(`/api/orders?${qs.toString()}`);
        setResults(res.orders);
        setShowDropdown(true);
      } catch (err) {
        setInlineError(err instanceof ApiError ? err.message : 'Không tìm được đơn hàng.');
      } finally {
        setSearching(false);
      }
    },
    []
  );

  // Debounced auto-search only for default "Lọc theo" mode
  useEffect(() => {
    if (searchBy !== 'order') return;
    if (!searchQuery.trim()) {
      setResults([]);
      setShowDropdown(false);
      return;
    }
    const t = setTimeout(() => {
      void runSearch(searchQuery, 'order');
    }, 220);
    return () => clearTimeout(t);
  }, [runSearch, searchBy, searchQuery]);

  async function selectOrder(orderId: string) {
    setShowDropdown(false);
    setInlineError('');
    try {
      const res = await apiFetch<{ order: OrderDetail }>(`/api/orders/${orderId}`);
      const detail = res.order;
      setSelectedOrder(detail);
      setSearchQuery(detail.order_code);
      setReturnDate(todayDateInput());
      const nextLines: ReturnLineState[] = detail.items.map((it) => {
        const key = `${it.product_id}::${it.unit_id ?? ''}`;
        const alreadyReturned = detail.returned_quantities?.[key] ?? 0;
        const remaining = Math.max(0, Number((it.quantity - alreadyReturned).toFixed(4)));
        const effectivePrice =
          it.quantity > 0 ? Math.round(it.line_total / it.quantity) : it.unit_price;
        return {
          order_item_id: it.id,
          sku: it.product_sku || '',
          product_name: it.product_name || 'Sản phẩm',
          unit_name: it.unit_name,
          remaining,
          sale_price: effectivePrice,
          checked: remaining > 0,
          quantity: remaining > 0 ? Math.min(1, remaining) : 0,
          refund_unit_price: effectivePrice,
        };
      });
      setLines(nextLines);
    } catch (err) {
      setInlineError(err instanceof ApiError ? err.message : 'Không tải được chi tiết hóa đơn.');
    }
  }

  const returnableLines = useMemo(() => lines.filter((l) => l.remaining > 0), [lines]);
  const allChecked =
    returnableLines.length > 0 && returnableLines.every((l) => l.checked);

  const totalRefund = useMemo(
    () =>
      lines.reduce(
        (sum, l) => (l.checked ? sum + Math.round(l.quantity * l.refund_unit_price) : sum),
        0
      ),
    [lines]
  );

  const checkedItems = useMemo(
    () => lines.filter((l) => l.checked && l.quantity > 0 && l.remaining > 0),
    [lines]
  );

  async function handleSave() {
    if (!selectedOrder) {
      setInlineError('Vui lòng chọn hóa đơn cần nhập trả.');
      return;
    }
    if (checkedItems.length === 0) {
      setInlineError('Vui lòng chọn ít nhất 1 sản phẩm để nhập trả.');
      return;
    }
    setSubmitting(true);
    setInlineError('');
    try {
      const res = await apiFetch<{ order: OrderDetail; message: string }>(
        `/api/orders/${selectedOrder.id}/return`,
        {
          method: 'POST',
          body: JSON.stringify({
            items: checkedItems.map((l) => ({
              order_item_id: l.order_item_id,
              quantity: l.quantity,
              refund_unit_price: l.refund_unit_price,
            })),
            refund_method: refundMethod,
            notes: notes.trim(),
            return_date: returnDate || todayDateInput(),
          }),
        }
      );
      onSuccess(res.message);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Lưu phiếu trả hàng thất bại.';
      setInlineError(msg);
      onError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <div className="bg-white border border-[#d5d5d5] rounded-[3px] shadow-2xl w-[96vw] max-w-[1160px] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#e5e5e5] flex items-center justify-between shrink-0">
          <h3 className="text-[20px] font-normal text-[#555] m-0 leading-tight">Nhập trả hàng</h3>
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
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Top Control Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
              <div className="relative flex-1 min-w-[240px] max-w-[430px]">
                <input
                  ref={inputRef}
                  autoFocus
                  type="text"
                  value={searchQuery}
                  onFocus={() => {
                    if (results.length > 0) setShowDropdown(true);
                  }}
                  onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void runSearch(searchQuery, searchBy);
                    }
                  }}
                  placeholder={placeholder}
                  className="suno-input w-full h-[34px] pr-8 text-[13px]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchQuery('');
                      setResults([]);
                      setShowDropdown(false);
                      inputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#d15b47] hover:text-[#a94442] bg-transparent border-0 p-0 cursor-pointer"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}

                {showDropdown && (
                  <div className="absolute left-0 right-0 top-[35px] bg-white border border-[#ccc] shadow-xl rounded-[2px] z-40 max-h-[280px] overflow-y-auto">
                    {searching ? (
                      <div className="px-3 py-2.5 text-[12.5px] text-[#777]">Đang tìm kiếm...</div>
                    ) : results.length === 0 ? (
                      <div className="px-3 py-2.5 text-[12.5px] text-[#777]">
                        Không tìm thấy hóa đơn phù hợp.
                      </div>
                    ) : (
                      results.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onMouseDown={() => void selectOrder(o.id)}
                          className="w-full text-left px-3 py-2 hover:bg-[#eef5fb] border-b border-[#f0f0f0] last:border-b-0 cursor-pointer bg-white"
                        >
                          <div className="text-[12.5px] text-[#333]">
                            <strong>{o.order_code}</strong> | Date:{' '}
                            {formatDropdownDate(o.created_at)}
                          </div>
                          <div className="text-[12px] text-[#666] mt-0.5">
                            ĐT: {o.customer_phone || ''} | KH: {o.customer_name || ''}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <select
                value={searchBy}
                onChange={(e) => {
                  setSearchBy(e.target.value as SearchByMode);
                  setResults([]);
                  setShowDropdown(false);
                }}
                className="suno-select h-[34px] min-w-[130px]"
              >
                <option value="order">Lọc theo</option>
                <option value="product">Mã hàng hóa</option>
                <option value="serial">IMEI/Serial</option>
              </select>

              {searchBy === 'product' && (
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => void runSearch(searchQuery, 'product')}
                  className="inline-flex items-center gap-1 h-[34px] px-3 rounded-[3px] bg-[#6fb3e0] hover:bg-[#4f99c6] text-white text-[13px] cursor-pointer border-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  Tìm kiếm
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[3px] bg-[#abbac3] hover:bg-[#8b9aa3] text-white text-[13px] font-medium cursor-pointer border-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Hủy
              </button>
              <button
                type="button"
                disabled={!selectedOrder || checkedItems.length === 0 || submitting}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[3px] bg-[#87b87f] hover:bg-[#6fa368] text-white text-[13px] font-medium cursor-pointer border-0 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5" />
                {submitting ? 'Đang lưu...' : 'Lưu'}
              </button>
            </div>
          </div>

          {inlineError && (
            <div className="px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px]">
              {inlineError}
            </div>
          )}

          {/* 2-Column Split Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left ~66%: Danh sách hàng hóa */}
            <div className="lg:col-span-8 min-w-0">
              <h4 className="text-[18px] font-semibold text-[#555] mb-2 mt-0">
                Danh sách hàng hóa
              </h4>
              <div className="suno-table-wrap">
                <table className="suno-table">
                  <thead>
                    <tr>
                      <th className="w-[34px] text-center">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          disabled={returnableLines.length === 0}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setLines((prev) =>
                              prev.map((l) =>
                                l.remaining > 0 ? { ...l, checked: next } : l
                              )
                            );
                          }}
                          className="accent-[#0b87c9] cursor-pointer"
                        />
                      </th>
                      <th className="w-[42px]">STT</th>
                      <th>Mã hàng</th>
                      <th>Hàng hóa</th>
                      <th className="w-[106px] text-center">Số lượng</th>
                      <th className="text-right">Giá bán</th>
                      <th className="w-[108px] text-right">Tiền trả</th>
                      <th className="text-right">Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center text-[#999] py-8">
                          Tìm và chọn hóa đơn cần nhập trả ở ô phía trên.
                        </td>
                      </tr>
                    ) : (
                      lines.map((line, idx) => {
                        const lineTotal = line.checked
                          ? Math.round(line.quantity * line.refund_unit_price)
                          : 0;
                        const disabledRow = line.remaining <= 0;
                        return (
                          <tr
                            key={line.order_item_id}
                            className={disabledRow ? 'opacity-55' : ''}
                          >
                            <td className="text-center">
                              <input
                                type="checkbox"
                                checked={line.checked}
                                disabled={disabledRow}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setLines((prev) =>
                                    prev.map((x) =>
                                      x.order_item_id === line.order_item_id
                                        ? { ...x, checked }
                                        : x
                                    )
                                  );
                                }}
                                className="accent-[#0b87c9] cursor-pointer"
                              />
                            </td>
                            <td>{idx + 1}</td>
                            <td className="whitespace-nowrap text-[#555]">{line.sku}</td>
                            <td>
                              <div className="font-medium text-[#333]">{line.product_name}</div>
                              {disabledRow && (
                                <span className="text-[11px] text-[#d15b47]">(Đã trả hết)</span>
                              )}
                            </td>
                            <td className="text-center whitespace-nowrap">
                              <input
                                type="number"
                                min={0.01}
                                max={line.remaining || undefined}
                                step="any"
                                disabled={disabledRow}
                                value={line.quantity}
                                onChange={(e) => {
                                  const raw = Number(e.target.value) || 0;
                                  const clamped = Math.min(
                                    line.remaining,
                                    Math.max(0, raw)
                                  );
                                  setLines((prev) =>
                                    prev.map((x) =>
                                      x.order_item_id === line.order_item_id
                                        ? { ...x, quantity: clamped }
                                        : x
                                    )
                                  );
                                }}
                                className="w-[54px] h-[28px] border border-[#d5d5d5] rounded-[2px] bg-white text-center text-[12.5px] px-1"
                              />
                              <span className="ml-1 text-[12px] text-[#666]">
                                /{line.remaining}
                              </span>
                            </td>
                            <td className="text-right whitespace-nowrap">
                              {formatMoney(line.sale_price)}
                            </td>
                            <td className="text-right">
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                disabled={disabledRow}
                                value={line.refund_unit_price}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  setLines((prev) =>
                                    prev.map((x) =>
                                      x.order_item_id === line.order_item_id
                                        ? { ...x, refund_unit_price: val }
                                        : x
                                    )
                                  );
                                }}
                                className="w-[90px] h-[28px] border border-[#d5d5d5] rounded-[2px] bg-white text-right text-[12.5px] font-semibold px-1.5"
                              />
                            </td>
                            <td className="text-right font-semibold whitespace-nowrap">
                              {formatMoney(lineTotal)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right ~34%: Thông tin phiếu */}
            <div className="lg:col-span-4 min-w-0">
              <h4 className="text-[18px] font-semibold text-[#555] mb-3 mt-0">
                Thông tin phiếu
              </h4>
              <div className="space-y-3 text-[13px]">
                <div className="flex items-center gap-3">
                  <span className="w-[98px] text-right font-medium text-[#555] shrink-0">
                    Mã phiếu
                  </span>
                  <span className="font-bold text-[#333]">
                    {selectedOrder?.order_code || 'Chưa nhập'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="w-[98px] text-right font-medium text-[#555] shrink-0">
                    Khách hàng
                  </span>
                  <span className="font-bold text-[#333]">
                    {selectedOrder?.customer_name || 'Chưa nhập'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <label className="w-[98px] text-right font-medium text-[#555] shrink-0">
                    Ngày trả
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="suno-input h-[32px] w-[150px] text-[12.5px]"
                  />
                </div>

                <div className="flex items-start gap-3">
                  <label className="w-[98px] text-right font-medium text-[#555] shrink-0 pt-1.5">
                    Ghi chú
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Thêm ghi chú"
                    className="flex-1 px-2.5 py-1.5 border border-[#d5d5d5] rounded-[3px] text-[13px] resize-y focus:outline-none focus:border-[#0b87c9]"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <span className="w-[98px] text-right font-medium text-[#555] shrink-0">
                    Hình thức
                  </span>
                  <div className="flex items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="radio"
                        name="pos-return-method"
                        checked={refundMethod === 'cash'}
                        onChange={() => setRefundMethod('cash')}
                        className="accent-[#0b87c9]"
                      />
                      <span>Tiền mặt</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="radio"
                        name="pos-return-method"
                        checked={refundMethod === 'transfer'}
                        onChange={() => setRefundMethod('transfer')}
                        className="accent-[#0b87c9]"
                      />
                      <span>CK</span>
                    </label>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <span className="w-[98px] text-right font-medium text-[#555] shrink-0">
                    Tiền trả hàng
                  </span>
                  <span className="font-bold text-[#333] text-[14px]">
                    {formatMoney(totalRefund)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
