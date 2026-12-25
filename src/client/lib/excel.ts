import * as XLSX from 'xlsx';
import {
  CASHBOOK_CATEGORIES,
  formatVatLabel,
  type Customer,
  type ProductWithUnits,
  type Supplier,
  type Tt88Report,
  type VatReport,
} from '../../shared/types';

export type ImportEntityType = 'products' | 'customers' | 'suppliers';

export interface FieldDefinition {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
}

export const IMPORT_FIELDS: Record<ImportEntityType, FieldDefinition[]> = {
  products: [
    {
      key: 'name',
      label: 'Tên sản phẩm',
      required: true,
      aliases: ['ten san pham', 'ten phien ban', 'ten hang hoa', 'ten hang', 'san pham', 'name'],
    },
    {
      key: 'sku',
      label: 'Mã SKU / Mã hàng',
      aliases: ['ma sku', 'sku', 'ma hang hoa', 'ma hang', 'ma san pham', 'ma sp', 'code'],
    },
    {
      key: 'barcode',
      label: 'Mã vạch (Barcode)',
      aliases: ['ma vach', 'barcode', 'ma barcode', 'ean', 'ean13'],
    },
    {
      key: 'category_name',
      label: 'Nhóm hàng / Loại SP',
      aliases: ['loai san pham', 'nhom hang', 'danh muc', 'category', 'loai hang'],
    },
    {
      key: 'brand',
      label: 'Thương hiệu / Nhãn hiệu',
      aliases: ['nhan hieu', 'thuong hieu', 'nha san xuat', 'hang san xuat', 'brand'],
    },
    {
      key: 'base_unit',
      label: 'Đơn vị tính gốc',
      aliases: ['don vi tinh', 'dvt', 'don vi', 'unit', 'don vi co ban'],
    },
    {
      key: 'cost_price',
      label: 'Giá vốn / Giá nhập',
      aliases: ['gia nhap', 'gia von', 'cost price', 'cost', 'gia mua'],
    },
    {
      key: 'sell_price',
      label: 'Giá bán lẻ',
      aliases: ['gia ban le', 'gia ban', 'sell price', 'price', 'gia niem yet'],
    },
    {
      key: 'initial_stock',
      label: 'Tồn kho ban đầu',
      aliases: ['ton kho', 'ton dau', 'co the ban', 'so luong ton', 'so luong', 'ton', 'stock'],
    },
    {
      key: 'vat_rate',
      label: 'Thuế suất VAT (%)',
      aliases: ['thue suat', 'thue vat', 'vat', 'thue dau ra', 'thue'],
    },
    {
      key: 'min_stock',
      label: 'Tồn tối thiểu',
      aliases: ['ton kho toi thieu', 'ton toi thieu', 'dinh muc ton', 'min stock', 'canh bao ton'],
    },
    {
      key: 'notes',
      label: 'Mô tả / Ghi chú',
      aliases: ['mo ta', 'ghi chu', 'note', 'notes', 'description'],
    },
    {
      key: 'extra_unit_name',
      label: 'Đơn vị quy đổi (tùy chọn)',
      aliases: ['don vi quy doi', 'dvt quy doi', 'don vi 2'],
    },
    {
      key: 'extra_conversion_rate',
      label: 'Hệ số quy đổi (tùy chọn)',
      aliases: ['he so quy doi', 'he so', 'ty le quy doi'],
    },
    {
      key: 'extra_sell_price',
      label: 'Giá bán ĐV quy đổi (tùy chọn)',
      aliases: ['gia ban quy doi', 'gia ban dv2', 'gia ban thung'],
    },
    {
      key: 'extra_barcode',
      label: 'Mã vạch ĐV quy đổi (tùy chọn)',
      aliases: ['ma vach quy doi', 'barcode quy doi', 'ma vach dv2'],
    },
  ],
  customers: [
    {
      key: 'name',
      label: 'Tên khách hàng',
      required: true,
      aliases: ['ten khach hang', 'khach hang', 'ho ten', 'ho va ten', 'name'],
    },
    {
      key: 'code',
      label: 'Mã khách hàng',
      aliases: ['ma khach hang', 'ma kh', 'code'],
    },
    {
      key: 'phone',
      label: 'Số điện thoại',
      aliases: ['so dien thoai', 'dien thoai', 'sdt', 'phone', 'mobile'],
    },
    {
      key: 'address',
      label: 'Địa chỉ',
      aliases: ['dia chi', 'address'],
    },
    {
      key: 'tax_code',
      label: 'Mã số thuế',
      aliases: ['ma so thue', 'mst', 'tax code'],
    },
    {
      key: 'points',
      label: 'Điểm tích lũy',
      aliases: ['diem tich luy', 'diem', 'points'],
    },
    {
      key: 'debt',
      label: 'Công nợ',
      aliases: ['cong no', 'no hien tai', 'no can thu', 'debt'],
    },
    {
      key: 'notes',
      label: 'Ghi chú',
      aliases: ['ghi chu', 'note', 'notes'],
    },
  ],
  suppliers: [
    {
      key: 'name',
      label: 'Tên nhà cung cấp',
      required: true,
      aliases: ['ten nha cung cap', 'ten ncc', 'nha cung cap', 'name'],
    },
    {
      key: 'code',
      label: 'Mã nhà cung cấp',
      aliases: ['ma nha cung cap', 'ma ncc', 'code'],
    },
    {
      key: 'phone',
      label: 'Số điện thoại',
      aliases: ['so dien thoai', 'dien thoai', 'sdt', 'phone'],
    },
    {
      key: 'email',
      label: 'Email',
      aliases: ['email', 'thu dien tu'],
    },
    {
      key: 'address',
      label: 'Địa chỉ',
      aliases: ['dia chi', 'address'],
    },
    {
      key: 'tax_code',
      label: 'Mã số thuế',
      aliases: ['ma so thue', 'mst', 'tax code'],
    },
    {
      key: 'debt',
      label: 'Công nợ phải trả',
      aliases: ['cong no', 'cong no phai tra', 'no hien tai', 'debt'],
    },
    {
      key: 'notes',
      label: 'Ghi chú',
      aliases: ['ghi chu', 'note', 'notes'],
    },
  ],
};

