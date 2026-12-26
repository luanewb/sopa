import type {
  EinvoiceConfig,
  EinvoiceInvoiceType,
  EinvoicePriceMode,
  EinvoiceProvider,
  EinvoiceStoreSetup,
  OrderDetail,
  SalesConfig,
  StoreSettings,
} from '../../shared/types';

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

function normalizeProvider(val?: string | null): EinvoiceProvider {
  return (val || '').trim().toLowerCase() === 'viettel' ? 'viettel' : 'misa';
}

function normalizeInvoiceType(val?: string | null): EinvoiceInvoiceType {
  return val === 'normal' ? 'normal' : 'pos';
}

function normalizePriceMode(val?: string | null): EinvoicePriceMode {
  return val === 'after_discount' ? 'after_discount' : 'before_discount';
}

function clampDecimals(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.min(6, Math.max(0, Math.round(n)));
}

function parseJsonObject(raw: string | undefined | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return {};
}

export function getProviderDisplayName(provider: EinvoiceProvider): string {
  return provider === 'viettel' ? 'Viettel S-Invoice' : 'Misa MeInvoice';
}

export function parseEinvoiceConfig(
  rawJson: string | undefined,
  fallbackProvider?: string,
  salesConfigJson?: string
): EinvoiceConfig {
  const parsed = parseJsonObject(rawJson);
  const salesCfg = parseJsonObject(salesConfigJson) as Partial<SalesConfig>;

  const provider = normalizeProvider(
    typeof parsed.provider === 'string' ? parsed.provider : fallbackProvider
  );

  const enabled =
    typeof parsed.enabled === 'boolean'
      ? parsed.enabled
      : Boolean(salesCfg.einvoice_enabled);

  const issue_on_pos =
    typeof parsed.issue_on_pos === 'boolean'
      ? parsed.issue_on_pos
      : Boolean(salesCfg.issue_einvoice_on_pos);

  const rawVat = parsed.vat_rate ?? salesCfg.default_vat_rate;
  const vat_rate =
    rawVat !== undefined && Number.isFinite(Number(rawVat))
      ? Math.min(100, Math.max(0, Number(rawVat)))
      : 8;

  const setups: EinvoiceStoreSetup[] = [];
  if (Array.isArray(parsed.setups)) {
    for (const item of parsed.setups) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : crypto.randomUUID();
      setups.push({
        id,
        provider: normalizeProvider(typeof s.provider === 'string' ? s.provider : provider),
        tax_code: typeof s.tax_code === 'string' ? s.tax_code.trim() : '',
        username: typeof s.username === 'string' ? s.username.trim() : '',
        password: typeof s.password === 'string' ? s.password : undefined,
        has_password: Boolean(s.has_password || (typeof s.password === 'string' && s.password.length > 0)),
        template_name: typeof s.template_name === 'string' ? s.template_name.trim() : '',
        symbol: typeof s.symbol === 'string' ? s.symbol.trim() : '',
        invoice_type: normalizeInvoiceType(typeof s.invoice_type === 'string' ? s.invoice_type : undefined),
        price_mode: normalizePriceMode(typeof s.price_mode === 'string' ? s.price_mode : undefined),
        currency: typeof s.currency === 'string' && s.currency.trim() ? s.currency.trim().toUpperCase() : 'VND',
        qty_decimals: clampDecimals(s.qty_decimals),
        price_decimals: clampDecimals(s.price_decimals),
        amount_decimals: clampDecimals(s.amount_decimals),
        store_code: typeof s.store_code === 'string' ? s.store_code.trim() : 'CN01',
        store_name: typeof s.store_name === 'string' ? s.store_name.trim() : '',
      });
    }
  }

  return {
    enabled,
    provider,
    issue_on_pos,
    vat_rate,
    setups,
  };
}

/**
 * Strips plaintext passwords from einvoice_config_json before returning to the browser.
 * Sets `has_password: true` when a password is stored in D1.
 */
export function sanitizeEinvoiceConfigForClient(rawJson: string | undefined): string {
  const parsed = parseJsonObject(rawJson);
  if (!Array.isArray(parsed.setups)) {
    return JSON.stringify(parsed);
  }
  const safeSetups = parsed.setups.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const s = { ...(item as Record<string, unknown>) };
    const hasPassword = Boolean(typeof s.password === 'string' && s.password.length > 0);
    delete s.password;
    s.has_password = hasPassword;
    return s;
  });
  return JSON.stringify({ ...parsed, setups: safeSetups });
}

/**
 * Preserves existing setup passwords when the admin updates settings without re-entering them.
 * Removes the transient `has_password` flag before persisting to D1.
 */
