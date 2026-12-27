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
  store_code?: string;
  representative?: string;
  website?: string;
  industry?: string;
  sales_config_json?: string;
  print_templates_json?: string;
  updated_at: string;
}

export type EinvoiceProvider = 'viettel' | 'misa';
export type EinvoiceInvoiceType = 'pos' | 'normal';
export type EinvoicePriceMode = 'before_discount' | 'after_discount';

export interface EinvoiceStoreSetup {
  id: string;
  provider: EinvoiceProvider;
  tax_code: string;
  username: string;
  password?: string;
  has_password?: boolean;
  template_name: string;
  symbol: string;
  invoice_type: EinvoiceInvoiceType;
  price_mode: EinvoicePriceMode;
  currency: string;
  qty_decimals: number;
  price_decimals: number;
  amount_decimals: number;
  store_code: string;
  store_name: string;
}

export interface EinvoiceConfig {
  enabled: boolean;
  provider: EinvoiceProvider;
  issue_on_pos: boolean;
  vat_rate: number;
  setups: EinvoiceStoreSetup[];
}

export interface SalesConfig {
  allow_return: boolean;
  return_days: number;
  slow_moving_days: number;
  allow_edit_price: boolean;
  allow_debt: boolean;
  debt_payment_order: 'newest' | 'oldest';
  cost_method: 'weighted_avg' | 'last_cost';
  allow_decimal_qty: boolean;
  use_customer_pricing: boolean;
  offline_pos: boolean;
  apply_promotions: boolean;
  show_total_stock: boolean;
  print_recipe_components: boolean;
  eod_report_scope: 'off' | 'by_staff' | 'hide';
  einvoice_enabled?: boolean;
  issue_einvoice_on_pos?: boolean;
  default_vat_rate?: number;
  einvoice_symbols?: {
    id: string;
    tax_code: string;
    template_name: string;
    symbol: string;
    store_name: string;
  }[];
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
  parent_id?: string | null;
  sort_order?: number;
  product_count?: number;
  created_at: string;
}

export type ProductType = 'basic' | 'variant' | 'multi_unit' | 'processed' | 'manufactured';

export interface ProductWebInfo {
  show_on_web: boolean;
  is_featured: boolean;
  is_new: boolean;
  is_bestseller: boolean;
  images: string[];
  description_html: string;
  collections: string[];
  tags: string[];
  seo_description: string;
  seo_title: string;
  seo_url: string;
}

export interface ProductMaterialItem {
  id?: string;
  material_product_id: string;
  material_name: string;
  material_sku?: string;
  quantity: number;
  unit_name: string;
  unit_cost: number;
}

export interface MasterUnit {
  id: string;
  name: string;
  is_system: number;
  created_at: string;
}

export interface Manufacturer {
  id: string;
  name: string;
  created_at: string;
}

export interface ProductAttribute {
  id: string;
  name: string;
  created_at: string;
}

export interface UnitConversionPresetItem {
  unit_name: string;
  conversion_rate: number;
  is_base: boolean;
}

export interface UnitConversionPreset {
  id: string;
  name: string;
  items_json: string;
  is_system: number;
  created_at: string;
}

export interface ProductCollection {
  id: string;
  name: string;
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
  max_stock?: number;
  allow_negative_stock?: number;
  show_on_pos?: number;
  image_url?: string;
  last_sold_at?: string | null;
  track_batch: number;
  is_active: number;
  notes: string;
  product_type?: ProductType;
  track_inventory?: number;
  is_serial?: number;
  variant_group_id?: string | null;
  attributes_json?: string;
  web_info_json?: string;
  total_stock: number;
  created_at: string;
  updated_at: string;
}

export interface ProductWithUnits extends Product {
  units: ProductUnit[];
}

export interface ProductDetail extends ProductWithUnits {
  batches: InventoryBatch[];
  materials?: ProductMaterialItem[];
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
  group_id?: string | null;
  group_name?: string | null;
  email?: string;
  gender?: string;
  dob?: string;
  id_card?: string;
  last_order_at?: string | null;
  total_returned?: number;
  created_at: string;
  updated_at: string;
}

export interface CustomerGroup {
  id: string;
  name: string;
  description: string;
  member_count?: number;
  created_at: string;
}