function normalizeHeader(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function autoMapColumns(
  entityType: ImportEntityType,
  headers: string[]
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const usedHeaders = new Set<string>();
  const fields = IMPORT_FIELDS[entityType];

  for (const field of fields) {
    mapping[field.key] = '';
  }

  // Pass 1: exact match across all fields
  for (const field of fields) {
    const exact = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && field.aliases.includes(h.norm)
    );
    if (exact) {
      mapping[field.key] = exact.raw;
      usedHeaders.add(exact.raw);
    }
  }

  // Pass 2: safe partial match (header contains alias only, never reverse)
  for (const field of fields) {
    if (mapping[field.key]) continue;
    const partial = normalizedHeaders.find((h) => {
      if (usedHeaders.has(h.raw)) return false;
      if (
        field.key === 'initial_stock' &&
        (h.norm.includes('toi da') || h.norm.includes('toi thieu'))
      ) {
        return false;
      }
      return field.aliases.some((alias) => alias.length >= 4 && h.norm.includes(alias));
    });
    if (partial) {
      mapping[field.key] = partial.raw;
      usedHeaders.add(partial.raw);
    }
  }

  return mapping;
}

export async function parseExcelFile(
  file: File
): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('File Excel không có trang tính nào.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (rawRows.length === 0) {
    throw new Error('File Excel không có dữ liệu.');
  }

  const headerSet = new Set<string>();
  for (const r of rawRows) {
    for (const key of Object.keys(r)) {
      if (key && !key.startsWith('__EMPTY')) {
        headerSet.add(key);
      }
    }
  }

  return {
    headers: [...headerSet],
    rows: rawRows,
  };
}

