import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Printer,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Clock,
  X,
} from 'lucide-react';
import type { OrderDetail } from '../../shared/types';
import { formatDateTime } from '../lib/api';
import type { OfflineOrderRecord } from '../lib/posOfflineDb';
import { formatMoney } from './SunoUI';

interface PosSyncModalProps {
  isOnline: boolean;
  syncingCatalog: boolean;
  syncingOrders: boolean;
  cachedProductsCount: number;
  cachedCustomersCount: number;
  lastSyncedAt: string | null;
  offlineOrders: OfflineOrderRecord[];
  onSyncCatalog: (forceFull: boolean) => void;
  onSyncAllOrders: () => void;
  onRetryOrder: (clientOrderId: string) => void;
  onDeleteOrder: (clientOrderId: string) => void;
  onReprintOrder: (order: OrderDetail) => void;
  onClose: () => void;
}

export default function PosSyncModal({
  isOnline,
  syncingCatalog,
  syncingOrders,
  cachedProductsCount,
  cachedCustomersCount,
  lastSyncedAt,
  offlineOrders,
  onSyncCatalog,
  onSyncAllOrders,
  onRetryOrder,
  onDeleteOrder,
  onReprintOrder,
  onClose,
}: PosSyncModalProps) {
  const failedCount = offlineOrders.filter((o) => o.status === 'failed').length;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <div className="bg-white border border-[#d5d5d5] rounded-[3px] shadow-2xl w-[96vw] max-w-[760px] max-h-[90vh] flex flex-col text-[13px] text-[#393939]">
        {/* Header */}
        <div className="px-4 py-2.5 bg-[#0b87c9] text-white flex items-center justify-between shrink-0 rounded-t-[2px]">
          <div className="flex items-center gap-2">
            {isOnline ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5 text-[#ffe08a]" />}
            <h3 className="text-[16px] font-semibold m-0">
              Đồng bộ dữ liệu &amp; Đơn hàng Offline
            </h3>
            <span
              className={`ml-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                isOnline ? 'bg-[#5cb85c] text-white' : 'bg-[#f0ad4e] text-[#222]'
              }`}
            >
              {isOnline ? 'Trực tuyến' : 'Đang mất mạng'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/90 hover:text-white p-1 cursor-pointer bg-transparent border-0"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Cache summary panel */}
          <div className="bg-[#f5f9fc] border border-[#cde3f4] rounded-[3px] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[#2b7dbc]">
                <Database className="w-4 h-4" />
                <span>Bộ nhớ đệm trình duyệt (IndexedDB)</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#555]">
                <span>
                  Sản phẩm đã lưu: <strong className="text-[#222]">{formatMoney(cachedProductsCount)}</strong>
                </span>
                <span>
                  Khách hàng đã lưu: <strong className="text-[#222]">{formatMoney(cachedCustomersCount)}</strong>
                </span>
                <span>
                  Đồng bộ gần nhất:{' '}
                  <strong className="text-[#222]">
                    {lastSyncedAt ? formatDateTime(lastSyncedAt) : 'Chưa đồng bộ'}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!isOnline || syncingCatalog}
                onClick={() => onSyncCatalog(false)}
                className="suno-btn suno-btn-primary h-[32px] px-3 inline-flex items-center gap-1.5 disabled:opacity-55 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
                {syncingCatalog ? 'Đang đồng bộ...' : 'Đồng bộ cập nhật'}
              </button>
              <button
                type="button"
                disabled={!isOnline || syncingCatalog}
                onClick={() => onSyncCatalog(true)}
                className="suno-btn suno-btn-outline h-[32px] px-3 disabled:opacity-55 cursor-pointer"
                title="Xóa cache cũ và tải lại toàn bộ sản phẩm, khách hàng từ máy chủ"
              >
                Tải lại toàn bộ
              </button>
            </div>
          </div>

          {/* Offline Orders queue panel */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-[14px] text-[#333] flex items-center gap-2">
                <span>Hóa đơn chờ đồng bộ ({offlineOrders.length})</span>
                {failedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-[2px] bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[11.5px] font-semibold">
                    {failedCount} đơn lỗi
                  </span>
                )}
              </div>

              {offlineOrders.length > 0 && (
                <button
                  type="button"
                  disabled={!isOnline || syncingOrders}
                  onClick={onSyncAllOrders}
                  className="suno-btn suno-btn-success h-[32px] px-3 inline-flex items-center gap-1.5 disabled:opacity-55 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingOrders ? 'animate-spin' : ''}`} />
                  {syncingOrders
                    ? 'Đang gửi lên máy chủ...'
                    : `Đồng bộ tất cả ngay (${offlineOrders.length})`}
                </button>
              )}
            </div>

            {offlineOrders.length === 0 ? (
              <div className="border border-[#d6e9c6] bg-[#dff0d8] text-[#3c763d] rounded-[3px] p-6 text-center flex flex-col items-center gap-2">
                <CheckCircle2 className="w-8 h-8" />
                <div className="font-semibold text-[13.5px]">
                  Tất cả hóa đơn đã được đồng bộ lên máy chủ.
                </div>
                <div className="text-[12px] opacity-90">
                  Khi mất kết nối Internet, các hóa đơn bán hàng sẽ tự động lưu tại đây và đẩy lên khi có mạng trở lại.
                </div>
              </div>
            ) : (
              <div className="border border-[#ddd] rounded-[2px] overflow-x-auto max-h-[340px] overflow-y-auto">
                <table className="suno-table">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>Mã tạm</th>
                      <th>Thời gian</th>
                      <th>Khách hàng</th>
                      <th className="text-right">Tổng tiền</th>
                      <th>Trạng thái</th>
                      <th className="w-[155px] text-center">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {offlineOrders.map((ord) => {
                      const isSyncing = ord.status === 'syncing';
                      const isFailed = ord.status === 'failed';
                      return (
                        <tr key={ord.client_order_id}>
                          <td className="font-mono font-semibold text-[#2b7dbc] whitespace-nowrap">
                            {ord.local_order_code}
                            {ord.payload.workflow_status === 'ordered' && (
                              <span className="ml-1 px-1 py-0.5 text-[10px] bg-[#eef5fb] text-[#2b7dbc] border border-[#cde3f4] rounded-[2px]">
                                Đặt hàng
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap text-[12px] text-[#555]">
                            {formatDateTime(ord.created_at)}
                          </td>
                          <td className="text-[12.5px]">
                            {ord.receipt_snapshot.customer_name || 'Khách lẻ'}
                          </td>
                          <td className="text-right font-bold whitespace-nowrap">
                            {formatMoney(ord.receipt_snapshot.total_amount)}
                          </td>
                          <td className="text-[12px] max-w-[200px]">
                            {isSyncing ? (
                              <span className="inline-flex items-center gap-1 text-[#2b7dbc] font-medium">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                Đang gửi...
                              </span>
                            ) : isFailed ? (
                              <div className="text-[#a94442]">
                                <span className="inline-flex items-center gap-1 font-semibold">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  Lỗi đồng bộ
                                </span>
                                {ord.error_message && (
                                  <div className="text-[11px] leading-snug mt-0.5">
                                    {ord.error_message}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#8a6d3b] font-medium">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Chờ đồng bộ
                              </span>
                            )}
                          </td>
                          <td className="text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onReprintOrder(ord.receipt_snapshot)}
                                title="In lại hóa đơn"
                                className="px-2 py-1 rounded-[2px] bg-[#6fb3e0] hover:bg-[#4f99c6] text-white text-[11.5px] inline-flex items-center gap-1 cursor-pointer border-0"
                              >
                                <Printer className="w-3 h-3" />
                                In lại
                              </button>
                              <button
                                type="button"
                                disabled={!isOnline || isSyncing || syncingOrders}
                                onClick={() => onRetryOrder(ord.client_order_id)}
                                title="Thử đồng bộ lại đơn này"
                                className="px-2 py-1 rounded-[2px] bg-[#87b87f] hover:bg-[#6fa368] text-white text-[11.5px] inline-flex items-center gap-1 cursor-pointer border-0 disabled:opacity-50"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Thử lại
                              </button>
                              <button
                                type="button"
                                disabled={isSyncing}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Xóa hóa đơn Offline ${ord.local_order_code}? Đơn chưa được đồng bộ sẽ bị mất khỏi máy này.`
                                    )
                                  ) {
                                    onDeleteOrder(ord.client_order_id);
                                  }
                                }}
                                title="Xóa đơn khỏi hàng đợi"
                                className="p-1.5 rounded-[2px] bg-[#d15b47] hover:bg-[#b74635] text-white inline-flex items-center justify-center cursor-pointer border-0 disabled:opacity-50"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#f5f5f5] border-t border-[#e5e5e5] flex items-center justify-between text-[12px] text-[#707070] shrink-0">
          <span>
            {isOnline
              ? 'Hệ thống tự động kiểm tra và đẩy đơn chờ khi có Internet.'
              : 'Đang ở chế độ Offline — vui lòng giữ nguyên dữ liệu trình duyệt cho tới khi đồng bộ xong.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="suno-btn suno-btn-outline h-[32px] px-4 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
