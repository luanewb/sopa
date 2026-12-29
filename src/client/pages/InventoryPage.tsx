import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Tag,
  RefreshCw,
  ShoppingCart,
  Download,
  Plus,
  Search,
  AlertTriangle,
  Trash2,
  ArrowLeft,
  Save,
} from 'lucide-react';
import type {
  BatchAlertItem,
  BatchAlertSummary,
  Category,
  ProductWithUnits,
  StocktakeSession,
} from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  monthStartDateInput,
  SunoInfoboxCircle,
  SunoModal,
  SunoPaginationFooter,
  todayDateInput,
} from '../components/SunoUI';
import ProductSearchInput from '../components/ProductSearchInput';

type StockTab = 'stock' | 'inout' | 'stocktake' | 'fefo';

export default function InventoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as StockTab) || 'stock';
  const [tab, setTab] = useState<StockTab>(
    ['stock', 'inout', 'stocktake', 'fefo'].includes(initialTab) ? initialTab : 'stock'
  );

  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [msg, setMsg] = useState('');

  // Tab 1: Tồn kho
  const [stockQ, setStockQ] = useState('');
  const [stockCat, setStockCat] = useState('');
  const [stockBrand, setStockBrand] = useState('');
  const [stockFilter, setStockFilter] = useState(() => searchParams.get('filter') ?? 'in_stock');
  const [stockPage, setStockPage] = useState(1);
  const [stockLimit, setStockLimit] = useState(25);
  const [stockData, setStockData] = useState<{
    date: string;
    total: number;
    total_qty: number;
    total_cost_value: number;
    total_sell_value: number;
    items: {
      id: string;
      sku: string;
      name: string;
      base_unit: string;
      stock_qty: number;
      cost_value: number;
      sell_value: number;
    }[];
  }>({ date: todayDateInput(), total: 0, total_qty: 0, total_cost_value: 0, total_sell_value: 0, items: [] });

  // Tab 2: Nhập xuất tồn
  const [ioFrom, setIoFrom] = useState(monthStartDateInput());
  const [ioTo, setIoTo] = useState(todayDateInput());
  const [ioQ, setIoQ] = useState('');
  const [ioCat, setIoCat] = useState('');
  const [ioData, setIoData] = useState<{
    kpis: { opening_qty: number; in_qty: number; out_qty: number; closing_qty: number };
    total: number;
    items: { id: string; sku: string; name: string; opening_qty: number; in_qty: number; out_qty: number; closing_qty: number }[];
  }>({ kpis: { opening_qty: 0, in_qty: 0, out_qty: 0, closing_qty: 0 }, total: 0, items: [] });

  // Tab 3: Kiểm kê
  const [sessions, setSessions] = useState<StocktakeSession[]>([]);
  const [creatingStocktake, setCreatingStocktake] = useState(false);
  const [stLines, setStLines] = useState<{ product: ProductWithUnits; actual_qty: number }[]>([]);
  const [stNotes, setStNotes] = useState('');

  // Tab 4: Lô & Hạn sử dụng (FEFO)
  const [batches, setBatches] = useState<BatchAlertItem[]>([]);
  const [batchSummary, setBatchSummary] = useState<BatchAlertSummary>({
    expired_count: 0,
    expiring_15_count: 0,
    expiring_30_count: 0,
  });
  const [batchFilter, setBatchFilter] = useState<'in_stock' | 'expired' | 'expiring_15' | 'expiring_30'>('in_stock');
  const [disposeTarget, setDisposeTarget] = useState<BatchAlertItem | null>(null);
  const [disposeQty, setDisposeQty] = useState(1);
  const [disposeReason, setDisposeReason] = useState('Hàng hết hạn sử dụng');

  const switchTab = (t: StockTab) => {
    setTab(t);
    setCreatingStocktake(false);
    setSearchParams(t === 'stock' ? {} : { tab: t });
  };

  useEffect(() => {
    apiFetch<{ categories: Category[] }>('/api/categories').then((r) => setCategories(r.categories)).catch(() => {});
    apiFetch<{ brands: string[] }>('/api/products/brands').then((r) => setBrands(r.brands)).catch(() => {});
  }, []);

  const loadStock = useCallback(async () => {
    const qs = new URLSearchParams({
      stock_filter: stockFilter,
      page: String(stockPage),
      limit: String(stockLimit),
    });
    if (stockQ.trim()) qs.set('q', stockQ.trim());
    if (stockCat) qs.set('category_id', stockCat);
    if (stockBrand) qs.set('brand', stockBrand);
    try {
      const r = await apiFetch<typeof stockData>(`/api/inventory/stock-summary?${qs.toString()}`);
      setStockData(r);
    } catch {
      // ignore
    }
  }, [stockBrand, stockCat, stockFilter, stockLimit, stockPage, stockQ]);

  const loadInOut = useCallback(async () => {
    const qs = new URLSearchParams({ from: ioFrom, to: ioTo });
    if (ioQ.trim()) qs.set('q', ioQ.trim());
    if (ioCat) qs.set('category_id', ioCat);
    try {
      const r = await apiFetch<typeof ioData>(`/api/inventory/in-out-stock?${qs.toString()}`);
      setIoData(r);
    } catch {
      // ignore
    }
  }, [ioCat, ioFrom, ioQ, ioTo]);

  const loadStocktakes = useCallback(async () => {
    try {
      const r = await apiFetch<{ sessions: StocktakeSession[] }>('/api/inventory/stocktakes');
      setSessions(r.sessions);
    } catch {
      // ignore
    }
  }, []);

  const loadBatches = useCallback(async () => {
    try {
      const r = await apiFetch<{
        batches?: BatchAlertItem[];
        alerts?: BatchAlertSummary;
        summary?: BatchAlertSummary;
      }>(`/api/inventory/batches?filter=${batchFilter}`);
      setBatches(Array.isArray(r.batches) ? r.batches : []);
      const summary = r.alerts ?? r.summary;
      setBatchSummary({
        expired_count: Number(summary?.expired_count ?? 0),
        expiring_15_count: Number(summary?.expiring_15_count ?? 0),
        expiring_30_count: Number(summary?.expiring_30_count ?? 0),
      });
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không thể tải danh sách lô & hạn sử dụng.');
    }
  }, [batchFilter]);

  useEffect(() => {
    if (tab === 'stock') void loadStock();
    if (tab === 'inout') void loadInOut();
    if (tab === 'stocktake') void loadStocktakes();
    if (tab === 'fefo') void loadBatches();
  }, [loadBatches, loadInOut, loadStock, loadStocktakes, tab]);

  async function submitStocktake() {
    if (stLines.length === 0) {
      setMsg('Chưa chọn sản phẩm kiểm kê.');
      return;
    }
    try {
      const r = await apiFetch<{ message: string }>('/api/inventory/stocktakes', {
        method: 'POST',
        body: JSON.stringify({
          notes: stNotes,
          balance_now: true,
          items: stLines.map((l) => ({ product_id: l.product.id, actual_qty: l.actual_qty })),
        }),
      });
      setMsg(r.message);
      setStLines([]);
      setStNotes('');
      setCreatingStocktake(false);
      void loadStocktakes();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi cân bằng kiểm kê.');
    }
  }

  async function submitDisposal() {
    if (!disposeTarget) return;
    try {
      const r = await apiFetch<{ message: string }>('/api/inventory/disposal', {
        method: 'POST',
        body: JSON.stringify({ batch_id: disposeTarget.id, quantity: disposeQty, reason: disposeReason }),
      });
      setMsg(r.message);
      setDisposeTarget(null);
      void loadBatches();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi xuất hủy lô.');
    }
  }

  return (
    <div className="space-y-3">
      {/* 4 Suno Tabs (with FEFO preserved in Tab 4!) */}
      <div className="suno-tabs">
        {[
          { id: 'stock' as const, label: 'Tồn kho' },
          { id: 'inout' as const, label: 'Nhập xuất tồn' },
          { id: 'stocktake' as const, label: 'Kiểm kê' },
          { id: 'fefo' as const, label: 'Lô & Hạn sử dụng (FEFO)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`suno-tab ${tab === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && (
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer font-bold">×</button>
        </div>
      )}

      {/* TAB 1: TỒN KHO */}
      {tab === 'stock' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={stockQ}
              onChange={(e) => setStockQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadStock()}
              placeholder="Nhập tên hoặc mã hàng hóa để tìm kiếm"
              className="suno-input min-w-[230px]"
            />
            <select value={stockCat} onChange={(e) => setStockCat(e.target.value)} className="suno-select">
              <option value="">--Tất cả nhóm hàng--</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={stockBrand} onChange={(e) => setStockBrand(e.target.value)} className="suno-select">
              <option value="">--Tất cả NSX--</option>
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <select
              value={stockFilter}
              onChange={(e) => { setStockFilter(e.target.value); setStockPage(1); }}
              className="suno-select"
            >
              <option value="all">--Tất cả bộ lọc--</option>
              <option value="in_stock">Chỉ lấy hàng tồn</option>
              <option value="out_of_stock">Hết hàng</option>
              <option value="low_stock">Sắp hết hàng</option>
              <option value="over_stock">Vượt định mức</option>
              <option value="slow_moving">Tồn kho lâu</option>
            </select>
            <button type="button" onClick={() => void loadStock()} className="suno-btn suno-btn-primary">
              <Search className="w-3.5 h-3.5" /> Xem
            </button>
            <button
              type="button"
              onClick={() =>
                exportRowsToExcel(
                  stockData.items.map((it) => ({
                    'Mã hàng': it.sku,
                    'Tên hàng hóa': it.name,
                    'SL tồn': it.stock_qty,
                    'Vốn tồn kho': it.cost_value,
                    'Giá trị tồn kho': it.sell_value,
                  })),
                  `ton-kho-${stockData.date}.xlsx`,
                  'TonKho'
                )
              }
              className="suno-btn suno-btn-success ml-auto"
            >
              <Download className="w-3.5 h-3.5" /> Xuất excel
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <SunoInfoboxCircle circleColor="#9abc32" icon={<Calendar className="w-5 h-5" />} value={formatVnDate(stockData.date)} label="Ngày lập" />
            <SunoInfoboxCircle circleColor="#6fb3e0" icon={<Tag className="w-5 h-5" />} value={formatMoney(stockData.total_qty)} label="SL tồn kho" />
            <SunoInfoboxCircle circleColor="#e8b110" icon={<RefreshCw className="w-5 h-5" />} value={formatMoney(stockData.total_cost_value)} label="Vốn tồn kho" />
            <SunoInfoboxCircle circleColor="#d53f40" icon={<ShoppingCart className="w-5 h-5" />} value={formatMoney(stockData.total_sell_value)} label="Giá trị tồn kho" />
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-8 text-center"><input type="checkbox" /></th>
                  <th>Mã hàng hóa</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-right">SL</th>
                  <th className="text-right">Vốn tồn kho</th>
                  <th className="text-right">Giá trị tồn kho</th>
                </tr>
              </thead>
              <tbody>
                {stockData.items.map((it) => (
                  <tr key={it.id}>
                    <td className="text-center"><input type="checkbox" /></td>
                    <td className="text-[#555]">{it.sku}</td>
                    <td className="font-medium">{it.name}</td>
                    <td className={`text-right font-semibold ${it.stock_qty <= 0 ? 'text-[#d15b47]' : ''}`}>
                      {it.stock_qty}
                    </td>
                    <td className="text-right">{formatMoney(it.cost_value)}</td>
                    <td className="text-right font-bold">{formatMoney(it.sell_value)}</td>
                  </tr>
                ))}
                {stockData.items.length === 0 && (
                  <tr><td colSpan={6} className="text-center py-8 text-[#999]">Không có hàng hóa phù hợp bộ lọc.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <SunoPaginationFooter page={stockPage} limit={stockLimit} total={stockData.total} onPageChange={setStockPage} onLimitChange={(l) => { setStockLimit(l); setStockPage(1); }} />
        </div>
      )}

      {/* TAB 2: NHẬP XUẤT TỒN */}
      {tab === 'inout' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <input type="text" value={ioQ} onChange={(e) => setIoQ(e.target.value)} placeholder="Tên / mã hàng..." className="suno-input" />
            <input type="date" value={ioFrom} onChange={(e) => setIoFrom(e.target.value)} className="suno-input" />
            <span>-</span>
            <input type="date" value={ioTo} onChange={(e) => setIoTo(e.target.value)} className="suno-input" />
            <select value={ioCat} onChange={(e) => setIoCat(e.target.value)} className="suno-select">
              <option value="">--Nhóm hàng--</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button type="button" onClick={() => void loadInOut()} className="suno-btn suno-btn-primary">Xem</button>
            <button
              type="button"
              onClick={() => exportRowsToExcel(ioData.items.map((it) => ({
                'Mã hàng': it.sku, 'Tên hàng': it.name, 'Tồn đầu kỳ': it.opening_qty, 'SL nhập': it.in_qty, 'SL xuất': it.out_qty, 'Tồn cuối kỳ': it.closing_qty,
              })), `nhap-xuat-ton-${ioFrom}-${ioTo}.xlsx`, 'NhapXuatTon')}
              className="suno-btn suno-btn-success ml-auto"
            >
              <Download className="w-3.5 h-3.5" /> Xuất excel
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <SunoInfoboxCircle circleColor="#6fb3e0" icon={<Tag className="w-5 h-5" />} value={formatMoney(ioData.kpis.opening_qty)} label="Tồn đầu kỳ" />
            <SunoInfoboxCircle circleColor="#9abc32" icon={<Plus className="w-5 h-5" />} value={formatMoney(ioData.kpis.in_qty)} label="SL nhập" />
            <SunoInfoboxCircle circleColor="#e8b110" icon={<ShoppingCart className="w-5 h-5" />} value={formatMoney(ioData.kpis.out_qty)} label="SL xuất" />
            <SunoInfoboxCircle circleColor="#d53f40" icon={<RefreshCw className="w-5 h-5" />} value={formatMoney(ioData.kpis.closing_qty)} label="Tồn cuối kỳ" />
          </div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Mã hàng hóa</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-right">Tồn đầu kỳ</th>
                  <th className="text-right">SL nhập</th>
                  <th className="text-right">SL xuất</th>
                  <th className="text-right">Tồn cuối kỳ</th>
                </tr>
              </thead>
              <tbody>
                {ioData.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.sku}</td>
                    <td>{it.name}</td>
                    <td className="text-right">{it.opening_qty}</td>
                    <td className="text-right text-[#3c763d]">{it.in_qty}</td>
                    <td className="text-right text-[#d15b47]">{it.out_qty}</td>
                    <td className="text-right font-bold">{it.closing_qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: KIỂM KÊ */}
      {tab === 'stocktake' && !creatingStocktake && (
        <div className="space-y-2.5">
          <div className="flex justify-between items-center">
            <span className="text-[#707070]">Danh sách phiếu kiểm kê & cân bằng kho (PKK)</span>
            <button type="button" onClick={() => setCreatingStocktake(true)} className="suno-btn suno-btn-primary">
              <Plus className="w-3.5 h-3.5" /> Tạo phiếu
            </button>
          </div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th className="text-right">Số lượng SP</th>
                  <th className="text-right">Chênh lệch</th>
                  <th>Tình trạng</th>
                  <th>Người tạo</th>
                  <th>Ngày tạo</th>
                  <th>Người cân bằng</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="font-semibold text-[#428bca]">{s.code}</td>
                    <td className="text-right">{s.total_items}</td>
                    <td className={`text-right font-bold ${s.total_diff < 0 ? 'text-[#d15b47]' : 'text-[#3c763d]'}`}>
                      {s.total_diff > 0 ? `+${s.total_diff}` : s.total_diff}
                    </td>
                    <td><span className="suno-badge suno-badge-green">{s.status === 'completed' ? 'Đã kiểm kê' : 'Đang kiểm kê'}</span></td>
                    <td>{s.created_by_name || '—'}</td>
                    <td>{formatVnDate(s.created_at, true)}</td>
                    <td>{s.balanced_by_name || '—'}</td>
                  </tr>
                ))}
                {sessions.length === 0 && (
                  <tr><td colSpan={7} className="text-center py-8 text-[#999]">Chưa có phiếu kiểm kê nào.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stocktake' && creatingStocktake && (
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <h4 className="text-[15px] font-bold text-[#0b87c9]">Lập phiếu kiểm kê kho mới</h4>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => void submitStocktake()} className="suno-btn suno-btn-primary">
                <Save className="w-3.5 h-3.5" /> Lưu & Cân bằng kho
              </button>
              <button type="button" onClick={() => setCreatingStocktake(false)} className="suno-btn suno-btn-default">
                <ArrowLeft className="w-3.5 h-3.5" /> Trở về
              </button>
            </div>
          </div>
          <ProductSearchInput
            mode="stocktake"
            placeholder="Quét mã vạch hoặc tìm sản phẩm cần kiểm kê..."
            onSelect={(p) => {
              setStLines((prev) =>
                prev.some((x) => x.product.id === p.id)
                  ? prev
                  : [...prev, { product: p, actual_qty: Math.max(0, p.total_stock) }]
              );
            }}
          />
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Mã hàng</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-right">Tồn hệ thống</th>
                  <th className="text-center w-28">Thực tế</th>
                  <th className="text-right">Chênh lệch</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {stLines.map((l, idx) => {
                  const diff = l.actual_qty - l.product.total_stock;
                  return (
                    <tr key={l.product.id}>
                      <td>{l.product.sku}</td>
                      <td>{l.product.name}</td>
                      <td className="text-right">{l.product.total_stock}</td>
                      <td className="text-center">
                        <input
                          type="number"
                          min={0}
                          value={l.actual_qty}
                          onChange={(e) =>
                            setStLines((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, actual_qty: Math.max(0, Number(e.target.value) || 0) } : x))
                            )
                          }
                          className="suno-input suno-input-sm w-24 text-center"
                        />
                      </td>
                      <td className={`text-right font-bold ${diff < 0 ? 'text-[#d15b47]' : diff > 0 ? 'text-[#3c763d]' : ''}`}>
                        {diff > 0 ? `+${diff}` : diff}
                      </td>
                      <td className="text-center">
                        <button type="button" onClick={() => setStLines((prev) => prev.filter((_, i) => i !== idx))} className="text-[#dd5a43] cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <input value={stNotes} onChange={(e) => setStNotes(e.target.value)} placeholder="Ghi chú kiểm kê..." className="suno-input w-full" />
        </div>
      )}

      {/* TAB 4: LÔ & HẠN SỬ DỤNG (FEFO — SOPA FEATURE PRESERVED 100%) */}
      {tab === 'fefo' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button type="button" onClick={() => setBatchFilter('expired')} className="p-3 bg-[#d53f40] text-white text-left rounded-[2px] cursor-pointer">
              <div className="text-[12.5px] opacity-90">Đã hết hạn</div>
              <div className="text-[22px] font-bold">{batchSummary.expired_count} lô</div>
            </button>
            <button type="button" onClick={() => setBatchFilter('expiring_15')} className="p-3 bg-[#e8b110] text-white text-left rounded-[2px] cursor-pointer">
              <div className="text-[12.5px] opacity-90">Cận date ≤ 15 ngày</div>
              <div className="text-[22px] font-bold">{batchSummary.expiring_15_count} lô</div>
            </button>
            <button type="button" onClick={() => setBatchFilter('expiring_30')} className="p-3 bg-[#6fb3e0] text-white text-left rounded-[2px] cursor-pointer">
              <div className="text-[12.5px] opacity-90">Cận date ≤ 30 ngày</div>
              <div className="text-[22px] font-bold">{batchSummary.expiring_30_count} lô</div>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value as typeof batchFilter)} className="suno-select">
              <option value="in_stock">Tất cả các lô còn tồn</option>
              <option value="expired">Đã hết hạn</option>
              <option value="expiring_15">≤ 15 ngày</option>
              <option value="expiring_30">≤ 30 ngày</option>
            </select>
            <AlertTriangle className="w-4 h-4 text-[#f0ad4e]" />
            <span className="text-[12.5px] text-[#707070]">Ưu tiên xuất bán theo thứ tự FEFO (lô hết hạn trước xuất trước).</span>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Mã hàng</th>
                  <th>Tên hàng hóa</th>
                  <th>Mã lô</th>
                  <th>Hạn sử dụng</th>
                  <th className="text-right">SL tồn lô</th>
                  <th className="w-24 text-center">Xuất hủy</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td>{b.product_sku}</td>
                    <td className="font-medium">{b.product_name}</td>
                    <td>{b.batch_code}</td>
                    <td>
                      {b.expiry_date || '—'}
                      {b.days_until_expiry !== null && (
                        <span className={`ml-2 suno-badge ${b.days_until_expiry < 0 ? 'suno-badge-red' : b.days_until_expiry <= 15 ? 'suno-badge-orange' : 'suno-badge-blue'}`}>
                          {b.days_until_expiry < 0 ? `Quá hạn ${Math.abs(b.days_until_expiry)} ngày` : `Còn ${b.days_until_expiry} ngày`}
                        </span>
                      )}
                    </td>
                    <td className="text-right font-bold">{b.quantity} {b.base_unit}</td>
                    <td className="text-center">
                      {b.quantity > 0 ? (
                        <button
                          type="button"
                          onClick={() => { setDisposeTarget(b); setDisposeQty(b.quantity); setDisposeReason('Hàng hết hạn sử dụng'); }}
                          className="suno-btn suno-btn-danger suno-btn-sm"
                        >
                          Xuất hủy
                        </button>
                      ) : (
                        <span className="text-[#999]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {batches.length === 0 && (
                  <tr><td colSpan={6} className="text-center py-8 text-[#999]">Không có lô hàng nào phù hợp.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {disposeTarget && (
        <SunoModal
          title={`Xuất hủy lô ${disposeTarget.batch_code}`}
          onClose={() => setDisposeTarget(null)}
          maxWidth="max-w-sm"
          footer={
            <>
              <button type="button" onClick={() => setDisposeTarget(null)} className="suno-btn suno-btn-default">Hủy</button>
              <button type="button" onClick={() => void submitDisposal()} className="suno-btn suno-btn-danger">Xác nhận xuất hủy</button>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div><strong>{disposeTarget.product_name}</strong> (Tồn lô: {disposeTarget.quantity})</div>
            <div>
              <label className="block font-semibold mb-1">Số lượng hủy</label>
              <input type="number" min={0.01} max={disposeTarget.quantity} value={disposeQty} onChange={(e) => setDisposeQty(Number(e.target.value) || 0)} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Lý do xuất hủy</label>
              <input value={disposeReason} onChange={(e) => setDisposeReason(e.target.value)} className="suno-input w-full" />
            </div>
          </div>
        </SunoModal>
      )}
    </div>
  );
}
