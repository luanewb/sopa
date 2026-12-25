import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Clock,
  Plus,
  Search,
  Trash2,
  ClipboardCheck,
  History,
  PackagePlus,
  Eye,
  X,
  ScanBarcode,
  CheckCircle2,
} from 'lucide-react';
import {
  VAT_RATES,
  type BatchAlertItem,
  type BatchAlertSummary,
  type ProductUnit,
  type ProductWithUnits,
  type PurchaseOrder,
  type PurchaseOrderDetail,
  type StockMovement,
  type Supplier,
} from '../../shared/types';
import { ApiError, apiFetch, formatDateTime, formatVnd } from '../lib/api';
import ProductSearchInput from '../components/ProductSearchInput';

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1200;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      void ctx.close();
    }, 60);
  } catch {
    // ignore audio block
  }
}

type TabKey = 'batches' | 'purchases' | 'stocktake' | 'movements';

interface PoDraftLine {
  key: string;
  product: ProductWithUnits;
  unit_id: string;
  conversion_rate: number;
  quantity: number;
  unit_cost: number;
  vat_rate: number;
  batch_code: string;
  expiry_date: string;
}

interface StocktakeRow {
  product: ProductWithUnits;
  actual_stock: number;
}

const MOVEMENT_LABELS: Record<StockMovement['movement_type'], { label: string; cls: string }> = {
  purchase: { label: 'Nhập hàng NCC', cls: 'bg-blue-50 text-blue-700' },
  sale: { label: 'Bán hàng POS', cls: 'bg-emerald-50 text-emerald-700' },
  return: { label: 'Khách trả hàng', cls: 'bg-cyan-50 text-cyan-700' },
  adjust: { label: 'Kiểm kho / Điều chỉnh', cls: 'bg-amber-50 text-amber-800' },
  disposal: { label: 'Xuất hủy', cls: 'bg-red-50 text-red-700' },
};

