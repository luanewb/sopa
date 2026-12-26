import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { UserRole } from '../shared/types';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/AppLayout';
import { SunoLogo } from './components/SunoUI';
import SetupPage from './pages/SetupPage';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PosPage from './pages/PosPage';
import OrdersPage from './pages/OrdersPage';
import ProductsPage from './pages/ProductsPage';
import ProductFormPage from './pages/ProductFormPage';
import BarcodePrintPage from './pages/BarcodePrintPage';
import CustomersPage from './pages/CustomersPage';
import PurchasesPage from './pages/PurchasesPage';
import InventoryPage from './pages/InventoryPage';
import PromotionsPage from './pages/PromotionsPage';
import RevenuePage from './pages/RevenuePage';
import CashbookPage from './pages/CashbookPage';
import ReportsPage from './pages/ReportsPage';
import SettingsPage from './pages/SettingsPage';

function LoadingScreen() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b87c9] text-white gap-3">
      <SunoLogo />
      <p className="text-[13px] opacity-90">Đang tải hệ thống SOPA POS...</p>
    </div>
  );
}

function ProtectedRoute({
  children,
  roles,
  fullScreen = false,
}: {
  children: ReactNode;
  roles?: UserRole[];
  fullScreen?: boolean;
}) {
  const { loading, initialized, user } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!initialized) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <AppLayout>
        <div className="bg-white border border-[#ebccd1] p-6 text-center max-w-md mx-auto mt-8 rounded-[3px]">
          <h2 className="text-[17px] font-bold text-[#a94442]">Không có quyền truy cập</h2>
          <p className="text-[13px] text-[#555] mt-2">
            Tài khoản của bạn không được phân quyền xem trang này.
          </p>
        </div>
      </AppLayout>
    );
  }
  return fullScreen ? <>{children}</> : <AppLayout>{children}</AppLayout>;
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

      {/* Full-screen Suno POS (NO sidebar!) */}
      <Route
        path="/pos"
        element={
          <ProtectedRoute roles={['admin', 'cashier']} fullScreen>
            <PosPage />
          </ProtectedRoute>
        }
      />

      {/* 11 Manage Screens inside Suno AppLayout */}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/orders"
        element={
          <ProtectedRoute roles={['admin', 'cashier']}>
            <OrdersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ProductsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products/add"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ProductFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products/:id/edit"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <ProductFormPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products/print-barcode"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <BarcodePrintPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/customers"
        element={
          <ProtectedRoute roles={['admin', 'cashier']}>
            <CustomersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchases"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <PurchasesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/stock"
        element={
          <ProtectedRoute roles={['admin', 'warehouse']}>
            <InventoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/promotions"
        element={
          <ProtectedRoute roles={['admin']}>
            <PromotionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/revenue"
        element={
          <ProtectedRoute roles={['admin']}>
            <RevenuePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/payment"
        element={
          <ProtectedRoute roles={['admin']}>
            <CashbookPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profit"
        element={
          <ProtectedRoute roles={['admin']}>
            <ReportsPage />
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

      {/* Backwards-compatible redirects */}
      <Route path="/inventory" element={<Navigate to="/stock" replace />} />
      <Route path="/suppliers" element={<Navigate to="/customers?tab=suppliers" replace />} />
      <Route path="/cashbook" element={<Navigate to="/payment" replace />} />
      <Route path="/reports" element={<Navigate to="/profit" replace />} />
      <Route path="/users" element={<Navigate to="/settings?tab=users" replace />} />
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
