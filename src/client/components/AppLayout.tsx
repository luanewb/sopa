import { useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Warehouse,
  ReceiptText,
  Users,
  Truck,
  Wallet,
  BarChart3,
  UserCog,
  Settings,
  LogOut,
  Menu,
  X,
  KeyRound,
  Store,
} from 'lucide-react';
import { ROLE_LABELS, type UserRole } from '../../shared/types';
import { APP_NAME, APP_VERSION } from '../../shared/version';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
  badge?: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, roles: ['admin', 'warehouse', 'cashier'] },
  { to: '/pos', label: 'Bán hàng (POS)', icon: ShoppingCart, roles: ['admin', 'cashier'], badge: 'GĐ3' },
  { to: '/orders', label: 'Đơn hàng', icon: ReceiptText, roles: ['admin', 'cashier'], badge: 'GĐ3' },
  { to: '/products', label: 'Hàng hóa', icon: Package, roles: ['admin', 'warehouse'], badge: 'GĐ2' },
  { to: '/inventory', label: 'Kho & Lô/HSD', icon: Warehouse, roles: ['admin', 'warehouse'], badge: 'GĐ4' },
  { to: '/customers', label: 'Khách hàng', icon: Users, roles: ['admin', 'cashier'], badge: 'GĐ2' },
  { to: '/suppliers', label: 'Nhà cung cấp', icon: Truck, roles: ['admin', 'warehouse'], badge: 'GĐ4' },
  { to: '/cashbook', label: 'Sổ quỹ & Phí', icon: Wallet, roles: ['admin'], badge: 'GĐ5' },
  { to: '/reports', label: 'Báo cáo & Thuế', icon: BarChart3, roles: ['admin'], badge: 'GĐ5' },
  { to: '/users', label: 'Nhân viên', icon: UserCog, roles: ['admin'] },
  { to: '/settings', label: 'Cài đặt', icon: Settings, roles: ['admin'] },
];

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  admin: 'bg-blue-100 text-blue-700',
  warehouse: 'bg-amber-100 text-amber-800',
  cashier: 'bg-emerald-100 text-emerald-700',
};

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, store, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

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

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#141c2b] text-slate-200">
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#0088ff] text-white flex items-center justify-center font-extrabold text-base shrink-0">
            S
          </div>
          <div className="min-w-0">
            <div className="font-bold text-white text-sm leading-tight truncate">{APP_NAME}</div>
            <div className="text-[11px] text-slate-400 truncate">
              {store?.store_name ?? 'Siêu thị Mini'}
            </div>
          </div>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#0088ff] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-[#1f2a3f] hover:text-white'
                }`
              }
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300 shrink-0">
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-800 text-xs text-slate-500 flex items-center justify-between">
        <span>Phiên bản v{APP_VERSION}</span>
        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-medium">
          Online
        </span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-10 shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Mở menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-slate-700 min-w-0">
              <Store className="w-4 h-4 text-[#0088ff] shrink-0 hidden sm:block" />
              <span className="font-semibold text-sm sm:text-base truncate">
                {store?.store_name ?? 'Siêu thị Mini SOPA'}
              </span>
              {store?.paper_size && (
                <span className="hidden md:inline-block text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                  In {store.paper_size}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="text-right hidden sm:block">
              <div className="text-sm font-semibold text-slate-900 leading-tight">
                {user.full_name}
              </div>
              <span
                className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-full mt-0.5 ${
                  ROLE_BADGE_CLASSES[user.role]
                }`}
              >
                {ROLE_LABELS[user.role]}
              </span>
            </div>

            <button
              onClick={() => {
                setPwError('');
                setPwSuccess('');
                setPwModalOpen(true);
              }}
              title="Đổi mật khẩu"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>

            <button
              onClick={handleLogout}
              title="Đăng xuất"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden md:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {/* Change Password Modal */}
      {pwModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">Đổi mật khẩu</h3>
              <button
                onClick={() => setPwModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              {pwError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  {pwError}
                </div>
              )}
              {pwSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
                  {pwSuccess}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu hiện tại
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu mới
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Tối thiểu 6 ký tự"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Xác nhận mật khẩu mới
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={pwLoading}
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#0088ff] hover:bg-[#0070d6] text-white disabled:opacity-60 cursor-pointer"
                >
                  {pwLoading ? 'Đang lưu...' : 'Lưu mật khẩu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
