import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { isValidEan13 } from './barcode';

export type BarcodeLayoutId =
  | 'a5_40'
  | 'a4_65'
  | 'a4_100'
  | 'a4_180'
  | 'thermal_1'
  | 'thermal_2'
  | 'thermal_3';

export type BarcodeLabelType = 'code_only' | 'code_name' | 'code_price' | 'full';

export interface BarcodeLayoutConfig {
  id: BarcodeLayoutId;
  label: string;
  pageW: number; // mm
  pageH: number; // mm
  cols: number;
  rows: number;
  marginX: number; // mm
  marginY: number; // mm
  gapX: number; // mm
  gapY: number; // mm
}

export const BARCODE_LAYOUTS: BarcodeLayoutConfig[] = [
  {
    id: 'a5_40',
    label: 'A5 - No.108 - 40 tem',
    pageW: 148,
    pageH: 210,
    cols: 5,
    rows: 8,
    marginX: 4,
    marginY: 8,
    gapX: 2,
    gapY: 2,
  },
  {
    id: 'a4_65',
    label: 'A4 - No.145 - 65 tem',
    pageW: 210,
    pageH: 297,
    cols: 5,
    rows: 13,
    marginX: 4.5,
    marginY: 10.5,
    gapX: 2.5,
    gapY: 0,
  },
  {
    id: 'a4_100',
    label: 'A4 - No.138 - 100 tem',
    pageW: 210,
    pageH: 297,
    cols: 5,
    rows: 20,
    marginX: 4,
    marginY: 7,
    gapX: 2,
    gapY: 0.5,
  },
  {
    id: 'a4_180',
    label: 'A4 - No.146 - 180 tem',
    pageW: 210,
    pageH: 297,
    cols: 9,
    rows: 20,
    marginX: 4,
    marginY: 7,
    gapX: 1,
    gapY: 0.5,
  },
  {
    id: 'thermal_1',
    label: 'Decan nhiệt 1 tem',
    pageW: 50,
    pageH: 30,
    cols: 1,
    rows: 1,
    marginX: 1.5,
    marginY: 1.5,
    gapX: 0,
    gapY: 0,
  },
  {
    id: 'thermal_2',
    label: 'Decan nhiệt 2 tem',
    pageW: 72,
    pageH: 22,
    cols: 2,
    rows: 1,
    marginX: 0,
    marginY: 0.5,
    gapX: 2,
    gapY: 0,
  },
  {
    id: 'thermal_3',
    label: 'AW - No0039 - 3 tem',
    pageW: 105,
    pageH: 22,
    cols: 3,
    rows: 1,
    marginX: 0,
    marginY: 0.5,
    gapX: 0,
    gapY: 0,
  },
];

export const BARCODE_LABEL_TYPES: { id: BarcodeLabelType; label: string }[] = [
  { id: 'code_only', label: 'Chỉ in mã' },
  { id: 'code_name', label: 'In mã và tên hàng hóa' },
  { id: 'code_price', label: 'In mã và giá bán' },
  { id: 'full', label: 'In đầy đủ thông tin' },
];

export interface PdfBarcodeItem {
  barcode: string;
  productName: string;
  unitName: string;
  sellPrice: number;
  qty: number;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 0 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return clipped ? `${clipped}…` : '';
}

