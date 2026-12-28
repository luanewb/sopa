import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Loader2, Search, X } from 'lucide-react';
import type { ProductUnit, ProductWithUnits } from '../../shared/types';
import { apiFetch, formatVnd } from '../lib/api';
import { findBarcodeMatchInCache, searchCachedProducts } from '../lib/posSyncEngine';

export interface ProductSearchInputHandle {
  focus: () => void;
  scanBarcode: (code: string) => void;
  receiveExternalChar: (char: string) => void;
}

interface ProductSearchInputProps {
  inputRef?: RefObject<HTMLInputElement | null>;
  handleRef?: RefObject<ProductSearchInputHandle | null>;
  localCatalog?: ProductWithUnits[];
  mode: 'pos' | 'purchase' | 'stocktake';
  placeholder?: string;
  autoFocus?: boolean;
  autoSelectSingle?: boolean;
  preferLocalCache?: boolean;
  offlineOnly?: boolean;
  hideSearchIcon?: boolean;
  inputClassName?: string;
  rightHint?: ReactNode;
  onSelect: (product: ProductWithUnits, unit: ProductUnit, matchedBarcode: string | null) => void;
  onNotFound?: (query: string) => void;
}

function getBaseUnit(product: ProductWithUnits): ProductUnit | undefined {
  return product.units.find((u) => u.is_base === 1) ?? product.units[0];
}

function resolvePreferredUnit(product: ProductWithUnits, query: string): ProductUnit | undefined {
  const q = query.trim().toLowerCase();
  if (q) {
    const exact = product.units.find((u) => (u.barcode ?? '').toLowerCase() === q);
    if (exact) return exact;
    const suffix = product.units.find((u) => (u.barcode ?? '').toLowerCase().endsWith(q));
    if (suffix) return suffix;
    const partial = product.units.find((u) => (u.barcode ?? '').toLowerCase().includes(q));
    if (partial) return partial;
  }
  return getBaseUnit(product);
}

function filterLocalCatalog(catalog: ProductWithUnits[], query: string): ProductWithUnits[] {
  return searchCachedProducts(catalog, query, 20);
}

function highlightMatch(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  let idx = -1;
  if (lowerText.endsWith(lowerQ)) {
    idx = lowerText.length - lowerQ.length;
  } else {
    idx = lowerText.indexOf(lowerQ);
  }
  if (idx < 0) return text;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + q.length);
  const after = text.slice(idx + q.length);
  return (
    <>
      {before}
      <mark className="bg-amber-200/80 text-slate-900 font-bold rounded px-0.5">{match}</mark>
      {after}
    </>
  );
}

const EMPTY_CATALOG: ProductWithUnits[] = [];

