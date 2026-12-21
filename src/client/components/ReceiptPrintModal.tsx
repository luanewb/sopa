import { useEffect } from 'react';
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

  function triggerPrint() {
    document.body.classList.add('printing-receipt');
    const cleanup = () => {
      document.body.classList.remove('printing-receipt');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderReceiptContent = (compact: boolean) => (
    <div style={{ fontFamily: "'Courier New', Courier, monospace", color: '#0f172a' }}>
      <div style={{ textAlign: 'center', borderBottom: '1px dashed #64748b', paddingBottom: 8, marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: compact ? 12 : 14, textTransform: 'uppercase' }}>
          {store?.store_name ?? 'Siêu thị Mini SOPA'}
        </div>
        {store?.address && <div>{store.address}</div>}
        {store?.phone && <div>ĐT: {store.phone}</div>}
        {store?.tax_code && <div>MST: {store.tax_code}</div>}
      </div>

      <div style={{ textAlign: 'center', fontWeight: 700, margin: '6px 0', textTransform: 'uppercase' }}>
        {isReturn ? 'PHIẾU TRẢ HÀNG / HOÀN TIỀN' : store?.receipt_header || 'HÓA ĐƠN BÁN HÀNG'}
      </div>

      <div style={{ marginBottom: 8, fontSize: compact ? 10 : 11 }}>
        <div>Số: {order.order_code}</div>
        <div>Ngày: {formatDateTime(order.created_at)}</div>
        <div>Thu ngân: {order.cashier_name ?? 'Nhân viên'}</div>
        {order.customer_name && (
          <div>
            Khách: {order.customer_name}
            {order.customer_phone ? ` (${order.customer_phone})` : ''}
          </div>
        )}
      </div>

      <div style={{ borderTop: '1px dashed #64748b', borderBottom: '1px dashed #64748b', padding: '6px 0' }}>
        {order.items.map((it) => (
          <div key={it.id} style={{ marginBottom: 5 }}>
            <div style={{ fontWeight: 600 }}>
              {it.product_name ?? it.product_sku ?? 'Sản phẩm'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
              <span>
                {it.quantity} {it.unit_name} × {formatVnd(it.unit_price)}
                {it.discount_amount > 0 ? ` (-${formatVnd(it.discount_amount)})` : ''}
              </span>
              <span style={{ fontWeight: 600, flexShrink: 0 }}>{formatVnd(it.line_total)}</span>
            </div>
          </div>
        ))}
      </div>

      <div style={{ padding: '6px 0', fontSize: compact ? 10 : 11 }}>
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
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
            <span>Thuế VAT ({vatIncluded ? 'đã gồm' : 'cộng thêm'}):</span>
            <span>{formatVnd(order.vat_amount)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontWeight: 800,
            fontSize: compact ? 12 : 14,
            marginTop: 4,
            paddingTop: 4,
            borderTop: '1px solid #334155',
          }}
        >
          <span>{isReturn ? 'HOÀN TIỀN:' : 'TỔNG CỘNG:'}</span>
          <span>{formatVnd(order.total_amount)}</span>
        </div>

        <div style={{ marginTop: 6, paddingTop: 4, borderTop: '1px dashed #94a3b8' }}>
          {order.paid_cash > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Tiền mặt:</span>
              <span>{formatVnd(order.paid_cash)}</span>
            </div>
          )}
          {order.paid_transfer > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Chuyển khoản:</span>
              <span>{formatVnd(order.paid_transfer)}</span>
            </div>
          )}
          {order.paid_card > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Quẹt thẻ:</span>
              <span>{formatVnd(order.paid_card)}</span>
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
          <img
            src={qrUrl}
            alt="VietQR"
            style={{ width: compact ? 130 : 160, height: 'auto', margin: '0 auto' }}
          />
          <div style={{ fontSize: 9 }}>Quét mã VietQR để chuyển khoản</div>
        </div>
      )}

      <div
        style={{
          textAlign: 'center',
          borderTop: '1px dashed #64748b',
          paddingTop: 6,
          marginTop: 6,
          fontStyle: 'italic',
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
      <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-700 font-bold">
              <CheckCircle2 className="w-5 h-5" />
              <span>{isReturn ? 'Phiếu trả hàng' : 'Hóa đơn'} {order.order_code}</span>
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
