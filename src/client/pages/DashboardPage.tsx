import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  Package,
  AlertTriangle,
  Users,
  CheckCircle2,
  Clock,
  Settings,
  UserCog,
  ArrowRight,
  Database,
} from 'lucide-react';
import { ROLE_LABELS, type DashboardSummary } from '../../shared/types';
import { APP_VERSION } from '../../shared/version';
import { useAuth } from '../context/AuthContext';
import { apiFetch, formatVnd } from '../lib/api';

const ROADMAP = [
  {
    phase: 'Giai đoạn 1',
    version: 'v0.1.0',
    title: 'Khởi tạo, Đăng nhập, Phân quyền & Cài đặt',
    desc: 'Database D1 đầy đủ 17 bảng, 3 vai trò nhân viên, cấu hình hóa đơn K80/K58 & VietQR.',
    done: true,
  },
  {
    phase: 'Giai đoạn 2',
    version: 'v0.2.0',
    title: 'Hàng hóa, Đa đơn vị tính, Import Sapo & In tem',
    desc: 'Quy đổi Lon/Lốc/Thùng, thuế VAT từng SP, nhập Excel từ Sapo, in tem mã vạch 35×22mm.',
    done: true,
  },
  {
    phase: 'Giai đoạn 3',
    version: 'v0.3.0',
    title: 'Bán hàng POS, In K80/K58, Tích điểm & Kết ca',
    desc: 'Quét mã vạch tốc độ cao, nhiều tab hóa đơn, phím tắt F2–F9, FEFO, đổi trả & quản lý ca.',
    done: true,
  },
  {
    phase: 'Giai đoạn 4',
    version: 'v0.4.0',
    title: 'Xuất – Nhập – Kiểm kho, Lô/HSD & Khuyến mãi',
    desc: 'Nhập hàng NCC, giá vốn bình quân, cảnh báo cận date, kiểm kho cân bằng, chương trình giảm giá.',
    done: true,
  },
  {
    phase: 'Giai đoạn 5',
    version: 'v1.0.0',
    title: 'Thuế VAT, Sổ quỹ, Báo cáo TT88 & HĐĐT',
    desc: 'Lãi lỗ thực tế, xuất Excel Thông tư 88, khung API Hóa đơn điện tử & Deploy Cloud miễn phí.',
    done: false,
  },
];

export default function DashboardPage() {
  const { user, store } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<DashboardSummary>('/api/dashboard/summary')
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, []);

  const kpis = [
    {
      label: 'Doanh thu hôm nay',
      value: formatVnd(summary?.today_sales ?? 0),
      hint: `${summary?.today_orders ?? 0} hóa đơn bán hôm nay`,
      icon: TrendingUp,
      color: 'bg-blue-50 text-[#0088ff]',
    },
    {
      label: 'Hàng hóa đang bán',
      value: String(summary?.total_products ?? 0),
      hint: `${summary?.total_categories ?? 0} nhóm hàng`,
      icon: Package,
      color: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Cảnh báo kho & cận date',
      value: String((summary?.low_stock_products ?? 0) + (summary?.expiring_batches_count ?? 0)),
      hint: `${summary?.low_stock_products ?? 0} sắp hết • ${summary?.expiring_batches_count ?? 0} lô cận date`,
      icon: AlertTriangle,
      color: 'bg-amber-50 text-amber-600',
    },
    {
      label: 'Khách hàng thân thiết',
      value: String(summary?.total_customers ?? 0),
      hint: `${summary?.total_suppliers ?? 0} nhà cung cấp`,
      icon: Users,
      color: 'bg-violet-50 text-violet-600',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting Banner */}
      <div className="bg-gradient-to-r from-[#0088ff] to-[#0058a8] rounded-2xl p-6 text-white shadow-lg shadow-blue-500/15">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-blue-100 text-sm">
              Xin chào, <span className="font-semibold text-white">{user?.full_name}</span> (
              {user ? ROLE_LABELS[user.role] : ''})
            </p>
            <h1 className="text-2xl font-bold mt-1">
              {store?.store_name ?? 'Siêu thị Mini SOPA'}
            </h1>
            <p className="text-sm text-blue-100 mt-1 flex items-center gap-1.5">
              <Database className="w-4 h-4" />
              SOPA POS v{APP_VERSION} đã sẵn sàng trên Cloudflare Workers + D1 SQLite
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(user?.role === 'admin' || user?.role === 'cashier') && (
              <Link
                to="/pos"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm transition shadow-sm"
              >
                Mở quầy POS
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
            {user?.role === 'admin' && (
              <>
                <Link
                  to="/settings"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#0070d6] font-semibold text-sm hover:bg-blue-50 transition"
                >
                  <Settings className="w-4 h-4" />
                  Cài đặt cửa hàng
                </Link>
                <Link
                  to="/users"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-sm transition"
                >
                  <UserCog className="w-4 h-4" />
                  Nhân viên
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-xl border border-slate-200 p-5 flex items-start justify-between gap-3"
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                <p className="text-xl font-bold text-slate-900 mt-1.5">{kpi.value}</p>
                <p className="text-xs text-slate-400 mt-1">{kpi.hint}</p>
              </div>
              <div className={`p-2.5 rounded-xl shrink-0 ${kpi.color}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Roadmap & Store summary */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6">
          <h2 className="text-base font-bold text-slate-900 mb-4">
            Lộ trình hoàn thiện SOPA POS
          </h2>
          <div className="space-y-3">
            {ROADMAP.map((item) => (
              <div
                key={item.phase}
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  item.done
                    ? 'bg-emerald-50/60 border-emerald-200'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                {item.done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {item.phase}
                    </span>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        item.done
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {item.version}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 mt-1">{item.title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 h-fit">
          <h2 className="text-base font-bold text-slate-900">Thông tin cửa hàng</h2>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
              <dt className="text-slate-500">Loại hình</dt>
              <dd className="font-medium text-slate-900 text-right">
                {store?.business_type === 'company' ? 'Doanh nghiệp' : 'Hộ kinh doanh (TT88)'}
              </dd>
            </div>
            <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
              <dt className="text-slate-500">Mã số thuế</dt>
              <dd className="font-medium text-slate-900 text-right">
                {store?.tax_code || 'Chưa cập nhật'}
              </dd>
            </div>
            <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
              <dt className="text-slate-500">Số điện thoại</dt>
              <dd className="font-medium text-slate-900 text-right">
                {store?.phone || 'Chưa cập nhật'}
              </dd>
            </div>
            <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
              <dt className="text-slate-500">Khổ giấy in</dt>
              <dd className="font-medium text-slate-900 text-right">{store?.paper_size ?? 'K80'}</dd>
            </div>
            <div className="flex justify-between gap-2 pb-2 border-b border-slate-100">
              <dt className="text-slate-500">Thuế VAT giá bán</dt>
              <dd className="font-medium text-slate-900 text-right">
                {store?.vat_included_in_price ? 'Đã bao gồm VAT' : 'Chưa bao gồm VAT'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Hóa đơn điện tử</dt>
              <dd className="font-medium text-slate-900 text-right">
                {store?.einvoice_provider || 'Chưa kết nối'}
              </dd>
            </div>
          </dl>

          {user?.role === 'admin' && (
            <Link
              to="/settings"
              className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition"
            >
              Chỉnh sửa cấu hình
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