function renderLabelToDataUrl(
  item: PdfBarcodeItem,
  cellW: number,
  cellH: number,
  labelType: BarcodeLabelType,
  currency: string
): string {
  const pxPerMm = 12; // ~305 DPI
  const width = Math.max(80, Math.round(cellW * pxPerMm));
  const height = Math.max(50, Math.round(cellH * pxPerMm));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Pure white background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const showName = labelType === 'code_name' || labelType === 'full';
  const showPrice = labelType === 'code_price' || labelType === 'full';

  const padX = Math.max(4, Math.round(width * 0.05));
  const padY = Math.max(4, Math.round(height * 0.06));
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const fontFamily = '"Segoe UI", Arial, Helvetica, sans-serif';
  const nameFontSize = Math.max(10, Math.min(24, Math.round(height * 0.145)));
  const priceFontSize = Math.max(11, Math.min(26, Math.round(height * 0.165)));
  const codeFontSize = Math.max(9, Math.min(20, Math.round(height * 0.115)));

  const nameH = showName ? Math.round(nameFontSize * 1.25) : 0;
  const priceH = showPrice ? Math.round(priceFontSize * 1.2) : 0;
  const gap = Math.max(2, Math.round(height * 0.025));

  const reservedTop = showName ? nameH + gap : 0;
  const reservedBottom = showPrice ? priceH + gap : 0;
  const barcodeBoxH = Math.max(20, innerH - reservedTop - reservedBottom);

  ctx.fillStyle = '#111111';
  ctx.textAlign = 'center';

  // Draw product name on top
  if (showName) {
    ctx.textBaseline = 'top';
    ctx.font = `700 ${nameFontSize}px ${fontFamily}`;
    const labelName = truncateText(ctx, item.productName, innerW);
    ctx.fillText(labelName, width / 2, padY);
  }

  // Render barcode onto offscreen canvas
  const bcCanvas = document.createElement('canvas');
  const codeValue = (item.barcode || '').trim() || '000000000000';
  const barcodeBarsH = Math.max(14, barcodeBoxH - codeFontSize - 6);
  const drawBarcode = (format: 'EAN13' | 'CODE128') => {
    JsBarcode(bcCanvas, codeValue, {
      format,
      width: Math.max(1.5, Math.min(3, width / 160)),
      height: barcodeBarsH,
      displayValue: true,
      fontSize: codeFontSize,
      font: 'Arial',
      margin: 0,
      textMargin: 2,
      background: '#ffffff',
      lineColor: '#000000',
    });
  };
  try {
    drawBarcode(isValidEan13(codeValue) ? 'EAN13' : 'CODE128');
  } catch {
    try {
      drawBarcode('CODE128');
    } catch {
      // Fallback plain text if JsBarcode rejects exotic chars
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${codeFontSize}px ${fontFamily}`;
      ctx.fillText(truncateText(ctx, codeValue, innerW), width / 2, padY + reservedTop + barcodeBoxH / 2);
    }
  }

  if (bcCanvas.width > 0 && bcCanvas.height > 0) {
    const scale = Math.min(innerW / bcCanvas.width, barcodeBoxH / bcCanvas.height);
    const drawW = bcCanvas.width * scale;
    const drawH = bcCanvas.height * scale;
    const drawX = (width - drawW) / 2;
    const drawY = padY + reservedTop + (barcodeBoxH - drawH) / 2;
    ctx.drawImage(bcCanvas, drawX, drawY, drawW, drawH);
  }

  // Draw price at bottom
  if (showPrice) {
    ctx.textBaseline = 'bottom';
    ctx.font = `800 ${priceFontSize}px ${fontFamily}`;
    const formattedPrice = Math.round(item.sellPrice || 0).toLocaleString('vi-VN');
    const suffix = currency.trim() ? ` ${currency.trim()}` : '';
    ctx.fillText(
      truncateText(ctx, `${formattedPrice}${suffix}`, innerW),
      width / 2,
      height - padY
    );
  }

  return canvas.toDataURL('image/png');
}

function buildFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  return `in-ma-vach-${stamp}.pdf`;
}

export function generateBarcodePdf({
  items,
  layoutId,
  labelType,
  copies = 1,
  currency = '',
}: {
  items: PdfBarcodeItem[];
  layoutId: BarcodeLayoutId;
  labelType: BarcodeLabelType;
  copies?: number;
  currency?: string;
}): number {
  const layout = BARCODE_LAYOUTS.find((l) => l.id === layoutId) ?? BARCODE_LAYOUTS[1];
  const safeCopies = Math.max(1, Math.min(100, Math.floor(copies) || 1));

  // Expand slots
  const expanded: PdfBarcodeItem[] = [];
  for (let c = 0; c < safeCopies; c++) {
    for (const item of items) {
      const q = Math.max(0, Math.min(500, Math.floor(item.qty) || 0));
      for (let i = 0; i < q; i++) {
        expanded.push(item);
      }
    }
  }

  if (expanded.length === 0) return 0;

  const cellW = (layout.pageW - layout.marginX * 2 - layout.gapX * (layout.cols - 1)) / layout.cols;
  const cellH = (layout.pageH - layout.marginY * 2 - layout.gapY * (layout.rows - 1)) / layout.rows;
  const perPage = layout.cols * layout.rows;

  const orientation = layout.pageW > layout.pageH ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [layout.pageW, layout.pageH],
    compress: true,
  });

  // Cache rendered PNG per unique item
  const cache = new Map<string, string>();
  const getImg = (it: PdfBarcodeItem) => {
    const key = `${it.barcode}|${it.productName}|${it.sellPrice}`;
    const existing = cache.get(key);
    if (existing) return existing;
    const url = renderLabelToDataUrl(it, cellW, cellH, labelType, currency);
    cache.set(key, url);
    return url;
  };

  for (let i = 0; i < expanded.length; i++) {
    const pageIdx = Math.floor(i / perPage);
    const slotIdx = i % perPage;
    if (slotIdx === 0 && pageIdx > 0) {
      doc.addPage([layout.pageW, layout.pageH], orientation);
    }

    const row = Math.floor(slotIdx / layout.cols);
    const col = slotIdx % layout.cols;
    const x = layout.marginX + col * (cellW + layout.gapX);
    const y = layout.marginY + row * (cellH + layout.gapY);

    const imgData = getImg(expanded[i]);
    if (imgData) {
      doc.addImage(imgData, 'PNG', x, y, cellW, cellH, undefined, 'FAST');
    }
  }

  doc.save(buildFilename());
  return expanded.length;
}
