import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';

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
    label: 'Decan nhiệt 1 tem (35×22mm)',
    pageW: 35,
    pageH: 22,
    cols: 1,
    rows: 1,
    marginX: 0.8,
    marginY: 0.8,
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
    marginY: 0.8,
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
    marginY: 0.8,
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

interface VectorFontData {
  tinosRegular: string;
  tinosBold: string;
  arimoRegular: string;
}

const PT_TO_MM = 0.352778;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

let cachedFontsPromise: Promise<VectorFontData | null> | null = null;

export function loadVectorFonts(): Promise<VectorFontData | null> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = (async () => {
      try {
        const [regRes, boldRes, arimoRes] = await Promise.all([
          fetch('/fonts/Tinos-Regular.ttf'),
          fetch('/fonts/Tinos-Bold.ttf'),
          fetch('/fonts/Arimo-Regular.ttf'),
        ]);
        if (!regRes.ok || !boldRes.ok || !arimoRes.ok) {
          throw new Error('Failed to fetch one or more font files');
        }
        const [regBuf, boldBuf, arimoBuf] = await Promise.all([
          regRes.arrayBuffer(),
          boldRes.arrayBuffer(),
          arimoRes.arrayBuffer(),
        ]);
        return {
          tinosRegular: arrayBufferToBase64(regBuf),
          tinosBold: arrayBufferToBase64(boldBuf),
          arimoRegular: arrayBufferToBase64(arimoBuf),
        };
      } catch {
        cachedFontsPromise = null;
        return null;
      }
    })();
  }
  return cachedFontsPromise;
}

export function encodeBarcodeBits(code: string): string {
  const trimmed = (code || '').trim() || '000000000000';
  const runEncode = (val: string): string => {
    const out: { encodings?: { data: string }[] } = {};
    JsBarcode(out, val, {
      format: 'CODE128',
      displayValue: false,
      margin: 0,
    });
    const bits = (out.encodings ?? []).map((e) => e.data).join('');
    if (!bits) throw new Error('Empty barcode encoding');
    return bits;
  };
  try {
    return runEncode(trimmed);
  } catch {
    const asciiSafe = trimmed.replace(/[^\x20-\x7E]/g, '').trim() || '000000000000';
    return runEncode(asciiSafe);
  }
}

function fitFontSize(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  initialPt: number,
  minPt: number
): number {
  let pt = initialPt;
  doc.setFontSize(pt);
  while (pt > minPt && doc.getTextWidth(text) > maxWidth) {
    pt = Math.max(minPt, Number((pt - 0.2).toFixed(2)));
    doc.setFontSize(pt);
  }
  return pt;
}

function wrapProductName(
  doc: jsPDF,
  rawName: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];
  const rawLines = doc.splitTextToSize(cleaned, maxWidth) as string[];
  if (rawLines.length <= maxLines) return rawLines;

  const kept = rawLines.slice(0, maxLines - 1);
  let tail = rawLines.slice(maxLines - 1).join(' ').trim();
  while (tail.length > 0 && doc.getTextWidth(`${tail}…`) > maxWidth) {
    tail = tail.slice(0, -1).trimEnd();
  }
  kept.push(tail ? `${tail}…` : '');
  return kept.filter(Boolean);
}

