import { useEffect, useState, type FormEvent } from 'react';
import {
  Store,
  Printer,
  QrCode,
  FileSpreadsheet,
  Save,
  CheckCircle2,
} from 'lucide-react';
import type { BusinessType, PaperSize, StoreSettings } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, formatVnd } from '../lib/api';

type TabKey = 'store' | 'printer' | 'payment' | 'einvoice';

const VN_BANKS = [
  { code: '', name: '-- Chưa chọn ngân hàng --' },
  { code: 'VCB', name: 'Vietcombank (VCB)' },
  { code: 'TCB', name: 'Techcombank (TCB)' },
  { code: 'MB', name: 'MB Bank (MB)' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'ICB', name: 'VietinBank (CTG)' },
  { code: 'VBA', name: 'Agribank' },
  { code: 'ACB', name: 'ACB' },
  { code: 'VPB', name: 'VPBank' },
  { code: 'TPB', name: 'TPBank' },
  { code: 'STB', name: 'Sacombank' },
];

const EINVOICE_PROVIDERS = [
  { id: '', name: 'Chưa kết nối (mặc định dùng thử Sandbox)' },
  { id: 'sandbox', name: 'Chế độ thử nghiệm (Sandbox — chưa cần NCC)' },
  { id: 'misa', name: 'MISA meInvoice' },
  { id: 'viettel', name: 'Viettel S-Invoice' },
  { id: 'vnpt', name: 'VNPT Invoice' },
  { id: 'easyinvoice', name: 'EasyInvoice (Softdreams)' },
];

