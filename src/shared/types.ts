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
  expiring_batches_count: number;
  total_categories: number;
  total_customers: number;
  total_suppliers: number;
  today_sales: number;
  today_orders: number;
  month_sales: number;
  month_net_profit?: number;
  last_7_days: { date: string; label: string; sales: number; orders: number }[];
  top_products_month: { product_name: string; qty_sold: number; revenue: number }[];
}

export interface Shift {
  id: string;
  user_id: string;
  user_name?: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  cash_diff: number | null;
  total_sales: number;
  total_cash_sales: number;
  total_transfer_sales: number;
  total_card_sales: number;
  status: 'open' | 'closed';
  notes: string;
}

export interface ShiftLiveSummary extends Shift {
  sale_count: number;
  return_count: number;
  total_returns: number;
  total_cash_returns: number;
  total_transfer_returns: number;
}

export interface Order {
  id: string;
  order_code: string;
  order_type: 'sale' | 'return';
  original_order_id: string | null;
  customer_id: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  user_id: string;
  cashier_name?: string | null;
  shift_id: string | null;
  subtotal: number;
  discount_amount: number;
  points_used: number;
  points_discount: number;
  vat_amount: number;
  total_amount: number;
  paid_cash: number;
  paid_transfer: number;
  paid_card: number;
  change_amount: number;
  debt_amount: number;
  points_earned: number;
  status: 'completed' | 'cancelled' | 'refunded';
  einvoice_status: string;
  einvoice_number: string;
  einvoice_cqt_code: string;
  einvoice_lookup_url: string;
  notes: string;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name?: string;
  product_sku?: string;
  unit_id: string | null;
  unit_name: string;
  conversion_rate: number;
  quantity: number;
  base_quantity: number;
  unit_price: number;
  cost_price?: number;
  discount_amount: number;
  vat_rate: number;
  vat_amount: number;
  line_total: number;
  batch_id: string | null;
}

export interface OrderDetail extends Order {
  items: OrderItem[];
  returned_quantities: Record<string, number>;
}

export interface PurchaseOrder {
  id: string;
  po_code: string;
  supplier_id: string | null;
  supplier_name?: string | null;
  user_id: string;
  user_name?: string | null;
  subtotal: number;
  discount_amount: number;
  vat_amount: number;
  total_amount: number;
  paid_amount: number;
  debt_amount: number;
  status: 'draft' | 'completed' | 'cancelled';
  notes: string;
  received_at: string;
  created_at: string;
  item_count?: number;
}

export interface PurchaseOrderItem {
  id: string;
  purchase_order_id: string;
  product_id: string;
  product_name?: string;
  product_sku?: string;
  unit_id: string | null;
  unit_name: string;
  conversion_rate: number;
  quantity: number;
  base_quantity: number;
  unit_cost: number;
  vat_rate: number;
  vat_amount: number;
  line_total: number;
  batch_code: string;
  expiry_date: string | null;
  batch_id: string | null;
}

export interface PurchaseOrderDetail extends PurchaseOrder {
  items: PurchaseOrderItem[];
}

export interface BatchAlertItem extends InventoryBatch {
  product_name: string;
  product_sku: string;
  base_unit: string;
  days_until_expiry: number | null;
}

export interface BatchAlertSummary {
  expired_count: number;
  expiring_15_count: number;
  expiring_30_count: number;
}

export interface StockMovement {
  id: string;
  product_id: string;
  product_name?: string;
  product_sku?: string;
  base_unit?: string;
  batch_id: string | null;
  batch_code?: string | null;
  movement_type: 'purchase' | 'sale' | 'return' | 'adjust' | 'disposal';
  quantity_change: number;
  unit_cost: number;
  reference_id: string;
  notes: string;
  user_id: string | null;
  user_name?: string | null;
  created_at: string;
}

export interface Promotion {
  id: string;
  name: string;
  promo_type: 'percent' | 'fixed';
  value: number;
  min_order_amount: number;
  category_id: string | null;
  category_name?: string | null;
  start_date: string;
  end_date: string;
  is_active: number;
  created_at: string;
}

export const CASHBOOK_CATEGORIES: Record<string, string> = {
  ban_hang: 'Bán hàng POS',
  thu_no_kh: 'Thu nợ khách hàng',
  thu_khac: 'Thu khác',
  nhap_hang: 'Nhập hàng NCC',
  tra_no_ncc: 'Trả nợ NCC',
  tra_hang: 'Hoàn tiền trả hàng',
  dien_nuoc: 'Điện, nước, internet',
  mat_bang: 'Thuê mặt bằng',
  luong: 'Lương nhân viên',
  phi_giao_dich: 'Phí thẻ / giao hàng',
  chi_khac: 'Chi vận hành khác',
};

export interface CashbookTransaction {
  id: string;
  tx_code: string;
  tx_type: 'income' | 'expense';
  category: string;
  amount: number;
  payment_method: 'cash' | 'transfer' | 'card';
  reference_id: string;
  description: string;
  user_id: string | null;
  user_name?: string | null;
  tx_date: string;
  created_at: string;
}

export interface CashbookSummary {
  total_income: number;
  total_expense: number;
  net_flow: number;
  cash_balance: number;
  transfer_balance: number;
  card_balance: number;
}

export interface PnlReport {
  from: string;
  to: string;
  gross_revenue: number;
  returns_total: number;
  net_revenue: number;
  cogs: number;
  gross_profit: number;
  operating_expenses: number;
  disposal_loss: number;
  net_profit: number;
  order_count: number;
  return_count: number;
  expense_breakdown: { category: string; amount: number }[];
  daily: { date: string; revenue: number; orders: number }[];
  top_products: { product_name: string; product_sku: string; qty_sold: number; revenue: number }[];
}

export interface VatRateRow {
  vat_rate: number;
  taxable_amount: number;
  vat_amount: number;
}

export interface VatReport {
  from: string;
  to: string;
  output_by_rate: VatRateRow[];
  input_by_rate: VatRateRow[];
  total_output_vat: number;
  total_input_vat: number;
  net_vat_payable: number;
}

export interface Tt88Report {
  from: string;
  to: string;
  s1_revenue: {
    tx_date: string;
    order_code: string;
    description: string;
    revenue: number;
    vat_amount: number;
    notes: string;
  }[];
  s2_inventory: {
    sku: string;
    name: string;
    unit: string;
    opening_qty: number;
    in_qty: number;
    out_qty: number;
    closing_qty: number;
    unit_cost: number;
    closing_value: number;
  }[];
  s3_expenses: {
    tx_date: string;
    tx_code: string;
    category: string;
    description: string;
    amount: number;
    payment_method: string;
  }[];
  opening_cash: number;
  s6_cash: {
    tx_date: string;
    tx_code: string;
    description: string;
    income: number;
    expense: number;
    balance: number;
  }[];
}