export function mergeEinvoiceConfigPasswords(
  incomingJson: string,
  existingJson: string | undefined
): string {
  const incoming = parseJsonObject(incomingJson);
  const existing = parseJsonObject(existingJson);

  const existingPasswords = new Map<string, string>();
  if (Array.isArray(existing.setups)) {
    for (const item of existing.setups) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      if (typeof s.id === 'string' && typeof s.password === 'string' && s.password.length > 0) {
        existingPasswords.set(s.id, s.password);
      }
    }
  }

  const mergedSetups = Array.isArray(incoming.setups)
    ? incoming.setups.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const s = { ...(item as Record<string, unknown>) };
        const id = typeof s.id === 'string' ? s.id : '';
        const incomingPw = typeof s.password === 'string' ? s.password : '';
        if (incomingPw.length > 0) {
          s.password = incomingPw;
        } else if (id && existingPasswords.has(id)) {
          s.password = existingPasswords.get(id)!;
        } else {
          delete s.password;
        }
        delete s.has_password;
        return s;
      })
    : [];

  return JSON.stringify({
    enabled: Boolean(incoming.enabled),
    provider: normalizeProvider(typeof incoming.provider === 'string' ? incoming.provider : undefined),
    issue_on_pos: Boolean(incoming.issue_on_pos),
    vat_rate:
      incoming.vat_rate !== undefined && Number.isFinite(Number(incoming.vat_rate))
        ? Math.min(100, Math.max(0, Number(incoming.vat_rate)))
        : 8,
    setups: mergedSetups,
  });
}

function roundToDecimals(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Standard e-invoice issuing adapter matching Suno's Misa MeInvoice & Viettel S-Invoice setup model.
 */
export async function issueEinvoice(
  store: StoreSettings,
  order: OrderDetail
): Promise<EinvoiceResult | EinvoiceError> {
  const cfg = parseEinvoiceConfig(
    store.einvoice_config_json,
    store.einvoice_provider,
    store.sales_config_json
  );
  const providerLabel = getProviderDisplayName(cfg.provider);

  if (!cfg.enabled) {
    return {
      ok: false,
      error: 'Tích hợp hóa đơn điện tử đang tắt. Hãy bật trong Thiết lập → Hóa đơn điện tử.',
    };
  }

  const providerSetups = cfg.setups.filter((s) => s.provider === cfg.provider);
  const storeCode = (store.store_code || 'CN01').trim();
  const storeName = (store.store_name || '').trim().toLowerCase();

  const setup =
    providerSetups.find(
      (s) =>
        (s.store_code && s.store_code.trim() === storeCode) ||
        (s.store_name && s.store_name.trim().toLowerCase() === storeName)
    ) ?? providerSetups[0];

  if (
    !setup ||
    !setup.tax_code ||
    !setup.username ||
    !setup.password ||
    !setup.template_name ||
    !setup.symbol
  ) {
    return {
      ok: false,
      error: `Chưa cấu hình đầy đủ thiết lập ${providerLabel} (Mã số thuế, Tài khoản, Mật khẩu, Mẫu hóa đơn, Ký hiệu). Vui lòng vào Thiết lập → Hóa đơn điện tử → Thêm thiết lập.`,
    };
  }

  // Build normalized payload adhering to Suno's price mode & decimal settings
  const normalizedItems = order.items.map((it) => {
    const qty = roundToDecimals(it.quantity, setup.qty_decimals);
    const unitPriceRaw =
      setup.price_mode === 'after_discount' && it.quantity > 0
        ? it.line_total / it.quantity
        : it.unit_price;
    const unitPrice = roundToDecimals(unitPriceRaw, setup.price_decimals);
    const lineAmount = roundToDecimals(
      setup.price_mode === 'after_discount' ? it.line_total : it.unit_price * it.quantity,
      setup.amount_decimals
    );
    const discountAmount =
      setup.price_mode === 'after_discount'
        ? 0
        : roundToDecimals(it.discount_amount, setup.amount_decimals);
    const vatRate = it.vat_rate >= 0 ? it.vat_rate : cfg.vat_rate;
    return {
      name: it.product_name || 'Hàng hóa',
      unit: it.unit_name,
      quantity: qty,
      unit_price: unitPrice,
      discount_amount: discountAmount,
      amount: lineAmount,
      vat_rate: vatRate,
      currency: setup.currency,
    };
  });

  const invoiceTypeLabel =
    setup.invoice_type === 'pos' ? 'Khởi tạo từ máy tính tiền' : 'Hóa đơn thông thường';

  // Provider API transmission slot (requires provider-issued API AppID/secret on Cloudflare Workers)
  return {
    ok: false,
    error: `Đã kiểm tra cấu hình ${providerLabel} hợp lệ (MST: ${setup.tax_code}, Mẫu: ${setup.template_name}, Ký hiệu: ${setup.symbol}, Loại: ${invoiceTypeLabel}, ${normalizedItems.length} dòng hàng, ${setup.currency}). Để gửi trực tiếp lên Tổng cục Thuế, cần nạp API Secret (${cfg.provider === 'misa' ? 'MISA_APP_ID / API endpoint' : 'VIETTEL_API_ENDPOINT'}) trên máy chủ.`,
  };
}
