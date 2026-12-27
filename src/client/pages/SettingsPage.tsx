import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bookmark,
  Check,
  Edit,
  KeyRound,
  Pencil,
  Plus,
  Save,
  Search,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import {
  ROLE_LABELS,
  type AuditLog,
  type AuthUser,
  type EinvoiceConfig,
  type EinvoiceInvoiceType,
  type EinvoicePriceMode,
  type EinvoiceProvider,
  type EinvoiceStoreSetup,
  type SalesConfig,
  type StoreSettings,
  type UserRole,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { formatVnDate, SunoModal } from '../components/SunoUI';

type SettingTab = 'users' | 'store' | 'sales' | 'einvoice' | 'print' | 'logs';

const DEFAULT_SALES_CONFIG: SalesConfig = {
  allow_return: true,
  return_days: 14,
  slow_moving_days: 60,
  allow_edit_price: true,
  allow_debt: true,
  debt_payment_order: 'newest',
  cost_method: 'weighted_avg',
  allow_decimal_qty: true,
  use_customer_pricing: false,
  offline_pos: false,
  apply_promotions: true,
  show_total_stock: true,
  print_recipe_components: false,
  eod_report_scope: 'off',
  issue_einvoice_on_pos: false,
  default_vat_rate: 8,
};

function parseEinvoiceCfg(store: StoreSettings | null): EinvoiceConfig {
  let sales: Partial<SalesConfig> = {};
  try {
    sales = store?.sales_config_json ? (JSON.parse(store.sales_config_json) as Partial<SalesConfig>) : {};
  } catch {
    sales = {};
  }
  let raw: Partial<EinvoiceConfig> = {};
  try {
    raw = store?.einvoice_config_json ? (JSON.parse(store.einvoice_config_json) as Partial<EinvoiceConfig>) : {};
  } catch {
    raw = {};
  }
  const providerRaw = String(raw.provider ?? store?.einvoice_provider ?? 'misa').toLowerCase();
  const provider: EinvoiceProvider = providerRaw === 'viettel' ? 'viettel' : 'misa';
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : Boolean(sales.einvoice_enabled),
    provider,
    issue_on_pos:
      typeof raw.issue_on_pos === 'boolean' ? raw.issue_on_pos : Boolean(sales.issue_einvoice_on_pos),
    vat_rate:
      raw.vat_rate !== undefined && Number.isFinite(Number(raw.vat_rate))
        ? Number(raw.vat_rate)
        : Number(sales.default_vat_rate ?? 8),
    setups: Array.isArray(raw.setups) ? raw.setups : [],
  };
}

function getEinvoiceProviderLabel(provider: EinvoiceProvider): string {
  return provider === 'viettel' ? 'Viettel S-Invoice' : 'Misa MeInvoice';
}

interface EinvoiceSetupForm {
  tax_code: string;
  username: string;
  password: string;
  has_password: boolean;
  template_name: string;
  symbol: string;
  invoice_type: EinvoiceInvoiceType;
  price_mode: EinvoicePriceMode;
  currency: string;
  qty_decimals: number;
  price_decimals: number;
  amount_decimals: number;
  store_code: string;
  store_name: string;
}

const PRINT_TEMPLATES = [
  'Hóa đơn bán hàng (POS)',
  'Hóa đơn bán hàng (Đơn hàng)',
  'Hóa đơn nhập hàng',
  'Phiếu thu',
  'Phiếu chi',
  'Phiếu giao hàng',
];

const PERMISSION_MATRIX = [
  { name: 'Bán hàng - POS', admin: true, warehouse: false, cashier: true },
  { name: 'Báo cáo cuối ngày', admin: true, warehouse: false, cashier: true },
  { name: 'Hàng hóa', admin: true, warehouse: true, cashier: false },
  { name: 'Đơn hàng', admin: true, warehouse: false, cashier: true },
  { name: 'Khách hàng / Nhà cung cấp', admin: true, warehouse: true, cashier: true },
  { name: 'Nhập kho', admin: true, warehouse: true, cashier: false },
  { name: 'Tồn kho / Kiểm kê / FEFO', admin: true, warehouse: true, cashier: false },
  { name: 'Khuyến mãi', admin: true, warehouse: false, cashier: false },
  { name: 'Doanh số / Lợi nhuận / TT88', admin: true, warehouse: false, cashier: false },
  { name: 'Thu chi / Sổ quỹ', admin: true, warehouse: false, cashier: false },
  { name: 'Thiết lập hệ thống', admin: true, warehouse: false, cashier: false },
];

