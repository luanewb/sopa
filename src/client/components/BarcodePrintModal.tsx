import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import JsBarcode from 'jsbarcode';
import { X, Printer, Plus, Trash2 } from 'lucide-react';
import type { ProductWithUnits } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { formatVnd } from '../lib/api';
import { isValidEan13 } from '../lib/barcode';

interface LabelQueueItem {
  key: string;
  productId: string;
  productName: string;
  unitId: string;
  unitName: string;
  barcode: string;
  sellPrice: number;
  qty: number;
}

function BarcodeSvg({
  value,
  height,
  width,
  fontSize,
}: {
  value: string;
  height: number;
  width: number;
  fontSize: number;
}) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, value, {
        format: isValidEan13(value) ? 'EAN13' : 'CODE128',
        width,
        height,
        displayValue: true,
        fontSize,
        margin: 0,
        textMargin: 1,
      });
    } catch {
      try {
        JsBarcode(ref.current, value, {
          format: 'CODE128',
          width,
          height,
          displayValue: true,
          fontSize,
          margin: 0,
          textMargin: 1,
        });
      } catch {
        // Ignore unrenderable barcode values
      }
    }
  }, [value, height, width, fontSize]);

  return <svg ref={ref} className="max-w-full" />;
}

interface BarcodePrintModalProps {
  products: ProductWithUnits[];
  initialProduct?: ProductWithUnits | null;
  onClose: () => void;
}

