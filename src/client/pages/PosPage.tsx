import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  X,
  Trash2,
  UserPlus,
  Clock,
  CreditCard,
  Banknote,
  QrCode,
  Printer,
  Minus,
  ShoppingCart,
  Award,
  Tag,
} from 'lucide-react';
import type {
  Customer,
  OrderDetail,
  ProductUnit,
  ProductWithUnits,
  Promotion,
  ShiftLiveSummary,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, formatVnd } from '../lib/api';
import ReceiptPrintModal from '../components/ReceiptPrintModal';
import ShiftModal from '../components/ShiftModal';

interface CartItem {
  key: string;
  product: ProductWithUnits;
  unit: ProductUnit;
  quantity: number;
  unit_price: number;
  discount_amount: number;
}

interface OrderTab {
  id: string;
  label: string;
  items: CartItem[];
  customer: Customer | null;
  orderDiscount: number;
  pointsUsed: number;
  paymentMethod: 'cash' | 'transfer' | 'card' | 'split';
  paidCash: number;
  paidTransfer: number;
  paidCard: number;
  notes: string;
}

let tabCounter = 1;
function createEmptyTab(): OrderTab {
  const num = tabCounter++;
  return {
    id: crypto.randomUUID(),
    label: `Đơn ${num}`,
    items: [],
    customer: null,
    orderDiscount: 0,
    pointsUsed: 0,
    paymentMethod: 'cash',
    paidCash: 0,
    paidTransfer: 0,
    paidCard: 0,
    notes: '',
  };
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1200;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      void ctx.close();
    }, 65);
  } catch {
    // ignore audio block
  }
}

