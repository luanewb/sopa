import { useState, type FormEvent } from 'react';
import { Store, ShieldCheck, ArrowRight, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import type { AuthMeResponse } from '../../shared/types';
import { APP_NAME, APP_VERSION } from '../../shared/version';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { SunoLogo } from '../components/SunoUI';

export default function SetupPage() {
  const { setSession } = useAuth();
  const [storeName, setStoreName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (password.length < 6) {
      setError('Mật khẩu tối thiểu 6 ký tự.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<AuthMeResponse>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          store_name: storeName,
          phone,
          address,
          tax_code: taxCode,
          full_name: fullName,
          username,
          password,
        }),
      });
      setSession(res.user, res.store);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể khởi tạo cửa hàng.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f2f2f2] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-5 bg-white border border-[#ccc] rounded-[3px] shadow-lg overflow-hidden">
        {/* Left info panel */}
        <div className="md:col-span-2 bg-[#0b87c9] text-white p-7 flex flex-col justify-between">
          <div>
            <div className="mb-6">
              <SunoLogo />
              <p className="text-[12px] text-white/85 mt-1">Phiên bản v{APP_VERSION}</p>
            </div>

            <h2 className="text-[20px] font-semibold leading-snug mb-3">
              Chào mừng đến với {APP_NAME}
            </h2>
            <p className="text-[13px] text-white/90 leading-relaxed mb-5">
              Chỉ mất 1 phút thiết lập thông tin siêu thị và tài khoản Chủ cửa hàng để bắt đầu bán hàng.
            </p>

            <div className="space-y-2.5 text-[12.5px] text-white/95">
              {[
                'Giao diện chuẩn Suno.vn quen thuộc, dễ dùng',
                'Giữ trọn tính năng Lô/HSD FEFO, VAT & Sổ TT88',
                'Phân quyền Chủ cửa hàng, Quản lý kho, Thu ngân',
                'Chạy Online/Local miễn phí trên Cloudflare D1',
              ].map((item) => (
                <div key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#ffb752] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-[11.5px] text-white/75 mt-8">
            {APP_NAME} — Giải pháp quản lý siêu thị mini không phí thuê bao
          </p>
        </div>

        {/* Right setup form */}
        <form onSubmit={handleSubmit} className="md:col-span-3 p-6 sm:p-8 space-y-5">
          <div>
            <h3 className="text-xl font-bold text-slate-900">Khởi tạo cửa hàng lần đầu</h3>
            <p className="text-sm text-slate-500 mt-1">
              Bạn có thể thay đổi toàn bộ thông tin cửa hàng bất kỳ lúc nào trong mục Cài đặt.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Store info */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Store className="w-4 h-4 text-[#0088ff]" />
              Thông tin siêu thị
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên cửa hàng / siêu thị <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Ví dụ: Siêu thị Mini Minh Anh"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Số điện thoại</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0909 123 456"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Mã số thuế</label>
                <input
                  type="text"
                  value={taxCode}
                  onChange={(e) => setTaxCode(e.target.value)}
                  placeholder="Nếu có"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">Địa chỉ</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* Admin account */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Tài khoản Chủ cửa hàng (Toàn quyền)
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Họ và tên <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên đăng nhập <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  placeholder="admin"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mật khẩu <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    tabIndex={-1}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Nhập lại mật khẩu <span className="text-red-500">*</span>
                </label>
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] disabled:opacity-60 text-white font-semibold text-sm shadow-lg shadow-blue-500/25 transition cursor-pointer"
          >
            {submitting ? 'Đang khởi tạo...' : 'Hoàn tất khởi tạo & Vào hệ thống'}
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
