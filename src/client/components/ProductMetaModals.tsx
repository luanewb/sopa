import { useMemo, useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Save, Search, Trash2, X } from 'lucide-react';
import type {
  Manufacturer,
  MasterUnit,
  ProductAttribute,
  ProductCollection,
  UnitConversionPreset,
  UnitConversionPresetItem,
} from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { SunoModal, SunoPaginationFooter } from './SunoUI';

interface SimpleItem {
  id: string;
  name: string;
  is_system?: number;
}

interface SimpleMetaModalProps {
  title: string;
  listTabLabel: string;
  createTabLabel: string;
  columnLabel: string;
  placeholder: string;
  apiBase: string;
  items: SimpleItem[];
  onClose: () => void;
  onChanged: () => void;
}

function SimpleMetaModal({
  title,
  listTabLabel,
  createTabLabel,
  columnLabel,
  placeholder,
  apiBase,
  items,
  onClose,
  onChanged,
}: SimpleMetaModalProps) {
  const [activeTab, setActiveTab] = useState<'list' | 'create'>('list');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items;
  }, [items, search]);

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
      await apiFetch(apiBase, {
        method: 'POST',
        body: JSON.stringify({ name: trimmed }),
      });
      setName('');
      onChanged();
      if (continueAfter) {
        setSuccess(`Đã thêm "${trimmed}".`);
      } else {
        setActiveTab('list');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo mới.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(id: string) {
    const trimmed = editName.trim();
    if (!trimmed) return;
    setError('');
    setSaving(true);
    try {
      await apiFetch(`${apiBase}/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: trimmed }),
      });
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể cập nhật.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: SimpleItem) {
    if (!confirm(`Xóa "${item.name}"?`)) return;
    setError('');
    setSaving(true);
    try {
      await apiFetch(`${apiBase}/${item.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SunoModal
      title={title}
      onClose={onClose}
      maxWidth="max-w-2xl"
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
          {listTabLabel}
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
          {createTabLabel}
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
          <div className="relative max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#888] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm kiếm..."
              className="suno-input suno-input-sm w-full pl-8"
            />
          </div>
          <div>
            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead>
                  <tr>
                    <th>{columnLabel}</th>
                    <th className="w-24 text-center" />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="text-center py-6 text-[#888]">
                        Chưa có dữ liệu.
                      </td>
                    </tr>
                  ) : (
                    pageItems.map((item) => (
                      <tr key={item.id}>
                        {editingId === item.id ? (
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
                            <td className="text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(item.id)}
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
                            <td>{item.name}</td>
                            <td className="text-center whitespace-nowrap">
                              {item.is_system !== 1 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingId(item.id);
                                      setEditName(item.name);
                                    }}
                                    className="text-[#478fca] hover:opacity-75 mr-2 cursor-pointer"
                                    title="Sửa"
                                  >
                                    <Pencil className="w-4 h-4 inline" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(item)}
                                    className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                                    title="Xóa"
                                  >
                                    <Trash2 className="w-4 h-4 inline" />
                                  </button>
                                </>
                              )}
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
                  Tổng số: <strong>{filtered.length}</strong>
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
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void handleCreate(false);
          }}
          className="space-y-3 max-w-md"
        >
          <label className="block font-bold text-[#393939]">{columnLabel}</label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={placeholder}
            className="suno-input w-full"
          />
        </form>
      )}
    </SunoModal>
  );
}

