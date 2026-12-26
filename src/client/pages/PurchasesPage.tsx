import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Download,
  Search,
  Trash2,
  ArrowLeft,
  Save,
  Copy,
  Check,
  Printer,
  CloudUpload,
  Layers,
  Info,
  Calendar,
  Clock,
  X,
} from 'lucide-react';
import type {
  ProductUnit,
  ProductWithUnits,
  PurchaseOrder,
  PurchaseOrderDetail,
  Supplier,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { exportRowsToExcel, parseExcelFile, parseNumber } from '../lib/excel';
import {
  formatMoney,
  formatVnDate,
  monthStartDateInput,
  SunoDateRangeBar,
  SunoModal,
  SunoPaginationFooter,
  todayDateInput,
} from '../components/SunoUI';
import ProductSearchInput from '../components/ProductSearchInput';

interface PoDraftLine {
  product: ProductWithUnits;
  unit: ProductUnit;
  barcode: string;
  quantity: number;
  unit_cost: number;
  sell_price: number;
  vat_rate: number;
}

interface QuotaRow {
  product: ProductWithUnits;
  unit: ProductUnit;
  suggestedQty: number;
  qty: number;
  selected: boolean;
}

function formatCommaNumber(value: number | undefined | null): string {
  return Math.round(value ?? 0).toLocaleString('en-US');
}

function parseNumericInput(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return 0;
  return Math.max(0, Number(digits) || 0);
}

function formatDateDisplay(dateStr: string, timeStr: string): string {
  const today = todayDateInput();
  if (dateStr === today && !timeStr) return 'Hôm nay';
  const [y, m, d] = dateStr.split('-');
  const dmY = y && m && d ? `${d}/${m}/${y}` : dateStr;
  return timeStr ? `${dmY} ${timeStr}` : dmY;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printPurchaseOrderSlip(params: {
  storeName: string;
  storePhone?: string;
  storeAddress?: string;
  poCode: string;
  receivedAtLabel: string;
  supplierName: string;
  userName: string;
  paymentMethod: 'cash' | 'transfer' | 'card';
  subtotal: number;
  vatTotal: number;
  grandTotal: number;
  paidAmount: number;
  debtAmount: number;
  notes: string;
  lines: { barcode: string; name: string; quantity: number; unit_cost: number; line_total: number }[];
}) {
  const payLabel =
    params.paymentMethod === 'cash'
      ? 'Tiền mặt'
      : params.paymentMethod === 'transfer'
        ? 'Chuyển khoản'
        : 'Thẻ';

  const rowsHtml = params.lines
    .map(
      (l, i) => `
      <tr>
        <td style="text-align:center;">${i + 1}</td>
        <td>
          <div style="font-weight:700;">${escapeHtml(l.barcode)}</div>
          <div style="color:#444;">${escapeHtml(l.name)}</div>
        </td>
        <td style="text-align:center;">${l.quantity}</td>
        <td style="text-align:right;">${formatCommaNumber(l.unit_cost)}</td>
        <td style="text-align:right;font-weight:700;">${formatCommaNumber(l.line_total)}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Phiếu nhập ${escapeHtml(params.poCode)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #222; padding: 18px; font-size: 13px; }
    h1 { text-align: center; margin: 6px 0 2px; font-size: 20px; }
    .sub { text-align: center; color: #555; margin-bottom: 14px; font-size: 12px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 20px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; }
    th { background: #f2f2f2; text-align: left; }
    .totals { margin-left: auto; width: 280px; }
    .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
    .totals .grand { font-weight: 700; font-size: 14px; border-top: 1px solid #999; margin-top: 4px; padding-top: 6px; }
    .signs { display: flex; justify-content: space-around; margin-top: 36px; text-align: center; }
    @media print { body { padding: 8px; } }
  </style>
</head>
<body>
  <div style="font-weight:700;font-size:15px;">${escapeHtml(params.storeName)}</div>
  ${params.storeAddress ? `<div style="font-size:12px;color:#555;">${escapeHtml(params.storeAddress)}</div>` : ''}
  ${params.storePhone ? `<div style="font-size:12px;color:#555;">ĐT: ${escapeHtml(params.storePhone)}</div>` : ''}
  <h1>PHIẾU NHẬP KHO</h1>
  <div class="sub">Mã phiếu: <strong>${escapeHtml(params.poCode)}</strong></div>
  <div class="meta">
    <div><strong>Nhà cung cấp:</strong> ${escapeHtml(params.supplierName || 'Chưa chọn')}</div>
    <div><strong>Ngày nhập:</strong> ${escapeHtml(params.receivedAtLabel)}</div>
    <div><strong>Người nhập:</strong> ${escapeHtml(params.userName)}</div>
    <div><strong>Hình thức:</strong> ${payLabel}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:42px;text-align:center;">STT</th>
        <th>Hàng hóa</th>
        <th style="width:70px;text-align:center;">Số lượng</th>
        <th style="width:100px;text-align:right;">Giá vốn</th>
        <th style="width:110px;text-align:right;">Thành tiền</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div><span>Tiền hàng:</span><span>${formatCommaNumber(params.subtotal)}</span></div>
    <div><span>Tiền thuế:</span><span>${formatCommaNumber(params.vatTotal)}</span></div>
    <div class="grand"><span>Tổng cộng:</span><span>${formatCommaNumber(params.grandTotal)}</span></div>
    <div><span>Thanh toán:</span><span>${formatCommaNumber(params.paidAmount)}</span></div>
    <div><span>Còn nợ:</span><span>${formatCommaNumber(params.debtAmount)}</span></div>
  </div>
  ${params.notes ? `<div style="margin-top:10px;"><strong>Ghi chú:</strong> ${escapeHtml(params.notes)}</div>` : ''}
  <div class="signs">
    <div><strong>Người lập phiếu</strong><br /><br /><br />${escapeHtml(params.userName)}</div>
    <div><strong>Nhà cung cấp</strong><br /><br /><br /></div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => iframe.remove(), 1500);
      }
    }, 150);
  } else {
    iframe.remove();
  }
}

export default function PurchasesPage() {
  const { store, user } = useAuth();
  const [view, setView] = useState<'list' | 'create' | 'detail'>('list');

  const [pos, setPos] = useState<(PurchaseOrder & { total_qty?: number })[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalDebt, setTotalDebt] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'debt' | 'draft' | 'deleted'>('all');
  const [from, setFrom] = useState(monthStartDateInput());
  const [to, setTo] = useState(todayDateInput());

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [detailPo, setDetailPo] = useState<PurchaseOrderDetail | null>(null);
  const [msg, setMsg] = useState('');
  const [detailActionBusy, setDetailActionBusy] = useState(false);

  // Create form state
  const searchRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const timeInputRef = useRef<HTMLInputElement>(null);

  const [lines, setLines] = useState<PoDraftLine[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [supplierQuery, setSupplierQuery] = useState('');
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [receivedDate, setReceivedDate] = useState(todayDateInput());
  const [receivedTime, setReceivedTime] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer' | 'card'>('cash');
  const [paidTouched, setPaidTouched] = useState(false);
  const [manualPaid, setManualPaid] = useState(0);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Quick Add Supplier Modal
  const [quickSupOpen, setQuickSupOpen] = useState(false);
  const [quickSupName, setQuickSupName] = useState('');
  const [quickSupCode, setQuickSupCode] = useState('');
  const [quickSupPhone, setQuickSupPhone] = useState('');
  const [quickSupAddress, setQuickSupAddress] = useState('');
  const [quickSupEmail, setQuickSupEmail] = useState('');
  const [quickSupTaxCode, setQuickSupTaxCode] = useState('');
  const [quickSupNotes, setQuickSupNotes] = useState('');
  const [quickSupBusy, setQuickSupBusy] = useState(false);
  const [quickSupErr, setQuickSupErr] = useState('');

  // Excel Import Modal
  const [excelOpen, setExcelOpen] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelStatus, setExcelStatus] = useState('');
  const [excelErrors, setExcelErrors] = useState<string[]>([]);
  const excelFileRef = useRef<HTMLInputElement>(null);

  // Định lượng Modal
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaRows, setQuotaRows] = useState<QuotaRow[]>([]);
  const [quotaSearch, setQuotaSearch] = useState('');

  const loadPos = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        from,
        to,
        filter,
        page: String(page),
        limit: String(limit),
      });
      if (q.trim()) qs.set('q', q.trim());
      const res = await apiFetch<{
        purchase_orders: (PurchaseOrder & { total_qty?: number })[];
        total: number;
        total_amount: number;
        total_debt: number;
      }>(`/api/inventory/purchase-orders?${qs.toString()}`);
      setPos(res.purchase_orders);
      setTotal(res.total);
      setTotalAmount(res.total_amount);
      setTotalDebt(res.total_debt);
    } catch {
      // ignore
    }
  }, [filter, from, limit, page, q, to]);

  const loadSuppliers = useCallback(async () => {
    try {
      const r = await apiFetch<{ suppliers: Supplier[] }>('/api/suppliers?limit=200');
      setSuppliers(r.suppliers);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  useEffect(() => {
    if (view === 'list') void loadPos();
  }, [loadPos, view]);

  function resetCreateForm() {
    setLines([]);
    setSupplierId('');
    setSupplierQuery('');
    setSupplierDropdownOpen(false);
    setReceivedDate(todayDateInput());
    setReceivedTime('');
    setPayMethod('cash');
    setPaidTouched(false);
    setManualPaid(0);
    setNotes('');
    setMsg('');
  }

  async function openDetail(id: string) {
    try {
      const r = await apiFetch<{ purchase_order: PurchaseOrderDetail }>(
        `/api/inventory/purchase-orders/${id}`
      );
      setDetailPo(r.purchase_order);
      setMsg('');
      setView('detail');
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không tải được phiếu nhập.');
    }
  }

  function addLine(
    product: ProductWithUnits,
    unit: ProductUnit,
    matchedBarcode?: string | null,
    override?: { quantity?: number; unit_cost?: number; sell_price?: number }
  ) {
    const qtyToAdd = override?.quantity && override.quantity > 0 ? override.quantity : 1;
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id && l.unit.id === unit.id);
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx
            ? {
                ...l,
                quantity: Number((l.quantity + qtyToAdd).toFixed(4)),
                unit_cost: override?.unit_cost !== undefined ? override.unit_cost : l.unit_cost,
                sell_price: override?.sell_price !== undefined ? override.sell_price : l.sell_price,
              }
            : l
        );
      }
      return [
        ...prev,
        {
          product,
          unit,
          barcode: matchedBarcode || unit.barcode || product.sku,
          quantity: qtyToAdd,
          unit_cost:
            override?.unit_cost !== undefined
              ? override.unit_cost
              : Math.round((product.cost_price ?? 0) * unit.conversion_rate),
          sell_price: override?.sell_price !== undefined ? override.sell_price : unit.sell_price,
          vat_rate: 0,
        },
      ];
    });
  }

  const subtotal = lines.reduce((s, l) => s + Math.round(l.quantity * l.unit_cost), 0);
  const vatTotal = lines.reduce(
    (s, l) => s + (l.vat_rate > 0 ? Math.round((l.quantity * l.unit_cost * l.vat_rate) / 100) : 0),
    0
  );
  const grandTotal = Math.max(0, subtotal + vatTotal);
  const effectivePaid = paidTouched ? manualPaid : grandTotal;
  const remainingDebt = Math.max(0, grandTotal - effectivePaid);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === supplierId) ?? null,
    [suppliers, supplierId]
  );

  const filteredSuppliers = useMemo(() => {
    const kw = supplierQuery.trim().toLowerCase();
    if (!kw) return suppliers.slice(0, 30);
    return suppliers
      .filter(
        (s) =>
          s.name.toLowerCase().includes(kw) ||
          s.code.toLowerCase().includes(kw) ||
          (s.phone || '').toLowerCase().includes(kw)
      )
      .slice(0, 30);
  }, [suppliers, supplierQuery]);

  async function submitPo(status: 'draft' | 'completed', printAfter: boolean) {
    if (lines.length === 0) {
      setMsg('Phiếu nhập chưa có sản phẩm nào.');
      return;
    }
    if (effectivePaid > grandTotal) {
      setMsg('Số tiền thanh toán không được vượt quá tổng cộng.');
      return;
    }
    if (status === 'completed' && remainingDebt > 0 && !supplierId) {
      setMsg('Vui lòng chọn nhà cung cấp khi ghi công nợ phiếu nhập.');
      return;
    }

    const receivedAtValue = receivedTime ? `${receivedDate}T${receivedTime}:00+07:00` : receivedDate;

    setSubmitting(true);
    setMsg('');
    try {
      const res = await apiFetch<{
        purchase_order: { id: string; po_code: string };
        message: string;
      }>('/api/inventory/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: supplierId || null,
          discount_amount: 0,
          paid_amount: effectivePaid,
          payment_method: payMethod,
          status,
          received_at: receivedAtValue,
          notes,
          items: lines.map((l) => ({
            product_id: l.product.id,
            unit_id: l.unit.id,
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            sell_price: l.sell_price,
            vat_rate: l.vat_rate,
            batch_code: '',
            expiry_date: null,
          })),
        }),
      });

      if (printAfter) {
        printPurchaseOrderSlip({
          storeName: store?.store_name || 'SOPA POS',
          storePhone: store?.phone,
          storeAddress: store?.address,
          poCode: res.purchase_order.po_code,
          receivedAtLabel: formatDateDisplay(receivedDate, receivedTime),
          supplierName: selectedSupplier?.name || '',
          userName: user?.full_name || '',
          paymentMethod: payMethod,
          subtotal,
          vatTotal,
          grandTotal,
          paidAmount: effectivePaid,
          debtAmount: remainingDebt,
          notes,
          lines: lines.map((l) => ({
            barcode: l.barcode,
            name: l.unit.is_base === 1 ? l.product.name : `${l.product.name} (${l.unit.unit_name})`,
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            line_total: Math.round(l.quantity * l.unit_cost),
          })),
        });
      }

      setMsg(res.message);
      resetCreateForm();
      setMsg(res.message);
      setView('list');
      void loadPos();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Lỗi tạo phiếu nhập.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!quickSupName.trim()) {
      setQuickSupErr('Vui lòng nhập tên nhà cung cấp.');
      return;
    }
    setQuickSupBusy(true);
    setQuickSupErr('');
    try {
      const res = await apiFetch<{ supplier: Supplier; message: string }>('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: quickSupName.trim(),
          code: quickSupCode.trim(),
          phone: quickSupPhone.trim(),
          address: quickSupAddress.trim(),
          email: quickSupEmail.trim(),
          tax_code: quickSupTaxCode.trim(),
          notes: quickSupNotes.trim(),
        }),
      });
      setSuppliers((prev) => [res.supplier, ...prev]);
      setSupplierId(res.supplier.id);
      setSupplierQuery(res.supplier.name);
      setQuickSupOpen(false);
      setQuickSupName('');
      setQuickSupCode('');
      setQuickSupPhone('');
      setQuickSupAddress('');
      setQuickSupEmail('');
      setQuickSupTaxCode('');
      setQuickSupNotes('');
    } catch (err) {
      setQuickSupErr(err instanceof ApiError ? err.message : 'Không thêm được nhà cung cấp.');
    } finally {
      setQuickSupBusy(false);
    }
  }

  async function handleExcelUpload(file: File) {
    setExcelBusy(true);
    setExcelStatus('');
    setExcelErrors([]);
    try {
      const { headers, rows } = await parseExcelFile(file);
      const findKey = (aliases: string[]) =>
        headers.find((h) => {
          const norm = h
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .trim();
          return aliases.some((a) => norm.includes(a));
        });

      const codeKey = findKey(['barcode', 'ma vach', 'ma hang', 'sku', 'code', 'ma sp']) ?? headers[0];
      const qtyKey = findKey(['so luong', 'sl', 'qty', 'quantity']);
      const costKey = findKey(['gia von', 'gia nhap', 'don gia', 'cost']);
      const sellKey = findKey(['gia ban', 'sell', 'price']);

      let matchedCount = 0;
      const errors: string[] = [];

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const code = String(row[codeKey] ?? '').trim();
        if (!code) continue;
        const qty = qtyKey ? Math.max(0.01, parseNumber(row[qtyKey], 1)) : 1;
        const unitCost = costKey && String(row[costKey] ?? '').trim() !== '' ? Math.max(0, Math.round(parseNumber(row[costKey], 0))) : undefined;
        const sellPrice = sellKey && String(row[sellKey] ?? '').trim() !== '' ? Math.max(0, Math.round(parseNumber(row[sellKey], 0))) : undefined;

        let found: { product: ProductWithUnits; unit: ProductUnit; bc: string } | null = null;
        try {
          const r = await apiFetch<{ product: ProductWithUnits; matched_unit: ProductUnit }>(
            `/api/products/barcode/${encodeURIComponent(code)}`
          );
          found = { product: r.product, unit: r.matched_unit, bc: r.matched_unit.barcode ?? r.product.sku };
        } catch {
          try {
            const sr = await apiFetch<{ products: ProductWithUnits[] }>(
              `/api/products?status=active&q=${encodeURIComponent(code)}&limit=5&skip_count=1`
            );
            if (sr.products.length > 0) {
              const p = sr.products[0];
              const u = p.units.find((x) => x.is_base === 1) ?? p.units[0];
              if (u) found = { product: p, unit: u, bc: u.barcode ?? p.sku };
            }
          } catch {
            // ignore
          }
        }

        if (found) {
          addLine(found.product, found.unit, found.bc, {
            quantity: qty,
            unit_cost: unitCost,
            sell_price: sellPrice,
          });
          matchedCount++;
        } else {
          errors.push(`Dòng ${i + 2}: không tìm thấy mã "${code}"`);
        }
      }

      setExcelStatus(`Đã thêm ${matchedCount} sản phẩm vào phiếu nhập.`);
      setExcelErrors(errors);
    } catch (err) {
      setExcelErrors([err instanceof Error ? err.message : 'Không đọc được file Excel.']);
    } finally {
      setExcelBusy(false);
      if (excelFileRef.current) excelFileRef.current.value = '';
    }
  }

  async function openQuotaModal() {
    setQuotaOpen(true);
    setQuotaLoading(true);
    setQuotaSearch('');
    try {
      const res = await apiFetch<{ products: ProductWithUnits[] }>(
        '/api/products?status=active&limit=200&skip_count=1'
      );
      const rows: QuotaRow[] = res.products
        .map((p) => {
          const u = p.units.find((x) => x.is_base === 1) ?? p.units[0];
          if (!u) return null;
          const target = p.max_stock && p.max_stock > p.min_stock ? p.max_stock : Math.max(p.min_stock * 2, 10);
          const isLow = p.total_stock <= p.min_stock;
          const suggested = Math.max(1, Math.ceil(target - Math.max(0, p.total_stock)));
          return {
            product: p,
            unit: u,
            suggestedQty: isLow ? suggested : Math.max(1, Math.ceil((p.max_stock || 0) - p.total_stock)),
            qty: isLow ? suggested : 1,
            selected: isLow,
          } satisfies QuotaRow;
        })
        .filter((x): x is QuotaRow => x !== null)
        .sort((a, b) => {
          const aLow = a.product.total_stock <= a.product.min_stock ? 0 : 1;
          const bLow = b.product.total_stock <= b.product.min_stock ? 0 : 1;
          if (aLow !== bLow) return aLow - bLow;
          return a.product.total_stock - b.product.total_stock;
        });
      setQuotaRows(rows);
    } catch {
      setQuotaRows([]);
    } finally {
      setQuotaLoading(false);
    }
  }

  function applyQuotaRows() {
    const picked = quotaRows.filter((r) => r.selected && r.qty > 0);
    for (const r of picked) {
      addLine(r.product, r.unit, r.unit.barcode ?? r.product.sku, { quantity: r.qty });
    }
    setQuotaOpen(false);
  }

  function triggerDatePicker() {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    el.focus();
    el.click();
  }

  function triggerTimePicker() {
    const el = timeInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // fallback below
      }
    }
    el.focus();
    el.click();
  }

  async function completeDraftPo(id: string) {
    setDetailActionBusy(true);
    setMsg('');
    try {
      const res = await apiFetch<{ message: string }>(`/api/inventory/purchase-orders/${id}/complete`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: 'cash' }),
      });
      setMsg(res.message);
      setView('list');
      void loadPos();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không hoàn thành được phiếu tạm.');
    } finally {
      setDetailActionBusy(false);
    }
  }

  async function deleteDraftPo(id: string) {
    if (!window.confirm('Bạn có chắc muốn xóa phiếu nhập lưu tạm này?')) return;
    setDetailActionBusy(true);
    setMsg('');
    try {
      const res = await apiFetch<{ message: string }>(`/api/inventory/purchase-orders/${id}`, {
        method: 'DELETE',
      });
      setMsg(res.message);
      setView('list');
      void loadPos();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Không xóa được phiếu tạm.');
    } finally {
      setDetailActionBusy(false);
    }
  }

  const renderCreateActions = () => (
    <div className="flex flex-wrap gap-1.5">
      <button
        type="button"
        disabled={submitting}
        onClick={() => void submitPo('draft', false)}
        className="suno-btn suno-btn-primary"
      >
        <Save className="w-3.5 h-3.5" /> Lưu tạm
      </button>
      <button
        type="button"
        disabled={submitting}
        onClick={() => void submitPo('completed', false)}
        className="suno-btn suno-btn-primary"
      >
        <Check className="w-3.5 h-3.5" /> Lưu
      </button>
      <button
        type="button"
        disabled={submitting}
        onClick={() => void submitPo('completed', true)}
        className="suno-btn suno-btn-primary"
      >
        <Printer className="w-3.5 h-3.5" /> Lưu và in
      </button>
      <button
        type="button"
        onClick={() => setView('list')}
        className="suno-btn suno-btn-default"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Hủy
      </button>
    </div>
  );

  // ===== CREATE PO (Exact Suno.vn #/purchase/create layout) =====
  if (view === 'create') {
    const filteredQuota = quotaRows.filter((r) => {
      const kw = quotaSearch.trim().toLowerCase();
      if (!kw) return true;
      return (
        r.product.name.toLowerCase().includes(kw) ||
        r.product.sku.toLowerCase().includes(kw) ||
        (r.unit.barcode ?? '').toLowerCase().includes(kw)
      );
    });

    return (
      <div className="space-y-3">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title font-semibold">Tạo phiếu nhập</h3>
          {renderCreateActions()}
        </div>

        {msg && (
          <div className="p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] text-[13px]">
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left column */}
          <div className="lg:col-span-8">
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 mb-2.5">
              <div className="flex-1 min-w-[220px]">
                <ProductSearchInput
                  inputRef={searchRef}
                  mode="purchase"
                  autoFocus
                  autoSelectSingle
                  hideSearchIcon
                  inputClassName="suno-input w-full pr-12"
                  placeholder="Nhập mã barcode hoặc tên hàng hóa để tìm"
                  onSelect={(prod, unit, bc) => addLine(prod, unit, bc)}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setExcelStatus('');
                  setExcelErrors([]);
                  setExcelOpen(true);
                }}
                className="suno-btn suno-btn-primary"
              >
                <CloudUpload className="w-3.5 h-3.5" /> Nhập excel
              </button>
              <button
                type="button"
                onClick={() => void openQuotaModal()}
                className="suno-btn suno-btn-primary"
              >
                <Layers className="w-3.5 h-3.5" /> Định lượng
              </button>
            </div>

            <div className="suno-table-wrap">
              <table className="suno-table">
                <thead>
                  <tr>
                    <th className="w-11 text-center">STT</th>
                    <th>Hàng hóa</th>
                    <th className="w-36 text-center">
                      <span className="inline-flex items-center justify-center gap-1">
                        Số lượng
                        <span
                          title="Nhập số lượng cần nhập kho"
                          className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#3a87ad] text-white"
                        >
                          <Info className="w-3 h-3" />
                        </span>
                      </span>
                    </th>
                    <th className="w-32 text-right">Giá vốn</th>
                    <th className="w-32 text-right">Thành tiền</th>
                    <th className="w-32 text-right">Giá bán</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-10 text-[#999]">
                        Chưa có hàng hóa nào trong phiếu nhập.
                      </td>
                    </tr>
                  ) : (
                    lines.map((l, idx) => (
                      <tr
                        key={`${l.product.id}-${l.unit.id}`}
                        className="!bg-[#fcf8e3] hover:!bg-[#faf2cc]"
                      >
                        <td className="text-center">{idx + 1}</td>
                        <td>
                          <div className="font-bold text-[#333] leading-snug">{l.barcode}</div>
                          <div className="text-[12.5px] text-[#428bca] leading-snug">
                            {l.product.name}
                            {l.unit.is_base === 0 ? ` (${l.unit.unit_name})` : ''}
                          </div>
                        </td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={l.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, quantity: Math.max(0.01, Number(e.target.value) || 0.01) }
                                    : x
                                )
                              )
                            }
                            className="suno-input suno-input-sm w-28 text-center bg-white"
                          />
                        </td>
                        <td className="text-right">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={formatCommaNumber(l.unit_cost)}
                            onChange={(e) => {
                              const nextVal = parseNumericInput(e.target.value);
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, unit_cost: nextVal } : x))
                              );
                            }}
                            className="suno-input suno-input-sm w-24 text-right bg-white"
                          />
                        </td>
                        <td className="text-right text-[#333]">
                          {formatCommaNumber(Math.round(l.quantity * l.unit_cost))}
                        </td>
                        <td className="text-right">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={formatCommaNumber(l.sell_price)}
                            onChange={(e) => {
                              const nextVal = parseNumericInput(e.target.value);
                              setLines((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, sell_price: nextVal } : x))
                              );
                            }}
                            className="suno-input suno-input-sm w-24 text-right bg-white"
                          />
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-[#dd5a43] hover:text-[#b74635] cursor-pointer"
                            title="Xóa dòng"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right column — flat Suno sections */}
          <div className="lg:col-span-4 space-y-5">
            {/* Section 1: Thông tin phiếu nhập */}
            <div>
              <div className="flex items-center gap-1.5 text-[#5b9bd5] text-[15px] pb-1.5 mb-3 border-b border-[#d5e5e5]">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#5b9bd5] text-white shrink-0">
                  <Info className="w-3 h-3" />
                </span>
                <span>Thông tin phiếu nhập</span>
              </div>

              <div className="space-y-2.5 text-[13px]">
                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Mã phiếu
                  </label>
                  <div className="col-span-7">
                    <input
                      disabled
                      value="Hệ thống tự tạo"
                      className="suno-input w-full !bg-[#eeeeee] text-[#888]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Nhà cung cấp
                  </label>
                  <div className="col-span-7 relative">
                    <div className="flex">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type="text"
                          value={supplierQuery}
                          onFocus={() => setSupplierDropdownOpen(true)}
                          onBlur={() => setTimeout(() => setSupplierDropdownOpen(false), 160)}
                          onChange={(e) => {
                            setSupplierQuery(e.target.value);
                            if (supplierId) setSupplierId('');
                            setSupplierDropdownOpen(true);
                          }}
                          placeholder="Tìm nhà cung cấp"
                          className="suno-input w-full rounded-r-none border-r-0 pr-7"
                        />
                        {(supplierId || supplierQuery) && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setSupplierId('');
                              setSupplierQuery('');
                              setSupplierDropdownOpen(false);
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#999] hover:text-[#333] cursor-pointer"
                            title="Bỏ chọn"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickSupErr('');
                          setQuickSupName(supplierId ? '' : supplierQuery.trim());
                          setQuickSupOpen(true);
                        }}
                        title="Thêm nhà cung cấp mới"
                        className="w-[34px] h-[34px] bg-[#428bca] hover:bg-[#3071a9] text-white rounded-r-[3px] shrink-0 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    {supplierDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-0.5 bg-white border border-[#ccc] shadow-lg z-30 max-h-52 overflow-y-auto">
                        {filteredSuppliers.length === 0 ? (
                          <div className="px-3 py-2 text-[12px] text-[#999]">
                            Không tìm thấy nhà cung cấp.
                          </div>
                        ) : (
                          filteredSuppliers.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setSupplierId(s.id);
                                setSupplierQuery(s.name);
                                setSupplierDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-[#eef5fb] cursor-pointer block ${
                                s.id === supplierId ? 'bg-[#e8f4fc] font-semibold' : ''
                              }`}
                            >
                              <div className="text-[#333]">{s.name}</div>
                              <div className="text-[11px] text-[#777]">
                                {s.code}
                                {s.phone ? ` • ${s.phone}` : ''}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Ngày nhập
                  </label>
                  <div className="col-span-7 relative flex">
                    <input
                      readOnly
                      value={formatDateDisplay(receivedDate, receivedTime)}
                      onClick={triggerDatePicker}
                      className="suno-input flex-1 min-w-0 rounded-r-none border-r-0 cursor-pointer bg-white"
                    />
                    <button
                      type="button"
                      onClick={triggerDatePicker}
                      title="Chọn ngày"
                      className="w-[30px] h-[34px] border border-[#d5d5d5] border-r-0 bg-white hover:bg-[#f5f5f5] text-[#555] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={triggerTimePicker}
                      title="Chọn giờ"
                      className="w-[30px] h-[34px] border border-[#d5d5d5] rounded-r-[3px] bg-white hover:bg-[#f5f5f5] text-[#555] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Clock className="w-3.5 h-3.5" />
                    </button>
                    <input
                      ref={dateInputRef}
                      type="date"
                      value={receivedDate}
                      onChange={(e) => setReceivedDate(e.target.value || todayDateInput())}
                      className="sr-only"
                      tabIndex={-1}
                    />
                    <input
                      ref={timeInputRef}
                      type="time"
                      value={receivedTime}
                      onChange={(e) => setReceivedTime(e.target.value)}
                      className="sr-only"
                      tabIndex={-1}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 min-h-[26px]">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Người nhập
                  </label>
                  <div className="col-span-7 text-[#393939]">{user?.full_name ?? ''}</div>
                </div>

                <div className="grid grid-cols-12 items-start gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939] pt-1.5">
                    Ghi chú
                  </label>
                  <div className="col-span-7">
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Thêm ghi chú"
                      className="w-full border border-[#d5d5d5] rounded-[3px] px-2.5 py-1.5 text-[13px] outline-none focus:border-[#0b87c9] resize-y"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Thông tin thanh toán */}
            <div>
              <div className="flex items-center gap-1.5 text-[#5b9bd5] text-[15px] pb-1.5 mb-3 border-b border-[#d5e5e5]">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#5b9bd5] text-white shrink-0">
                  <Info className="w-3 h-3" />
                </span>
                <span>Thông tin thanh toán</span>
              </div>

              <div className="space-y-2.5 text-[13px]">
                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Hình thức
                  </label>
                  <div className="col-span-7 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                    <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
                      <input
                        type="radio"
                        name="po-pay-method"
                        checked={payMethod === 'cash'}
                        onChange={() => setPayMethod('cash')}
                      />
                      Tiền mặt
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
                      <input
                        type="radio"
                        name="po-pay-method"
                        checked={payMethod === 'transfer'}
                        onChange={() => setPayMethod('transfer')}
                      />
                      CK
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
                      <input
                        type="radio"
                        name="po-pay-method"
                        checked={payMethod === 'card'}
                        onChange={() => setPayMethod('card')}
                      />
                      Thẻ
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 min-h-[24px]">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Tiền hàng
                  </label>
                  <div className="col-span-7 text-[#393939]">{formatCommaNumber(subtotal)}</div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 min-h-[24px]">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Tiền thuế
                  </label>
                  <div className="col-span-7 text-[#393939]">{formatCommaNumber(vatTotal)}</div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 min-h-[24px]">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Tổng cộng
                  </label>
                  <div className="col-span-7 text-[#393939]">{formatCommaNumber(grandTotal)}</div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Thanh toán
                  </label>
                  <div className="col-span-7">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formatCommaNumber(effectivePaid)}
                      onChange={(e) => {
                        setPaidTouched(true);
                        setManualPaid(parseNumericInput(e.target.value));
                      }}
                      className="suno-input w-full bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center gap-2 min-h-[24px]">
                  <label className="col-span-5 font-bold text-[12.5px] text-[#393939]">
                    Còn nợ
                  </label>
                  <div className="col-span-7 text-[#393939]">{formatCommaNumber(remainingDebt)}</div>
                </div>
              </div>
            </div>

            {/* Bottom action buttons matching Suno */}
            <div className="flex justify-end pt-2">{renderCreateActions()}</div>
          </div>
        </div>

        {/* Quick Add Supplier Modal */}
        {quickSupOpen && (
          <SunoModal
            title="Thêm nhà cung cấp"
            onClose={() => setQuickSupOpen(false)}
            maxWidth="max-w-md"
          >
            <form onSubmit={(e) => void handleQuickAddSupplier(e)} className="space-y-3 text-[13px]">
              {quickSupErr && (
                <div className="p-2 bg-red-50 border border-red-200 text-red-700 text-[12.5px]">
                  {quickSupErr}
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">
                  Tên nhà cung cấp <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  autoFocus
                  value={quickSupName}
                  onChange={(e) => setQuickSupName(e.target.value)}
                  placeholder="VD: NPP Nước giải khát Miền Nam"
                  className="suno-input w-full"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Mã NCC</label>
                  <input
                    value={quickSupCode}
                    onChange={(e) => setQuickSupCode(e.target.value)}
                    placeholder="Tự động tạo"
                    className="suno-input w-full"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Số điện thoại</label>
                  <input
                    value={quickSupPhone}
                    onChange={(e) => setQuickSupPhone(e.target.value)}
                    placeholder="Số điện thoại"
                    className="suno-input w-full"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Địa chỉ</label>
                <input
                  value={quickSupAddress}
                  onChange={(e) => setQuickSupAddress(e.target.value)}
                  placeholder="Địa chỉ nhà cung cấp"
                  className="suno-input w-full"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold mb-1">Email</label>
                  <input
                    type="email"
                    value={quickSupEmail}
                    onChange={(e) => setQuickSupEmail(e.target.value)}
                    placeholder="email@example.com"
                    className="suno-input w-full"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Mã số thuế</label>
                  <input
                    value={quickSupTaxCode}
                    onChange={(e) => setQuickSupTaxCode(e.target.value)}
                    placeholder="MST"
                    className="suno-input w-full"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Ghi chú</label>
                <textarea
                  rows={2}
                  value={quickSupNotes}
                  onChange={(e) => setQuickSupNotes(e.target.value)}
                  className="w-full border border-[#d5d5d5] rounded-[3px] px-2.5 py-1.5"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuickSupOpen(false)}
                  className="suno-btn suno-btn-default"
                >
                  Hủy
                </button>
                <button type="submit" disabled={quickSupBusy} className="suno-btn suno-btn-primary">
                  {quickSupBusy ? 'Đang lưu...' : 'Lưu'}
                </button>
              </div>
            </form>
          </SunoModal>
        )}

        {/* Excel Import Modal */}
        {excelOpen && (
          <SunoModal
            title="Nhập hàng từ file Excel"
            onClose={() => setExcelOpen(false)}
            maxWidth="max-w-lg"
            footer={
              <button
                type="button"
                onClick={() => setExcelOpen(false)}
                className="suno-btn suno-btn-primary"
              >
                Đóng
              </button>
            }
          >
            <div className="space-y-3 text-[13px]">
              <p className="text-[#555] m-0">
                Tải file mẫu gồm các cột: <strong>Mã hàng / Barcode</strong>, <strong>Số lượng</strong>, <strong>Giá vốn</strong>, <strong>Giá bán</strong>. Sau đó chọn file <code>.xlsx</code>, <code>.xls</code> hoặc <code>.csv</code> để nạp trực tiếp vào phiếu nhập.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToExcel(
                      [
                        {
                          'Mã hàng / Barcode': '8934588022111',
                          'Số lượng': 10,
                          'Giá vốn': 6454,
                          'Giá bán': 8500,
                        },
                      ],
                      'mau-nhap-hang.xlsx',
                      'NhapHang'
                    )
                  }
                  className="suno-btn suno-btn-success"
                >
                  <Download className="w-3.5 h-3.5" /> Tải file mẫu
                </button>
                <button
                  type="button"
                  disabled={excelBusy}
                  onClick={() => excelFileRef.current?.click()}
                  className="suno-btn suno-btn-primary"
                >
                  <CloudUpload className="w-3.5 h-3.5" />{' '}
                  {excelBusy ? 'Đang xử lý...' : 'Chọn file Excel'}
                </button>
                <input
                  ref={excelFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleExcelUpload(f);
                  }}
                />
              </div>

              {excelStatus && (
                <div className="p-2.5 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d]">
                  {excelStatus}
                </div>
              )}
              {excelErrors.length > 0 && (
                <div className="p-2.5 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] max-h-40 overflow-y-auto space-y-1 text-[12px]">
                  {excelErrors.map((err, i) => (
                    <div key={i}>{err}</div>
                  ))}
                </div>
              )}
            </div>
          </SunoModal>
        )}

        {/* Định lượng Modal */}
        {quotaOpen && (
          <SunoModal
            title="Chọn hàng hóa theo định lượng tồn kho"
            onClose={() => setQuotaOpen(false)}
            maxWidth="max-w-3xl"
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setQuotaOpen(false)}
                  className="suno-btn suno-btn-default"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={applyQuotaRows}
                  className="suno-btn suno-btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" /> Thêm vào phiếu nhập
                </button>
              </>
            }
          >
            <div className="space-y-2.5 text-[13px]">
              <input
                type="text"
                value={quotaSearch}
                onChange={(e) => setQuotaSearch(e.target.value)}
                placeholder="Lọc theo mã hoặc tên hàng hóa..."
                className="suno-input w-full"
              />
              {quotaLoading ? (
                <div className="py-8 text-center text-[#777]">Đang tải danh sách sản phẩm...</div>
              ) : (
                <div className="suno-table-wrap max-h-80 overflow-y-auto">
                  <table className="suno-table">
                    <thead>
                      <tr>
                        <th className="w-10 text-center">
                          <input
                            type="checkbox"
                            checked={
                              filteredQuota.length > 0 && filteredQuota.every((r) => r.selected)
                            }
                            onChange={(e) => {
                              const checked = e.target.checked;
                              const ids = new Set(filteredQuota.map((r) => r.product.id));
                              setQuotaRows((prev) =>
                                prev.map((r) =>
                                  ids.has(r.product.id) ? { ...r, selected: checked } : r
                                )
                              );
                            }}
                          />
                        </th>
                        <th>Hàng hóa</th>
                        <th className="text-right">Tồn kho</th>
                        <th className="text-right">Định mức tối thiểu</th>
                        <th className="w-28 text-center">SL nhập</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredQuota.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="text-center py-6 text-[#999]">
                            Không có sản phẩm phù hợp.
                          </td>
                        </tr>
                      ) : (
                        filteredQuota.map((r) => {
                          const isLow = r.product.total_stock <= r.product.min_stock;
                          return (
                            <tr key={r.product.id} className={isLow ? '!bg-[#fcf8e3]' : ''}>
                              <td className="text-center">
                                <input
                                  type="checkbox"
                                  checked={r.selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setQuotaRows((prev) =>
                                      prev.map((x) =>
                                        x.product.id === r.product.id
                                          ? { ...x, selected: checked }
                                          : x
                                      )
                                    );
                                  }}
                                />
                              </td>
                              <td>
                                <div className="font-semibold">{r.product.name}</div>
                                <div className="text-[11.5px] text-[#777]">
                                  {r.unit.barcode || r.product.sku}
                                </div>
                              </td>
                              <td
                                className={`text-right font-semibold ${
                                  isLow ? 'text-[#d15b47]' : ''
                                }`}
                              >
                                {r.product.total_stock}
                              </td>
                              <td className="text-right">{r.product.min_stock}</td>
                              <td className="text-center">
                                <input
                                  type="number"
                                  min={1}
                                  step="any"
                                  value={r.qty}
                                  onChange={(e) => {
                                    const nextQty = Math.max(1, Number(e.target.value) || 1);
                                    setQuotaRows((prev) =>
                                      prev.map((x) =>
                                        x.product.id === r.product.id
                                          ? { ...x, qty: nextQty, selected: true }
                                          : x
                                      )
                                    );
                                  }}
                                  className="suno-input suno-input-sm w-20 text-center"
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </SunoModal>
        )}
      </div>
    );
  }

  // ===== DETAIL VIEW =====
  if (view === 'detail' && detailPo) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
          <h3 className="suno-page-title">
            Phiếu nhập » <span className="font-semibold">{detailPo.po_code}</span>{' '}
            <span
              className={`suno-badge ml-1 ${
                detailPo.status === 'completed'
                  ? 'suno-badge-green'
                  : detailPo.status === 'draft'
                    ? 'suno-badge-orange'
                    : 'suno-badge-red'
              }`}
            >
              {detailPo.status === 'completed'
                ? 'Hoàn thành'
                : detailPo.status === 'draft'
                  ? 'Lưu tạm'
                  : 'Đã hủy'}
            </span>
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {detailPo.status === 'draft' && (
              <>
                <button
                  type="button"
                  disabled={detailActionBusy}
                  onClick={() => void completeDraftPo(detailPo.id)}
                  className="suno-btn suno-btn-primary"
                >
                  <Check className="w-3.5 h-3.5" /> Hoàn thành phiếu nhập
                </button>
                <button
                  type="button"
                  disabled={detailActionBusy}
                  onClick={() => void deleteDraftPo(detailPo.id)}
                  className="suno-btn suno-btn-danger"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa phiếu tạm
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() =>
                printPurchaseOrderSlip({
                  storeName: store?.store_name || 'SOPA POS',
                  storePhone: store?.phone,
                  storeAddress: store?.address,
                  poCode: detailPo.po_code,
                  receivedAtLabel: formatVnDate(detailPo.received_at, true),
                  supplierName: detailPo.supplier_name || '',
                  userName: detailPo.user_name || '',
                  paymentMethod: 'cash',
                  subtotal: detailPo.subtotal,
                  vatTotal: detailPo.vat_amount,
                  grandTotal: detailPo.total_amount,
                  paidAmount: detailPo.paid_amount,
                  debtAmount: detailPo.debt_amount,
                  notes: detailPo.notes || '',
                  lines: detailPo.items.map((it) => ({
                    barcode: it.product_sku || '',
                    name: `${it.product_name || ''} (${it.unit_name})`,
                    quantity: it.quantity,
                    unit_cost: it.unit_cost,
                    line_total: it.line_total,
                  })),
                })
              }
              className="suno-btn suno-btn-primary"
            >
              <Printer className="w-3.5 h-3.5" /> In phiếu
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              className="suno-btn suno-btn-default"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Trở về
            </button>
          </div>
        </div>
        {msg && (
          <div className="p-2 bg-[#fcf8e3] border border-[#faebcc] text-[#8a6d3b] text-[13px]">
            {msg}
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 suno-table-wrap">
            <table className="suno-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">STT</th>
                  <th>Mã hàng</th>
                  <th>Tên hàng hóa</th>
                  <th className="text-center">SL</th>
                  <th className="text-right">Giá vốn</th>
                  <th>Lô / HSD</th>
                  <th className="text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {detailPo.items.map((it, i) => (
                  <tr key={it.id}>
                    <td className="text-center">{i + 1}</td>
                    <td>{it.product_sku}</td>
                    <td>
                      {it.product_name} ({it.unit_name})
                    </td>
                    <td className="text-center">{it.quantity}</td>
                    <td className="text-right">{formatMoney(it.unit_cost)}</td>
                    <td className="text-[12px]">
                      {it.batch_code} {it.expiry_date ? `• ${it.expiry_date}` : ''}
                    </td>
                    <td className="text-right font-bold">{formatMoney(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-4 suno-widget p-3 space-y-2 text-[13px]">
            <div>
              Nhà cung cấp: <strong>{detailPo.supplier_name || '(chưa nhập)'}</strong>
            </div>
            <div>Ngày nhập: {formatVnDate(detailPo.received_at, true)}</div>
            <div>Người nhập: {detailPo.user_name}</div>
            {detailPo.notes && <div>Ghi chú: {detailPo.notes}</div>}
            <div className="border-t pt-2 flex justify-between">
              <span>Tổng tiền:</span>
              <strong className="text-[#0b87c9]">{formatMoney(detailPo.total_amount)}</strong>
            </div>
            <div className="flex justify-between">
              <span>Đã trả:</span>
              <strong>{formatMoney(detailPo.paid_amount)}</strong>
            </div>
            <div className="flex justify-between">
              <span>Còn nợ:</span>
              <strong className="text-[#d15b47]">{formatMoney(detailPo.debt_amount)}</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===== LIST VIEW (Suno #/purchase) =====
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e5e5e5]">
        <h3 className="suno-page-title">Danh sách phiếu nhập</h3>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setView('create');
            }}
            className="suno-btn suno-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" /> Tạo phiếu nhập
          </button>
          <button
            type="button"
            onClick={() =>
              exportRowsToExcel(
                pos.map((p) => ({
                  'Mã phiếu': p.po_code,
                  'Trạng thái': p.status,
                  'Ngày nhập': formatVnDate(p.received_at),
                  'Người nhập': p.user_name || '',
                  'NCC': p.supplier_name || '',
                  'Tổng tiền': p.total_amount,
                  'Nợ': p.debt_amount,
                })),
                `phieu-nhap-${from}-${to}.xlsx`,
                'PhieuNhap'
              )
            }
            className="suno-btn suno-btn-success"
          >
            <Download className="w-3.5 h-3.5" /> Xuất excel
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void loadPos()}
            placeholder="Tìm theo mã phiếu nhập hoặc tên NCC..."
            className="suno-input min-w-[240px]"
          />
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter);
              setPage(1);
            }}
            className="suno-select"
          >
            <option value="all">Phiếu nhập</option>
            <option value="debt">Phiếu nhập còn nợ</option>
            <option value="draft">Phiếu lưu tạm</option>
            <option value="deleted">Phiếu đã xóa</option>
          </select>
          <button type="button" onClick={() => void loadPos()} className="suno-btn suno-btn-primary">
            <Search className="w-3.5 h-3.5" /> Tìm kiếm
          </button>
        </div>
        <SunoDateRangeBar
          from={from}
          to={to}
          onChange={(nf, nt) => {
            setFrom(nf);
            setTo(nt);
            setPage(1);
          }}
        />
      </div>

      {msg && (
        <div className="p-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px]">
          {msg}
        </div>
      )}

      <div className="suno-table-wrap">
        <table className="suno-table">
          <thead>
            <tr>
              <th>Mã phiếu</th>
              <th>Cửa hàng</th>
              <th>Trạng thái</th>
              <th>Ngày nhập</th>
              <th>Người nhập</th>
              <th>NCC/KH</th>
              <th className="text-right">SL</th>
              <th className="text-right">Tổng tiền</th>
              <th className="text-right">Nợ</th>
              <th className="w-16 text-center" />
            </tr>
          </thead>
          <tbody>
            {pos.length === 0 ? (
              <tr>
                <td colSpan={10} className="text-center py-8 text-[#999]">
                  Chưa có phiếu nhập nào.
                </td>
              </tr>
            ) : (
              pos.map((p) => (
                <tr key={p.id}>
                  <td>
                    <button
                      type="button"
                      onClick={() => void openDetail(p.id)}
                      className="text-[#428bca] hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer"
                    >
                      {p.po_code}
                    </button>
                  </td>
                  <td>{store?.store_name ?? 'CN01'}</td>
                  <td>
                    <span
                      className={`suno-badge ${
                        p.status === 'completed'
                          ? 'suno-badge-green'
                          : p.status === 'draft'
                            ? 'suno-badge-orange'
                            : 'suno-badge-red'
                      }`}
                    >
                      {p.status === 'completed'
                        ? 'Hoàn thành'
                        : p.status === 'draft'
                          ? 'Lưu tạm'
                          : 'Đã hủy'}
                    </span>
                  </td>
                  <td>{formatVnDate(p.received_at)}</td>
                  <td>{p.user_name || '—'}</td>
                  <td className={p.supplier_name ? '' : 'text-[#999] italic'}>
                    {p.supplier_name || '(chưa nhập)'}
                  </td>
                  <td className="text-right">{p.total_qty ?? p.item_count ?? 0}</td>
                  <td className="text-right font-bold">{formatMoney(p.total_amount)}</td>
                  <td
                    className={`text-right ${
                      p.debt_amount > 0 ? 'text-[#d15b47] font-semibold' : ''
                    }`}
                  >
                    {formatMoney(p.debt_amount)}
                  </td>
                  <td className="text-center">
                    <button
                      type="button"
                      onClick={() => void openDetail(p.id)}
                      className="text-[#428bca] cursor-pointer"
                      title="Xem chi tiết"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <SunoPaginationFooter
        page={page}
        limit={limit}
        total={total}
        onPageChange={setPage}
        onLimitChange={(l) => {
          setLimit(l);
          setPage(1);
        }}
        left={
          <>
            <span>
              Số phiếu nhập: <strong className="text-[#d15b47]">{formatMoney(total)}</strong>
            </span>
            <span>
              Tổng tiền: <strong className="text-[#d15b47]">{formatMoney(totalAmount)} đ</strong>
            </span>
            <span>
              Tổng nợ: <strong className="text-[#d15b47]">{formatMoney(totalDebt)} đ</strong>
            </span>
          </>
        }
      />
    </div>
  );
}
