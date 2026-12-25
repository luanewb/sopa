import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Download,
  Upload,
  Trash2,
  ArrowLeft,
  Save,
  DollarSign,
  Edit,
  ChevronDown,
} from 'lucide-react';
import type {
  Customer,
  CustomerDetailResponse,
  CustomerGroup,
  StoreSettings,
  Supplier,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  SunoModal,
  SunoPaginationFooter,
} from '../components/SunoUI';
import SapoImportModal from '../components/SapoImportModal';

type CustTab = 'customers' | 'suppliers' | 'groups' | 'points';

export default function CustomersPage() {
  const { user, store, refresh } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as CustTab) || 'customers';
  const [tab, setTab] = useState<CustTab>(
    ['customers', 'suppliers', 'groups', 'points'].includes(initialTab) ? initialTab : 'customers'
  );

  // Customers state
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [custTotal, setCustTotal] = useState(0);
  const [custTotalSpent, setCustTotalSpent] = useState(0);
  const [custTotalDebt, setCustTotalDebt] = useState(0);
  const [custQ, setCustQ] = useState('');
  const [custFilter, setCustFilter] = useState<'all' | 'purchased' | 'debt'>('all');
  const [custPage, setCustPage] = useState(1);
  const [custLimit, setCustLimit] = useState(25);
  const [groups, setGroups] = useState<CustomerGroup[]>([]);
  const [custDetail, setCustDetail] = useState<CustomerDetailResponse | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'products' | 'orders' | 'payments'>('orders');
  const [custFormOpen, setCustFormOpen] = useState<Customer | 'new' | null>(null);
  const [custForm, setCustForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    tax_code: '',
    group_id: '',
    gender: '',
    dob: '',
    id_card: '',
    notes: '',
  });
  const [payDebtOpen, setPayDebtOpen] = useState<{ type: 'customer' | 'supplier'; id: string; name: string; debt: number } | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer'>('cash');
  const [excelMenu, setExcelMenu] = useState(false);
  const [importEntity, setImportEntity] = useState<'customers' | 'suppliers' | null>(null);

  // Suppliers state
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supQ, setSupQ] = useState('');
  const [supFilter, setSupFilter] = useState<'all' | 'debt'>('all');
  const [supFormOpen, setSupFormOpen] = useState<Supplier | 'new' | null>(null);
  const [supForm, setSupForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    tax_code: '',
    notes: '',
  });

  // Groups state
  const [groupFormOpen, setGroupFormOpen] = useState<CustomerGroup | 'new' | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');

  // Points config state
  const [pointsEnabled, setPointsEnabled] = useState((store?.points_earn_rate ?? 10000) > 0);
  const [earnRate, setEarnRate] = useState(store?.points_earn_rate ?? 10000);
  const [redeemValue, setRedeemValue] = useState(store?.points_redeem_value ?? 1000);
  const [msg, setMsg] = useState('');

  const switchTab = (next: CustTab) => {
    setTab(next);
    setCustDetail(null);
    setSearchParams(next === 'customers' ? {} : { tab: next });
  };

  const loadGroups = useCallback(async () => {
    try {
      const r = await apiFetch<{ groups: CustomerGroup[] }>('/api/customers/groups');
      setGroups(r.groups);
    } catch {
      // ignore
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page: String(custPage),
        limit: String(custLimit),
        filter: custFilter,
      });
      if (custQ.trim()) qs.set('q', custQ.trim());
      const r = await apiFetch<{
        customers: Customer[];
        total: number;
        total_debt: number;
        total_spent?: number;
      }>(`/api/customers?${qs.toString()}`);
      setCustomers(r.customers);
      setCustTotal(r.total);
      setCustTotalDebt(r.total_debt);
      setCustTotalSpent(r.total_spent ?? r.customers.reduce((s, c) => s + c.total_spent, 0));
    } catch {
      // ignore
    }
  }, [custFilter, custLimit, custPage, custQ]);

  const loadSuppliers = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ limit: '200' });
      if (supQ.trim()) qs.set('q', supQ.trim());
      const r = await apiFetch<{ suppliers: Supplier[] }>(`/api/suppliers?${qs.toString()}`);
      setSuppliers(supFilter === 'debt' ? r.suppliers.filter((s) => s.debt > 0) : r.suppliers);
    } catch {
      // ignore
    }
  }, [supFilter, supQ]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (tab === 'customers') void loadCustomers();
    if (tab === 'suppliers') void loadSuppliers();
  }, [loadCustomers, loadSuppliers, tab]);

  async function openCustomerDetail(id: string) {
    try {
      const r = await apiFetch<CustomerDetailResponse>(`/api/customers/${id}/detail`);
      setCustDetail(r);
      setDetailSubTab('orders');
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi tải chi tiết khách hàng.');
    }
  }

  function openCustomerForm(c: Customer | 'new') {
    setCustFormOpen(c);
    if (c === 'new') {
      setCustForm({ name: '', phone: '', email: '', address: '', tax_code: '', group_id: '', gender: '', dob: '', id_card: '', notes: '' });
    } else {
      setCustForm({
        name: c.name,
        phone: c.phone ?? '',
        email: c.email ?? '',
        address: c.address ?? '',
        tax_code: c.tax_code ?? '',
        group_id: c.group_id ?? '',
        gender: c.gender ?? '',
        dob: c.dob ?? '',
        id_card: c.id_card ?? '',
        notes: c.notes ?? '',
      });
    }
  }

  async function saveCustomer() {
    try {
      if (custFormOpen === 'new') {
        await apiFetch('/api/customers', { method: 'POST', body: JSON.stringify(custForm) });
      } else if (custFormOpen) {
        await apiFetch(`/api/customers/${custFormOpen.id}`, { method: 'PUT', body: JSON.stringify(custForm) });
      }
      setCustFormOpen(null);
      setMsg('Đã lưu thông tin khách hàng.');
      void loadCustomers();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu khách hàng.');
    }
  }

  async function saveSupplier() {
    try {
      if (supFormOpen === 'new') {
        await apiFetch('/api/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
      } else if (supFormOpen) {
        await apiFetch(`/api/suppliers/${supFormOpen.id}`, { method: 'PUT', body: JSON.stringify(supForm) });
      }
      setSupFormOpen(null);
      setMsg('Đã lưu thông tin nhà cung cấp.');
      void loadSuppliers();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu nhà cung cấp.');
    }
  }

  async function submitPayDebt() {
    if (!payDebtOpen || payAmount <= 0) return;
    try {
      if (payDebtOpen.type === 'customer') {
        const r = await apiFetch<{ message: string }>(`/api/customers/${payDebtOpen.id}/pay-debt`, {
          method: 'POST',
          body: JSON.stringify({ amount: payAmount, payment_method: payMethod }),
        });
        setMsg(r.message);
        if (custDetail?.customer.id === payDebtOpen.id) {
          void openCustomerDetail(payDebtOpen.id);
        }
        void loadCustomers();
      } else {
        const r = await apiFetch<{ message: string }>(`/api/suppliers/${payDebtOpen.id}/pay-debt`, {
          method: 'POST',
          body: JSON.stringify({ amount: payAmount, payment_method: payMethod }),
        });
        setMsg(r.message);
        void loadSuppliers();
      }
      setPayDebtOpen(null);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi thanh toán công nợ.');
    }
  }

  async function saveGroup() {
    try {
      if (groupFormOpen === 'new') {
        await apiFetch('/api/customers/groups', {
          method: 'POST',
          body: JSON.stringify({ name: groupName, description: groupDesc }),
        });
      } else if (groupFormOpen) {
        await apiFetch(`/api/customers/groups/${groupFormOpen.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: groupName, description: groupDesc }),
        });
      }
      setGroupFormOpen(null);
      void loadGroups();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu nhóm KH.');
    }
  }

  async function savePointsConfig() {
    if (!store) return;
    try {
      await apiFetch<{ store: StoreSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          store_name: store.store_name,
          phone: store.phone,
          address: store.address,
          tax_code: store.tax_code,
          business_type: store.business_type,
          vat_included_in_price: store.vat_included_in_price,
          paper_size: store.paper_size,
          receipt_header: store.receipt_header,
          receipt_footer: store.receipt_footer,
          bank_code: store.bank_code,
          bank_account: store.bank_account,
          bank_owner: store.bank_owner,
          points_earn_rate: pointsEnabled ? Math.max(1000, earnRate) : 10000000,
          points_redeem_value: pointsEnabled ? Math.max(0, redeemValue) : 0,
          einvoice_provider: store.einvoice_provider,
        }),
      });
      await refresh();
      setMsg('Đã lưu cấu hình tích lũy điểm.');
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu cấu hình điểm.');
    }
  }

  // ===== CUSTOMER DETAIL 2-COL VIEW =====
  if (custDetail) {
    const cu = custDetail.customer;
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title">
            Thông tin khách hàng » <span className="font-semibold">{cu.name}</span>
          </h3>
          <div className="flex gap-1.5">
            {cu.debt > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPayAmount(cu.debt);
                  setPayDebtOpen({ type: 'customer', id: cu.id, name: cu.name, debt: cu.debt });
                }}
                className="suno-btn suno-btn-success"
              >
                <DollarSign className="w-3.5 h-3.5" /> Thu nợ
              </button>
            )}
            <button
              type="button"
              onClick={() => openCustomerForm(cu)}
              className="suno-btn suno-btn-primary"
            >
              <Edit className="w-3.5 h-3.5" /> Cập nhật
            </button>
            <button
              type="button"
              onClick={() => setCustDetail(null)}
              className="suno-btn suno-btn-default"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trở về
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 space-y-3">
            <div className="suno-widget p-3 space-y-2 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="text-[16px] font-bold text-[#2b7dbc]">{cu.name}</span>
                <span className="suno-badge suno-badge-blue">{cu.group_name || 'Khách lẻ'}</span>
              </div>
              <div className="text-[#777]">Mã KH: <strong>{cu.code}</strong></div>
              <div>Điện thoại: <strong>{cu.phone || '—'}</strong></div>
              <div>Email: {cu.email || '—'}</div>
              <div>Địa chỉ: {cu.address || '—'}</div>
              <div>MST: {cu.tax_code || '—'} • CCCD: {cu.id_card || '—'}</div>
              <div>Điểm tích lũy: <strong className="text-[#0b87c9]">{cu.points}</strong></div>
              {cu.notes && (
                <div className="p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] text-[12px]">
                  {cu.notes}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#eee]">
                <div className="p-2 bg-[#f5f9fc] rounded-[2px]">
                  <div className="text-[11.5px] text-[#707070]">Tiền hàng</div>
                  <div className="font-bold text-[15px]">{formatMoney(cu.total_spent)}</div>
                </div>
                <div className="p-2 bg-[#fdf0ef] rounded-[2px]">
                  <div className="text-[11.5px] text-[#707070]">Còn nợ</div>
                  <div className="font-bold text-[15px] text-[#d15b47]">{formatMoney(cu.debt)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="suno-tabs">
              {[
                { id: 'products' as const, label: 'Hàng hóa' },
                { id: 'orders' as const, label: 'Bán / Trả hàng' },
                { id: 'payments' as const, label: 'Thu / Trả' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailSubTab(t.id)}
                  className={`suno-tab ${detailSubTab === t.id ? 'active' : ''}`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="suno-table-wrap">
              {detailSubTab === 'products' && (
                <table className="suno-table">
                  <thead>
                    <tr>
                      <th>Mã hàng</th>
                      <th>Tên hàng hóa</th>
                      <th className="text-right">SL đã mua</th>
                      <th className="text-right">Thành tiền</th>
                      <th>Lần cuối</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custDetail.purchased_products.map((p) => (
                      <tr key={p.product_id}>
                        <td>{p.product_sku}</td>
                        <td>{p.product_name}</td>
                        <td className="text-right font-semibold">{p.total_qty}</td>
                        <td className="text-right font-bold">{formatMoney(p.total_amount)}</td>
                        <td>{formatVnDate(p.last_purchased_at)}</td>
                      </tr>
                    ))}
                    {custDetail.purchased_products.length === 0 && (
                      <tr><td colSpan={5} className="text-center py-6 text-[#999]">Chưa có dữ liệu.</td></tr>
                    )}
                  </tbody>
                </table>
              )}
              {detailSubTab === 'orders' && (
                <table className="suno-table">
                  <thead>
                    <tr>
                      <th className="w-10 text-center">STT</th>
                      <th>Mã phiếu</th>
                      <th>Loại</th>
                      <th>Ngày</th>
                      <th className="text-right">Tổng tiền</th>
                      <th className="text-right">Nợ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custDetail.orders.map((o, idx) => (
                      <tr key={o.id}>
                        <td className="text-center">{idx + 1}</td>
                        <td className="font-semibold text-[#428bca]">{o.order_code}</td>
                        <td>{o.order_type === 'return' ? 'Nhập trả' : 'Đơn hàng'}</td>
                        <td>{formatVnDate(o.created_at, true)}</td>
                        <td className="text-right font-bold">{formatMoney(o.total_amount)}</td>
                        <td className="text-right text-[#d15b47]">{formatMoney(o.debt_amount)}</td>
                      </tr>
                    ))}
                    {custDetail.orders.length === 0 && (
                      <tr><td colSpan={6} className="text-center py-6 text-[#999]">Chưa có đơn hàng.</td></tr>
                    )}
                  </tbody>
                </table>
              )}
              {detailSubTab === 'payments' && (
                <table className="suno-table">
                  <thead>
                    <tr>
                      <th>Mã phiếu</th>
                      <th>Ngày</th>
                      <th>Loại</th>
                      <th className="text-right">Số tiền</th>
                      <th>Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {custDetail.payments.map((pm) => (
                      <tr key={pm.id}>
                        <td className="font-semibold text-[#428bca]">{pm.tx_code}</td>
                        <td>{pm.tx_date}</td>
                        <td>{pm.tx_type === 'income' ? 'Thu' : 'Chi'}</td>
                        <td className="text-right font-bold">{formatMoney(pm.amount)}</td>
                        <td>{pm.description}</td>
                      </tr>
                    ))}
                    {custDetail.payments.length === 0 && (
                      <tr><td colSpan={5} className="text-center py-6 text-[#999]">Chưa có phiếu thu/trả.</td></tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 4 Classic Suno Tabs */}
      <div className="suno-tabs">
        {[
          { id: 'customers' as const, label: 'Khách hàng' },
          { id: 'suppliers' as const, label: 'Nhà cung cấp' },
          { id: 'groups' as const, label: 'Nhóm KH' },
          { id: 'points' as const, label: 'Cấu hình tích lũy điểm' },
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
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] rounded-[2px] flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer font-bold">×</button>
        </div>
      )}

      {/* TAB 1: KHÁCH HÀNG */}
      {tab === 'customers' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 flex-1">
              <input
                type="text"
                value={custQ}
                onChange={(e) => setCustQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadCustomers()}
                placeholder="Nhập tên, mã hoặc SĐT khách hàng"
                className="suno-input min-w-[240px] max-w-[320px]"
              />
              <select
                value={custFilter}
                onChange={(e) => {
                  setCustFilter(e.target.value as typeof custFilter);
                  setCustPage(1);
                }}
                className="suno-select"
              >
                <option value="all">Tất cả</option>
                <option value="purchased">Khách đã mua hàng</option>
                <option value="debt">Khách hàng còn nợ</option>
              </select>
              <button type="button" onClick={() => void loadCustomers()} className="suno-btn suno-btn-primary">
                <Search className="w-3.5 h-3.5" /> Tìm kiếm
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => openCustomerForm('new')} className="suno-btn suno-btn-primary">
                <Plus className="w-3.5 h-3.5" /> Tạo KH
              </button>
              <div className="relative">
                <button type="button" onClick={() => setExcelMenu((v) => !v)} className="suno-btn suno-btn-primary">
                  Excel <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {excelMenu && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setExcelMenu(false)} />
                    <div className="absolute right-0 mt-1 w-40 bg-white border border-[#ccc] shadow-md z-30 py-1">
                      <button
                        type="button"
                        onClick={() => { setExcelMenu(false); setImportEntity('customers'); }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" /> Nhập excel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExcelMenu(false);
                          exportRowsToExcel(
                            customers.map((c) => ({
                              'Mã KH': c.code,
                              'Tên KH': c.name,
                              'Điện thoại': c.phone || '',
                              'Địa chỉ': c.address,
                              'Điểm': c.points,
                              'Tổng tiền hàng': c.total_spent,
                              'Nợ': c.debt,
                            })),
                            'danh-sach-khach-hang.xlsx',
                            'KhachHang'
                          );
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Xuất excel
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-8 text-center"><input type="checkbox" /></th>
                  <th>Mã KH</th>
                  <th>Tên KH</th>
                  <th>Điện thoại</th>
                  <th>Địa chỉ</th>
                  <th>Lần cuối mua hàng</th>
                  <th className="text-right">Tổng tiền hàng</th>
                  <th className="text-right">Tiền trả hàng</th>
                  <th className="text-right">Nợ</th>
                  <th className="w-16 text-center" />
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 ? (
                  <tr><td colSpan={10} className="text-center py-8 text-[#999]">Chưa có khách hàng nào.</td></tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id}>
                      <td className="text-center"><input type="checkbox" /></td>
                      <td>
                        <button
                          type="button"
                          onClick={() => void openCustomerDetail(c.id)}
                          className="text-[#428bca] hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {c.code}
                        </button>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => void openCustomerDetail(c.id)}
                          className="text-[#428bca] hover:underline bg-transparent border-0 p-0 cursor-pointer text-left"
                        >
                          {c.name}
                        </button>
                      </td>
                      <td>{c.phone || '—'}</td>
                      <td className="max-w-[200px] truncate">{c.address || '—'}</td>
                      <td>{c.last_order_at ? formatVnDate(c.last_order_at) : '—'}</td>
                      <td className="text-right font-bold">{formatMoney(c.total_spent)}</td>
                      <td className="text-right">{formatMoney(c.total_returned ?? 0)}</td>
                      <td className={`text-right font-semibold ${c.debt > 0 ? 'text-[#d15b47]' : ''}`}>
                        {formatMoney(c.debt)}
                      </td>
                      <td className="text-center">
                        <div className="inline-flex gap-1.5">
                          <button type="button" onClick={() => openCustomerForm(c)} className="text-[#428bca] cursor-pointer" title="Sửa">
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!confirm(`Xóa khách hàng "${c.name}"?`)) return;
                                try {
                                  await apiFetch(`/api/customers/${c.id}`, { method: 'DELETE' });
                                  void loadCustomers();
                                } catch (err) {
                                  setMsg(err instanceof ApiError ? err.message : 'Không thể xóa.');
                                }
                              }}
                              className="text-[#dd5a43] cursor-pointer"
                              title="Xóa"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <SunoPaginationFooter
            page={custPage}
            limit={custLimit}
            total={custTotal}
            onPageChange={setCustPage}
            onLimitChange={(l) => { setCustLimit(l); setCustPage(1); }}
            left={
              <>
                <span>Số khách hàng: <strong className="text-[#d15b47]">{formatMoney(custTotal)}</strong></span>
                <span>Tổng tiền: <strong className="text-[#d15b47]">{formatMoney(custTotalSpent)}</strong></span>
                <span>Tổng nợ: <strong className="text-[#d15b47]">{formatMoney(custTotalDebt)}</strong></span>
              </>
            }
          />
        </div>
      )}

      {/* TAB 2: NHÀ CUNG CẤP */}
      {tab === 'suppliers' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={supQ}
                onChange={(e) => setSupQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadSuppliers()}
                placeholder="Nhập tên, mã hoặc SĐT nhà cung cấp"
                className="suno-input min-w-[240px]"
              />
              <select value={supFilter} onChange={(e) => setSupFilter(e.target.value as 'all' | 'debt')} className="suno-select">
                <option value="all">Tất cả</option>
                <option value="debt">NCC còn nợ</option>
              </select>
              <button type="button" onClick={() => void loadSuppliers()} className="suno-btn suno-btn-primary">
                <Search className="w-3.5 h-3.5" /> Tìm kiếm
              </button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => setImportEntity('suppliers')} className="suno-btn suno-btn-success">
                <Upload className="w-3.5 h-3.5" /> Nhập excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setSupFormOpen('new');
                  setSupForm({ name: '', phone: '', email: '', address: '', tax_code: '', notes: '' });
                }}
                className="suno-btn suno-btn-primary"
              >
                <Plus className="w-3.5 h-3.5" /> Tạo NCC
              </button>
            </div>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Mã NCC</th>
                  <th>Tên NCC</th>
                  <th>SĐT</th>
                  <th>Địa chỉ</th>
                  <th>MST</th>
                  <th className="text-right">Nợ</th>
                  <th className="w-28 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.length === 0 ? (
                  <tr><td colSpan={7} className="text-center py-8 text-[#999]">Chưa có nhà cung cấp nào.</td></tr>
                ) : (
                  suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="font-medium text-[#428bca]">{s.code}</td>
                      <td className="font-semibold">{s.name}</td>
                      <td>{s.phone || '—'}</td>
                      <td>{s.address || '—'}</td>
                      <td>{s.tax_code || '—'}</td>
                      <td className={`text-right font-bold ${s.debt > 0 ? 'text-[#d15b47]' : ''}`}>
                        {formatMoney(s.debt)}
                      </td>
                      <td className="text-center">
                        <div className="inline-flex gap-1.5">
                          {s.debt > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayAmount(s.debt);
                                setPayDebtOpen({ type: 'supplier', id: s.id, name: s.name, debt: s.debt });
                              }}
                              className="text-[#5cb85c] cursor-pointer"
                              title="Trả nợ NCC"
                            >
                              <DollarSign className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSupFormOpen(s);
                              setSupForm({ name: s.name, phone: s.phone, email: s.email, address: s.address, tax_code: s.tax_code, notes: s.notes });
                            }}
                            className="text-[#428bca] cursor-pointer"
                            title="Sửa"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`Xóa NCC "${s.name}"?`)) return;
                              try {
                                await apiFetch(`/api/suppliers/${s.id}`, { method: 'DELETE' });
                                void loadSuppliers();
                              } catch (err) {
                                setMsg(err instanceof ApiError ? err.message : 'Không thể xóa.');
                              }
                            }}
                            className="text-[#dd5a43] cursor-pointer"
                            title="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="suno-footer-bar">
            <div className="flex gap-5">
              <span>Số NCC: <strong className="text-[#d15b47]">{suppliers.length}</strong></span>
              <span>Tổng nợ: <strong className="text-[#d15b47]">{formatMoney(suppliers.reduce((sum, s) => sum + s.debt, 0))}</strong></span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: NHÓM KH */}
      {tab === 'groups' && (
        <div className="space-y-2.5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { setGroupFormOpen('new'); setGroupName(''); setGroupDesc(''); }}
              className="suno-btn suno-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" /> Tạo nhóm KH
            </button>
          </div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Tên nhóm</th>
                  <th className="text-center w-28">Số KH</th>
                  <th>Ngày tạo</th>
                  <th>Mô tả</th>
                  <th className="w-20 text-center" />
                </tr>
              </thead>
              <tbody>
                {groups.length === 0 ? (
                  <tr><td colSpan={5} className="text-center py-8 text-[#999]">Chưa có nhóm khách hàng nào.</td></tr>
                ) : (
                  groups.map((g) => (
                    <tr key={g.id}>
                      <td className="font-semibold text-[#428bca]">{g.name}</td>
                      <td className="text-center">{g.member_count ?? 0}</td>
                      <td>{formatVnDate(g.created_at)}</td>
                      <td>{g.description || '—'}</td>
                      <td className="text-center">
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => { setGroupFormOpen(g); setGroupName(g.name); setGroupDesc(g.description); }}
                            className="text-[#428bca] cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!confirm(`Xóa nhóm "${g.name}"?`)) return;
                              await apiFetch(`/api/customers/groups/${g.id}`, { method: 'DELETE' });
                              void loadGroups();
                            }}
                            className="text-[#dd5a43] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: CẤU HÌNH TÍCH LŨY ĐIỂM */}
      {tab === 'points' && (
        <div className="suno-widget max-w-2xl">
          <div className="suno-widget-header suno-widget-header-flat text-[14.5px] font-semibold text-[#555]">
            Cấu hình tích lũy điểm thưởng
          </div>
          <div className="p-4 space-y-4 text-[13px]">
            <div className="flex items-center gap-6">
              <span className="font-semibold w-36">Bật / Tắt:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={pointsEnabled} onChange={() => setPointsEnabled(true)} /> Bật
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={!pointsEnabled} onChange={() => setPointsEnabled(false)} /> Tắt
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold w-36">Tiền → Điểm:</span>
              <input
                type="number"
                value={earnRate}
                onChange={(e) => setEarnRate(Number(e.target.value) || 0)}
                className="suno-input w-36 text-right"
              />
              <span>VNĐ = <strong>1 điểm</strong></span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold w-36">Điểm → Tiền:</span>
              <span><strong>1 điểm</strong> =</span>
              <input
                type="number"
                value={redeemValue}
                onChange={(e) => setRedeemValue(Number(e.target.value) || 0)}
                className="suno-input w-36 text-right"
              />
              <span>VNĐ quy đổi giảm giá</span>
            </div>
            <div className="pt-2">
              <button type="button" onClick={() => void savePointsConfig()} className="suno-btn suno-btn-primary">
                <Save className="w-3.5 h-3.5" /> Lưu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Modal */}
      {custFormOpen && (
        <SunoModal
          title={custFormOpen === 'new' ? 'Tạo khách hàng mới' : 'Cập nhật khách hàng'}
          onClose={() => setCustFormOpen(null)}
          footer={
            <>
              <button type="button" onClick={() => setCustFormOpen(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void saveCustomer()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
            <div>
              <label className="block font-semibold mb-1">Tên khách hàng *</label>
              <input value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Điện thoại</label>
              <input value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Nhóm KH</label>
              <select value={custForm.group_id} onChange={(e) => setCustForm({ ...custForm, group_id: e.target.value })} className="suno-select w-full">
                <option value="">Khách lẻ</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Email</label>
              <input value={custForm.email} onChange={(e) => setCustForm({ ...custForm, email: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày sinh</label>
              <input type="date" value={custForm.dob} onChange={(e) => setCustForm({ ...custForm, dob: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">MST / CCCD</label>
              <input value={custForm.tax_code} onChange={(e) => setCustForm({ ...custForm, tax_code: e.target.value })} className="suno-input w-full" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1">Địa chỉ</label>
              <input value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} className="suno-input w-full" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1">Ghi chú</label>
              <textarea rows={2} value={custForm.notes} onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })} className="w-full border border-[#d5d5d5] rounded-[3px] p-2" />
            </div>
          </div>
        </SunoModal>
      )}

      {/* Supplier Modal */}
      {supFormOpen && (
        <SunoModal
          title={supFormOpen === 'new' ? 'Tạo nhà cung cấp' : 'Cập nhật nhà cung cấp'}
          onClose={() => setSupFormOpen(null)}
          footer={
            <>
              <button type="button" onClick={() => setSupFormOpen(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void saveSupplier()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1">Tên NCC *</label>
              <input value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">SĐT</label>
              <input value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">MST</label>
              <input value={supForm.tax_code} onChange={(e) => setSupForm({ ...supForm, tax_code: e.target.value })} className="suno-input w-full" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1">Địa chỉ</label>
              <input value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="suno-input w-full" />
            </div>
          </div>
        </SunoModal>
      )}

      {/* Group Modal */}
      {groupFormOpen && (
        <SunoModal
          title={groupFormOpen === 'new' ? 'Tạo nhóm khách hàng' : 'Sửa nhóm khách hàng'}
          onClose={() => setGroupFormOpen(null)}
          maxWidth="max-w-sm"
          footer={
            <>
              <button type="button" onClick={() => setGroupFormOpen(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void saveGroup()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="space-y-3">
            <div>
              <label className="block font-semibold mb-1">Tên nhóm *</label>
              <input value={groupName} onChange={(e) => setGroupName(e.target.value)} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mô tả</label>
              <textarea rows={2} value={groupDesc} onChange={(e) => setGroupDesc(e.target.value)} className="w-full border border-[#d5d5d5] rounded-[3px] p-2" />
            </div>
          </div>
        </SunoModal>
      )}

      {/* Pay Debt Modal */}
      {payDebtOpen && (
        <SunoModal
          title={payDebtOpen.type === 'customer' ? `Thu nợ: ${payDebtOpen.name}` : `Trả nợ NCC: ${payDebtOpen.name}`}
          onClose={() => setPayDebtOpen(null)}
          maxWidth="max-w-sm"
          footer={
            <>
              <button type="button" onClick={() => setPayDebtOpen(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void submitPayDebt()} className="suno-btn suno-btn-primary">Xác nhận</button>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div>Công nợ hiện tại: <strong className="text-[#d15b47]">{formatMoney(payDebtOpen.debt)} đ</strong></div>
            <div>
              <label className="block font-semibold mb-1">Số tiền thanh toán</label>
              <input type="number" min={0} max={payDebtOpen.debt} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value) || 0)} className="suno-input w-full text-right font-bold" />
            </div>
            <div className="flex gap-4">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="radio" checked={payMethod === 'cash'} onChange={() => setPayMethod('cash')} /> Tiền mặt
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="radio" checked={payMethod === 'transfer'} onChange={() => setPayMethod('transfer')} /> Chuyển khoản
              </label>
            </div>
          </div>
        </SunoModal>
      )}

      {importEntity && (
        <SapoImportModal
          defaultEntity={importEntity}
          allowedEntities={[importEntity]}
          onClose={() => setImportEntity(null)}
          onImported={() => {
            setImportEntity(null);
            void loadCustomers();
            void loadSuppliers();
          }}
        />
      )}
    </div>
  );
}
