import { useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CloudUpload, Printer, Settings, Trash2 } from 'lucide-react';
import type { ProductUnit, ProductWithUnits } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { parseExcelFile, parseNumber } from '../lib/excel';
import {
  BARCODE_LABEL_TYPES,
  BARCODE_LAYOUTS,
  encodeBarcodeBits,
  generateBarcodePdf,
  type BarcodeLabelType,
  type BarcodeLayoutId,
} from '../lib/barcodePdf';
import ProductSearchInput from '../components/ProductSearchInput';
import { formatMoney } from '../components/SunoUI';

interface PrintQueueRow {
  key: string;
  productId: string;
  productName: string;
  barcode: string;
  unitId: string;
  unitName: string;
  sellPrice: number;
  qty: number;
  units: ProductUnit[];
}

function buildRowFromProduct(p: ProductWithUnits, unitOverride?: ProductUnit, qty = 1): PrintQueueRow | null {
  const unit = unitOverride ?? p.units.find((u) => u.is_base === 1) ?? p.units[0];
  if (!unit) return null;
  return {
    key: `${p.id}::${unit.id}`,
    productId: p.id,
    productName: p.name,
    barcode: unit.barcode || p.sku,
    unitId: unit.id,
    unitName: unit.unit_name,
    sellPrice: unit.sell_price,
    qty,
    units: p.units,
  };
}