export function parseNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = String(value ?? '').trim();
  if (!s) return fallback;
  // Remove currency symbols and spaces
  let cleaned = s.replace(/[^\d.,-]/g, '');
  // Handle Vietnamese format like 1.250.000 or US format 1,250,000
  const dotCount = (cleaned.match(/\./g) ?? []).length;
  const commaCount = (cleaned.match(/,/g) ?? []).length;
  if (dotCount > 1 && commaCount === 0) {
    cleaned = cleaned.replace(/\./g, '');
  } else if (commaCount > 1 && dotCount === 0) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (dotCount === 1 && commaCount === 0) {
    // If 3 digits after dot, treat as thousand separator
    const parts = cleaned.split('.');
    if (parts[1]?.length === 3) cleaned = cleaned.replace('.', '');
  } else if (commaCount === 1 && dotCount === 0) {
    const parts = cleaned.split(',');
    if (parts[1]?.length === 3) cleaned = cleaned.replace(',', '');
    else cleaned = cleaned.replace(',', '.');
  } else if (dotCount >= 1 && commaCount >= 1) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function parseVatRate(value: unknown): number {
  const s = String(value ?? '').trim().toUpperCase();
  if (!s) return 8;
  if (s.includes('KCT') || s.includes('KHONG')) return -1;
  const n = parseNumber(s, 8);
  if ([-1, 0, 5, 8, 10].includes(n)) return n;
  return 8;
}

