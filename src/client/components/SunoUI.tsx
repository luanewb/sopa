import { useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
} from 'lucide-react';

export function formatMoney(value: number | undefined | null): string {
  return Math.round(value ?? 0).toLocaleString('vi-VN');
}

export function formatVnDate(isoOrDate: string | null | undefined, withTime = false): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  if (withTime) {
    return d.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function todayDateInput(): string {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

export function monthStartDateInput(): string {
  return `${todayDateInput().slice(0, 7)}-01`;
}

function shiftDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function getQuickRange(
  preset: 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter'
): { from: string; to: string } {
  const today = todayDateInput();
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const thisMon = shiftDays(today, diffToMon);

  if (preset === 'this_week') return { from: thisMon, to: shiftDays(thisMon, 6) };
  if (preset === 'last_week') {
    const prevMon = shiftDays(thisMon, -7);
    return { from: prevMon, to: shiftDays(prevMon, 6) };
  }
  if (preset === 'this_month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === 'last_month') {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return {
      from: `${py}-${String(pm).padStart(2, '0')}-01`,
      to: `${py}-${String(pm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
  if (preset === 'this_quarter') {
    return { from: `${y}-${String(qStartMonth).padStart(2, '0')}-01`, to: today };
  }
  let pqStart = qStartMonth - 3;
  let pqYear = y;
  if (pqStart <= 0) {
    pqStart += 12;
    pqYear -= 1;
  }
  const pqEndMonth = pqStart + 2;
  const pqEndDay = new Date(Date.UTC(pqYear, pqEndMonth, 0)).getUTCDate();
  return {
    from: `${pqYear}-${String(pqStart).padStart(2, '0')}-01`,
    to: `${pqYear}-${String(pqEndMonth).padStart(2, '0')}-${String(pqEndDay).padStart(2, '0')}`,
  };
}

/** Suno-styled slanted badge + bold italic wordmark */
export function SunoLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center select-none whitespace-nowrap">
      <span
        className="inline-flex items-center justify-center bg-white text-[#0b87c9] font-black italic rounded-[3px] shadow-sm border border-white/80 mr-0.5"
        style={{
          width: compact ? 22 : 26,
          height: compact ? 22 : 26,
          fontSize: compact ? 14 : 16,
          transform: 'skewX(-10deg)',
          lineHeight: 1,
        }}
      >
        $
      </span>
      <span
        className="text-white font-extrabold italic tracking-tight"
        style={{
          fontSize: compact ? 18 : 21,
          lineHeight: 1,
          textShadow: '0 1px 1px rgba(0,0,0,0.18)',
        }}
      >
        opa<span className="text-[12px] font-semibold not-italic opacity-90">.vn</span>
      </span>
    </span>
  );
}

/** Suno Date Range Bar with Tuần | Tháng | Quý | ▾ quick toggles */
export function SunoDateRangeBar({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (nextFrom: string, nextTo: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-1.5 relative">
      <input
        type="date"
        value={from}
        onChange={(e) => onChange(e.target.value, to)}
        className="suno-input w-[132px] text-[12.5px]"
        aria-label="Từ ngày"
      />
      <span className="text-[#888]">-</span>
      <input
        type="date"
        value={to}
        onChange={(e) => onChange(from, e.target.value)}
        className="suno-input w-[132px] text-[12.5px]"
        aria-label="Đến ngày"
      />
      <div className="inline-flex rounded-[3px] overflow-visible">
        <button
          type="button"
          onClick={() => {
            const r = getQuickRange('this_week');
            onChange(r.from, r.to);
          }}
          className="suno-btn suno-btn-outline rounded-r-none border-r-0 px-2.5 text-[12.5px]"
        >
          Tuần
        </button>
        <button
          type="button"
          onClick={() => {
            const r = getQuickRange('this_month');
            onChange(r.from, r.to);
          }}
          className="suno-btn suno-btn-outline rounded-none border-r-0 px-2.5 text-[12.5px]"
        >
          Tháng
        </button>
        <button
          type="button"
          onClick={() => {
            const r = getQuickRange('this_quarter');
            onChange(r.from, r.to);
          }}
          className="suno-btn suno-btn-outline rounded-none border-r-0 px-2.5 text-[12.5px]"
        >
          Quý
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="suno-btn suno-btn-outline rounded-l-none px-1.5"
            title="Chọn kỳ trước"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 mt-1 w-36 bg-white border border-[#cccccc] shadow-md rounded-[2px] py-1 z-30">
                {[
                  { id: 'last_week' as const, label: 'Tuần trước' },
                  { id: 'last_month' as const, label: 'Tháng trước' },
                  { id: 'last_quarter' as const, label: 'Quý trước' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const r = getQuickRange(opt.id);
                      onChange(r.from, r.to);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] hover:bg-[#428bca] hover:text-white cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Suno Footer Summary & Pagination Bar */
export function SunoPaginationFooter({
  left,
  page,
  limit,
  total,
  onPageChange,
  onLimitChange,
}: {
  left?: ReactNode;
  page: number;
  limit: number;
  total: number;
  onPageChange: (p: number) => void;
  onLimitChange?: (l: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
  const safePage = Math.min(page, totalPages);

  const pageNumbers: number[] = [];
  const start = Math.max(1, safePage - 2);
  const end = Math.min(totalPages, safePage + 2);
  for (let i = start; i <= end; i++) pageNumbers.push(i);

  return (
    <div className="suno-footer-bar">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">{left}</div>
      <div className="flex flex-wrap items-center gap-1.5 ml-auto">
        <div className="inline-flex items-center border border-[#d5d5d5] bg-white rounded-[2px] overflow-hidden">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(1)}
            className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed border-r border-[#e5e5e5] cursor-pointer"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed border-r border-[#e5e5e5] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => onPageChange(num)}
              className={`px-2.5 py-1 text-[12px] border-r border-[#e5e5e5] cursor-pointer ${
                num === safePage
                  ? 'bg-[#6faed9] text-white font-bold'
                  : 'text-[#428bca] hover:bg-[#eef5fb]'
              }`}
            >
              {num}
            </button>
          ))}
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed border-r border-[#e5e5e5] cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(totalPages)}
            className="px-2 py-1 text-[#428bca] hover:bg-[#eef5fb] disabled:text-[#ccc] disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <span className="text-[12px] text-[#555] ml-1">
          Trang <strong>{safePage}</strong> / {totalPages}
        </span>

        {onLimitChange && (
          <select
            value={limit}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="suno-select suno-select-sm ml-1"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        )}
      </div>
    </div>
  );
}

/** Suno Solid KPI Tile (Dashboard row 1 & Cashbook overview) */
export function SunoSolidKpi({
  bg,
  icon,
  children,
}: {
  bg: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="flex items-center gap-3 px-4 py-3 text-white rounded-[2px] min-h-[76px]"
      style={{ backgroundColor: bg }}
    >
      <div className="shrink-0 opacity-95">{icon}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Ace Circular-Icon Infobox (Inventory, Revenue, Profit) */
export function SunoInfoboxCircle({
  circleColor,
  icon,
  value,
  label,
}: {
  circleColor: string;
  icon: ReactNode;
  value: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5 bg-white border border-dotted border-[#d8d8d8] min-w-[170px] flex-1">
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white"
        style={{ backgroundColor: circleColor }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div
          className="text-[19px] font-normal leading-tight truncate"
          style={{ color: circleColor }}
        >
          {value}
        </div>
        <div className="text-[12.5px] text-[#555555] truncate">{label}</div>
      </div>
    </div>
  );
}

/** Classic Ace/Bootstrap Modal */
export function SunoModal({
  title,
  onClose,
  children,
  maxWidth = 'max-w-lg',
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <div className={`bg-white border border-[#999] rounded-[3px] shadow-2xl w-full ${maxWidth} max-h-[92vh] flex flex-col`}>
        <div className="px-4 py-2.5 bg-[#0b87c9] text-white flex items-center justify-between shrink-0">
          <h3 className="text-[15px] font-semibold m-0">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-white/85 hover:text-white p-0.5 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-4 py-2.5 bg-[#eff3f8] border-t border-[#e5e5e5] flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
