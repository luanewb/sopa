import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Search,
  FileSpreadsheet,
  Download,
  Pencil,
  Trash2,
  X,
  Users,
  Award,
  Wallet,
} from 'lucide-react';
import type { Customer } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, formatVnd } from '../lib/api';
import { exportCustomersToExcel } from '../lib/excel';
import SapoImportModal from '../components/SapoImportModal';

export default function CustomersPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [stats, setStats] = useState({ total: 0, total_points: 0, total_debt: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [points, setPoints] = useState(0);
  const [debt, setDebt] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('limit', '200');
      const res = await apiFetch<{
        customers: Customer[];
        total: number;
        total_points: number;
        total_debt: number;
      }>(`/api/customers?${params.toString()}`);
      setCustomers(res.customers);
      setStats({
        total: res.total,
        total_points: res.total_points,
        total_debt: res.total_debt,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được danh sách khách hàng.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadCustomers();
    }, 180);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setName('');
    setPhone('');
    setAddress('');
    setTaxCode('');
    setPoints(0);
    setDebt(0);
    setNotes('');
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setCode(c.code);
    setName(c.name);
    setPhone(c.phone ?? '');
    setAddress(c.address);
    setTaxCode(c.tax_code);
    setPoints(c.points);
    setDebt(c.debt);
    setNotes(c.notes);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        phone: phone.trim() || null,
        address: address.trim(),
        tax_code: taxCode.trim(),
        ...(isAdmin ? { points: Number(points) || 0, debt: Number(debt) || 0 } : {}),
        notes: notes.trim(),
      };
      if (editing) {
        await apiFetch(`/api/customers/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      void loadCustomers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không thể lưu khách hàng.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c: Customer) {
    if (!confirm(`Xóa khách hàng "${c.name}"?`)) return;
    setError('');
    try {
      await apiFetch(`/api/customers/${c.id}`, { method: 'DELETE' });
      void loadCustomers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa khách hàng.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Khách hàng & Tích điểm</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Quản lý khách hàng thân thiết, điểm tích lũy và công nợ.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <button
              onClick={() => setShowImport(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-sm font-semibold text-emerald-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Import Sapo
            </button>
          )}
          <button
            onClick={() => exportCustomersToExcel(customers)}
            disabled={customers.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Xuất Excel
          </button>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm khách hàng
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng khách hàng</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{stats.total}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-50 text-[#0088ff]">
            <Users className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng điểm tích lũy</p>
            <p className="text-xl font-bold text-emerald-700 mt-1">
              {stats.total_points.toLocaleString('vi-VN')} điểm
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
            <Award className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng công nợ phải thu</p>
            <p className="text-xl font-bold text-amber-700 mt-1">{formatVnd(stats.total_debt)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600">
            <Wallet className="w-5 h-5" />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên, mã KH hoặc số điện thoại..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã KH</th>
                <th className="px-4 py-3 font-semibold">Khách hàng</th>
                <th className="px-4 py-3 font-semibold">Số điện thoại</th>
                <th className="px-4 py-3 font-semibold text-right">Điểm</th>
                <th className="px-4 py-3 font-semibold text-right">Công nợ</th>
                <th className="px-4 py-3 font-semibold text-right">Tổng đã mua</th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Đang tải danh sách khách hàng...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Chưa có khách hàng nào.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{c.code}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      {c.address && <div className="text-xs text-slate-500">{c.address}</div>}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      {c.points.toLocaleString('vi-VN')}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-amber-700">
                      {formatVnd(c.debt)}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700">
                      {formatVnd(c.total_spent)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => openEdit(c)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0088ff] cursor-pointer"
                        title="Sửa"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => handleDelete(c)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editing ? `Sửa khách hàng: ${editing.code}` : 'Thêm khách hàng mới'}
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
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên khách hàng <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Số điện thoại
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mã KH (để trống tự sinh)
                </label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="KH0001"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mã số thuế</label>
                <input
                  type="text"
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">Địa chỉ</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              {isAdmin && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Điểm tích lũy
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={points}
                      onChange={(e) => setPoints(Number(e.target.value))}
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Công nợ (₫)
                    </label>
                    <input
                      type="number"
                      value={debt}
                      onChange={(e) => setDebt(Number(e.target.value))}
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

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
                {saving ? 'Đang lưu...' : 'Lưu khách hàng'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showImport && (
        <SapoImportModal
          defaultEntity="customers"
          allowedEntities={['customers']}
          onClose={() => setShowImport(false)}
          onImported={() => void loadCustomers()}
        />
      )}
    </div>
  );
}
