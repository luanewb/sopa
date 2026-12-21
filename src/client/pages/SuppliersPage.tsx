import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Search,
  FileSpreadsheet,
  Download,
  Pencil,
  Trash2,
  X,
  Truck,
  Wallet,
  Banknote,
} from 'lucide-react';
import type { Supplier } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, formatVnd } from '../lib/api';
import { exportSuppliersToExcel } from '../lib/excel';
import SapoImportModal from '../components/SapoImportModal';

export default function SuppliersPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [stats, setStats] = useState({ total: 0, total_debt: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [payTarget, setPayTarget] = useState<Supplier | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [debt, setDebt] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer'>('transfer');
  const [payNotes, setPayNotes] = useState('');

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await apiFetch<{
        suppliers: Supplier[];
        stats: { total: number; total_debt: number };
      }>(`/api/suppliers${qs}`);
      setSuppliers(res.suppliers);
      setStats(res.stats);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tải được danh sách NCC.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => void loadSuppliers(), 180);
    return () => clearTimeout(t);
  }, [loadSuppliers]);

  function openCreate() {
    setEditing(null);
    setCode('');
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setTaxCode('');
    setDebt(0);
    setNotes('');
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(s: Supplier) {
    setEditing(s);
    setCode(s.code);
    setName(s.name);
    setPhone(s.phone);
    setEmail(s.email);
    setAddress(s.address);
    setTaxCode(s.tax_code);
    setDebt(s.debt);
    setNotes(s.notes);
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
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        tax_code: taxCode.trim(),
        ...(isAdmin ? { debt: Number(debt) || 0 } : {}),
        notes: notes.trim(),
      };
      if (editing) {
        await apiFetch(`/api/suppliers/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/suppliers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      void loadSuppliers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không thể lưu nhà cung cấp.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(s: Supplier) {
    if (!confirm(`Xóa nhà cung cấp "${s.name}"?`)) return;
    setError('');
    try {
      await apiFetch(`/api/suppliers/${s.id}`, { method: 'DELETE' });
      void loadSuppliers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể xóa nhà cung cấp.');
    }
  }

  async function handlePayDebt(e: FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setFormError('');
    setSaving(true);
    try {
      await apiFetch(`/api/suppliers/${payTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Math.round(payAmount),
          payment_method: payMethod,
          notes: payNotes.trim(),
        }),
      });
      setPayTarget(null);
      void loadSuppliers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không thể thanh toán công nợ.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nhà cung cấp & Công nợ</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Quản lý đối tác cung ứng, theo dõi công nợ phải trả và lập phiếu chi trả nợ.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-sm font-semibold text-emerald-700 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Import Sapo
          </button>
          <button
            onClick={() => exportSuppliersToExcel(suppliers)}
            disabled={suppliers.length === 0}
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
            Thêm NCC
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng nhà cung cấp</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{stats.total}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-blue-50 text-[#0088ff]">
            <Truck className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Tổng công nợ phải trả NCC</p>
            <p className="text-xl font-bold text-red-600 mt-1">{formatVnd(stats.total_debt)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-red-50 text-red-600">
            <Wallet className="w-5 h-5" />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên, mã NCC hoặc số điện thoại..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Mã NCC</th>
                <th className="px-4 py-3 font-semibold">Nhà cung cấp</th>
                <th className="px-4 py-3 font-semibold">Liên hệ</th>
                <th className="px-4 py-3 font-semibold">MST</th>
                <th className="px-4 py-3 font-semibold text-right">Công nợ phải trả</th>
                <th className="px-4 py-3 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Đang tải nhà cung cấp...
                  </td>
                </tr>
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    Chưa có nhà cung cấp nào.
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{s.code}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      {s.address && <div className="text-xs text-slate-500">{s.address}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{s.phone || '—'}</div>
                      {s.email && <div className="text-slate-400">{s.email}</div>}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {s.tax_code || '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-bold ${
                        s.debt > 0 ? 'text-red-600' : 'text-slate-500'
                      }`}
                    >
                      {formatVnd(s.debt)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      {s.debt > 0 && (
                        <button
                          onClick={() => {
                            setPayTarget(s);
                            setPayAmount(s.debt);
                            setPayMethod('transfer');
                            setPayNotes('');
                            setFormError('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold cursor-pointer"
                        >
                          <Banknote className="w-3.5 h-3.5" />
                          Trả nợ
                        </button>
                      )}
                      <button
                        onClick={() => openEdit(s)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#0088ff] cursor-pointer"
                        title="Sửa"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <button
                          onClick={() => handleDelete(s)}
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
                {editing ? `Sửa NCC: ${editing.code}` : 'Thêm nhà cung cấp mới'}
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
                  Tên nhà cung cấp <span className="text-red-500">*</span>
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
                  Mã NCC (tự sinh nếu trống)
                </label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="NCC0001"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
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
                <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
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
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Công nợ hiện tại (₫)
                  </label>
                  <input
                    type="number"
                    value={debt}
                    onChange={(e) => setDebt(Number(e.target.value))}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              )}
              <div className={isAdmin ? '' : 'sm:col-span-2'}>
                <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú</label>
                <input
                  type="text"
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
                {saving ? 'Đang lưu...' : 'Lưu NCC'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pay Debt Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handlePayDebt}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Thanh toán công nợ NCC</h3>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm">
              <div className="font-semibold text-slate-900">{payTarget.name}</div>
              <div className="text-red-600 font-bold mt-0.5">
                Công nợ hiện tại: {formatVnd(payTarget.debt)}
              </div>
            </div>
            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                {formError}
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Số tiền thanh toán (₫)
              </label>
              <input
                type="number"
                required
                min={1}
                max={payTarget.debt}
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-base font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Hình thức chi tiền
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'cash' | 'transfer')}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="transfer">Chuyển khoản</option>
                <option value="cash">Tiền mặt</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Nội dung phiếu chi"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Đang xử lý...' : 'Lập phiếu chi trả nợ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showImport && (
        <SapoImportModal
          defaultEntity="suppliers"
          allowedEntities={['suppliers']}
          onClose={() => setShowImport(false)}
          onImported={() => void loadSuppliers()}
        />
      )}
    </div>
  );
}
