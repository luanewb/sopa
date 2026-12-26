import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Check,
  CloudUpload,
  Globe,
  Image as ImageIcon,
  List,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Category,
  Manufacturer,
  MasterUnit,
  ProductAttribute,
  ProductCollection,
  ProductDetail,
  ProductMaterialItem,
  ProductType,
  ProductWebInfo,
  UnitConversionPreset,
  UnitConversionPresetItem,
} from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import CategoryManagerModal from '../components/CategoryManagerModal';
import {
  AttributeManagerModal,
  CollectionManagerModal,
  ManufacturerManagerModal,
  QuickMaterialModal,
  UnitConversionPresetModal,
  UnitManagerModal,
  type QuickCreatedMaterial,
} from '../components/ProductMetaModals';
import SunoRichTextEditor from '../components/SunoRichTextEditor';
import { formatMoney } from '../components/SunoUI';

interface EditableUnitRow {
  id?: string;
  unit_name: string;
  conversion_rate: string;
  barcode: string;
  cost_price: string;
  sell_price: string;
  stock: string;
  is_base: boolean;
}

interface AttributeBuilderRow {
  id: string;
  attrName: string;
  isCreatingNew: boolean;
  newAttrName: string;
  values: string[];
  inputValue: string;
}

interface VariantRow {
  key: string;
  selected: boolean;
  valueLabel: string;
  name: string;
  sku: string;
  cost_price: string;
  sell_price: string;
  stock: string;
  attributes: Record<string, string>;
}

interface MaterialSearchResult {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  base_unit: string;
  cost_price: number;
  sell_price: number;
}

const DEFAULT_WEB_INFO: ProductWebInfo = {
  show_on_web: true,
  is_featured: false,
  is_new: false,
  is_bestseller: false,
  images: [],
  description_html: '',
  collections: [],
  tags: [],
  seo_description: '',
  seo_title: '',
  seo_url: '',
};

const SUNO_VAT_PRESETS = [
  { value: -1, label: 'Không tính thuế' },
  { value: 0, label: '0%' },
  { value: 5, label: '5%' },
  { value: 10, label: '10%' },
  { value: -2, label: 'Khác' },
];

const PRODUCT_TYPE_OPTIONS: { value: ProductType; label: string }[] = [
  { value: 'basic', label: 'Hàng hóa cơ bản' },
  { value: 'variant', label: 'Hàng hóa có thuộc tính' },
  { value: 'multi_unit', label: 'Hàng hóa có đơn vị tính và quy đổi' },
  { value: 'processed', label: 'Hàng hóa chế biến từ các nguyên vật liệu' },
  { value: 'manufactured', label: 'Hàng hóa sản xuất từ các thành phần' },
];

function stripVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function toSlug(str: string): string {
  return stripVietnamese(str)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 160);
}

function hasVietnameseOrNonAscii(str: string): boolean {
  return /[^\x00-\x7F]/.test(str);
}