export default function ProductSearchInput({
  inputRef,
  handleRef,
  localCatalog = EMPTY_CATALOG,
  mode,
  placeholder = 'Quét mã vạch, nhập 6 số cuối hoặc tên sản phẩm...',
  autoFocus = false,
  autoSelectSingle = false,
  preferLocalCache = false,
  offlineOnly = false,
  hideSearchIcon = false,
  inputClassName,
  rightHint,
  onSelect,
  onNotFound,
}: ProductSearchInputProps) {
  const internalRef = useRef<HTMLInputElement>(null);
  const activeInputRef = inputRef ?? internalRef;

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductWithUnits[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const localCatalogRef = useRef(localCatalog);
  localCatalogRef.current = localCatalog;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const committedRef = useRef(false);
  const skipNextQueryEffectRef = useRef(false);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const handleEnterSubmitRef = useRef<(overrideQuery?: string) => Promise<void>>(async () => {});

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => activeInputRef.current?.focus(), 30);
      return () => clearTimeout(t);
    }
  }, [autoFocus, activeInputRef]);

  useEffect(() => {
    if (skipNextQueryEffectRef.current) {
      skipNextQueryEffectRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setResults((prev) => (prev.length === 0 ? prev : []));
      setLoading(false);
      setSearchError('');
      setActiveIndex(0);
      return;
    }

    const instantMatches = filterLocalCatalog(localCatalogRef.current, trimmed);
    setResults((prev) => (prev.length === 0 && instantMatches.length === 0 ? prev : instantMatches));
    setActiveIndex(0);
    setSearchError('');

    if (trimmed.length < 2) {
      abortRef.current?.abort();
      setLoading(false);
      return;
    }

    if (offlineOnly || (preferLocalCache && instantMatches.length > 0)) {
      abortRef.current?.abort();
      setLoading(false);
      setSearchError('');

      if (autoSelectSingle && !committedRef.current && instantMatches.length > 0) {
        const lower = trimmed.toLowerCase();
        const exactBarcodeHits: { product: ProductWithUnits; unit: ProductUnit }[] = [];
        if (trimmed.length >= 6) {
          for (const product of instantMatches) {
            const matchedUnit = product.units.find(
              (u) => (u.barcode ?? '').trim().toLowerCase() === lower
            );
            if (matchedUnit) {
              exactBarcodeHits.push({ product, unit: matchedUnit });
            }
          }
        }

        let target: { product: ProductWithUnits; unit: ProductUnit } | null = null;
        let delayMs = 280;

        if (exactBarcodeHits.length === 1) {
          target = exactBarcodeHits[0];
          delayMs = 120;
        } else if (instantMatches.length === 1) {
          const only = instantMatches[0];
          const unit = resolvePreferredUnit(only, trimmed);
          if (unit) {
            target = { product: only, unit };
            delayMs = 280;
          }
        }

        if (target) {
          const picked = target;
          const currentReqId = ++reqIdRef.current;
          const timer = setTimeout(() => {
            if (currentReqId !== reqIdRef.current || committedRef.current) return;
            commitSelection(picked.product, picked.unit, picked.unit.barcode ?? picked.product.sku);
          }, delayMs);
          return () => clearTimeout(timer);
        }
      }

      return;
    }

    setLoading(true);

    const currentReqId = ++reqIdRef.current;
    const timer = setTimeout(async () => {
      if (currentReqId !== reqIdRef.current || committedRef.current) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await apiFetch<{ products: ProductWithUnits[] }>(
          `/api/products?status=active&q=${encodeURIComponent(trimmed)}&limit=20&skip_count=1`,
          { signal: controller.signal }
        );
        if (currentReqId === reqIdRef.current && !committedRef.current) {
          if (autoSelectSingle && res.products.length === 1) {
            const only = res.products[0];
            const unit = resolvePreferredUnit(only, trimmed);
            if (unit) {
              commitSelection(only, unit, unit.barcode ?? only.sku);
              return;
            }
          }
          setResults(res.products);
          setActiveIndex(0);
          setSearchError('');
          setLoading(false);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (currentReqId === reqIdRef.current && !committedRef.current) {
          setSearchError(
            err instanceof Error && err.message ? err.message : 'Lỗi tìm kiếm sản phẩm.'
          );
          setLoading(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
    };
  }, [query, autoSelectSingle, offlineOnly, preferLocalCache]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function commitSelection(product: ProductWithUnits, unit: ProductUnit, matchedBarcode: string | null) {
    if (committedRef.current) return;
    committedRef.current = true;
    skipNextQueryEffectRef.current = false;
    abortRef.current?.abort();
    reqIdRef.current++;
    onSelectRef.current(product, unit, matchedBarcode);
    setQuery('');
    setResults([]);
    setLoading(false);
    setSearchError('');
    setOpen(false);
    setActiveIndex(0);
    requestAnimationFrame(() => activeInputRef.current?.focus());
  }

  function clearSearch() {
    committedRef.current = false;
    skipNextQueryEffectRef.current = false;
    abortRef.current?.abort();
    reqIdRef.current++;
    setQuery('');
    setResults([]);
    setLoading(false);
    setSearchError('');
    setOpen(false);
    setActiveIndex(0);
    activeInputRef.current?.focus();
  }

  async function handleEnterSubmit(overrideQuery?: string) {
    if (committedRef.current) return;
    const q = (overrideQuery ?? query).trim();
    if (!q) return;

    abortRef.current?.abort();
    const enterReqId = ++reqIdRef.current;

    // 1. Exact / unique-suffix barcode or SKU match in localCatalog or current results
    const pool = overrideQuery ? localCatalog : [...results, ...localCatalog];
    const localBarcodeMatch = findBarcodeMatchInCache(pool, q);
    if (localBarcodeMatch) {
      commitSelection(
        localBarcodeMatch.product,
        localBarcodeMatch.unit,
        localBarcodeMatch.unit.barcode ?? localBarcodeMatch.product.sku
      );
      return;
    }

    if (offlineOnly) {
      const localHits = filterLocalCatalog(localCatalog, q);
      if (localHits.length === 1) {
        const only = localHits[0];
        const unit = resolvePreferredUnit(only, q);
        if (unit) {
          commitSelection(only, unit, unit.barcode ?? only.sku);
          return;
        }
      }
      if (localHits.length > 1) {
        setResults(localHits);
        setActiveIndex(0);
        setOpen(true);
        return;
      }
      setResults([]);
      setOpen(true);
      onNotFound?.(q);
      return;
    }

    // 2. Ask server exact / unique-suffix barcode lookup
    try {
      const res = await apiFetch<{ product: ProductWithUnits; matched_unit: ProductUnit }>(
        `/api/products/barcode/${encodeURIComponent(q)}`
      );
      if (committedRef.current || enterReqId !== reqIdRef.current) return;
      commitSelection(res.product, res.matched_unit, res.matched_unit.barcode ?? res.product.sku);
      return;
    } catch {
      // Not a unique barcode/SKU match — fall through to search results
    }

    // 3. If dropdown already has loaded results, pick active/only row
    if (!overrideQuery && !loading && results.length > 0 && (results.length === 1 || open)) {
      const picked = results[Math.min(activeIndex, results.length - 1)] ?? results[0];
      const unit = resolvePreferredUnit(picked, q);
      if (unit) {
        commitSelection(picked, unit, unit.barcode ?? picked.sku);
        return;
      }
    }

    // 4. Fetch authoritative list from server
    abortRef.current?.abort();
    setSearchError('');
    const currentReqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await apiFetch<{ products: ProductWithUnits[] }>(
        `/api/products?status=active&q=${encodeURIComponent(q)}&limit=20&skip_count=1`
      );
      if (currentReqId !== reqIdRef.current || committedRef.current) return;
      setLoading(false);
      if (res.products.length === 1) {
        const only = res.products[0];
        const unit = resolvePreferredUnit(only, q);
        if (unit) {
          commitSelection(only, unit, unit.barcode ?? only.sku);
          return;
        }
      }
      if (res.products.length > 1) {
        setResults(res.products);
        setActiveIndex(0);
        setOpen(true);
        return;
      }
      setResults([]);
      setOpen(true);
      onNotFound?.(q);
    } catch (err) {
      if (currentReqId !== reqIdRef.current) return;
      setSearchError(
        err instanceof Error && err.message ? err.message : 'Lỗi tìm kiếm sản phẩm.'
      );
      setLoading(false);
      onNotFound?.(q);
    }
  }

  handleEnterSubmitRef.current = handleEnterSubmit;

  useImperativeHandle(
    handleRef,
    () => ({
      focus: () => {
        activeInputRef.current?.focus();
      },
      scanBarcode: (code: string) => {
        const trimmed = code.trim();
        if (!trimmed) {
          activeInputRef.current?.focus();
          return;
        }
        skipNextQueryEffectRef.current = true;
        committedRef.current = false;
        abortRef.current?.abort();
        reqIdRef.current++;
        setQuery(trimmed);
        setResults([]);
        setSearchError('');
        setOpen(false);
        setActiveIndex(0);
        activeInputRef.current?.focus();
        void handleEnterSubmitRef.current(trimmed);
      },
      receiveExternalChar: (char: string) => {
        flushSync(() => {
          skipNextQueryEffectRef.current = false;
          committedRef.current = false;
          setQuery((prev) => prev + char);
          setOpen(true);
        });
        const el = activeInputRef.current;
        if (el) {
          el.focus();
          try {
            const len = el.value.length;
            el.setSelectionRange(len, len);
          } catch {
            // ignore selection errors
          }
        }
      },
    }),
    [activeInputRef]
  );

  return (
    <div className="relative w-full">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          {!hideSearchIcon && (
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          )}
          <input
            ref={activeInputRef}
            type="text"
            value={query}
            onFocus={() => {
              if (query.trim()) setOpen(true);
            }}
            onBlur={() => setTimeout(() => setOpen(false), 180)}
            onChange={(e) => {
              skipNextQueryEffectRef.current = false;
              committedRef.current = false;
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                if (!open) setOpen(true);
                if (results.length > 0) {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev + 1) % results.length);
                }
              } else if (e.key === 'ArrowUp') {
                if (results.length > 0) {
                  e.preventDefault();
                  setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
                }
              } else if (e.key === 'Escape') {
                setOpen(false);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                void handleEnterSubmit();
              }
            }}
            placeholder={placeholder}
            className={
              inputClassName ??
              `w-full ${hideSearchIcon ? 'pl-3' : 'pl-9'} pr-14 py-2.5 rounded-lg border border-slate-300 bg-white text-sm text-[#393939] placeholder:text-[#999999] caret-[#393939] focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]`
            }
          />
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {loading && <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />}
            {query && (
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={clearSearch}
                title="Xóa tìm kiếm"
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
        {rightHint}
      </div>

      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-white text-[#393939] rounded-xl border border-slate-200 shadow-2xl z-40 max-h-72 overflow-y-auto divide-y divide-slate-100">
          {loading && results.length === 0 ? (
            <div className="p-4 text-sm text-slate-400 text-center flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Đang tìm sản phẩm...
            </div>
          ) : searchError && results.length === 0 ? (
            <div className="p-4 text-sm text-red-600 text-center">{searchError}</div>
          ) : results.length === 0 && query.trim().length < 2 ? (
            <div className="p-4 text-sm text-slate-400 text-center">
              Nhập ít nhất 2 ký tự để tìm kiếm...
            </div>
          ) : results.length === 0 ? (
            <div className="p-4 text-sm text-slate-500 text-center">
              Không tìm thấy sản phẩm khớp &ldquo;<span className="font-mono font-semibold">{query.trim()}</span>&rdquo;.
            </div>
          ) : (
            results.map((p, idx) => {
              const preferredUnit = resolvePreferredUnit(p, query) ?? getBaseUnit(p);
              const baseUnit = getBaseUnit(p);
              const displayBarcode = preferredUnit?.barcode || baseUnit?.barcode || p.sku;
              const isHighlighted = idx === activeIndex;

              return (
                <div
                  key={p.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (preferredUnit) {
                      commitSelection(p, preferredUnit, preferredUnit.barcode ?? p.sku);
                    }
                  }}
                  className={`p-2.5 cursor-pointer transition ${
                    isHighlighted ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                        <span className="font-mono font-bold text-slate-900">
                          {highlightMatch(displayBarcode, query)}
                        </span>
                        <span className="text-slate-400">—</span>
                        <span className="font-semibold text-slate-800">
                          {highlightMatch(p.name, query)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                        {p.sku && p.sku !== displayBarcode && (
                          <span className="font-mono">SKU: {highlightMatch(p.sku, query)}</span>
                        )}
                        {mode === 'purchase' && (
                          <>
                            <span>
                              Giá vốn:{' '}
                              <strong className="text-slate-700">{formatVnd(p.cost_price ?? 0)}</strong>
                            </span>
                            {baseUnit && (
                              <span>
                                Giá bán:{' '}
                                <strong className="text-[#0070d6]">{formatVnd(baseUnit.sell_price)}</strong>
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                    <span className="text-xs text-slate-500 whitespace-nowrap shrink-0 mt-0.5">
                      Tồn: <strong className="text-slate-700">{p.total_stock}</strong> {p.base_unit}
                    </span>
                  </div>

                  {mode === 'pos' && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {p.units.map((u) => {
                        const showUnitBc = u.barcode && u.barcode !== displayBarcode;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              commitSelection(p, u, u.barcode ?? p.sku);
                            }}
                            className="px-2.5 py-1 rounded-md bg-blue-50 hover:bg-[#0088ff] hover:text-white text-[#0070d6] text-xs font-semibold transition cursor-pointer"
                          >
                            {u.unit_name}: {formatVnd(u.sell_price)}
                            {showUnitBc && (
                              <span className="ml-1 font-mono opacity-80">({u.barcode})</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {mode === 'purchase' && p.units.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {p.units.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            commitSelection(p, u, u.barcode ?? p.sku);
                          }}
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-[#0088ff] hover:text-white text-slate-700 text-[11px] font-medium transition cursor-pointer"
                        >
                          {u.unit_name}
                          {u.barcode && u.barcode !== displayBarcode && (
                            <span className="ml-1 font-mono opacity-75">({u.barcode})</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
