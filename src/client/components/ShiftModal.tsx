import { useState, type FormEvent } from 'react';
import { X, Clock, CheckCircle2 } from 'lucide-react';
import type { ShiftLiveSummary } from '../../shared/types';
import { ApiError, apiFetch, formatDateTime, formatVnd } from '../lib/api';

interface ShiftModalProps {
  mode: 'open' | 'close';
  currentShift?: ShiftLiveSummary | null;
  onClose: () => void;
  onSuccess: (shift: ShiftLiveSummary | null) => void;
}

export default function ShiftModal({
  mode,
  currentShift,
  onClose,
  onSuccess,
}: ShiftModalProps) {
  const [openingCash, setOpeningCash] = useState(500000);
  const [actualCash, setActualCash] = useState(currentShift?.expected_cash ?? 0);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const cashDiff =
    mode === 'close' && currentShift ? Math.round(actualCash) - currentShift.expected_cash : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'open') {
        const res = await apiFetch<{ shift: ShiftLiveSummary }>('/api/shifts/open', {
          method: 'POST',
          body: JSON.stringify({ opening_cash: Math.round(openingCash), notes }),
        });
        onSuccess(res.shift);
      } else {
        await apiFetch('/api/shifts/close', {
          method: 'POST',
          body: JSON.stringify({ actual_cash: Math.round(actualCash), notes }),
        });
        onSuccess(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Thao tác ca làm việc thất bại.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#0088ff]" />
            <h3 className="text-lg font-bold text-slate-900">
              {mode === 'open' ? 'Mở ca bán hàng' : 'Kết ca & Đối soát két'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {mode === 'open' ? (
          <>
            <p className="text-sm text-slate-500">
              Nhập số tiền mặt lẻ ban đầu có trong két để cuối ca đối soát chính xác.
            </p>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tiền mặt đầu ca (₫)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                required
                autoFocus
                value={openingCash}
                onChange={(e) => setOpeningCash(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 200000, 500000, 1000000, 2000000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOpeningCash(preset)}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  {formatVnd(preset)}
                </button>
              ))}
            </div>
          </>
        ) : (
          currentShift && (
            <div className="space-y-3">
              <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm border border-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-500">Giờ mở ca:</span>
                  <span className="font-medium">{formatDateTime(currentShift.opened_at)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Số đơn bán / trả:</span>
                  <span className="font-semibold">
                    {currentShift.sale_count} bán / {currentShift.return_count} trả
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tiền đầu ca:</span>
                  <span className="font-medium">{formatVnd(currentShift.opening_cash)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Thu tiền mặt (bán):</span>
                  <span className="font-medium text-emerald-700">
                    +{formatVnd(currentShift.total_cash_sales)}
                  </span>
                </div>
                {currentShift.total_cash_returns > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Hoàn tiền mặt (trả):</span>
                    <span className="font-medium text-red-600">
                      -{formatVnd(currentShift.total_cash_returns)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Chuyển khoản:</span>
                  <span className="font-medium">
                    {formatVnd(
                      currentShift.total_transfer_sales - currentShift.total_transfer_returns
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Quẹt thẻ:</span>
                  <span className="font-medium">{formatVnd(currentShift.total_card_sales)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-slate-900">
                  <span>Tiền mặt lý thuyết trong két:</span>
                  <span className="text-[#0070d6]">{formatVnd(currentShift.expected_cash)}</span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tiền mặt thực đếm cuối ca (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  required
                  autoFocus
                  value={actualCash}
                  onChange={(e) => setActualCash(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-base font-bold focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>

              <div
                className={`p-3 rounded-lg text-sm font-semibold flex justify-between items-center ${
                  cashDiff === 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : cashDiff > 0
                    ? 'bg-blue-50 text-blue-700'
                    : 'bg-red-50 text-red-700'
                }`}
              >
                <span>Chênh lệch két:</span>
                <span>
                  {cashDiff === 0
                    ? 'Khớp 100%'
                    : `${cashDiff > 0 ? 'Thừa +' : 'Thiếu '}${formatVnd(cashDiff)}`}
                </span>
              </div>
            </div>
          )
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Ghi chú ca</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ghi chú bàn giao (nếu có)"
            className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={loading}
            className={`inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-white text-sm font-semibold disabled:opacity-60 cursor-pointer ${
              mode === 'open'
                ? 'bg-[#0088ff] hover:bg-[#0070d6]'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            {loading ? 'Đang xử lý...' : mode === 'open' ? 'Xác nhận mở ca' : 'Chốt kết ca'}
          </button>
        </div>
      </form>
    </div>
  );
}
