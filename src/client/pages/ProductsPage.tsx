import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Barcode,
  ChevronDown,
  Search,
  Download,
  Upload,
  FolderTree,
} from 'lucide-react';
import type { Category, ProductWithUnits, StockMovement } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  SunoModal,
  SunoPaginationFooter,
} from '../components/SunoUI';
import CategoryManagerModal from '../components/CategoryManagerModal';
import SapoImportModal from '../components/SapoImportModal';

function SunoSearchPlusIcon() {
  return (
    <svg
      className="w-5 h-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <circle cx="10.5" cy="10.5" r="7" strokeWidth="2.3" />
      <path d="M15.8 15.8L21 21" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M10.5 7.2v6.6M7.2 10.5h6.6" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

function SunoCloudUploadIcon() {
  return (
    <svg
      className="w-[23px] h-[23px]"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z"
      />
    </svg>
  );
}

function SunoCopyIcon() {
  return (
    <svg
      className="w-[19px] h-[19px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 16H5.5A1.5 1.5 0 0 1 4 14.5v-11A1.5 1.5 0 0 1 5.5 2H11l3 3v2" />
      <path d="M11 2v3h3" />
      <path d="M9.5 7H16l4 4v8.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 8 19.5v-11A1.5 1.5 0 0 1 9.5 7Z" />
      <path d="M16 7v4h4" />
    </svg>
  );
}

function SunoPauseIcon() {
  return (
    <svg
      className="w-[18px] h-[18px]"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="5" y="4" width="5.5" height="16" rx="1" />
      <rect x="13.5" y="4" width="5.5" height="16" rx="1" />
    </svg>
  );
}

function SunoPlayIcon() {
  return (
    <svg
      className="w-[18px] h-[18px]"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M6 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 6 4.5Z" />
    </svg>
  );
}

function SunoEditIcon() {
  return (
    <svg
      className="w-[19px] h-[19px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z" />
    </svg>
  );
}

function SunoTrashIcon() {
  return (
    <svg
      className="w-[19px] h-[19px]"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2" />
      <path d="M5.5 6l1 14a2 2 0 0 0 2 1.85h7a2 2 0 0 0 2-1.85l1-14" />
      <path d="M9.5 10.5v7M12 10.5v7M14.5 10.5v7" />
    </svg>
  );
}

export default function ProductsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const canEdit = user?.role === 'admin' || user?.role === 'warehouse';

  const [products, setProducts] = useState<ProductWithUnits[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [loading, setLoading] = useState(false);

  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [stockFilter, setStockFilter] = useState(() => searchParams.get('filter') ?? '');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [excelMenuOpen, setExcelMenuOpen] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [stockCardProduct, setStockCardProduct] = useState<ProductWithUnits | null>(null);
  const [stockCardRows, setStockCardRows] = useState<StockMovement[]>([]);
  const [msg, setMsg] = useState('');

  const loadMeta = useCallback(async () => {
    try {
      const [cRes, bRes] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/api/categories'),
        apiFetch<{ brands: string[] }>('/api/products/brands'),
      ]);
      setCategories(cRes.categories);
      setBrands(bRes.brands);
    } catch {
      // ignore
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status,
        page: String(page),
        limit: String(limit),
      });
      if (q.trim()) qs.set('q', q.trim());
      if (categoryId) qs.set('category_id', categoryId);
      if (brand) qs.set('brand', brand);
      if (stockFilter) qs.set('stock_filter', stockFilter);

      const res = await apiFetch<{ products: ProductWithUnits[]; total: number }>(
        `/api/products?${qs.toString()}`
      );
      setProducts(res.products);
      setTotal(res.total);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi tải hàng hóa.');
    } finally {
      setLoading(false);
    }
  }, [brand, categoryId, limit, page, q, status, stockFilter]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  async function openStockCard(p: ProductWithUnits) {
    setStockCardProduct(p);
    setStockCardRows([]);
    try {
      const res = await apiFetch<{ movements: StockMovement[] }>(
        `/api/inventory/movements?product_id=${p.id}&limit=50`
      );
      setStockCardRows(res.movements);
    } catch {
      // ignore
    }
  }

  async function toggleActive(p: ProductWithUnits) {
    try {
      await apiFetch(`/api/products/${p.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          sku: p.sku,
          name: p.name,
          category_id: p.category_id,
          brand: p.brand,
          cost_price: p.cost_price ?? 0,
          vat_rate: p.vat_rate,
          min_stock: p.min_stock,
          max_stock: p.max_stock ?? 100,
          allow_negative_stock: p.allow_negative_stock ?? 1,
          show_on_pos: p.show_on_pos ?? 1,
          image_url: p.image_url ?? '',
          track_batch: p.track_batch,
          is_active: p.is_active === 1 ? 0 : 1,
          notes: p.notes,
          units: p.units.map((u) => ({
            id: u.id,
            unit_name: u.unit_name,
            conversion_rate: u.conversion_rate,
            barcode: u.barcode,
            sell_price: u.sell_price,
            is_base: u.is_base,
          })),
        }),
      });
      void loadProducts();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không thể đổi trạng thái.');
    }
  }

  async function handleDelete(p: ProductWithUnits) {
    if (!confirm(`Xóa hoặc ngừng kinh doanh sản phẩm "${p.name}"?`)) return;
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      void loadProducts();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không thể xóa sản phẩm.');
    }
  }

  function handleExportExcel() {
    exportRowsToExcel(
      products.map((p) => {
        const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
        return {
          'Mã SKU': p.sku,
          'Tên hàng hóa': p.name,
          'Mã vạch': base?.barcode || '',
          'ĐVT': p.base_unit,
          'Nhóm hàng': p.category_name || '',
          'Nhà sản xuất': p.brand || '',
          'Tồn kho': p.total_stock,
          'Giá bán': base?.sell_price ?? 0,
          ...(user?.role !== 'cashier' ? { 'Giá vốn': p.cost_price ?? 0 } : {}),
          'VAT': p.vat_rate,
        };
      }),
      'danh-sach-hang-hoa.xlsx',
      'HangHoa'
    );
  }

  function formatPriceRange(p: ProductWithUnits): string {
    if (p.units.length === 0) return '0';
    const prices = p.units.map((u) => u.sell_price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max ? formatMoney(min) : `${formatMoney(min)} - ${formatMoney(max)}`;
  }

  const allSelected = products.length > 0 && products.every((p) => selectedIds.has(p.id));
  const selectedProducts = products.filter((p) => selectedIds.has(p.id));

  return (
    <div className="space-y-3">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Hàng hóa</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => navigate('/products/add')}
              className="suno-btn suno-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm hàng hóa
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              navigate('/products/print-barcode', { state: { selectedProducts } })
            }
            className="suno-btn suno-btn-primary"
          >
            <Barcode className="w-3.5 h-3.5" /> In mã vạch
            {selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExcelMenuOpen((v) => !v)}
              className="suno-btn suno-btn-primary"
            >
              Excel <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {excelMenuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setExcelMenuOpen(false)} />
                <div className="absolute right-0 mt-1 w-48 bg-white border border-[#ccc] shadow-md rounded-[2px] py-1 z-30 text-[13px]">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setExcelMenuOpen(false);
                        setShowImportModal(true);
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" /> Nhập excel (Sapo)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setExcelMenuOpen(false);
                      handleExportExcel();
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Xuất excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExcelMenuOpen(false);
                      setShowCategoryModal(true);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                  >
                    <FolderTree className="w-3.5 h-3.5" /> Quản lý nhóm hàng
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void loadProducts()}
          placeholder="Nhập tên hoặc mã hàng (hỗ trợ 6 số cuối barcode) và nhấn Tìm kiếm"
          className="suno-input flex-1 min-w-[240px] max-w-[360px]"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setPage(1);
          }}
          className="suno-select"
        >
          <option value="active">Hàng đang kinh doanh</option>
          <option value="inactive">Hàng đã ngừng kinh doanh</option>
          <option value="all">Tất cả trạng thái</option>
        </select>
        <select
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
          className="suno-select max-w-[180px]"
        >
          <option value="">--Tất cả nhóm hàng--</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="__none__">--Hàng chưa phân loại--</option>
        </select>
        <select
          value={brand}
          onChange={(e) => {
            setBrand(e.target.value);
            setPage(1);
          }}
          className="suno-select max-w-[170px]"
        >
          <option value="">--Tất cả NSX--</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={(e) => {
            setStockFilter(e.target.value);
            setPage(1);
          }}
          className="suno-select"
        >
          <option value="">--Tất cả lọc nhanh--</option>
          <option value="in_stock">Còn hàng</option>
          <option value="out_of_stock">Hết hàng</option>
          <option value="low_stock">Sắp hết hàng</option>
          <option value="over_stock">Vượt định mức</option>
          <option value="no_sell_price">Chưa có giá bán</option>
          <option value="no_cost_price">Chưa có giá vốn</option>
          <option value="uncategorized">Chưa phân loại</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            void loadProducts();
          }}
          className="suno-btn suno-btn-primary"
        >
          <Search className="w-3.5 h-3.5" /> Tìm kiếm
        </button>
      </div>

      {msg && (
        <div className="p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] text-[13px] rounded-[2px]">
          {msg}
        </div>
      )}

      {/* Table */}
      <div className="suno-table-wrap">
        <table className="suno-table">
          <thead>
            <tr>
              <th className="w-8 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(new Set(products.map((p) => p.id)));
                    } else {
                      setSelectedIds(new Set());
                    }
                  }}
                />
              </th>
              <th>Hàng hóa</th>
              <th>Mã hàng hóa</th>
              <th className="text-right w-16">SL</th>
              <th className="text-right w-36">Giá bán</th>
              <th>Nhóm hàng</th>
              <th>Nhà sản xuất</th>
              <th className="text-center w-20">Thẻ kho</th>
              <th className="text-center w-16">Hình</th>
              <th className="text-center w-36" />
            </tr>
          </thead>
          <tbody>
            {loading && products.length === 0 ? (
              <tr>
                <td colSpan={10} className="text-center py-8 text-[#888]">
                  Đang tải hàng hóa...
                </td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={10} className="text-center py-8 text-[#888]">
                  Không tìm thấy hàng hóa nào.
                </td>
              </tr>
            ) : (
              products.map((p) => {
                const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
                const isMulti = p.units.length > 1;
                return (
                  <tr key={p.id}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={(e) => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(p.id);
                            else next.delete(p.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => canEdit && navigate(`/products/${p.id}/edit`)}
                        className="text-[#428bca] hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer text-left"
                      >
                        {p.name}
                      </button>
                      {isMulti && (
                        <div className="text-[11.5px] text-[#5c9e31] mt-0.5">
                          ({p.units.map((u) => `${u.unit_name}: ${formatMoney(u.sell_price)}`).join(' - ')})
                        </div>
                      )}
                    </td>
                    <td className="text-[#555]">{base?.barcode || p.sku}</td>
                    <td
                      className={`text-right font-semibold ${
                        p.total_stock <= 0 ? 'text-[#f89406]' : ''
                      }`}
                    >
                      {p.total_stock}
                    </td>
                    <td className="text-right font-bold">{formatPriceRange(p)}</td>
                    <td>{p.category_name || ''}</td>
                    <td>{p.brand || ''}</td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => void openStockCard(p)}
                        className="inline-flex items-center justify-center p-0.5 text-[#2b7dbc] hover:opacity-75 transition-opacity cursor-pointer"
                        title="Xem thẻ kho"
                      >
                        <SunoSearchPlusIcon />
                      </button>
                    </td>
                    <td className="text-center">
                      {p.image_url ? (
                        <button
                          type="button"
                          onClick={() => canEdit && navigate(`/products/${p.id}/edit`)}
                          className={`inline-flex items-center justify-center p-0.5 ${canEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                          title={canEdit ? 'Đổi hình ảnh' : 'Hình sản phẩm'}
                        >
                          <img src={p.image_url} alt={p.name} className="w-7 h-7 object-cover rounded-[2px]" />
                        </button>
                      ) : canEdit ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/products/${p.id}/edit`)}
                          className="inline-flex items-center justify-center p-0.5 text-[#2b7dbc] hover:opacity-75 transition-opacity cursor-pointer"
                          title="Thêm hình ảnh"
                        >
                          <SunoCloudUploadIcon />
                        </button>
                      ) : (
                        <span className="inline-flex items-center justify-center text-[#2b7dbc] opacity-70">
                          <SunoCloudUploadIcon />
                        </span>
                      )}
                    </td>
                    <td className="text-center whitespace-nowrap">
                      {canEdit && (
                        <div className="inline-flex items-center justify-center gap-3">
                          <button
                            type="button"
                            onClick={() => navigate(`/products/add?copy=${p.id}`)}
                            className="inline-flex items-center justify-center p-0.5 text-[#2b7dbc] hover:opacity-75 transition-opacity cursor-pointer"
                            title="Sao chép"
                          >
                            <SunoCopyIcon />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleActive(p)}
                            className={`inline-flex items-center justify-center p-0.5 hover:opacity-75 transition-opacity cursor-pointer ${
                              p.is_active === 1 ? 'text-[#b04c8f]' : 'text-[#69aa46]'
                            }`}
                            title={p.is_active === 1 ? 'Ngừng kinh doanh' : 'Kích hoạt lại'}
                          >
                            {p.is_active === 1 ? <SunoPauseIcon /> : <SunoPlayIcon />}
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/products/${p.id}/edit`)}
                            className="inline-flex items-center justify-center p-0.5 text-[#2b7dbc] hover:opacity-75 transition-opacity cursor-pointer"
                            title="Sửa"
                          >
                            <SunoEditIcon />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(p)}
                            className="inline-flex items-center justify-center p-0.5 text-[#d9534f] hover:opacity-75 transition-opacity cursor-pointer"
                            title="Xóa"
                          >
                            <SunoTrashIcon />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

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
          <span>
            SL hàng hóa/SL chủng loại:{' '}
            <strong className="text-[#d15b47]">
              {formatMoney(total)} / {formatMoney(categories.length)}
            </strong>
          </span>
        }
      />

      {/* Stock Card Modal */}
      {stockCardProduct && (
        <SunoModal
          title={`Thẻ kho: ${stockCardProduct.name} (${stockCardProduct.sku})`}
          onClose={() => setStockCardProduct(null)}
          maxWidth="max-w-3xl"
        >
          <div className="suno-table-wrap max-h-[420px] overflow-y-auto">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Chứng từ</th>
                  <th>Loại</th>
                  <th className="text-right">Thay đổi</th>
                  <th>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {stockCardRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-6 text-[#999]">
                      Chưa có lịch sử xuất/nhập kho.
                    </td>
                  </tr>
                ) : (
                  stockCardRows.map((m) => (
                    <tr key={m.id}>
                      <td className="whitespace-nowrap">{formatVnDate(m.created_at, true)}</td>
                      <td className="font-semibold text-[#428bca]">{m.reference_id}</td>
                      <td>{m.movement_type}</td>
                      <td
                        className={`text-right font-bold ${
                          m.quantity_change >= 0 ? 'text-[#3c763d]' : 'text-[#d15b47]'
                        }`}
                      >
                        {m.quantity_change > 0 ? `+${m.quantity_change}` : m.quantity_change}
                      </td>
                      <td>{m.notes}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SunoModal>
      )}

      {showCategoryModal && (
        <CategoryManagerModal
          categories={categories}
          onChanged={() => {
            void loadMeta();
            void loadProducts();
          }}
          onClose={() => setShowCategoryModal(false)}
        />
      )}

      {showImportModal && (
        <SapoImportModal
          defaultEntity="products"
          allowedEntities={['products']}
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            setShowImportModal(false);
            void loadMeta();
            void loadProducts();
          }}
        />
      )}
    </div>
  );
}
