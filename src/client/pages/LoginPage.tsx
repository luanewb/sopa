import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import type { AuthMeResponse } from '../../shared/types';
import { APP_NAME, APP_VERSION } from '../../shared/version';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { SunoLogo } from '../components/SunoUI';

export default function LoginPage() {
  const { setSession } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<AuthMeResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setSession(res.user, res.store);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể đăng nhập. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f2f2f2] flex flex-col">
      <div className="h-[52px] bg-[#0b87c9] px-6 flex items-center justify-between shadow-sm">
        <SunoLogo />
        <span className="text-white/90 text-[13px]">Phần mềm quản lý bán hàng siêu đơn giản</span>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] bg-white border border-[#ccc] rounded-[3px] shadow-md overflow-hidden">
          <div className="bg-[#f7f7f7] border-b border-[#e5e5e5] px-5 py-3.5 text-center">
            <h1 className="text-[18px] font-semibold text-[#0b87c9] m-0">
              Đăng nhập hệ thống
            </h1>
            <p className="text-[12.5px] text-[#707070] mt-0.5 mb-0">
              {APP_NAME} v{APP_VERSION}
            </p>
          </div>

          <div className="p-6">
            {error && (
              <div className="mb-4 p-2.5 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[13px] rounded-[2px]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[13px] font-semibold text-[#555] mb-1">
                  Tên đăng nhập
                </label>
                <input
                  type="text"
                  autoFocus
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập tên đăng nhập"
                  className="suno-input w-full"
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-[#555] mb-1">
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                    className="suno-input w-full pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#888] hover:text-[#333] cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="suno-btn suno-btn-primary w-full h-[38px] text-[14px] font-semibold"
              >
                <LogIn className="w-4 h-4" />
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>
          </div>

          <div className="bg-[#eff3f8] border-t border-[#e5e5e5] px-5 py-2.5 text-center text-[12px] text-[#707070]">
            {APP_NAME} v{APP_VERSION} • Cloudflare Workers + D1
          </div>
        </div>
      </div>
    </div>
  );
}