function drawVectorLabel(
  doc: jsPDF,
  item: PdfBarcodeItem,
  x: number,
  y: number,
  cellW: number,
  cellH: number,
  labelType: BarcodeLabelType,
  currency: string,
  hasCustomFonts: boolean
): void {
  const serifFont = hasCustomFonts ? 'Tinos' : 'times';
  const sansFont = hasCustomFonts ? 'Arimo' : 'helvetica';

  // Pure black ink for crisp thermal printing (no anti-aliased gray)
  doc.setFillColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);

  const padX = Math.max(0.8, Math.min(1.6, cellW * 0.04));
  const padY = Math.max(0.6, Math.min(1.2, cellH * 0.04));
  const innerW = Math.max(6, cellW - padX * 2);
  const innerH = Math.max(6, cellH - padY * 2);
  const centerX = x + cellW / 2;

  const showPrice = labelType === 'code_price' || labelType === 'full';
  const showName = labelType === 'code_name' || labelType === 'full';

  const codeValue = (item.barcode || '').trim() || '000000000000';
  const bits = encodeBarcodeBits(codeValue);

  // 1. Measure code line
  doc.setFont(sansFont, 'normal');
  const codePt = fitFontSize(doc, codeValue, innerW, clamp(cellH * 0.29, 4.6, 7.0), 4.2);
  const codeH = codePt * PT_TO_MM * 1.08;

  // 2. Measure price line (matches Suno style: "105.000VNĐ")
  const formattedPrice = Math.round(item.sellPrice || 0).toLocaleString('vi-VN');
  const priceText = `${formattedPrice}${currency.trim()}`;
  let pricePt = clamp(cellH * 0.39, 5.5, 9.2);
  if (showPrice) {
    doc.setFont(serifFont, 'bold');
    pricePt = fitFontSize(doc, priceText, innerW, pricePt, 4.8);
  }
  const priceH = showPrice ? pricePt * PT_TO_MM * 1.15 : 0;

  // 3. Measure wrapped product name (up to 2 centered lines)
  const namePt = clamp(cellH * 0.31, 4.6, 7.2);
  const maxNameLines = cellH >= 15.5 ? 2 : 1;
  let nameLines: string[] = [];
  if (showName && item.productName.trim()) {
    doc.setFont(serifFont, 'normal');
    doc.setFontSize(namePt);
    nameLines = wrapProductName(doc, item.productName, innerW, maxNameLines);
  }
  const nameLineH = namePt * PT_TO_MM * 1.15;
  const nameBlockH = showName ? nameLines.length * nameLineH : 0;

  // 4. Vertical spacing & barcode height
  const gapBarCode = Math.max(0.35, cellH * 0.02);
  const gapAfterCode = showPrice || (showName && nameLines.length > 0) ? Math.max(0.45, cellH * 0.028) : 0;
  const gapPriceName = showPrice && showName && nameLines.length > 0 ? Math.max(0.25, cellH * 0.015) : 0;

  const fixedTextH = gapBarCode + codeH + gapAfterCode + priceH + gapPriceName + nameBlockH;
  const targetBarH =
    labelType === 'full'
      ? innerH * 0.32
      : labelType === 'code_price' || labelType === 'code_name'
        ? innerH * 0.44
        : innerH * 0.6;
  const maxAllowedBarH = Math.max(3.2, innerH - fixedTextH);
  const barH = Math.max(3.2, Math.min(targetBarH, maxAllowedBarH));

  const totalBlockH = barH + fixedTextH;
  let curY = y + padY + Math.max(0, (innerH - totalBlockH) / 2);

  // 5. Draw pure-vector CODE128 bars with quiet zones & merged runs
  const quietX = Math.max(1.4, Math.min(2.6, cellW * 0.075));
  const availBarW = Math.max(10, cellW - quietX * 2);
  const maxModuleW = Math.min(0.42, availBarW / 82);
  const moduleW = Math.min(availBarW / bits.length, maxModuleW);
  const totalBarW = bits.length * moduleW;
  const barStartX = x + (cellW - totalBarW) / 2;

  let runStart = -1;
  for (let i = 0; i <= bits.length; i++) {
    const isBar = i < bits.length && bits[i] === '1';
    if (isBar && runStart === -1) {
      runStart = i;
    } else if (!isBar && runStart !== -1) {
      const runLen = i - runStart;
      doc.rect(barStartX + runStart * moduleW, curY, runLen * moduleW, barH, 'F');
      runStart = -1;
    }
  }
  curY += barH + gapBarCode;

  // 6. Barcode human-readable text (Arimo regular)
  doc.setFont(sansFont, 'normal');
  doc.setFontSize(codePt);
  doc.text(codeValue, centerX, curY, { align: 'center', baseline: 'top' });
  curY += codeH + gapAfterCode;

  // 7. Price (Tinos bold)
  if (showPrice) {
    doc.setFont(serifFont, 'bold');
    doc.setFontSize(pricePt);
    doc.text(priceText, centerX, curY, { align: 'center', baseline: 'top' });
    curY += priceH + gapPriceName;
  }

  // 8. Product name (Tinos regular, up to 2 centered lines)
  if (showName && nameLines.length > 0) {
    doc.setFont(serifFont, 'normal');
    doc.setFontSize(namePt);
    for (let i = 0; i < nameLines.length; i++) {
      doc.text(nameLines[i], centerX, curY + i * nameLineH, {
        align: 'center',
        baseline: 'top',
      });
    }
  }
}

function buildFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  return `in-ma-vach-${stamp}.pdf`;
}

export function createBarcodePdfDoc({
  items,
  layoutId,
  labelType,
  copies = 1,
  currency = 'VNĐ',
  fonts,
}: {
  items: PdfBarcodeItem[];
  layoutId: BarcodeLayoutId;
  labelType: BarcodeLabelType;
  copies?: number;
  currency?: string;
  fonts?: VectorFontData | null;
}): { doc: jsPDF; count: number } | null {
  const layout = BARCODE_LAYOUTS.find((l) => l.id === layoutId) ?? BARCODE_LAYOUTS[1];
  const safeCopies = Math.max(1, Math.min(100, Math.floor(copies) || 1));

  const expanded: PdfBarcodeItem[] = [];
  for (let c = 0; c < safeCopies; c++) {
    for (const item of items) {
      const q = Math.max(0, Math.min(500, Math.floor(item.qty) || 0));
      for (let i = 0; i < q; i++) {
        expanded.push(item);
      }
    }
  }

  if (expanded.length === 0) return null;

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

  const hasCustomFonts = Boolean(fonts);
  if (fonts) {
    doc.addFileToVFS('Tinos-Regular.ttf', fonts.tinosRegular);
    doc.addFont('Tinos-Regular.ttf', 'Tinos', 'normal');
    doc.addFileToVFS('Tinos-Bold.ttf', fonts.tinosBold);
    doc.addFont('Tinos-Bold.ttf', 'Tinos', 'bold');
    doc.addFileToVFS('Arimo-Regular.ttf', fonts.arimoRegular);
    doc.addFont('Arimo-Regular.ttf', 'Arimo', 'normal');
  }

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

    drawVectorLabel(doc, expanded[i], x, y, cellW, cellH, labelType, currency, hasCustomFonts);
  }

  return { doc, count: expanded.length };
}

export async function generateBarcodePdf({
  items,
  layoutId,
  labelType,
  copies = 1,
  currency = 'VNĐ',
}: {
  items: PdfBarcodeItem[];
  layoutId: BarcodeLayoutId;
  labelType: BarcodeLabelType;
  copies?: number;
  currency?: string;
}): Promise<number> {
  const fonts = await loadVectorFonts();
  const built = createBarcodePdfDoc({ items, layoutId, labelType, copies, currency, fonts });
  if (!built) return 0;
  built.doc.save(buildFilename());
  return built.count;
}
