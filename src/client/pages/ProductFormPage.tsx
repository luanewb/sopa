import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Barcode,
  Check,
  Globe,
  Info,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Category, ProductDetail, ProductWithUnits } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import { generateInternalEan13 } from '../lib/barcode';
import CategoryManagerModal from '../components/CategoryManagerModal';
import { SunoModal } from '../components/SunoUI';

interface EditableUnit {
  id?: string;
  unit_name: string;
  conversion_rate: number;
  barcode: string;
  sell_price: number;
  is_base: boolean;
}

const DEFAULT_UNITS = [
  'Cái',
  'Chai',
  'Lon',
  'Hộp',
  'Gói',
  'Túi',
  'Bịch',
  'Kg',
  'Gram',
  'Lít',
  'Ml',
  'Cuộn',
  'Bộ',
  'Vỉ',
  'Lốc',
  'Thùng',
  'Hũ',
  'Tuýp',
  'Cây',
  'Chiếc',
];

const SUNO_VAT_OPTIONS = [
  { value: -1, label: 'Không tính thuế' },
  { value: 0, label: '0%' },
  { value: 5, label: '5%' },
  { value: 8, label: '8%' },
  { value: 10, label: '10%' },
];

export default function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const copyFromId = searchParams.get('copy');
  const navigate = useNavigate();

  const isEditing = Boolean(id);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'basic' | 'web'>('basic');
  const [loading, setLoading] = useState(Boolean(id || copyFromId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Metadata
  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [unitOptions, setUnitOptions] = useState<string[]>(DEFAULT_UNITS);

  // Quick add modals
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [quickUnitOpen, setQuickUnitOpen] = useState(false);
  const [quickUnitValue, setQuickUnitValue] = useState('');
  const [quickBrandOpen, setQuickBrandOpen] = useState(false);
  const [quickBrandValue, setQuickBrandValue] = useState('');

  // Form fields
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState<string>('0');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [trackStock, setTrackStock] = useState(true);
  const [allowNegative, setAllowNegative] = useState(true);
  const [costPrice, setCostPrice] = useState<string>('');
  const [sellPrice, setSellPrice] = useState<string>('0');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [baseBarcode, setBaseBarcode] = useState('');
  const [vatRate, setVatRate] = useState<number>(-1);
  const [minStock, setMinStock] = useState<string>('0');
  const [maxStock, setMaxStock] = useState<string>('100');
  const [productType, setProductType] = useState<'basic' | 'multi_unit'>('basic');
  const [trackBatch, setTrackBatch] = useState(false);
  const [showOnPos, setShowOnPos] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [existingBaseUnitId, setExistingBaseUnitId] = useState<string | undefined>(undefined);
  const [barcodeDiffersFromSku, setBarcodeDiffersFromSku] = useState(false);

  const [units, setUnits] = useState<EditableUnit[]>([
    { unit_name: 'Cái', conversion_rate: 1, barcode: '', sell_price: 0, is_base: true },
  ]);

  const loadMeta = useCallback(async () => {
    try {
      const [cRes, bRes] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/api/categories'),
        apiFetch<{ brands: string[] }>('/api/products/brands'),
      ]);
      setCategories(cRes.categories);
      setBrands(bRes.brands);
    } catch {
      // ignore
    }
  }, []);

  const resetForm = useCallback(() => {
    setName('');
    setQuantity('0');
    setSelectedUnit('');
    setTrackStock(true);
    setAllowNegative(true);
    setCostPrice('');
    setSellPrice('0');
    setCategoryId('');
    setBrand('');
    setSku('');
    setBaseBarcode('');
    setVatRate(-1);
    setMinStock('0');
    setMaxStock('100');
    setProductType('basic');
    setTrackBatch(false);
    setShowOnPos(true);
    setImageUrl('');
    setNotes('');
    setIsActive(true);
    setExistingBaseUnitId(undefined);
    setBarcodeDiffersFromSku(false);
    setUnits([{ unit_name: 'Cái', conversion_rate: 1, barcode: '', sell_price: 0, is_base: true }]);
    setError('');
    setActiveTab('basic');
    setTimeout(() => nameInputRef.current?.focus(), 40);
  }, []);

  const populateFromProduct = useCallback((p: ProductWithUnits, asCopy: boolean) => {
    const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
    setName(asCopy ? `${p.name} (Sao chép)` : p.name);
    setQuantity(asCopy ? '0' : String(p.total_stock ?? 0));
    const unitName = base?.unit_name || p.base_unit || '';
    if (unitName) {
      setUnitOptions((prev) => (prev.includes(unitName) ? prev : [unitName, ...prev]));
    }
    setSelectedUnit(unitName);
    setAllowNegative((p.allow_negative_stock ?? 1) === 1);
    setCostPrice(p.cost_price ? String(p.cost_price) : '');
    setSellPrice(String(base?.sell_price ?? 0));
    setCategoryId(p.category_id ?? '');
    if (p.brand) {
      setBrands((prev) => (prev.includes(p.brand) ? prev : [p.brand, ...prev]));
    }
    setBrand(p.brand ?? '');
    setSku(asCopy ? '' : p.sku);
    const bc = asCopy ? '' : base?.barcode ?? '';
    setBaseBarcode(bc);
    setBarcodeDiffersFromSku(!asCopy && Boolean(bc && bc !== p.sku));
    setVatRate(p.vat_rate ?? -1);
    setMinStock(String(p.min_stock ?? 0));
    setMaxStock(String(p.max_stock ?? 100));
    setTrackBatch((p.track_batch ?? 0) === 1);
    setShowOnPos((p.show_on_pos ?? 1) === 1);
    setImageUrl(p.image_url ?? '');
    setNotes(p.notes ?? '');
    setIsActive(asCopy ? true : (p.is_active ?? 1) === 1);
    setExistingBaseUnitId(asCopy ? undefined : base?.id);

    if (p.units.length > 1) {
      setProductType('multi_unit');
      setUnits(
        p.units.map((u) => ({
          id: asCopy ? undefined : u.id,
          unit_name: u.unit_name,
          conversion_rate: u.conversion_rate,
          barcode: asCopy ? '' : u.barcode ?? '',
          sell_price: u.sell_price,
          is_base: u.is_base === 1,
        }))
      );
    } else {
      setProductType('basic');
      setUnits([
        {
          id: asCopy ? undefined : base?.id,
          unit_name: unitName || 'Cái',
          conversion_rate: 1,
          barcode: bc,
          sell_price: base?.sell_price ?? 0,
          is_base: true,
        },
      ]);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const targetId = id || copyFromId;
    if (!targetId) {
      setLoading(false);
      setTimeout(() => nameInputRef.current?.focus(), 40);
      return;
    }
    setLoading(true);
    apiFetch<{ product: ProductDetail }>(`/api/products/${targetId}`)
      .then((res) => {
        populateFromProduct(res.product, Boolean(!id && copyFromId));
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Không thể tải thông tin hàng hóa.');
      })
      .finally(() => setLoading(false));
  }, [copyFromId, id, populateFromProduct]);

  function flashToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 2500);
  }

  function handleAddQuickUnit(e: FormEvent) {
    e.preventDefault();
    const val = quickUnitValue.trim();
    if (!val) return;
    setUnitOptions((prev) => (prev.includes(val) ? prev : [val, ...prev]));
    setSelectedUnit(val);
    setQuickUnitValue('');
    setQuickUnitOpen(false);
  }

  function handleAddQuickBrand(e: FormEvent) {
    e.preventDefault();
    const val = quickBrandValue.trim();
    if (!val) return;
    setBrands((prev) => (prev.includes(val) ? prev : [val, ...prev]));
    setBrand(val);
    setQuickBrandValue('');
    setQuickBrandOpen(false);
  }

  function switchProductType(next: 'basic' | 'multi_unit') {
    setProductType(next);
    if (next === 'multi_unit') {
      const baseUnitName = selectedUnit.trim() || 'Cái';
      const basePriceNum = Math.round(Number(sellPrice) || 0);
      const bc = barcodeDiffersFromSku ? baseBarcode.trim() : sku.trim() || baseBarcode.trim();
      setUnits((prev) => {
        const hasBase = prev.some((u) => u.is_base);
        if (!hasBase || prev.length <= 1) {
          return [
            {
              id: existingBaseUnitId,
              unit_name: baseUnitName,
              conversion_rate: 1,
              barcode: bc,
              sell_price: basePriceNum,
              is_base: true,
            },
            {
              unit_name: 'Lốc',
              conversion_rate: 6,
              barcode: '',
              sell_price: basePriceNum * 6,
              is_base: false,
            },
          ];
        }
        return prev.map((u) =>
          u.is_base
            ? { ...u, unit_name: baseUnitName, sell_price: basePriceNum, barcode: bc }
            : u
        );
      });
    } else {
      const base = units.find((u) => u.is_base);
      if (base) {
        setSelectedUnit(base.unit_name);
        setSellPrice(String(base.sell_price));
        setBaseBarcode(base.barcode);
      }
    }
  }

  function updateUnit(idx: number, patch: Partial<EditableUnit>) {
    setUnits((prev) =>
      prev.map((u, i) => (i === idx ? { ...u, ...patch } : u))
    );
  }

  function addConversionUnit() {
    const basePriceNum =
      units.find((u) => u.is_base)?.sell_price ?? Math.round(Number(sellPrice) || 0);
    setUnits((prev) => [
      ...prev,
      {
        unit_name: prev.length === 1 ? 'Lốc' : 'Thùng',
        conversion_rate: prev.length === 1 ? 6 : 24,
        barcode: '',
        sell_price: Math.round(basePriceNum * (prev.length === 1 ? 6 : 24)),
        is_base: false,
      },
    ]);
  }

  function removeUnit(idx: number) {
    setUnits((prev) => prev.filter((_, i) => i !== idx));
  }

  async function saveProduct(continueAfter: boolean) {
    setError('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập Tên hàng hóa.');
      setActiveTab('basic');
      nameInputRef.current?.focus();
      return;
    }

    const trimmedSku = sku.trim();
    const resolvedUnitName = selectedUnit.trim() || 'Cái';
    const numericSellPrice = Math.round(Number(sellPrice) || 0);
    const numericCostPrice = Math.round(Number(costPrice) || 0);
    const numericQty = trackStock ? Math.max(0, Number(quantity) || 0) : 0;

    let payloadUnits: {
      id?: string;
      unit_name: string;
      conversion_rate: number;
      barcode: string | null;
      sell_price: number;
      is_base: number;
    }[];

    if (productType === 'multi_unit') {
      payloadUnits = units.map((u) => ({
        id: u.id,
        unit_name: u.unit_name.trim() || 'Cái',
        conversion_rate: u.is_base ? 1 : Number(u.conversion_rate),
        barcode: u.barcode.trim() || null,
        sell_price: Math.round(Number(u.sell_price) || 0),
        is_base: u.is_base ? 1 : 0,
      }));
    } else {
      const resolvedBarcode = isEditing
        ? barcodeDiffersFromSku
          ? baseBarcode.trim() || null
          : trimmedSku || baseBarcode.trim() || null
        : trimmedSku || null;
      payloadUnits = [
        {
          id: existingBaseUnitId,
          unit_name: resolvedUnitName,
          conversion_rate: 1,
          barcode: resolvedBarcode,
          sell_price: numericSellPrice,
          is_base: 1,
        },
      ];
    }

    const payload = {
      sku: trimmedSku,
      name: trimmedName,
      category_id: categoryId || null,
      brand: brand.trim(),
      cost_price: numericCostPrice,
      vat_rate: vatRate,
      min_stock: Number(minStock) || 0,
      max_stock: Number(maxStock) || 0,
      allow_negative_stock: allowNegative ? 1 : 0,
      show_on_pos: showOnPos ? 1 : 0,
      image_url: imageUrl.trim(),
      track_batch: trackBatch ? 1 : 0,
      is_active: isActive ? 1 : 0,
      notes: notes.trim(),
      ...(isEditing ? {} : { initial_stock: numericQty }),
      units: payloadUnits,
    };

    setSaving(true);
    try {
      if (isEditing && id) {
        await apiFetch(`/api/products/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (continueAfter) {
          flashToast('Đã lưu thay đổi hàng hóa.');
        } else {
          navigate('/products');
        }
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (continueAfter) {
          flashToast(`Đã thêm "${trimmedName}". Bạn có thể tiếp tục thêm hàng hóa mới.`);
          resetForm();
        } else {
          navigate('/products');
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể lưu hàng hóa.');
    } finally {
      setSaving(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void saveProduct(false);
  }

  if (loading) {
    return (
      <div className="py-16 text-center text-[#707070]">Đang tải thông tin hàng hóa...</div>
    );
  }

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      {/* Top Suno Tabs + Action Buttons */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#c5d0dc]">
        <div className="flex items-end gap-0.5 -mb-px">
          <button
            type="button"
            onClick={() => setActiveTab('basic')}
            className={`px-4 py-2 text-[13px] rounded-t-[3px] border flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'basic'
                ? 'bg-white text-[#2b7dbc] font-bold border-[#c5d0dc] border-t-2 border-t-[#4c8fbd] border-b-white'
                : 'bg-[#f9f9f9] text-[#555] border-[#c5d0dc] hover:bg-white'
            }`}
          >
            <Barcode className="w-4 h-4 text-[#428bca]" />
            Thông tin hàng hóa
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('web')}
            className={`px-4 py-2 text-[13px] rounded-t-[3px] border flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'web'
                ? 'bg-white text-[#2b7dbc] font-bold border-[#c5d0dc] border-t-2 border-t-[#4c8fbd] border-b-white'
                : 'bg-[#f9f9f9] text-[#555] border-[#c5d0dc] hover:bg-white'
            }`}
          >
            <Globe className="w-4 h-4 text-[#428bca]" />
            Thông tin web
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pb-1.5">
          <button
            type="submit"
            disabled={saving}
            className="suno-btn suno-btn-primary"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveProduct(true)}
            className="suno-btn suno-btn-primary"
          >
            <Save className="w-4 h-4" />
            Lưu và tiếp tục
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
      </div>

      {toast && (
        <div className="px-3 py-2 bg-[#dff0d8] border border-[#d6e9c6] text-[#3c763d] text-[13px] rounded-[2px]">
          {toast}
        </div>
      )}

      {error && (
        <div className="px-3 py-2 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[13px] rounded-[2px]">
          {error}
        </div>
      )}

      {activeTab === 'basic' ? (
        <div className="space-y-8 pt-2 max-w-[1180px]">
          {/* Section 1: Thông tin cơ bản */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2.5">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Thông tin cơ bản</h4>
              <p className="text-[12.5px] italic text-[#555] leading-relaxed">
                (Ghi chú: Tên hàng hóa là duy nhất và không được trùng nhau)
              </p>
            </div>

            <div className="lg:col-span-9 space-y-4">
              {/* Row 1: Tên hàng hóa (*) */}
              <div>
                <label className="block font-bold text-[#393939] mb-1">
                  Tên hàng hóa (*)
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nhập tên hàng hóa"
                  className="suno-input w-full"
                />
              </div>

              {/* Row 2: Số lượng | Đơn vị */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">
                    Số lượng {isEditing && <span className="font-normal text-[#777]">(Tồn hiện tại)</span>}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    disabled={isEditing || !trackStock}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="suno-input w-full text-right disabled:bg-[#f5f5f5] disabled:text-[#777]"
                  />
                  <div className="mt-2.5 space-y-1.5">
                    <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={trackStock}
                        onChange={(e) => setTrackStock(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      Theo dõi tồn kho?
                    </label>
                    <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowNegative}
                        onChange={(e) => setAllowNegative(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      Cho phép bán âm?
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#393939] mb-1">Đơn vị</label>
                  <div className="flex items-center gap-1">
                    <select
                      value={selectedUnit}
                      onChange={(e) => setSelectedUnit(e.target.value)}
                      className="suno-select flex-1"
                    >
                      <option value="">Chưa có đơn vị tính</option>
                      {unitOptions.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickUnitValue('');
                        setQuickUnitOpen(true);
                      }}
                      title="Thêm nhanh đơn vị tính"
                      className="suno-btn suno-btn-primary px-2.5"
                    >
                      ...
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 3: Giá vốn | Giá bán */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Giá vốn</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    placeholder="Nhập giá vốn"
                    className="suno-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Giá bán</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    className="suno-input w-full text-right"
                  />
                </div>
              </div>

              {/* Row 4: Nhóm hàng | Nhà sản xuất */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Nhóm hàng</label>
                  <div className="flex items-center gap-1">
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="suno-select flex-1"
                    >
                      <option value="">Chưa có nhóm hàng</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowCategoryModal(true)}
                      title="Quản lý nhóm hàng"
                      className="suno-btn suno-btn-primary px-2.5"
                    >
                      ...
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#393939] mb-1">Nhà sản xuất</label>
                  <div className="flex items-center gap-1">
                    <select
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      className="suno-select flex-1"
                    >
                      <option value="">Chưa có nhà sản xuất</option>
                      {brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBrandValue('');
                        setQuickBrandOpen(true);
                      }}
                      title="Thêm nhanh nhà sản xuất"
                      className="suno-btn suno-btn-primary px-2.5"
                    >
                      ...
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 5: Mã hàng hóa | Thuế VAT */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">
                    Mã hàng hóa{' '}
                    <span className="font-normal italic text-[#666]">(Tối đa 32 ký tự.)</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      maxLength={32}
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      placeholder="Hệ thống tự tạo mã nếu để trống"
                      className="suno-input flex-1 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setSku(generateInternalEan13())}
                      title="Tự sinh mã vạch EAN-13"
                      className="suno-btn suno-btn-outline px-2.5"
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
                  </div>
                  {isEditing && barcodeDiffersFromSku && productType === 'basic' && (
                    <div className="mt-2">
                      <label className="block text-[12px] font-semibold text-[#555] mb-1">
                        Mã vạch riêng (Barcode)
                      </label>
                      <input
                        type="text"
                        value={baseBarcode}
                        onChange={(e) => setBaseBarcode(e.target.value)}
                        placeholder="Mã vạch quét trên POS"
                        className="suno-input w-full font-mono"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[#393939] mb-1">Thuế VAT</label>
                  <select
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                    className="suno-select w-full"
                  >
                    {SUNO_VAT_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <hr className="border-[#eeeeee]" />

          {/* Section 2: Chính sách kho */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Chính sách kho</h4>
              <p className="text-[12.5px] text-[#555] leading-relaxed">
                Thiết lập phương thức quản lý kho đối với hàng hóa này.
              </p>
            </div>

            <div className="lg:col-span-9 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Tồn kho tối thiểu</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="suno-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Tồn kho tối đa</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={maxStock}
                    onChange={(e) => setMaxStock(e.target.value)}
                    className="suno-input w-full text-right"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Loại hàng hóa</label>
                  <select
                    value={productType}
                    onChange={(e) =>
                      switchProductType(e.target.value as 'basic' | 'multi_unit')
                    }
                    className="suno-select w-full"
                  >
                    <option value="basic">Hàng hóa cơ bản</option>
                    <option value="multi_unit">
                      Hàng hóa nhiều đơn vị tính (Lon / Lốc / Thùng)
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5 pb-1">
                  <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trackBatch}
                      onChange={(e) => setTrackBatch(e.target.checked)}
                      className="w-4 h-4 accent-[#0b87c9]"
                    />
                    <span>Quản lý tồn kho theo lô / HSD (FEFO) ?</span>
                    <span
                      title="Tự động trừ tồn theo lô sắp hết hạn trước khi bán hàng."
                      className="inline-flex text-[#6fb3e0]"
                    >
                      <Info className="w-4 h-4" />
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOnPos}
                      onChange={(e) => setShowOnPos(e.target.checked)}
                      className="w-4 h-4 accent-[#0b87c9]"
                    />
                    <span>Hiển thị ra POS ?</span>
                    <span
                      title="Bật để hàng hóa hiển thị trong lưới chọn nhanh tại màn hình bán hàng POS."
                      className="inline-flex text-[#6fb3e0]"
                    >
                      <Info className="w-4 h-4" />
                    </span>
                  </label>
                </div>
              </div>

              {/* Multi-unit conversion table */}
              {productType === 'multi_unit' && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[#2b7dbc]">
                      Bảng đơn vị tính quy đổi & mã vạch
                    </span>
                    <button
                      type="button"
                      onClick={addConversionUnit}
                      className="suno-btn suno-btn-sm suno-btn-outline"
                    >
                      <Plus className="w-3.5 h-3.5" /> Thêm đơn vị quy đổi
                    </button>
                  </div>
                  <div className="suno-table-wrap">
                    <table className="suno-table">
                      <thead>
                        <tr>
                          <th>Đơn vị tính</th>
                          <th className="w-24 text-right">Quy đổi</th>
                          <th className="w-36 text-right">Giá bán</th>
                          <th>Mã vạch (Barcode)</th>
                          <th className="w-10 text-center" />
                        </tr>
                      </thead>
                      <tbody>
                        {units.map((u, idx) => (
                          <tr key={idx}>
                            <td>
                              <input
                                type="text"
                                required
                                value={u.unit_name}
                                onChange={(e) => updateUnit(idx, { unit_name: e.target.value })}
                                placeholder="Lon / Lốc / Thùng"
                                className="suno-input suno-input-sm w-full"
                              />
                              {u.is_base && (
                                <span className="block text-[11px] text-[#2b7dbc] mt-0.5">
                                  Đơn vị cơ bản
                                </span>
                              )}
                            </td>
                            <td>
                              <input
                                type="number"
                                min={u.is_base ? 1 : 2}
                                step="any"
                                disabled={u.is_base}
                                required
                                value={u.conversion_rate}
                                onChange={(e) =>
                                  updateUnit(idx, { conversion_rate: Number(e.target.value) })
                                }
                                className="suno-input suno-input-sm w-full text-right disabled:bg-[#f5f5f5]"
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                required
                                value={u.sell_price}
                                onChange={(e) =>
                                  updateUnit(idx, { sell_price: Number(e.target.value) })
                                }
                                className="suno-input suno-input-sm w-full text-right font-semibold"
                              />
                            </td>
                            <td>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={u.barcode}
                                  onChange={(e) => updateUnit(idx, { barcode: e.target.value })}
                                  placeholder="Quét hoặc nhập mã"
                                  className="suno-input suno-input-sm flex-1 font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateUnit(idx, { barcode: generateInternalEan13() })
                                  }
                                  title="Tự sinh mã vạch EAN-13"
                                  className="suno-btn suno-btn-sm suno-btn-outline px-2"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                            <td className="text-center">
                              {!u.is_base && (
                                <button
                                  type="button"
                                  onClick={() => removeUnit(idx)}
                                  className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                                  title="Xóa đơn vị"
                                >
                                  <Trash2 className="w-4 h-4 inline" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Tab 2: Thông tin web */
        <div className="space-y-6 pt-2 max-w-[900px]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Hiển thị & mô tả</h4>
              <p className="text-[12.5px] text-[#555] leading-relaxed">
                Cập nhật hình ảnh sản phẩm, ghi chú nội bộ và trạng thái kinh doanh.
              </p>
            </div>

            <div className="lg:col-span-9 space-y-4">
              <div>
                <label className="block font-bold text-[#393939] mb-1">
                  URL hình ảnh sản phẩm
                </label>
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://example.com/san-pham.jpg"
                  className="suno-input w-full"
                />
                {imageUrl.trim() && (
                  <div className="mt-2 p-2 border border-[#d5d5d5] rounded-[3px] inline-block bg-[#fafafa]">
                    <img
                      src={imageUrl.trim()}
                      alt="Xem trước sản phẩm"
                      className="w-28 h-28 object-contain"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-[#393939] mb-1">
                  Ghi chú / Mô tả sản phẩm
                </label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Nhập mô tả hoặc ghi chú về hàng hóa..."
                  className="suno-input w-full h-auto py-2"
                />
              </div>

              {isEditing && (
                <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="w-4 h-4 accent-[#0b87c9]"
                  />
                  Đang kinh doanh
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showCategoryModal && (
        <CategoryManagerModal
          categories={categories}
          onChanged={() => void loadMeta()}
          onClose={() => setShowCategoryModal(false)}
        />
      )}

      {quickUnitOpen && (
        <SunoModal
          title="Thêm nhanh đơn vị tính"
          onClose={() => setQuickUnitOpen(false)}
          maxWidth="max-w-sm"
        >
          <div className="space-y-3">
            <label className="block font-semibold text-[#393939]">Tên đơn vị tính</label>
            <input
              type="text"
              autoFocus
              value={quickUnitValue}
              onChange={(e) => setQuickUnitValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddQuickUnit(e);
                }
              }}
              placeholder="VD: Khay, Can, Bao..."
              className="suno-input w-full"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickUnitOpen(false)}
                className="suno-btn suno-btn-default"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleAddQuickUnit}
                className="suno-btn suno-btn-primary"
              >
                Thêm đơn vị
              </button>
            </div>
          </div>
        </SunoModal>
      )}

      {quickBrandOpen && (
        <SunoModal
          title="Thêm nhanh nhà sản xuất"
          onClose={() => setQuickBrandOpen(false)}
          maxWidth="max-w-sm"
        >
          <div className="space-y-3">
            <label className="block font-semibold text-[#393939]">Tên nhà sản xuất</label>
            <input
              type="text"
              autoFocus
              value={quickBrandValue}
              onChange={(e) => setQuickBrandValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddQuickBrand(e);
                }
              }}
              placeholder="VD: Vinamilk, Unilever..."
              className="suno-input w-full"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuickBrandOpen(false)}
                className="suno-btn suno-btn-default"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleAddQuickBrand}
                className="suno-btn suno-btn-primary"
              >
                Thêm nhà sản xuất
              </button>
            </div>
          </div>
        </SunoModal>
      )}
    </form>
  );
}
