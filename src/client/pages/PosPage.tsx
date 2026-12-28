import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Minus,
  Trash2,
  Users,
  Gift,
  CreditCard,
  ChevronDown,
  ChevronUp,
  Signal,
  Package,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  X,
  Bookmark,
  Cloud,
  CloudOff,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import type {
  Category,
  Customer,
  OrderDetail,
  ProductUnit,
  ProductWithUnits,
  Promotion,
  SalesConfig,
  ShiftLiveSummary,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { formatMoney } from '../components/SunoUI';
import ReceiptPrintModal from '../components/ReceiptPrintModal';
import ShiftModal from '../components/ShiftModal';
import PosReportModal from '../components/PosReportModal';
import PosReturnModal from '../components/PosReturnModal';
import PosCreateCustomerModal from '../components/PosCreateCustomerModal';
import PosSyncModal from '../components/PosSyncModal';
import ProductSearchInput, { type ProductSearchInputHandle } from '../components/ProductSearchInput';
import {
  adjustCachedProductStocks,
  deleteOfflineOrder,
  getAllCachedCategories,
  getAllCachedCustomers,
  getAllCachedProducts,
  getAllCachedPromotions,
  getAllOfflineOrders,
  getSyncMeta,
  nextOfflineOrderCode,
  putOfflineOrder,
  type OfflineOrderPayload,
  type OfflineOrderRecord,
} from '../lib/posOfflineDb';
import {
  buildOfflineOrderDetail,
  checkServerReachable,
  isNetworkError,
  queryCachedCatalogGrid,
  searchCachedCustomers,
  syncCatalogFromServer,
  syncOfflineOrdersToServer,
} from '../lib/posSyncEngine';

interface CartItem {
  key: string;
  product: ProductWithUnits;
  unit: ProductUnit;
  quantity: number;
  original_price: number;
  unit_price: number;
  discount_mode: 'vnd' | 'percent';
  discount_value: number;
  discount_amount: number;
}

interface DiscountPopoverState {
  itemKey: string;
  top: number;
  left: number;
  arrowLeft: number;
  placedAbove: boolean;
}

function getPerUnitDiscount(item: CartItem): number {
  if (item.discount_value <= 0) return 0;
  if (item.discount_mode === 'percent') {
    return Math.round((item.unit_price * Math.min(100, Math.max(0, item.discount_value))) / 100);
  }
  return Math.min(item.unit_price, Math.max(0, Math.round(item.discount_value)));
}

function getEffectiveUnitPrice(item: CartItem): number {
  return Math.max(0, item.unit_price - getPerUnitDiscount(item));
}

function getLineDiscountAmount(item: CartItem): number {
  return Math.min(
    Math.round(item.unit_price * item.quantity),
    Math.round(getPerUnitDiscount(item) * item.quantity)
  );
}

interface OrderTab {
  id: string;
  label: string;
  items: CartItem[];
  customer: Customer | null;
  orderDiscount: number;
  pointsUsed: number;
  paidCash: number;
  paidTransfer: number;
  paidCard: number;
  notes: string;
}

const DRAFT_TABS_KEY = 'sopa_pos_draft_tabs_v1';

let tabSeq = 1;
function makeTab(label?: string): OrderTab {
  const num = tabSeq++;
  return {
    id: crypto.randomUUID(),
    label: label ?? `#${num}`,
    items: [],
    customer: null,
    orderDiscount: 0,
    pointsUsed: 0,
    paidCash: 0,
    paidTransfer: 0,
    paidCard: 0,
    notes: '',
  };
}

function loadInitialTabs(): OrderTab[] {
  try {
    const raw = localStorage.getItem(DRAFT_TABS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sanitized: OrderTab[] = parsed
          .filter((t): t is Partial<OrderTab> => Boolean(t && typeof t === 'object'))
          .map((t, idx) => {
            const label = typeof t.label === 'string' && t.label.trim() ? t.label : `#${idx + 1}`;
            const numMatch = label.match(/^#(\d+)$/);
            if (numMatch) {
              const n = Number(numMatch[1]);
              if (Number.isFinite(n) && n >= tabSeq) tabSeq = n + 1;
            }
            return {
              id: typeof t.id === 'string' && t.id ? t.id : crypto.randomUUID(),
              label,
              items: Array.isArray(t.items) ? t.items : [],
              customer: t.customer && typeof t.customer === 'object' ? t.customer : null,
              orderDiscount: Number(t.orderDiscount) || 0,
              pointsUsed: Number(t.pointsUsed) || 0,
              paidCash: Number(t.paidCash) || 0,
              paidTransfer: Number(t.paidTransfer) || 0,
              paidCard: Number(t.paidCard) || 0,
              notes: typeof t.notes === 'string' ? t.notes : '',
            };
          });
        if (sanitized.length > 0) return sanitized;
      }
    }
  } catch {
    // ignore malformed draft tabs
  }
  return [makeTab('#1'), makeTab('#2'), makeTab('#3')];
}

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1200;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      void ctx.close();
    }, 60);
  } catch {
    // ignore audio block
  }
}