export default function SettingsPage() {
  const { updateStore } = useAuth();
  const [tab, setTab] = useState<TabKey>('store');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [storeName, setStoreName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('hkd');
  const [vatIncluded, setVatIncluded] = useState(true);

  const [paperSize, setPaperSize] = useState<PaperSize>('K80');
  const [receiptHeader, setReceiptHeader] = useState('HÓA ĐƠN BÁN HÀNG');
  const [receiptFooter, setReceiptFooter] = useState('Cảm ơn quý khách & hẹn gặp lại!');

  const [bankCode, setBankCode] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankOwner, setBankOwner] = useState('');
  const [pointsEarnRate, setPointsEarnRate] = useState(10000);
  const [pointsRedeemValue, setPointsRedeemValue] = useState(1000);

  const [einvoiceProvider, setEinvoiceProvider] = useState('');
  const [einvoiceSymbol, setEinvoiceSymbol] = useState('');
  const [einvoiceTemplate, setEinvoiceTemplate] = useState('');
  const [einvoiceEndpoint, setEinvoiceEndpoint] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ store: StoreSettings }>('/api/settings');
        if (!active) return;
        const s = res.store;
        setStoreName(s.store_name);
        setPhone(s.phone);
        setAddress(s.address);
        setTaxCode(s.tax_code);
        setBusinessType(s.business_type);
        setVatIncluded(s.vat_included_in_price === 1);
        setPaperSize(s.paper_size);
        setReceiptHeader(s.receipt_header);
        setReceiptFooter(s.receipt_footer);
        setBankCode(s.bank_code);
        setBankAccount(s.bank_account);
        setBankOwner(s.bank_owner);
        setPointsEarnRate(s.points_earn_rate);
        setPointsRedeemValue(s.points_redeem_value);
        setEinvoiceProvider(s.einvoice_provider);
        try {
          const parsed = JSON.parse(s.einvoice_config_json || '{}') as {
            symbol?: string;
            template?: string;
            endpoint?: string;
          };
          setEinvoiceSymbol(parsed.symbol ?? '');
          setEinvoiceTemplate(parsed.template ?? '');
          setEinvoiceEndpoint(parsed.endpoint ?? '');
        } catch {
          // ignore malformed json
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Không tải được cài đặt.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const einvoiceConfigJson = JSON.stringify({
        symbol: einvoiceSymbol.trim(),
        template: einvoiceTemplate.trim(),
        endpoint: einvoiceEndpoint.trim(),
      });

      const res = await apiFetch<{ store: StoreSettings; message: string }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          store_name: storeName,
          phone,
          address,
          tax_code: taxCode,
          business_type: businessType,
          vat_included_in_price: vatIncluded ? 1 : 0,
          paper_size: paperSize,
          receipt_header: receiptHeader,
          receipt_footer: receiptFooter,
          bank_code: bankCode,
          bank_account: bankAccount,
          bank_owner: bankOwner,
          points_earn_rate: Number(pointsEarnRate),
          points_redeem_value: Number(pointsRedeemValue),
          einvoice_provider: einvoiceProvider,
          einvoice_config_json: einvoiceConfigJson,
        }),
      });
      updateStore(res.store);
      setSuccess(res.message || 'Đã lưu cài đặt thành công.');
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu cài đặt.');
    } finally {
      setSaving(false);
    }
  }

  const tabs: { key: TabKey; label: string; icon: typeof Store }[] = [
    { key: 'store', label: 'Cửa hàng & Thuế', icon: Store },
    { key: 'printer', label: 'Máy in K80 / K58', icon: Printer },
    { key: 'payment', label: 'VietQR & Tích điểm', icon: QrCode },
    { key: 'einvoice', label: 'Hóa đơn điện tử', icon: FileSpreadsheet },
  ];

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-400">
        Đang tải cài đặt cửa hàng...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Cài đặt hệ thống</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cấu hình thông tin siêu thị, thuế VAT, khổ giấy in nhiệt, VietQR và Hóa đơn điện tử.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0088ff] hover:bg-[#0070d6] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {success}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                active
                  ? 'bg-[#0088ff] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      {tab === 'store' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5 max-w-3xl">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tên cửa hàng / Siêu thị <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Số điện thoại</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Mã số thuế</label>
              <input
                type="text"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">Địa chỉ</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Loại hình kinh doanh
              </label>
              <select
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              >
                <option value="hkd">Hộ kinh doanh (Thông tư 88/2021)</option>
                <option value="company">Doanh nghiệp / Công ty</option>
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 w-full cursor-pointer">
                <input
                  type="checkbox"
                  checked={vatIncluded}
                  onChange={(e) => setVatIncluded(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#0088ff]"
                />
                <span className="text-sm">
                  <span className="font-medium text-slate-900 block">
                    Giá bán đã bao gồm VAT
                  </span>
                  <span className="text-xs text-slate-500">
                    Phần mềm tự tách ngược thuế VAT trên hóa đơn
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {tab === 'printer' && (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Cấu hình in hóa đơn nhiệt</h2>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Khổ giấy in</label>
              <div className="grid grid-cols-2 gap-3">
                {(['K80', 'K58'] as PaperSize[]).map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setPaperSize(size)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      paperSize === size
                        ? 'border-[#0088ff] bg-blue-50 text-[#0070d6]'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="font-bold text-sm">Khổ {size}</div>
                    <div className="text-xs opacity-80">
                      {size === 'K80' ? 'Rộng 80mm (phổ biến)' : 'Rộng 58mm (máy nhỏ)'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Tiêu đề hóa đơn
              </label>
              <input
                type="text"
                value={receiptHeader}
                onChange={(e) => setReceiptHeader(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Lời cảm ơn cuối hóa đơn
              </label>
              <textarea
                rows={3}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
          </div>

          {/* Live Thermal Receipt Preview */}
          <div className="bg-slate-100 rounded-xl border border-slate-200 p-6 flex flex-col items-center">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Xem trước mẫu hóa đơn ({paperSize})
            </div>
            <div
              className={`receipt-paper rounded border border-slate-200 p-4 text-slate-900 leading-snug transition-all ${
                paperSize === 'K80' ? 'w-[302px] text-[12px]' : 'w-[220px] text-[10px]'
              }`}
            >
              <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
                <div className="font-bold uppercase text-sm">{storeName || 'Siêu thị Mini'}</div>
                {address && <div>{address}</div>}
                {phone && <div>ĐT: {phone}</div>}
                {taxCode && <div>MST: {taxCode}</div>}
              </div>

              <div className="text-center font-bold my-2 uppercase">
                {receiptHeader || 'HÓA ĐƠN BÁN HÀNG'}
              </div>

              <div className="text-[11px] mb-2">
                <div>Số: HD20261221-0001</div>
                <div>Ngày: 21/12/2026 09:45</div>
                <div>Thu ngân: Quản trị</div>
              </div>

              <div className="border-y border-dashed border-slate-400 py-2 space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span>Sữa tươi TH 1L (Hộp) x2</span>
                  <span className="shrink-0">{formatVnd(72000)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Mì Hảo Hảo tôm chua cay (Lốc) x1</span>
                  <span className="shrink-0">{formatVnd(26000)}</span>
                </div>
              </div>

              <div className="py-2 space-y-1">
                <div className="flex justify-between">
                  <span>Tạm tính:</span>
                  <span>{formatVnd(98000)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Thuế VAT (8% {vatIncluded ? 'đã gồm' : 'cộng thêm'}):</span>
                  <span>{formatVnd(vatIncluded ? 7259 : 7840)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-300">
                  <span>TỔNG CỘNG:</span>
                  <span>{formatVnd(vatIncluded ? 98000 : 105840)}</span>
                </div>
              </div>

              <div className="text-center border-t border-dashed border-slate-400 pt-2 mt-1 italic">
                {receiptFooter || 'Cảm ơn quý khách!'}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'payment' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-6 max-w-3xl">
          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Tài khoản nhận chuyển khoản (VietQR)</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Ngân hàng</label>
                <select
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                >
                  {VN_BANKS.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Số tài khoản</label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="Nhập số tài khoản"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Tên chủ tài khoản
                </label>
                <input
                  type="text"
                  value={bankOwner}
                  onChange={(e) => setBankOwner(e.target.value.toUpperCase())}
                  placeholder="VD: NGUYEN VAN A"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
              </div>
            </div>
          </div>

          <hr className="border-slate-200" />

          <div className="space-y-4">
            <h2 className="text-base font-bold text-slate-900">Quy tắc tích điểm khách hàng</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Mức chi tiêu để được 1 điểm (₫)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={pointsEarnRate}
                  onChange={(e) => setPointsEarnRate(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
                <p className="text-xs text-slate-400 mt-1">
                  Ví dụ: {formatVnd(pointsEarnRate)} = +1 điểm
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Giá trị quy đổi 1 điểm (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={pointsRedeemValue}
                  onChange={(e) => setPointsRedeemValue(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
                />
                <p className="text-xs text-slate-400 mt-1">
                  Ví dụ: 1 điểm trừ {formatVnd(pointsRedeemValue)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'einvoice' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5 max-w-3xl">
          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900">
            <strong>Lưu ý pháp lý:</strong> Phần tính thuế VAT, tổng hợp doanh thu – chi phí và
            xuất sổ Excel Thông tư 88 hoàn toàn miễn phí trong SOPA POS. Riêng phát hành Hóa đơn
            điện tử gửi Tổng cục Thuế sẽ kết nối API sang nhà cung cấp được cấp phép (hoàn thiện
            nút phát hành ở Giai đoạn 5).
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Nhà cung cấp Hóa đơn điện tử
              </label>
              <select
                value={einvoiceProvider}
                onChange={(e) => setEinvoiceProvider(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              >
                {EINVOICE_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Mẫu số hóa đơn
              </label>
              <input
                type="text"
                value={einvoiceTemplate}
                onChange={(e) => setEinvoiceTemplate(e.target.value)}
                placeholder="VD: 1"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Ký hiệu hóa đơn (MTT)
              </label>
              <input
                type="text"
                value={einvoiceSymbol}
                onChange={(e) => setEinvoiceSymbol(e.target.value)}
                placeholder="VD: C26MAB"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">
                API Endpoint (cấu hình sau khi có tài khoản NCC)
              </label>
              <input
                type="text"
                value={einvoiceEndpoint}
                onChange={(e) => setEinvoiceEndpoint(e.target.value)}
                placeholder="https://api.example.vn/..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0088ff]/30 focus:border-[#0088ff]"
              />
              <p className="text-xs text-slate-400 mt-1">
                Mật khẩu / API Secret sẽ được lưu an toàn bằng Cloudflare Workers Secrets khi kích
                hoạt ở Giai đoạn 5.
              </p>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
