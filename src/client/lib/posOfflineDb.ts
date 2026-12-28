import type {
  AuthUser,
  Category,
  Customer,
  OrderDetail,
  ProductWithUnits,
  Promotion,
  StoreSettings,
} from '../../shared/types';

const DB_NAME = 'sopa_pos_offline_v1';
const DB_VERSION = 1;
const AUTH_LOCALSTORAGE_KEY = 'sopa_pos_auth_cache_v1';
const AUTH_META_KEY = 'auth_session';

export interface OfflineOrderItemPayload {
  product_id: string;
  unit_id: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
}

export interface OfflineOrderPayload {
  customer_id: string | null;
  items: OfflineOrderItemPayload[];
  discount_amount: number;
  points_used: number;
  paid_cash: number;
  paid_transfer: number;
  paid_card: number;
  notes: string;
  order_channel: 'pos' | 'online';
  workflow_status: 'completed' | 'ordered';
  client_order_id: string;
  offline_created_at: string;
  offline_order_code: string;
}

export interface OfflineOrderRecord {
  client_order_id: string;
  local_order_code: string;
  payload: OfflineOrderPayload;
  receipt_snapshot: OrderDetail;
  status: 'pending' | 'syncing' | 'failed';
  error_message: string;
  retry_count: number;
  created_at: string;
  last_attempt_at: string | null;
}

