import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Download,
  Search,
  Trash2,
  ArrowLeft,
  Save,
  Copy,
} from 'lucide-react';
import type {
  ProductUnit,
  ProductWithUnits,
  PurchaseOrder,
  PurchaseOrderDetail,
  Supplier,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoPaginationFooter,
  todayDateInput,
} from '../components/SunoUI';
import ProductSearchInput from '../components/ProductSearchInput';

interface PoDraftLine {
  product: ProductWithUnits;
  unit: ProductUnit;
  quantity: number;
  unit_cost: number;
  vat_rate: number;
  batch_code: string;
  expiry_date: string;
}

export default function PurchasesPage() {
  const { store, user } = useAuth();
  const [view, setView] = useState<'list' | 'create' | 'detail'>('list');

  const [pos, setPos] = useState<(PurchaseOrder & { total_qty?: number })[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalDebt, setTotalDebt] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'debt' | 'draft' | 'deleted'>('all');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [detailPo, setDetailPo] = useState<PurchaseOrderDetail | null>(null);
  const [msg, setMsg] = useState('');

  // Create form
  const searchRef = useRef<HTMLInputElement>(null);
  const [lines, setLines] = useState<PoDraftLine[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayDateInput());
  const [discount, setDiscount] = useState(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer'>('cash');
  const [paidAmount, setPaidAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPos = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        from,
        to,
        filter,
        page: String(page),
        limit: String(limit),
      });
      if (q.trim()) qs.set('q', q.trim());
      const res = await apiFetch<{
        purchase_orders: (PurchaseOrder & { total_qty?: number })[];
        total: number;
        total_amount: number;
        total_debt: number;
      }>(`/api/inventory/purchase-orders?${qs.toString()}`);
      setPos(res.purchase_orders);
      setTotal(res.total);
      setTotalAmount(res.total_amount);
      setTotalDebt(res.total_debt);
    } catch {
      // ignore
    }
  }, [filter, from, limit, page, q, to]);

  useEffect(() => {
    apiFetch<{ suppliers: Supplier[] }>('/api/suppliers?limit=200')
      .then((r) => setSuppliers(r.suppliers))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (view === 'list') void loadPos();
  }, [loadPos, view]);

  async function openDetail(id: string) {
    try {
      const r = await apiFetch<{ purchase_order: PurchaseOrderDetail }>(
        `/api/inventory/purchase-orders/${id}`
      );
      setDetailPo(r.purchase_order);
      setView('detail');
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không tải được phiếu nhập.');
    }
  }

  function addLine(product: ProductWithUnits, unit: ProductUnit) {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id && l.unit.id === unit.id);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          product,
          unit,
          quantity: 1,
          unit_cost: Math.round((product.cost_price ?? 0) * unit.conversion_rate),
          vat_rate: 0,
          batch_code: '',
          expiry_date: '',
        },
      ];
    });
  }

  const subtotal = lines.reduce((s, l) => s + Math.round(l.quantity * l.unit_cost), 0);
  const vatTotal = lines.reduce(
    (s, l) => s + (l.vat_rate > 0 ? Math.round((l.quantity * l.unit_cost * l.vat_rate) / 100) : 0),
    0
  );
  const grandTotal = Math.max(0, subtotal - discount + vatTotal);

  async function submitPo() {
    if (lines.length === 0) {
      setMsg('Phiếu nhập chưa có sản phẩm nào.');
      return;
    }
    const finalPaid = paidAmount === 0 ? grandTotal : Math.min(grandTotal, paidAmount);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: supplierId || null,
          discount_amount: discount,
          paid_amount: finalPaid,
          payment_method: payMethod,
          received_at: receivedDate,
          notes,
          items: lines.map((l) => ({
            product_id: l.product.id,
            unit_id: l.unit.id,
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            vat_rate: l.vat_rate,
            batch_code: l.batch_code,
            expiry_date: l.expiry_date || null,
          })),
        }),
      });
      setMsg(res.message);
      setLines([]);
      setDiscount(0);
      setPaidAmount(0);
      setNotes('');
      setView('list');
      void loadPos();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi tạo phiếu nhập.');
    } finally {
      setSubmitting(false);
    }
  }

  // ===== CREATE PO (2-column Suno #/purchase/create) =====
  if (view === 'create') {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title">Tạo phiếu nhập</h3>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitPo()}
              className="suno-btn suno-btn-primary"
            >
              <Save className="w-3.5 h-3.5" /> Lưu
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className="suno-btn suno-btn-default"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Hủy
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] text-[13px]">
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left 65% */}
          <div className="lg:col-span-8 space-y-2.5">
            <div className="flex gap-2 items-center">
              <div className="flex-1">
                <ProductSearchInput
                  inputRef={searchRef}
                  mode="purchase"
                  autoFocus
                  placeholder="Nhập mã barcode hoặc tên hàng hóa để tìm (hỗ trợ 6 số cuối)"
                  onSelect={(prod, unit) => addLine(prod, unit)}
                />
              </div>
            </div>

            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead>
                  <tr>
                    <th className="w-10 text-center">STT</th>
                    <th>Hàng hóa</th>
                    <th className="w-20 text-center">SL</th>
                    <th className="w-28 text-right">Giá vốn</th>
                    <th className="w-20 text-center">VAT%</th>
                    <th className="w-28">Hạn SD</th>
                    <th className="w-28 text-right">Thành tiền</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-10 text-[#999]">
                        Quét mã vạch hoặc tìm kiếm sản phẩm để thêm vào phiếu nhập.
                      </td>
                    </tr>
                  ) : (
                    lines.map((l, idx) => (
                      <tr key={`${l.product.id}-${l.unit.id}`}>
                        <td className="text-center">{idx + 1}</td>
                        <td>
                          <div className="font-semibold">{l.product.name}</div>
                          <div className="text-[11.5px] text-[#777]">
                            {l.product.sku} • ĐVT: {l.unit.unit_name} • Giá bán: {formatMoney(l.unit.sell_price)}
                          </div>
                        </td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={l.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, quantity: Math.max(0.01, Number(e.target.value) || 0.01) } : x
                                )
                              )
                            }
                            className="suno-input suno-input-sm w-16 text-center"
                          />
                        </td>
                        <td className="text-right">
                          <input
                            type="number"
                            min={0}
                            value={l.unit_cost}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, unit_cost: Math.max(0, Number(e.target.value) || 0) } : x
                                )
                              )
                            }
                            className="suno-input suno-input-sm w-24 text-right"
                          />
                        </td>
                        <td className="text-center">
                          <select
                            value={l.vat_rate}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, vat_rate: Number(e.target.value) } : x))
                              )
                            }
                            className="suno-select suno-select-sm"
                          >
                            <option value={0}>0%</option>
                            <option value={5}>5%</option>
                            <option value={8}>8%</option>
                            <option value={10}>10%</option>
                          </select>
                        </td>
                        <td>
                          <input
                            type="date"
                            value={l.expiry_date}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, expiry_date: e.target.value } : x))
                              )
                            }
                            className="suno-input suno-input-sm w-[118px]"
                          />
                        </td>
                        <td className="text-right font-bold">
                          {formatMoney(Math.round(l.quantity * l.unit_cost))}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-[#dd5a43] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-2.5 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[12.5px] rounded-[2px]">
              Gợi ý: Khi lưu phiếu nhập, hệ thống tự động tạo lô hàng (theo HSD), cập nhật tồn kho và tính lại <strong>giá vốn bình quân gia quyền</strong>.
            </div>
          </div>

          {/* Right 35% */}
          <div className="lg:col-span-4 space-y-3">
            <div className="suno-widget">
              <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
                Thông tin phiếu nhập
              </div>
              <div className="p-3 space-y-2.5 text-[13px]">
                <div>
                  <label className="block text-[12px] text-[#707070] mb-1">Mã phiếu</label>
                  <input disabled value="Hệ thống tự tạo" className="suno-input w-full bg-[#f5f5f5]" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#707070] mb-1">Nhà cung cấp</label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="suno-select w-full"
                  >
                    <option value="">-- Chọn nhà cung cấp --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] text-[#707070] mb-1">Ngày nhập</label>
                  <input
                    type="date"
                    value={receivedDate}
                    onChange={(e) => setReceivedDate(e.target.value)}
                    className="suno-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#707070] mb-1">Người nhập</label>
                  <input disabled value={user?.full_name ?? ''} className="suno-input w-full bg-[#f5f5f5]" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#707070] mb-1">Ghi chú</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full border border-[#d5d5d5] rounded-[3px] p-2"
                  />
                </div>
              </div>
            </div>

            <div className="suno-widget">
              <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
                Thông tin thanh toán
              </div>
              <div className="p-3 space-y-2 text-[13px]">
                <div className="flex gap-4">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={payMethod === 'cash'} onChange={() => setPayMethod('cash')} /> Tiền mặt
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="radio" checked={payMethod === 'transfer'} onChange={() => setPayMethod('transfer')} /> Chuyển khoản
                  </label>
                </div>
                <div className="flex justify-between"><span>Tiền hàng:</span><strong>{formatMoney(subtotal)}</strong></div>
                <div className="flex justify-between items-center">
                  <span>Giảm giá:</span>
                  <input
                    type="number"
                    min={0}
                    value={discount}
                    onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                    className="suno-input suno-input-sm w-28 text-right"
                  />
                </div>
                <div className="flex justify-between"><span>Tiền thuế VAT:</span><strong>{formatMoney(vatTotal)}</strong></div>
                <div className="flex justify-between text-[15px] font-bold border-t pt-2">
                  <span>Tổng cộng:</span>
                  <span className="text-[#0b87c9]">{formatMoney(grandTotal)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>Thanh toán (0 = trả đủ):</span>
                  <input
                    type="number"
                    min={0}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(Math.max(0, Number(e.target.value) || 0))}
                    className="suno-input suno-input-sm w-28 text-right font-semibold"
                  />
                </div>
                <div className="flex justify-between text-[#d15b47] font-semibold">
                  <span>Còn nợ:</span>
                  <span>{formatMoney(paidAmount === 0 ? 0 : Math.max(0, grandTotal - paidAmount))}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===== DETAIL VIEW =====
  if (view === 'detail' && detailPo) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title">
            Phiếu nhập » <span className="font-semibold">{detailPo.po_code}</span>
          </h3>
          <button type="button" onClick={() => setView('list')} className="suno-btn suno-btn-default">
            <ArrowLeft className="w-3.5 h-3.5" /> Trở về
          </button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">STT</th>
                  <th>Mã hàng</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-center">SL</th>
                  <th className="text-right">Giá vốn</th>
                  <th>Lô / HSD</th>
                  <th className="text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {detailPo.items.map((it, i) => (
                  <tr key={it.id}>
                    <td className="text-center">{i + 1}</td>
                    <td>{it.product_sku}</td>
                    <td>{it.product_name} ({it.unit_name})</td>
                    <td className="text-center">{it.quantity}</td>
                    <td className="text-right">{formatMoney(it.unit_cost)}</td>
                    <td className="text-[12px]">
                      {it.batch_code} {it.expiry_date ? `• ${it.expiry_date}` : ''}
                    </td>
                    <td className="text-right font-bold">{formatMoney(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-4 suno-widget p-3 space-y-2 text-[13px]">
            <div>Nhà cung cấp: <strong>{detailPo.supplier_name || '(chưa nhập)'}</strong></div>
            <div>Ngày nhập: {formatVnDate(detailPo.received_at, true)}</div>
            <div>Người nhập: {detailPo.user_name}</div>
            <div className="border-t pt-2 flex justify-between"><span>Tổng tiền:</span><strong className="text-[#0b87c9]">{formatMoney(detailPo.total_amount)}</strong></div>
            <div className="flex justify-between"><span>Đã trả:</span><strong>{formatMoney(detailPo.paid_amount)}</strong></div>
            <div className="flex justify-between"><span>Còn nợ:</span><strong className="text-[#d15b47]">{formatMoney(detailPo.debt_amount)}</strong></div>
          </div>
        </div>
      </div>
    );
  }

  // ===== LIST VIEW (Suno #/purchase) =====
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Danh sách phiếu nhập</h3>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              setLines([]);
              setMsg('');
              setView('create');
            }}
            className="suno-btn suno-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" /> Tạo phiếu nhập
          </button>
          <button
            type="button"
            onClick={() =>
              exportRowsToExcel(
                pos.map((p) => ({
                  'Mã phiếu': p.po_code,
                  'Trạng thái': p.status,
                  'Ngày nhập': formatVnDate(p.received_at),
                  'Người nhập': p.user_name || '',
                  'NCC': p.supplier_name || '',
                  'Tổng tiền': p.total_amount,
                  'Nợ': p.debt_amount,
                })),
                `phieu-nhap-${from}-${to}.xlsx`,
                'PhieuNhap'
              )
            }
            className="suno-btn suno-btn-success"
          >
            <Download className="w-3.5 h-3.5" /> Xuất excel
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void loadPos()}
            placeholder="Tìm theo mã phiếu nhập hoặc tên NCC..."
            className="suno-input min-w-[240px]"
          />
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter);
              setPage(1);
            }}
            className="suno-select"
          >
            <option value="all">Phiếu nhập</option>
            <option value="debt">Phiếu nhập còn nợ</option>
            <option value="draft">Phiếu lưu tạm</option>
            <option value="deleted">Phiếu đã xóa</option>
          </select>
          <button type="button" onClick={() => void loadPos()} className="suno-btn suno-btn-primary">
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
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px]">
          {msg}
        </div>
      )}

      <div className="suno-table-wrap">
        <table className="suno-table">
          <thead>
            <tr>
              <th>Mã phiếu</th>
              <th>Cửa hàng</th>
              <th>Trạng thái</th>
              <th>Ngày nhập</th>
              <th>Người nhập</th>
              <th>NCC/KH</th>
              <th className="text-right">SL</th>
              <th className="text-right">Tổng tiền</th>
              <th className="text-right">Nợ</th>
              <th className="w-16 text-center" />
            </tr>
          </thead>
          <tbody>
            {pos.length === 0 ? (
              <tr><td colSpan={10} className="text-center py-8 text-[#999]">Chưa có phiếu nhập nào.</td></tr>
            ) : (
              pos.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button
                      type="button"
                      onClick={() => void openDetail(p.id)}
                      className="text-[#428bca] hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer"
                    >
                      {p.po_code}
                    </button>
                  </td>
                  <td>{store?.store_name ?? 'CN01'}</td>
                  <td>
                    <span className={`suno-badge ${p.status === 'completed' ? 'suno-badge-green' : p.status === 'draft' ? 'suno-badge-orange' : 'suno-badge-red'}`}>
                      {p.status === 'completed' ? 'Hoàn thành' : p.status === 'draft' ? 'Lưu tạm' : 'Đã hủy'}
                    </span>
                  </td>
                  <td>{formatVnDate(p.received_at)}</td>
                  <td>{p.user_name || '—'}</td>
                  <td className={p.supplier_name ? '' : 'text-[#999] italic'}>
                    {p.supplier_name || '(chưa nhập)'}
                  </td>
                  <td className="text-right">{p.total_qty ?? p.item_count ?? 0}</td>
                  <td className="text-right font-bold">{formatMoney(p.total_amount)}</td>
                  <td className={`text-right ${p.debt_amount > 0 ? 'text-[#d15b47] font-semibold' : ''}`}>
                    {formatMoney(p.debt_amount)}
                  </td>
                  <td className="text-center">
                    <button
                      type="button"
                      onClick={() => void openDetail(p.id)}
                      className="text-[#428bca] cursor-pointer"
                      title="Xem chi tiết"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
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
            <span>Số phiếu nhập: <strong className="text-[#d15b47]">{formatMoney(total)}</strong></span>
            <span>Tổng tiền: <strong className="text-[#d15b47]">{formatMoney(totalAmount)} đ</strong></span>
            <span>Tổng nợ: <strong className="text-[#d15b47]">{formatMoney(totalDebt)} đ</strong></span>
          </>
        }
      />
    </div>
  );
}
