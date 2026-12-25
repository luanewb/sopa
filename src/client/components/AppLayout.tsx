import { useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Monitor,
  Gauge,
  ShoppingCart,
  Barcode,
  Users,
  Truck,
  ClipboardList,
  Gift,
  BarChart2,
  FileText,
  DollarSign,
  Settings,
  Menu,
  X,
  ChevronDown,
  KeyRound,
  LogOut,
  HelpCircle,
} from 'lucide-react';
import { ROLE_LABELS, type UserRole } from '../../shared/types';
import { APP_NAME, APP_VERSION } from '../../shared/version';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { SunoLogo, SunoModal } from './SunoUI';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Gauge;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: Gauge, roles: ['admin', 'warehouse', 'cashier'] },
  { to: '/orders', label: 'Đơn hàng', icon: ShoppingCart, roles: ['admin', 'cashier'] },
  { to: '/products', label: 'Hàng hóa', icon: Barcode, roles: ['admin', 'warehouse'] },
  { to: '/customers', label: 'Khách hàng', icon: Users, roles: ['admin', 'cashier'] },
  { to: '/purchases', label: 'Nhập kho', icon: Truck, roles: ['admin', 'warehouse'] },
  { to: '/stock', label: 'Tồn kho', icon: ClipboardList, roles: ['admin', 'warehouse'] },
  { to: '/promotions', label: 'Khuyến mãi', icon: Gift, roles: ['admin'] },
  { to: '/revenue', label: 'Doanh số', icon: BarChart2, roles: ['admin'] },
  { to: '/payment', label: 'Thu chi', icon: FileText, roles: ['admin'] },
  { to: '/profit', label: 'Lợi nhuận', icon: DollarSign, roles: ['admin'] },
  { to: '/settings', label: 'Thiết lập', icon: Settings, roles: ['admin'] },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, store, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const canPos = user.role === 'admin' || user.role === 'cashier';

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    if (newPassword.length < 6) {
      setPwError('Mật khẩu mới tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setPwLoading(true);
    try {
      await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setPwSuccess('Đổi mật khẩu thành công!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        setPwModalOpen(false);
        setPwSuccess('');
      }, 900);
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : 'Đổi mật khẩu thất bại.');
    } finally {
      setPwLoading(false);
    }
  }

  const renderSidebar = () => (
    <div className="flex flex-col h-full bg-[#f2f2f2] border-r border-[#cccccc]">
      {/* Orange POS - Bán hàng CTA button */}
      <div className="px-3 py-2 bg-[#f2f2f2] border-b border-[#e5e5e5]">
        {canPos ? (
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              navigate('/pos');
            }}
            className="w-full h-[34px] rounded-[3px] bg-[#ffb752] hover:bg-[#e59729] text-white font-bold text-[13.5px] flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
          >
            <Monitor className="w-4 h-4" />
            <span>POS - Bán hàng</span>
          </button>
        ) : (
          <div className="h-[34px] flex items-center justify-center text-[12px] text-[#707070] font-semibold">
            QUẢN LÝ KHO
          </div>
        )}
      </div>

      {/* Exact 11 Suno menu items */}
      <nav className="flex-1 overflow-y-auto bg-[#f8f8f8]">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) => `suno-nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon className="w-[16px] h-[16px] shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom Suno-style info card */}
      <div className="p-2 bg-[#f2f2f2] border-t border-[#e0e0e0]">
        <div className="bg-[#2b7dbc] text-white rounded-[2px] px-2.5 py-2 text-center">
          <div className="text-[#ffb752] font-bold text-[12px]">{APP_NAME}</div>
          <div className="text-[11px] opacity-95">Phiên bản v{APP_VERSION} • Online</div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-white">
      {/* Top Navbar — exact Suno 45px #0b87c9 */}
      <header className="h-[45px] bg-[#0b87c9] text-white px-3 flex items-center justify-between gap-2 sticky top-0 z-40 shrink-0 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden p-1 text-white/90 hover:text-white cursor-pointer"
            aria-label="Mở menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center cursor-pointer bg-transparent border-0 p-0"
          >
            <SunoLogo />
          </button>
        </div>

        {/* Center utility links matching Suno */}
        <div className="hidden md:flex items-center gap-2.5 text-[12.5px] text-white/95">
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="hover:underline cursor-pointer bg-transparent border-0 text-white"
          >
            Hỗ trợ
          </button>
          <span className="opacity-50">|</span>
          <span>Phiên bản v{APP_VERSION}</span>
          <span className="opacity-50">|</span>
          <span>
            Hotline:{' '}
            <strong className="text-[#ffb752] font-bold">
              {store?.phone || '0901.899.221'}
            </strong>
          </span>
        </div>

        {/* Right store selector + user dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-[12.5px]">
            <span className="text-white/90">Cửa hàng</span>
            <select
              value={store?.store_code || 'CN01'}
              onChange={() => {}}
              aria-label="Cửa hàng"
              className="h-[28px] px-2 rounded-[2px] bg-white text-[#393939] text-[12px] font-medium border-0 outline-none max-w-[165px]"
            >
              <option value={store?.store_code || 'CN01'}>
                {store?.store_name ?? 'Siêu thị Mini SOPA'}
              </option>
            </select>
          </div>

          <div className="relative border-l border-white/25 pl-2">
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              className="flex items-center gap-1 text-[12px] leading-tight text-white hover:opacity-95 cursor-pointer bg-transparent border-0 text-left"
            >
              <span>
                <span className="block opacity-90 text-[11px]">Xin chào,</span>
                <span className="font-semibold flex items-center gap-0.5">
                  <span className="max-w-[110px] truncate">{user.full_name}</span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                </span>
              </span>
            </button>

            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                <div className="absolute right-0 mt-2 w-48 bg-white text-[#393939] border border-[#ccc] rounded-[2px] shadow-lg py-1 z-50">
                  <div className="px-3 py-1.5 border-b border-[#eee] text-[11.5px] text-[#707070]">
                    Vai trò: <strong className="text-[#2b7dbc]">{ROLE_LABELS[user.role]}</strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPwError('');
                      setPwSuccess('');
                      setPwModalOpen(true);
                    }}
                    className="w-full text-left px-3 py-2 text-[13px] hover:bg-[#428bca] hover:text-white flex items-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Tài khoản / Đổi mật khẩu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      handleLogout();
                    }}
                    className="w-full text-left px-3 py-2 text-[13px] hover:bg-[#d15b47] hover:text-white flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Thoát
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Body shell: 190px sidebar + main content */}
      <div className="flex-1 flex min-h-0">
        <aside className="hidden lg:block w-[190px] shrink-0 sticky top-[45px] h-[calc(100vh-45px)]">
          {renderSidebar()}
        </aside>

        {/* Mobile Drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-black/45" onClick={() => setSidebarOpen(false)} />
            <aside className="relative w-[210px] h-full z-10 shadow-xl flex flex-col">
              <div className="h-[45px] bg-[#0b87c9] px-3 flex items-center justify-between text-white shrink-0">
                <SunoLogo compact />
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{renderSidebar()}</div>
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0 bg-white px-4 py-3 overflow-x-hidden">{children}</main>
      </div>

      {/* Help / Shortcuts Modal */}
      {helpOpen && (
        <SunoModal
          title="Hướng dẫn & Phím tắt nhanh SOPA POS"
          onClose={() => setHelpOpen(false)}
          footer={
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="suno-btn suno-btn-primary"
            >
              Đóng
            </button>
          }
        >
          <div className="space-y-3 text-[13px]">
            <div className="flex items-start gap-2 text-[#2b7dbc] font-semibold">
              <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>Phím tắt màn hình POS - Bán hàng:</span>
            </div>
            <table className="suno-table">
              <tbody>
                <tr>
                  <td className="font-bold w-28">F2</td>
                  <td>Tìm kiếm / quét mã vạch sản phẩm (hỗ trợ gợi ý 6 số cuối)</td>
                </tr>
                <tr>
                  <td className="font-bold">F4</td>
                  <td>Chọn / thêm nhanh khách hàng</td>
                </tr>
                <tr>
                  <td className="font-bold">F7</td>
                  <td>Áp dụng giảm giá / khuyến mãi / đổi điểm tích lũy</td>
                </tr>
                <tr>
                  <td className="font-bold">F8</td>
                  <td>Nhập tiền khách đưa / chia thanh toán Tiền mặt - Thẻ - CK (VietQR)</td>
                </tr>
                <tr>
                  <td className="font-bold">F9</td>
                  <td>Lưu hóa đơn bán hàng</td>
                </tr>
                <tr>
                  <td className="font-bold">F10</td>
                  <td>Lưu và in hóa đơn (K80 / K58)</td>
                </tr>
                <tr>
                  <td className="font-bold">Ctrl + F9</td>
                  <td>Tạo đơn đặt hàng online / lưu tạm</td>
                </tr>
              </tbody>
            </table>
            <p className="text-[#707070] text-[12px]">
              Tất cả tính năng riêng của SOPA POS (Lô/HSD FEFO, Sổ kế toán TT88, Thuế VAT, VietQR, Import Excel Sapo) đều đã được giữ nguyên 100% trong các tab tương ứng.
            </p>
          </div>
        </SunoModal>
      )}

      {/* Change Password Modal */}
      {pwModalOpen && (
        <SunoModal
          title="Đổi mật khẩu tài khoản"
          onClose={() => setPwModalOpen(false)}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleChangePassword} className="space-y-3">
            {pwError && (
              <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 text-[12.5px] rounded-[2px]">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12.5px] rounded-[2px]">
                {pwSuccess}
              </div>
            )}
            <div>
              <label className="block font-semibold mb-1">Mật khẩu hiện tại</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="suno-input w-full"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mật khẩu mới</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Tối thiểu 6 ký tự"
                className="suno-input w-full"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Xác nhận mật khẩu mới</label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="suno-input w-full"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="suno-btn suno-btn-default"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={pwLoading}
                className="suno-btn suno-btn-primary"
              >
                {pwLoading ? 'Đang lưu...' : 'Lưu mật khẩu'}
              </button>
            </div>
          </form>
        </SunoModal>
      )}
    </div>
  );
}
