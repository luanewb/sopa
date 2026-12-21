import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { UserRole } from '../shared/types';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/AppLayout';
import SetupPage from './pages/SetupPage';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import ComingSoonPage from './pages/ComingSoonPage';

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0088ff] text-white flex items-center justify-center font-extrabold text-lg animate-pulse">
          S
        </div>
        <p className="text-sm text-slate-500">Đang tải hệ thống SOPA POS...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({
  children,
  roles,
}: {
  children: ReactNode;
  roles?: UserRole[];
}) {
  const { loading, initialized, user } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!initialized) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <AppLayout>
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center max-w-md mx-auto">
          <h2 className="text-lg font-bold text-red-700">Không có quyền truy cập</h2>
          <p className="text-sm text-slate-600 mt-2">
            Tài khoản của bạn không được phân quyền xem trang này.
          </p>
        </div>
      </AppLayout>
    );
  }
  return <AppLayout>{children}</AppLayout>;
}

function AppRoutes() {
  const { loading, initialized, user } = useAuth();
  if (loading) return <LoadingScreen />;

  return (
    <Routes>
      <Route
        path="/setup"
        element={!initialized ? <SetupPage /> : <Navigate to={user ? '/' : '/login'} replace />}
      />
      <Route
        path="/login"
        element={
          !initialized ? (
            <Navigate to="/setup" replace />
          ) : user ? (
            <Navigate to="/" replace />
          ) : (
            <LoginPage />
          )
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pos"
        element={
          <ProtectedRoute roles={['admin', 'cashier']}>
            <ComingSoonPage
              title="Màn hình Bán hàng POS"
              phase="Giai đoạn 3"
              version="v0.3.0"
              features={[
                'Quét mã vạch cộng dồn số lượng siêu nhanh, giữ nhiều tab hóa đơn cùng lúc',
                'Phím tắt F2 tìm hàng, F4 chọn khách, F8 chiết khấu, F9 thanh toán & in',
                'Chọn nhanh đơn vị tính (Lon / Lốc / Thùng), tự trừ kho theo lô sắp hết hạn (FEFO)',
                'Thanh toán tiền mặt / chuyển khoản / thẻ / kết hợp, in nhiệt K80 / K58 & quản lý ca',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/orders"
        element={
          <ProtectedRoute roles={['admin', 'cashier']}>
            <ComingSoonPage
              title="Đơn hàng & Đổi trả"
              phase="Giai đoạn 3"
              version="v0.3.0"
              features={[
                'Tra cứu lịch sử hóa đơn bán hàng theo ngày, thu ngân, khách hàng',
                'In lại hóa đơn nhiệt K80 / K58',
                'Xử lý trả hàng / hoàn tiền & tự động hoàn tồn kho',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ComingSoonPage
              title="Hàng hóa & Mã vạch"
              phase="Giai đoạn 2"
              version="v0.2.0"
              features={[
                'Quản lý nhóm hàng, thuế suất VAT từng mặt hàng (KCT, 0%, 5%, 8%, 10%)',
                'Đa đơn vị tính tự quy đổi tồn kho (Lon / Lốc 6 / Thùng 24) kèm mã vạch riêng',
                'Import danh sách sản phẩm, khách hàng, NCC từ file Excel xuất từ Sapo',
                'In tem mã vạch chuẩn siêu thị 35×22mm (2 tem/hàng)',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ComingSoonPage
              title="Kho hàng, Lô & Hạn sử dụng"
              phase="Giai đoạn 4"
              version="v0.4.0"
              features={[
                'Nhập hàng từ nhà cung cấp kèm số lô, HSD, VAT đầu vào & giá vốn bình quân',
                'Quét mã vạch kiểm kho thực tế và tự động cân bằng tồn kho',
                'Phiếu xuất hủy hàng hỏng / hết hạn sử dụng',
                'Cảnh báo hàng cận date (30 / 15 ngày / đã hết hạn) & hàng sắp hết tồn',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/customers"
        element={
          <ProtectedRoute roles={['admin', 'cashier']}>
            <ComingSoonPage
              title="Khách hàng & Tích điểm"
              phase="Giai đoạn 2"
              version="v0.2.0"
              features={[
                'Danh sách khách hàng thân thiết, import Excel từ Sapo',
                'Tích điểm theo doanh số và quy đổi điểm khi thanh toán ở POS',
                'Theo dõi lịch sử mua hàng & công nợ khách hàng',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/suppliers"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ComingSoonPage
              title="Nhà cung cấp & Công nợ"
              phase="Giai đoạn 4"
              version="v0.4.0"
              features={[
                'Quản lý thông tin nhà cung cấp, import Excel từ Sapo',
                'Theo dõi lịch sử nhập hàng, công nợ phải trả & thanh toán NCC',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/cashbook"
        element={
          <ProtectedRoute roles={['admin']}>
            <ComingSoonPage
              title="Sổ quỹ Thu – Chi & Chi phí"
              phase="Giai đoạn 5"
              version="v0.5.0"
              features={[
                'Ghi nhận chi phí vận hành: điện, nước, mặt bằng, lương, phí thẻ / ship',
                'Tự động đồng bộ phiếu thu bán hàng & phiếu chi nhập hàng',
                'Theo dõi tồn quỹ tiền mặt và chuyển khoản theo thời gian thực',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute roles={['admin']}>
            <ComingSoonPage
              title="Báo cáo Lãi – Lỗ, Thuế VAT & Thông tư 88"
              phase="Giai đoạn 5"
              version="v1.0.0"
              features={[
                'Báo cáo P&L: Doanh thu thuần − Giá vốn − Chi phí = Lãi ròng thực tế',
                'Bảng kê thuế VAT đầu ra / đầu vào theo từng mức thuế suất',
                'Xuất Excel sổ sách theo Thông tư 88/2021/TT-BTC (S1, S2, S3, S6-HKD)',
                'Kết nối API phát hành Hóa đơn điện tử máy tính tiền',
              ]}
            />
          </ProtectedRoute>
        }
      />
      <Route
        path="/users"
        element={
          <ProtectedRoute roles={['admin']}>
            <UsersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute roles={['admin']}>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}