export function UnitManagerModal({
  units,
  onClose,
  onChanged,
}: {
  units: MasterUnit[];
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <SimpleMetaModal
      title="Quản lý đơn vị tính"
      listTabLabel="Danh sách đơn vị quy đổi"
      createTabLabel="Tạo mới đơn vị quy đổi"
      columnLabel="Tên"
      placeholder="Nhập tên đơn vị"
      apiBase="/api/products/meta/units"
      items={units}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}

export function ManufacturerManagerModal({
  manufacturers,
  onClose,
  onChanged,
}: {
  manufacturers: Manufacturer[];
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <SimpleMetaModal
      title="Quản lý nhà sản xuất"
      listTabLabel="Danh sách nhà sản xuất"
      createTabLabel="Tạo mới nhà sản xuất"
      columnLabel="Tên nhà sản xuất"
      placeholder="Nhập tên nhà sản xuất"
      apiBase="/api/products/meta/manufacturers"
      items={manufacturers}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}

export function AttributeManagerModal({
  attributes,
  onClose,
  onChanged,
}: {
  attributes: ProductAttribute[];
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <SimpleMetaModal
      title="Quản lý thuộc tính"
      listTabLabel="Danh sách thuộc tính"
      createTabLabel="Tạo mới thuộc tính"
      columnLabel="Tên thuộc tính"
      placeholder="Nhập tên thuộc tính"
      apiBase="/api/products/meta/attributes"
      items={attributes}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}

export function CollectionManagerModal({
  collections,
  onClose,
  onChanged,
}: {
  collections: ProductCollection[];
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <SimpleMetaModal
      title="Quản lý bộ sưu tập"
      listTabLabel="Danh sách bộ sưu tập"
      createTabLabel="Tạo mới bộ sưu tập"
      columnLabel="Tên bộ sưu tập"
      placeholder="Nhập tên bộ sưu tập"
      apiBase="/api/products/meta/collections"
      items={collections}
      onClose={onClose}
      onChanged={onChanged}
    />
  );
}

export function UnitConversionPresetModal({
  presets,
  onClose,
  onChanged,
}: {
  presets: UnitConversionPreset[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'list' | 'create'>('list');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [rows, setRows] = useState<UnitConversionPresetItem[]>([
    { unit_name: '', conversion_rate: 1, is_base: true },
    { unit_name: '', conversion_rate: 10, is_base: false },
  ]);

  const totalPages = Math.max(1, Math.ceil(presets.length / limit));
  const safePage = Math.min(page, totalPages);
  const pageItems = presets.slice((safePage - 1) * limit, safePage * limit);

  function parsePresetItems(json: string): UnitConversionPresetItem[] {
    try {
      const arr = JSON.parse(json) as UnitConversionPresetItem[];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function resetCreate() {
    setEditingPresetId(null);
    setPresetName('');
    setRows([
      { unit_name: '', conversion_rate: 1, is_base: true },
      { unit_name: '', conversion_rate: 10, is_base: false },
    ]);
    setError('');
  }

  async function handleSavePreset() {
    setError('');
    const trimmedName = presetName.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập tên bộ quy đổi.');
      return;
    }
    const validRows = rows.filter((r) => r.unit_name.trim() !== '');
    if (validRows.length < 2) {
      setError('Cần nhập ít nhất 2 đơn vị tính.');
      return;
    }
    const baseCount = validRows.filter((r) => r.is_base).length;
    if (baseCount !== 1) {
      setError('Phải chọn đúng 1 đơn vị nhỏ nhất.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: trimmedName,
        items: validRows.map((r) => ({
          unit_name: r.unit_name.trim(),
          conversion_rate: r.is_base ? 1 : Number(r.conversion_rate) || 1,
          is_base: r.is_base,
        })),
      };
      if (editingPresetId) {
        await apiFetch(`/api/products/meta/conversion-presets/${editingPresetId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products/meta/conversion-presets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      resetCreate();
      setActiveTab('list');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu bộ quy đổi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePreset(p: UnitConversionPreset) {
    if (!confirm(`Xóa bộ quy đổi "${p.name}"?`)) return;
    setError('');
    try {
      await apiFetch(`/api/products/meta/conversion-presets/${p.id}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa bộ quy đổi.');
    }
  }

  return (
    <SunoModal
      title="Quản lý đơn vị quy đổi"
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
              disabled={saving}
              onClick={() => void handleSavePreset()}
              className="suno-btn suno-btn-primary"
            >
              <Check className="w-4 h-4" /> Lưu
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
            resetCreate();
          }}
          className={`suno-tab ${activeTab === 'list' ? 'active' : ''}`}
        >
          Danh sách đơn vị quy đổi
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('create');
            resetCreate();
          }}
          className={`suno-tab ${activeTab === 'create' ? 'active' : ''}`}
        >
          Tạo mới đơn vị quy đổi
        </button>
      </div>

      {error && (
        <div className="mb-3 px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px]">
          {error}
        </div>
      )}

      {activeTab === 'list' ? (
        <div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-56">Tên</th>
                  <th>Đơn vị</th>
                  <th className="w-20 text-center" />
                </tr>
              </thead>
              <tbody>
                {pageItems.map((p) => {
                  const pItems = parsePresetItems(p.items_json);
                  return (
                    <tr key={p.id}>
                      <td className="font-medium">{p.name}</td>
                      <td className="text-[#555]">
                        {pItems.map((it) => `${it.unit_name} : ${it.conversion_rate}`).join('  |  ')}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        {p.is_system !== 1 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPresetId(p.id);
                                setPresetName(p.name);
                                setRows(pItems.length > 0 ? pItems : [{ unit_name: '', conversion_rate: 1, is_base: true }]);
                                setActiveTab('create');
                              }}
                              className="text-[#478fca] hover:opacity-75 mr-2 cursor-pointer"
                              title="Sửa"
                            >
                              <Pencil className="w-4 h-4 inline" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePreset(p)}
                              className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                              title="Xóa"
                            >
                              <Trash2 className="w-4 h-4 inline" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <SunoPaginationFooter
            left={
              <span className="text-[12px] text-[#555]">
                Tổng số: <strong>{presets.length}</strong>
              </span>
            }
            page={safePage}
            limit={limit}
            total={presets.length}
            onPageChange={setPage}
            onLimitChange={(next) => {
              setLimit(next);
              setPage(1);
            }}
          />
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Nhập tên quy đổi (VD: hộp-lốc-thùng)"
              className="suno-input w-full"
            />
          </div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Đơn vị</th>
                  <th className="w-36 text-center">Đơn vị nhỏ nhất</th>
                  <th className="w-40 text-center">Quy đổi ra đơn vị</th>
                  <th className="w-12 text-center" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    <td>
                      <input
                        type="text"
                        value={row.unit_name}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, unit_name: e.target.value } : r))
                          )
                        }
                        placeholder="VD: Hộp"
                        className="suno-input suno-input-sm w-full"
                      />
                    </td>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        checked={row.is_base}
                        onChange={() =>
                          setRows((prev) =>
                            prev.map((r, i) => ({
                              ...r,
                              is_base: i === idx,
                              conversion_rate: i === idx ? 1 : r.conversion_rate,
                            }))
                          )
                        }
                        className="w-4 h-4 accent-[#0b87c9] cursor-pointer"
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={0.0001}
                        step="any"
                        disabled={row.is_base}
                        value={row.conversion_rate}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, conversion_rate: Number(e.target.value) } : r
                            )
                          )
                        }
                        className="suno-input suno-input-sm w-full text-center disabled:bg-[#f5f5f5]"
                      />
                    </td>
                    <td className="text-center">
                      {rows.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            onClick={() =>
              setRows((prev) => [...prev, { unit_name: '', conversion_rate: 1, is_base: false }])
            }
            className="suno-btn suno-btn-sm suno-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm đơn vị
          </button>
        </div>
      )}
    </SunoModal>
  );
}

