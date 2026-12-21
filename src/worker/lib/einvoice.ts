import type { OrderDetail, StoreSettings } from '../../shared/types';

export interface EinvoiceResult {
  ok: true;
  status: 'issued' | 'issued_sandbox';
  number: string;
  cqt_code: string;
  lookup_url: string;
  message: string;
}

export interface EinvoiceError {
  ok: false;
  error: string;
}

function randomCode(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

/**
 * Standard e-invoice issuing adapter.
 * When no provider is configured yet (or provider === 'sandbox'), issues a clear sandbox test invoice
 * so store owners can test the workflow before signing a contract with MISA / Viettel / VNPT / EasyInvoice.
 */
export async function issueEinvoice(
  store: StoreSettings,
  order: OrderDetail
): Promise<EinvoiceResult | EinvoiceError> {
  const provider = (store.einvoice_provider || '').trim().toLowerCase();

  if (!provider || provider === 'sandbox') {
    const seq = String(Math.floor(Date.now() % 10000000)).padStart(7, '0');
    const cqtCode = `M1-26-SOPA-${randomCode(8)}`;
    return {
      ok: true,
      status: 'issued_sandbox',
      number: seq,
      cqt_code: cqtCode,
      lookup_url: '',
      message: `Đã xuất HĐĐT thử nghiệm (Sandbox) số ${seq} cho đơn ${order.order_code}.`,
    };
  }

  let cfg: { symbol?: string; template?: string; endpoint?: string } = {};
  try {
    cfg = JSON.parse(store.einvoice_config_json || '{}') as typeof cfg;
  } catch {
    cfg = {};
  }

  if (!store.tax_code || !cfg.symbol || !cfg.endpoint) {
    return {
      ok: false,
      error: `Nhà cung cấp "${provider.toUpperCase()}" chưa cấu hình đủ Mã số thuế, Ký hiệu HĐ hoặc API Endpoint. Hãy cập nhật trong Cài đặt → Hóa đơn điện tử (hoặc chọn chế độ Sandbox để dùng thử).`,
    };
  }

  // Provider API integration slot (requires provider-issued secret stored via Wrangler secrets)
  return {
    ok: false,
    error: `Đã lưu cấu hình "${provider.toUpperCase()}" (${cfg.symbol}). Khi bạn nhận được tài khoản & API Secret từ nhà cung cấp, hãy nạp secret vào Cloudflare Workers để kích hoạt gửi trực tiếp Tổng cục Thuế — hiện tại bạn có thể chọn chế độ "Sandbox" trong Cài đặt để dùng thử.`,
  };
}