export interface CustomerDetailResponse {
  customer: Customer;
  purchased_products: {
    product_id: string;
    product_sku: string;
    product_name: string;
    total_qty: number;
    total_amount: number;
    last_purchased_at: string;
  }[];
  orders: Order[];
  payments: CashbookTransaction[];
  total_items_bought: number;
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
  today_items_sold?: number;
  today_returns?: number;
  today_online_orders?: number;
  today_online_confirmed?: number;
  today_online_shipping?: number;
  period?: 'this_week' | 'last_week' | 'this_month' | 'last_month';
  period_sales?: number;
  period_gross_profit?: number;
  period_orders?: number;
  period_avg_order?: number;
  period_returns?: number;
  slow_moving_count?: number;
  out_of_stock_count?: number;
  over_stock_count?: number;
  no_sell_price_count?: number;
  no_cost_price_count?: number;
  uncategorized_count?: number;
  weekly_comparison?: { day_label: string; this_week: number; last_week: number }[];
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
  order_channel?: 'pos' | 'online' | 'supplier_return';
  workflow_status?: 'draft' | 'ordered' | 'confirmed' | 'shipping' | 'completed' | 'cancelled';
  einvoice_status: string;
  einvoice_number: string;
  einvoice_cqt_code: string;
  einvoice_lookup_url: string;
  notes: string;
  item_qty?: number;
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
  code?: string;
  apply_scope?: 'product' | 'order';
  promo_type: 'percent' | 'fixed';
  value: number;
  min_order_amount: number;
  category_id: string | null;
  category_name?: string | null;
  max_uses?: number;
  used_count?: number;
  require_code?: number;
  rules_json?: string;
  notes?: string;
  start_date: string;
  end_date: string;
  is_active: number;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  event_date: string;
  notes: string;
  created_at: string;
}

export interface StocktakeSession {
  id: string;
  code: string;
  status: 'draft' | 'completed';
  total_items: number;
  total_diff: number;
  notes: string;
  created_by: string | null;
  created_by_name?: string | null;
  balanced_by: string | null;
  balanced_by_name?: string | null;
  created_at: string;
  balanced_at: string | null;
}

export interface StocktakeItem {
  id: string;
  session_id: string;
  product_id: string;
  product_sku?: string;
  product_name?: string;
  base_unit?: string;
  system_qty: number;
  actual_qty: number;
  diff_qty: number;
  notes: string;
}

export interface StocktakeDetail extends StocktakeSession {
  items: StocktakeItem[];
}

export interface AuditLog {
  id: string;
  user_id: string | null;
  user_name: string;
  action: string;
  module: string;
  description: string;
  created_at: string;
}

export const CASHBOOK_CATEGORIES: Record<string, string> = {
  ban_hang: 'Thu bán hàng',
  thu_no_kh: 'Thu nợ khách hàng',
  tra_hang_ncc: 'Thu trả hàng NCC',
  gop_von: 'Góp vốn',
  thu_khac: 'Thu khác',
  nhap_hang: 'Mua hàng',
  tra_no_ncc: 'Trả nợ NCC',
  tra_hang: 'Khách trả hàng',
  chi_phi: 'Chi phí',
  rut_von: 'Rút vốn',
  dien_nuoc: 'Điện, nước, internet',
  mat_bang: 'Thuê mặt bằng',
  luong: 'Lương nhân viên',
  phi_giao_dich: 'Phí thẻ / giao hàng',
  chi_khac: 'Chi khác',
};

export interface CashbookOverview {
  from: string;
  to: string;
  opening_balance: number;
  total_income: number;
  total_expense: number;
  closing_balance: number;
  by_method: {
    cash: { opening: number; income: number; expense: number; closing: number };
    account: { opening: number; income: number; expense: number; closing: number };
  };
  receivables: number;
  payables: number;
  income_by_category: { category: string; label: string; amount: number }[];
  expense_by_category: { category: string; label: string; amount: number }[];
}

export interface RevenueReport {
  view: 'time' | 'staff' | 'store' | 'product';
  from: string;
  to: string;
  kpis: {
    total_sales: number;
    order_count: number;
    total_returns: number;
    return_count: number;
    items_sold: number;
    items_returned: number;
    cash_collected: number;
    transfer_collected: number;
    card_collected: number;
  };
  rows: Record<string, string | number | null>[];
  chart: { label: string; sales: number; returns: number }[];
}

export interface ProfitPnlRow {
  code: number;
  label: string;
  previous: number;
  current: number;
  change_pct: number | null;
  is_percent?: boolean;
  is_bold?: boolean;
  tooltip?: string;
}

export interface ProfitReport {
  view: 'time' | 'product' | 'store' | 'pnl';
  from: string;
  to: string;
  prev_from?: string;
  prev_to?: string;
  kpis: {
    revenue: number;
    gross_profit: number;
    returns: number;
    cogs: number;
    discounts: number;
  };
  rows: Record<string, string | number | null>[];
  pnl_rows?: ProfitPnlRow[];
  chart: { label: string; revenue: number; profit: number; cogs: number }[];
}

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