function parseNumeric(raw: string): number {
  const cleaned = String(raw ?? '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatNumericDisplay(raw: string, allowDecimal = false): string {
  const cleaned = String(raw ?? '').replace(/,/g, '');
  if (cleaned === '') return '';
  if (allowDecimal && cleaned.includes('.')) {
    const [intPart, decPart] = cleaned.split('.');
    const intNum = intPart === '' ? '0' : Number(intPart);
    const formattedInt =
      typeof intNum === 'number' && Number.isFinite(intNum)
        ? intNum.toLocaleString('en-US')
        : intPart;
    return `${formattedInt}.${decPart.slice(0, 4)}`;
  }
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('en-US', { maximumFractionDigits: allowDecimal ? 4 : 0 });
}

function cleanNumericInput(input: string, allowDecimal = false): string {
  const withoutCommas = input.replace(/,/g, '');
  if (!allowDecimal) {
    return withoutCommas.replace(/[^\d]/g, '');
  }
  const sanitized = withoutCommas.replace(/[^\d.]/g, '');
  const parts = sanitized.split('.');
  if (parts.length <= 1) return sanitized;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 4)}`;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc file ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File ảnh không hợp lệ.'));
      img.onload = () => {
        const maxDim = 1000;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.82;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 480_000 && quality > 0.45) {
          quality -= 0.1;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function SunoHelpIcon({ title, text }: { title: string; text: string }) {
  return (
    <span className="suno-help-tip">
      <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#6fb3e0] text-white text-[11px] font-bold leading-none cursor-help select-none">
        i
      </span>
      <span className="suno-help-popover">
        <span className="block px-3 py-1.5 bg-[#f7f7f7] border-b border-[#ebebeb] font-bold text-[12.5px] text-[#393939]">
          {title}
        </span>
        <span className="block px-3 py-2 text-[12px] leading-relaxed text-[#555]">{text}</span>
      </span>
    </span>
  );
}

function FormattedNumberInput({
  value,
  onChange,
  onBlur,
  allowDecimal = false,
  disabled = false,
  placeholder = '',
  className = '',
}: {
  value: string;
  onChange: (next: string) => void;
  onBlur?: () => void;
  allowDecimal?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [focused, setFocused] = useState(false);
  const display = focused ? value : formatNumericDisplay(value, allowDecimal);

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      disabled={disabled}
      placeholder={placeholder}
      value={display}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        onBlur?.();
      }}
      onChange={(e) => onChange(cleanNumericInput(e.target.value, allowDecimal))}
      className={className}
    />
  );
}

function cartesianProduct<T>(arrays: T[][]): T[][] {
  return arrays.reduce<T[][]>(
    (acc, curr) => acc.flatMap((a) => curr.map((b) => [...a, b])),
    [[]]
  );
}

export default function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const copyFromId = searchParams.get('copy');
  const navigate = useNavigate();

  const isEditing = Boolean(id);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'basic' | 'web'>('basic');
  const [loading, setLoading] = useState(Boolean(id || copyFromId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [namePopover, setNamePopover] = useState('');

  // Metadata from API
  const [categories, setCategories] = useState<Category[]>([]);
  const [masterUnits, setMasterUnits] = useState<MasterUnit[]>([]);
  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [attributes, setAttributes] = useState<ProductAttribute[]>([]);
  const [conversionPresets, setConversionPresets] = useState<UnitConversionPreset[]>([]);
  const [collections, setCollections] = useState<ProductCollection[]>([]);

  // Modals
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showUnitModal, setShowUnitModal] = useState(false);
  const [showManufacturerModal, setShowManufacturerModal] = useState(false);
  const [showAttributeModal, setShowAttributeModal] = useState(false);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [showCollectionModal, setShowCollectionModal] = useState(false);
  const [showQuickMaterialModal, setShowQuickMaterialModal] = useState(false);

  // Inline quick-create states
  const [creatingCategoryInline, setCreatingCategoryInline] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState('');
  const [inlineCategoryParent, setInlineCategoryParent] = useState('');
  const [creatingMfrInline, setCreatingMfrInline] = useState(false);
  const [inlineMfrName, setInlineMfrName] = useState('');
  const [creatingCollectionInline, setCreatingCollectionInline] = useState(false);
  const [inlineCollectionName, setInlineCollectionName] = useState('');

  // Core Tab 1 fields
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('0');
  const [trackInventory, setTrackInventory] = useState(true);
  const [allowNegative, setAllowNegative] = useState(true);
  const [selectedUnit, setSelectedUnit] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('0');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [sku, setSku] = useState('');
  const [vatSelect, setVatSelect] = useState<number>(-1);
  const [vatCustom, setVatCustom] = useState('1');
  const [minStock, setMinStock] = useState('0');
  const [maxStock, setMaxStock] = useState('100');
  const [productType, setProductType] = useState<ProductType>('basic');
  const [isSerial, setIsSerial] = useState(false);
  const [showOnPos, setShowOnPos] = useState(true);
  const [trackBatch, setTrackBatch] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [existingBaseUnitId, setExistingBaseUnitId] = useState<string | undefined>(undefined);
  const [existingBaseBarcode, setExistingBaseBarcode] = useState('');

  // Variant builder state (productType === 'variant')
  const [attrRows, setAttrRows] = useState<AttributeBuilderRow[]>([
    {
      id: 'attr-0',
      attrName: '',
      isCreatingNew: false,
      newAttrName: '',
      values: [],
      inputValue: '',
    },
  ]);
  const [showVariantsTable, setShowVariantsTable] = useState(true);
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);

  // Multi-unit conversion state (productType === 'multi_unit')
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [unitTagInput, setUnitTagInput] = useState('');
  const [unitRows, setUnitRows] = useState<EditableUnitRow[]>([]);

  // Material BOM state (productType === 'processed' | 'manufactured')
  const [materials, setMaterials] = useState<ProductMaterialItem[]>([]);
  const [materialSearchQuery, setMaterialSearchQuery] = useState('');
  const [materialSearchResults, setMaterialSearchResults] = useState<MaterialSearchResult[]>([]);
  const [materialDropdownOpen, setMaterialDropdownOpen] = useState(false);
  const [materialSearching, setMaterialSearching] = useState(false);
  const materialSearchBoxRef = useRef<HTMLDivElement>(null);

  // Tab 2: Web info state
  const [webInfo, setWebInfo] = useState<ProductWebInfo>({ ...DEFAULT_WEB_INFO });
  const [seoTitleTouched, setSeoTitleTouched] = useState(false);
  const [seoUrlTouched, setSeoUrlTouched] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [dropzoneDrag, setDropzoneDrag] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [cRes, mRes] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/api/categories'),
        apiFetch<{
          units: MasterUnit[];
          manufacturers: Manufacturer[];
          attributes: ProductAttribute[];
          conversion_presets: UnitConversionPreset[];
          collections: ProductCollection[];
        }>('/api/products/meta'),
      ]);
      setCategories(cRes.categories);
      setMasterUnits(mRes.units);
      setManufacturers(mRes.manufacturers);
      setAttributes(mRes.attributes);
      setConversionPresets(mRes.conversion_presets);
      setCollections(mRes.collections);
    } catch {
      // ignore initial meta error
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const resetForm = useCallback(() => {
    setName('');
    setQuantity('0');
    setTrackInventory(true);
    setAllowNegative(true);
    setSelectedUnit('');
    setCostPrice('');
    setSellPrice('0');
    setCategoryId('');
    setBrand('');
    setSku('');
    setVatSelect(-1);
    setVatCustom('1');
    setMinStock('0');
    setMaxStock('100');
    setProductType('basic');
    setIsSerial(false);
    setShowOnPos(true);
    setTrackBatch(0);
    setIsActive(true);
    setNotes('');
    setExistingBaseUnitId(undefined);
    setExistingBaseBarcode('');
    setAttrRows([
      {
        id: 'attr-0',
        attrName: '',
        isCreatingNew: false,
        newAttrName: '',
        values: [],
        inputValue: '',
      },
    ]);
    setVariantRows([]);
    setShowVariantsTable(true);
    setSelectedPresetId('');
    setUnitTagInput('');
    setUnitRows([]);
    setMaterials([]);
    setMaterialSearchQuery('');
    setWebInfo({ ...DEFAULT_WEB_INFO });
    setSeoTitleTouched(false);
    setSeoUrlTouched(false);
    setTagInput('');
    setError('');
    setNamePopover('');
    setActiveTab('basic');
    setTimeout(() => nameInputRef.current?.focus(), 40);
  }, []);

  const populateFromProduct = useCallback((p: ProductDetail, asCopy: boolean) => {
    const base = p.units.find((u) => u.is_base === 1) ?? p.units[0];
    const resolvedName = asCopy ? `${p.name} (Sao chép)` : p.name;
    setName(resolvedName);
    setQuantity(asCopy ? '0' : String(p.total_stock ?? 0));
    const resolvedType: ProductType =
      p.product_type && PRODUCT_TYPE_OPTIONS.some((o) => o.value === p.product_type)
        ? p.product_type
        : p.units.length > 1
        ? 'multi_unit'
        : 'basic';
    setProductType(resolvedType);
    setTrackInventory(
      resolvedType === 'processed' ? false : (p.track_inventory ?? 1) === 1
    );
    setAllowNegative(
      resolvedType === 'processed' ? false : (p.allow_negative_stock ?? 1) === 1
    );
    setIsSerial((p.is_serial ?? 0) === 1);
    setShowOnPos((p.show_on_pos ?? 1) === 1);
    setTrackBatch(p.track_batch ?? 0);
    setSelectedUnit(base?.unit_name || p.base_unit || '');
    setCostPrice(p.cost_price ? String(p.cost_price) : '');
    setSellPrice(String(base?.sell_price ?? 0));
    setCategoryId(p.category_id ?? '');
    setBrand(p.brand ?? '');
    setSku(asCopy ? '' : p.sku);
    setExistingBaseUnitId(asCopy ? undefined : base?.id);
    setExistingBaseBarcode(asCopy ? '' : base?.barcode ?? '');

    if (p.vat_rate === -1 || p.vat_rate === 0 || p.vat_rate === 5 || p.vat_rate === 10) {
      setVatSelect(p.vat_rate);
      setVatCustom('1');
    } else {
      setVatSelect(-2);
      setVatCustom(String(p.vat_rate));
    }

    setMinStock(String(p.min_stock ?? 0));
    setMaxStock(String(p.max_stock ?? 100));
    setNotes(p.notes ?? '');
    setIsActive(asCopy ? true : (p.is_active ?? 1) === 1);

    if (resolvedType === 'multi_unit' || p.units.length > 1) {
      setUnitRows(
        p.units.map((u) => ({
          id: asCopy ? undefined : u.id,
          unit_name: u.unit_name,
          conversion_rate: String(u.conversion_rate),
          barcode: asCopy ? '' : u.barcode ?? '',
          cost_price: p.cost_price ? String(Math.round(p.cost_price * u.conversion_rate)) : '',
          sell_price: String(u.sell_price),
          stock: asCopy ? '0' : String(p.total_stock ?? 0),
          is_base: u.is_base === 1,
        }))
      );
    }

    if (p.materials && p.materials.length > 0) {
      setMaterials(p.materials);
    }

    let parsedWeb: Partial<ProductWebInfo> = {};
    if (p.web_info_json) {
      try {
        parsedWeb = JSON.parse(p.web_info_json) as Partial<ProductWebInfo>;
      } catch {
        parsedWeb = {};
      }
    }
    const mergedImages = Array.isArray(parsedWeb.images) && parsedWeb.images.length > 0
      ? parsedWeb.images
      : p.image_url
      ? [p.image_url]
      : [];
    setWebInfo({
      ...DEFAULT_WEB_INFO,
      ...parsedWeb,
      images: mergedImages,
      collections: Array.isArray(parsedWeb.collections) ? parsedWeb.collections : [],
      tags: Array.isArray(parsedWeb.tags) ? parsedWeb.tags : [],
      seo_title: parsedWeb.seo_title || resolvedName.slice(0, 70),
      seo_url: parsedWeb.seo_url || toSlug(resolvedName),
    });
    setSeoTitleTouched(Boolean(parsedWeb.seo_title));
    setSeoUrlTouched(Boolean(parsedWeb.seo_url));
  }, []);

  useEffect(() => {
    const targetId = id || copyFromId;
    if (!targetId) {
      setLoading(false);
      setTimeout(() => nameInputRef.current?.focus(), 40);
      return;
    }
    setLoading(true);
    apiFetch<{ product: ProductDetail }>(`/api/products/${targetId}`)
      .then((res) => populateFromProduct(res.product, Boolean(!id && copyFromId)))
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Không thể tải thông tin hàng hóa.')
      )
      .finally(() => setLoading(false));
  }, [copyFromId, id, populateFromProduct]);

  // Live sync SEO Title & URL from product name (matching Suno)
  useEffect(() => {
    setWebInfo((prev) => {
      const nextTitle = seoTitleTouched ? prev.seo_title : name.slice(0, 70);
      const nextUrl = seoUrlTouched ? prev.seo_url : toSlug(name);
      if (nextTitle === prev.seo_title && nextUrl === prev.seo_url) return prev;
      return { ...prev, seo_title: nextTitle, seo_url: nextUrl };
    });
  }, [name, seoTitleTouched, seoUrlTouched]);

  // Rebuild variant rows when attributes or product name change (create mode)
  useEffect(() => {
    if (productType !== 'variant' || isEditing) return;
    const validGroups = attrRows.filter((r) => r.values.length > 0);
    if (validGroups.length === 0) {
      setVariantRows([]);
      return;
    }
    const combos = cartesianProduct(
      validGroups.map((g) => g.values.map((v) => ({ attr: g.attrName || 'Thuộc tính', val: v })))
    );
    setVariantRows((prev) => {
      const prevMap = new Map(prev.map((row) => [row.key, row]));
      return combos.map((combo) => {
        const key = combo.map((c) => `${c.attr}:${c.val}`).join('|');
        const valueLabel = combo.map((c) => c.val).join(' ');
        const generatedName = `${name.trim()} ${valueLabel}`.trim();
        const existing = prevMap.get(key);
        const attributesObj: Record<string, string> = {};
        for (const c of combo) attributesObj[c.attr] = c.val;
        if (existing) {
          return { ...existing, valueLabel, name: generatedName, attributes: attributesObj };
        }
        return {
          key,
          selected: true,
          valueLabel,
          name: generatedName,
          sku: '',
          cost_price: costPrice,
          sell_price: sellPrice || '0',
          stock: trackInventory && !isSerial ? quantity || '0' : '0',
          attributes: attributesObj,
        };
      });
    });
  }, [attrRows, costPrice, isEditing, isSerial, name, productType, quantity, sellPrice, trackInventory]);

  // Close material dropdown on outside click
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (
        materialSearchBoxRef.current &&
        !materialSearchBoxRef.current.contains(e.target as Node)
      ) {
        setMaterialDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced material search
  useEffect(() => {
    if (!materialDropdownOpen) return;
    const timer = setTimeout(() => {
      setMaterialSearching(true);
      const params = new URLSearchParams();
      if (materialSearchQuery.trim()) params.set('q', materialSearchQuery.trim());
      if (id) params.set('exclude_id', id);
      apiFetch<{ materials: MaterialSearchResult[] }>(
        `/api/products/materials/search?${params.toString()}`
      )
        .then((res) => setMaterialSearchResults(res.materials))
        .catch(() => setMaterialSearchResults([]))
        .finally(() => setMaterialSearching(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [id, materialDropdownOpen, materialSearchQuery]);

  function flashToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 2800);
  }

  // Suno checkbox rule: "Theo dõi tồn kho?"
  function handleToggleTrackInventory(checked: boolean) {
    if (productType === 'multi_unit' || productType === 'manufactured' || isSerial) return;
    if (!checked) {
      setTrackInventory(false);
      setQuantity('');
      setAllowNegative(false);
      setIsSerial(false);
    } else {
      setTrackInventory(true);
      setQuantity('0');
    }
  }

  // Suno checkbox rule: "Quản lý tồn kho theo serial ?"
  function handleToggleSerial(checked: boolean) {
    if (checked) {
      setIsSerial(true);
      setTrackInventory(true);
      setQuantity('0');
      setAllowNegative(false);
    } else {
      setIsSerial(false);
    }
  }

  // Suno product type switching rules
  function handleProductTypeChange(next: ProductType) {
    setProductType(next);
    if (next === 'processed') {
      setTrackInventory(false);
      setQuantity('');
      setAllowNegative(false);
      setIsSerial(false);
    } else if (next === 'manufactured') {
      setTrackInventory(true);
      setQuantity((prev) => (prev === '' ? '0' : prev));
      setAllowNegative(true);
      setIsSerial(false);
    } else if (next === 'multi_unit') {
      setTrackInventory(true);
      setQuantity((prev) => (prev === '' ? '0' : prev));
      setIsSerial(false);
      if (unitRows.length === 0) {
        const defaultBase = selectedUnit.trim() || 'Cái';
        setUnitRows([
          {
            id: existingBaseUnitId,
            unit_name: defaultBase,
            conversion_rate: '1',
            barcode: existingBaseBarcode,
            cost_price: costPrice,
            sell_price: sellPrice || '0',
            stock: quantity || '0',
            is_base: true,
          },
        ]);
      }
    } else if (next === 'basic' || next === 'variant') {
      if (!trackInventory) {
        setTrackInventory(true);
        setQuantity('0');
      }
    }
  }

  // Sync parent quantity/cost/sell to multi-unit rows
  function syncUnitsFromParent(nextQty?: string, nextCost?: string, nextSell?: string) {
    if (productType !== 'multi_unit') return;
    setUnitRows((prev) =>
      prev.map((row) => {
        const rate = parseNumeric(row.conversion_rate);
        return {
          ...row,
          ...(nextQty !== undefined ? { stock: nextQty } : {}),
          ...(nextCost !== undefined && nextCost !== '' && rate > 0
            ? { cost_price: String(Math.round(parseNumeric(nextCost) * rate)) }
            : {}),
          ...(nextSell !== undefined && rate > 0
            ? { sell_price: String(Math.round(parseNumeric(nextSell) * rate)) }
            : {}),
        };
      })
    );
  }

  // Apply unit conversion preset
  function handleApplyPreset(presetId: string) {
    setSelectedPresetId(presetId);
    const preset = conversionPresets.find((p) => p.id === presetId);
    if (!preset) return;
    try {
      const items = JSON.parse(preset.items_json) as UnitConversionPresetItem[];
      const parentCost = parseNumeric(costPrice);
      const parentSell = parseNumeric(sellPrice);
      setUnitRows(
        items.map((it) => {
          const rate = it.is_base ? 1 : Number(it.conversion_rate) || 1;
          return {
            unit_name: it.unit_name,
            conversion_rate: String(rate),
            barcode: '',
            cost_price: parentCost > 0 ? String(Math.round(parentCost * rate)) : '',
            sell_price: String(Math.round(parentSell * rate)),
            stock: quantity || '0',
            is_base: Boolean(it.is_base),
          };
        })
      );
    } catch {
      // ignore invalid preset JSON
    }
  }

  function handleAddUnitTag(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const val = unitTagInput.trim().slice(0, 20);
    if (!val) return;
    if (unitRows.some((r) => r.unit_name.toLowerCase() === val.toLowerCase())) {
      setUnitTagInput('');
      return;
    }
    setUnitRows((prev) => [
      ...prev,
      {
        unit_name: val,
        conversion_rate: prev.length === 0 ? '1' : '',
        barcode: '',
        cost_price: '',
        sell_price: '',
        stock: quantity || '0',
        is_base: prev.length === 0,
      },
    ]);
    setUnitTagInput('');
  }

  function handleRemoveUnitRow(idx: number) {
    setUnitRows((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0 && !next.some((r) => r.is_base)) {
        next[0] = { ...next[0], is_base: true, conversion_rate: '1' };
      }
      return next;
    });
  }

  // Inline create Category
  async function handleInlineCreateCategory() {
    const trimmed = inlineCategoryName.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch<{ category: Category }>('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmed,
          parent_id: inlineCategoryParent || null,
        }),
      });
      await loadMeta();
      setCategoryId(res.category.id);
      setCreatingCategoryInline(false);
      setInlineCategoryName('');
      setInlineCategoryParent('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo nhóm hàng.');
    }
  }

  // Inline create Manufacturer
  async function handleInlineCreateMfr() {
    const trimmed = inlineMfrName.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch<{ manufacturer: Manufacturer }>(
        '/api/products/meta/manufacturers',
        {
          method: 'POST',
          body: JSON.stringify({ name: trimmed }),
        }
      );
      await loadMeta();
      setBrand(res.manufacturer.name);
      setCreatingMfrInline(false);
      setInlineMfrName('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo nhà sản xuất.');
    }
  }

  // Inline create Attribute
  async function handleInlineCreateAttr(rowId: string, attrNameRaw: string) {
    const trimmed = attrNameRaw.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch<{ attribute: ProductAttribute }>('/api/products/meta/attributes', {
        method: 'POST',
        body: JSON.stringify({ name: trimmed }),
      });
      await loadMeta();
      setAttrRows((prev) =>
        prev.map((r) =>
          r.id === rowId
            ? { ...r, attrName: res.attribute.name, isCreatingNew: false, newAttrName: '' }
            : r
        )
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo thuộc tính.');
    }
  }

  // Inline create Collection
  async function handleInlineCreateCollection() {
    const trimmed = inlineCollectionName.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch<{ collection: ProductCollection }>(
        '/api/products/meta/collections',
        {
          method: 'POST',
          body: JSON.stringify({ name: trimmed }),
        }
      );
      await loadMeta();
      setWebInfo((prev) => ({
        ...prev,
        collections: prev.collections.includes(res.collection.name)
          ? prev.collections
          : [...prev.collections, res.collection.name],
      }));
      setCreatingCollectionInline(false);
      setInlineCollectionName('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không thể tạo bộ sưu tập.');
    }
  }

  // Material BOM helpers
  function toggleMaterialFromSearch(mat: MaterialSearchResult) {
    setMaterials((prev) => {
      const exists = prev.some((m) => m.material_product_id === mat.id);
      if (exists) {
        return prev.filter((m) => m.material_product_id !== mat.id);
      }
      return [
        ...prev,
        {
          material_product_id: mat.id,
          material_name: mat.name,
          material_sku: mat.sku,
          quantity: 1,
          unit_name: mat.base_unit || '',
          unit_cost: mat.cost_price || 0,
        },
      ];
    });
  }

  function handleQuickMaterialCreated(mat: QuickCreatedMaterial) {
    setMaterials((prev) => [
      ...prev,
      {
        material_product_id: mat.id,
        material_name: mat.name,
        material_sku: mat.sku,
        quantity: 1,
        unit_name: mat.base_unit || '',
        unit_cost: mat.cost_price || 0,
      },
    ]);
  }

  const estimatedMaterialCost = useMemo(() => {
    return materials.reduce((sum, m) => sum + (Number(m.quantity) || 0) * (m.unit_cost || 0), 0);
  }, [materials]);

  // Image upload handlers
  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const totalSize = files.reduce((s, f) => s + f.size, 0);
    if (totalSize > 10 * 1024 * 1024) {
      setError('Tổng dung lượng ảnh tải lên tối đa 10MB.');
      return;
    }

    try {
      const urls = await Promise.all(files.map((f) => compressImageToDataUrl(f)));
      setWebInfo((prev) => ({ ...prev, images: [...prev.images, ...urls] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý hình ảnh.');
    }
  }

  function handleDropzoneDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDropzoneDrag(false);
    void handleFilesSelected(e.dataTransfer.files);
  }

  function handleTagKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const val = tagInput.trim().slice(0, 20);
    if (!val) return;
    setWebInfo((prev) => ({
      ...prev,
      tags: prev.tags.includes(val) ? prev.tags : [...prev.tags, val],
    }));
    setTagInput('');
  }

  // Resolved VAT numeric value
  const resolvedVatRate = useMemo(() => {
    if (vatSelect === -2) {
      const custom = parseNumeric(vatCustom);
      return Math.min(100, Math.max(0, custom));
    }
    return vatSelect;
  }, [vatCustom, vatSelect]);

  // Save handler
  async function saveProduct(continueAfter: boolean) {
    setError('');
    setNamePopover('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNamePopover('Bạn chưa nhập tên hàng hóa.');
      setActiveTab('basic');
      nameInputRef.current?.focus();
      return;
    }

    const numericCost = Math.round(parseNumeric(costPrice));
    const numericSell = Math.round(parseNumeric(sellPrice));
    const numericQty = trackInventory && !isSerial && productType !== 'processed' ? parseNumeric(quantity) : 0;
    const webJson = JSON.stringify(webInfo);
    const firstImage = webInfo.images[0] ?? '';

    const commonPayload = {
      name: trimmedName,
      category_id: categoryId || null,
      brand: brand.trim(),
      cost_price: numericCost,
      vat_rate: resolvedVatRate,
      min_stock: parseNumeric(minStock),
      max_stock: parseNumeric(maxStock),
      allow_negative_stock: allowNegative ? 1 : 0,
      show_on_pos: showOnPos ? 1 : 0,
      image_url: firstImage,
      track_batch: trackBatch,
      is_active: isActive ? 1 : 0,
      notes: notes.trim(),
      product_type: productType,
      track_inventory: trackInventory ? 1 : 0,
      is_serial: isSerial ? 1 : 0,
      web_info_json: webJson,
    };

    setSaving(true);
    try {
      if (!isEditing && productType === 'variant') {
        const selectedVariants = variantRows.filter((v) => v.selected);
        if (selectedVariants.length === 0) {
          setError('Vui lòng thêm ít nhất 1 giá trị thuộc tính và chọn biến thể cần tạo.');
          setSaving(false);
          return;
        }
        const payload = {
          ...commonPayload,
          sku: '',
          units: [
            {
              unit_name: selectedUnit.trim() || 'Cái',
              conversion_rate: 1,
              barcode: null,
              sell_price: numericSell,
              is_base: 1,
            },
          ],
          variants: selectedVariants.map((v) => ({
            name: v.name.trim(),
            sku: v.sku.trim(),
            cost_price: Math.round(parseNumeric(v.cost_price)),
            sell_price: Math.round(parseNumeric(v.sell_price)),
            initial_stock: trackInventory && !isSerial ? parseNumeric(v.stock) : 0,
            attributes_json: JSON.stringify(v.attributes),
          })),
        };
        await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(payload) });
        if (continueAfter) {
          flashToast(`Đã thêm ${selectedVariants.length} hàng hóa biến thể.`);
          resetForm();
        } else {
          navigate('/products');
        }
        return;
      }

      if (productType === 'multi_unit') {
        if (unitRows.length === 0) {
          setError('Vui lòng chọn bộ đơn vị quy đổi hoặc nhập ít nhất 1 đơn vị tính.');
          setSaving(false);
          return;
        }
        const hasBase = unitRows.some((r) => r.is_base);
        if (!hasBase) {
          setError('Vui lòng chọn 1 "Đơn vị nhỏ nhất".');
          setSaving(false);
          return;
        }
      }

      const payloadUnits =
        productType === 'multi_unit'
          ? unitRows.map((u) => ({
              id: u.id,
              unit_name: u.unit_name.trim() || 'Cái',
              conversion_rate: u.is_base ? 1 : parseNumeric(u.conversion_rate),
              barcode: u.barcode.trim() || null,
              sell_price: Math.round(parseNumeric(u.sell_price)),
              is_base: u.is_base ? 1 : 0,
            }))
          : [
              {
                id: existingBaseUnitId,
                unit_name: selectedUnit.trim() || 'Cái',
                conversion_rate: 1,
                barcode: sku.trim() || existingBaseBarcode.trim() || null,
                sell_price: numericSell,
                is_base: 1,
              },
            ];

      const payload = {
        ...commonPayload,
        sku: sku.trim(),
        ...(isEditing ? {} : { initial_stock: numericQty }),
        units: payloadUnits,
        materials:
          productType === 'processed' || productType === 'manufactured'
            ? materials.map((m) => ({
                material_product_id: m.material_product_id,
                quantity: Number(m.quantity) || 1,
                unit_name: m.unit_name || '',
              }))
            : [],
      };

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

  const showWarehouseSection = trackInventory && productType !== 'processed';
  const showSerialCheckbox =
    trackInventory && (productType === 'basic' || productType === 'variant');
  const skuDisabled =
    !isEditing && (productType === 'variant' || productType === 'multi_unit');
  const skuHasVietnamese = hasVietnameseOrNonAscii(sku);
  const firstImagePreview = webInfo.images[0] || '';
  const unitNameOptions = masterUnits.map((u) => u.name);

  return (
    <form onSubmit={handleFormSubmit} className="w-full space-y-4 pb-8">
      {/* Top Suno Tabs + Action Buttons */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#c5d0dc]">
        <div className="flex items-end gap-0.5 -mb-px pl-2">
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

        <div className="flex flex-wrap items-center gap-1.5 pb-1.5 pr-1">
          <button
            type="submit"
            disabled={saving}
            title="Lưu"
            className="suno-btn suno-btn-primary"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Đang lưu...' : 'Lưu'}
          </button>
          <button
            type="button"
            disabled={saving}
            title="Lưu và tiếp tục"
            onClick={() => void saveProduct(true)}
            className="suno-btn suno-btn-primary"
          >
            <Save className="w-4 h-4" />
            Lưu và tiếp tục
          </button>
          <button
            type="button"
            title="Trở về"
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
        <div className="space-y-8 pt-2 w-full">
          {/* Section 1: Thông tin cơ bản (25% / 75% fluid grid, NO <hr>) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2.5">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Thông tin cơ bản</h4>
              <p className="text-[12.5px] italic text-[#555] leading-relaxed">
                (Ghi chú: Tên hàng hóa là duy nhất và không được trùng nhau)
              </p>
              {firstImagePreview && (
                <div className="mt-3 p-1 bg-white border border-[#ccc] shadow-xs inline-block">
                  <img
                    src={firstImagePreview}
                    alt="Ảnh đại diện hàng hóa"
                    className="w-36 h-36 object-contain"
                  />
                </div>
              )}
            </div>

            <div className="lg:col-span-9 space-y-4">
              {/* Row 1: Tên hàng hóa (*) */}
              <div className="relative">
                <label className="block font-bold text-[#393939] mb-1">
                  Tên hàng hóa (*)
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  maxLength={200}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (namePopover) setNamePopover('');
                  }}
                  placeholder="Nhập tên hàng hóa"
                  className="suno-input w-full"
                />
                {namePopover && (
                  <div className="mt-1 inline-block px-2.5 py-1 bg-[#f2dede] border border-[#ebccd1] text-[#a94442] text-[12px] rounded-[2px]">
                    {namePopover}
                  </div>
                )}
              </div>

              {/* Row 2: Số lượng | Đơn vị (hidden when multi_unit) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">
                    Số lượng
                  </label>
                  <FormattedNumberInput
                    allowDecimal
                    disabled={
                      isEditing ||
                      !trackInventory ||
                      isSerial ||
                      productType === 'processed'
                    }
                    value={quantity}
                    onChange={(next) => {
                      setQuantity(next);
                      syncUnitsFromParent(next, undefined, undefined);
                    }}
                    className="suno-input w-full text-right disabled:bg-[#f5f5f5] disabled:text-[#777]"
                  />
                  <div className="mt-2.5 space-y-1.5">
                    <label
                      className={`flex items-center gap-2 text-[13px] ${
                        productType === 'multi_unit' ||
                        productType === 'manufactured' ||
                        productType === 'processed' ||
                        isSerial
                          ? 'text-[#999] cursor-not-allowed'
                          : 'text-[#393939] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={trackInventory}
                        disabled={
                          productType === 'multi_unit' ||
                          productType === 'manufactured' ||
                          productType === 'processed' ||
                          isSerial
                        }
                        onChange={(e) => handleToggleTrackInventory(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      Theo dõi tồn kho?
                    </label>
                    <label
                      className={`flex items-center gap-2 text-[13px] ${
                        !trackInventory || isSerial || productType === 'processed'
                          ? 'text-[#999] cursor-not-allowed'
                          : 'text-[#393939] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={allowNegative}
                        disabled={!trackInventory || isSerial || productType === 'processed'}
                        onChange={(e) => setAllowNegative(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      Cho phép bán âm?
                    </label>
                  </div>
                </div>

                {productType !== 'multi_unit' && (
                  <div>
                    <label className="block font-bold text-[#393939] mb-1">Đơn vị</label>
                    <div className="flex items-center gap-1">
                      <select
                        value={selectedUnit}
                        onChange={(e) => setSelectedUnit(e.target.value)}
                        className="suno-select flex-1"
                      >
                        <option value="">Chưa có đơn vị tính</option>
                        {unitNameOptions.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setShowUnitModal(true)}
                        title="Quản lý đơn vị tính"
                        className="suno-btn suno-btn-primary px-2.5"
                      >
                        ...
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 3: Giá vốn | Giá bán */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Giá vốn</label>
                  <FormattedNumberInput
                    value={costPrice}
                    onChange={setCostPrice}
                    onBlur={() => syncUnitsFromParent(undefined, costPrice, undefined)}
                    placeholder="Nhập giá vốn"
                    className="suno-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Giá bán</label>
                  <FormattedNumberInput
                    value={sellPrice}
                    onChange={setSellPrice}
                    onBlur={() => syncUnitsFromParent(undefined, undefined, sellPrice)}
                    placeholder="Nhập giá bán"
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
                      value={creatingCategoryInline ? '__new__' : categoryId}
                      onChange={(e) => {
                        if (e.target.value === '__new__') {
                          setCreatingCategoryInline(true);
                        } else {
                          setCreatingCategoryInline(false);
                          setCategoryId(e.target.value);
                        }
                      }}
                      className="suno-select flex-1"
                    >
                      <option value="">Chưa có nhóm hàng</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      <option value="__new__">Tạo mới nhóm hàng</option>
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
                  {creatingCategoryInline && (
                    <div className="mt-2 p-2.5 bg-[#f7f7f7] border border-[#ddd] rounded-[2px] flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={inlineCategoryName}
                        onChange={(e) => setInlineCategoryName(e.target.value)}
                        placeholder="Nhập tên nhóm hàng"
                        className="suno-input suno-input-sm flex-1 min-w-[140px]"
                      />
                      <select
                        value={inlineCategoryParent}
                        onChange={(e) => setInlineCategoryParent(e.target.value)}
                        className="suno-select suno-select-sm w-36"
                      >
                        <option value="">---Nhóm hàng cha---</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleInlineCreateCategory()}
                        className="suno-btn suno-btn-sm suno-btn-primary"
                        title="Lưu nhóm hàng"
                      >
                        <Save className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingCategoryInline(false)}
                        className="suno-btn suno-btn-sm suno-btn-default"
                        title="Hủy"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[#393939] mb-1">Nhà sản xuất</label>
                  <div className="flex items-center gap-1">
                    <select
                      value={creatingMfrInline ? '__new__' : brand}
                      onChange={(e) => {
                        if (e.target.value === '__new__') {
                          setCreatingMfrInline(true);
                        } else {
                          setCreatingMfrInline(false);
                          setBrand(e.target.value);
                        }
                      }}
                      className="suno-select flex-1"
                    >
                      <option value="">Chưa có nhà sản xuất</option>
                      {manufacturers.map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                      <option value="__new__">Tạo mới nhà sản xuất</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowManufacturerModal(true)}
                      title="Quản lý nhà sản xuất"
                      className="suno-btn suno-btn-primary px-2.5"
                    >
                      ...
                    </button>
                  </div>
                  {creatingMfrInline && (
                    <div className="mt-2 p-2.5 bg-[#f7f7f7] border border-[#ddd] rounded-[2px] flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={inlineMfrName}
                        onChange={(e) => setInlineMfrName(e.target.value)}
                        placeholder="Nhập tên nhà sản xuất"
                        className="suno-input suno-input-sm flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => void handleInlineCreateMfr()}
                        className="suno-btn suno-btn-sm suno-btn-primary"
                        title="Lưu nhà sản xuất"
                      >
                        <Save className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingMfrInline(false)}
                        className="suno-btn suno-btn-sm suno-btn-default"
                        title="Hủy"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 5: Mã hàng hóa | Thuế VAT */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">
                    Mã hàng hóa{' '}
                    <span className="font-normal italic text-[#666]">(Tối đa 32 ký tự.)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    disabled={skuDisabled}
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="Hệ thống tự tạo mã nếu để trống"
                    className="suno-input w-full disabled:bg-[#f5f5f5] disabled:text-[#777]"
                  />
                  {skuHasVietnamese && (
                    <div className="mt-1 flex items-center gap-1 text-[12px] text-[#e59729]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Mã hàng hóa có kí tự tiếng Việt sẽ <strong>KHÔNG</strong> dùng được máy quét
                        mã vạch
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-[#393939] mb-1">Thuế VAT</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={vatSelect}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setVatSelect(v);
                        if (v === -2 && !vatCustom) setVatCustom('1');
                      }}
                      className="suno-select flex-1"
                    >
                      {SUNO_VAT_PRESETS.map((v) => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    {vatSelect === -2 && (
                      <div className="flex items-center gap-1 shrink-0">
                        <FormattedNumberInput
                          allowDecimal
                          value={vatCustom}
                          onChange={setVatCustom}
                          placeholder="Nhập VAT khác"
                          className="suno-input w-[110px]"
                        />
                        <span className="text-[13px] font-semibold text-[#555]">%</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Chính sách kho (NO <hr> divider, matches Suno) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2">
              {showWarehouseSection && (
                <>
                  <h4 className="text-[17px] font-normal text-[#393939] m-0">Chính sách kho</h4>
                  <p className="text-[12.5px] text-[#555] leading-relaxed">
                    Thiết lập phương thức quản lý kho đối với hàng hóa này.
                  </p>
                </>
              )}
            </div>

            <div className="lg:col-span-9 space-y-4">
              {showWarehouseSection && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-bold text-[#393939] mb-1">
                      Tồn kho tối thiểu
                    </label>
                    <FormattedNumberInput
                      allowDecimal
                      value={minStock}
                      onChange={setMinStock}
                      placeholder="Tồn kho tối thiểu"
                      className="suno-input w-full text-right"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[#393939] mb-1">Tồn kho tối đa</label>
                    <FormattedNumberInput
                      allowDecimal
                      value={maxStock}
                      onChange={setMaxStock}
                      placeholder="Tồn kho tối đa"
                      className="suno-input w-full text-right"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Loại hàng hóa</label>
                  <select
                    value={productType}
                    onChange={(e) => handleProductTypeChange(e.target.value as ProductType)}
                    className="suno-select w-full"
                  >
                    {PRODUCT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 pb-1">
                  {showSerialCheckbox && (
                    <label className="flex items-center gap-2 text-[13px] text-[#2b7dbc] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSerial}
                        onChange={(e) => handleToggleSerial(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      <span>Quản lý tồn kho theo serial ?</span>
                      <SunoHelpIcon
                        title="Quản lý serial"
                        text="Khi khai báo hàng hóa, nếu bạn chọn quản lý hàng hóa theo serial thì bạn vui lòng vào nhập kho để nhập số lượng hàng hóa."
                      />
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-[13px] text-[#2b7dbc] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOnPos}
                      onChange={(e) => setShowOnPos(e.target.checked)}
                      className="w-4 h-4 accent-[#0b87c9]"
                    />
                    <span>Hiển thị ra POS ?</span>
                    <SunoHelpIcon
                      title="Hiển thị ra POS"
                      text="Hiển thị hàng hóa trong danh sách ở POS. Lưu ý: Hàng hóa không hiển thị ở danh sách vẫn có thể tìm kiếm hoặc quét mã barcode."
                    />
                  </label>
                </div>
              </div>

              {/* ===== (b) Hàng hóa có thuộc tính (create mode) ===== */}
              {productType === 'variant' && !isEditing && (
                <div className="space-y-3 pt-2">
                  <div className="suno-table-wrap">
                    <table className="suno-table">
                      <thead>
                        <tr>
                          <th className="w-[24%]">Thuộc tính</th>
                          <th>Giá trị</th>
                          <th className="w-10 text-center" />
                        </tr>
                      </thead>
                      <tbody>
                        {attrRows.map((row) => (
                          <tr key={row.id}>
                            <td className="align-top">
                              <select
                                value={row.isCreatingNew ? '__new__' : row.attrName}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setAttrRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? v === '__new__'
                                          ? { ...r, isCreatingNew: true }
                                          : { ...r, attrName: v, isCreatingNew: false }
                                        : r
                                    )
                                  );
                                }}
                                className="suno-select w-full"
                              >
                                <option value="">--Chọn thuộc tính--</option>
                                {attributes.map((a) => (
                                  <option key={a.id} value={a.name}>
                                    {a.name}
                                  </option>
                                ))}
                                <option value="__new__">Tạo mới thuộc tính</option>
                              </select>
                              {row.isCreatingNew && (
                                <div className="mt-1.5 flex items-center gap-1">
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={row.newAttrName}
                                    onChange={(e) =>
                                      setAttrRows((prev) =>
                                        prev.map((r) =>
                                          r.id === row.id
                                            ? { ...r, newAttrName: e.target.value }
                                            : r
                                        )
                                      )
                                    }
                                    placeholder="Nhập tên thuộc tính"
                                    className="suno-input suno-input-sm flex-1"
                                  />
                                  <button
                                    type="button"
                                    disabled={!row.newAttrName.trim()}
                                    title="Thêm thuộc tính"
                                    onClick={() =>
                                      void handleInlineCreateAttr(row.id, row.newAttrName)
                                    }
                                    className="suno-btn suno-btn-sm suno-btn-primary px-2"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="align-top">
                              <div className="flex flex-wrap items-center gap-1.5 min-h-[34px] px-2 py-1 border border-[#d5d5d5] rounded-[3px] bg-white">
                                {row.values.map((val) => (
                                  <span key={val} className="suno-tag-chip">
                                    {val}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAttrRows((prev) =>
                                          prev.map((r) =>
                                            r.id === row.id
                                              ? {
                                                  ...r,
                                                  values: r.values.filter((v) => v !== val),
                                                }
                                              : r
                                          )
                                        )
                                      }
                                    >
                                      ×
                                    </button>
                                  </span>
                                ))}
                                <input
                                  type="text"
                                  maxLength={20}
                                  value={row.inputValue}
                                  onChange={(e) =>
                                    setAttrRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, inputValue: e.target.value }
                                          : r
                                      )
                                    )
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    const val = row.inputValue.trim();
                                    if (!val) return;
                                    setAttrRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? {
                                              ...r,
                                              values: r.values.includes(val)
                                                ? r.values
                                                : [...r.values, val],
                                              inputValue: '',
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  placeholder="Nhập giá trị và enter"
                                  className="flex-1 min-w-[140px] border-0 outline-none text-[13px] py-0.5 bg-transparent"
                                />
                              </div>
                            </td>
                            <td className="text-center align-top pt-2.5">
                              {attrRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAttrRows((prev) => prev.filter((r) => r.id !== row.id))
                                  }
                                  className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                                  title="Xóa thuộc tính"
                                >
                                  <Trash2 className="w-4 h-4 inline" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {attributes.length > 1 && attrRows.length < attributes.length && (
                        <tfoot>
                          <tr>
                            <td colSpan={3} className="px-3 py-2 bg-[#f9f9f9]">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAttrRows((prev) => [
                                      ...prev,
                                      {
                                        id: `attr-${Date.now()}`,
                                        attrName: '',
                                        isCreatingNew: false,
                                        newAttrName: '',
                                        values: [],
                                        inputValue: '',
                                      },
                                    ])
                                  }
                                  className="suno-btn suno-btn-sm suno-btn-primary"
                                >
                                  <Plus className="w-3.5 h-3.5" /> Thêm thuộc tính
                                </button>
                                <span className="text-[12px] italic text-[#777]">
                                  (VD: Màu sắc, kích thước,…)
                                </span>
                              </div>
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Summary & Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showVariantsTable}
                        onChange={(e) => setShowVariantsTable(e.target.checked)}
                        className="w-4 h-4 accent-[#0b87c9]"
                      />
                      <span>
                        Có <strong className="text-[#d15b47]">{variantRows.length}</strong> Hàng
                        hóa cùng loại
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAttributeModal(true)}
                      className="suno-btn suno-btn-primary"
                    >
                      <List className="w-4 h-4" /> Quản lý thuộc tính
                    </button>
                  </div>

                  {/* Generated Variants Table */}
                  {variantRows.length > 0 && showVariantsTable && (
                    <div className="suno-table-wrap">
                      <table className="suno-table">
                        <thead>
                          <tr>
                            <th className="w-[5%] text-center" />
                            <th className="w-[35%]">Tên</th>
                            <th className="w-[15%]">Mã</th>
                            <th className="w-[15%]">Giá vốn</th>
                            <th className="w-[15%]">Giá bán</th>
                            {trackInventory && <th className="w-[10%] text-center">Tồn kho</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {variantRows.map((v, idx) => (
                            <tr key={v.key}>
                              <td className="text-center">
                                <input
                                  type="checkbox"
                                  checked={v.selected}
                                  onChange={(e) =>
                                    setVariantRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, selected: e.target.checked } : row
                                      )
                                    )
                                  }
                                  className="w-4 h-4 accent-[#0b87c9]"
                                />
                              </td>
                              <td className="font-medium text-[#393939]">{v.name}</td>
                              <td>
                                <input
                                  type="text"
                                  maxLength={32}
                                  value={v.sku}
                                  onChange={(e) =>
                                    setVariantRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, sku: e.target.value } : row
                                      )
                                    )
                                  }
                                  placeholder="Hệ thống tự tạo mã nếu để trống"
                                  className="suno-input suno-input-sm w-full"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  value={v.cost_price}
                                  onChange={(val) =>
                                    setVariantRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, cost_price: val } : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập giá vốn"
                                  className="suno-input suno-input-sm w-full text-right"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  value={v.sell_price}
                                  onChange={(val) =>
                                    setVariantRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, sell_price: val } : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập giá bán"
                                  className="suno-input suno-input-sm w-full text-right"
                                />
                              </td>
                              {trackInventory && (
                                <td>
                                  <FormattedNumberInput
                                    allowDecimal
                                    disabled={isSerial}
                                    value={v.stock}
                                    onChange={(val) =>
                                      setVariantRows((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, stock: val } : row
                                        )
                                      )
                                    }
                                    placeholder="SL tồn kho"
                                    className="suno-input suno-input-sm w-full text-center disabled:bg-[#f5f5f5]"
                                  />
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ===== (c) Hàng hóa có đơn vị tính và quy đổi ===== */}
              {productType === 'multi_unit' && (
                <div className="space-y-3 pt-2">
                  <div className="suno-table-wrap">
                    <table className="suno-table">
                      <thead>
                        <tr>
                          <th className="w-[28%]">Đơn vị quy đổi</th>
                          <th>Giá trị</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="align-top">
                            <div className="flex items-center gap-1">
                              <select
                                value={selectedPresetId}
                                onChange={(e) => handleApplyPreset(e.target.value)}
                                className="suno-select flex-1"
                              >
                                <option value="">--Chọn đơn vị quy đổi--</option>
                                {conversionPresets.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => setShowPresetModal(true)}
                                title="Quản lý đơn vị quy đổi"
                                className="suno-btn suno-btn-primary px-2.5"
                              >
                                ...
                              </button>
                            </div>
                          </td>
                          <td className="align-top">
                            <div className="flex flex-wrap items-center gap-1.5 min-h-[34px] px-2 py-1 border border-[#d5d5d5] rounded-[3px] bg-white">
                              {unitRows.map((u, idx) => (
                                <span key={`${u.unit_name}-${idx}`} className="suno-tag-chip">
                                  {u.unit_name}
                                  <button type="button" onClick={() => handleRemoveUnitRow(idx)}>
                                    ×
                                  </button>
                                </span>
                              ))}
                              <input
                                type="text"
                                maxLength={20}
                                value={unitTagInput}
                                onChange={(e) => setUnitTagInput(e.target.value)}
                                onKeyDown={handleAddUnitTag}
                                placeholder="Nhập đơn vị và enter"
                                className="flex-1 min-w-[140px] border-0 outline-none text-[13px] py-0.5 bg-transparent"
                              />
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {unitRows.length > 0 && (
                    <div className="suno-table-wrap">
                      <table className="suno-table">
                        <thead>
                          <tr>
                            <th className="w-[30%]">Tên</th>
                            <th className="w-[15%]">Mã</th>
                            <th className="w-[14%]">Giá vốn</th>
                            <th className="w-[14%]">Giá bán</th>
                            <th className="w-[10%] text-center">Tồn kho</th>
                            <th className="w-[7%] text-center whitespace-normal leading-tight">
                              Đơn vị nhỏ nhất
                            </th>
                            <th className="w-[10%] text-center whitespace-normal leading-tight">
                              Quy đổi ra đơn vị
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {unitRows.map((u, idx) => (
                            <tr key={`${u.unit_name}-${idx}`}>
                              <td className="font-medium text-[#393939]">
                                {`${name.trim()} ${u.unit_name}`.trim()}
                              </td>
                              <td>
                                <input
                                  type="text"
                                  maxLength={32}
                                  value={u.barcode}
                                  onChange={(e) =>
                                    setUnitRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, barcode: e.target.value } : row
                                      )
                                    )
                                  }
                                  placeholder="Hệ thống tự tạo mã"
                                  className="suno-input suno-input-sm w-full"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  value={u.cost_price}
                                  onChange={(val) =>
                                    setUnitRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, cost_price: val } : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập giá vốn"
                                  className="suno-input suno-input-sm w-full text-right"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  value={u.sell_price}
                                  onChange={(val) =>
                                    setUnitRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, sell_price: val } : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập giá bán"
                                  className="suno-input suno-input-sm w-full text-right"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  allowDecimal
                                  disabled={isEditing}
                                  value={u.stock}
                                  onChange={(val) => {
                                    setQuantity(val);
                                    setUnitRows((prev) =>
                                      prev.map((row) => ({ ...row, stock: val }))
                                    );
                                  }}
                                  placeholder="SL tồn kho"
                                  className="suno-input suno-input-sm w-full text-center disabled:bg-[#f5f5f5]"
                                />
                              </td>
                              <td className="text-center">
                                <input
                                  type="checkbox"
                                  checked={u.is_base}
                                  onChange={() =>
                                    setUnitRows((prev) =>
                                      prev.map((row, i) => ({
                                        ...row,
                                        is_base: i === idx,
                                        conversion_rate:
                                          i === idx ? '1' : row.conversion_rate,
                                      }))
                                    )
                                  }
                                  className="w-4 h-4 accent-[#0b87c9] cursor-pointer"
                                />
                              </td>
                              <td>
                                <FormattedNumberInput
                                  allowDecimal
                                  disabled={u.is_base}
                                  value={u.conversion_rate}
                                  onChange={(val) =>
                                    setUnitRows((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, conversion_rate: val } : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập số lượng"
                                  className="suno-input suno-input-sm w-full text-center disabled:bg-[#f5f5f5]"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ===== (d) & (e) Nguyên vật liệu BOM section ===== */}
              {(productType === 'processed' || productType === 'manufactured') && (
                <div className="space-y-2.5 pt-2">
                  <div className="text-[14px] font-bold text-[#393939]">Nguyên vật liệu</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div ref={materialSearchBoxRef} className="relative flex-1 min-w-[260px]">
                      <input
                        type="text"
                        value={materialSearchQuery}
                        onFocus={() => setMaterialDropdownOpen(true)}
                        onChange={(e) => {
                          setMaterialSearchQuery(e.target.value);
                          setMaterialDropdownOpen(true);
                        }}
                        placeholder="Nhập mã barcode hoặc tên nguyên vật liệu"
                        className="suno-input w-full pr-8"
                      />
                      {materialSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setMaterialSearchQuery('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#d15b47] hover:opacity-80 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      {materialDropdownOpen && (
                        <div className="absolute left-0 right-0 top-full mt-0.5 bg-white border border-[#ccc] shadow-lg rounded-[2px] max-h-64 overflow-y-auto z-30">
                          {materialSearching ? (
                            <div className="px-3 py-2.5 text-[12.5px] text-[#777]">
                              Đang tìm kiếm...
                            </div>
                          ) : materialSearchResults.length === 0 ? (
                            <div className="px-3 py-2.5 text-[12.5px] text-[#777]">
                              Không tìm thấy kết quả phù hợp
                            </div>
                          ) : (
                            materialSearchResults.map((mat) => {
                              const checked = materials.some(
                                (m) => m.material_product_id === mat.id
                              );
                              return (
                                <label
                                  key={mat.id}
                                  className="flex items-center gap-2.5 px-3 py-2 hover:bg-[#eef5fb] border-b border-[#f0f0f0] cursor-pointer text-[13px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleMaterialFromSearch(mat)}
                                    className="w-4 h-4 accent-[#0b87c9]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-medium text-[#393939] truncate">
                                      {mat.name}
                                    </div>
                                    <div className="text-[11.5px] text-[#777]">
                                      Mã: {mat.barcode || mat.sku} | Giá:{' '}
                                      {formatMoney(mat.sell_price)}
                                    </div>
                                  </div>
                                </label>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowQuickMaterialModal(true)}
                      className="suno-btn suno-btn-sm suno-btn-primary h-[34px] px-3"
                    >
                      <List className="w-3.5 h-3.5" /> Tạo mới NVL
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowUnitModal(true)}
                      className="suno-btn suno-btn-sm suno-btn-primary h-[34px] px-3"
                    >
                      <List className="w-3.5 h-3.5" /> Quản lý đơn vị tính
                    </button>
                  </div>

                  <div className="suno-table-wrap">
                    <table className="suno-table">
                      <thead>
                        <tr>
                          <th className="w-[50%]">Nguyên vật liệu</th>
                          <th className="w-[25%] text-center">Giá trị định lượng</th>
                          <th className="w-[20%] text-center">Đơn vị tính</th>
                          <th className="w-[5%] text-center">
                            {materials.length > 0 && (
                              <button
                                type="button"
                                title="Xóa tất cả"
                                onClick={() => setMaterials([])}
                                className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4 inline" />
                              </button>
                            )}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {materials.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="text-[#777] py-3">
                              Chưa có nguyên vật liệu nào
                            </td>
                          </tr>
                        ) : (
                          materials.map((m, idx) => (
                            <tr key={m.material_product_id}>
                              <td className="font-medium text-[#393939]">{m.material_name}</td>
                              <td>
                                <FormattedNumberInput
                                  allowDecimal
                                  value={String(m.quantity)}
                                  onChange={(val) =>
                                    setMaterials((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? { ...row, quantity: parseNumeric(val) }
                                          : row
                                      )
                                    )
                                  }
                                  placeholder="Nhập định lượng"
                                  className="suno-input suno-input-sm w-full text-center"
                                />
                              </td>
                              <td className="text-center">
                                {m.unit_name ? (
                                  <span>{m.unit_name}</span>
                                ) : (
                                  <select
                                    value={m.unit_name}
                                    onChange={(e) =>
                                      setMaterials((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, unit_name: e.target.value }
                                            : row
                                        )
                                      )
                                    }
                                    className="suno-select suno-select-sm w-full"
                                  >
                                    <option value="">Chọn đơn vị</option>
                                    {unitNameOptions.map((u) => (
                                      <option key={u} value={u}>
                                        {u}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </td>
                              <td className="text-center">
                                <button
                                  type="button"
                                  title="Xóa nguyên vật liệu"
                                  onClick={() =>
                                    setMaterials((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-[#dd5a43] hover:opacity-75 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4 inline" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {materials.length > 0 && estimatedMaterialCost > 0 && (
                    <div className="flex items-center justify-end gap-2 text-[13px] pt-1">
                      <SunoHelpIcon
                        title="Giá vốn dự trù"
                        text="Giá vốn sẽ được tự động cập nhật dựa trên giá của các NVL."
                      />
                      <span>
                        Giá vốn dự trù dựa trên NVL là{' '}
                        <strong className="text-[16px] text-[#f89406]">
                          {formatMoney(estimatedMaterialCost)}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ===== Tab 2: Thông tin web ===== */
        <div className="space-y-8 pt-2 w-full">
          {/* Section 1: Mô tả chi tiết */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Mô tả chi tiết</h4>
              <p className="text-[12.5px] text-[#555] leading-relaxed">
                Hình ảnh, mô tả hàng hóa và bộ sưu tập.
              </p>
            </div>

            <div className="lg:col-span-9 space-y-4">
              {/* Row 1: 4 Horizontal Checkboxes */}
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webInfo.show_on_web}
                    onChange={(e) =>
                      setWebInfo((prev) => ({ ...prev, show_on_web: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#0b87c9]"
                  />
                  Hiển thị ra website
                </label>
                <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webInfo.is_featured}
                    onChange={(e) =>
                      setWebInfo((prev) => ({ ...prev, is_featured: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#0b87c9]"
                  />
                  Nổi bật
                </label>
                <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webInfo.is_new}
                    onChange={(e) =>
                      setWebInfo((prev) => ({ ...prev, is_new: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#0b87c9]"
                  />
                  Hàng mới
                </label>
                <label className="flex items-center gap-2 text-[13px] text-[#393939] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={webInfo.is_bestseller}
                    onChange={(e) =>
                      setWebInfo((prev) => ({ ...prev, is_bestseller: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#0b87c9]"
                  />
                  Hàng bán chạy
                </label>
              </div>

              {/* Row 2: Image Dropzone Uploader */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    void handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropzoneDrag(true);
                  }}
                  onDragLeave={() => setDropzoneDrag(false)}
                  onDrop={handleDropzoneDrop}
                  onClick={() => {
                    if (webInfo.images.length === 0) fileInputRef.current?.click();
                  }}
                  className={`min-h-[170px] border rounded-[2px] p-4 flex flex-col items-center justify-center transition-colors ${
                    dropzoneDrag
                      ? 'border-[#0b87c9] bg-[#eef5fb]'
                      : 'border-[#e0e0e0] bg-[#fcfcfc]'
                  } ${webInfo.images.length === 0 ? 'cursor-pointer hover:bg-[#f5f9fc]' : ''}`}
                >
                  {webInfo.images.length === 0 ? (
                    <div className="text-center space-y-2">
                      <div className="text-[20px] font-bold text-[#444]">
                        Upload hình ảnh hàng hóa
                      </div>
                      <div className="text-[12.5px] text-[#666]">
                        (Để tải và hiển thị nhanh, mỗi ảnh nên có dung lượng dưới 500KB. Tải tối đa
                        10MB.)
                      </div>
                      <ImageIcon className="w-16 h-16 text-[#6fb3e0] mx-auto pt-1" strokeWidth={1.6} />
                    </div>
                  ) : (
                    <div className="w-full space-y-3">
                      <div className="flex flex-wrap gap-3">
                        {webInfo.images.map((src, idx) => (
                          <div
                            key={idx}
                            className="w-28 border border-[#d5d5d5] rounded-[2px] bg-white p-1.5 flex flex-col gap-1.5"
                          >
                            <img
                              src={src}
                              alt={`Ảnh ${idx + 1}`}
                              className="w-full h-24 object-contain"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setWebInfo((prev) => ({
                                  ...prev,
                                  images: prev.images.filter((_, i) => i !== idx),
                                }))
                              }
                              className="suno-btn suno-btn-sm suno-btn-danger w-full h-[24px] text-[11px]"
                            >
                              Xóa
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="suno-btn suno-btn-sm suno-btn-primary"
                      >
                        <CloudUpload className="w-4 h-4" /> Chọn hình ảnh khác
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 3: Rich-Text Editor */}
              <div>
                <label className="block text-[#393939] mb-1.5">
                  <strong className="font-bold">Mô tả</strong>{' '}
                  <span className="italic text-[#666] text-[12.5px]">
                    (Nhập thông tin mô tả chi tiết hơn để khách hàng hiểu hàng hoá của bạn)
                  </span>
                </label>
                <SunoRichTextEditor
                  value={webInfo.description_html}
                  onChange={(html) =>
                    setWebInfo((prev) => ({ ...prev, description_html: html }))
                  }
                />
              </div>

              {/* Row 4: Chọn bộ sưu tập */}
              <div>
                <label className="block font-bold text-[#393939] mb-1">Chọn bộ sưu tập</label>
                <div className="flex items-center gap-1">
                  <select
                    value={creatingCollectionInline ? '__new__' : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__new__') {
                        setCreatingCollectionInline(true);
                      } else if (val) {
                        setCreatingCollectionInline(false);
                        setWebInfo((prev) => ({
                          ...prev,
                          collections: prev.collections.includes(val)
                            ? prev.collections
                            : [...prev.collections, val],
                        }));
                      }
                    }}
                    className="suno-select flex-1"
                  >
                    <option value="">Chưa có bộ sưu tập</option>
                    {collections.map((col) => (
                      <option key={col.id} value={col.name}>
                        {col.name}
                      </option>
                    ))}
                    <option value="__new__">Tạo mới bộ sưu tập</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowCollectionModal(true)}
                    title="Quản lý bộ sưu tập"
                    className="suno-btn suno-btn-primary px-2.5"
                  >
                    ...
                  </button>
                </div>
                {creatingCollectionInline && (
                  <div className="mt-2 p-2.5 bg-[#f7f7f7] border border-[#ddd] rounded-[2px] flex items-center gap-1.5 max-w-md">
                    <input
                      type="text"
                      autoFocus
                      value={inlineCollectionName}
                      onChange={(e) => setInlineCollectionName(e.target.value)}
                      placeholder="Nhập tên bộ sưu tập"
                      className="suno-input suno-input-sm flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void handleInlineCreateCollection()}
                      className="suno-btn suno-btn-sm suno-btn-primary"
                    >
                      <Save className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatingCollectionInline(false)}
                      className="suno-btn suno-btn-sm suno-btn-default"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {webInfo.collections.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {webInfo.collections.map((col) => (
                      <span key={col} className="suno-tag-chip">
                        {col}
                        <button
                          type="button"
                          onClick={() =>
                            setWebInfo((prev) => ({
                              ...prev,
                              collections: prev.collections.filter((c) => c !== col),
                            }))
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Thông tin cho SEO */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-3 space-y-2">
              <h4 className="text-[17px] font-normal text-[#393939] m-0">Thông tin cho SEO</h4>
              <p className="text-[12.5px] text-[#555] leading-relaxed">
                Tối ưu SEO trên website.
              </p>
            </div>

            <div className="lg:col-span-9 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#393939] mb-1">Tags</label>
                  <div className="flex flex-wrap items-center gap-1.5 min-h-[34px] px-2 py-1 border border-[#d5d5d5] rounded-[3px] bg-white">
                    {webInfo.tags.map((t) => (
                      <span key={t} className="suno-tag-chip">
                        {t}
                        <button
                          type="button"
                          onClick={() =>
                            setWebInfo((prev) => ({
                              ...prev,
                              tags: prev.tags.filter((x) => x !== t),
                            }))
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      type="text"
                      maxLength={20}
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={handleTagKeyDown}
                      placeholder="Nhập tag và enter"
                      className="flex-1 min-w-[120px] border-0 outline-none text-[13px] py-0.5 bg-transparent"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[#393939] mb-1">
                    <strong className="font-bold">Thông tin mô tả</strong>{' '}
                    <span className="italic text-[#666] text-[12.5px]">Tối đa 160 ký tự</span>
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={webInfo.seo_description}
                    onChange={(e) =>
                      setWebInfo((prev) => ({ ...prev, seo_description: e.target.value }))
                    }
                    placeholder="Chưa có thông tin mô tả"
                    className="suno-input w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[#393939] mb-1">
                    <strong className="font-bold">Tiêu đề trang</strong>{' '}
                    <span className="italic text-[#666] text-[12.5px]">(Tối đa 70 ký tự.)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={70}
                    value={webInfo.seo_title}
                    onChange={(e) => {
                      setSeoTitleTouched(true);
                      setWebInfo((prev) => ({ ...prev, seo_title: e.target.value }));
                    }}
                    className="suno-input w-full"
                  />
                </div>

                <div>
                  <label className="block text-[#393939] mb-1">
                    <strong className="font-bold">URL</strong>{' '}
                    <span className="italic text-[#666] text-[12.5px]">(Tối đa 160 ký tự.)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={webInfo.seo_url}
                    onChange={(e) => {
                      setSeoUrlTouched(true);
                      setWebInfo((prev) => ({ ...prev, seo_url: e.target.value }));
                    }}
                    className="suno-input w-full"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== Modals ===== */}
      {showCategoryModal && (
        <CategoryManagerModal
          categories={categories}
          onChanged={() => void loadMeta()}
          onClose={() => setShowCategoryModal(false)}
        />
      )}
      {showUnitModal && (
        <UnitManagerModal
          units={masterUnits}
          onChanged={() => void loadMeta()}
          onClose={() => setShowUnitModal(false)}
        />
      )}
      {showManufacturerModal && (
        <ManufacturerManagerModal
          manufacturers={manufacturers}
          onChanged={() => void loadMeta()}
          onClose={() => setShowManufacturerModal(false)}
        />
      )}
      {showAttributeModal && (
        <AttributeManagerModal
          attributes={attributes}
          onChanged={() => void loadMeta()}
          onClose={() => setShowAttributeModal(false)}
        />
      )}
      {showPresetModal && (
        <UnitConversionPresetModal
          presets={conversionPresets}
          onChanged={() => void loadMeta()}
          onClose={() => setShowPresetModal(false)}
        />
      )}
      {showCollectionModal && (
        <CollectionManagerModal
          collections={collections}
          onChanged={() => void loadMeta()}
          onClose={() => setShowCollectionModal(false)}
        />
      )}
      {showQuickMaterialModal && (
        <QuickMaterialModal
          units={masterUnits}
          onCreated={handleQuickMaterialCreated}
          onClose={() => setShowQuickMaterialModal(false)}
        />
      )}
    </form>
  );
}