export function downloadTemplateExcel(entityType: ImportEntityType) {
  let rows: Record<string, string | number>[];
  let filename: string;

  if (entityType === 'products') {
    filename = 'mau-import-san-pham-sopa.xlsx';
    rows = [
      {
        'Mã SKU': 'SP0001',
        'Tên sản phẩm': 'Nước ngọt Coca-Cola 320ml',
        'Mã vạch': '8935049501541',
        'Loại sản phẩm': 'Đồ uống',
        'Nhãn hiệu': 'Coca-Cola',
        'Đơn vị tính': 'Lon',
        'Giá nhập': 7500,
        'Giá bán lẻ': 10000,
        'Tồn kho': 48,
        'Thuế suất VAT': 8,
        'Tồn tối thiểu': 12,
        'Đơn vị quy đổi': 'Thùng',
        'Hệ số quy đổi': 24,
        'Giá bán quy đổi': 225000,
        'Mã vạch quy đổi': '8935049501558',
      },
      {
        'Mã SKU': 'SP0002',
        'Tên sản phẩm': 'Sữa tươi TH True Milk 1L ít đường',
        'Mã vạch': '8935217400019',
        'Loại sản phẩm': 'Sữa & chế phẩm',
        'Nhãn hiệu': 'TH True Milk',
        'Đơn vị tính': 'Hộp',
        'Giá nhập': 31000,
        'Giá bán lẻ': 36000,
        'Tồn kho': 24,
        'Thuế suất VAT': 8,
        'Tồn tối thiểu': 6,
        'Đơn vị quy đổi': 'Thùng',
        'Hệ số quy đổi': 12,
        'Giá bán quy đổi': 420000,
        'Mã vạch quy đổi': '',
      },
    ];
  } else if (entityType === 'customers') {
    filename = 'mau-import-khach-hang-sopa.xlsx';
    rows = [
      {
        'Mã khách hàng': 'KH0001',
        'Tên khách hàng': 'Nguyễn Thị Mai',
        'Số điện thoại': '0909123456',
        'Địa chỉ': '12 Nguyễn Trãi, Q1',
        'Mã số thuế': '',
        'Điểm tích lũy': 25,
        'Công nợ': 0,
        'Ghi chú': 'Khách thân thiết',
      },
    ];
  } else {
    filename = 'mau-import-ncc-sopa.xlsx';
    rows = [
      {
        'Mã nhà cung cấp': 'NCC0001',
        'Tên nhà cung cấp': 'NPP Nước giải khát Miền Nam',
        'Số điện thoại': '02838123456',
        Email: 'sales@npp.vn',
        'Địa chỉ': 'Quận Tân Bình, TP.HCM',
        'Mã số thuế': '0312345678',
        'Công nợ': 0,
        'Ghi chú': 'Giao hàng thứ 2 & thứ 5',
      },
    ];
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DuLieu');
  XLSX.writeFile(wb, filename);
}

export function exportProductsToExcel(products: ProductWithUnits[]) {
  const rows = products.map((p) => {
    const baseUnit = p.units.find((u) => u.is_base === 1) ?? p.units[0];
    const extraUnit = p.units.find((u) => u.is_base === 0);
    return {
      'Mã SKU': p.sku,
      'Tên sản phẩm': p.name,
      'Mã vạch': baseUnit?.barcode ?? '',
      'Loại sản phẩm': p.category_name ?? '',
      'Nhãn hiệu': p.brand,
      'Đơn vị tính': p.base_unit,
      'Giá nhập': p.cost_price ?? 0,
      'Giá bán lẻ': baseUnit?.sell_price ?? 0,
      'Tồn kho': p.total_stock,
      'Thuế suất VAT': formatVatLabel(p.vat_rate),
      'Tồn tối thiểu': p.min_stock,
      'Đơn vị quy đổi': extraUnit?.unit_name ?? '',
      'Hệ số quy đổi': extraUnit?.conversion_rate ?? '',
      'Giá bán quy đổi': extraUnit?.sell_price ?? '',
      'Mã vạch quy đổi': extraUnit?.barcode ?? '',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SanPham');
  XLSX.writeFile(wb, `danh-sach-hang-hoa-sopa-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportCustomersToExcel(customers: Customer[]) {
  const rows = customers.map((c) => ({
    'Mã khách hàng': c.code,
    'Tên khách hàng': c.name,
    'Số điện thoại': c.phone ?? '',
    'Địa chỉ': c.address,
    'Mã số thuế': c.tax_code,
    'Điểm tích lũy': c.points,
    'Công nợ': c.debt,
    'Tổng đã mua': c.total_spent,
    'Ghi chú': c.notes,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'KhachHang');
  XLSX.writeFile(wb, `danh-sach-khach-hang-sopa-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportSuppliersToExcel(suppliers: Supplier[]) {
  const rows = suppliers.map((s) => ({
    'Mã nhà cung cấp': s.code,
    'Tên nhà cung cấp': s.name,
    'Số điện thoại': s.phone,
    Email: s.email,
    'Địa chỉ': s.address,
    'Mã số thuế': s.tax_code,
    'Công nợ phải trả': s.debt,
    'Ghi chú': s.notes,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'NhaCungCap');
  XLSX.writeFile(wb, `danh-sach-ncc-sopa-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportVatReportToExcel(vat: VatReport) {
  const wb = XLSX.utils.book_new();

  const outRows = vat.output_by_rate.map((r) => ({
    'Thuế suất': formatVatLabel(r.vat_rate),
    'Doanh thu bán ra': Math.round(r.taxable_amount),
    'Thuế VAT đầu ra': Math.round(r.vat_amount),
  }));
  outRows.push({
    'Thuế suất': 'TỔNG CỘNG',
    'Doanh thu bán ra': vat.output_by_rate.reduce((s, r) => s + Math.round(r.taxable_amount), 0),
    'Thuế VAT đầu ra': vat.total_output_vat,
  });

  const inRows = vat.input_by_rate.map((r) => ({
    'Thuế suất': formatVatLabel(r.vat_rate),
    'Giá trị mua vào (chưa VAT)': Math.round(r.taxable_amount),
    'Thuế VAT đầu vào': Math.round(r.vat_amount),
  }));
  inRows.push({
    'Thuế suất': 'TỔNG CỘNG',
    'Giá trị mua vào (chưa VAT)': vat.input_by_rate.reduce((s, r) => s + Math.round(r.taxable_amount), 0),
    'Thuế VAT đầu vào': vat.total_input_vat,
  });

  const summaryRows = [
    { 'Chỉ tiêu': 'Từ ngày', 'Giá trị': vat.from },
    { 'Chỉ tiêu': 'Đến ngày', 'Giá trị': vat.to },
    { 'Chỉ tiêu': 'Tổng thuế VAT đầu ra', 'Giá trị': vat.total_output_vat },
    { 'Chỉ tiêu': 'Tổng thuế VAT đầu vào', 'Giá trị': vat.total_input_vat },
    { 'Chỉ tiêu': 'Thuế VAT còn phải nộp / (khấu trừ)', 'Giá trị': vat.net_vat_payable },
  ];

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'TongHop');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(outRows), 'VAT Dau Ra');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(inRows), 'VAT Dau Vao');
  XLSX.writeFile(wb, `bang-ke-vat-${vat.from}_${vat.to}.xlsx`);
}

export function exportTt88Workbook(tt88: Tt88Report, storeName: string) {
  const wb = XLSX.utils.book_new();

  // S1-HKD: Doanh thu bán hàng
  const s1Rows = tt88.s1_revenue.map((r, i) => ({
    STT: i + 1,
    'Ngày chứng từ': r.tx_date,
    'Số chứng từ': r.order_code,
    'Diễn giải': r.description,
    'Doanh thu (₫)': Math.round(r.revenue),
    'Thuế GTGT (₫)': Math.round(r.vat_amount),
    'Ghi chú': r.notes,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      s1Rows.length > 0 ? s1Rows : [{ Thông_báo: `Không có doanh thu (${storeName}: ${tt88.from} → ${tt88.to})` }]
    ),
    'S1-HKD DoanhThu'
  );

  // S2-HKD: Vật liệu, dụng cụ, sản phẩm, hàng hóa
  const s2Rows = tt88.s2_inventory.map((r, i) => ({
    STT: i + 1,
    'Mã SP': r.sku,
    'Tên hàng hóa': r.name,
    ĐVT: r.unit,
    'Tồn đầu kỳ': r.opening_qty,
    'Nhập trong kỳ': r.in_qty,
    'Xuất trong kỳ': r.out_qty,
    'Tồn cuối kỳ': r.closing_qty,
    'Đơn giá vốn (₫)': Math.round(r.unit_cost),
    'Giá trị tồn cuối (₫)': Math.round(r.closing_value),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(s2Rows.length > 0 ? s2Rows : [{ Thông_báo: 'Chưa có hàng hóa' }]),
    'S2-HKD TonKho'
  );

  // S3-HKD: Chi phí sản xuất kinh doanh
  const s3Rows = tt88.s3_expenses.map((r, i) => ({
    STT: i + 1,
    'Ngày chi': r.tx_date,
    'Số phiếu': r.tx_code,
    'Loại chi phí': CASHBOOK_CATEGORIES[r.category] ?? r.category,
    'Diễn giải': r.description,
    'Số tiền (₫)': Math.round(r.amount),
    'Hình thức': r.payment_method === 'cash' ? 'Tiền mặt' : r.payment_method === 'transfer' ? 'Chuyển khoản' : 'Thẻ',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(s3Rows.length > 0 ? s3Rows : [{ Thông_báo: 'Không có chi phí vận hành trong kỳ' }]),
    'S3-HKD ChiPhi'
  );

  // S6-HKD: Quỹ tiền mặt
  const s6Rows: Record<string, string | number>[] = [
    {
      'Ngày chứng từ': tt88.from,
      'Số phiếu': '',
      'Diễn giải': 'Tồn đầu kỳ tiền mặt',
      'Thu (₫)': '',
      'Chi (₫)': '',
      'Tồn quỹ (₫)': tt88.opening_cash,
    },
    ...tt88.s6_cash.map((r) => ({
      'Ngày chứng từ': r.tx_date,
      'Số phiếu': r.tx_code,
      'Diễn giải': r.description,
      'Thu (₫)': r.income || '',
      'Chi (₫)': r.expense || '',
      'Tồn quỹ (₫)': r.balance,
    })),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s6Rows), 'S6-HKD QuyTienMat');

  XLSX.writeFile(wb, `so-sach-tt88-${tt88.from}_${tt88.to}.xlsx`);
}

export function exportRowsToExcel(
  rows: Record<string, string | number | boolean | null | undefined>[],
  filename: string,
  sheetName = 'Sheet1'
) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ 'Thông báo': 'Không có dữ liệu' }]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}
