import { useState, type FormEvent } from 'react';
import { X, Plus, Pencil, Trash2, Check } from 'lucide-react';
import type { Category } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';

interface CategoryManagerModalProps {
  categories: Category[];
  onClose: () => void;
  onChanged: () => void;
}

export default function CategoryManagerModal({
  categories,
  onClose,
  onChanged,
}: CategoryManagerModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setError('');
    setLoading(true);
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      });
      setName('');
      setDescription('');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể thêm nhóm hàng.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveEdit(id: string) {
    if (!editName.trim()) return;
    setError('');
    setLoading(true);
    try {
      await apiFetch(`/api/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editName.trim(), description: editDesc.trim() }),
      });
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể cập nhật nhóm hàng.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(cat: Category) {
    if (!confirm(`Xóa nhóm hàng "${cat.name}"? Các sản phẩm trong nhóm sẽ chuyển thành "Chưa phân nhóm".`)) {
      return;
    }
    setError('');
    setLoading(true);
    try {
      await apiFetch(`/api/categories/${cat.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa nhóm hàng.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900">Quản lý nhóm hàng</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tên nhóm hàng mới (vd: Đồ uống, Gia vị...)"
              className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              Thêm
            </button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {categories.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                Chưa có nhóm hàng nào.
              </div>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                >
                  {editingId === cat.id ? (
                    <div className="flex-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 text-sm"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(cat.id)}
                        className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                        title="Lưu"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1.5 rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
                        title="Hủy"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {cat.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {cat.product_count ?? 0} sản phẩm
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(cat.id);
                            setEditName(cat.name);
                            setEditDesc(cat.description);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
                          title="Sửa"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(cat)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