export default function InventoryPage() {
  const [tab, setTab] = useState<TabKey>('batches');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Shared catalog
  const [products, setProducts] = useState<ProductWithUnits[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  // Tab 1: Batches & Expiry alerts
  const [batches, setBatches] = useState<BatchAlertItem[]>([]);
  const [alerts, setAlerts] = useState<BatchAlertSummary>({
    expired_count: 0,
    expiring_15_count: 0,
    expiring_30_count: 0,
  });
  const [batchFilter, setBatchFilter] = useState<'in_stock' | 'expired' | 'expiring_15' | 'expiring_30' | 'all'>('in_stock');
  const [batchQuery, setBatchQuery] = useState('');
  const [disposeTarget, setDisposeTarget] = useState<BatchAlertItem | null>(null);
  const [disposeQty, setDisposeQty] = useState(1);
  const [disposeReason, setDisposeReason] = useState('Hết hạn sử dụng');

  // Tab 2: Purchase orders
  const poSearchRef = useRef<HTMLInputElement>(null);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [showPoModal, setShowPoModal] = useState(false);
  const [poDetail, setPoDetail] = useState<PurchaseOrderDetail | null>(null);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poLines, setPoLines] = useState<PoDraftLine[]>([]);
  const [poLastAdded, setPoLastAdded] = useState<{
    barcode: string;
    name: string;
    unitName: string;
    quantity: number;
  } | null>(null);
  const [poScanError, setPoScanError] = useState('');
  const [poDiscount, setPoDiscount] = useState(0);
  const [poPaid, setPoPaid] = useState(0);
  const [poPayMethod, setPoPayMethod] = useState<'cash' | 'transfer'>('transfer');
  const [poNotes, setPoNotes] = useState('');
  const [poSaving, setPoSaving] = useState(false);

  // Tab 3: Stocktake
  const [stRows, setStRows] = useState<StocktakeRow[]>([]);
  const [stNotes, setStNotes] = useState('');
  const [stSaving, setStSaving] = useState(false);

  // Tab 4: Movements
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movFilter, setMovFilter] = useState('');

  const loadCatalog = useCallback(async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        apiFetch<{ products: ProductWithUnits[] }>('/api/products?status=active&limit=24&skip_count=1'),
        apiFetch<{ suppliers: Supplier[] }>('/api/suppliers'),
      ]);
      setProducts(pRes.products);
      setSuppliers(sRes.suppliers);
    } catch {
      // ignore
    }
  }, []);

  const loadBatches = useCallback(async () => {
    try {
      const params = new URLSearchParams({ filter: batchFilter });
      if (batchQuery.trim()) params.set('q', batchQuery.trim());
      const res = await apiFetch<{ batches: BatchAlertItem[]; alerts: BatchAlertSummary }>(
        `/api/inventory/batches?${params.toString()}`
      );
      setBatches(res.batches);
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được danh sách lô hàng.');
    }
  }, [batchFilter, batchQuery]);

  const loadPurchaseOrders = useCallback(async () => {
    try {
      const res = await apiFetch<{ purchase_orders: PurchaseOrder[] }>(
        '/api/inventory/purchase-orders?limit=100'
      );
      setPurchaseOrders(res.purchase_orders);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được phiếu nhập.');
    }
  }, []);

  const loadMovements = useCallback(async () => {
    try {
      const qs = movFilter ? `?type=${movFilter}` : '';
      const res = await apiFetch<{ movements: StockMovement[] }>(`/api/inventory/movements${qs}`);
      setMovements(res.movements);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được thẻ kho.');
    }
  }, [movFilter]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (tab === 'batches') void loadBatches();
    else if (tab === 'purchases') void loadPurchaseOrders();
    else if (tab === 'movements') void loadMovements();
  }, [tab, loadBatches, loadPurchaseOrders, loadMovements]);

  // Helper flash message
  function flashSuccess(msg: string) {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 3500);
  }

  // Disposal submit
  async function handleDispose(e: FormEvent) {
    e.preventDefault();
    if (!disposeTarget) return;
    setError('');
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/disposal', {
        method: 'POST',
        body: JSON.stringify({
          batch_id: disposeTarget.id,
          quantity: disposeQty,
          reason: disposeReason.trim(),
        }),
      });
      setDisposeTarget(null);
      flashSuccess(res.message);
      void loadBatches();
      void loadCatalog();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Xuất hủy thất bại.');
    }
  }

  // PO calculations
  function addPoLine(product: ProductWithUnits, unit?: ProductUnit, matchedBarcode?: string | null) {
    const targetUnit =
      unit ?? product.units.find((u) => u.is_base === 1) ?? product.units[0];
    if (!targetUnit) return;
    const displayCode = matchedBarcode || targetUnit.barcode || product.sku;
    setPoScanError('');
    playScanBeep();

    const existing = poLines.find(
      (l) => l.product.id === product.id && l.unit_id === targetUnit.id
    );
    if (existing) {
      const nextQty = Number((existing.quantity + 1).toFixed(2));
      setPoLines((prev) =>
        prev.map((l) =>
          l.key === existing.key ? { ...l, quantity: nextQty } : l
        )
      );
      setPoLastAdded({
        barcode: displayCode,
        name: product.name,
        unitName: targetUnit.unit_name,
        quantity: nextQty,
      });
      return;
    }

    setPoLines((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        product,
        unit_id: targetUnit.id,
        conversion_rate: targetUnit.conversion_rate,
        quantity: 1,
        unit_cost: Math.round((product.cost_price ?? 0) * targetUnit.conversion_rate),
        vat_rate: product.vat_rate > 0 ? product.vat_rate : 0,
        batch_code: '',
        expiry_date: '',
      },
    ]);
    setPoLastAdded({
      barcode: displayCode,
      name: product.name,
      unitName: targetUnit.unit_name,
      quantity: 1,
    });
  }

  const poSubtotal = poLines.reduce((s, l) => s + Math.round(l.unit_cost * l.quantity), 0);
  const poVat = poLines.reduce(
    (s, l) => s + (l.vat_rate > 0 ? Math.round((l.unit_cost * l.quantity * l.vat_rate) / 100) : 0),
    0
  );
  const poTotal = Math.max(0, poSubtotal - poDiscount + poVat);
  const poDebt = Math.max(0, poTotal - poPaid);

  async function handleSavePo(e: FormEvent) {
    e.preventDefault();
    if (poLines.length === 0) {
      setError('Vui lòng thêm ít nhất 1 sản phẩm vào phiếu nhập.');
      return;
    }
    setError('');
    setPoSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: poSupplierId || null,
          discount_amount: poDiscount,
          paid_amount: poPaid,
          payment_method: poPayMethod,
          notes: poNotes,
          items: poLines.map((l) => ({
            product_id: l.product.id,
            unit_id: l.unit_id,
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            vat_rate: l.vat_rate,
            batch_code: l.batch_code,
            expiry_date: l.expiry_date || null,
          })),
        }),
      });
      setShowPoModal(false);
      setPoLines([]);
      setPoLastAdded(null);
      setPoScanError('');
      setPoDiscount(0);
      setPoPaid(0);
      setPoNotes('');
      flashSuccess(res.message);
      void loadPurchaseOrders();
      void loadCatalog();
      void loadBatches();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Tạo phiếu nhập thất bại.');
    } finally {
      setPoSaving(false);
    }
  }

  async function viewPoDetail(id: string) {
    try {
      const res = await apiFetch<{ purchase_order: PurchaseOrderDetail }>(
        `/api/inventory/purchase-orders/${id}`
      );
      setPoDetail(res.purchase_order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được chi tiết phiếu nhập.');
    }
  }

  // Stocktake add by search/barcode
  function addStocktakeProduct(found: ProductWithUnits) {
    setError('');
    setStRows((prev) => {
      if (prev.some((r) => r.product.id === found.id)) return prev;
      return [...prev, { product: found, actual_stock: found.total_stock }];
    });
  }

  async function submitStocktake() {
    if (stRows.length === 0) return;
    setError('');
    setStSaving(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/inventory/stocktake', {
        method: 'POST',
        body: JSON.stringify({
          notes: stNotes,
          items: stRows.map((r) => ({
            product_id: r.product.id,
            actual_stock: r.actual_stock,
          })),
        }),
      });
      setStRows([]);
      setStNotes('');
      flashSuccess(res.message);
      void loadCatalog();
      void loadBatches();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cân bằng kho thất bại.');
    } finally {
      setStSaving(false);
    }
  }

  const tabs: { key: TabKey; label: string; icon: typeof Clock }[] = [
    { key: 'batches', label: 'Lô & Cận Date', icon: AlertTriangle },
    { key: 'purchases', label: 'Nhập hàng NCC', icon: PackagePlus },
    { key: 'stocktake', label: 'Kiểm kho', icon: ClipboardCheck },
    { key: 'movements', label: 'Thẻ kho', icon: History },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Kho hàng, Lô & Hạn sử dụng</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Nhập hàng NCC tự cập nhật giá vốn bình quân, cảnh báo cận date, kiểm kho & xuất hủy.
          </p>
        </div>
        <button
          onClick={() => {
            setPoLines([]);
            setPoLastAdded(null);
            setPoScanError('');
            setPoDiscount(0);
            setPoPaid(0);
            setPoNotes('');
            setShowPoModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tạo phiếu nhập hàng
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700 font-medium">
          {success}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                active
                  ? 'bg-[#0088ff] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Batches & Expiry */}
      {tab === 'batches' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <button
              onClick={() => setBatchFilter('expired')}
              className={`p-4 rounded-xl border text-left cursor-pointer transition ${
                batchFilter === 'expired'
                  ? 'border-red-500 bg-red-50'
                  : 'border-slate-200 bg-white hover:bg-red-50/40'
              }`}
            >
              <div className="text-xs font-semibold text-red-700 uppercase">Đã hết hạn</div>
              <div className="text-2xl font-extrabold text-red-600 mt-1">{alerts.expired_count} lô</div>
            </button>
            <button
              onClick={() => setBatchFilter('expiring_15')}
              className={`p-4 rounded-xl border text-left cursor-pointer transition ${
                batchFilter === 'expiring_15'
                  ? 'border-amber-500 bg-amber-50'
                  : 'border-slate-200 bg-white hover:bg-amber-50/40'
              }`}
            >
              <div className="text-xs font-semibold text-amber-800 uppercase">Còn ≤ 15 ngày</div>
              <div className="text-2xl font-extrabold text-amber-600 mt-1">
                {alerts.expiring_15_count} lô
              </div>
            </button>
            <button
              onClick={() => setBatchFilter('expiring_30')}
              className={`p-4 rounded-xl border text-left cursor-pointer transition ${
                batchFilter === 'expiring_30'
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-slate-200 bg-white hover:bg-blue-50/40'
              }`}
            >
              <div className="text-xs font-semibold text-blue-700 uppercase">Còn ≤ 30 ngày</div>
              <div className="text-2xl font-extrabold text-[#0070d6] mt-1">
                {alerts.expiring_30_count} lô
              </div>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={batchQuery}
                onChange={(e) => setBatchQuery(e.target.value)}
                placeholder="Tìm theo tên SP, mã SKU hoặc số lô..."
                className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value as typeof batchFilter)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="in_stock">Lô còn tồn kho</option>
              <option value="expired">Đã hết hạn</option>
              <option value="expiring_15">Cận date ≤ 15 ngày</option>
              <option value="expiring_30">Cận date ≤ 30 ngày</option>
              <option value="all">Tất cả lô</option>
            </select>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Sản phẩm</th>
                    <th className="px-4 py-3 font-semibold">Số lô</th>
                    <th className="px-4 py-3 font-semibold">Hạn sử dụng</th>
                    <th className="px-4 py-3 font-semibold text-right">Tồn lô</th>
                    <th className="px-4 py-3 font-semibold text-right">Giá vốn lô</th>
                    <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {batches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Không có lô hàng nào phù hợp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    batches.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{b.product_name}</div>
                          <div className="text-xs text-slate-500 font-mono">{b.product_sku}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{b.batch_code}</td>
                        <td className="px-4 py-3">
                          {b.expiry_date ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs">{b.expiry_date.slice(0, 10)}</span>
                              {b.days_until_expiry !== null && b.days_until_expiry < 0 && (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-semibold">
                                  Quá hạn {Math.abs(b.days_until_expiry)} ngày
                                </span>
                              )}
                              {b.days_until_expiry !== null &&
                                b.days_until_expiry >= 0 &&
                                b.days_until_expiry <= 15 && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                                    Còn {b.days_until_expiry} ngày
                                  </span>
                                )}
                              {b.days_until_expiry !== null &&
                                b.days_until_expiry > 15 &&
                                b.days_until_expiry <= 30 && (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
                                    Còn {b.days_until_expiry} ngày
                                  </span>
                                )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Không theo dõi HSD</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-bold">
                          {b.quantity} {b.base_unit}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700">
                          {formatVnd(b.cost_price ?? 0)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {b.quantity > 0 && (
                            <button
                              onClick={() => {
                                setDisposeTarget(b);
                                setDisposeQty(b.quantity);
                                setDisposeReason(
                                  b.days_until_expiry !== null && b.days_until_expiry < 0
                                    ? 'Hết hạn sử dụng'
                                    : 'Hư hỏng / móp méo'
                                );
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xuất hủy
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
        </div>
      )}

      {/* TAB 2: Purchase Orders */}
      {tab === 'purchases' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mã phiếu</th>
                  <th className="px-4 py-3 font-semibold">Thời gian</th>
                  <th className="px-4 py-3 font-semibold">Nhà cung cấp</th>
                  <th className="px-4 py-3 font-semibold text-center">Số dòng</th>
                  <th className="px-4 py-3 font-semibold text-right">Tổng nhập</th>
                  <th className="px-4 py-3 font-semibold text-right">Đã trả</th>
                  <th className="px-4 py-3 font-semibold text-right">Còn nợ</th>
                  <th className="px-4 py-3 font-semibold text-right">Xem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchaseOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      Chưa có phiếu nhập hàng nào.
                    </td>
                  </tr>
                ) : (
                  purchaseOrders.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                        {po.po_code}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(po.created_at)}
                      </td>
                      <td className="px-4 py-3 text-slate-800">
                        {po.supplier_name || <span className="text-slate-400">NCC lẻ</span>}
                      </td>
                      <td className="px-4 py-3 text-center">{po.item_count ?? 0}</td>
                      <td className="px-4 py-3 text-right font-bold">{formatVnd(po.total_amount)}</td>
                      <td className="px-4 py-3 text-right text-emerald-700">
                        {formatVnd(po.paid_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-red-600">
                        {formatVnd(po.debt_amount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => viewPoDetail(po.id)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0088ff] cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Stocktake */}
      {tab === 'stocktake' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <ProductSearchInput
              mode="stocktake"
              localCatalog={products}
              placeholder="Quét mã vạch, nhập 6 số cuối, SKU hoặc tên sản phẩm để kiểm kê..."
              onSelect={(p) => addStocktakeProduct(p)}
              onNotFound={(q) => setError(`Không tìm thấy sản phẩm "${q}".`)}
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Sản phẩm</th>
                  <th className="px-4 py-3 font-semibold text-right">Tồn hệ thống</th>
                  <th className="px-4 py-3 font-semibold text-center w-32">Thực đếm</th>
                  <th className="px-4 py-3 font-semibold text-right">Chênh lệch</th>
                  <th className="px-4 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                      Quét mã vạch sản phẩm ở trên để bắt đầu kiểm kê.
                    </td>
                  </tr>
                ) : (
                  stRows.map((r) => {
                    const diff = Number((r.actual_stock - r.product.total_stock).toFixed(4));
                    const baseBarcode =
                      r.product.units.find((u) => u.is_base === 1)?.barcode ||
                      r.product.units[0]?.barcode;
                    return (
                      <tr key={r.product.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{r.product.name}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {baseBarcode ? `${baseBarcode} • ${r.product.sku}` : r.product.sku}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {r.product.total_stock} {r.product.base_unit}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={r.actual_stock}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setStRows((prev) =>
                                prev.map((x) =>
                                  x.product.id === r.product.id ? { ...x, actual_stock: val } : x
                                )
                              );
                            }}
                            className="w-24 text-center px-2 py-1 rounded border border-slate-300 font-bold"
                          />
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold ${
                            diff === 0
                              ? 'text-slate-400'
                              : diff > 0
                              ? 'text-emerald-700'
                              : 'text-red-600'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                        <td className="px-2 py-3">
                          <button
                            onClick={() =>
                              setStRows((prev) => prev.filter((x) => x.product.id !== r.product.id))
                            }
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>

            {stRows.length > 0 && (
              <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row gap-3 justify-between items-center bg-slate-50">
                <input
                  type="text"
                  value={stNotes}
                  onChange={(e) => setStNotes(e.target.value)}
                  placeholder="Ghi chú kiểm kho..."
                  className="w-full sm:max-w-sm px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                />
                <button
                  disabled={stSaving}
                  onClick={submitStocktake}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {stSaving ? 'Đang cân bằng...' : `Cân bằng kho (${stRows.length} SP)`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Stock Movements */}
      {tab === 'movements' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-3">
            <select
              value={movFilter}
              onChange={(e) => setMovFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="">Tất cả loại biến động</option>
              <option value="purchase">Nhập hàng NCC</option>
              <option value="sale">Bán hàng POS</option>
              <option value="return">Khách trả hàng</option>
              <option value="adjust">Kiểm kho / Điều chỉnh</option>
              <option value="disposal">Xuất hủy</option>
            </select>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Thời gian</th>
                    <th className="px-4 py-3 font-semibold">Loại</th>
                    <th className="px-4 py-3 font-semibold">Sản phẩm</th>
                    <th className="px-4 py-3 font-semibold">Số lô</th>
                    <th className="px-4 py-3 font-semibold text-right">Thay đổi</th>
                    <th className="px-4 py-3 font-semibold">Chứng từ / Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                        Chưa có biến động kho nào.
                      </td>
                    </tr>
                  ) : (
                    movements.map((m) => {
                      const badge = MOVEMENT_LABELS[m.movement_type];
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {formatDateTime(m.created_at)}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {m.product_name}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500">
                            {m.batch_code || '—'}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-bold ${
                              m.quantity_change >= 0 ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}{' '}
                            {m.base_unit}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <span className="font-mono font-semibold mr-1.5">{m.reference_id}</span>
                            {m.notes}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Create PO Modal */}
      {showPoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePo}
            className="bg-white rounded-2xl shadow-xl w-full max-w-5xl max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-lg font-bold text-slate-900">Tạo phiếu nhập hàng NCC</h3>
              <button
                type="button"
                onClick={() => {
                  setShowPoModal(false);
                  setPoLastAdded(null);
                  setPoScanError('');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Non-scrolling top bar so ProductSearchInput dropdown is never clipped */}
            <div className="px-6 pt-4 pb-3 border-b border-slate-100 bg-slate-50/70 space-y-3 relative z-30 shrink-0">
              <div className="grid sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nhà cung cấp
                  </label>
                  <select
                    value={poSupplierId}
                    onChange={(e) => setPoSupplierId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">-- NCC lẻ (không ghi công nợ) --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-8">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                    <ScanBarcode className="w-3.5 h-3.5 text-[#0088ff]" />
                    Nhập mã vạch, 6 số cuối mã vạch, tên sản phẩm hoặc quét bằng máy quét
                  </label>
                  <ProductSearchInput
                    mode="purchase"
                    inputRef={poSearchRef}
                    localCatalog={products}
                    autoFocus
                    placeholder="Quét mã vạch, nhập 6 số cuối hoặc tên hàng hóa để thêm vào phiếu..."
                    onSelect={(p, u, bc) => addPoLine(p, u, bc)}
                    onNotFound={(q) => {
                      setPoLastAdded(null);
                      setPoScanError(`Không tìm thấy sản phẩm với mã vạch / từ khóa: "${q}"`);
                    }}
                  />
                </div>
              </div>

              {poLastAdded && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  <span className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      Đã thêm:{' '}
                      <strong className="font-mono text-emerald-950">{poLastAdded.barcode}</strong> —{' '}
                      <strong>{poLastAdded.name}</strong> ({poLastAdded.unitName}, SL:{' '}
                      <strong>{poLastAdded.quantity}</strong>)
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPoLastAdded(null)}
                    className="text-emerald-600 hover:text-emerald-900 shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {poScanError && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  <span>{poScanError}</span>
                  <button
                    type="button"
                    onClick={() => setPoScanError('')}
                    className="text-red-500 hover:text-red-800 shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="p-6 overflow-y-auto overflow-x-hidden flex-1 space-y-4">
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-2 py-2 text-left">Sản phẩm</th>
                      <th className="px-2 py-2 text-left w-24">ĐVT nhập</th>
                      <th className="px-2 py-2 text-center w-16">SL</th>
                      <th className="px-2 py-2 text-right w-28">Giá nhập (₫)</th>
                      <th className="px-2 py-2 text-center w-20">VAT</th>
                      <th className="px-2 py-2 text-left w-24">Số lô</th>
                      <th className="px-2 py-2 text-left w-32">Hạn sử dụng</th>
                      <th className="px-2 py-2 text-right w-24">Thành tiền</th>
                      <th className="px-1 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {poLines.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                          Quét mã vạch, nhập 6 số cuối hoặc tìm tên sản phẩm ở ô trên để thêm vào phiếu nhập.
                        </td>
                      </tr>
                    ) : (
                      poLines.map((l) => {
                        const lineSub = Math.round(l.unit_cost * l.quantity);
                        const lineVat =
                          l.vat_rate > 0 ? Math.round((lineSub * l.vat_rate) / 100) : 0;
                        const selectedUnit = l.product.units.find((u) => u.id === l.unit_id);
                        const lineBarcode = selectedUnit?.barcode || l.product.sku;
                        return (
                          <tr key={l.key}>
                            <td className="px-2 py-2 min-w-[160px]">
                              <div className="font-mono text-[11px] font-bold text-slate-700">
                                {lineBarcode}
                              </div>
                              <div className="font-medium text-slate-900">{l.product.name}</div>
                            </td>
                            <td className="px-2 py-2">
                              <select
                                value={l.unit_id}
                                onChange={(e) => {
                                  const u = l.product.units.find((x) => x.id === e.target.value);
                                  if (!u) return;
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key
                                        ? {
                                            ...x,
                                            unit_id: u.id,
                                            conversion_rate: u.conversion_rate,
                                            unit_cost: Math.round(
                                              (l.product.cost_price ?? 0) * u.conversion_rate
                                            ),
                                          }
                                        : x
                                    )
                                  );
                                }}
                                className="px-1.5 py-1 border border-slate-300 rounded bg-white w-full"
                              >
                                {l.product.units.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.unit_name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                value={l.quantity}
                                onChange={(e) =>
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key
                                        ? { ...x, quantity: Number(e.target.value) || 0 }
                                        : x
                                    )
                                  )
                                }
                                className="w-16 text-center px-1.5 py-1 border border-slate-300 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min={0}
                                step={100}
                                value={l.unit_cost}
                                onChange={(e) =>
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key
                                        ? { ...x, unit_cost: Number(e.target.value) || 0 }
                                        : x
                                    )
                                  )
                                }
                                className="w-28 text-right px-1.5 py-1 border border-slate-300 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <select
                                value={l.vat_rate}
                                onChange={(e) =>
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key
                                        ? { ...x, vat_rate: Number(e.target.value) }
                                        : x
                                    )
                                  )
                                }
                                className="px-1 py-1 border border-slate-300 rounded bg-white w-full"
                              >
                                {VAT_RATES.map((v) => (
                                  <option key={v.value} value={v.value}>
                                    {v.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="text"
                                value={l.batch_code}
                                onChange={(e) =>
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key ? { ...x, batch_code: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="Tự sinh"
                                className="w-24 px-1.5 py-1 border border-slate-300 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="date"
                                value={l.expiry_date}
                                onChange={(e) =>
                                  setPoLines((prev) =>
                                    prev.map((x) =>
                                      x.key === l.key ? { ...x, expiry_date: e.target.value } : x
                                    )
                                  )
                                }
                                className="px-1.5 py-1 border border-slate-300 rounded"
                              />
                            </td>
                            <td className="px-2 py-2 text-right font-bold">
                              {formatVnd(lineSub + lineVat)}
                            </td>
                            <td className="px-1 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => setPoLines((prev) => prev.filter((x) => x.key !== l.key))}
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 bg-slate-50 rounded-xl p-4 border border-slate-200">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">Ghi chú phiếu nhập</label>
                  <textarea
                    rows={2}
                    value={poNotes}
                    onChange={(e) => setPoNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  />
                </div>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Tiền hàng:</span>
                    <span className="font-medium">{formatVnd(poSubtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Thuế VAT đầu vào:</span>
                    <span className="font-medium">{formatVnd(poVat)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600">Chiết khấu NCC:</span>
                    <input
                      type="number"
                      min={0}
                      value={poDiscount}
                      onChange={(e) => setPoDiscount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-28 text-right px-2 py-1 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div className="flex justify-between font-bold text-base pt-1 border-t border-slate-200">
                    <span>Tổng cần trả:</span>
                    <span className="text-[#0070d6]">{formatVnd(poTotal)}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2 pt-1">
                    <select
                      value={poPayMethod}
                      onChange={(e) => setPoPayMethod(e.target.value as 'cash' | 'transfer')}
                      className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                    >
                      <option value="transfer">Chi CK</option>
                      <option value="cash">Chi TM</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={poTotal}
                      value={poPaid}
                      onChange={(e) => setPoPaid(Math.max(0, Number(e.target.value) || 0))}
                      className="w-32 text-right px-2 py-1 border border-slate-300 rounded bg-white font-bold"
                    />
                  </div>
                  <div className="flex justify-between text-xs font-bold text-red-600">
                    <span>Ghi công nợ NCC:</span>
                    <span>{formatVnd(poDebt)}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowPoModal(false);
                  setPoLastAdded(null);
                  setPoScanError('');
                }}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={poSaving || poLines.length === 0}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {poSaving ? 'Đang nhập kho...' : 'Hoàn tất nhập hàng'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PO Detail Modal */}
      {poDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Chi tiết phiếu nhập {poDetail.po_code}
              </h3>
              <button onClick={() => setPoDetail(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              <div className="text-sm text-slate-600">
                NCC: <strong>{poDetail.supplier_name || 'NCC lẻ'}</strong> • Người lập:{' '}
                <strong>{poDetail.user_name}</strong> • Tổng:{' '}
                <strong className="text-[#0070d6]">{formatVnd(poDetail.total_amount)}</strong>
              </div>
              <table className="w-full text-xs border border-slate-200 rounded-xl overflow-hidden">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Sản phẩm</th>
                    <th className="px-3 py-2 text-left">Số lô / HSD</th>
                    <th className="px-3 py-2 text-center">SL nhập</th>
                    <th className="px-3 py-2 text-right">Đơn giá</th>
                    <th className="px-3 py-2 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {poDetail.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.product_name}</td>
                      <td className="px-3 py-2 font-mono">
                        {it.batch_code} {it.expiry_date ? `• ${it.expiry_date.slice(0, 10)}` : ''}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {it.quantity} {it.unit_name}
                      </td>
                      <td className="px-3 py-2 text-right">{formatVnd(it.unit_cost)}</td>
                      <td className="px-3 py-2 text-right font-bold">{formatVnd(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Disposal Modal */}
      {disposeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleDispose}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Xuất hủy lô hàng</h3>
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm">
              <div className="font-bold text-red-900">{disposeTarget.product_name}</div>
              <div className="text-xs text-red-700 mt-0.5">
                Lô: {disposeTarget.batch_code} • Tồn hiện tại: {disposeTarget.quantity}{' '}
                {disposeTarget.base_unit}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Số lượng hủy ({disposeTarget.base_unit})
              </label>
              <input
                type="number"
                required
                min={0.1}
                max={disposeTarget.quantity}
                step="any"
                value={disposeQty}
                onChange={(e) => setDisposeQty(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Lý do xuất hủy</label>
              <input
                type="text"
                required
                value={disposeReason}
                onChange={(e) => setDisposeReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDisposeTarget(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer"
              >
                Xác nhận xuất hủy
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
