import type {
  AuthUser,
  Category,
  Customer,
  OrderDetail,
  OrderItem,
  ProductUnit,
  ProductWithUnits,
  Promotion,
  StoreSettings,
} from '../../shared/types';
import { ApiError, apiFetch } from './api';
import {
  deleteOfflineOrder,
  getAllCachedProducts,
  getAllOfflineOrders,
  getCachedAuthSession,
  getSyncMeta,
  replaceAllCachedCategories,
  replaceAllCachedCustomers,
  replaceAllCachedProducts,
  replaceAllCachedPromotions,
  setCachedAuthSession,
  setSyncMeta,
  updateOfflineOrder,
  upsertCachedCustomers,
  upsertCachedProducts,
} from './posOfflineDb';

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return false;
  if (err instanceof Error && err.name === 'AbortError') return false;
  if (err instanceof TypeError) return true;
  if (err instanceof ApiError) {
    return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  return false;
}

export async function checkServerReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeVi(str: string): string {
  return (str ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .trim();
}

function getBaseUnit(product: ProductWithUnits): ProductUnit | undefined {
  return product.units.find((u) => u.is_base === 1) ?? product.units[0];
}

export function findBarcodeMatchInCache(
  products: ProductWithUnits[],
  rawCode: string
): { product: ProductWithUnits; unit: ProductUnit } | null {
  const q = rawCode.trim().toLowerCase();
  if (!q) return null;

  // 1. Exact barcode match on any unit
  for (const product of products) {
    const unit = product.units.find((u) => (u.barcode ?? '').trim().toLowerCase() === q);
    if (unit) return { product, unit };
  }

  // 2. Exact SKU match
  for (const product of products) {
    if ((product.sku ?? '').trim().toLowerCase() === q) {
      const unit = getBaseUnit(product);
      if (unit) return { product, unit };
    }
  }

  // 3. Unique suffix match (when code length >= 4)
  if (q.length >= 4) {
    const suffixMatches: { product: ProductWithUnits; unit: ProductUnit }[] = [];
    for (const product of products) {
      const matchedUnit = product.units.find((u) =>
        (u.barcode ?? '').trim().toLowerCase().endsWith(q)
      );
      if (matchedUnit) {
        suffixMatches.push({ product, unit: matchedUnit });
      } else if ((product.sku ?? '').trim().toLowerCase().endsWith(q)) {
        const unit = getBaseUnit(product);
        if (unit) suffixMatches.push({ product, unit });
      }
      if (suffixMatches.length > 1) return null;
    }
    if (suffixMatches.length === 1) return suffixMatches[0];
  }

  return null;
}

export function searchCachedProducts(
  products: ProductWithUnits[],
  query: string,
  limit = 20
): ProductWithUnits[] {
  const qRaw = query.trim().toLowerCase();
  if (!qRaw) return [];
  const qNorm = normalizeVi(qRaw);
  const tokens = qNorm.split(/\s+/).filter(Boolean);

  const scored: { product: ProductWithUnits; score: number }[] = [];
  for (const product of products) {
    if (product.is_active === 0) continue;
    const sku = (product.sku ?? '').toLowerCase();
    const barcodes = product.units.map((u) => (u.barcode ?? '').toLowerCase()).filter(Boolean);

    let score = 99;
    if (sku === qRaw || barcodes.includes(qRaw)) {
      score = 0;
    } else if (sku.endsWith(qRaw) || barcodes.some((b) => b.endsWith(qRaw))) {
      score = 1;
    } else if (sku.includes(qRaw) || barcodes.some((b) => b.includes(qRaw))) {
      score = 2;
    } else {
      const nameRaw = (product.name ?? '').toLowerCase();
      const nameNorm = normalizeVi(nameRaw);
      if (nameRaw.includes(qRaw) || nameNorm.includes(qNorm)) {
        score = 3;
      } else if (tokens.length > 1) {
        const haystack = `${nameNorm} ${normalizeVi(sku)} ${barcodes.join(' ')}`;
        if (tokens.every((t) => haystack.includes(t))) {
          score = 4;
        }
      }
    }

    if (score < 99) {
      scored.push({ product, score });
    }
  }

  return scored
    .sort((a, b) => a.score - b.score || a.product.name.localeCompare(b.product.name, 'vi'))
    .slice(0, limit)
    .map((x) => x.product);
}

export function queryCachedCatalogGrid(
  products: ProductWithUnits[],
  opts: {
    categoryId: string;
    sortMode: 'updated' | 'new' | 'best';
    page: number;
    limit: number;
  }
): { products: ProductWithUnits[]; total: number } {
  const filtered = products.filter((p) => {
    if (p.is_active === 0) return false;
    if (p.show_on_pos === 0) return false;
    if (opts.categoryId && p.category_id !== opts.categoryId) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (opts.sortMode === 'best') {
      const la = a.last_sold_at ?? '';
      const lb = b.last_sold_at ?? '';
      if (la !== lb) return lb.localeCompare(la);
    }
    const ua = a.updated_at ?? '';
    const ub = b.updated_at ?? '';
    if (ua !== ub) return ub.localeCompare(ua);
    return a.name.localeCompare(b.name, 'vi');
  });

  const total = filtered.length;
  const start = Math.max(0, (opts.page - 1) * opts.limit);
  return {
    products: filtered.slice(start, start + opts.limit),
    total,
  };
}

export function searchCachedCustomers(
  customers: Customer[],
  query: string,
  limit = 8
): Customer[] {
  const qRaw = query.trim().toLowerCase();
  if (!qRaw) {
    return [...customers]
      .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
      .slice(0, limit);
  }
  const qNorm = normalizeVi(qRaw);

  const scored: { customer: Customer; score: number }[] = [];
  for (const c of customers) {
    const phone = (c.phone ?? '').toLowerCase();
    const code = (c.code ?? '').toLowerCase();
    const nameNorm = normalizeVi(c.name ?? '');
    let score = 99;
    if (phone === qRaw || code === qRaw) score = 0;
    else if (phone.includes(qRaw) || code.includes(qRaw)) score = 1;
    else if (nameNorm.includes(qNorm)) score = 2;
    if (score < 99) scored.push({ customer: c, score });
  }

  return scored
    .sort((a, b) => a.score - b.score || a.customer.name.localeCompare(b.customer.name, 'vi'))
    .slice(0, limit)
    .map((x) => x.customer);
}

export interface OfflineReceiptItemInput {
  product: ProductWithUnits;
  unit: ProductUnit;
  quantity: number;
  unit_price: number;
  discount_amount: number;
}

export function buildOfflineOrderDetail(params: {
  clientOrderId: string;
  localOrderCode: string;
  createdAt: string;
  user: AuthUser | null;
  customer: Customer | null;
  items: OfflineReceiptItemInput[];
  subtotal: number;
  orderDiscount: number;
  pointsUsed: number;
  pointsDiscount: number;
  vatAmount: number;
  totalAmount: number;
  paidCash: number;
  paidTransfer: number;
  paidCard: number;
  changeAmount: number;
  debtAmount: number;
  pointsEarned: number;
  notes: string;
  orderChannel: 'pos' | 'online';
  workflowStatus: 'completed' | 'ordered';
  vatIncluded: boolean;
}): OrderDetail {
  const ratio =
    params.subtotal > 0
      ? Math.max(0, params.subtotal - params.orderDiscount - params.pointsDiscount) /
        params.subtotal
      : 1;

  const orderItems: OrderItem[] = params.items.map((it, idx) => {
    const netLine = Math.max(0, Math.round(it.unit_price * it.quantity) - it.discount_amount);
    let vatAmount = 0;
    let lineTotal = netLine;
    if (it.product.vat_rate > 0) {
      const taxable = netLine * ratio;
      if (params.vatIncluded) {
        vatAmount = Math.round(taxable - taxable / (1 + it.product.vat_rate / 100));
      } else {
        vatAmount = Math.round((taxable * it.product.vat_rate) / 100);
        lineTotal = netLine + Math.round((netLine * it.product.vat_rate) / 100);
      }
    }
    return {
      id: `${params.clientOrderId}-${idx}`,
      order_id: params.clientOrderId,
      product_id: it.product.id,
      product_name: it.product.name,
      product_sku: it.product.sku,
      unit_id: it.unit.id,
      unit_name: it.unit.unit_name,
      conversion_rate: it.unit.conversion_rate,
      quantity: it.quantity,
      base_quantity: Number((it.quantity * it.unit.conversion_rate).toFixed(4)),
      unit_price: it.unit_price,
      discount_amount: it.discount_amount,
      vat_rate: it.product.vat_rate,
      vat_amount: vatAmount,
      line_total: lineTotal,
      batch_id: null,
    };
  });

  return {
    id: params.clientOrderId,
    order_code: params.localOrderCode,
    order_type: 'sale',
    original_order_id: null,
    customer_id: params.customer?.id ?? null,
    customer_name: params.customer?.name ?? null,
    customer_phone: params.customer?.phone ?? null,
    user_id: params.user?.id ?? '',
    cashier_name: params.user?.full_name ?? 'Thu ngân',
    shift_id: null,
    subtotal: params.subtotal,
    discount_amount: params.orderDiscount,
    points_used: params.customer ? params.pointsUsed : 0,
    points_discount: params.pointsDiscount,
    vat_amount: params.vatAmount,
    total_amount: params.totalAmount,
    paid_cash: params.paidCash,
    paid_transfer: params.paidTransfer,
    paid_card: params.paidCard,
    change_amount: params.changeAmount,
    debt_amount: params.debtAmount,
    points_earned: params.pointsEarned,
    status: 'completed',
    order_channel: params.orderChannel,
    workflow_status: params.workflowStatus,
    einvoice_status: 'none',
    einvoice_number: '',
    einvoice_cqt_code: '',
    einvoice_lookup_url: '',
    notes: params.notes,
    created_at: params.createdAt,
    items: orderItems,
    returned_quantities: {},
  };
}

interface SyncMetaResponse {
  server_time: string;
  categories: Category[];
  promotions: Promotion[];
  store: StoreSettings | null;
  latest_product_updated_at?: string | null;
  latest_customer_updated_at?: string | null;
}

interface SyncProductsResponse {
  products: ProductWithUnits[];
  removed_ids: string[];
  has_more: boolean;
  next_after_id: string | null;
  next_after_rowid?: number | null;
  next_after_updated_at?: string | null;
  server_time: string;
}

interface SyncCustomersResponse {
  customers: Customer[];
  has_more: boolean;
  next_after_id: string | null;
  next_after_rowid?: number | null;
  next_after_updated_at?: string | null;
  server_time: string;
}

export interface CatalogSyncResult {
  productsCount: number;
  customersCount: number;
  categories: Category[];
  promotions: Promotion[];
  store: StoreSettings | null;
  syncedAt: string;
  mode: 'full' | 'delta';
}

let catalogSyncLock: Promise<CatalogSyncResult> | null = null;

export function syncCatalogFromServer(options?: {
  forceFull?: boolean;
}): Promise<CatalogSyncResult> {
  if (catalogSyncLock) return catalogSyncLock;

  catalogSyncLock = (async () => {
    const metaRes = await apiFetch<SyncMetaResponse>('/api/pos/sync/meta');
    const prevSyncAt = options?.forceFull ? null : await getSyncMeta<string>('last_sync_at');
    const mode: 'full' | 'delta' = prevSyncAt ? 'delta' : 'full';

    let sinceParam = '';
    if (prevSyncAt) {
      const shifted = new Date(new Date(prevSyncAt).getTime() - 5000);
      sinceParam = Number.isNaN(shifted.getTime()) ? prevSyncAt : shifted.toISOString();
    }

    // Save categories & promotions immediately
    await Promise.all([
      replaceAllCachedCategories(metaRes.categories),
      replaceAllCachedPromotions(metaRes.promotions),
    ]);

    if (metaRes.store) {
      const cachedAuth = await getCachedAuthSession();
      if (cachedAuth) {
        await setCachedAuthSession(cachedAuth.user, metaRes.store);
      }
    }

    const needProductsSync =
      mode === 'full' ||
      !sinceParam ||
      !('latest_product_updated_at' in metaRes) ||
      Boolean(metaRes.latest_product_updated_at && metaRes.latest_product_updated_at >= sinceParam);

    const needCustomersSync =
      mode === 'full' ||
      !sinceParam ||
      !('latest_customer_updated_at' in metaRes) ||
      Boolean(
        metaRes.latest_customer_updated_at && metaRes.latest_customer_updated_at >= sinceParam
      );

    // Fetch products paginated by keyset cursor (rowid / updated_at, rowid)
    const allProducts: ProductWithUnits[] = [];
    const allRemovedIds: string[] = [];
    if (needProductsSync) {
      let afterProductRowid: number | null = null;
      let afterProductUpdatedAt: string | null = null;
      for (let safety = 0; safety < 200; safety++) {
        const qs = new URLSearchParams({ limit: '1000' });
        if (sinceParam) qs.set('since', sinceParam);
        if (afterProductRowid !== null) qs.set('after_rowid', String(afterProductRowid));
        if (sinceParam && afterProductUpdatedAt) {
          qs.set('after_updated_at', afterProductUpdatedAt);
        }
        const res = await apiFetch<SyncProductsResponse>(`/api/pos/sync/products?${qs.toString()}`);
        allProducts.push(...res.products);
        allRemovedIds.push(...res.removed_ids);
        if (!res.has_more || !res.next_after_rowid) break;
        afterProductRowid = res.next_after_rowid;
        afterProductUpdatedAt = res.next_after_updated_at ?? null;
      }

      if (mode === 'full') {
        await replaceAllCachedProducts(allProducts);
      } else if (allProducts.length > 0 || allRemovedIds.length > 0) {
        await upsertCachedProducts(allProducts, allRemovedIds);
      }
    }

    // Fetch customers paginated by keyset cursor (rowid / updated_at, rowid)
    const allCustomers: Customer[] = [];
    if (needCustomersSync) {
      let afterCustomerRowid: number | null = null;
      let afterCustomerUpdatedAt: string | null = null;
      for (let safety = 0; safety < 200; safety++) {
        const qs = new URLSearchParams({ limit: '1000' });
        if (sinceParam) qs.set('since', sinceParam);
        if (afterCustomerRowid !== null) qs.set('after_rowid', String(afterCustomerRowid));
        if (sinceParam && afterCustomerUpdatedAt) {
          qs.set('after_updated_at', afterCustomerUpdatedAt);
        }
        const res = await apiFetch<SyncCustomersResponse>(
          `/api/pos/sync/customers?${qs.toString()}`
        );
        allCustomers.push(...res.customers);
        if (!res.has_more || !res.next_after_rowid) break;
        afterCustomerRowid = res.next_after_rowid;
        afterCustomerUpdatedAt = res.next_after_updated_at ?? null;
      }

      if (mode === 'full') {
        await replaceAllCachedCustomers(allCustomers);
      } else if (allCustomers.length > 0) {
        await upsertCachedCustomers(allCustomers);
      }
    }

    const syncedAt = new Date().toISOString();
    await Promise.all([
      setSyncMeta('last_sync_at', metaRes.server_time),
      setSyncMeta('last_local_sync_time', syncedAt),
    ]);

    const finalProductsCount =
      mode === 'full' ? allProducts.length : (await getAllCachedProducts()).length;

    return {
      productsCount: finalProductsCount,
      customersCount: allCustomers.length,
      categories: metaRes.categories,
      promotions: metaRes.promotions,
      store: metaRes.store,
      syncedAt,
      mode,
    };
  })().finally(() => {
    catalogSyncLock = null;
  });

  return catalogSyncLock;
}

export interface OrderSyncResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  authExpired: boolean;
}