export default function BarcodePrintPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<PrintQueueRow[]>(() => {
    const state = location.state as { selectedProducts?: ProductWithUnits[] } | null;
    const preselected = state?.selectedProducts ?? [];
    const list: PrintQueueRow[] = [];
    for (const p of preselected) {
      const r = buildRowFromProduct(p, undefined, 1);
      if (r) list.push(r);
    }
    return list;
  });

  const [layoutId, setLayoutId] = useState<BarcodeLayoutId>('a4_65');
  const [labelType, setLabelType] = useState<BarcodeLabelType>('full');
  const [copies, setCopies] = useState<string>('1');
  const [currency, setCurrency] = useState<string>('VNĐ');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const totalLabels = useMemo(() => {
    const c = Math.max(1, Math.floor(Number(copies) || 1));
    return rows.reduce((sum, r) => sum + Math.max(0, Math.floor(r.qty) || 0), 0) * c;
  }, [copies, rows]);

  function addProduct(product: ProductWithUnits, unit: ProductUnit, qty = 1) {
    const newRow = buildRowFromProduct(product, unit, qty);
    if (!newRow) return;
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.key === newRow.key);
      if (idx >= 0) {
        return prev.map((r, i) => (i === idx ? { ...r, qty: r.qty + qty } : r));
      }
      return [...prev, newRow];
    });
  }

  function changeRowUnit(key: string, nextUnitId: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        const nextU = r.units.find((u) => u.id === nextUnitId);
        if (!nextU) return r;
        return {
          ...r,
          unitId: nextU.id,
          unitName: nextU.unit_name,
          barcode: nextU.barcode || r.barcode,
          sellPrice: nextU.sell_price,
        };
      })
    );
  }

  async function handleImportExcel(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setNotice(null);
    try {
      const { headers, rows: excelRows } = await parseExcelFile(file);
      const norm = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .trim();

      const codeCol =
        headers.find((h) =>
          ['ma', 'ma hang', 'ma hang hoa', 'ma vach', 'barcode', 'sku', 'ma sku'].includes(norm(h))
        ) ?? headers[0];
      const qtyCol = headers.find((h) =>
        ['sl', 'so luong', 'sl tem', 'qty', 'quantity'].includes(norm(h))
      );

      let added = 0;
      let missed = 0;

      for (const row of excelRows) {
        const code = String(row[codeCol] ?? '').trim();
        if (!code) continue;
        const qty = Math.max(1, Math.round(qtyCol ? parseNumber(row[qtyCol], 1) : 1));
        try {
          const res = await apiFetch<{ product: ProductWithUnits; matched_unit: ProductUnit }>(
            `/api/products/barcode/${encodeURIComponent(code)}`
          );
          addProduct(res.product, res.matched_unit, qty);
          added++;
        } catch {
          try {
            const sr = await apiFetch<{ products: ProductWithUnits[] }>(
              `/api/products?status=active&q=${encodeURIComponent(code)}&limit=1&skip_count=1`
            );
            const first = sr.products[0];
            const unit = first?.units.find((u) => u.is_base === 1) ?? first?.units[0];
            if (first && unit) {
              addProduct(first, unit, qty);
              added++;
            } else {
              missed++;
            }
          } catch {
            missed++;
          }
        }
      }

      setNotice({
        type: added > 0 ? 'ok' : 'err',
        text: `Đã nạp ${added} mặt hàng từ file Excel${missed > 0 ? ` (${missed} mã không tìm thấy)` : ''}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể đọc file Excel.',
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleDownloadPdf() {
    if (rows.length === 0 || totalLabels === 0) return;
    setExporting(true);
    setNotice(null);
    try {
      const count = await generateBarcodePdf({
        items: rows.map((r) => ({
          barcode: r.barcode,
          productName: r.productName,
          unitName: r.unitName,
          sellPrice: r.sellPrice,
          qty: r.qty,
        })),
        layoutId,
        labelType,
        copies: Number(copies) || 1,
        currency,
      });
      setNotice({
        type: 'ok',
        text: `Đã tạo và tải xuống file PDF gồm ${count} tem mã vạch.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi khi tạo file PDF mã vạch.',
      });
    } finally {
      setExporting(false);
    }
  }

  const previewItem = useMemo(() => {
    const first = rows[0];
    if (first) {
      return {
        barcode: first.barcode || '000000000000',
        productName: first.productName,
        sellPrice: first.sellPrice,
        isSample: false,
      };
    }
    return {
      barcode: '8934588017117',
      productName: 'Pepsi vàng 320ml lon',
      sellPrice: 9000,
      isSample: true,
    };
  }, [rows]);

  const previewBarcodeSvg = useMemo(() => {
    try {
      const bits = encodeBarcodeBits(previewItem.barcode);
      const runs: { x: number; w: number }[] = [];
      let start = -1;
      for (let i = 0; i <= bits.length; i++) {
        const isBar = i < bits.length && bits[i] === '1';
        if (isBar && start === -1) start = i;
        else if (!isBar && start !== -1) {
          runs.push({ x: start, w: i - start });
          start = -1;
        }
      }
      return { width: bits.length, runs };
    } catch {
      return null;
    }
  }, [previewItem.barcode]);

  const previewShowPrice = labelType === 'code_price' || labelType === 'full';
  const previewShowName = labelType === 'code_name' || labelType === 'full';
  const previewPriceText = `${Math.round(previewItem.sellPrice || 0).toLocaleString('vi-VN')}${currency.trim()}`;

  const canExport = rows.length > 0 && totalLabels > 0 && !exporting;

  const actionButtons = (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={!canExport}
        onClick={handleDownloadPdf}
        className={`suno-btn ${canExport ? 'suno-btn-primary' : 'suno-btn-default'}`}
      >
        <Printer className="w-4 h-4" />
        {exporting ? 'Đang tạo PDF...' : 'Tải về file PDF'}
      </button>
      <button
        type="button"
        onClick={() => navigate('/products')}
        className="suno-btn suno-btn-default"
      >
        <ArrowLeft className="w-4 h-4" />
        Trở về
      </button>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">In mã vạch</h3>
        {actionButtons}
      </div>

      {notice && (
        <div
          className={`px-3 py-2 text-[13px] rounded-[2px] border ${
            notice.type === 'ok'
              ? 'bg-[#dff0d8] border-[#d6e9c6] text-[#3c763d]'
              : 'bg-[#f2dede] border-[#ebccd1] text-[#a94442]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Search + Table */}
        <div className="lg:col-span-8 space-y-2">
          <div className="flex items-center gap-1.5">
            <div className="flex-1">
              <ProductSearchInput
                mode="pos"
                autoFocus
                hideSearchIcon
                placeholder="Nhập mã barcode hoặc tên hàng hóa"
                onSelect={(prod, unit) => addProduct(prod, unit, 1)}
                inputClassName="suno-input w-full pr-10 text-[#393939] placeholder:text-[#999999] caret-[#393939]"
              />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleImportExcel(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="suno-btn suno-btn-primary"
            >
              <CloudUpload className="w-4 h-4" />
              {importing ? 'Đang nhập...' : 'Nhập excel'}
            </button>
          </div>

          <div className="suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-12 text-center">STT</th>
                  <th className="w-36">Mã</th>
                  <th>Tên hàng hóa</th>
                  <th className="w-24 text-center">SL Tem</th>
                  <th className="w-28 text-right">Giá bán</th>
                  <th className="w-12 text-center" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={r.key}>
                    <td className="text-center text-[#555]">{idx + 1}</td>
                    <td className="font-mono text-[12.5px]">{r.barcode}</td>
                    <td>
                      <div className="font-medium text-[#393939]">{r.productName}</div>
                      {r.units.length > 1 && (
                        <select
                          value={r.unitId}
                          onChange={(e) => changeRowUnit(r.key, e.target.value)}
                          className="suno-select suno-select-sm mt-1"
                        >
                          {r.units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.unit_name} ({formatMoney(u.sell_price)})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="text-center">
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={r.qty}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1)));
                          setRows((prev) =>
                            prev.map((x) => (x.key === r.key ? { ...x, qty: val } : x))
                          );
                        }}
                        className="suno-input suno-input-sm w-16 text-center"
                      />
                    </td>
                    <td className="text-right font-semibold">{formatMoney(r.sellPrice)}</td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                        className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                        title="Xóa dòng"
                      >
                        <Trash2 className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {rows.length === 0 ? (
            <div className="px-4 py-3 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] rounded-[2px]">
              Nhập tên hoặc mã hàng và nhấn Tìm kiếm
            </div>
          ) : (
            <div className="flex items-center justify-between text-[13px] text-[#555] px-1">
              <span>
                Số mặt hàng: <strong>{rows.length}</strong> • Tổng số tem dự kiến:{' '}
                <strong className="text-[#0b87c9]">{formatMoney(totalLabels)}</strong>
              </span>
              <button
                type="button"
                onClick={() => setRows([])}
                className="text-[#d15b47] hover:underline bg-transparent border-0 cursor-pointer text-[12.5px]"
              >
                Xóa tất cả danh sách
              </button>
            </div>
          )}
        </div>

        {/* RIGHT: Thiết lập in mã vạch */}
        <div className="lg:col-span-4 space-y-5">
          <div className="flex items-center gap-1.5 text-[16px] text-[#428bca] pb-2 border-b border-[#e5e5e5]">
            <Settings className="w-4 h-4" />
            <span>Thiết lập in mã vạch</span>
          </div>

          <div className="space-y-4 text-[13px]">
            {/* Khổ in */}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-4 font-bold text-[#393939] pt-0.5">Khổ in</div>
              <div className="col-span-8 space-y-2">
                {BARCODE_LAYOUTS.map((layout) => (
                  <label
                    key={layout.id}
                    className="flex items-center gap-2 text-[#555] cursor-pointer hover:text-[#2b7dbc]"
                  >
                    <input
                      type="radio"
                      name="barcode_layout"
                      checked={layoutId === layout.id}
                      onChange={() => setLayoutId(layout.id)}
                      className="accent-[#0b87c9]"
                    />
                    <span>{layout.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <hr className="border-[#eeeeee]" />

            {/* Loại tem */}
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-4 font-bold text-[#393939] pt-0.5">Loại tem</div>
              <div className="col-span-8 space-y-2">
                {BARCODE_LABEL_TYPES.map((t) => (
                  <label
                    key={t.id}
                    className="flex items-center gap-2 text-[#555] cursor-pointer hover:text-[#2b7dbc]"
                  >
                    <input
                      type="radio"
                      name="barcode_label_type"
                      checked={labelType === t.id}
                      onChange={() => setLabelType(t.id)}
                      className="accent-[#0b87c9]"
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <hr className="border-[#eeeeee]" />

            {/* SL bản in */}
            <div className="grid grid-cols-12 gap-2 items-center">
              <label className="col-span-4 font-bold text-[#393939]">SL bản in</label>
              <div className="col-span-8">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={copies}
                  onChange={(e) => setCopies(e.target.value)}
                  className="suno-input w-28 text-right"
                />
              </div>
            </div>

            {/* Đơn vị tiền */}
            <div className="grid grid-cols-12 gap-2 items-center">
              <label className="col-span-4 font-bold text-[#393939]">Đơn vị tiền</label>
              <div className="col-span-8">
                <input
                  type="text"
                  maxLength={10}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  placeholder="đ / VNĐ"
                  className="suno-input w-28"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 flex justify-end border-t border-[#e5e5e5]">
            {actionButtons}
          </div>

          {/* Xem trước mẫu tem (chuẩn vector Suno) */}
          <div className="border border-[#e5e5e5] bg-[#f8f9fa] rounded-[3px] p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-bold text-[#555]">Xem trước mẫu tem</span>
              {previewItem.isSample && (
                <span className="text-[11px] text-[#888]">(Mẫu minh họa)</span>
              )}
            </div>
            <div className="flex justify-center">
              <div
                className="bg-white border border-[#d0d0d0] shadow-xs flex flex-col items-center justify-center text-center text-black"
                style={{ width: 210, height: 132, padding: '6px 8px' }}
              >
                {previewBarcodeSvg && (
                  <svg
                    viewBox={`0 0 ${previewBarcodeSvg.width} 38`}
                    preserveAspectRatio="none"
                    className="w-[88%] block"
                    style={{
                      height:
                        labelType === 'full'
                          ? 38
                          : labelType === 'code_only'
                            ? 70
                            : 52,
                    }}
                    shapeRendering="crispEdges"
                  >
                    {previewBarcodeSvg.runs.map((run, idx) => (
                      <rect
                        key={idx}
                        x={run.x}
                        y={0}
                        width={run.w}
                        height={38}
                        fill="#000000"
                      />
                    ))}
                  </svg>
                )}
                <div
                  className="text-black leading-tight mt-[2px]"
                  style={{ fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 11.5 }}
                >
                  {previewItem.barcode}
                </div>
                {previewShowPrice && (
                  <div
                    className="text-black font-bold leading-tight mt-[3px]"
                    style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: 15.5 }}
                  >
                    {previewPriceText}
                  </div>
                )}
                {previewShowName && (
                  <div
                    className="text-black leading-[1.15] mt-[1px] line-clamp-2 max-w-full break-words"
                    style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: 12 }}
                  >
                    {previewItem.productName}
                  </div>
                )}
              </div>
            </div>
            <p className="text-[11px] text-[#777] text-center mt-2 mb-0">
              Xuất PDF vector đen tuyền (CODE128 + Times/Arial) sắc nét cho máy in nhiệt
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
