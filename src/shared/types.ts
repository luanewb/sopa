export type UserRole = 'admin' | 'warehouse' | 'cashier';

export type BusinessType = 'hkd' | 'company';
export type PaperSize = 'K80' | 'K58';

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  phone: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  phone: string;
  address: string;
  tax_code: string;
  business_type: BusinessType;
  vat_included_in_price: number;
  paper_size: PaperSize;
  receipt_header: string;
  receipt_footer: string;
  bank_code: string;
  bank_account: string;
  bank_owner: string;
  points_earn_rate: number;
  points_redeem_value: number;
  einvoice_provider: string;
  einvoice_config_json?: string;
  updated_at: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
}

export interface AuthMeResponse {
  user: AuthUser;
  store: StoreSettings;
}

export interface ApiErrorResponse {
  error: string;
  details?: Record<string, string[] | undefined>;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Chủ cửa hàng',
  warehouse: 'Quản lý kho',
  cashier: 'Thu ngân',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Toàn quyền hệ thống, xem giá vốn, báo cáo lãi lỗ, thuế, chi phí và cài đặt.',
  warehouse: 'Quản lý hàng hóa, nhập/xuất/kiểm kho, lô & hạn sử dụng, nhà cung cấp.',
  cashier: 'Bán hàng POS, xử lý đổi trả theo quyền, quản lý khách hàng & kết ca.',
};

export const VAT_RATES = [
  { value: -1, label: 'KCT', fullLabel: 'Không chịu thuế (KCT)' },
  { value: 0, label: '0%', fullLabel: 'Thuế suất 0%' },
  { value: 5, label: '5%', fullLabel: 'Thuế suất 5%' },
  { value: 8, label: '8%', fullLabel: 'Thuế suất 8%' },
  { value: 10, label: '10%', fullLabel: 'Thuế suất 10%' },
] as const;

export function formatVatLabel(rate: number): string {
  if (rate < 0) return 'KCT';
  return `${rate}%`;
}

export interface Category {
  id: string;
  name: string;
  description: string;
  product_count?: number;
  created_at: string;
}

export interface ProductUnit {
  id: string;
  product_id: string;
  unit_name: string;
  conversion_rate: number;
  barcode: string | null;
  sell_price: number;
  is_base: number;
}

export interface InventoryBatch {
  id: string;
  product_id: string;
  batch_code: string;
  expiry_date: string | null;
  quantity: number;
  cost_price?: number;
  received_at: string;
  created_at: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category_id: string | null;
  category_name?: string | null;
  brand: string;
  base_unit: string;
  cost_price?: number;
  vat_rate: number;
  min_stock: number;
  track_batch: number;
  is_active: number;
  notes: string;
  total_stock: number;
  created_at: string;
  updated_at: string;
}

export interface ProductWithUnits extends Product {
  units: ProductUnit[];
}

export interface ProductDetail extends ProductWithUnits {
  batches: InventoryBatch[];
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  address: string;
  tax_code: string;
  points: number;
  debt: number;
  total_spent: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  tax_code: string;
  debt: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

export interface DashboardSummary {
  total_products: number;
  low_stock_products: number;
  total_categories: number;
  total_customers: number;
  total_suppliers: number;
  today_sales: number;
  today_orders: number;
}
