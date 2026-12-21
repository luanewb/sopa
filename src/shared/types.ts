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