export default function PosPage() {
  const { store } = useAuth();
  const vatIncluded = (store?.vat_included_in_price ?? 1) === 1;
  const pointsRedeemValue = store?.points_redeem_value ?? 1000;
  const pointsEarnRate = store?.points_earn_rate ?? 10000;

  const searchInputRef = useRef<HTMLInputElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);

  const [tabs, setTabs] = useState<OrderTab[]>(() => [createEmptyTab()]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0]?.id ?? '');

  const [catalog, setCatalog] = useState<ProductWithUnits[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [showCustomerList, setShowCustomerList] = useState(false);
  const [showQuickCustomer, setShowQuickCustomer] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');

  const [currentShift, setCurrentShift] = useState<ShiftLiveSummary | null>(null);
  const [shiftModalMode, setShiftModalMode] = useState<'open' | 'close' | null>(null);

  const [autoPrint, setAutoPrint] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [receiptOrder, setReceiptOrder] = useState<OrderDetail | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const patchActiveTab = useCallback(
    (updater: (tab: OrderTab) => OrderTab) => {
      setTabs((prev) => prev.map((t) => (t.id === activeTabId ? updater(t) : t)));
    },
    [activeTabId]
  );

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiFetch<{ products: ProductWithUnits[] }>(
        '/api/products?status=active&limit=300'
      );
      setCatalog(res.products);
    } catch {
      // ignore
    }
  }, []);

  const loadShift = useCallback(async () => {
    try {
      const res = await apiFetch<{ shift: ShiftLiveSummary | null }>('/api/shifts/current');
      setCurrentShift(res.shift);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    void loadShift();
    apiFetch<{ promotions: Promotion[] }>('/api/promotions?active_only=1')
      .then((res) => setPromotions(res.promotions))
      .catch(() => {});
    searchInputRef.current?.focus();
  }, [loadCatalog, loadShift]);

  // Customer search debounce
  useEffect(() => {
    if (!customerQuery.trim() && !showCustomerList) return;
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ customers: Customer[] }>(
          `/api/customers?q=${encodeURIComponent(customerQuery.trim())}&limit=10`
        );
        setCustomerResults(res.customers);
      } catch {
        // ignore
      }
    }, 180);
    return () => clearTimeout(t);
  }, [customerQuery, showCustomerList]);

  // Computed totals for active tab
  const totals = useMemo(() => {
    let subtotal = 0;
    let totalVat = 0;
    for (const it of activeTab.items) {
      const gross = Math.round(it.unit_price * it.quantity);
      const net = Math.max(0, gross - it.discount_amount);
      subtotal += net;
    }
    const orderDiscount = Math.min(subtotal, Math.max(0, Math.round(activeTab.orderDiscount)));
    const maxPoints = activeTab.customer?.points ?? 0;
    const safePoints = activeTab.customer
      ? Math.min(maxPoints, Math.max(0, Math.floor(activeTab.pointsUsed)))
      : 0;
    const pointsDiscount = Math.min(subtotal - orderDiscount, safePoints * pointsRedeemValue);
    const ratio = subtotal > 0 ? Math.max(0, subtotal - orderDiscount - pointsDiscount) / subtotal : 1;

    for (const it of activeTab.items) {
      if (it.product.vat_rate <= 0) continue;
      const gross = Math.round(it.unit_price * it.quantity);
      const net = Math.max(0, gross - it.discount_amount);
      const taxable = net * ratio;
      if (vatIncluded) {
        totalVat += Math.round(taxable - taxable / (1 + it.product.vat_rate / 100));
      } else {
        totalVat += Math.round((taxable * it.product.vat_rate) / 100);
      }
    }

    const totalAmount = vatIncluded
      ? Math.max(0, subtotal - orderDiscount - pointsDiscount)
      : Math.max(0, subtotal - orderDiscount - pointsDiscount + totalVat);

    const pointsEarned =
      activeTab.customer && pointsEarnRate > 0 ? Math.floor(totalAmount / pointsEarnRate) : 0;

    return { subtotal, orderDiscount, safePoints, pointsDiscount, totalVat, totalAmount, pointsEarned };
  }, [activeTab, vatIncluded, pointsRedeemValue, pointsEarnRate]);

  // Resolve effective paid amounts based on selected payment method
  const paymentAmounts = useMemo(() => {
    if (activeTab.paymentMethod === 'cash') {
      const cash = activeTab.paidCash > 0 ? activeTab.paidCash : totals.totalAmount;
      return {
        cash,
        transfer: 0,
        card: 0,
        change: Math.max(0, cash - totals.totalAmount),
        debt: 0,
      };
    }
    if (activeTab.paymentMethod === 'transfer') {
      return { cash: 0, transfer: totals.totalAmount, card: 0, change: 0, debt: 0 };
    }
    if (activeTab.paymentMethod === 'card') {
      return { cash: 0, transfer: 0, card: totals.totalAmount, change: 0, debt: 0 };
    }
    // split
    const paid = activeTab.paidCash + activeTab.paidTransfer + activeTab.paidCard;
    return {
      cash: activeTab.paidCash,
      transfer: activeTab.paidTransfer,
      card: activeTab.paidCard,
      change: Math.max(0, paid - totals.totalAmount),
      debt: Math.max(0, totals.totalAmount - paid),
    };
  }, [activeTab, totals.totalAmount]);

  function addItemToCart(product: ProductWithUnits, unit: ProductUnit) {
    setError('');
    playBeep();
    patchActiveTab((tab) => {
      const key = `${product.id}::${unit.id}`;
      const idx = tab.items.findIndex((i) => i.key === key);
      if (idx >= 0) {
        return {
          ...tab,
          items: tab.items.map((it, i) =>
            i === idx ? { ...it, quantity: Number((it.quantity + 1).toFixed(2)) } : it
          ),
        };
      }
      return {
        ...tab,
        items: [
          ...tab.items,
          {
            key,
            product,
            unit,
            quantity: 1,
            unit_price: unit.sell_price,
            discount_amount: 0,
          },
        ],
      };
    });
  }

  async function handleSearchSubmit() {
    const q = searchQuery.trim();
    if (!q) return;
    setError('');

    // 1. Try exact barcode match in local catalog
    for (const p of catalog) {
      const matched = p.units.find((u) => u.barcode === q);
      if (matched) {
        addItemToCart(p, matched);
        setSearchQuery('');
        setShowDropdown(false);
        return;
      }
    }

    // 2. Fallback to API exact barcode lookup
    try {
      const res = await apiFetch<{ product: ProductWithUnits; matched_unit: ProductUnit }>(
        `/api/products/barcode/${encodeURIComponent(q)}`
      );
      addItemToCart(res.product, res.matched_unit);
      setSearchQuery('');
      setShowDropdown(false);
      return;
    } catch {
      // Not a barcode — check if exactly 1 filtered product matches
    }

    if (filteredProducts.length === 1) {
      const p = filteredProducts[0];
      const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
      if (base) {
        addItemToCart(p, base);
        setSearchQuery('');
        setShowDropdown(false);
        return;
      }
    }

    setError(`Không tìm thấy sản phẩm khớp "${q}".`);
  }

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return catalog.slice(0, 18);
    return catalog
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.units.some((u) => (u.barcode ?? '').toLowerCase().includes(q))
      )
      .slice(0, 20);
  }, [catalog, searchQuery]);

  function changeCartUnit(itemKey: string, nextUnitId: string) {
    patchActiveTab((tab) => ({
      ...tab,
      items: tab.items.map((it) => {
        if (it.key !== itemKey) return it;
        const nextUnit = it.product.units.find((u) => u.id === nextUnitId);
        if (!nextUnit) return it;
        return {
          ...it,
          key: `${it.product.id}::${nextUnit.id}`,
          unit: nextUnit,
          unit_price: nextUnit.sell_price,
        };
      }),
    }));
  }

  function addNewTab() {
    if (tabs.length >= 8) return;
    const t = createEmptyTab();
    setTabs((prev) => [...prev, t]);
    setActiveTabId(t.id);
    searchInputRef.current?.focus();
  }

  function closeTab(id: string) {
    if (tabs.length === 1) {
      const fresh = createEmptyTab();
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      return;
    }
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[remaining.length - 1].id);
    }
  }

  async function handleQuickCreateCustomer() {
    if (!quickCustName.trim()) return;
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: quickCustName.trim(),
          phone: quickCustPhone.trim() || null,
        }),
      });
      patchActiveTab((tab) => ({ ...tab, customer: res.customer, pointsUsed: 0 }));
      setQuickCustName('');
      setQuickCustPhone('');
      setShowQuickCustomer(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo khách hàng.');
    }
  }

  const handleCheckout = useCallback(async () => {
    if (activeTab.items.length === 0 || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ order: OrderDetail }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: activeTab.customer?.id ?? null,
          items: activeTab.items.map((it) => ({
            product_id: it.product.id,
            unit_id: it.unit.id,
            quantity: it.quantity,
            unit_price: it.unit_price,
            discount_amount: it.discount_amount,
          })),
          discount_amount: totals.orderDiscount,
          points_used: totals.safePoints,
          paid_cash: paymentAmounts.cash,
          paid_transfer: paymentAmounts.transfer,
          paid_card: paymentAmounts.card,
          notes: activeTab.notes,
        }),
      });

      setReceiptOrder(res.order);

      // Reset current tab
      patchActiveTab(() => ({
        ...createEmptyTab(),
        id: activeTab.id,
        label: activeTab.label,
      }));
      void loadCatalog();
      void loadShift();
      searchInputRef.current?.focus();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Thanh toán thất bại.');
    } finally {
      setSubmitting(false);
    }
  }, [activeTab, submitting, totals, paymentAmounts, patchActiveTab, loadCatalog, loadShift]);

  // Keyboard shortcuts F2, F4, F8, F9, F10
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerInputRef.current?.focus();
        setShowCustomerList(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        discountInputRef.current?.focus();
      } else if (e.key === 'F9') {
        e.preventDefault();
        void handleCheckout();
      } else if (e.key === 'F10') {
        e.preventDefault();
        addNewTab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const qrPreviewUrl =
    paymentAmounts.transfer > 0 && store?.bank_code && store?.bank_account
      ? `https://img.vietqr.io/image/${encodeURIComponent(store.bank_code)}-${encodeURIComponent(
          store.bank_account
        )}-compact2.png?amount=${Math.round(paymentAmounts.transfer)}&addInfo=SOPA&accountName=${encodeURIComponent(
          store.bank_owner || ''
        )}`
      : null;

  return (
    <div className="space-y-3">
      {/* Top tab bar & shift status */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 p-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((t) => {
            const active = t.id === activeTab.id;
            return (
              <div
                key={t.id}
                onClick={() => setActiveTabId(t.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer shrink-0 transition ${
                  active
                    ? 'bg-[#0088ff] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>{t.label}</span>
                {t.items.length > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                      active ? 'bg-white/25 text-white' : 'bg-slate-300 text-slate-800'
                    }`}
                  >
                    {t.items.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t.id);
                  }}
                  className="hover:opacity-75"
                  title="Đóng tab"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {tabs.length < 8 && (
            <button
              type="button"
              onClick={addNewTab}
              title="Thêm đơn mới (F10)"
              className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-[#0088ff] text-slate-600 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {currentShift ? (
            <button
              type="button"
              onClick={() => setShiftModalMode('close')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              Ca đang mở • Két: {formatVnd(currentShift.expected_cash)} • Kết ca
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShiftModalMode('open')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              Chưa mở ca • Mở ca ngay
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-500 hover:text-red-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main split layout */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Search + Cart + Quick pick */}
        <div className="lg:col-span-8 space-y-4">
          {/* Search / Barcode Scanner Bar */}
          <div className="relative bg-white rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onFocus={() => setShowDropdown(true)}
                  onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearchSubmit();
                    }
                  }}
                  placeholder="Quét mã vạch hoặc tìm tên hàng / SKU (F2)..."
                  className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <span className="hidden sm:inline-block text-[11px] text-slate-400 whitespace-nowrap px-2">
                F2 tìm • F4 khách • F9 thanh toán
              </span>
            </div>

            {showDropdown && searchQuery.trim() && (
              <div className="absolute left-3 right-3 top-full mt-1 bg-white rounded-xl border border-slate-200 shadow-xl z-20 max-h-72 overflow-y-auto divide-y divide-slate-100">
                {filteredProducts.length === 0 ? (
                  <div className="p-4 text-sm text-slate-400 text-center">
                    Nhấn Enter để tra mã vạch chính xác trên máy chủ...
                  </div>
                ) : (
                  filteredProducts.map((p) => (
                    <div key={p.id} className="p-2.5 hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-sm text-slate-900">{p.name}</span>
                        <span className="text-xs text-slate-500">
                          Tồn: {p.total_stock} {p.base_unit}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {p.units.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              addItemToCart(p, u);
                              setSearchQuery('');
                              setShowDropdown(false);
                            }}
                            className="px-2.5 py-1 rounded-md bg-blue-50 hover:bg-[#0088ff] hover:text-white text-[#0070d6] text-xs font-semibold transition cursor-pointer"
                          >
                            {u.unit_name}: {formatVnd(u.sell_price)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Cart Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {activeTab.items.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <ShoppingCart className="w-10 h-10 mx-auto mb-2 opacity-40" />
                <p className="text-sm font-medium">Giỏ hàng trống</p>
                <p className="text-xs mt-1">Quét mã vạch hoặc bấm chọn sản phẩm bên dưới.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Hàng hóa</th>
                      <th className="px-2 py-2.5 text-left w-28">ĐVT</th>
                      <th className="px-2 py-2.5 text-center w-28">Số lượng</th>
                      <th className="px-2 py-2.5 text-right w-28">Đơn giá</th>
                      <th className="px-2 py-2.5 text-right w-28">Giảm (₫)</th>
                      <th className="px-3 py-2.5 text-right w-28">Thành tiền</th>
                      <th className="px-2 py-2.5 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeTab.items.map((it) => {
                      const lineTotal = Math.max(
                        0,
                        Math.round(it.unit_price * it.quantity) - it.discount_amount
                      );
                      return (
                        <tr key={it.key} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900 line-clamp-1">
                              {it.product.name}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {it.product.sku} • Tồn: {it.product.total_stock} {it.product.base_unit}
                            </div>
                          </td>
                          <td className="px-2 py-2.5">
                            <select
                              value={it.unit.id}
                              onChange={(e) => changeCartUnit(it.key, e.target.value)}
                              className="px-2 py-1 rounded border border-slate-300 text-xs bg-white w-full"
                            >
                              {it.product.units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.unit_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  patchActiveTab((tab) => ({
                                    ...tab,
                                    items: tab.items.map((x) =>
                                      x.key === it.key
                                        ? { ...x, quantity: Math.max(1, Number((x.quantity - 1).toFixed(2))) }
                                        : x
                                    ),
                                  }))
                                }
                                className="p-1 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                value={it.quantity}
                                onChange={(e) => {
                                  const val = Math.max(0.1, Number(e.target.value) || 1);
                                  patchActiveTab((tab) => ({
                                    ...tab,
                                    items: tab.items.map((x) =>
                                      x.key === it.key ? { ...x, quantity: val } : x
                                    ),
                                  }));
                                }}
                                className="w-12 text-center border border-slate-300 rounded py-0.5 text-sm font-semibold"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  patchActiveTab((tab) => ({
                                    ...tab,
                                    items: tab.items.map((x) =>
                                      x.key === it.key
                                        ? { ...x, quantity: Number((x.quantity + 1).toFixed(2)) }
                                        : x
                                    ),
                                  }))
                                }
                                className="p-1 rounded bg-slate-100 hover:bg-slate-200 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-right font-medium text-slate-700 whitespace-nowrap">
                            {formatVnd(it.unit_price)}
                          </td>
                          <td className="px-2 py-2.5">
                            <input
                              type="number"
                              min={0}
                              step={500}
                              value={it.discount_amount}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                patchActiveTab((tab) => ({
                                  ...tab,
                                  items: tab.items.map((x) =>
                                    x.key === it.key ? { ...x, discount_amount: val } : x
                                  ),
                                }));
                              }}
                              className="w-24 text-right px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatVnd(lineTotal)}
                          </td>
                          <td className="px-2 py-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                patchActiveTab((tab) => ({
                                  ...tab,
                                  items: tab.items.filter((x) => x.key !== it.key),
                                }))
                              }
                              className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Quick Pick Grid */}
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Chọn nhanh sản phẩm
            </h3>
            {catalog.length === 0 ? (
              <p className="text-xs text-slate-400">
                Chưa có sản phẩm nào. Vào mục Hàng hóa để thêm hoặc Import từ Sapo.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {catalog.slice(0, 12).map((p) => {
                  const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
                  if (!base) return null;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addItemToCart(p, base)}
                      className="p-2.5 rounded-xl border border-slate-200 hover:border-[#0088ff] hover:bg-blue-50/40 text-left transition cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 line-clamp-2 min-h-[32px]">
                        {p.name}
                      </div>
                      <div className="flex items-center justify-between mt-1.5">
                        <span className="text-xs font-bold text-[#0070d6]">
                          {formatVnd(base.sell_price)}
                        </span>
                        <span className="text-[10px] text-slate-400">/{base.unit_name}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Customer & Payment Panel */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 space-y-4 lg:sticky lg:top-20">
          {/* Customer selector */}
          <div className="relative">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Khách hàng (F4)
              </label>
              <button
                type="button"
                onClick={() => setShowQuickCustomer((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0088ff] hover:underline cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Thêm nhanh
              </button>
            </div>

            {activeTab.customer ? (
              <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-blue-900">
                    {activeTab.customer.name}
                  </div>
                  <div className="text-xs text-blue-700 flex items-center gap-2">
                    <span>{activeTab.customer.phone || activeTab.customer.code}</span>
                    <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700">
                      <Award className="w-3 h-3" />
                      {activeTab.customer.points} điểm
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    patchActiveTab((tab) => ({ ...tab, customer: null, pointsUsed: 0 }))
                  }
                  className="p-1 text-blue-600 hover:text-red-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div>
                <input
                  ref={customerInputRef}
                  type="text"
                  value={customerQuery}
                  onFocus={() => setShowCustomerList(true)}
                  onBlur={() => setTimeout(() => setShowCustomerList(false), 180)}
                  onChange={(e) => {
                    setCustomerQuery(e.target.value);
                    setShowCustomerList(true);
                  }}
                  placeholder="Khách lẻ (nhập tên / SĐT để chọn)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
                {showCustomerList && customerResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white rounded-xl border border-slate-200 shadow-lg z-20 max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          patchActiveTab((tab) => ({ ...tab, customer: c, pointsUsed: 0 }));
                          setCustomerQuery('');
                          setShowCustomerList(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 flex justify-between items-center cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{c.name}</div>
                          <div className="text-xs text-slate-500">{c.phone || c.code}</div>
                        </div>
                        <span className="text-xs font-semibold text-emerald-700">
                          {c.points} đ
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showQuickCustomer && (
              <div className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <input
                  type="text"
                  value={quickCustName}
                  onChange={(e) => setQuickCustName(e.target.value)}
                  placeholder="Tên khách hàng *"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-xs bg-white"
                />
                <input
                  type="text"
                  value={quickCustPhone}
                  onChange={(e) => setQuickCustPhone(e.target.value)}
                  placeholder="Số điện thoại"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-xs bg-white"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowQuickCustomer(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickCreateCustomer}
                    className="px-3 py-1 rounded bg-[#0088ff] text-white text-xs font-semibold cursor-pointer"
                  >
                    Lưu & Chọn
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Tạm tính ({activeTab.items.length} món)</span>
              <span className="font-semibold">{formatVnd(totals.subtotal)}</span>
            </div>

            {promotions.length > 0 && activeTab.items.length > 0 && (
              <div className="flex flex-wrap gap-1.5 py-1">
                {promotions.map((pr) => {
                  const eligibleSubtotal = pr.category_id
                    ? activeTab.items
                        .filter((it) => it.product.category_id === pr.category_id)
                        .reduce(
                          (s, it) =>
                            s + Math.max(0, Math.round(it.unit_price * it.quantity) - it.discount_amount),
                          0
                        )
                    : totals.subtotal;
                  const meetsMin = eligibleSubtotal > 0 && totals.subtotal >= pr.min_order_amount;
                  const calcDiscount =
                    pr.promo_type === 'percent'
                      ? Math.round((eligibleSubtotal * pr.value) / 100)
                      : Math.min(eligibleSubtotal, pr.value);
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      disabled={!meetsMin}
                      onClick={() =>
                        patchActiveTab((tab) => ({ ...tab, orderDiscount: calcDiscount }))
                      }
                      title={
                        meetsMin
                          ? `Áp dụng giảm ${formatVnd(calcDiscount)}`
                          : `Chưa đủ điều kiện (tối thiểu ${formatVnd(pr.min_order_amount)})`
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition ${
                        meetsMin
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer'
                          : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Tag className="w-3 h-3" />
                      {pr.name} ({pr.promo_type === 'percent' ? `-${pr.value}%` : `-${formatVnd(pr.value)}`})
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Chiết khấu đơn (F8)</span>
              <input
                ref={discountInputRef}
                type="number"
                min={0}
                step={1000}
                value={activeTab.orderDiscount}
                onChange={(e) =>
                  patchActiveTab((tab) => ({
                    ...tab,
                    orderDiscount: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-28 text-right px-2 py-1 rounded border border-slate-300 text-sm"
              />
            </div>

            {activeTab.customer && activeTab.customer.points > 0 && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 text-xs">
                  Đổi điểm (tối đa {activeTab.customer.points})
                </span>
                <input
                  type="number"
                  min={0}
                  max={activeTab.customer.points}
                  value={activeTab.pointsUsed}
                  onChange={(e) =>
                    patchActiveTab((tab) => ({
                      ...tab,
                      pointsUsed: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-24 text-right px-2 py-1 rounded border border-slate-300 text-sm"
                />
              </div>
            )}

            {totals.pointsDiscount > 0 && (
              <div className="flex justify-between text-emerald-700 text-xs font-medium">
                <span>Giảm từ điểm ({totals.safePoints} điểm)</span>
                <span>-{formatVnd(totals.pointsDiscount)}</span>
              </div>
            )}

            <div className="flex justify-between text-xs text-slate-500">
              <span>Thuế VAT ({vatIncluded ? 'đã gồm trong giá' : 'cộng thêm'})</span>
              <span>{formatVnd(totals.totalVat)}</span>
            </div>

            <div className="flex justify-between items-center pt-2 border-t border-slate-200">
              <span className="font-bold text-slate-900">KHÁCH PHẢI TRẢ</span>
              <span className="text-2xl font-extrabold text-[#0088ff]">
                {formatVnd(totals.totalAmount)}
              </span>
            </div>
            {activeTab.customer && totals.pointsEarned > 0 && (
              <div className="text-right text-[11px] text-emerald-700">
                Đơn này cộng thêm <strong>+{totals.pointsEarned} điểm</strong>
              </div>
            )}
          </div>

          {/* Payment method */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { key: 'cash', label: 'Tiền mặt', icon: Banknote },
                { key: 'transfer', label: 'CK / QR', icon: QrCode },
                { key: 'card', label: 'Thẻ', icon: CreditCard },
                { key: 'split', label: 'Kết hợp', icon: Plus },
              ].map((m) => {
                const Icon = m.icon;
                const active = activeTab.paymentMethod === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() =>
                      patchActiveTab((tab) => ({
                        ...tab,
                        paymentMethod: m.key as OrderTab['paymentMethod'],
                        paidCash: m.key === 'cash' ? 0 : tab.paidCash,
                      }))
                    }
                    className={`flex flex-col items-center gap-1 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                      active
                        ? 'border-[#0088ff] bg-blue-50 text-[#0070d6]'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            {activeTab.paymentMethod === 'cash' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-600">Khách đưa</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={activeTab.paidCash || totals.totalAmount}
                    onChange={(e) =>
                      patchActiveTab((tab) => ({
                        ...tab,
                        paidCash: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-32 text-right px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[totals.totalAmount, 50000, 100000, 200000, 500000].map((amt, i) => (
                    <button
                      key={`${amt}-${i}`}
                      type="button"
                      onClick={() => patchActiveTab((tab) => ({ ...tab, paidCash: amt }))}
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer"
                    >
                      {i === 0 ? 'Vừa đủ' : formatVnd(amt)}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-sm font-bold text-emerald-700">
                  <span>Tiền thừa trả khách:</span>
                  <span>{formatVnd(paymentAmounts.change)}</span>
                </div>
              </div>
            )}

            {activeTab.paymentMethod === 'split' && (
              <div className="space-y-2 text-sm">
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Tiền mặt:</span>
                  <input
                    type="number"
                    min={0}
                    value={activeTab.paidCash}
                    onChange={(e) =>
                      patchActiveTab((tab) => ({ ...tab, paidCash: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-32 text-right px-2 py-1 border border-slate-300 rounded"
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Chuyển khoản:</span>
                  <input
                    type="number"
                    min={0}
                    value={activeTab.paidTransfer}
                    onChange={(e) =>
                      patchActiveTab((tab) => ({
                        ...tab,
                        paidTransfer: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-32 text-right px-2 py-1 border border-slate-300 rounded"
                  />
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Quẹt thẻ:</span>
                  <input
                    type="number"
                    min={0}
                    value={activeTab.paidCard}
                    onChange={(e) =>
                      patchActiveTab((tab) => ({ ...tab, paidCard: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-32 text-right px-2 py-1 border border-slate-300 rounded"
                  />
                </div>
                {paymentAmounts.debt > 0 && (
                  <div className="flex justify-between text-xs font-bold text-amber-700">
                    <span>Còn nợ khách hàng:</span>
                    <span>{formatVnd(paymentAmounts.debt)}</span>
                  </div>
                )}
              </div>
            )}

            {qrPreviewUrl && (
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-2 text-center">
                <img
                  src={qrPreviewUrl}
                  alt="VietQR"
                  className="w-40 h-auto mx-auto rounded"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  VietQR • {store?.bank_code} • {formatVnd(paymentAmounts.transfer)}
                </p>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => setAutoPrint(e.target.checked)}
              />
              <Printer className="w-3.5 h-3.5" />
              Tự động in hóa đơn sau khi thanh toán ({store?.paper_size ?? 'K80'})
            </label>

            <button
              type="button"
              disabled={activeTab.items.length === 0 || submitting}
              onClick={handleCheckout}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-base shadow-lg shadow-emerald-600/20 transition cursor-pointer"
            >
              {submitting ? 'Đang xử lý...' : 'THANH TOÁN & IN (F9)'}
            </button>
          </div>
        </div>
      </div>

      {receiptOrder && (
        <ReceiptPrintModal
          order={receiptOrder}
          autoPrint={autoPrint}
          onClose={() => setReceiptOrder(null)}
        />
      )}

      {shiftModalMode && (
        <ShiftModal
          mode={shiftModalMode}
          currentShift={currentShift}
          onClose={() => setShiftModalMode(null)}
          onSuccess={(next) => {
            setCurrentShift(next);
            setShiftModalMode(null);
          }}
        />
      )}
    </div>
  );
}