export interface CachedAuthSession {
  user: AuthUser;
  store: StoreSettings;
  cached_at: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB không được hỗ trợ trên trình duyệt này.'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('products')) {
          db.createObjectStore('products', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('categories')) {
          db.createObjectStore('categories', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('customers')) {
          db.createObjectStore('customers', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('promotions')) {
          db.createObjectStore('promotions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('offline_orders')) {
          db.createObjectStore('offline_orders', { keyPath: 'client_order_id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error('Không thể mở bộ nhớ đệm IndexedDB.'));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB đang bị khóa bởi tab khác.'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
  return dbPromise;
}

function getAllFromStore<T>(storeName: string): Promise<T[]> {
  return openDb()
    .then(
      (db) =>
        new Promise<T[]>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const req = store.getAll();
          req.onsuccess = () => resolve((req.result as T[]) ?? []);
          req.onerror = () => reject(req.error);
        })
    )
    .catch(() => []);
}

function replaceStore<T>(storeName: string, items: T[]): Promise<void> {
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          const store = tx.objectStore(storeName);
          store.clear();
          for (const item of items) {
            store.put(item);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    )
    .catch(() => {});
}

function upsertStore<T>(storeName: string, items: T[], removedIds: string[] = []): Promise<void> {
  if (items.length === 0 && removedIds.length === 0) return Promise.resolve();
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readwrite');
          const store = tx.objectStore(storeName);
          for (const id of removedIds) {
            store.delete(id);
          }
          for (const item of items) {
            store.put(item);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    )
    .catch(() => {});
}

// ===== Products =====
export function getAllCachedProducts(): Promise<ProductWithUnits[]> {
  return getAllFromStore<ProductWithUnits>('products');
}

export function replaceAllCachedProducts(products: ProductWithUnits[]): Promise<void> {
  return replaceStore('products', products);
}

export function upsertCachedProducts(
  products: ProductWithUnits[],
  removedIds: string[]
): Promise<void> {
  return upsertStore('products', products, removedIds);
}

export function adjustCachedProductStocks(
  deltas: { product_id: string; delta_base_qty: number }[]
): Promise<ProductWithUnits[]> {
  if (deltas.length === 0) return getAllCachedProducts();
  const deltaMap = new Map<string, number>();
  for (const d of deltas) {
    deltaMap.set(d.product_id, (deltaMap.get(d.product_id) ?? 0) + d.delta_base_qty);
  }
  return openDb()
    .then(
      (db) =>
        new Promise<ProductWithUnits[]>((resolve, reject) => {
          const tx = db.transaction('products', 'readwrite');
          const store = tx.objectStore('products');
          for (const [productId, delta] of deltaMap.entries()) {
            const getReq = store.get(productId);
            getReq.onsuccess = () => {
              const prod = getReq.result as ProductWithUnits | undefined;
              if (!prod) return;
              const nextStock = Number(((prod.total_stock ?? 0) + delta).toFixed(4));
              store.put({ ...prod, total_stock: nextStock });
            };
          }
          tx.oncomplete = () => {
            getAllCachedProducts().then(resolve).catch(reject);
          };
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    )
    .catch(() => getAllCachedProducts());
}

// ===== Categories =====
export function getAllCachedCategories(): Promise<Category[]> {
  return getAllFromStore<Category>('categories').then((rows) =>
    rows.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, 'vi'))
  );
}

export function replaceAllCachedCategories(categories: Category[]): Promise<void> {
  return replaceStore('categories', categories);
}

// ===== Customers =====
export function getAllCachedCustomers(): Promise<Customer[]> {
  return getAllFromStore<Customer>('customers');
}

export function replaceAllCachedCustomers(customers: Customer[]): Promise<void> {
  return replaceStore('customers', customers);
}

export function upsertCachedCustomers(customers: Customer[]): Promise<void> {
  return upsertStore('customers', customers);
}

// ===== Promotions =====
export function getAllCachedPromotions(): Promise<Promotion[]> {
  return getAllFromStore<Promotion>('promotions');
}

export function replaceAllCachedPromotions(promotions: Promotion[]): Promise<void> {
  return replaceStore('promotions', promotions);
}

// ===== Offline Orders Queue =====
export function getAllOfflineOrders(): Promise<OfflineOrderRecord[]> {
  return getAllFromStore<OfflineOrderRecord>('offline_orders').then((rows) =>
    rows.sort((a, b) => a.created_at.localeCompare(b.created_at))
  );
}

export function putOfflineOrder(record: OfflineOrderRecord): Promise<void> {
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction('offline_orders', 'readwrite');
          tx.objectStore('offline_orders').put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch((err) => {
      throw err;
    });
}

export function updateOfflineOrder(
  clientOrderId: string,
  patch: Partial<OfflineOrderRecord>
): Promise<void> {
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction('offline_orders', 'readwrite');
          const store = tx.objectStore('offline_orders');
          const getReq = store.get(clientOrderId);
          getReq.onsuccess = () => {
            const existing = getReq.result as OfflineOrderRecord | undefined;
            if (!existing) return;
            store.put({ ...existing, ...patch, client_order_id: clientOrderId });
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch(() => {});
}

export function deleteOfflineOrder(clientOrderId: string): Promise<void> {
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction('offline_orders', 'readwrite');
          tx.objectStore('offline_orders').delete(clientOrderId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch(() => {});
}

// ===== Sync Meta =====
export function getSyncMeta<T>(key: string): Promise<T | null> {
  return openDb()
    .then(
      (db) =>
        new Promise<T | null>((resolve, reject) => {
          const tx = db.transaction('meta', 'readonly');
          const req = tx.objectStore('meta').get(key);
          req.onsuccess = () => {
            const row = req.result as { key: string; value: T } | undefined;
            resolve(row ? row.value : null);
          };
          req.onerror = () => reject(req.error);
        })
    )
    .catch(() => null);
}

export function setSyncMeta(key: string, value: unknown): Promise<void> {
  return openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').put({ key, value });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        })
    )
    .catch(() => {});
}

function getVietnamCompactDate(date = new Date()): string {
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export async function nextOfflineOrderCode(): Promise<string> {
  const datePart = getVietnamCompactDate();
  const metaKey = `offline_seq_${datePart}`;
  let current = (await getSyncMeta<number>(metaKey)) ?? 0;
  try {
    const lsRaw = localStorage.getItem(`sopa_pos_${metaKey}`);
    const lsVal = lsRaw ? Number(lsRaw) || 0 : 0;
    if (lsVal > current) current = lsVal;
  } catch {
    // ignore storage restrictions
  }
  const next = current + 1;
  await setSyncMeta(metaKey, next);
  try {
    localStorage.setItem(`sopa_pos_${metaKey}`, String(next));
  } catch {
    // ignore storage restrictions
  }
  return `OFF-${datePart}-${String(next).padStart(4, '0')}`;
}

// ===== Cached Auth Session (IndexedDB + localStorage fallback) =====
export async function getCachedAuthSession(): Promise<CachedAuthSession | null> {
  try {
    const fromLs = localStorage.getItem(AUTH_LOCALSTORAGE_KEY);
    if (fromLs) {
      const parsed = JSON.parse(fromLs) as CachedAuthSession;
      if (parsed?.user?.id && parsed?.store) {
        return parsed;
      }
    }
  } catch {
    // ignore malformed localStorage
  }
  const fromDb = await getSyncMeta<CachedAuthSession>(AUTH_META_KEY);
  if (fromDb?.user?.id && fromDb?.store) {
    return fromDb;
  }
  return null;
}

export async function setCachedAuthSession(user: AuthUser, store: StoreSettings): Promise<void> {
  const session: CachedAuthSession = {
    user,
    store,
    cached_at: new Date().toISOString(),
  };
  try {
    localStorage.setItem(AUTH_LOCALSTORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
  await setSyncMeta(AUTH_META_KEY, session);
}

export async function clearCachedAuthSession(): Promise<void> {
  try {
    localStorage.removeItem(AUTH_LOCALSTORAGE_KEY);
  } catch {
    // ignore
  }
  await openDb()
    .then(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').delete(AUTH_META_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        })
    )
    .catch(() => {});
}