export interface QuickCreatedMaterial {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  base_unit: string;
  cost_price: number;
  sell_price: number;
}

export function QuickMaterialModal({
  units,
  onCreated,
  onClose,
}: {
  units: MasterUnit[];
  onCreated: (material: QuickCreatedMaterial) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [unitName, setUnitName] = useState(units[0]?.name || 'Cái');
  const [quantity, setQuantity] = useState('0');
  const [costPrice, setCostPrice] = useState('0');
  const [sellPrice, setSellPrice] = useState('0');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [vipPrice, setVipPrice] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Vui lòng nhập tên hàng hóa.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const res = await apiFetch<{ material: QuickCreatedMaterial }>(
        '/api/products/materials/quick-create',
        {
          method: 'POST',
          body: JSON.stringify({
            name: trimmed,
            unit_name: unitName,
            initial_stock: Number(quantity.replace(/,/g, '')) || 0,
            cost_price: Math.round(Number(costPrice.replace(/,/g, '')) || 0),
            sell_price: Math.round(Number(sellPrice.replace(/,/g, '')) || 0),
          }),
        }
      );
      onCreated(res.material);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo nguyên vật liệu.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SunoModal
      title="Thêm nguyên vật liệu"
      onClose={onClose}
      maxWidth="max-w-lg"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="suno-btn suno-btn-primary"
          >
            <Check className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
          <button type="button" onClick={onClose} className="suno-btn suno-btn-default">
            Đóng
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && (
          <div className="px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[2px]">
            {error}
          </div>
        )}
        <div>
          <label className="block font-bold text-[#393939] mb-1">Tên hàng hóa</label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nhập tên nguyên vật liệu"
            className="suno-input w-full"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-[#393939] mb-1">Đơn vị tính</label>
            <select
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
              className="suno-select w-full"
            >
              {units.map((u) => (
                <option key={u.id} value={u.name}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-[#393939] mb-1">Số lượng</label>
            <input
              type="text"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="suno-input w-full text-right"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-[13px] text-[#777]">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked disabled className="w-4 h-4 accent-[#0b87c9]" />
            Theo dõi tồn kho
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked disabled className="w-4 h-4 accent-[#0b87c9]" />
            Cho phép bán âm
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-[#393939] mb-1">Giá vốn</label>
            <input
              type="text"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              className="suno-input w-full text-right"
            />
          </div>
          <div>
            <label className="block font-bold text-[#393939] mb-1">Giá bán</label>
            <input
              type="text"
              value={sellPrice}
              onChange={(e) => setSellPrice(e.target.value)}
              className="suno-input w-full text-right"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-[#393939] mb-1">Giá sỉ</label>
            <input
              type="text"
              value={wholesalePrice}
              onChange={(e) => setWholesalePrice(e.target.value)}
              className="suno-input w-full text-right"
            />
          </div>
          <div>
            <label className="block font-bold text-[#393939] mb-1">Giá vip</label>
            <input
              type="text"
              value={vipPrice}
              onChange={(e) => setVipPrice(e.target.value)}
              className="suno-input w-full text-right"
            />
          </div>
        </div>
      </div>
    </SunoModal>
  );
}
