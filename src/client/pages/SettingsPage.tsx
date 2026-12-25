import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Save, Plus, KeyRound, Edit, Search, Check } from 'lucide-react';
import {
  ROLE_LABELS,
  type AuditLog,
  type AuthUser,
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
    einvoice_provider: store?.einvoice_provider ?? 'sandbox',
  });

  const [salesCfg, setSalesCfg] = useState<SalesConfig>(() => {
    try {
      return { ...DEFAULT_SALES_CONFIG, ...(store?.sales_config_json ? JSON.parse(store.sales_config_json) : {}) };
    } catch {
      return DEFAULT_SALES_CONFIG;
    }
  });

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

  async function saveAllSettings() {
    try {
      const r = await apiFetch<{ store: StoreSettings; message: string }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          points_earn_rate: store?.points_earn_rate ?? 10000,
          points_redeem_value: store?.points_redeem_value ?? 1000,
          sales_config_json: JSON.stringify(salesCfg),
        }),
      });
      await refresh();
      setMsg(r.message);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi lưu cấu hình.');
    }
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

      {/* TAB 4: HÓA ĐƠN ĐIỆN TỬ */}
      {tab === 'einvoice' && (
        <div className="suno-widget p-4 space-y-3 max-w-2xl text-[13px]">
          <div className="font-bold text-[#0b87c9]">Tích hợp hóa đơn điện tử (HĐĐT)</div>
          <div>
            <label className="block font-semibold mb-1">Nhà cung cấp HĐĐT</label>
            <select value={form.einvoice_provider} onChange={(e) => setForm({ ...form, einvoice_provider: e.target.value })} className="suno-select w-full">
              <option value="sandbox">Sandbox (Thử nghiệm nội bộ)</option>
              <option value="viettel">Viettel S-Invoice</option>
              <option value="misa">MISA MeInvoice</option>
              <option value="vnpt">VNPT Invoice</option>
              <option value="easyinvoice">EasyInvoice</option>
            </select>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(salesCfg.issue_einvoice_on_pos)}
              onChange={(e) => setSalesCfg({ ...salesCfg, issue_einvoice_on_pos: e.target.checked })}
            />
            Phát hành hóa đơn điện tử ngay trên màn hình POS?
          </label>
          <div>
            <label className="block font-semibold mb-1">Thuế suất VAT mặc định (%)</label>
            <input type="number" value={salesCfg.default_vat_rate ?? 8} onChange={(e) => setSalesCfg({ ...salesCfg, default_vat_rate: Number(e.target.value) || 0 })} className="suno-input w-28" />
          </div>
          <button type="button" onClick={() => void saveAllSettings()} className="suno-btn suno-btn-primary">
            <Save className="w-3.5 h-3.5" /> Lưu
          </button>
        </div>
      )}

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
            <div className="receipt-paper p-4 border border-[#ccc] text-[12px] max-w-[300px]">
              <div className="text-center font-bold text-[14px]">{form.store_name}</div>
              <div className="text-center text-[11px]">{form.address}</div>
              <div className="text-center text-[11px]">ĐT: {form.phone}</div>
              <hr className="my-2 border-dashed border-[#666]" />
              <div className="text-center font-bold">{form.receipt_header}</div>
              <div className="text-[11px] mt-1">Số phiếu: HD20261225-0001</div>
              <hr className="my-2 border-dashed border-[#666]" />
              <div className="flex justify-between"><span>Sản phẩm mẫu x2</span><span>50,000</span></div>
              <hr className="my-2 border-dashed border-[#666]" />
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