export default function BarcodePrintModal({
  products,
  initialProduct,
  onClose,
}: BarcodePrintModalProps) {
  const { store } = useAuth();
  const [layout, setLayout] = useState<'thermal' | 'a4'>('thermal');
  const [showStoreName, setShowStoreName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showUnit, setShowUnit] = useState(true);

  const [selectedProdId, setSelectedProdId] = useState(
    initialProduct?.id ?? products[0]?.id ?? ''
  );

  const [queue, setQueue] = useState<LabelQueueItem[]>(() => {
    if (!initialProduct) return [];
    const base = initialProduct.units.find((u) => u.is_base === 1) ?? initialProduct.units[0];
    if (!base) return [];
    return [
      {
        key: `${initialProduct.id}_${base.id}`,
        productId: initialProduct.id,
        productName: initialProduct.name,
        unitId: base.id,
        unitName: base.unit_name,
        barcode: base.barcode || initialProduct.sku,
        sellPrice: base.sell_price,
        qty: 2,
      },
    ];
  });

  function addProductToQueue(prodId: string) {
    const p = products.find((item) => item.id === prodId);
    if (!p) return;
    const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
    if (!base) return;
    const key = `${p.id}_${base.id}`;
    setQueue((prev) => {
      const idx = prev.findIndex((i) => i.key === key);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: it.qty + 2 } : it));
      }
      return [
        ...prev,
        {
          key,
          productId: p.id,
          productName: p.name,
          unitId: base.id,
          unitName: base.unit_name,
          barcode: base.barcode || p.sku,
          sellPrice: base.sell_price,
          qty: 2,
        },
      ];
    });
  }

  function changeItemUnit(key: string, nextUnitId: string) {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const p = products.find((x) => x.id === item.productId);
        const u = p?.units.find((x) => x.id === nextUnitId);
        if (!p || !u) return item;
        return {
          ...item,
          unitId: u.id,
          unitName: u.unit_name,
          barcode: u.barcode || p.sku,
          sellPrice: u.sell_price,
        };
      })
    );
  }

  const expandedLabels = useMemo(() => {
    const list: LabelQueueItem[] = [];
    for (const item of queue) {
      const count = Math.max(0, Math.min(200, Math.floor(item.qty)));
      for (let i = 0; i < count; i++) {
        list.push(item);
      }
    }
    return list;
  }, [queue]);

  const thermalRows = useMemo(() => {
    const rows: LabelQueueItem[][] = [];
    for (let i = 0; i < expandedLabels.length; i += 2) {
      rows.push(expandedLabels.slice(i, i + 2));
    }
    return rows;
  }, [expandedLabels]);

  function handlePrint() {
    if (expandedLabels.length === 0) return;
    document.body.classList.add('printing-labels');
    const cleanup = () => {
      document.body.classList.remove('printing-labels');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1500);
    }, 150);
  }

  const printPortal = createPortal(
    <div id="barcode-print-root">
      {layout === 'thermal' ? (
        <div>
          {thermalRows.map((row, rIdx) => (
            <div key={rIdx} className="label-row-thermal">
              {row.map((lbl, cIdx) => (
                <div key={cIdx} className="label-item-thermal">
                  {showStoreName && (
                    <div style={{ fontSize: '6pt', fontWeight: 600, lineHeight: 1.1 }}>
                      {(store?.store_name ?? 'SOPA').slice(0, 26)}
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: '6.5pt',
                      fontWeight: 700,
                      lineHeight: 1.1,
                      maxWidth: '100%',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {lbl.productName}
                    {showUnit ? ` (${lbl.unitName})` : ''}
                  </div>
                  <BarcodeSvg value={lbl.barcode} height={22} width={1.05} fontSize={8} />
                  {showPrice && (
                    <div style={{ fontSize: '7.5pt', fontWeight: 800, lineHeight: 1 }}>
                      {formatVnd(lbl.sellPrice)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="label-grid-a4">
          {expandedLabels.map((lbl, idx) => (
            <div key={idx} className="label-item-a4">
              {showStoreName && (
                <div style={{ fontSize: '7pt', color: '#475569' }}>
                  {store?.store_name ?? 'SOPA POS'}
                </div>
              )}
              <div
                style={{
                  fontSize: '8pt',
                  fontWeight: 700,
                  maxWidth: '100%',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                }}
              >
                {lbl.productName}
                {showUnit ? ` (${lbl.unitName})` : ''}
              </div>
              <BarcodeSvg value={lbl.barcode} height={32} width={1.3} fontSize={10} />
              {showPrice && (
                <div style={{ fontSize: '9pt', fontWeight: 800 }}>{formatVnd(lbl.sellPrice)}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>,
    document.body
  );

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900">In tem mã vạch</h3>
              <p className="text-xs text-slate-500">
                Hỗ trợ máy in tem nhiệt 35×22mm (2 tem/hàng) và giấy A4 nhiều tem
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto flex-1 grid lg:grid-cols-5 gap-6">
            <div className="lg:col-span-3 space-y-4">
              <div className="flex gap-2">
                <select
                  value={selectedProdId}
                  onChange={(e) => setSelectedProdId(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => addProductToQueue(selectedProdId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0088ff] text-white text-sm font-semibold hover:bg-[#0070d6] cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Thêm
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Sản phẩm</th>
                      <th className="px-3 py-2 text-left">Đơn vị</th>
                      <th className="px-3 py-2 text-left w-20">SL tem</th>
                      <th className="px-2 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {queue.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                          Chọn sản phẩm ở trên và bấm Thêm để tạo danh sách in tem.
                        </td>
                      </tr>
                    ) : (
                      queue.map((item) => {
                        const prod = products.find((p) => p.id === item.productId);
                        return (
                          <tr key={item.key}>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-900 line-clamp-1">
                                {item.productName}
                              </div>
                              <div className="text-xs text-slate-500 font-mono">
                                {item.barcode} • {formatVnd(item.sellPrice)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <select
                                value={item.unitId}
                                onChange={(e) => changeItemUnit(item.key, e.target.value)}
                                className="px-2 py-1 rounded border border-slate-300 text-xs bg-white"
                              >
                                {prod?.units.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.unit_name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2.5">
                              <input
                                type="number"
                                min={1}
                                max={200}
                                value={item.qty}
                                onChange={(e) =>
                                  setQueue((prev) =>
                                    prev.map((q) =>
                                      q.key === item.key
                                        ? { ...q, qty: Number(e.target.value) }
                                        : q
                                    )
                                  )
                                }
                                className="w-16 px-2 py-1 rounded border border-slate-300 text-sm text-center"
                              />
                            </td>
                            <td className="px-2 py-2.5">
                              <button
                                onClick={() =>
                                  setQueue((prev) => prev.filter((q) => q.key !== item.key))
                                }
                                className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-2 space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-bold text-slate-900 block">Khổ giấy in tem</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLayout('thermal')}
                    className={`p-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                      layout === 'thermal'
                        ? 'border-[#0088ff] bg-blue-50 text-[#0070d6]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <div>35×22mm (2 tem/hàng)</div>
                    <div className="font-normal opacity-75">Máy Xprinter</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('a4')}
                    className={`p-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                      layout === 'a4'
                        ? 'border-[#0088ff] bg-blue-50 text-[#0070d6]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <div>Giấy A4 (3 cột)</div>
                    <div className="font-normal opacity-75">Máy in văn phòng</div>
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-sm text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showStoreName}
                    onChange={(e) => setShowStoreName(e.target.checked)}
                  />
                  Hiện tên cửa hàng
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showUnit}
                    onChange={(e) => setShowUnit(e.target.checked)}
                  />
                  Hiện đơn vị tính
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                  />
                  Hiện giá bán
                </label>
              </div>

              {/* Preview single label */}
              <div className="bg-slate-100 rounded-xl p-4 flex flex-col items-center">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Xem trước 1 tem
                </div>
                {queue[0] ? (
                  <div className="bg-white border border-slate-300 rounded px-3 py-2 w-[180px] text-center shadow-sm flex flex-col items-center gap-0.5">
                    {showStoreName && (
                      <div className="text-[9px] text-slate-500 truncate max-w-full">
                        {store?.store_name ?? 'SOPA POS'}
                      </div>
                    )}
                    <div className="text-[10px] font-bold text-slate-900 truncate max-w-full">
                      {queue[0].productName}
                      {showUnit ? ` (${queue[0].unitName})` : ''}
                    </div>
                    <BarcodeSvg value={queue[0].barcode} height={32} width={1.25} fontSize={10} />
                    {showPrice && (
                      <div className="text-xs font-extrabold text-slate-900">
                        {formatVnd(queue[0].sellPrice)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 py-4">Chưa có tem nào</div>
                )}
              </div>
            </div>
          </div>

          <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3">
            <span className="text-sm text-slate-600">
              Tổng cộng: <strong>{expandedLabels.length}</strong> tem mã vạch
            </span>
            <div className="flex gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={handlePrint}
                disabled={expandedLabels.length === 0}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                In tem ngay
              </button>
            </div>
          </div>
        </div>
      </div>
      {printPortal}
    </>
  );
}