export default function SettingsPage() {
  const { store, refresh } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initTab = (searchParams.get('tab') as SettingTab) || 'store';
  const [tab, setTab] = useState<SettingTab>(
    ['users', 'store', 'sales', 'einvoice', 'print', 'logs'].includes(initTab) ? initTab : 'store'
  );
  const [msg, setMsg] = useState('');

  // Store form
  const [form, setForm] = useState({
    store_name: store?.store_name ?? '',
    store_code: store?.store_code ?? 'CN01',
    representative: store?.representative ?? '',
    phone: store?.phone ?? '',
    website: store?.website ?? '',
    industry: store?.industry ?? 'Siêu thị mini / Tạp hóa',
    address: store?.address ?? '',
    tax_code: store?.tax_code ?? '',
    business_type: store?.business_type ?? 'hkd',
    vat_included_in_price: store?.vat_included_in_price ?? 1,
    paper_size: store?.paper_size ?? 'K80',
    receipt_header: store?.receipt_header ?? 'HÓA ĐƠN BÁN HÀNG',
    receipt_footer: store?.receipt_footer ?? 'Cảm ơn quý khách & hẹn gặp lại!',
    bank_code: store?.bank_code ?? '',
    bank_account: store?.bank_account ?? '',
    bank_owner: store?.bank_owner ?? '',
    einvoice_provider: store?.einvoice_provider ?? 'misa',
  });

  const [salesCfg, setSalesCfg] = useState<SalesConfig>(() => {
    try {
      return { ...DEFAULT_SALES_CONFIG, ...(store?.sales_config_json ? JSON.parse(store.sales_config_json) : {}) };
    } catch {
      return DEFAULT_SALES_CONFIG;
    }
  });

  const [einvoiceCfg, setEinvoiceCfg] = useState<EinvoiceConfig>(() => parseEinvoiceCfg(store));
  const [einvoiceModalOpen, setEinvoiceModalOpen] = useState(false);
  const [editingSetupId, setEditingSetupId] = useState<string | null>(null);
  const [setupError, setSetupError] = useState('');
  const [savingEinvoice, setSavingEinvoice] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [setupForm, setSetupForm] = useState<EinvoiceSetupForm>({
    tax_code: '',
    username: '',
    password: '',
    has_password: false,
    template_name: '',
    symbol: '',
    invoice_type: 'pos',
    price_mode: 'before_discount',
    currency: 'VND',
    qty_decimals: 0,
    price_decimals: 0,
    amount_decimals: 0,
    store_code: 'CN01',
    store_name: '',
  });

  useEffect(() => {
    if (!store) return;
    setForm({
      store_name: store.store_name ?? '',
      store_code: store.store_code ?? 'CN01',
      representative: store.representative ?? '',
      phone: store.phone ?? '',
      website: store.website ?? '',
      industry: store.industry ?? 'Siêu thị mini / Tạp hóa',
      address: store.address ?? '',
      tax_code: store.tax_code ?? '',
      business_type: store.business_type ?? 'hkd',
      vat_included_in_price: store.vat_included_in_price ?? 1,
      paper_size: store.paper_size ?? 'K80',
      receipt_header: store.receipt_header ?? 'HÓA ĐƠN BÁN HÀNG',
      receipt_footer: store.receipt_footer ?? 'Cảm ơn quý khách & hẹn gặp lại!',
      bank_code: store.bank_code ?? '',
      bank_account: store.bank_account ?? '',
      bank_owner: store.bank_owner ?? '',
      einvoice_provider: store.einvoice_provider ?? 'misa',
    });
    try {
      setSalesCfg({
        ...DEFAULT_SALES_CONFIG,
        ...(store.sales_config_json ? JSON.parse(store.sales_config_json) : {}),
      });
    } catch {
      setSalesCfg(DEFAULT_SALES_CONFIG);
    }
    setEinvoiceCfg(parseEinvoiceCfg(store));
  }, [store]);

  // Print template state
  const [selectedTpl, setSelectedTpl] = useState(PRINT_TEMPLATES[0]);

  // Users tab state
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [userModal, setUserModal] = useState<AuthUser | 'new' | null>(null);
  const [uForm, setUForm] = useState({ username: '', full_name: '', phone: '', role: 'cashier' as UserRole, password: '', is_active: 1 });

  // Audit logs tab state
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [logQ, setLogQ] = useState('');

  const switchTab = (next: SettingTab) => {
    setTab(next);
    setSearchParams(next === 'store' ? {} : { tab: next });
  };

  const loadUsers = useCallback(async () => {
    try {
      const r = await apiFetch<{ users: AuthUser[] }>('/api/users');
      setUsers(r.users);
    } catch {
      // ignore
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const r = await apiFetch<{ logs: AuditLog[] }>(`/api/settings/audit-logs?module=${encodeURIComponent(logQ)}`);
      setLogs(r.logs);
    } catch {
      // ignore
    }
  }, [logQ]);

  useEffect(() => {
    if (tab === 'users') void loadUsers();
    if (tab === 'logs') void loadLogs();
  }, [loadLogs, loadUsers, tab]);

  async function persistSettings(nextEinvoiceCfg: EinvoiceConfig = einvoiceCfg, successMsg?: string) {
    try {
      const mergedSales: SalesConfig = {
        ...salesCfg,
        einvoice_enabled: nextEinvoiceCfg.enabled,
        issue_einvoice_on_pos: nextEinvoiceCfg.issue_on_pos,
        default_vat_rate: nextEinvoiceCfg.vat_rate,
      };
      const r = await apiFetch<{ store: StoreSettings; message: string }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          einvoice_provider: nextEinvoiceCfg.provider,
          einvoice_config_json: JSON.stringify(nextEinvoiceCfg),
          points_earn_rate: store?.points_earn_rate ?? 10000,
          points_redeem_value: store?.points_redeem_value ?? 1000,
          sales_config_json: JSON.stringify(mergedSales),
        }),
      });
      await refresh();
      setMsg(successMsg ?? r.message);
      return true;
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu cấu hình.');
      return false;
    }
  }

  async function saveAllSettings() {
    await persistSettings(einvoiceCfg);
  }

  function openAddEinvoiceSetup() {
    const defaultStoreName = form.store_name || store?.store_name || 'Cửa hàng chính';
    const defaultStoreCode = form.store_code || store?.store_code || 'CN01';
    setEditingSetupId(null);
    setSetupError('');
    setSetupForm({
      tax_code: form.tax_code || store?.tax_code || '',
      username: '',
      password: '',
      has_password: false,
      template_name: '',
      symbol: '',
      invoice_type: 'pos',
      price_mode: 'before_discount',
      currency: 'VND',
      qty_decimals: 0,
      price_decimals: 0,
      amount_decimals: 0,
      store_code: defaultStoreCode,
      store_name: defaultStoreName,
    });
    setEinvoiceModalOpen(true);
  }

  function openEditEinvoiceSetup(item: EinvoiceStoreSetup) {
    setEditingSetupId(item.id);
    setSetupError('');
    setSetupForm({
      tax_code: item.tax_code,
      username: item.username,
      password: '',
      has_password: Boolean(item.has_password),
      template_name: item.template_name,
      symbol: item.symbol,
      invoice_type: item.invoice_type,
      price_mode: item.price_mode,
      currency: item.currency || 'VND',
      qty_decimals: item.qty_decimals ?? 0,
      price_decimals: item.price_decimals ?? 0,
      amount_decimals: item.amount_decimals ?? 0,
      store_code: item.store_code || form.store_code || 'CN01',
      store_name: item.store_name || form.store_name || store?.store_name || '',
    });
    setEinvoiceModalOpen(true);
  }

  async function handleSaveEinvoiceSetup() {
    const taxCode = setupForm.tax_code.trim();
    const username = setupForm.username.trim();
    const templateName = setupForm.template_name.trim();
    const symbol = setupForm.symbol.trim();
    if (!taxCode) {
      setSetupError('Vui lòng nhập Mã số thuế.');
      return;
    }
    if (!username) {
      setSetupError('Vui lòng nhập Tài khoản đăng nhập.');
      return;
    }
    if (!editingSetupId && !setupForm.password) {
      setSetupError('Vui lòng nhập Mật khẩu để lưu thiết lập mới.');
      return;
    }
    if (!templateName) {
      setSetupError('Vui lòng nhập Mẫu hóa đơn.');
      return;
    }
    if (!symbol) {
      setSetupError('Vui lòng nhập Ký hiệu hóa đơn.');
      return;
    }

    const newItem: EinvoiceStoreSetup = {
      id: editingSetupId ?? crypto.randomUUID(),
      provider: einvoiceCfg.provider,
      tax_code: taxCode,
      username,
      password: setupForm.password || undefined,
      has_password: Boolean(setupForm.password || setupForm.has_password),
      template_name: templateName,
      symbol,
      invoice_type: setupForm.invoice_type,
      price_mode: setupForm.price_mode,
      currency: setupForm.currency.trim().toUpperCase() || 'VND',
      qty_decimals: Math.min(6, Math.max(0, Number(setupForm.qty_decimals) || 0)),
      price_decimals: Math.min(6, Math.max(0, Number(setupForm.price_decimals) || 0)),
      amount_decimals: Math.min(6, Math.max(0, Number(setupForm.amount_decimals) || 0)),
      store_code: setupForm.store_code || form.store_code || 'CN01',
      store_name: setupForm.store_name || form.store_name || store?.store_name || '',
    };

    const nextSetups = editingSetupId
      ? einvoiceCfg.setups.map((s) => (s.id === editingSetupId ? newItem : s))
      : [...einvoiceCfg.setups, newItem];
    const nextCfg: EinvoiceConfig = { ...einvoiceCfg, setups: nextSetups };

    setSavingEinvoice(true);
    const ok = await persistSettings(
      nextCfg,
      `Đã ${editingSetupId ? 'cập nhật' : 'thêm'} thiết lập HĐĐT ${getEinvoiceProviderLabel(einvoiceCfg.provider)} (${taxCode}).`
    );
    setSavingEinvoice(false);
    if (ok) {
      setEinvoiceCfg(nextCfg);
      setEinvoiceModalOpen(false);
    } else {
      setSetupError('Không thể lưu thiết lập. Vui lòng thử lại.');
    }
  }

  async function handleDeleteEinvoiceSetup(item: EinvoiceStoreSetup) {
    if (!window.confirm(`Xóa thiết lập HĐĐT MST ${item.tax_code} (${item.symbol}) của cửa hàng ${item.store_name}?`)) {
      return;
    }
    const nextCfg: EinvoiceConfig = {
      ...einvoiceCfg,
      setups: einvoiceCfg.setups.filter((s) => s.id !== item.id),
    };
    const ok = await persistSettings(nextCfg, `Đã xóa thiết lập HĐĐT MST ${item.tax_code}.`);
    if (ok) setEinvoiceCfg(nextCfg);
  }

  async function saveUser() {
    try {
      if (userModal === 'new') {
        await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(uForm) });
      } else if (userModal) {
        await apiFetch(`/api/users/${userModal.id}`, { method: 'PUT', body: JSON.stringify(uForm) });
      }
      setUserModal(null);
      setMsg('Đã lưu thông tin nhân viên.');
      void loadUsers();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu nhân viên.');
    }
  }

  return (
    <div className="space-y-3">
      {/* 6 Classic Suno Tabs */}
      <div className="suno-tabs">
        {[
          { id: 'users' as const, label: 'Nhân viên' },
          { id: 'store' as const, label: 'Thông tin cửa hàng' },
          { id: 'sales' as const, label: 'Thiết lập bán hàng' },
          { id: 'einvoice' as const, label: 'Hóa đơn điện tử' },
          { id: 'print' as const, label: 'Quản lý mẫu in' },
          { id: 'logs' as const, label: 'Lịch sử thao tác' },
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
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer font-bold">×</button>
        </div>
      )}

      {/* TAB 1: NHÂN VIÊN & MA TRẬN PHÂN QUYỀN */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="suno-widget">
            <div className="suno-widget-header suno-widget-header-flat">
              <span className="text-[14.5px] font-semibold text-[#555]">Danh sách nhân viên</span>
              <button
                type="button"
                onClick={() => {
                  setUserModal('new');
                  setUForm({ username: '', full_name: '', phone: '', role: 'cashier', password: '', is_active: 1 });
                }}
                className="suno-btn suno-btn-primary suno-btn-sm"
              >
                <Plus className="w-3.5 h-3.5" /> Tạo mới Nhân viên
              </button>
            </div>
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Tên đăng nhập</th>
                  <th>Nhân viên</th>
                  <th>Thuộc nhóm</th>
                  <th>Điện thoại</th>
                  <th>Trạng thái</th>
                  <th className="w-24 text-center">Sửa / MK</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-semibold text-[#428bca]">{u.username}</td>
                    <td>{u.full_name}</td>
                    <td><span className="suno-badge suno-badge-blue">{ROLE_LABELS[u.role]}</span></td>
                    <td>{u.phone || '—'}</td>
                    <td>
                      <span className={`suno-badge ${u.is_active === 1 ? 'suno-badge-green' : 'suno-badge-gray'}`}>
                        {u.is_active === 1 ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setUserModal(u);
                          setUForm({ username: u.username, full_name: u.full_name, phone: u.phone, role: u.role, password: '', is_active: u.is_active });
                        }}
                        className="text-[#428bca] cursor-pointer inline-flex gap-2"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="suno-widget">
            <div className="suno-widget-header suno-widget-header-flat text-[14.5px] font-semibold text-[#555]">
              Chức năng cho nhóm người dùng
            </div>
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Chức năng</th>
                  <th className="text-center w-36">Chủ cửa hàng</th>
                  <th className="text-center w-36">Quản lý kho</th>
                  <th className="text-center w-36">Thu ngân</th>
                </tr>
              </thead>
              <tbody>
                {PERMISSION_MATRIX.map((row) => (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td className="text-center">{row.admin && <Check className="w-4 h-4 text-[#5cb85c] inline" />}</td>
                    <td className="text-center">{row.warehouse && <Check className="w-4 h-4 text-[#5cb85c] inline" />}</td>
                    <td className="text-center">{row.cashier && <Check className="w-4 h-4 text-[#5cb85c] inline" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: THÔNG TIN CỬA HÀNG & VIETQR */}
      {tab === 'store' && (
        <div className="space-y-4">
          <div className="suno-widget p-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
              <div><label className="block font-semibold mb-1">Tên cửa hàng *</label><input value={form.store_name} onChange={(e) => setForm({ ...form, store_name: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Mã cửa hàng</label><input value={form.store_code} onChange={(e) => setForm({ ...form, store_code: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Tên người đại diện</label><input value={form.representative} onChange={(e) => setForm({ ...form, representative: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Số điện thoại / Hotline</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Website</label><input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Ngành kinh doanh</label><input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Địa chỉ</label><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="suno-input w-full" /></div>
              <div><label className="block font-semibold mb-1">Mã số thuế</label><input value={form.tax_code} onChange={(e) => setForm({ ...form, tax_code: e.target.value })} className="suno-input w-full" /></div>
              <div>
                <label className="block font-semibold mb-1">Loại hình kinh doanh</label>
                <select value={form.business_type} onChange={(e) => setForm({ ...form, business_type: e.target.value as 'hkd' | 'company' })} className="suno-select w-full">
                  <option value="hkd">Hộ kinh doanh (Sổ TT88)</option>
                  <option value="company">Công ty / Doanh nghiệp</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Giá bán đã gồm VAT?</label>
                <select value={form.vat_included_in_price} onChange={(e) => setForm({ ...form, vat_included_in_price: Number(e.target.value) })} className="suno-select w-full">
                  <option value={1}>Đã bao gồm VAT</option>
                  <option value={0}>Chưa bao gồm VAT</option>
                </select>
              </div>

              {/* VietQR Bank Config */}
              <div className="md:col-span-2 pt-3 border-t border-[#eee]">
                <div className="font-bold text-[#0b87c9] mb-2">Cấu hình chuyển khoản VietQR (hiện tự động trên POS & Hóa đơn)</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div><label className="block font-semibold mb-1">Mã ngân hàng (VD: VCB, MB, TCB)</label><input value={form.bank_code} onChange={(e) => setForm({ ...form, bank_code: e.target.value.toUpperCase() })} className="suno-input w-full" /></div>
                  <div><label className="block font-semibold mb-1">Số tài khoản</label><input value={form.bank_account} onChange={(e) => setForm({ ...form, bank_account: e.target.value })} className="suno-input w-full" /></div>
                  <div><label className="block font-semibold mb-1">Chủ tài khoản</label><input value={form.bank_owner} onChange={(e) => setForm({ ...form, bank_owner: e.target.value.toUpperCase() })} className="suno-input w-full" /></div>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <button type="button" onClick={() => void saveAllSettings()} className="suno-btn suno-btn-primary">
                <Save className="w-3.5 h-3.5" /> Cập nhật
              </button>
            </div>
          </div>

          <div className="suno-widget">
            <div className="suno-widget-header suno-widget-header-flat text-[14px] font-semibold text-[#555]">
              Danh sách chi nhánh
            </div>
            <table className="suno-table">
              <thead><tr><th>Mã chi nhánh</th><th>Tên chi nhánh</th><th>Điện thoại</th><th>Địa chỉ</th></tr></thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{form.store_code}</td>
                  <td>{form.store_name}</td>
                  <td>{form.phone || '—'}</td>
                  <td>{form.address || '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: THIẾT LẬP BÁN HÀNG (14 SUNO SETTINGS) */}
      {tab === 'sales' && (
        <div className="suno-widget p-4 space-y-3 max-w-3xl text-[13px]">
          {[
            { label: 'Cho phép trả hàng', key: 'allow_return' as const },
            { label: 'Cho phép sửa giá bán trên POS', key: 'allow_edit_price' as const },
            { label: 'Cho phép khách hàng nợ', key: 'allow_debt' as const },
            { label: 'Cho phép nhập số lượng thập phân', key: 'allow_decimal_qty' as const },
            { label: 'Áp dụng chính sách giá theo loại KH', key: 'use_customer_pricing' as const },
            { label: 'Chạy POS offline khi mất kết nối', key: 'offline_pos' as const },
            { label: 'Áp dụng chương trình khuyến mãi', key: 'apply_promotions' as const },
            { label: 'Hiển thị tổng tồn kho', key: 'show_total_stock' as const },
            { label: 'In thành phần hàng định lượng', key: 'print_recipe_components' as const },
          ].map((item) => (
            <div key={item.key} className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
              <span>{item.label}</span>
              <div className="flex gap-4">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" checked={salesCfg[item.key]} onChange={() => setSalesCfg({ ...salesCfg, [item.key]: true })} /> Có
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" checked={!salesCfg[item.key]} onChange={() => setSalesCfg({ ...salesCfg, [item.key]: false })} /> Không
                </label>
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
            <span>Thời hạn đổi trả hàng (ngày)</span>
            <input type="number" value={salesCfg.return_days} onChange={(e) => setSalesCfg({ ...salesCfg, return_days: Number(e.target.value) || 0 })} className="suno-input suno-input-sm w-24 text-right" />
          </div>
          <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
            <span>Thời hạn hàng tồn kho lâu (ngày)</span>
            <input type="number" value={salesCfg.slow_moving_days} onChange={(e) => setSalesCfg({ ...salesCfg, slow_moving_days: Number(e.target.value) || 0 })} className="suno-input suno-input-sm w-24 text-right" />
          </div>
          <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
            <span>Phương pháp tính giá vốn</span>
            <select value={salesCfg.cost_method} onChange={(e) => setSalesCfg({ ...salesCfg, cost_method: e.target.value as 'weighted_avg' | 'last_cost' })} className="suno-select suno-select-sm">
              <option value="weighted_avg">Bình quân gia quyền</option>
              <option value="last_cost">Giá nhập cuối</option>
            </select>
          </div>
          <div className="pt-2">
            <button type="button" onClick={() => void saveAllSettings()} className="suno-btn suno-btn-primary">
              <Save className="w-3.5 h-3.5" /> Lưu
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: HÓA ĐƠN ĐIỆN TỬ (Suno.vn style) */}
      {tab === 'einvoice' && (() => {
        const providerLabel = getEinvoiceProviderLabel(einvoiceCfg.provider);
        const visibleSetups = einvoiceCfg.setups.filter((s) => s.provider === einvoiceCfg.provider);
        const currentStoreCode = form.store_code || store?.store_code || 'CN01';
        const currentStoreName = form.store_name || store?.store_name || 'Cửa hàng chính';
        return (
          <div className="space-y-3">
            <div className="suno-widget overflow-hidden border-[#307ecc]">
              {/* Blue Header Bar */}
              <div className="bg-[#307ecc] text-white flex items-center justify-between px-3.5 py-2">
                <div className="flex items-center gap-2 text-[14.5px] font-medium">
                  <Bookmark className="w-4 h-4 fill-white" />
                  <span>Tích hợp hóa đơn điện tử</span>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideModalOpen(true)}
                  className="border-l border-white/25 pl-3 text-[13px] text-white/95 hover:text-white hover:underline cursor-pointer"
                >
                  Xem hướng dẫn
                </button>
              </div>

              {/* Main Body */}
              <div className="p-5 bg-white text-[13px]">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-y-4 gap-x-4 items-start">
                  {/* Bật / Tắt */}
                  <div className="md:col-span-3 pt-0.5 text-[#393939]">Bật / Tắt</div>
                  <div className="md:col-span-9 flex items-center gap-6">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="einvoice_enabled"
                        checked={einvoiceCfg.enabled}
                        onChange={() => setEinvoiceCfg((prev) => ({ ...prev, enabled: true }))}
                        className="accent-[#0b87c9]"
                      />
                      <span>Bật</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="einvoice_enabled"
                        checked={!einvoiceCfg.enabled}
                        onChange={() => setEinvoiceCfg((prev) => ({ ...prev, enabled: false }))}
                        className="accent-[#0b87c9]"
                      />
                      <span>Tắt</span>
                    </label>
                  </div>

                  {/* Nhà cung cấp */}
                  <div className="md:col-span-3 pt-0.5 text-[#393939]">Nhà cung cấp hóa đơn điện tử</div>
                  <div className="md:col-span-9 flex flex-wrap items-center gap-6">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="einvoice_provider"
                        checked={einvoiceCfg.provider === 'viettel'}
                        onChange={() => {
                          setEinvoiceCfg((prev) => ({ ...prev, provider: 'viettel' }));
                          setForm((prev) => ({ ...prev, einvoice_provider: 'viettel' }));
                        }}
                        className="accent-[#0b87c9]"
                      />
                      <span>Viettel S-Invoice</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="einvoice_provider"
                        checked={einvoiceCfg.provider === 'misa'}
                        onChange={() => {
                          setEinvoiceCfg((prev) => ({ ...prev, provider: 'misa' }));
                          setForm((prev) => ({ ...prev, einvoice_provider: 'misa' }));
                        }}
                        className="accent-[#0b87c9]"
                      />
                      <span>Misa MeInvoice</span>
                    </label>
                  </div>

                  {/* Options & Store Tax Code Setup Box */}
                  <div
                    className={`md:col-start-4 md:col-span-9 space-y-4 transition-opacity ${
                      einvoiceCfg.enabled ? 'opacity-100' : 'opacity-65'
                    }`}
                  >
                    <label className="inline-flex items-center gap-2 cursor-pointer text-[#393939]">
                      <input
                        type="checkbox"
                        checked={einvoiceCfg.issue_on_pos}
                        onChange={(e) =>
                          setEinvoiceCfg((prev) => ({ ...prev, issue_on_pos: e.target.checked }))
                        }
                        className="accent-[#0b87c9] w-3.5 h-3.5"
                      />
                      <span>Phát hành hóa đơn điện tử trên màn hình POS?</span>
                    </label>

                    <div>
                      <label className="block text-[#393939] mb-1">VAT</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={einvoiceCfg.vat_rate}
                        onChange={(e) =>
                          setEinvoiceCfg((prev) => ({
                            ...prev,
                            vat_rate: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="suno-input w-full text-right"
                      />
                      <div className="text-[11.5px] text-[#777] mt-1">
                        Ghi chú: VAT hiện hành áp dụng cho các khoản (Phí vận chuyển, phụ phí,..) khi xuất hóa đơn
                      </div>
                    </div>

                    {/* Thiết lập mã số thuế theo từng cửa hàng */}
                    <div className="border border-[#dddddd] rounded-[4px] p-4 bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="font-bold text-[14px] text-[#333]">
                          Thiết lập mã số thuế theo từng cửa hàng của bạn
                        </div>
                        <button
                          type="button"
                          onClick={openAddEinvoiceSetup}
                          className="suno-btn suno-btn-primary"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Thêm thiết lập
                        </button>
                      </div>

                      {visibleSetups.length === 0 ? (
                        <div className="border border-dashed border-[#cccccc] bg-[#fafafa] rounded-[4px] py-5 px-4 text-center text-[#888] text-[12.5px]">
                          Chưa có thiết lập {providerLabel} nào. Nhấn <strong>Thêm thiết lập</strong> để khai báo mã số thuế, mẫu hóa đơn và ký hiệu.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {visibleSetups.map((item) => (
                            <div
                              key={item.id}
                              className="bg-[#f4f4f4] border border-[#dcdcdc] rounded-[4px] px-4 py-3 flex items-center justify-between gap-4"
                            >
                              <div className="flex items-center gap-4 min-w-0">
                                <KeyRound className="w-5 h-5 text-[#428bca] shrink-0" />
                                <div className="text-[12.5px] leading-relaxed min-w-0">
                                  <div className="font-bold text-[13.5px] text-[#333] break-all">
                                    {item.tax_code}
                                  </div>
                                  <div className="text-[#444] break-words">
                                    Tên mẫu hóa đơn: {item.template_name}
                                  </div>
                                  <div className="text-[#444]">Ký hiệu: {item.symbol}</div>
                                  <div className="text-[#555]">{item.store_name || currentStoreName}</div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <button
                                  type="button"
                                  title="Chỉnh sửa thiết lập"
                                  onClick={() => openEditEinvoiceSetup(item)}
                                  className="text-[#428bca] hover:text-[#23527c] cursor-pointer p-1"
                                >
                                  <SquarePen className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title="Xóa thiết lập"
                                  onClick={() => void handleDeleteEinvoiceSetup(item)}
                                  className="text-[#d15b47] hover:text-[#a94442] cursor-pointer p-1"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom-right Save button matching Suno */}
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => void persistSettings(einvoiceCfg)}
                className="suno-btn suno-btn-primary"
              >
                <Save className="w-3.5 h-3.5" /> Lưu
              </button>
            </div>

            {/* Setup Modal matching Screenshot 1 */}
            {einvoiceModalOpen && (
              <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
                <div className="bg-white rounded-[4px] shadow-2xl w-full max-w-[780px] max-h-[94vh] flex flex-col border border-[#b5b5b5]">
                  {/* Clean white modal header */}
                  <div className="px-5 py-3.5 border-b border-[#e5e5e5] flex items-center justify-between shrink-0">
                    <h3 className="text-[20px] font-bold text-[#666] m-0">
                      Hóa đơn điện tử {providerLabel}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEinvoiceModalOpen(false)}
                      className="text-[#999] hover:text-[#333] cursor-pointer p-1"
                      aria-label="Đóng"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Modal Body */}
                  <div className="px-5 py-4 overflow-y-auto flex-1 space-y-3.5 text-[13px] text-[#393939]">
                    {setupError && (
                      <div className="p-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12.5px] rounded-[3px]">
                        {setupError}
                      </div>
                    )}

                    <div>
                      <label className="block mb-1">Mã số thuế</label>
                      <input
                        type="text"
                        value={setupForm.tax_code}
                        onChange={(e) => setSetupForm((prev) => ({ ...prev, tax_code: e.target.value }))}
                        placeholder="VD: 031187006381"
                        className="suno-input w-full"
                      />
                    </div>

                    <div>
                      <label className="block mb-1">Tài khoản đăng nhập</label>
                      <input
                        type="text"
                        value={setupForm.username}
                        onChange={(e) => setSetupForm((prev) => ({ ...prev, username: e.target.value }))}
                        placeholder="Email hoặc tên đăng nhập"
                        className="suno-input w-full"
                      />
                    </div>

                    <div>
                      <label className="block mb-1">Mật khẩu</label>
                      <input
                        type="password"
                        value={setupForm.password}
                        onChange={(e) => setSetupForm((prev) => ({ ...prev, password: e.target.value }))}
                        placeholder={
                          editingSetupId && setupForm.has_password
                            ? 'Để trống nếu giữ nguyên mật khẩu đã lưu'
                            : 'Nhập mật khẩu'
                        }
                        autoComplete="new-password"
                        className="suno-input w-full"
                      />
                      <div className="text-[11.5px] text-[#777] mt-1">
                        Lưu ý: Để bảo mật tài khoản của bạn, mật khẩu sẽ được yêu cầu nhập khi lưu thiết lập.
                      </div>
                    </div>

                    <div>
                      <label className="block mb-1">Mẫu hóa đơn</label>
                      <input
                        type="text"
                        value={setupForm.template_name}
                        onChange={(e) => setSetupForm((prev) => ({ ...prev, template_name: e.target.value }))}
                        placeholder="Hóa đơn bán hàng khởi tạo từ máy tính tiền"
                        className="suno-input w-full"
                      />
                      <div className="text-[11.5px] text-[#777] mt-1">
                        Vào quản lý mẫu hóa đơn của {providerLabel} để khai báo. (
                        <button
                          type="button"
                          onClick={() => setGuideModalOpen(true)}
                          className="text-[#428bca] hover:underline cursor-pointer bg-transparent border-0 p-0"
                        >
                          Xem tại đây
                        </button>
                        )
                      </div>
                    </div>

                    <div>
                      <label className="block mb-1">Ký hiệu</label>
                      <input
                        type="text"
                        value={setupForm.symbol}
                        onChange={(e) => setSetupForm((prev) => ({ ...prev, symbol: e.target.value.toUpperCase() }))}
                        placeholder="VD: 2C26MYY"
                        className="suno-input w-full"
                      />
                      <div className="text-[11.5px] text-[#777] mt-1">
                        Vào quản lý mẫu hóa đơn của {providerLabel} để khai báo. (
                        <button
                          type="button"
                          onClick={() => setGuideModalOpen(true)}
                          className="text-[#428bca] hover:underline cursor-pointer bg-transparent border-0 p-0"
                        >
                          Xem tại đây
                        </button>
                        )
                      </div>
                    </div>

                    <div>
                      <label className="block mb-1">Loại hóa đơn</label>
                      <select
                        value={setupForm.invoice_type}
                        onChange={(e) =>
                          setSetupForm((prev) => ({
                            ...prev,
                            invoice_type: e.target.value as EinvoiceInvoiceType,
                          }))
                        }
                        className="suno-select w-full"
                      >
                        <option value="pos">Khởi tạo từ máy tính tiền</option>
                        <option value="normal">Hóa đơn thông thường</option>
                      </select>
                    </div>

                    <div>
                      <div className="mb-1.5">Giá bán được xuất hóa đơn theo:</div>
                      <div className="flex flex-wrap items-center gap-6">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="einvoice_price_mode"
                            checked={setupForm.price_mode === 'before_discount'}
                            onChange={() =>
                              setSetupForm((prev) => ({ ...prev, price_mode: 'before_discount' }))
                            }
                            className="accent-[#0b87c9]"
                          />
                          <span>Trước giảm giá</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="einvoice_price_mode"
                            checked={setupForm.price_mode === 'after_discount'}
                            onChange={() =>
                              setSetupForm((prev) => ({ ...prev, price_mode: 'after_discount' }))
                            }
                            className="accent-[#0b87c9]"
                          />
                          <span>Sau giảm giá</span>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block mb-1">Đơn vị tiền tệ</label>
                        <input
                          type="text"
                          value={setupForm.currency}
                          onChange={(e) =>
                            setSetupForm((prev) => ({ ...prev, currency: e.target.value.toUpperCase() }))
                          }
                          placeholder="VND"
                          className="suno-input w-full"
                        />
                      </div>
                      <div>
                        <label className="block mb-1">Số chữ số thập phân của số lượng</label>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={setupForm.qty_decimals}
                          onChange={(e) =>
                            setSetupForm((prev) => ({
                              ...prev,
                              qty_decimals: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                            }))
                          }
                          className="suno-input w-full text-right"
                        />
                      </div>
                      <div>
                        <label className="block mb-1">Số chữ số thập phân của giá bán</label>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={setupForm.price_decimals}
                          onChange={(e) =>
                            setSetupForm((prev) => ({
                              ...prev,
                              price_decimals: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                            }))
                          }
                          className="suno-input w-full text-right"
                        />
                      </div>
                      <div>
                        <label className="block mb-1">Số chữ số thập phân của thành tiền</label>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={setupForm.amount_decimals}
                          onChange={(e) =>
                            setSetupForm((prev) => ({
                              ...prev,
                              amount_decimals: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                            }))
                          }
                          className="suno-input w-full text-right"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block mb-1">Cửa hàng</label>
                      <select
                        value={setupForm.store_code || currentStoreCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          setSetupForm((prev) => ({
                            ...prev,
                            store_code: code,
                            store_name: currentStoreName,
                          }));
                        }}
                        className="suno-select w-full"
                      >
                        <option value={currentStoreCode}>{currentStoreName}</option>
                      </select>
                    </div>
                  </div>

                  {/* Modal Footer */}
                  <div className="px-5 py-3 bg-[#f5f5f5] border-t border-[#e5e5e5] flex items-center justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={savingEinvoice}
                      onClick={() => void handleSaveEinvoiceSetup()}
                      className="suno-btn suno-btn-primary"
                    >
                      {savingEinvoice ? 'Đang lưu...' : 'Lưu'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEinvoiceModalOpen(false)}
                      className="suno-btn suno-btn-default"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Guide Modal */}
            {guideModalOpen && (
              <SunoModal
                title={`Hướng dẫn khai báo ${providerLabel}`}
                onClose={() => setGuideModalOpen(false)}
                maxWidth="max-w-xl"
                footer={
                  <button
                    type="button"
                    onClick={() => setGuideModalOpen(false)}
                    className="suno-btn suno-btn-default"
                  >
                    Đóng
                  </button>
                }
              >
                <div className="space-y-3 text-[13px] leading-relaxed">
                  {einvoiceCfg.provider === 'misa' ? (
                    <>
                      <p>
                        <strong>Bước 1:</strong> Đăng nhập cổng quản trị MISA MeInvoice tại{' '}
                        <a
                          href="https://app.meinvoice.vn"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#428bca] underline"
                        >
                          https://app.meinvoice.vn
                        </a>
                        .
                      </p>
                      <p>
                        <strong>Bước 2:</strong> Vào mục <strong>Hệ thống → Mẫu hóa đơn</strong> để kiểm tra hoặc tạo mẫu hóa đơn bán hàng khởi tạo từ máy tính tiền.
                      </p>
                      <p>
                        <strong>Bước 3:</strong> Sao chép chính xác <strong>Tên mẫu hóa đơn</strong> (VD: <em>Hóa đơn bán hàng khởi tạo từ máy tính tiền</em>) và <strong>Ký hiệu</strong> (VD: <code>2C26MYY</code> — ký tự <code>M</code> là máy tính tiền).
                      </p>
                      <p>
                        <strong>Bước 4:</strong> Nhập Mã số thuế, Tài khoản, Mật khẩu đăng nhập MISA MeInvoice và chọn <strong>Loại hóa đơn: Khởi tạo từ máy tính tiền</strong> rồi nhấn <strong>Lưu</strong>.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        <strong>Bước 1:</strong> Đăng nhập hệ thống Viettel S-Invoice tại{' '}
                        <a
                          href="https://vinvoice.viettel.vn"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#428bca] underline"
                        >
                          https://vinvoice.viettel.vn
                        </a>
                        .
                      </p>
                      <p>
                        <strong>Bước 2:</strong> Vào mục <strong>Quản lý hóa đơn → Quản lý dải hóa đơn / Mẫu hóa đơn</strong> đã đăng ký với Cơ quan thuế.
                      </p>
                      <p>
                        <strong>Bước 3:</strong> Sao chép chính xác <strong>Tên mẫu hóa đơn</strong> và <strong>Ký hiệu</strong> (VD: <code>1C26MYY</code> hoặc <code>2C26MYY</code>).
                      </p>
                      <p>
                        <strong>Bước 4:</strong> Nhập Mã số thuế, Tài khoản, Mật khẩu Viettel S-Invoice và nhấn <strong>Lưu</strong>.
                      </p>
                    </>
                  )}
                  <div className="p-2.5 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] rounded-[3px] text-[12px]">
                    <strong>Lưu ý bảo mật:</strong> Mật khẩu được lưu an toàn phía máy chủ và không bao giờ trả ngược lại trình duyệt. Khi chỉnh sửa thiết lập khác, mật khẩu đã lưu vẫn được giữ nguyên nếu bạn để trống ô mật khẩu.
                  </div>
                </div>
              </SunoModal>
            )}
          </div>
        );
      })()}

      {/* TAB 5: QUẢN LÝ MẪU IN */}
      {tab === 'print' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 suno-widget p-4 space-y-3 text-[13px]">
            <div className="flex flex-wrap gap-2 items-center">
              <select value={selectedTpl} onChange={(e) => setSelectedTpl(e.target.value)} className="suno-select flex-1">
                {PRINT_TEMPLATES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <select value={form.paper_size} onChange={(e) => setForm({ ...form, paper_size: e.target.value as 'K80' | 'K58' })} className="suno-select">
                <option value="K80">Khổ giấy K80 (80mm)</option>
                <option value="K58">Khổ giấy K58 (58mm)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Tiêu đề hóa đơn</label>
              <input value={form.receipt_header} onChange={(e) => setForm({ ...form, receipt_header: e.target.value })} className="suno-input w-full" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Chân trang / Lời cảm ơn</label>
              <textarea rows={3} value={form.receipt_footer} onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })} className="w-full border border-[#d5d5d5] rounded-[3px] p-2" />
            </div>
            <div className="text-[12px] text-[#707070]">
              Biến tự động: <code>{'{Ten_Cua_Hang}'}</code>, <code>{'{Ma_Don_Hang}'}</code>, <code>{'{Ten_Hang_Hoa}'}</code>, <code>{'{Tong_Thanh_Toan}'}</code>
            </div>
            <button type="button" onClick={() => void saveAllSettings()} className="suno-btn suno-btn-primary">
              <Save className="w-3.5 h-3.5" /> Lưu mẫu in
            </button>
          </div>
          <div className="lg:col-span-5">
            <div className="text-[13px] font-bold text-[#555] mb-2">Xem trước ({form.paper_size}):</div>
            <div className="receipt-paper p-4 border border-[#ccc] text-[12px] text-black max-w-[300px]">
              <div className="text-center font-bold text-[14px]">{form.store_name}</div>
              <div className="text-center text-[11px]">{form.address}</div>
              <div className="text-center text-[11px]">ĐT: {form.phone}</div>
              <hr className="my-2 border-dashed border-black" />
              <div className="text-center font-bold">{form.receipt_header}</div>
              <div className="text-[11px] mt-1">Số phiếu: HD20261225-0001</div>
              <hr className="my-2 border-dashed border-black" />
              <div className="flex justify-between"><span>Sản phẩm mẫu x2</span><span>50,000</span></div>
              <hr className="my-2 border-dashed border-black" />
              <div className="flex justify-between font-bold"><span>TỔNG CỘNG:</span><span>50,000</span></div>
              <div className="text-center text-[11px] mt-3">{form.receipt_footer}</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: LỊCH SỬ THAO TÁC */}
      {tab === 'logs' && (
        <div className="space-y-2.5">
          <div className="flex gap-1.5">
            <input
              value={logQ}
              onChange={(e) => setLogQ(e.target.value)}
              placeholder="Tìm theo chức năng hoặc mô tả..."
              className="suno-input min-w-[260px]"
            />
            <button type="button" onClick={() => void loadLogs()} className="suno-btn suno-btn-primary">
              <Search className="w-3.5 h-3.5" /> Tìm kiếm
            </button>
          </div>
          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th>Người thực hiện</th>
                  <th>Chức năng</th>
                  <th>Thao tác</th>
                  <th>Thời gian</th>
                  <th>Mô tả</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="font-semibold">{l.user_name}</td>
                    <td>{l.module}</td>
                    <td><span className="suno-badge suno-badge-blue">{l.action}</span></td>
                    <td className="whitespace-nowrap">{formatVnDate(l.created_at, true)}</td>
                    <td>{l.description}</td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr><td colSpan={5} className="text-center py-8 text-[#999]">Chưa có lịch sử thao tác nào.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* User Modal */}
      {userModal && (
        <SunoModal
          title={userModal === 'new' ? 'Tạo mới nhân viên' : 'Cập nhật nhân viên'}
          onClose={() => setUserModal(null)}
          maxWidth="max-w-md"
          footer={
            <>
              <button type="button" onClick={() => setUserModal(null)} className="suno-btn suno-btn-default">Đóng</button>
              <button type="button" onClick={() => void saveUser()} className="suno-btn suno-btn-primary">Lưu</button>
            </>
          }
        >
          <div className="space-y-3 text-[13px]">
            {userModal === 'new' && (
              <div><label className="block font-semibold mb-1">Tên đăng nhập *</label><input value={uForm.username} onChange={(e) => setUForm({ ...uForm, username: e.target.value })} className="suno-input w-full" /></div>
            )}
            <div><label className="block font-semibold mb-1">Họ tên *</label><input value={uForm.full_name} onChange={(e) => setUForm({ ...uForm, full_name: e.target.value })} className="suno-input w-full" /></div>
            <div><label className="block font-semibold mb-1">Điện thoại</label><input value={uForm.phone} onChange={(e) => setUForm({ ...uForm, phone: e.target.value })} className="suno-input w-full" /></div>
            <div>
              <label className="block font-semibold mb-1">Nhóm quyền</label>
              <select value={uForm.role} onChange={(e) => setUForm({ ...uForm, role: e.target.value as UserRole })} className="suno-select w-full">
                <option value="admin">Chủ cửa hàng</option>
                <option value="warehouse">Quản lý kho</option>
                <option value="cashier">Thu ngân</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{userModal === 'new' ? 'Mật khẩu *' : 'Đổi mật khẩu (bỏ trống nếu giữ nguyên)'}</label>
              <input type="password" value={uForm.password} onChange={(e) => setUForm({ ...uForm, password: e.target.value })} className="suno-input w-full" />
            </div>
            {userModal !== 'new' && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={uForm.is_active === 1} onChange={(e) => setUForm({ ...uForm, is_active: e.target.checked ? 1 : 0 })} />
                Tài khoản đang hoạt động
              </label>
            )}
          </div>
        </SunoModal>
      )}
    </div>
  );
}
