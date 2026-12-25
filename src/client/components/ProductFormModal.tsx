import { useState, type FormEvent } from 'react';
import { X, Plus, Trash2, Sparkles } from 'lucide-react';
import {
  VAT_RATES,
  type Category,
  type ProductWithUnits,
} from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { generateInternalEan13 } from '../lib/barcode';

interface EditableUnit {
  id?: string;
  unit_name: string;
  conversion_rate: number;
  barcode: string;
  sell_price: number;
  is_base: boolean;
}

interface ProductFormModalProps {
  product: ProductWithUnits | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}

export default function ProductFormModal({
  product,
  categories,
  onClose,
  onSaved,
}: ProductFormModalProps) {
  const isEditing = !!product;

  const [name, setName] = useState(product?.name ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [categoryId, setCategoryId] = useState(product?.category_id ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [costPrice, setCostPrice] = useState(product?.cost_price ?? 0);
  const [vatRate, setVatRate] = useState(product?.vat_rate ?? 8);
  const [minStock, setMinStock] = useState(product?.min_stock ?? 5);
  const [maxStock, setMaxStock] = useState(product?.max_stock ?? 100);
  const [allowNegative, setAllowNegative] = useState((product?.allow_negative_stock ?? 1) === 1);
  const [showOnPos, setShowOnPos] = useState((product?.show_on_pos ?? 1) === 1);
  const [imageUrl, setImageUrl] = useState(product?.image_url ?? '');
  const [initialStock, setInitialStock] = useState(0);
  const [trackBatch, setTrackBatch] = useState((product?.track_batch ?? 1) === 1);
  const [isActive, setIsActive] = useState((product?.is_active ?? 1) === 1);
  const [notes, setNotes] = useState(product?.notes ?? '');

  const [units, setUnits] = useState<EditableUnit[]>(() => {
    if (product && product.units.length > 0) {
      return product.units.map((u) => ({
        id: u.id,
        unit_name: u.unit_name,
        conversion_rate: u.conversion_rate,
        barcode: u.barcode ?? '',
        sell_price: u.sell_price,
        is_base: u.is_base === 1,
      }));
    }
    return [
      {
        unit_name: 'Cái',
        conversion_rate: 1,
        barcode: '',
        sell_price: 0,
        is_base: true,
      },
    ];
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const baseSellPrice = units.find((u) => u.is_base)?.sell_price ?? 0;

  function updateUnit(idx: number, patch: Partial<EditableUnit>) {
    setUnits((prev) =>
      prev.map((u, i) => {
        if (i !== idx) return u;
        const next = { ...u, ...patch };
        // Auto-suggest sell price when user edits conversion rate for a new conversion unit
        if (
          !u.is_base &&
          patch.conversion_rate !== undefined &&
          u.sell_price === Math.round(baseSellPrice * u.conversion_rate)
        ) {
          next.sell_price = Math.round(baseSellPrice * patch.conversion_rate);
        }
        return next;
      })
    );
  }

  function addConversionUnit() {
    setUnits((prev) => [
      ...prev,
      {
        unit_name: prev.length === 1 ? 'Lốc' : 'Thùng',
        conversion_rate: prev.length === 1 ? 6 : 24,
        barcode: '',
        sell_price: Math.round(baseSellPrice * (prev.length === 1 ? 6 : 24)),
        is_base: false,
      },
    ]);
  }

  function removeUnit(idx: number) {
    setUnits((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        sku: sku.trim(),
        name: name.trim(),
        category_id: categoryId || null,
        brand: brand.trim(),
        cost_price: Math.round(Number(costPrice) || 0),
        vat_rate: Number(vatRate),
        min_stock: Number(minStock) || 0,
        max_stock: Number(maxStock) || 100,
        allow_negative_stock: allowNegative ? 1 : 0,
        show_on_pos: showOnPos ? 1 : 0,
        image_url: imageUrl.trim(),
        track_batch: trackBatch ? 1 : 0,
        is_active: isActive ? 1 : 0,
        notes: notes.trim(),
        ...(isEditing ? {} : { initial_stock: Number(initialStock) || 0 }),
        units: units.map((u) => ({
          id: u.id,
          unit_name: u.unit_name.trim(),
          conversion_rate: u.is_base ? 1 : Number(u.conversion_rate),
          barcode: u.barcode.trim() || null,
          sell_price: Math.round(Number(u.sell_price) || 0),
          is_base: u.is_base ? 1 : 0,
        })),
      };

      if (isEditing && product) {
        await apiFetch(`/api/products/${product.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu sản phẩm.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">
            {isEditing ? `Sửa hàng hóa: ${product?.sku}` : 'Thêm hàng hóa mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Basic Info */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tên hàng hóa <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Nước ngọt Coca-Cola 320ml"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Mã SKU (để trống tự sinh)
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder="VD: SP0001"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nhóm hàng</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              >
                <option value="">-- Chưa phân nhóm --</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Thương hiệu</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="VD: Vinamilk, Unilever..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Thuế suất VAT
              </label>
              <select
                value={vatRate}
                onChange={(e) => setVatRate(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              >
                {VAT_RATES.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.fullLabel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Giá vốn đơn vị cơ bản (₫)
              </label>
              <input
                type="number"
                min={0}
                step={100}
                value={costPrice}
                onChange={(e) => setCostPrice(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tồn tối thiểu
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={minStock}
                  onChange={(e) => setMinStock(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              {!isEditing && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Tồn đầu kỳ
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={initialStock}
                    onChange={(e) => setInitialStock(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Multi-unit & Barcode table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Đơn vị tính & Mã vạch (tự quy đổi tồn kho)
                </h4>
                <p className="text-xs text-slate-500">
                  Ví dụ: Lon (hệ số 1), Lốc (hệ số 6), Thùng (hệ số 24). Bán 1 thùng tự trừ 24 lon.
                </p>
              </div>
              <button
                type="button"
                onClick={addConversionUnit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#0070d6] hover:bg-blue-100 text-xs font-semibold cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Thêm đơn vị quy đổi
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Đơn vị tính</th>
                    <th className="px-3 py-2 text-left w-24">Quy đổi</th>
                    <th className="px-3 py-2 text-left w-36">Giá bán (₫)</th>
                    <th className="px-3 py-2 text-left">Mã vạch (Barcode)</th>
                    <th className="px-2 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {units.map((u, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          required
                          value={u.unit_name}
                          onChange={(e) => updateUnit(idx, { unit_name: e.target.value })}
                          placeholder="Lon / Lốc / Thùng"
                          className="w-full min-w-[90px] px-2.5 py-1.5 rounded border border-slate-300 text-sm"
                        />
                        {u.is_base && (
                          <span className="inline-block text-[10px] font-semibold text-blue-700 mt-0.5">
                            Đơn vị cơ bản
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          min={u.is_base ? 1 : 2}
                          step="any"
                          disabled={u.is_base}
                          required
                          value={u.conversion_rate}
                          onChange={(e) =>
                            updateUnit(idx, { conversion_rate: Number(e.target.value) })
                          }
                          className="w-20 px-2.5 py-1.5 rounded border border-slate-300 text-sm disabled:bg-slate-100 disabled:text-slate-500"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          min={0}
                          step={100}
                          required
                          value={u.sell_price}
                          onChange={(e) => updateUnit(idx, { sell_price: Number(e.target.value) })}
                          className="w-32 px-2.5 py-1.5 rounded border border-slate-300 text-sm font-medium"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 min-w-[180px]">
                          <input
                            type="text"
                            value={u.barcode}
                            onChange={(e) => updateUnit(idx, { barcode: e.target.value })}
                            placeholder="Quét hoặc nhập mã"
                            className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => updateUnit(idx, { barcode: generateInternalEan13() })}
                            title="Tự sinh mã vạch EAN-13"
                            className="p-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:text-[#0088ff] text-slate-600 cursor-pointer shrink-0"
                          >
                            <Sparkles className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        {!u.is_base && (
                          <button
                            type="button"
                            onClick={() => removeUnit(idx)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Xóa đơn vị"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Tồn kho tối đa (Định mức)
              </label>
              <input
                type="number"
                min={0}
                value={maxStock}
                onChange={(e) => setMaxStock(Number(e.target.value) || 0)}
                className="suno-input w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                URL hình ảnh sản phẩm
              </label>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="suno-input w-full"
              />
            </div>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={allowNegative}
                onChange={(e) => setAllowNegative(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#0088ff]"
              />
              <span>Cho phép bán âm</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showOnPos}
                onChange={(e) => setShowOnPos(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#0088ff]"
              />
              <span>Hiển thị ra POS - Bán hàng</span>
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={trackBatch}
                onChange={(e) => setTrackBatch(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#0088ff]"
              />
              Theo dõi lô & hạn sử dụng (FEFO)
            </label>
            {isEditing && (
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#0088ff]"
                />
                Đang kinh doanh
              </label>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ghi chú thêm về sản phẩm (nếu có)"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Đang lưu...' : isEditing ? 'Lưu thay đổi' : 'Thêm hàng hóa'}
          </button>
        </div>
      </form>
    </div>
  );
}