let orderSyncLock: Promise<OrderSyncResult> | null = null;

export function syncOfflineOrdersToServer(options?: {
  onlyClientOrderId?: string;
  onQueueChange?: () => void;
}): Promise<OrderSyncResult> {
  if (orderSyncLock) return orderSyncLock;

  orderSyncLock = (async () => {
    const queue = await getAllOfflineOrders();
    const targets = options?.onlyClientOrderId
      ? queue.filter((o) => o.client_order_id === options.onlyClientOrderId)
      : queue;

    let syncedCount = 0;
    let failedCount = 0;
    let authExpired = false;

    for (const order of targets) {
      await updateOfflineOrder(order.client_order_id, {
        status: 'syncing',
        error_message: '',
        last_attempt_at: new Date().toISOString(),
      });
      options?.onQueueChange?.();

      try {
        await apiFetch<{ order: OrderDetail; deduplicated?: boolean; message: string }>(
          '/api/orders',
          {
            method: 'POST',
            body: JSON.stringify(order.payload),
          }
        );
        await deleteOfflineOrder(order.client_order_id);
        syncedCount++;
        options?.onQueueChange?.();
      } catch (err) {
        if (isNetworkError(err)) {
          await updateOfflineOrder(order.client_order_id, {
            status: 'pending',
            retry_count: order.retry_count + 1,
            error_message: 'Mất kết nối mạng, sẽ tự động thử lại.',
          });
          options?.onQueueChange?.();
          break;
        }
        if (err instanceof ApiError && err.status === 401) {
          await updateOfflineOrder(order.client_order_id, {
            status: 'pending',
            error_message: 'Phiên đăng nhập hết hạn, vui lòng đăng nhập lại để đồng bộ.',
          });
          authExpired = true;
          options?.onQueueChange?.();
          break;
        }
        const message =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
            ? err.message
            : 'Lỗi không xác định khi đồng bộ đơn hàng.';
        await updateOfflineOrder(order.client_order_id, {
          status: 'failed',
          retry_count: order.retry_count + 1,
          error_message: message,
        });
        failedCount++;
        options?.onQueueChange?.();
      }
    }

    const remaining = await getAllOfflineOrders();
    return {
      syncedCount,
      failedCount,
      remainingCount: remaining.length,
      authExpired,
    };
  })().finally(() => {
    orderSyncLock = null;
  });

  return orderSyncLock;
}