export default function PosPage() {
  const { user, store, updateStore, logout } = useAuth();
  const navigate = useNavigate();
  const vatIncluded = (store?.vat_included_in_price ?? 1) === 1;
  const pointsRedeemValue = store?.points_redeem_value ?? 1000;
  const pointsEarnRate = store?.points_earn_rate ?? 10000;
  const posEinvoiceEnabled = useMemo(() => {
    try {
      const cfg = store?.sales_config_json
        ? (JSON.parse(store.sales_config_json) as Partial<SalesConfig>)
        : {};
      return Boolean(cfg.einvoice_enabled && cfg.issue_einvoice_on_pos);
    } catch {
      return false;
    }
  }, [store?.sales_config_json]);
  const [issueEinvoiceOnCheckout, setIssueEinvoiceOnCheckout] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchHandleRef = useRef<ProductSearchInputHandle>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const cartTableRef = useRef<HTMLDivElement>(null);

  const qtyScanRef = useRef<{
    itemKey: string | null;
    qtyBeforeBurst: number;
    chars: string;
    startTime: number;
    lastKeyTime: number;
    fastCount: number;
    isScannerBurst: boolean;
    flushTimer: ReturnType<typeof setTimeout> | null;
  }>({
    itemKey: null,
    qtyBeforeBurst: 1,
    chars: '',
    startTime: 0,
    lastKeyTime: 0,
    fastCount: 0,
    isScannerBurst: false,
    flushTimer: null,
  });

  const focusSearch = useCallback(() => {
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }, []);

  const [tabs, setTabs] = useState<OrderTab[]>(loadInitialTabs);
  const [activeTabId, setActiveTabId] = useState<string>(() => '');

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_TABS_KEY, JSON.stringify(tabs));
    } catch {
      // ignore storage quota errors
    }
  }, [tabs]);
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const resetQtyScan = useCallback(() => {
    const tr = qtyScanRef.current;
    if (tr.flushTimer) {
      clearTimeout(tr.flushTimer);
      tr.flushTimer = null;
    }
    tr.itemKey = null;
    tr.chars = '';
    tr.startTime = 0;
    tr.lastKeyTime = 0;
    tr.fastCount = 0;
    tr.isScannerBurst = false;
  }, []);

  useEffect(() => {
    return () => {
      if (qtyScanRef.current.flushTimer) {
        clearTimeout(qtyScanRef.current.flushTimer);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeTabId && tabs[0]) setActiveTabId(tabs[0].id);
  }, [activeTabId, tabs]);

  const patchActive = useCallback(
    (fn: (t: OrderTab) => OrderTab) => {
      setTabs((prev) => prev.map((t) => (t.id === (activeTab?.id ?? '') ? fn(t) : t)));
    },
    [activeTab?.id]
  );

  // Offline cache & sync state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [allCachedProducts, setAllCachedProducts] = useState<ProductWithUnits[]>([]);
  const [allCachedCustomers, setAllCachedCustomers] = useState<Customer[]>([]);
  const [offlineOrders, setOfflineOrders] = useState<OfflineOrderRecord[]>([]);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [syncingOrders, setSyncingOrders] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [splitQrFailed, setSplitQrFailed] = useState(false);

  // Catalog state (Right panel 58%)
  const [categories, setCategories] = useState<Category[]>([]);
  const [catFilter, setCatFilter] = useState('');
  const [sortMode, setSortMode] = useState<'updated' | 'new' | 'best'>('updated');
  const [gridPage, setGridPage] = useState(1);
  const [remoteGridTotal, setRemoteGridTotal] = useState(0);
  const [remoteCatalog, setRemoteCatalog] = useState<ProductWithUnits[]>([]);
  const gridLimit = 15;

  const hasLocalCatalog = allCachedProducts.length > 0;
  const cachedGridResult = useMemo(
    () =>
      hasLocalCatalog
        ? queryCachedCatalogGrid(allCachedProducts, {
            categoryId: catFilter,
            sortMode,
            page: gridPage,
            limit: gridLimit,
          })
        : null,
    [allCachedProducts, catFilter, gridLimit, gridPage, hasLocalCatalog, sortMode]
  );
  const catalog = cachedGridResult ? cachedGridResult.products : remoteCatalog;
  const gridTotal = cachedGridResult ? cachedGridResult.total : remoteGridTotal;

  // Checkout popovers & toggles
  const [checkoutExpanded, setCheckoutExpanded] = useState(true);
  const [showOrderInfo, setShowOrderInfo] = useState(false);
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [showSplitPay, setShowSplitPay] = useState(false);
  const [showPromoPop, setShowPromoPop] = useState(false);
  const [discountPopover, setDiscountPopover] = useState<DiscountPopoverState | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  useEffect(() => {
    setDiscountPopover(null);
  }, [activeTabId]);

  const openItemDiscountPopover = useCallback((itemKey: string, anchorEl: HTMLElement) => {
    setDiscountPopover((prev) => {
      if (prev?.itemKey === itemKey) return null;
      const rect = anchorEl.getBoundingClientRect();
      const popoverWidth = 312;
      const estimatedHeight = 225;
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - popoverWidth / 2, window.innerWidth - popoverWidth - 8));
      const spaceBelow = window.innerHeight - rect.bottom;
      const placedAbove = spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight + 16;
      const top = placedAbove ? Math.max(8, rect.top - estimatedHeight - 10) : rect.bottom + 10;
      const arrowLeft = Math.max(20, Math.min(popoverWidth - 24, rect.left + rect.width / 2 - left));
      return { itemKey, top, left, arrowLeft, placedAbove };
    });
  }, []);

  // Customer search
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [showCustDropdown, setShowCustDropdown] = useState(false);
  const [showQuickCust, setShowQuickCust] = useState(false);

  // Promotions & Shift & EOD Report
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [currentShift, setCurrentShift] = useState<ShiftLiveSummary | null>(null);
  const [shiftModalMode, setShiftModalMode] = useState<'open' | 'close' | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  // Return modal
  const [returnModalOpen, setReturnModalOpen] = useState(false);

  // Feedback & receipt
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<OrderDetail | null>(null);

  const flash = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 3000);
  }, []);

  const refreshOfflineQueue = useCallback(async () => {
    const rows = await getAllOfflineOrders();
    setOfflineOrders(rows);
    return rows;
  }, []);

  const loadShift = useCallback(async () => {
    try {
      const res = await apiFetch<{ shift: ShiftLiveSummary | null }>('/api/shifts/current');
      setCurrentShift(res.shift);
    } catch {
      // ignore
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    if (hasLocalCatalog || !isOnline) return;
    try {
      const qs = new URLSearchParams({
        status: 'active',
        show_on_pos: '1',
        page: String(gridPage),
        limit: String(gridLimit),
      });
      if (catFilter) qs.set('category_id', catFilter);
      if (sortMode === 'new') qs.set('sort_by', 'updated_at');
      const res = await apiFetch<{ products: ProductWithUnits[]; total: number }>(
        `/api/products?${qs.toString()}`
      );
      setRemoteCatalog(res.products);
      setRemoteGridTotal(res.total);
    } catch {
      // ignore
    }
  }, [catFilter, gridPage, hasLocalCatalog, isOnline, sortMode]);

  const runCatalogSync = useCallback(
    async (opts?: { forceFull?: boolean; silent?: boolean }) => {
      setSyncingCatalog(true);
      try {
        const result = await syncCatalogFromServer({ forceFull: opts?.forceFull });
        const [cachedProds, cachedCusts] = await Promise.all([
          getAllCachedProducts(),
          getAllCachedCustomers(),
        ]);
        setAllCachedProducts(cachedProds);
        setAllCachedCustomers(cachedCusts);
        setCategories(result.categories);
        setPromotions(result.promotions);
        setLastSyncedAt(result.syncedAt);
        setIsOnline(true);
        if (result.store) {
          updateStore(result.store);
        }
        if (!opts?.silent) {
          flash(
            'ok',
            `Đã đồng bộ ${cachedProds.length} sản phẩm và ${cachedCusts.length} khách hàng vào trình duyệt.`
          );
        }
      } catch (err) {
        if (isNetworkError(err)) {
          setIsOnline(false);
          if (!opts?.silent) {
            flash('err', 'Mất kết nối Internet — không thể đồng bộ dữ liệu lúc này.');
          }
        } else if (!opts?.silent) {
          flash(
            'err',
            err instanceof ApiError ? err.message : 'Không thể đồng bộ dữ liệu từ máy chủ.'
          );
        }
      } finally {
        setSyncingCatalog(false);
      }
    },
    [flash, updateStore]
  );

  const runOrderSync = useCallback(
    async (opts?: { onlyClientOrderId?: string; silent?: boolean }) => {
      setSyncingOrders(true);
      try {
        const res = await syncOfflineOrdersToServer({
          onlyClientOrderId: opts?.onlyClientOrderId,
          onQueueChange: () => {
            void refreshOfflineQueue();
          },
        });
        await refreshOfflineQueue();
        if (res.authExpired) {
          flash('err', 'Phiên đăng nhập đã hết hạn — vui lòng đăng nhập lại để đồng bộ đơn chờ.');
          return res;
        }
        if (res.syncedCount > 0) {
          setIsOnline(true);
          if (!opts?.silent) {
            flash('ok', `Đã tự động đồng bộ ${res.syncedCount} hóa đơn Offline lên máy chủ.`);
          }
          void runCatalogSync({ silent: true });
          void loadShift();
        } else if (res.failedCount > 0 && !opts?.silent) {
          flash('err', `Có ${res.failedCount} hóa đơn đồng bộ lỗi. Bấm biểu tượng Đám mây để kiểm tra.`);
        }
        return res;
      } finally {
        setSyncingOrders(false);
      }
    },
    [flash, loadShift, refreshOfflineQueue, runCatalogSync]
  );

  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const offlineOrdersCountRef = useRef(offlineOrders.length);
  offlineOrdersCountRef.current = offlineOrders.length;
  const lastSyncedAtRef = useRef(lastSyncedAt);
  lastSyncedAtRef.current = lastSyncedAt;
  const runCatalogSyncRef = useRef(runCatalogSync);
  runCatalogSyncRef.current = runCatalogSync;
  const runOrderSyncRef = useRef(runOrderSync);
  runOrderSyncRef.current = runOrderSync;
  const loadShiftRef = useRef(loadShift);
  loadShiftRef.current = loadShift;

  // Hydrate IndexedDB cache immediately on mount, then delta-sync if online
  useEffect(() => {
    let cancelled = false;
    searchInputRef.current?.focus();

    (async () => {
      const [prods, cats, custs, promos, queue, localSyncTime] = await Promise.all([
        getAllCachedProducts(),
        getAllCachedCategories(),
        getAllCachedCustomers(),
        getAllCachedPromotions(),
        getAllOfflineOrders(),
        getSyncMeta<string>('last_local_sync_time'),
      ]);
      if (cancelled) return;

      if (prods.length > 0) setAllCachedProducts(prods);
      if (cats.length > 0) setCategories(cats);
      if (custs.length > 0) setAllCachedCustomers(custs);
      if (promos.length > 0) setPromotions(promos);
      setOfflineOrders(queue);
      if (localSyncTime) setLastSyncedAt(localSyncTime);

      const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (onlineNow) {
        if (queue.length > 0) {
          await runOrderSyncRef.current({ silent: false });
        }
        await runCatalogSyncRef.current({ silent: true });
        void loadShiftRef.current();
      } else {
        setIsOnline(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Online / Offline event listeners + periodic reachability & delta sync
  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      flash('err', 'Mất kết nối Internet — Chuyển sang chế độ bán hàng Offline.');
    };

    const handleOnline = async () => {
      const reachable = await checkServerReachable();
      if (!reachable) {
        setIsOnline(false);
        return;
      }
      setIsOnline(true);
      flash('ok', 'Đã có kết nối Internet trở lại.');
      if (offlineOrdersCountRef.current > 0) {
        await runOrderSyncRef.current({ silent: false });
      }
      void runCatalogSyncRef.current({ silent: true });
      void loadShiftRef.current();
    };

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (!isOnlineRef.current) return;
      const lastMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;
      if (Date.now() - lastMs > 5 * 60_000) {
        void runCatalogSyncRef.current({ silent: true });
      }
      if (offlineOrdersCountRef.current > 0) {
        void runOrderSyncRef.current({ silent: false });
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    // Every 20s: if offline or pending offline orders exist, probe server and auto-sync
    const probeTimer = setInterval(async () => {
      if (isOnlineRef.current && offlineOrdersCountRef.current === 0) return;
      const reachable = await checkServerReachable();
      if (!reachable) {
        if (isOnlineRef.current) setIsOnline(false);
        return;
      }
      const wasOffline = !isOnlineRef.current;
      setIsOnline(true);
      if (offlineOrdersCountRef.current > 0) {
        await runOrderSyncRef.current({ silent: false });
      } else if (wasOffline) {
        flash('ok', 'Đã khôi phục kết nối máy chủ.');
        void runCatalogSyncRef.current({ silent: true });
        void loadShiftRef.current();
      }
    }, 20_000);

    // Every 15 min while online: delta-sync catalog so prices/stock stay fresh
    const deltaTimer = setInterval(() => {
      if (isOnlineRef.current && document.visibilityState === 'visible') {
        void runCatalogSyncRef.current({ silent: true });
      }
    }, 15 * 60_000);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(probeTimer);
      clearInterval(deltaTimer);
    };
  }, [flash]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!showCustDropdown) return;
    const localHits = searchCachedCustomers(allCachedCustomers, customerQuery, 8);
    setCustomerResults(localHits);

    if (!isOnline || (localHits.length >= 3 && allCachedCustomers.length > 0)) return;
    const t = setTimeout(async () => {
      try {
        const r = await apiFetch<{ customers: Customer[] }>(
          `/api/customers?q=${encodeURIComponent(customerQuery.trim())}&limit=8`
        );
        setCustomerResults(r.customers);
      } catch {
        // ignore and keep local hits
      }
    }, 150);
    return () => clearTimeout(t);
  }, [allCachedCustomers, customerQuery, isOnline, showCustDropdown]);

  // Order totals calculation
  const totals = useMemo(() => {
    const items = activeTab?.items ?? [];
    const subtotal = items.reduce(
      (s, it) => s + Math.max(0, Math.round(it.unit_price * it.quantity) - getLineDiscountAmount(it)),
      0
    );
    const orderDiscount = Math.min(subtotal, activeTab?.orderDiscount ?? 0);
    const pointsDiscount = activeTab?.customer
      ? Math.min(subtotal - orderDiscount, (activeTab?.pointsUsed ?? 0) * pointsRedeemValue)
      : 0;
    const ratio = subtotal > 0 ? Math.max(0, subtotal - orderDiscount - pointsDiscount) / subtotal : 1;

    let vat = 0;
    for (const it of items) {
      if (it.product.vat_rate <= 0) continue;
      const lineNet = Math.max(0, Math.round(it.unit_price * it.quantity) - getLineDiscountAmount(it)) * ratio;
      vat += vatIncluded
        ? Math.round(lineNet - lineNet / (1 + it.product.vat_rate / 100))
        : Math.round((lineNet * it.product.vat_rate) / 100);
    }

    const payable = vatIncluded
      ? Math.max(0, subtotal - orderDiscount - pointsDiscount)
      : Math.max(0, subtotal - orderDiscount - pointsDiscount + vat);

    const paidTotal =
      (activeTab?.paidCash ?? 0) + (activeTab?.paidTransfer ?? 0) + (activeTab?.paidCard ?? 0);
    const change = Math.max(0, paidTotal - payable);
    const debt = Math.max(0, payable - paidTotal);
    const earnPoints =
      activeTab?.customer && pointsEarnRate > 0 ? Math.floor(payable / pointsEarnRate) : 0;

    return { subtotal, orderDiscount, pointsDiscount, vat, payable, paidTotal, change, debt, earnPoints };
  }, [activeTab, pointsEarnRate, pointsRedeemValue, vatIncluded]);

  useEffect(() => {
    setSplitQrFailed(false);
  }, [activeTab?.paidTransfer, totals.payable, showSplitPay]);

  const restoreItemQty = useCallback(
    (itemKey: string, qty: number) => {
      patchActive((t) => ({
        ...t,
        items: t.items.map((x) => (x.key === itemKey ? { ...x, quantity: qty } : x)),
      }));
    },
    [patchActive]
  );

  const flushQtyScannerBurst = useCallback(
    (inputEl: HTMLInputElement | null) => {
      const tr = qtyScanRef.current;
      const itemKey = tr.itemKey;
      const qtyToRestore = tr.qtyBeforeBurst;
      const code = tr.chars.trim();
      resetQtyScan();
      if (itemKey) {
        restoreItemQty(itemKey, qtyToRestore);
      }
      inputEl?.blur();
      if (code) {
        searchHandleRef.current?.scanBarcode(code);
      } else {
        focusSearch();
      }
    },
    [focusSearch, resetQtyScan, restoreItemQty]
  );

  const addProductToCart = useCallback(
    (product: ProductWithUnits, unitOverride?: ProductUnit) => {
      const unit = unitOverride ?? product.units.find((u) => u.is_base === 1) ?? product.units[0];
      if (!unit) {
        flash('err', `Sản phẩm "${product.name}" chưa có đơn vị bán.`);
        return;
      }
      playBeep();
      patchActive((tab) => {
        const key = `${product.id}::${unit.id}`;
        const existing = tab.items.find((it) => it.key === key);
        if (existing) {
          const updatedBase: CartItem = {
            ...existing,
            quantity: Number((existing.quantity + 1).toFixed(3)),
          };
          const updated: CartItem = {
            ...updatedBase,
            discount_amount: getLineDiscountAmount(updatedBase),
          };
          return {
            ...tab,
            items: [updated, ...tab.items.filter((it) => it.key !== key)],
          };
        }
        const newItem: CartItem = {
          key,
          product,
          unit,
          quantity: 1,
          original_price: unit.sell_price,
          unit_price: unit.sell_price,
          discount_mode: 'vnd',
          discount_value: 0,
          discount_amount: 0,
        };
        return {
          ...tab,
          items: [newItem, ...tab.items],
        };
      });
      requestAnimationFrame(() => {
        if (cartTableRef.current) {
          cartTableRef.current.scrollTop = 0;
        }
      });
      focusSearch();
    },
    [flash, focusSearch, patchActive]
  );

  const handleCheckout = useCallback(
    async (mode: 'save' | 'print' | 'online') => {
      if (!activeTab || activeTab.items.length === 0) {
        flash('err', 'Giỏ hàng đang trống!');
        return;
      }
      const isOrderChannelOnline = mode === 'online';
      let paidCash = activeTab.paidCash;
      let paidTransfer = activeTab.paidTransfer;
      let paidCard = activeTab.paidCard;

      // Convenience: if cashier left paid fields at 0 on POS save/print, assume exact cash payment
      if (!isOrderChannelOnline && paidCash === 0 && paidTransfer === 0 && paidCard === 0) {
        paidCash = totals.payable;
      }
      if (!isOrderChannelOnline && paidCash + paidTransfer + paidCard < totals.payable && !activeTab.customer) {
        flash('err', 'Vui lòng chọn khách hàng để ghi công nợ hoặc nhập đủ tiền khách đưa.');
        return;
      }

      const clientOrderId = crypto.randomUUID();
      const createdAtIso = new Date().toISOString();
      const orderChannel: 'pos' | 'online' = isOrderChannelOnline ? 'online' : 'pos';
      const workflowStatus: 'ordered' | 'completed' = isOrderChannelOnline ? 'ordered' : 'completed';

      const basePayload = {
        customer_id: activeTab.customer?.id ?? null,
        items: activeTab.items.map((it) => ({
          product_id: it.product.id,
          unit_id: it.unit.id,
          quantity: it.quantity,
          unit_price: it.unit_price,
          discount_amount: getLineDiscountAmount(it),
        })),
        discount_amount: activeTab.orderDiscount,
        points_used: activeTab.pointsUsed,
        paid_cash: paidCash,
        paid_transfer: paidTransfer,
        paid_card: paidCard,
        notes: activeTab.notes,
        order_channel: orderChannel,
        workflow_status: workflowStatus,
        client_order_id: clientOrderId,
      };

      const applyLocalStockDelta = async () => {
        if (isOrderChannelOnline) return;
        const deltas = activeTab.items.map((it) => ({
          product_id: it.product.id,
          delta_base_qty: -Number((it.quantity * it.unit.conversion_rate).toFixed(4)),
        }));
        const updatedProducts = await adjustCachedProductStocks(deltas);
        if (updatedProducts.length > 0) {
          setAllCachedProducts(updatedProducts);
        }
      };

      const saveAsOfflineOrder = async () => {
        const localOrderCode = await nextOfflineOrderCode();
        const totalPaid = paidCash + paidTransfer + paidCard;
        const changeAmount =
          workflowStatus === 'completed' && totalPaid >= totals.payable
            ? totalPaid - totals.payable
            : 0;
        const debtAmount =
          workflowStatus === 'completed'
            ? Math.max(0, totals.payable - totalPaid)
            : Math.max(0, totals.payable - totalPaid);
        const pointsEarned =
          workflowStatus === 'completed' && activeTab.customer && pointsEarnRate > 0
            ? Math.floor(totals.payable / pointsEarnRate)
            : 0;

        const offlinePayload: OfflineOrderPayload = {
          ...basePayload,
          offline_created_at: createdAtIso,
          offline_order_code: localOrderCode,
        };

        const receiptSnapshot = buildOfflineOrderDetail({
          clientOrderId,
          localOrderCode,
          createdAt: createdAtIso,
          user,
          customer: activeTab.customer,
          items: activeTab.items.map((it) => ({
            product: it.product,
            unit: it.unit,
            quantity: it.quantity,
            unit_price: it.unit_price,
            discount_amount: getLineDiscountAmount(it),
          })),
          subtotal: totals.subtotal,
          orderDiscount: totals.orderDiscount,
          pointsUsed: activeTab.pointsUsed,
          pointsDiscount: totals.pointsDiscount,
          vatAmount: totals.vat,
          totalAmount: totals.payable,
          paidCash,
          paidTransfer,
          paidCard,
          changeAmount,
          debtAmount,
          pointsEarned,
          notes: activeTab.notes,
          orderChannel,
          workflowStatus,
          vatIncluded,
        });

        await putOfflineOrder({
          client_order_id: clientOrderId,
          local_order_code: localOrderCode,
          payload: offlinePayload,
          receipt_snapshot: receiptSnapshot,
          status: 'pending',
          error_message: '',
          retry_count: 0,
          created_at: createdAtIso,
          last_attempt_at: null,
        });

        await applyLocalStockDelta();
        await refreshOfflineQueue();

        flash(
          'ok',
          `Đã lưu đơn tạm ${localOrderCode} (Offline) — sẽ tự động đồng bộ khi có mạng.`
        );
        if (posEinvoiceEnabled && issueEinvoiceOnCheckout) {
          setIssueEinvoiceOnCheckout(false);
        }
        if (mode === 'print') {
          setReceiptOrder(receiptSnapshot);
        }
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTab.id ? { ...makeTab(t.label), id: t.id } : t
          )
        );
        searchInputRef.current?.focus();
      };

      setSubmitting(true);
      try {
        if (!isOnlineRef.current) {
          await saveAsOfflineOrder();
          return;
        }
        const res = await apiFetch<{ order: OrderDetail; message: string }>('/api/orders', {
          method: 'POST',
          body: JSON.stringify(basePayload),
        });
        let finalOrder = res.order;
        let finalMsg = res.message;
        if (!isOrderChannelOnline && posEinvoiceEnabled && issueEinvoiceOnCheckout) {
          try {
            const einvRes = await apiFetch<{ order: OrderDetail; message: string }>(
              `/api/orders/${res.order.id}/einvoice`,
              { method: 'POST' }
            );
            finalOrder = einvRes.order;
            finalMsg = `${res.message} ${einvRes.message}`;
            flash('ok', finalMsg);
          } catch (einvErr) {
            const einvMsg = einvErr instanceof ApiError ? einvErr.message : 'Chưa thể phát hành HĐĐT.';
            flash('err', `Đã lưu đơn ${res.order.order_code}, nhưng lỗi HĐĐT: ${einvMsg}`);
          }
          setIssueEinvoiceOnCheckout(false);
        } else {
          flash('ok', finalMsg);
        }
        if (mode === 'print') {
          setReceiptOrder(finalOrder);
        }
        // Reset current tab
        setTabs((prev) =>
          prev.map((t) =>
            t.id === activeTab.id ? { ...makeTab(t.label), id: t.id } : t
          )
        );
        await applyLocalStockDelta();
        void loadCatalog();
        void loadShift();
        searchInputRef.current?.focus();
      } catch (err) {
        if (isNetworkError(err)) {
          setIsOnline(false);
          try {
            await saveAsOfflineOrder();
          } catch {
            flash('err', 'Mất kết nối mạng và không thể lưu đơn vào bộ nhớ đệm trình duyệt.');
          }
        } else {
          flash('err', err instanceof ApiError ? err.message : 'Lưu hóa đơn thất bại.');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [
      activeTab,
      flash,
      issueEinvoiceOnCheckout,
      loadCatalog,
      loadShift,
      pointsEarnRate,
      posEinvoiceEnabled,
      refreshOfflineQueue,
      totals,
      user,
      vatIncluded,
    ]
  );

  // Keyboard Shortcuts F2 / F4 / F7 / F8 / F9 / F10 / Ctrl+F9
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (!isOnlineRef.current) {
          flash('err', 'Cần có kết nối Internet để tạo mới khách hàng.');
          return;
        }
        setShowQuickCust(true);
      } else if (e.key === 'F7') {
        e.preventDefault();
        setShowPromoPop((v) => !v);
      } else if (e.key === 'F8') {
        e.preventDefault();
        setCheckoutExpanded(true);
        cashInputRef.current?.focus();
        cashInputRef.current?.select();
      } else if (e.key === 'F9' && e.ctrlKey) {
        e.preventDefault();
        void handleCheckout('online');
      } else if (e.key === 'F9') {
        e.preventDefault();
        void handleCheckout('save');
      } else if (e.key === 'F10') {
        e.preventDefault();
        void handleCheckout('print');
      } else if (e.key === 'Escape') {
        if (showQuickCust || reportModalOpen || returnModalOpen || shiftModalMode || receiptOrder || syncModalOpen) {
          return;
        }
        setDiscountPopover(null);
        focusSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flash, focusSearch, handleCheckout, receiptOrder, reportModalOpen, returnModalOpen, shiftModalMode, showQuickCust, syncModalOpen]);

  // Global barcode scanner capture when focus is not inside a text/form input
  useEffect(() => {
    const anyOverlayOpen =
      showQuickCust ||
      reportModalOpen ||
      returnModalOpen ||
      Boolean(shiftModalMode) ||
      Boolean(receiptOrder) ||
      Boolean(discountPopover) ||
      syncModalOpen ||
      showPromoPop ||
      showSplitPay;

    const onCaptureKey = (e: KeyboardEvent) => {
      if (anyOverlayOpen) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key.length !== 1 || e.key === ' ') return;

      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        active?.isContentEditable
      ) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      searchHandleRef.current?.receiveExternalChar(e.key);
    };

    window.addEventListener('keydown', onCaptureKey, { capture: true });
    return () => window.removeEventListener('keydown', onCaptureKey, { capture: true });
  }, [
    discountPopover,
    receiptOrder,
    reportModalOpen,
    returnModalOpen,
    shiftModalMode,
    showPromoPop,
    showQuickCust,
    showSplitPay,
    syncModalOpen,
  ]);

  function addNewTab() {
    const t = makeTab(`#${tabs.length + 1}`);
    setTabs((prev) => [...prev, t]);
    setActiveTabId(t.id);
    focusSearch();
  }

  function removeCurrentTab() {
    if (tabs.length <= 1) {
      patchActive((t) => ({ ...makeTab(t.label), id: t.id }));
      focusSearch();
      return;
    }
    const idx = tabs.findIndex((t) => t.id === activeTab.id);
    const next = tabs.filter((t) => t.id !== activeTab.id);
    setTabs(next);
    setActiveTabId(next[Math.max(0, idx - 1)].id);
    focusSearch();
  }

  const vietQrUrl =
    store?.bank_code && store?.bank_account
      ? `https://img.vietqr.io/image/${encodeURIComponent(store.bank_code)}-${encodeURIComponent(
          store.bank_account
        )}-compact2.png?amount=${Math.max(
          0,
          (activeTab?.paidTransfer || totals.payable)
        )}&addInfo=${encodeURIComponent(`Thanh toan ${store.store_name}`)}&accountName=${encodeURIComponent(
          store.bank_owner || ''
        )}`
      : '';

  const totalGridPages = Math.max(1, Math.ceil(gridTotal / gridLimit));
  const failedOfflineCount = useMemo(
    () => offlineOrders.filter((o) => o.status === 'failed').length,
    [offlineOrders]
  );

  const requireOnlineForAction = useCallback(
    (actionName: string): boolean => {
      if (!isOnlineRef.current) {
        flash('err', `Cần có kết nối Internet để sử dụng tính năng "${actionName}".`);
        return false;
      }
      return true;
    },
    [flash]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#f4f4f4] text-[13px]">
      {/* Suno POS Top Navbar (45px, #0b87c9) */}
      <header className="h-[45px] bg-[#0b87c9] text-white px-3 flex items-center justify-between gap-2 shrink-0 shadow-xs z-30">
        <div className="w-[330px] max-w-[45%] shrink-0">
          <ProductSearchInput
            inputRef={searchInputRef}
            handleRef={searchHandleRef}
            localCatalog={hasLocalCatalog ? allCachedProducts : catalog}
            preferLocalCache={hasLocalCatalog}
            offlineOnly={!isOnline}
            mode="pos"
            autoFocus
            autoSelectSingle
            onSelect={(prod, unit) => addProductToCart(prod, unit)}
            placeholder="Nhập mã barcode hoặc tên hàng hóa (F2)"
            inputClassName="w-full pl-9 pr-14 h-[32px] py-1 rounded-[3px] border border-white/80 bg-white text-[13px] text-[#393939] placeholder:text-[#999999] caret-[#393939] focus:outline-none focus:ring-2 focus:ring-[#ffb752]/60"
          />
        </div>

        <nav className="hidden md:flex flex-1 items-center justify-center gap-2.5 text-[13px] shrink-0">
          <button
            type="button"
            onClick={() => {
              if (!requireOnlineForAction('Báo cáo')) return;
              setReportModalOpen(true);
            }}
            className="hover:underline text-white bg-transparent border-0 cursor-pointer font-normal p-0"
          >
            Báo cáo
          </button>
          <span className="text-white/80">|</span>
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline text-white no-underline cursor-pointer font-normal"
          >
            Quản lý
          </a>
          <span className="text-white/80">|</span>
          <button
            type="button"
            onClick={() => {
              if (!requireOnlineForAction('Nhập trả')) return;
              setReturnModalOpen(true);
            }}
            className="hover:underline text-white bg-transparent border-0 cursor-pointer font-normal p-0"
          >
            Nhập trả
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0 text-[12.5px]">
          {/* Suno-style Cloud Sync Button + Badge */}
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            title={
              offlineOrders.length > 0
                ? `${offlineOrders.length} hóa đơn Offline chờ đồng bộ (bấm để xem)`
                : lastSyncedAt
                ? 'Tất cả đơn đã đồng bộ — bấm để quản lý cache Offline'
                : 'Đồng bộ dữ liệu Offline'
            }
            className="relative h-[30px] w-[36px] rounded-[3px] bg-white/15 hover:bg-white/25 border border-white/30 flex items-center justify-center text-white cursor-pointer transition-colors"
          >
            {syncingCatalog || syncingOrders ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : isOnline ? (
              <Cloud className="w-4 h-4" />
            ) : (
              <CloudOff className="w-4 h-4 text-[#ffe08a]" />
            )}
            <span
              className={`absolute -top-1.5 -right-2 min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-bold flex items-center justify-center leading-none border border-white shadow-xs ${
                failedOfflineCount > 0
                  ? 'bg-[#d9534f] text-white'
                  : offlineOrders.length > 0
                  ? 'bg-[#f0ad4e] text-[#222]'
                  : 'bg-[#5cb85c] text-white'
              }`}
            >
              {offlineOrders.length}
            </span>
          </button>

          {isOnline ? (
            <span
              title="Trực tuyến"
              className="hidden sm:inline-flex items-center gap-1 text-[#b7f5b0]"
            >
              <Signal className="w-4 h-4" />
            </span>
          ) : (
            <span
              title="Đang mất mạng — Chế độ bán Offline"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f0ad4e] text-[#222] font-semibold text-[11px]"
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}

          <div className="hidden lg:flex items-center gap-1.5">
            <span className="opacity-90">Cửa hàng</span>
            <span className="h-[26px] px-2 rounded-[2px] bg-white text-[#393939] inline-flex items-center font-medium text-[12px] max-w-[140px] truncate">
              {store?.store_name ?? 'HÂN AN - MART'}
            </span>
          </div>

          <div className="relative border-l border-white/25 pl-2">
            <button
              type="button"
              onClick={() => setUserMenuOpen((v) => !v)}
              className="text-left leading-tight text-white cursor-pointer bg-transparent border-0 flex items-center gap-1"
            >
              <span>
                <span className="block text-[10.5px] opacity-90">Xin chào,</span>
                <span className="font-semibold max-w-[100px] truncate block">{user?.full_name}</span>
              </span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setUserMenuOpen(false)} />
                <div className="absolute right-0 mt-1.5 w-44 bg-white text-[#393939] border border-[#ccc] shadow-lg rounded-[2px] py-1 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (!requireOnlineForAction(currentShift ? 'Kết ca làm việc' : 'Mở ca làm việc')) return;
                      setShiftModalMode(currentShift ? 'close' : 'open');
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white cursor-pointer"
                  >
                    {currentShift ? 'Kết ca làm việc' : 'Mở ca làm việc'}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#428bca] hover:text-white cursor-pointer"
                  >
                    Về trang Quản lý
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      navigate('/login');
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[#d15b47] hover:text-white cursor-pointer"
                  >
                    Thoát
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Offline status banner */}
      {!isOnline && (
        <div className="bg-[#fff3cd] border-b border-[#ffeeba] text-[#856404] px-3 py-1 text-[12px] flex items-center justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              <strong>Đang mất kết nối Internet</strong> — Chế độ bán hàng Offline đang hoạt động (dữ liệu từ bộ nhớ đệm). Đơn hàng sẽ tự động đồng bộ khi có mạng.
            </span>
          </span>
          {offlineOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="underline font-semibold whitespace-nowrap cursor-pointer bg-transparent border-0 text-[#856404] p-0"
            >
              Xem {offlineOrders.length} đơn chờ
            </button>
          )}
        </div>
      )}

      {/* Toast message */}
      {toast && (
        <div
          className={`fixed top-[52px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-[3px] shadow-md text-white text-[13px] font-medium ${
            toast.type === 'ok' ? 'bg-[#5cb85c]' : 'bg-[#d9534f]'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main 2-column POS Workspace: Left 42% Cart+Checkout / Right 58% Grid */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Multi-bill Tabs + Cart Table + Pinned Checkout Box */}
        <div className="w-full lg:w-[44%] xl:w-[42%] flex flex-col bg-white border-r border-[#ccc] min-h-0">
          {/* Bill Tabs Bar */}
          <div className="flex items-end justify-between bg-white border-b border-[#d5d5d5] px-2 pt-2 shrink-0">
            <div className="flex items-end overflow-x-auto">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTab?.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTabId(tab.id);
                      focusSearch();
                    }}
                    className={`min-w-[84px] h-[42px] px-4 text-[15px] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap border border-[#d5d5d5] transition-colors ${
                      isActive
                        ? 'bg-white text-[#393939] font-semibold border-t-[3px] border-t-[#0b87c9] border-b-white rounded-t-[2px] -mb-px z-10'
                        : 'bg-[#f9f9f9] text-[#555] font-normal hover:bg-white border-b-0 -ml-px first:ml-0'
                    }`}
                  >
                    {isActive && (
                      <Bookmark className="w-4 h-4 text-[#f89406] fill-[#f89406] shrink-0" />
                    )}
                    <span>{tab.label}</span>
                    {tab.items.length > 0 && (
                      <span className="text-[12px] text-[#0b87c9] font-semibold">
                        ({tab.items.length})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 pb-1.5 shrink-0 pl-2">
              <button
                type="button"
                onClick={removeCurrentTab}
                title="Đóng tab hiện tại"
                className="w-[34px] h-[34px] bg-[#c5c5c5] hover:bg-[#b0b0b0] text-white font-bold rounded-[3px] flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={addNewTab}
                title="Thêm hóa đơn mới"
                className="w-[34px] h-[34px] bg-[#ffb752] hover:bg-[#e59729] text-white font-bold rounded-[3px] flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Cart Table */}
          <div ref={cartTableRef} className="flex-1 overflow-y-auto min-h-0">
            <table className="suno-table">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Hàng hóa</th>
                  <th className="w-[68px] text-center">SL</th>
                  <th className="w-[125px] text-right">Đơn giá</th>
                  <th className="w-[96px] text-right">Thành tiền</th>
                  <th className="w-[42px]" />
                </tr>
              </thead>
              <tbody>
                {(activeTab?.items ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-[#999] py-16">
                      Quét mã vạch (F2) hoặc nhấn chọn sản phẩm bên phải để thêm vào hóa đơn.
                    </td>
                  </tr>
                ) : (
                  activeTab!.items.map((it) => {
                    const perUnitDisc = getPerUnitDiscount(it);
                    const effectivePrice = getEffectiveUnitPrice(it);
                    const lineDiscount = getLineDiscountAmount(it);
                    const lineTotal = Math.max(
                      0,
                      Math.round(it.unit_price * it.quantity) - lineDiscount
                    );
                    const isPopoverOpen = discountPopover?.itemKey === it.key;
                    return (
                      <tr
                        key={it.key}
                        className={
                          isPopoverOpen
                            ? 'bg-[#fef9c3]'
                            : 'bg-[#fefce8]/60 hover:bg-[#fef9c3]/70'
                        }
                      >
                        <td>
                          <div className="font-semibold text-[#333] leading-tight">
                            {it.product.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[11.5px] text-[#777]">
                            <span>{it.product.sku}</span>
                            {it.product.units.length > 1 ? (
                              <select
                                value={it.unit.id}
                                onChange={(e) => {
                                  const nextU = it.product.units.find((u) => u.id === e.target.value);
                                  if (!nextU) return;
                                  patchActive((t) => ({
                                    ...t,
                                    items: t.items.map((x) =>
                                      x.key === it.key
                                        ? {
                                            ...x,
                                            unit: nextU,
                                            original_price: nextU.sell_price,
                                            unit_price: nextU.sell_price,
                                            discount_mode: 'vnd',
                                            discount_value: 0,
                                            discount_amount: 0,
                                          }
                                        : x
                                    ),
                                  }));
                                  e.currentTarget.blur();
                                  focusSearch();
                                }}
                                className="border border-[#d5d5d5] rounded-[2px] px-1 text-[11px] bg-white"
                              >
                                {it.product.units.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.unit_name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span>({it.unit.unit_name})</span>
                            )}
                          </div>
                        </td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            data-pos-qty-input={it.key}
                            value={it.quantity}
                            onFocus={(e) => {
                              resetQtyScan();
                              e.currentTarget.select();
                            }}
                            onBlur={() => {
                              if (!qtyScanRef.current.isScannerBurst) {
                                resetQtyScan();
                              }
                            }}
                            onWheel={(e) => e.currentTarget.blur()}
                            onKeyDown={(e) => {
                              if (e.ctrlKey || e.altKey || e.metaKey) return;
                              const tr = qtyScanRef.current;
                              const now = performance.now();
                              const gap = now - tr.lastKeyTime;

                              if (e.key === 'Escape') {
                                e.preventDefault();
                                if (tr.itemKey === it.key && tr.isScannerBurst) {
                                  restoreItemQty(it.key, tr.qtyBeforeBurst);
                                }
                                resetQtyScan();
                                e.currentTarget.blur();
                                focusSearch();
                                return;
                              }

                              if (e.key === 'Enter' || e.key === 'Tab') {
                                const looksLikeScan =
                                  tr.itemKey === it.key &&
                                  (tr.isScannerBurst ||
                                    (tr.chars.length >= 5 &&
                                      gap <= 150 &&
                                      (now - tr.startTime) / tr.chars.length <= 85) ||
                                    (tr.chars.length >= 6 && gap <= 250));
                                if (looksLikeScan) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  flushQtyScannerBurst(e.currentTarget);
                                  return;
                                }
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  resetQtyScan();
                                  e.currentTarget.blur();
                                  focusSearch();
                                  return;
                                }
                                resetQtyScan();
                                return;
                              }

                              if (e.key.length > 1) {
                                resetQtyScan();
                                return;
                              }

                              if (tr.itemKey !== it.key || tr.chars.length === 0 || gap > 120) {
                                if (tr.flushTimer) {
                                  clearTimeout(tr.flushTimer);
                                  tr.flushTimer = null;
                                }
                                const liveQty =
                                  activeTabRef.current?.items.find((x) => x.key === it.key)
                                    ?.quantity ?? it.quantity;
                                tr.itemKey = it.key;
                                tr.qtyBeforeBurst = liveQty;
                                tr.chars = e.key;
                                tr.startTime = now;
                                tr.lastKeyTime = now;
                                tr.fastCount = 0;
                                tr.isScannerBurst = false;
                                return;
                              }

                              tr.chars += e.key;
                              tr.lastKeyTime = now;
                              if (gap <= 80) {
                                tr.fastCount++;
                              }
                              if (!tr.isScannerBurst && tr.chars.length >= 4 && tr.fastCount >= 3) {
                                tr.isScannerBurst = true;
                                restoreItemQty(it.key, tr.qtyBeforeBurst);
                              }
                              if (tr.isScannerBurst) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (tr.flushTimer) {
                                  clearTimeout(tr.flushTimer);
                                  tr.flushTimer = null;
                                }
                                if (tr.chars.length >= 6) {
                                  const targetInput = e.currentTarget;
                                  tr.flushTimer = setTimeout(() => {
                                    flushQtyScannerBurst(targetInput);
                                  }, 140);
                                }
                              }
                            }}
                            onChange={(e) => {
                              if (
                                qtyScanRef.current.isScannerBurst &&
                                qtyScanRef.current.itemKey === it.key
                              ) {
                                return;
                              }
                              const val = Math.max(0.01, Number(e.target.value) || 0.01);
                              patchActive((t) => ({
                                ...t,
                                items: t.items.map((x) =>
                                  x.key === it.key ? { ...x, quantity: val } : x
                                ),
                              }));
                            }}
                            className="w-[56px] h-[26px] border border-[#d5d5d5] rounded-[2px] bg-white text-center text-[12.5px] px-1"
                          />
                        </td>
                        <td className="text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => openItemDiscountPopover(it.key, e.currentTarget)}
                              className="text-right cursor-pointer bg-transparent border-0 p-0 leading-tight"
                              title="Chỉnh giá / Giảm giá"
                            >
                              <div className="text-[13px] font-medium text-[#333] hover:text-[#0b87c9]">
                                {formatMoney(effectivePrice)}
                              </div>
                              {perUnitDisc > 0 && (
                                <div className="text-[11px] text-[#999] line-through">
                                  {formatMoney(it.unit_price)}
                                </div>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => openItemDiscountPopover(it.key, e.currentTarget)}
                              className={`w-[30px] h-[30px] rounded-[3px] text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                perUnitDisc > 0
                                  ? 'bg-[#0b87c9] hover:bg-[#086fa6]'
                                  : 'bg-[#6fb3e0] hover:bg-[#4f99c6]'
                              }`}
                              title="Giảm giá sản phẩm"
                            >
                              <Gift className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                        <td className="text-right font-bold">{formatMoney(lineTotal)}</td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setDiscountPopover((prev) => (prev?.itemKey === it.key ? null : prev));
                              patchActive((t) => ({
                                ...t,
                                items: t.items.filter((x) => x.key !== it.key),
                              }));
                              focusSearch();
                            }}
                            className="w-[28px] h-[28px] rounded-[3px] bg-[#d15b47] hover:bg-[#b74635] text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                            title="Xóa dòng"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pinned Bottom Gray Checkout Box */}
          <div className="bg-[#efefef] border-t border-[#ccc] p-2 shrink-0">
            <div className="flex gap-2">
              {/* Left Vertical Control Buttons */}
              <div className="w-[88px] shrink-0 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => setCheckoutExpanded((v) => !v)}
                  className="h-[26px] bg-[#dcdcdc] hover:bg-[#cfcfcf] rounded-[2px] flex items-center justify-center text-[#555] cursor-pointer"
                  title="Thu gọn / Mở rộng"
                >
                  {checkoutExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOrderInfo((v) => !v)}
                  className="suno-btn suno-btn-primary w-full h-[36px] text-[12px] px-1"
                >
                  TT hóa đơn
                </button>
                <button
                  type="button"
                  onClick={() => setShowNoteInput((v) => !v)}
                  className="suno-btn suno-btn-primary w-full h-[36px] text-[12px] px-1"
                >
                  Ghi chú
                </button>
              </div>

              {/* Right Summary Fields */}
              <div className="flex-1 min-w-0 space-y-1">
                {checkoutExpanded && (
                  <>
                    {/* Customer search + quick add */}
                    <div className="relative flex gap-1">
                      <input
                        ref={customerInputRef}
                        type="text"
                        value={activeTab?.customer ? `${activeTab.customer.name} (${activeTab.customer.phone || activeTab.customer.code})` : customerQuery}
                        onFocus={() => setShowCustDropdown(true)}
                        onBlur={() => setTimeout(() => setShowCustDropdown(false), 180)}
                        onChange={(e) => {
                          if (activeTab?.customer) {
                            patchActive((t) => ({ ...t, customer: null, pointsUsed: 0 }));
                          }
                          setCustomerQuery(e.target.value);
                          setShowCustDropdown(true);
                        }}
                        placeholder="Nhập tên/mã hoặc SĐT để tìm kiếm KH"
                        className="suno-input flex-1 h-[30px] text-[12.5px]"
                      />
                      {activeTab?.customer && (
                        <button
                          type="button"
                          onClick={() => {
                            patchActive((t) => ({ ...t, customer: null, pointsUsed: 0 }));
                            focusSearch();
                          }}
                          className="px-1.5 bg-white border border-[#d5d5d5] rounded-[2px] text-[#888] hover:text-red-500 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!requireOnlineForAction('Tạo mới khách hàng')) return;
                          setShowQuickCust(true);
                        }}
                        className="h-[30px] px-2 rounded-[2px] bg-[#c5c5c5] hover:bg-[#b0b0b0] text-white flex items-center justify-center cursor-pointer border-0"
                        title="Tạo mới khách hàng (F4)"
                      >
                        <Users className="w-3.5 h-3.5" />
                      </button>

                      {showCustDropdown && (customerResults.length > 0 || customerQuery.trim().length > 0) && (
                        <div className="absolute left-0 right-8 top-[31px] bg-white border border-[#ccc] shadow-lg z-30 max-h-48 overflow-y-auto">
                          {customerResults.length === 0 ? (
                            <div className="px-2.5 py-2 text-[12px] text-[#777]">
                              Không tìm thấy kết quả phù hợp
                            </div>
                          ) : (
                            customerResults.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onMouseDown={() => {
                                  patchActive((t) => ({ ...t, customer: c }));
                                  setCustomerQuery('');
                                  setShowCustDropdown(false);
                                  focusSearch();
                                }}
                                className="w-full text-left px-2.5 py-1.5 hover:bg-[#eef5fb] border-b border-[#f0f0f0] text-[12px] cursor-pointer"
                              >
                                <div className="font-semibold">{c.name}</div>
                                <div className="text-[#777]">
                                  {c.phone || c.code} • Điểm: {c.points} • Nợ: {formatMoney(c.debt)}
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {showNoteInput && (
                      <input
                        type="text"
                        value={activeTab?.notes ?? ''}
                        onChange={(e) => patchActive((t) => ({ ...t, notes: e.target.value }))}
                        placeholder="Nhập ghi chú đơn hàng..."
                        className="suno-input w-full h-[28px] text-[12px]"
                      />
                    )}

                    {showOrderInfo && (
                      <div className="bg-white border border-[#ddd] rounded-[2px] px-2 py-1 text-[11.5px] text-[#555] flex flex-wrap justify-between gap-2">
                        <span>VAT: <strong>{formatMoney(totals.vat)} đ</strong> ({vatIncluded ? 'đã gồm' : 'cộng thêm'})</span>
                        <span>Ca: <strong>{currentShift ? 'Đang mở' : 'Chưa mở'}</strong></span>
                        {activeTab?.customer && (
                          <span>Điểm thưởng dự kiến: <strong>+{totals.earnPoints}</strong></span>
                        )}
                      </div>
                    )}

                    <div className="flex justify-between items-center text-[13px] pt-0.5">
                      <span>Tiền hàng:</span>
                      <span className="font-semibold">{formatMoney(totals.subtotal)}</span>
                    </div>

                    <div className="flex justify-between items-center text-[13px] relative">
                      <span>Giảm giá:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#d15b47]">
                          {formatMoney(totals.orderDiscount + totals.pointsDiscount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowPromoPop((v) => !v)}
                          className="w-[24px] h-[24px] rounded-[2px] bg-[#6fb3e0] text-white flex items-center justify-center cursor-pointer"
                          title="Giảm giá / Khuyến mãi / Đổi điểm (F7)"
                        >
                          <Gift className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {showPromoPop && (
                        <div className="absolute right-0 bottom-7 w-[270px] bg-white border border-[#999] shadow-xl rounded-[2px] p-3 z-40 space-y-2.5 text-[12.5px]">
                          <div className="flex justify-between items-center font-bold border-b pb-1">
                            <span>Giảm giá / Điểm thưởng</span>
                            <button type="button" onClick={() => setShowPromoPop(false)} className="cursor-pointer">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div>
                            <label className="block mb-1 font-medium">Giảm giá đơn (VNĐ)</label>
                            <input
                              type="number"
                              min={0}
                              value={activeTab?.orderDiscount ?? 0}
                              onChange={(e) =>
                                patchActive((t) => ({
                                  ...t,
                                  orderDiscount: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="suno-input w-full h-[28px]"
                            />
                          </div>
                          {activeTab?.customer && (
                            <div>
                              <label className="block mb-1 font-medium">
                                Dùng điểm (còn {activeTab.customer.points} đ • 1 điểm = {formatMoney(pointsRedeemValue)}đ)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={activeTab.customer.points}
                                value={activeTab?.pointsUsed ?? 0}
                                onChange={(e) =>
                                  patchActive((t) => ({
                                    ...t,
                                    pointsUsed: Math.min(
                                      t.customer?.points ?? 0,
                                      Math.max(0, Number(e.target.value) || 0)
                                    ),
                                  }))
                                }
                                className="suno-input w-full h-[28px]"
                              />
                            </div>
                          )}
                          {promotions.length > 0 && (
                            <div>
                              <div className="font-medium mb-1">CTKM đang chạy:</div>
                              <div className="space-y-1 max-h-24 overflow-y-auto">
                                {promotions.map((pr) => (
                                  <button
                                    key={pr.id}
                                    type="button"
                                    onClick={() => {
                                      const disc =
                                        pr.promo_type === 'percent'
                                          ? Math.round((totals.subtotal * pr.value) / 100)
                                          : pr.value;
                                      patchActive((t) => ({ ...t, orderDiscount: disc }));
                                      setShowPromoPop(false);
                                    }}
                                    className="w-full text-left px-2 py-1 bg-[#f5f9fc] hover:bg-[#dbeffe] rounded-[2px] border border-[#cde3f4] cursor-pointer"
                                  >
                                    {pr.name} ({pr.promo_type === 'percent' ? `-${pr.value}%` : `-${formatMoney(pr.value)}đ`})
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div className="flex justify-between items-center py-0.5">
                  <span className="font-bold text-[14px]">Thanh toán:</span>
                  <span className="text-[22px] font-bold text-[#f2ae43] leading-none">
                    {formatMoney(totals.payable)}
                  </span>
                </div>

                {checkoutExpanded && (
                  <>
                    <div className="flex justify-between items-center gap-2 relative">
                      <span className="text-[13px]">Khách đưa:</span>
                      <div className="flex items-center gap-1">
                        <input
                          ref={cashInputRef}
                          type="number"
                          min={0}
                          value={activeTab?.paidCash ?? 0}
                          onChange={(e) =>
                            patchActive((t) => ({
                              ...t,
                              paidCash: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="suno-input w-[115px] h-[28px] text-right font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSplitPay((v) => !v)}
                          className="w-[28px] h-[28px] rounded-[2px] bg-[#428bca] text-white flex items-center justify-center cursor-pointer"
                          title="Thanh toán đa phương thức (Tiền mặt / Thẻ / CK VietQR)"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {showSplitPay && (
                        <div className="absolute right-0 bottom-8 w-[300px] bg-white border border-[#999] shadow-xl rounded-[2px] p-3 z-40 space-y-2 text-[12.5px]">
                          <div className="flex justify-between items-center font-bold border-b pb-1">
                            <span>Thanh toán đa hình thức</span>
                            <button type="button" onClick={() => setShowSplitPay(false)} className="cursor-pointer">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Tiền mặt:</span>
                            <input
                              type="number"
                              min={0}
                              value={activeTab?.paidCash ?? 0}
                              onChange={(e) =>
                                patchActive((t) => ({
                                  ...t,
                                  paidCash: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="suno-input w-[130px] h-[28px] text-right"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Thẻ:</span>
                            <input
                              type="number"
                              min={0}
                              value={activeTab?.paidCard ?? 0}
                              onChange={(e) =>
                                patchActive((t) => ({
                                  ...t,
                                  paidCard: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="suno-input w-[130px] h-[28px] text-right"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Chuyển khoản (CK):</span>
                            <input
                              type="number"
                              min={0}
                              value={activeTab?.paidTransfer ?? 0}
                              onChange={(e) =>
                                patchActive((t) => ({
                                  ...t,
                                  paidTransfer: Math.max(0, Number(e.target.value) || 0),
                                }))
                              }
                              className="suno-input w-[130px] h-[28px] text-right"
                            />
                          </div>
                          {vietQrUrl && (
                            <div className="text-center pt-1 border-t">
                              {isOnline && !splitQrFailed ? (
                                <>
                                  <div className="text-[11px] text-[#707070] mb-1">Quét mã VietQR để chuyển khoản:</div>
                                  <img
                                    src={vietQrUrl}
                                    alt="VietQR"
                                    onError={() => setSplitQrFailed(true)}
                                    className="w-[160px] h-[160px] mx-auto border border-[#eee] object-contain"
                                  />
                                </>
                              ) : (
                                <div className="bg-[#f5f9fc] border border-dashed border-[#0b87c9] rounded-[2px] p-2 text-[11.5px] text-[#333] space-y-0.5">
                                  <div className="font-semibold text-[#2b7dbc]">Thông tin chuyển khoản</div>
                                  <div>Ngân hàng: <strong>{store?.bank_code}</strong></div>
                                  <div>Số TK: <strong>{store?.bank_account}</strong></div>
                                  {store?.bank_owner && <div>Chủ TK: <strong>{store.bank_owner}</strong></div>}
                                  <div className="text-[10.5px] text-[#707070]">(Không tải được ảnh VietQR khi Offline)</div>
                                </div>
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              patchActive((t) => ({
                                ...t,
                                paidCash: 0,
                                paidCard: 0,
                                paidTransfer: totals.payable,
                              }));
                            }}
                            className="suno-btn suno-btn-outline suno-btn-sm w-full"
                          >
                            Chuyển khoản đủ {formatMoney(totals.payable)}đ
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-between items-center text-[13px]">
                      <span>Tiền thừa:</span>
                      <span className="font-bold text-[#393939]">{formatMoney(totals.change)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {posEinvoiceEnabled && (
              <label className="flex items-center gap-1.5 text-[12.5px] text-[#2b7dbc] font-medium mt-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={issueEinvoiceOnCheckout}
                  onChange={(e) => setIssueEinvoiceOnCheckout(e.target.checked)}
                  className="accent-[#0b87c9]"
                />
                Phát hành hóa đơn điện tử sau khi thanh toán
              </label>
            )}

            {/* 4 Exact Suno Action Buttons */}
            <div className="grid grid-cols-12 gap-1.5 mt-2">
              <button
                type="button"
                onClick={() => {
                  patchActive((t) => ({ ...makeTab(t.label), id: t.id }));
                  focusSearch();
                }}
                className="col-span-2 h-[40px] rounded-[3px] bg-[#cccccc] hover:bg-[#b5b5b5] text-white font-semibold text-[13px] cursor-pointer"
              >
                HỦY
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCheckout('online')}
                className="col-span-3 h-[40px] rounded-[3px] bg-[#87b87f] hover:bg-[#6fa368] text-white font-semibold text-[13px] cursor-pointer disabled:opacity-60"
              >
                ĐẶT HÀNG
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCheckout('save')}
                className="col-span-3 h-[40px] rounded-[3px] bg-[#428bca] hover:bg-[#3071a9] text-white font-semibold text-[13px] cursor-pointer disabled:opacity-60"
              >
                LƯU (F9)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCheckout('print')}
                className="col-span-4 h-[40px] rounded-[3px] bg-[#ffb752] hover:bg-[#e59729] text-white font-bold text-[13px] cursor-pointer disabled:opacity-60"
              >
                LƯU VÀ IN (F10)
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Visual Product Catalog + Pagination + 7 Shortcut Pills */}
        <div className="flex-1 flex flex-col bg-[#f8f8f8] min-h-0 overflow-hidden">
          {/* Catalog Filter Bar */}
          <div className="px-2.5 py-2 bg-white border-b border-[#ddd] flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value);
                setGridPage(1);
                e.currentTarget.blur();
                focusSearch();
              }}
              className="suno-select h-[32px] min-w-[180px]"
            >
              <option value="">Tất cả nhóm hàng</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={(e) => {
                setSortMode('new');
                setGridPage(1);
                e.currentTarget.blur();
                focusSearch();
              }}
              className={`suno-btn h-[32px] ${sortMode === 'new' ? 'suno-btn-primary' : 'suno-btn-outline'}`}
            >
              Hàng mới
            </button>
            <button
              type="button"
              onClick={(e) => {
                setSortMode('best');
                setGridPage(1);
                e.currentTarget.blur();
                focusSearch();
              }}
              className={`suno-btn h-[32px] ${sortMode === 'best' ? 'suno-btn-primary' : 'suno-btn-outline'}`}
            >
              Bán chạy
            </button>
          </div>

          {/* Product Grid */}
          <div className="flex-1 overflow-y-auto p-2.5">
            {catalog.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-[#999] gap-2">
                <Package className="w-10 h-10 opacity-40" />
                <span>Không có sản phẩm nào trong nhóm này.</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2">
                {catalog.map((prod) => {
                  const baseUnit = prod.units.find((u) => u.is_base === 1) ?? prod.units[0];
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => addProductToCart(prod, baseUnit)}
                      className="bg-white border border-[#ddd] hover:border-[#0b87c9] rounded-[2px] p-2 text-left flex flex-col transition-colors cursor-pointer group"
                    >
                      <div className="h-[68px] w-full bg-[#f5f5f5] rounded-[2px] flex items-center justify-center mb-1.5 overflow-hidden">
                        {prod.image_url ? (
                          <img
                            src={prod.image_url}
                            alt={prod.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-7 h-7 text-[#bbb] group-hover:text-[#0b87c9]" />
                        )}
                      </div>
                      <div className="text-[12px] font-medium text-[#333] line-clamp-2 min-h-[32px] leading-tight">
                        {prod.name}
                      </div>
                      <div className="text-[11px] text-[#888] truncate mt-0.5">
                        Mã : {baseUnit?.barcode || prod.sku}
                      </div>
                      <div className="text-[12px] font-bold text-[#2b7dbc] mt-1">
                        {formatMoney(baseUnit?.sell_price)} |{' '}
                        <span className={prod.total_stock <= 0 ? 'text-[#d15b47]' : 'text-[#555]'}>
                          SL: {prod.total_stock}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Grid Pagination */}
          <div className="px-3 py-1.5 bg-white border-t border-[#ddd] flex items-center justify-between text-[12px] shrink-0">
            <div className="text-[#707070]">
              Tổng: <strong>{formatMoney(gridTotal)}</strong> hàng hóa
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={gridPage <= 1}
                onClick={(e) => {
                  setGridPage(1);
                  e.currentTarget.blur();
                  focusSearch();
                }}
                className="px-1.5 py-0.5 border border-[#ddd] rounded-[2px] disabled:opacity-40 cursor-pointer"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={gridPage <= 1}
                onClick={(e) => {
                  setGridPage((p) => Math.max(1, p - 1));
                  e.currentTarget.blur();
                  focusSearch();
                }}
                className="px-1.5 py-0.5 border border-[#ddd] rounded-[2px] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2">
                Trang <strong>{gridPage}</strong> / {totalGridPages}
              </span>
              <button
                type="button"
                disabled={gridPage >= totalGridPages}
                onClick={(e) => {
                  setGridPage((p) => Math.min(totalGridPages, p + 1));
                  e.currentTarget.blur();
                  focusSearch();
                }}
                className="px-1.5 py-0.5 border border-[#ddd] rounded-[2px] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={gridPage >= totalGridPages}
                onClick={(e) => {
                  setGridPage(totalGridPages);
                  e.currentTarget.blur();
                  focusSearch();
                }}
                className="px-1.5 py-0.5 border border-[#ddd] rounded-[2px] disabled:opacity-40 cursor-pointer"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 7 Exact Suno Bottom Keyboard Shortcut Pills */}
          <div className="px-2 py-1.5 bg-[#e6e6e6] border-t border-[#ccc] flex flex-wrap items-center gap-1.5 shrink-0">
            {[
              { label: 'Thêm hàng hóa (F2)', onClick: () => searchInputRef.current?.focus() },
              {
                label: 'Khách hàng (F4)',
                onClick: () => {
                  if (!requireOnlineForAction('Tạo mới khách hàng')) return;
                  setShowQuickCust(true);
                },
              },
              { label: 'Giảm giá (F7)', onClick: () => setShowPromoPop((v) => !v) },
              { label: 'Thu tiền (F8)', onClick: () => cashInputRef.current?.focus() },
              { label: 'Lưu (F9)', onClick: () => void handleCheckout('save') },
              { label: 'Lưu và in (F10)', onClick: () => void handleCheckout('print') },
              { label: 'Đặt hàng (Ctrl+F9)', onClick: () => void handleCheckout('online') },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={btn.onClick}
                className="h-[30px] px-2.5 rounded-[3px] bg-[#bdbdbd] hover:bg-[#999] text-white text-[12px] font-medium cursor-pointer transition-colors"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Floating Suno-style Item Discount Popover */}
      {(() => {
        if (!discountPopover) return null;
        const popoverItem = activeTab?.items.find((it) => it.key === discountPopover.itemKey);
        if (!popoverItem) return null;
        const effectivePrice = getEffectiveUnitPrice(popoverItem);
        const perUnitDisc = getPerUnitDiscount(popoverItem);
        const isPercent = popoverItem.discount_mode === 'percent';

        const updateItem = (fn: (x: CartItem) => CartItem) => {
          patchActive((t) => ({
            ...t,
            items: t.items.map((x) => {
              if (x.key !== popoverItem.key) return x;
              const next = fn(x);
              return { ...next, discount_amount: getLineDiscountAmount(next) };
            }),
          }));
        };

        return (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => {
                setDiscountPopover(null);
                focusSearch();
              }}
            />
            <div
              style={{ top: discountPopover.top, left: discountPopover.left }}
              className="fixed z-50 w-[312px] bg-white rounded-[4px] shadow-2xl border border-[#d5d5d5]"
            >
              {!discountPopover.placedAbove && (
                <div
                  style={{ left: discountPopover.arrowLeft - 8 }}
                  className="absolute -top-[8px] w-0 h-0 border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-b-[8px] border-b-[#0b87c9]"
                />
              )}
              <div className="bg-[#0b87c9] text-white h-[40px] rounded-t-[4px] flex items-center justify-center relative px-3">
                <span className="text-[16px] font-semibold">Giảm giá</span>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountPopover(null);
                    focusSearch();
                  }}
                  className="absolute right-2 w-[26px] h-[26px] rounded-[3px] bg-[#0a77b3] hover:bg-[#086294] border border-white/25 text-white flex items-center justify-center cursor-pointer"
                  title="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 text-[13.5px] text-[#555]">
                <div className="flex items-center gap-3">
                  <label className="w-[72px] shrink-0 text-[#666]">Giá mới</label>
                  <input
                    type="number"
                    min={0}
                    autoFocus
                    value={effectivePrice}
                    onChange={(e) => {
                      const nextPrice = Math.max(0, Math.round(Number(e.target.value) || 0));
                      updateItem((x) => {
                        if (nextPrice <= x.original_price) {
                          return {
                            ...x,
                            unit_price: x.original_price,
                            discount_mode: 'vnd',
                            discount_value: x.original_price - nextPrice,
                          };
                        }
                        return {
                          ...x,
                          unit_price: nextPrice,
                          discount_mode: 'vnd',
                          discount_value: 0,
                        };
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        e.preventDefault();
                        setDiscountPopover(null);
                        focusSearch();
                      }
                    }}
                    className="flex-1 h-[36px] px-2.5 border border-[#ccc] rounded-[3px] text-right text-[14px] text-[#393939] focus:outline-none focus:border-[#0b87c9]"
                  />
                </div>

                <div className="flex items-center gap-3">
                  <label className="w-[72px] shrink-0 text-[#666]">Giảm giá</label>
                  <input
                    type="number"
                    min={0}
                    max={isPercent ? 100 : popoverItem.unit_price}
                    step="any"
                    value={popoverItem.discount_value}
                    onChange={(e) => {
                      const raw = Number(e.target.value) || 0;
                      updateItem((x) => ({
                        ...x,
                        discount_value:
                          x.discount_mode === 'percent'
                            ? Math.min(100, Math.max(0, raw))
                            : Math.min(x.unit_price, Math.max(0, Math.round(raw))),
                      }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        e.preventDefault();
                        setDiscountPopover(null);
                        focusSearch();
                      }
                    }}
                    className="flex-1 min-w-0 h-[36px] px-2.5 border border-[#ccc] rounded-[3px] text-right text-[14px] text-[#393939] focus:outline-none focus:border-[#0b87c9]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      updateItem((x) => {
                        const currentDisc = getPerUnitDiscount(x);
                        if (x.discount_mode === 'vnd') {
                          const pct =
                            x.unit_price > 0
                              ? Math.min(100, Number(((currentDisc / x.unit_price) * 100).toFixed(2)))
                              : 0;
                          return { ...x, discount_mode: 'percent', discount_value: pct };
                        }
                        return { ...x, discount_mode: 'vnd', discount_value: currentDisc };
                      });
                    }}
                    title="Chuyển đổi VNĐ / %"
                    className={`relative w-[68px] h-[30px] rounded-full shrink-0 cursor-pointer transition-colors flex items-center text-white text-[11px] font-bold select-none ${
                      isPercent ? 'bg-[#0b87c9]' : 'bg-[#8b9aa3]'
                    }`}
                  >
                    {isPercent ? (
                      <>
                        <span className="pl-3.5">%</span>
                        <span className="absolute right-[3px] w-[24px] h-[24px] rounded-full bg-white shadow-sm flex items-center justify-center text-[#0b87c9] text-[9px] font-bold">
                          III
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="absolute left-[3px] w-[24px] h-[24px] rounded-full bg-white shadow-sm flex items-center justify-center text-[#8b9aa3] text-[9px] font-bold">
                          III
                        </span>
                        <span className="ml-auto pr-2.5">VNĐ</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-center gap-2 pt-1">
                  {[5, 10, 15].map((pct) => {
                    const activePct = isPercent && popoverItem.discount_value === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          updateItem((x) => ({
                            ...x,
                            discount_mode: 'percent',
                            discount_value: pct,
                          }));
                        }}
                        className={`w-[56px] h-[42px] rounded-[3px] text-white font-semibold text-[14px] cursor-pointer transition-colors ${
                          activePct
                            ? 'bg-[#0b87c9] hover:bg-[#086fa6]'
                            : 'bg-[#9eaab4] hover:bg-[#7d8d9b]'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>

                {perUnitDisc > 0 && (
                  <div className="text-center text-[11.5px] text-[#0b87c9] font-medium">
                    Đang giảm {formatMoney(perUnitDisc)} đ / {popoverItem.unit.unit_name}
                  </div>
                )}
              </div>
            </div>
          </>
        );
      })()}

      {/* Create New Customer Modal (F4) */}
      {showQuickCust && (
        <PosCreateCustomerModal
          onClose={() => {
            setShowQuickCust(false);
            focusSearch();
          }}
          onCreated={(customer) => {
            patchActive((t) => ({ ...t, customer }));
            setShowQuickCust(false);
            flash('ok', `Đã thêm khách hàng ${customer.name}`);
            focusSearch();
          }}
        />
      )}

      {/* POS Sales & Return Report Modal */}
      {reportModalOpen && (
        <PosReportModal
          onClose={() => {
            setReportModalOpen(false);
            focusSearch();
          }}
          onReprintOrder={(detail) => setReceiptOrder(detail)}
        />
      )}

      {/* POS Customer Return Modal */}
      {returnModalOpen && (
        <PosReturnModal
          onClose={() => {
            setReturnModalOpen(false);
            focusSearch();
          }}
          onSuccess={(message) => {
            setReturnModalOpen(false);
            flash('ok', message);
            void loadCatalog();
            void loadShift();
            focusSearch();
          }}
          onError={(message) => flash('err', message)}
        />
      )}

      {shiftModalMode && (
        <ShiftModal
          mode={shiftModalMode}
          currentShift={currentShift}
          onClose={() => setShiftModalMode(null)}
          onSuccess={() => {
            setShiftModalMode(null);
            void loadShift();
          }}
        />
      )}

      {syncModalOpen && (
        <PosSyncModal
          isOnline={isOnline}
          syncingCatalog={syncingCatalog}
          syncingOrders={syncingOrders}
          cachedProductsCount={allCachedProducts.length}
          cachedCustomersCount={allCachedCustomers.length}
          lastSyncedAt={lastSyncedAt}
          offlineOrders={offlineOrders}
          onSyncCatalog={(forceFull) => void runCatalogSync({ forceFull })}
          onSyncAllOrders={() => void runOrderSync()}
          onRetryOrder={(id) => void runOrderSync({ onlyClientOrderId: id })}
          onDeleteOrder={async (id) => {
            await deleteOfflineOrder(id);
            await refreshOfflineQueue();
            flash('ok', 'Đã xóa hóa đơn khỏi hàng đợi Offline.');
          }}
          onReprintOrder={(detail) => setReceiptOrder(detail)}
          onClose={() => {
            setSyncModalOpen(false);
            focusSearch();
          }}
        />
      )}

      {receiptOrder && (
        <ReceiptPrintModal
          order={receiptOrder}
          autoPrint
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
}
