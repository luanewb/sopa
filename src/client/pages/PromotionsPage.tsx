import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Pencil, Trash2, X, Tag } from 'lucide-react';
import type { Category, Promotion } from '../../shared/types';
import { ApiError, apiFetch, formatVnd } from '../lib/api';

function todayKey(): string {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(
    vn.getUTCDate()
  ).padStart(2, '0')}`;
}

export default function PromotionsPage() {
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [today, setToday] = useState(todayKey());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [name, setName] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState(10);
  const [minOrderAmount, setMinOrderAmount] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [startDate, setStartDate] = useState(todayKey());
  const [endDate, setEndDate] = useState(todayKey());
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ promotions: Promotion[]; today: string }>('/api/promotions'),
        apiFetch<{ categories: Category[] }>('/api/categories'),
      ]);
      setPromotions(pRes.promotions);
      setToday(pRes.today);
      setCategories(cRes.categories);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được khuyến mãi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openCreate() {
    setEditing(null);
    setName('');
    setPromoType('percent');
    setValue(10);
    setMinOrderAmount(0);
    setCategoryId('');
    setStartDate(today);
    setEndDate(today);
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(p: Promotion) {
    setEditing(p);
    setName(p.name);
    setPromoType(p.promo_type);
    setValue(p.value);
    setMinOrderAmount(p.min_order_amount);
    setCategoryId(p.category_id ?? '');
    setStartDate(p.start_date.slice(0, 10));
    setEndDate(p.end_date.slice(0, 10));
    setIsActive(p.is_active === 1);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        promo_type: promoType,
        value: Number(value),
        min_order_amount: Number(minOrderAmount) || 0,
        category_id: categoryId || null,
        start_date: startDate,
        end_date: endDate,
        is_active: isActive ? 1 : 0,
      };
      if (editing) {
        await apiFetch(`/api/promotions/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/promotions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      void loadData();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không thể lưu khuyến mãi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(p: Promotion) {
    if (!confirm(`Xóa chương trình "${p.name}"?`)) return;
    try {
      await apiFetch(`/api/promotions/${p.id}`, { method: 'DELETE' });
      void loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa.');
    }
  }

  function getStatusBadge(p: Promotion) {
    if (p.is_active !== 1) {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">Tạm dừng</span>;
    }
    if (p.end_date < today) {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-medium">Đã kết thúc</span>;
    }
    if (p.start_date > today) {
      return <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-medium">Sắp diễn ra</span>;
    }
    return <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">Đang chạy</span>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Chương trình khuyến mãi</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Tạo mã/mức giảm giá theo %, tiền cố định, nhóm hàng hoặc giá trị đơn tối thiểu để áp dụng ngay ở POS.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Tạo khuyến mãi
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Chương trình</th>
                <th className="px-4 py-3 font-semibold">Mức giảm</th>
                <th className="px-4 py-3 font-semibold">Điều kiện</th>
                <th className="px-4 py-3 font-semibold">Thời gian</th>
                <th className="px-4 py-3 font-semibold">Trạng thái</th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Đang tải chương trình khuyến mãi...
                  </td>
                </tr>
              ) : promotions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    <Tag className="w-8 h-8 mx-auto mb-2 opacity-30" />
                    Chưa có chương trình khuyến mãi nào.
                  </td>
                </tr>
              ) : (
                promotions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-semibold text-slate-900">{p.name}</td>
                    <td className="px-4 py-3 font-bold text-[#0070d6]">
                      {p.promo_type === 'percent' ? `-${p.value}%` : `-${formatVnd(p.value)}`}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>
                        Đơn tối thiểu:{' '}
                        <strong>{p.min_order_amount > 0 ? formatVnd(p.min_order_amount) : 'Không giới hạn'}</strong>
                      </div>
                      <div>Nhóm hàng: {p.category_name || 'Toàn cửa hàng'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 font-mono">
                      {p.start_date} → {p.end_date}
                    </td>
                    <td className="px-4 py-3">{getStatusBadge(p)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => openEdit(p)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0088ff] cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(p)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editing ? 'Sửa chương trình khuyến mãi' : 'Tạo chương trình khuyến mãi'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                {formError}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên chương trình <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="VD: Giảm 10% cuối tuần"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Loại giảm giá</label>
                <select
                  value={promoType}
                  onChange={(e) => setPromoType(e.target.value as 'percent' | 'fixed')}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="percent">Theo phần trăm (%)</option>
                  <option value="fixed">Số tiền cố định (₫)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mức giảm ({promoType === 'percent' ? '%' : '₫'})
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={promoType === 'percent' ? 100 : undefined}
                  value={value}
                  onChange={(e) => setValue(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Đơn tối thiểu (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={minOrderAmount}
                  onChange={(e) => setMinOrderAmount(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Áp dụng nhóm hàng
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">Toàn cửa hàng</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Từ ngày</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Đến ngày</label>
                <input
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Kích hoạt chương trình
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Đang lưu...' : 'Lưu khuyến mãi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
