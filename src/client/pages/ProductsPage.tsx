import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Search,
  FolderKanban,
  FileSpreadsheet,
  Download,
  Printer,
  Pencil,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  formatVatLabel,
  type Category,
  type ProductWithUnits,
} from '../../shared/types';
import { ApiError, apiFetch, formatVnd } from '../lib/api';
import { formatStockWithUnits } from '../lib/barcode';
import { exportProductsToExcel } from '../lib/excel';
import CategoryManagerModal from '../components/CategoryManagerModal';
import ProductFormModal from '../components/ProductFormModal';
import SapoImportModal from '../components/SapoImportModal';
import BarcodePrintModal from '../components/BarcodePrintModal';

const PAGE_SIZE = 50;

export default function ProductsPage() {
  const [products, setProducts] = useState<ProductWithUnits[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [showCatModal, setShowCatModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [formProduct, setFormProduct] = useState<ProductWithUnits | null | undefined>(undefined);
  const [printTarget, setPrintTarget] = useState<ProductWithUnits | null | undefined>(undefined);

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiFetch<{ categories: Category[] }>('/api/categories');
      setCategories(res.categories);
    } catch {
      // ignore non-critical error
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (categoryId) params.set('category_id', categoryId);
      params.set('status', status);
      if (lowStockOnly) params.set('low_stock', '1');
      params.set('limit', String(PAGE_SIZE));
      params.set('page', String(page));

      const res = await apiFetch<{ products: ProductWithUnits[]; total: number }>(
        `/api/products?${params.toString()}`
      );
      setProducts(res.products);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được danh sách hàng hóa.');
    } finally {
      setLoading(false);
    }
  }, [query, categoryId, status, lowStockOnly, page]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    setPage(1);
  }, [query, categoryId, status, lowStockOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProducts();
    }, 280);
    return () => clearTimeout(timer);
  }, [loadProducts]);

  async function handleDelete(p: ProductWithUnits) {
    if (!confirm(`Xóa hoặc ngừng kinh doanh sản phẩm "${p.name}"?`)) return;
    setError('');
    try {
      await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
      void loadProducts();
      void loadCategories();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa sản phẩm.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Hàng hóa & Mã vạch</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Đang hiển thị <strong>{products.length}</strong> / {total} sản phẩm • Hỗ trợ đa đơn vị tính & thuế VAT
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowCatModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
          >
            <FolderKanban className="w-4 h-4 text-slate-500" />
            Nhóm hàng
          </button>
          <button
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-sm font-semibold text-emerald-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Import Sapo
          </button>
          <button
            onClick={() => exportProductsToExcel(products)}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Xuất Excel
          </button>
          <button
            onClick={() => setPrintTarget(null)}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-500" />
            In tem
          </button>
          <button
            onClick={() => setFormProduct(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm hàng hóa
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Filter bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tên hàng, mã SKU hoặc quét mã vạch trực tiếp..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
          />
        </div>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">Tất cả nhóm hàng</option>
          <option value="__none__">Chưa phân nhóm</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name} ({cat.product_count ?? 0})
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as 'active' | 'inactive' | 'all')}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="active">Đang kinh doanh</option>
          <option value="inactive">Ngừng kinh doanh</option>
          <option value="all">Tất cả trạng thái</option>
        </select>
        <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-700 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="rounded border-slate-300 text-amber-600"
          />
          Sắp hết tồn
        </label>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Sản phẩm</th>
                <th className="px-4 py-3 font-semibold">Đơn vị & Giá bán</th>
                <th className="px-4 py-3 font-semibold text-right">Giá vốn</th>
                <th className="px-4 py-3 font-semibold text-center">VAT</th>
                <th className="px-4 py-3 font-semibold">Tồn kho</th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Đang tải danh sách hàng hóa...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <p className="text-slate-500 font-medium">Chưa có hàng hóa nào.</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Bấm &ldquo;Thêm hàng hóa&rdquo; hoặc &ldquo;Import Sapo&rdquo; để nhập nhanh từ Excel.
                    </p>
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const isLow = p.total_stock <= p.min_stock;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 align-top">
                      <td className="px-4 py-3 min-w-[220px]">
                        <div className="font-semibold text-slate-900 flex items-center gap-2">
                          <span>{p.name}</span>
                          {p.is_active === 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                              Ngừng bán
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono">{p.sku}</span>
                          {p.category_name && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">
                              {p.category_name}
                            </span>
                          )}
                          {p.brand && <span>• {p.brand}</span>}
                        </div>
                      </td>

                      <td className="px-4 py-3 min-w-[220px]">
                        <div className="flex flex-col gap-1">
                          {p.units.map((u) => (
                            <div
                              key={u.id}
                              className="flex items-center justify-between gap-3 text-xs bg-slate-50 border border-slate-200/80 rounded-md px-2 py-1"
                            >
                              <span className="font-medium text-slate-700">
                                {u.unit_name}
                                {u.is_base === 0 && ` (×${u.conversion_rate})`}
                              </span>
                              <span className="font-bold text-slate-900">
                                {formatVnd(u.sell_price)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-slate-700 whitespace-nowrap">
                        {formatVnd(p.cost_price ?? 0)}
                      </td>

                      <td className="px-4 py-3 text-center">
                        <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {formatVatLabel(p.vat_rate)}
                        </span>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div
                          className={`text-sm font-semibold flex items-center gap-1 ${
                            isLow ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isLow && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                          {formatStockWithUnits(p.total_stock, p.base_unit, p.units)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Định mức tối thiểu: {p.min_stock} {p.base_unit}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        <button
                          onClick={() => setPrintTarget(p)}
                          title="In tem mã vạch"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setFormProduct(p)}
                          title="Sửa sản phẩm"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0088ff] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(p)}
                          title="Xóa / Ngừng kinh doanh"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-sm">
            <span className="text-slate-600">
              Trang <strong>{page}</strong> / {Math.max(1, Math.ceil(total / PAGE_SIZE))} ({total}{' '}
              sản phẩm)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-medium cursor-pointer"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={page >= Math.ceil(total / PAGE_SIZE) || loading}
                onClick={() => setPage((p) => Math.min(Math.ceil(total / PAGE_SIZE), p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-medium cursor-pointer"
              >
                Sau
              </button>
            </div>
          </div>
        )}
      </div>

      {showCatModal && (
        <CategoryManagerModal
          categories={categories}
          onClose={() => setShowCatModal(false)}
          onChanged={() => {
            void loadCategories();
            void loadProducts();
          }}
        />
      )}

      {formProduct !== undefined && (
        <ProductFormModal
          product={formProduct}
          categories={categories}
          onClose={() => setFormProduct(undefined)}
          onSaved={() => {
            setFormProduct(undefined);
            void loadProducts();
            void loadCategories();
          }}
        />
      )}

      {showImportModal && (
        <SapoImportModal
          defaultEntity="products"
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            void loadProducts();
            void loadCategories();
          }}
        />
      )}

      {printTarget !== undefined && (
        <BarcodePrintModal
          products={products}
          initialProduct={printTarget}
          onClose={() => setPrintTarget(undefined)}
        />
      )}
    </div>
  );
}
