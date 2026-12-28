import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, CheckCircle2 } from 'lucide-react';
import type { OrderDetail } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, formatVnd } from '../lib/api';

interface ReceiptPrintModalProps {
  order: OrderDetail;
  autoPrint?: boolean;
  onClose: () => void;
}

function buildVietQrUrl(
  bankCode: string,
  bankAccount: string,
  bankOwner: string,
  amount: number,
  memo: string
): string | null {
  if (!bankCode || !bankAccount || amount <= 0) return null;
  const params = new URLSearchParams();
  params.set('amount', String(Math.round(amount)));
  params.set('addInfo', memo);
  if (bankOwner) params.set('accountName', bankOwner);
  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(
    bankAccount
  )}-compact2.png?${params.toString()}`;
}

export default function ReceiptPrintModal({
  order,
  autoPrint = false,
  onClose,
}: ReceiptPrintModalProps) {
  const { store } = useAuth();
  const paperSize = store?.paper_size ?? 'K80';
  const vatIncluded = (store?.vat_included_in_price ?? 1) === 1;
  const isReturn = order.order_type === 'return';
  const isOfflineOrder = order.order_code.startsWith('OFF-');
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    setQrFailed(false);
  }, [order.id]);

  const canShowQrImage =
    (typeof navigator === 'undefined' || navigator.onLine) && !qrFailed;

  const qrUrl =
    !isReturn && order.paid_transfer > 0 && store?.bank_code && store?.bank_account
      ? buildVietQrUrl(
          store.bank_code,
          store.bank_account,
          store.bank_owner,
          order.paid_transfer,
          order.order_code
        )
      : null;

  function clearPrintState() {
    document.body.classList.remove('printing-receipt');
    const styleEl = document.getElementById('receipt-print-page-style');
    if (styleEl) styleEl.remove();
  }

  function triggerPrint() {
    const existing = document.getElementById('receipt-print-page-style');
    if (existing) existing.remove();
    const pageStyle = document.createElement('style');
    pageStyle.id = 'receipt-print-page-style';
    pageStyle.textContent = '@page { margin: 0; }';
    document.head.appendChild(pageStyle);

    document.body.classList.add('printing-receipt');
    const cleanup = () => {
      clearPrintState();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1500);
    }, 150);
  }

  useEffect(() => {
    if (autoPrint) {
      triggerPrint();
    }
    return () => {
      clearPrintState();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderReceiptContent = (compact: boolean) => (
    <div
      style={{
        fontFamily: 'Arial, Tahoma, Helvetica, sans-serif',
        color: '#000000',
        backgroundColor: '#ffffff',
        fontSize: compact ? 10.5 : 12.5,
        lineHeight: compact ? 1.35 : 1.4,
      }}
    >
      <div style={{ textAlign: 'center', borderBottom: '1px dashed #000000', paddingBottom: 8, marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: compact ? 13 : 15, textTransform: 'uppercase' }}>
          {store?.store_name ?? 'HÂN AN - MART'}
        </div>
        {store?.address && <div style={{ fontSize: compact ? 10 : 11.5 }}>{store.address}</div>}
        {store?.phone && <div style={{ fontSize: compact ? 10 : 11.5 }}>ĐT: {store.phone}</div>}
        {store?.tax_code && <div style={{ fontSize: compact ? 10 : 11.5 }}>MST: {store.tax_code}</div>}
      </div>

      <div
        style={{
          textAlign: 'center',
          fontWeight: 700,
          fontSize: compact ? 12 : 14,
          margin: '6px 0',
          textTransform: 'uppercase',
        }}
      >
        {isReturn ? 'PHIẾU TRẢ HÀNG / HOÀN TIỀN' : store?.receipt_header || 'HÓA ĐƠN BÁN HÀNG'}
      </div>

      <div style={{ marginBottom: 8, fontSize: compact ? 10.5 : 12 }}>
        <div>
          Số: <span style={{ fontWeight: 700 }}>{order.order_code}</span>
        </div>
        <div>Ngày: {formatDateTime(order.created_at)}</div>
        <div>Thu ngân: {order.cashier_name ?? 'Nhân viên'}</div>
        {order.customer_name && (
          <div>
            Khách: {order.customer_name}
            {order.customer_phone ? ` (${order.customer_phone})` : ''}
          </div>
        )}
      </div>

      <div style={{ borderTop: '1px dashed #000000', borderBottom: '1px dashed #000000', padding: '6px 0' }}>
        {order.items.map((it) => (
          <div key={it.id} style={{ marginBottom: 5 }}>
            <div style={{ fontWeight: 700, fontSize: compact ? 10.5 : 12.5 }}>
              {it.product_name ?? it.product_sku ?? 'Sản phẩm'}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 6,
                fontSize: compact ? 10 : 12,
              }}
            >
              <span>
                {it.quantity} {it.unit_name} × {formatVnd(it.unit_price)}
                {it.discount_amount > 0 ? ` (-${formatVnd(it.discount_amount)})` : ''}
              </span>
              <span style={{ fontWeight: 700, flexShrink: 0 }}>{formatVnd(it.line_total)}</span>
            </div>
          </div>
        ))}
      </div>

      <div style={{ padding: '6px 0', fontSize: compact ? 10.5 : 12, color: '#000000' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Tạm tính:</span>
          <span>{formatVnd(order.subtotal)}</span>
        </div>
        {order.discount_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Chiết khấu đơn:</span>
            <span>-{formatVnd(order.discount_amount)}</span>
          </div>
        )}
        {order.points_discount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Đổi {order.points_used} điểm:</span>
            <span>-{formatVnd(order.points_discount)}</span>
          </div>
        )}
        {order.vat_amount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#000000' }}>
            <span>Thuế VAT ({vatIncluded ? 'đã gồm' : 'cộng thêm'}):</span>
            <span>{formatVnd(order.vat_amount)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontWeight: 700,
            fontSize: compact ? 13 : 15,
            marginTop: 4,
            paddingTop: 5,
            borderTop: '1.5px solid #000000',
          }}
        >
          <span>{isReturn ? 'HOÀN TIỀN:' : 'TỔNG CỘNG:'}</span>
          <span>{formatVnd(order.total_amount)}</span>
        </div>

        <div style={{ marginTop: 6, paddingTop: 5, borderTop: '1px dashed #000000' }}>
          {order.paid_cash > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Tiền mặt:</span>
              <span style={{ fontWeight: 600 }}>{formatVnd(order.paid_cash)}</span>
            </div>
          )}
          {order.paid_transfer > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Chuyển khoản:</span>
              <span style={{ fontWeight: 600 }}>{formatVnd(order.paid_transfer)}</span>
            </div>
          )}
          {order.paid_card > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Quẹt thẻ:</span>
              <span style={{ fontWeight: 600 }}>{formatVnd(order.paid_card)}</span>
            </div>
          )}
          {order.change_amount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
              <span>Tiền thừa:</span>
              <span>{formatVnd(order.change_amount)}</span>
            </div>
          )}
          {order.debt_amount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
              <span>Ghi nợ:</span>
              <span>{formatVnd(order.debt_amount)}</span>
            </div>
          )}
          {!isReturn && order.points_earned > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
              <span>Điểm cộng đơn này:</span>
              <span>+{order.points_earned} điểm</span>
            </div>
          )}
        </div>
      </div>

      {qrUrl && (
        <div style={{ textAlign: 'center', margin: '8px 0' }}>
          {canShowQrImage ? (
            <>
              <img
                src={qrUrl}
                alt="VietQR"
                onError={() => setQrFailed(true)}
                style={{
                  width: compact ? 130 : 160,
                  height: 'auto',
                  margin: '0 auto',
                  imageRendering: 'pixelated',
                }}
              />
              <div style={{ fontSize: compact ? 9.5 : 10.5, color: '#000000' }}>
                Quét mã VietQR để chuyển khoản
              </div>
            </>
          ) : (
            <div
              style={{
                border: '1px dashed #000000',
                padding: '5px 6px',
                fontSize: compact ? 9.5 : 11,
                color: '#000000',
              }}
            >
              <div style={{ fontWeight: 700 }}>Thông tin chuyển khoản</div>
              <div>
                CK: {store?.bank_code} - {store?.bank_account}
                {store?.bank_owner ? ` (${store.bank_owner})` : ''}
              </div>
              <div>Nội dung: {order.order_code}</div>
            </div>
          )}
        </div>
      )}

      <div
        style={{
          textAlign: 'center',
          borderTop: '1px dashed #000000',
          paddingTop: 6,
          marginTop: 6,
          fontStyle: 'italic',
          fontSize: compact ? 10 : 11.5,
          color: '#000000',
        }}
      >
        {store?.receipt_footer || 'Cảm ơn quý khách & hẹn gặp lại!'}
      </div>
    </div>
  );

  const printPortal = createPortal(
    <div id="receipt-print-root">
      <div className={paperSize === 'K58' ? 'receipt-print-k58' : 'receipt-print-k80'}>
        {renderReceiptContent(paperSize === 'K58')}
      </div>
    </div>,
    document.body
  );

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 flex-wrap text-emerald-700 font-bold">
              <CheckCircle2 className="w-5 h-5" />
              <span>{isReturn ? 'Phiếu trả hàng' : 'Hóa đơn'} {order.order_code}</span>
              {isOfflineOrder && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-semibold">
                  Đơn Offline (chờ đồng bộ)
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 overflow-y-auto flex-1 bg-slate-100 flex justify-center">
            <div
              className={`receipt-paper rounded border border-slate-200 p-4 leading-snug ${
                paperSize === 'K80' ? 'w-[302px] text-[12px]' : 'w-[220px] text-[10px]'
              }`}
            >
              {renderReceiptContent(paperSize === 'K58')}
            </div>
          </div>

          <div className="px-5 py-4 border-t border-slate-200 flex justify-between items-center gap-2">
            <span className="text-xs text-slate-500">Khổ giấy: {paperSize}</span>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={triggerPrint}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                In hóa đơn
              </button>
            </div>
          </div>
        </div>
      </div>
      {printPortal}
    </>
  );
}
