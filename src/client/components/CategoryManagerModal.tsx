import { useMemo, useState, type FormEvent } from 'react';
import { Check, Pencil, Save, Search, Trash2, X } from 'lucide-react';
import type { Category } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { SunoModal, SunoPaginationFooter } from './SunoUI';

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
  const [activeTab, setActiveTab] = useState<'list' | 'create'>('list');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  // Create form
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editParentId, setEditParentId] = useState('');
  const [editSortOrder, setEditSortOrder] = useState('0');

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? categories.filter((c) => c.name.toLowerCase().includes(q))
      : categories;
    return list;
  }, [categories, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / limit));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * limit, safePage * limit);

  async function handleCreate(continueAfter: boolean) {
    const trimmed = name.trim();
    if (!trimmed) return;
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmed,
          parent_id: parentId || null,
          sort_order: Number(sortOrder) || 0,
        }),
      });
      setName('');
      setParentId('');
      setSortOrder('0');
      onChanged();
      if (continueAfter) {
        setSuccess(`Đã tạo nhóm hàng "${trimmed}".`);
      } else {
        setActiveTab('list');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể thêm nhóm hàng.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void handleCreate(false);
  }

  async function handleSaveEdit(id: string) {
    const trimmed = editName.trim();
    if (!trimmed) return;
    setError('');
    setSaving(true);
    try {
      await apiFetch(`/api/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: trimmed,
          parent_id: editParentId || null,
          sort_order: Number(editSortOrder) || 0,
        }),
      });
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể cập nhật nhóm hàng.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(cat: Category) {
    if (
      !confirm(
        `Xóa nhóm hàng "${cat.name}"? Các sản phẩm trong nhóm sẽ chuyển thành "Chưa phân nhóm".`
      )
    ) {
      return;
    }
    setError('');
    setSaving(true);
    try {
      await apiFetch(`/api/categories/${cat.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa nhóm hàng.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SunoModal
      title="Quản lý nhóm hàng"
      onClose={onClose}
      maxWidth="max-w-3xl"
      footer={
        activeTab === 'list' ? (
          <button type="button" onClick={onClose} className="suno-btn suno-btn-default">
            Đóng
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={saving || !name.trim()}
              onClick={() => void handleCreate(false)}
              className="suno-btn suno-btn-primary"
            >
              <Check className="w-4 h-4" /> Lưu
            </button>
            <button
              type="button"
              disabled={saving || !name.trim()}
              onClick={() => void handleCreate(true)}
              className="suno-btn suno-btn-primary"
            >
              <Save className="w-4 h-4" /> Lưu và tiếp tục
            </button>
            <button type="button" onClick={onClose} className="suno-btn suno-btn-default">
              Đóng
            </button>
          </>
        )
      }
    >
      <div className="suno-tabs">
        <button
          type="button"
          onClick={() => {
            setActiveTab('list');
            setError('');
            setSuccess('');
          }}
          className={`suno-tab ${activeTab === 'list' ? 'active' : ''}`}
        >
          Danh sách nhóm hàng
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('create');
            setError('');
            setSuccess('');
          }}
          className={`suno-tab ${activeTab === 'create' ? 'active' : ''}`}
        >
          Tạo mới nhóm hàng
        </button>
      </div>

      {error && (
        <div className="mb-3 px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px]">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-3 px-3 py-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[12.5px] rounded-[2px]">
          {success}
        </div>
      )}

      {activeTab === 'list' ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#888] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Lọc tên nhóm hàng..."
                className="suno-input suno-input-sm w-full pl-8"
              />
            </div>
          </div>

          <div>
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead>
                  <tr>
                    <th>Tên nhóm hàng</th>
                    <th className="w-44">Nhóm hàng cha</th>
                    <th className="w-24 text-center">Thứ tự</th>
                    <th className="w-20 text-center" />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-6 text-[#888]">
                        Chưa có nhóm hàng nào.
                      </td>
                    </tr>
                  ) : (
                    pageItems.map((cat) => (
                      <tr key={cat.id}>
                        {editingId === cat.id ? (
                          <>
                            <td>
                              <input
                                type="text"
                                autoFocus
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="suno-input suno-input-sm w-full"
                              />
                            </td>
                            <td>
                              <select
                                value={editParentId}
                                onChange={(e) => setEditParentId(e.target.value)}
                                className="suno-select suno-select-sm w-full"
                              >
                                <option value="">---Nhóm hàng cha---</option>
                                {categories
                                  .filter((c) => c.id !== cat.id)
                                  .map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                              </select>
                            </td>
                            <td>
                              <input
                                type="number"
                                value={editSortOrder}
                                onChange={(e) => setEditSortOrder(e.target.value)}
                                className="suno-input suno-input-sm w-full text-center"
                              />
                            </td>
                            <td className="text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(cat.id)}
                                className="text-[#478fca] hover:opacity-75 mr-2 cursor-pointer"
                                title="Lưu"
                              >
                                <Check className="w-4 h-4 inline" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="text-[#888] hover:opacity-75 cursor-pointer"
                                title="Hủy"
                              >
                                <X className="w-4 h-4 inline" />
                              </button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="font-medium text-[#393939]">{cat.name}</td>
                            <td className="text-[#555]">
                              {cat.parent_id ? categoryNameMap.get(cat.parent_id) ?? '—' : '—'}
                            </td>
                            <td className="text-center">{cat.sort_order ?? 0}</td>
                            <td className="text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(cat.id);
                                  setEditName(cat.name);
                                  setEditParentId(cat.parent_id ?? '');
                                  setEditSortOrder(String(cat.sort_order ?? 0));
                                }}
                                className="text-[#478fca] hover:opacity-75 mr-2 cursor-pointer"
                                title="Sửa"
                              >
                                <Pencil className="w-4 h-4 inline" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(cat)}
                                className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                                title="Xóa"
                              >
                                <Trash2 className="w-4 h-4 inline" />
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <SunoPaginationFooter
              left={
                <span className="text-[12px] text-[#555]">
                  Tổng số: <strong>{filtered.length}</strong> nhóm hàng
                </span>
              }
              page={safePage}
              limit={limit}
              total={filtered.length}
              onPageChange={setPage}
              onLimitChange={(next) => {
                setLimit(next);
                setPage(1);
              }}
            />
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 max-w-md">
          <div>
            <label className="block font-bold text-[#393939] mb-1">Tên nhóm hàng</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nhập tên nhóm hàng"
              className="suno-input w-full"
            />
          </div>
          <div>
            <label className="block font-bold text-[#393939] mb-1">Nhóm hàng cha</label>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="suno-select w-full"
            >
              <option value="">---Nhóm hàng cha---</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-[#393939] mb-1">Thứ tự</label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="suno-input w-32 text-right"
            />
          </div>
        </form>
      )}
    </SunoModal>
  );
}
