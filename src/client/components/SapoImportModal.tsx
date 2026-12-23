import { useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import type { ImportResult } from '../../shared/types';
import { ApiError, apiFetch } from '../lib/api';
import {
  autoMapColumns,
  downloadTemplateExcel,
  IMPORT_FIELDS,
  parseExcelFile,
  parseNumber,
  parseVatRate,
  type ImportEntityType,
} from '../lib/excel';

interface SapoImportModalProps {
  defaultEntity?: ImportEntityType;
  allowedEntities?: ImportEntityType[];
  onClose: () => void;
  onImported: () => void;
}

const ENTITY_LABELS: Record<ImportEntityType, string> = {
  products: 'Sản phẩm (Hàng hóa)',
  customers: 'Khách hàng',
  suppliers: 'Nhà cung cấp',
};

export default function SapoImportModal({
  defaultEntity = 'products',
  allowedEntities = ['products', 'customers', 'suppliers'],
  onClose,
  onImported,
}: SapoImportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [entity, setEntity] = useState<ImportEntityType>(defaultEntity);
  const [mode, setMode] = useState<'upsert' | 'skip_existing'>('upsert');
  const [useSkuAsBarcode, setUseSkuAsBarcode] = useState(true);
  const [clampNegativeStock, setClampNegativeStock] = useState(false);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [step, setStep] = useState<'upload' | 'map' | 'done'>('upload');
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [liveStats, setLiveStats] = useState({ created: 0, updated: 0, skipped: 0, errors: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);

  const negativeStockCount = useMemo(() => {
    if (entity !== 'products' || !mapping.initial_stock) return 0;
    const col = mapping.initial_stock;
    let count = 0;
    for (const row of rawRows) {
      if (parseNumber(row[col], 0) < 0) count++;
    }
    return count;
  }, [entity, mapping.initial_stock, rawRows]);

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const parsed = await parseExcelFile(file);
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setMapping(autoMapColumns(entity, parsed.headers));
      setStep('map');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được file Excel.');
    }
  }

  function handleChangeEntity(next: ImportEntityType) {
    setEntity(next);
    if (headers.length > 0) {
      setMapping(autoMapColumns(next, headers));
    }
  }

  function transformRows(): Record<string, unknown>[] {
    const fields = IMPORT_FIELDS[entity];
    return rawRows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const f of fields) {
        const col = mapping[f.key];
        const raw = col ? row[col] : '';
        if (f.key === 'initial_stock') {
          const n = parseNumber(raw, 0);
          out[f.key] = clampNegativeStock && n < 0 ? 0 : n;
        } else if (
          f.key === 'cost_price' ||
          f.key === 'sell_price' ||
          f.key === 'min_stock' ||
          f.key === 'extra_conversion_rate' ||
          f.key === 'extra_sell_price' ||
          f.key === 'points'
        ) {
          out[f.key] = Math.max(0, parseNumber(raw, 0));
        } else if (f.key === 'debt') {
          out[f.key] = parseNumber(raw, 0);
        } else if (f.key === 'vat_rate') {
          out[f.key] = parseVatRate(raw);
        } else {
          out[f.key] = String(raw ?? '').trim();
        }
      }
      if (entity === 'products' && useSkuAsBarcode && !out.barcode && out.sku) {
        out.barcode = out.sku;
      }
      return out;
    });
  }

  async function postChunkWithRetry(
    url: string,
    body: string,
    maxRetries = 2
  ): Promise<ImportResult> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await apiFetch<ImportResult>(url, { method: 'POST', body });
      } catch (err) {
        lastErr = err;
        const isClientError =
          err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429;
        if (isClientError || attempt === maxRetries) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  async function handleRunImport() {
    const nameField = mapping.name;
    if (!nameField) {
      setError('Vui lòng chọn cột tương ứng cho trường bắt buộc (*).');
      return;
    }

    setError('');
    setImporting(true);
    const allRows = transformRows();
    const chunkSize = 100;
    const total = allRows.length;
    setProgress({ current: 0, total });
    setLiveStats({ created: 0, updated: 0, skipped: 0, errors: 0 });

    const agg: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
    let processedCount = 0;
    try {
      for (let i = 0; i < total; i += chunkSize) {
        const chunk = allRows.slice(i, i + chunkSize);
        const res = await postChunkWithRetry(
          `/api/${entity}/import`,
          JSON.stringify({ mode, rows: chunk })
        );
        agg.created += res.created;
        agg.updated += res.updated;
        agg.skipped += res.skipped;
        for (const e of res.errors) {
          agg.errors.push({ row: e.row + i, message: e.message });
        }
        processedCount = Math.min(i + chunkSize, total);
        setProgress({ current: processedCount, total });
        setLiveStats({
          created: agg.created,
          updated: agg.updated,
          skipped: agg.skipped,
          errors: agg.errors.length,
        });
      }
      setResult(agg);
      setStep('done');
      onImported();
    } catch (err) {
      if (agg.created + agg.updated > 0) {
        onImported();
      }
      const rangeStart = processedCount + 1;
      const rangeEnd = Math.min(processedCount + chunkSize, total);
      const detail =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Lỗi kết nối máy chủ.';
      setError(
        processedCount > 0
          ? `Import tạm dừng ở dòng ${rangeStart}–${rangeEnd}: ${detail} (Đã xử lý trước đó: Tạo mới ${agg.created}, Cập nhật ${agg.updated}, Bỏ qua ${agg.skipped}, Lỗi ${agg.errors.length}. Bạn có thể bấm import lại và chọn "Bỏ qua dòng đã có" hoặc "Cập nhật thông tin mới" để tiếp tục.)`
          : detail
      );
    } finally {
      setImporting(false);
    }
  }

  const fields = IMPORT_FIELDS[entity];
  const previewRows = rawRows.slice(0, 4);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Import dữ liệu từ Excel (Sapo / Suno)</h3>
              <p className="text-xs text-slate-500">
                Hỗ trợ file .xlsx, .xls, .csv xuất trực tiếp từ Sapo POS, Suno.vn
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Entity selector */}
          {step !== 'done' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {allowedEntities.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleChangeEntity(t)}
                    className={`px-3.5 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                      entity === t
                        ? 'bg-[#0088ff] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {ENTITY_LABELS[t]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => downloadTemplateExcel(entity)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
              >
                <Download className="w-4 h-4 text-emerald-600" />
                Tải file Excel mẫu
              </button>
            </div>
          )}

          {step === 'upload' && (
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileChange(e.dataTransfer.files[0]);
              }}
              className="border-2 border-dashed border-slate-300 hover:border-[#0088ff] rounded-2xl p-10 text-center cursor-pointer transition bg-slate-50 hover:bg-blue-50/40"
            >
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0])}
              />
              <Upload className="w-10 h-10 text-[#0088ff] mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-900">
                Bấm để chọn file Excel hoặc kéo thả vào đây
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Hỗ trợ file xuất từ Sapo, Suno.vn (.xlsx, .xls, .csv). Hệ thống sẽ tự động nhận diện tên cột!
              </p>
            </div>
          )}

          {step === 'map' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm">
                <div>
                  <span className="font-semibold text-blue-900">{fileName}</span>
                  <span className="text-blue-700 ml-2">({rawRows.length} dòng dữ liệu)</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('upload');
                    setHeaders([]);
                    setRawRows([]);
                  }}
                  className="text-xs font-semibold text-[#0070d6] hover:underline cursor-pointer"
                >
                  Chọn file khác
                </button>
              </div>

              <div className="flex flex-wrap gap-4 items-center text-sm">
                <span className="font-medium text-slate-700">Khi phát hiện trùng mã/SĐT/barcode:</span>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'upsert'}
                    onChange={() => setMode('upsert')}
                  />
                  <span>Cập nhật thông tin mới</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="mode"
                    checked={mode === 'skip_existing'}
                    onChange={() => setMode('skip_existing')}
                  />
                  <span>Bỏ qua dòng đã có</span>
                </label>
              </div>

              {entity === 'products' && (
                <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useSkuAsBarcode}
                      onChange={(e) => setUseSkuAsBarcode(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0088ff]"
                    />
                    <span>
                      <strong className="text-slate-800">Dùng Mã hàng (SKU) làm Mã vạch</strong>{' '}
                      khi không có cột Mã vạch riêng
                      <span className="block text-slate-500 mt-0.5">
                        Khuyên bật cho file xuất từ Suno.vn để quét mã trực tiếp trên POS.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clampNegativeStock}
                      onChange={(e) => setClampNegativeStock(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0088ff]"
                    />
                    <span>
                      <strong className="text-slate-800">Quy tồn kho âm (&lt; 0) về 0 khi import</strong>
                      {negativeStockCount > 0 && (
                        <span className="block text-amber-700 font-medium mt-0.5">
                          Phát hiện {negativeStockCount.toLocaleString('vi-VN')} dòng có tồn kho âm
                        </span>
                      )}
                      {negativeStockCount === 0 && (
                        <span className="block text-slate-500 mt-0.5">
                          Tắt để giữ đúng số tồn thực tế từ file Excel.
                        </span>
                      )}
                    </span>
                  </label>
                </div>
              )}

              <div>
                <h4 className="text-sm font-bold text-slate-900 mb-2">
                  Ghép cột dữ liệu (hệ thống đã tự nhận diện)
                </h4>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {fields.map((f) => (
                    <div key={f.key} className="space-y-1">
                      <label className="text-xs font-medium text-slate-700">
                        {f.label} {f.required && <span className="text-red-500">*</span>}
                      </label>
                      <select
                        value={mapping[f.key] ?? ''}
                        onChange={(e) =>
                          setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                        }
                        className={`w-full px-2.5 py-2 rounded-lg border text-xs bg-white ${
                          f.required && !mapping[f.key]
                            ? 'border-red-400'
                            : mapping[f.key]
                            ? 'border-emerald-400'
                            : 'border-slate-300'
                        }`}
                      >
                        <option value="">-- Không import --</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-900 mb-2">
                  Xem trước 4 dòng đầu tiên
                </h4>
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        {fields
                          .filter((f) => mapping[f.key])
                          .slice(0, 7)
                          .map((f) => (
                            <th key={f.key} className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                              {f.label}
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewRows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {fields
                            .filter((f) => mapping[f.key])
                            .slice(0, 7)
                            .map((f) => (
                              <td key={f.key} className="px-3 py-2 text-slate-700 whitespace-nowrap max-w-[200px] truncate">
                                {String(row[mapping[f.key]] ?? '')}
                              </td>
                            ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {importing && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>
                      Đang import dữ liệu...{' '}
                      <strong>
                        {progress.total > 0
                          ? Math.round((progress.current / progress.total) * 100)
                          : 0}
                        %
                      </strong>
                    </span>
                    <span>
                      {progress.current.toLocaleString('vi-VN')}/{progress.total.toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0088ff] transition-all"
                      style={{
                        width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                    <span>Tạo mới: <strong className="text-emerald-700">{liveStats.created}</strong></span>
                    <span>Cập nhật: <strong className="text-blue-700">{liveStats.updated}</strong></span>
                    <span>Bỏ qua: <strong className="text-slate-700">{liveStats.skipped}</strong></span>
                    <span>Lỗi: <strong className="text-red-600">{liveStats.errors}</strong></span>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 'done' && result && (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 shrink-0" />
                <div>
                  <h4 className="font-bold text-emerald-900">Import hoàn tất!</h4>
                  <p className="text-sm text-emerald-800 mt-0.5">
                    Tạo mới: <strong>{result.created}</strong> • Cập nhật:{' '}
                    <strong>{result.updated}</strong> • Bỏ qua: <strong>{result.skipped}</strong>{' '}
                    • Lỗi: <strong>{result.errors.length}</strong>
                  </p>
                </div>
              </div>

              {result.errors.length > 0 && (
                <div className="border border-red-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-red-50 text-red-800">
                      <tr>
                        <th className="px-3 py-2 text-left">Dòng</th>
                        <th className="px-3 py-2 text-left">Chi tiết lỗi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-red-100">
                      {result.errors.map((e, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono">{e.row}</td>
                          <td className="px-3 py-2 text-red-700">{e.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            {step === 'done' ? 'Đóng' : 'Hủy'}
          </button>
          {step === 'map' && (
            <button
              type="button"
              disabled={importing}
              onClick={handleRunImport}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {importing ? 'Đang xử lý...' : `Bắt đầu import ${rawRows.length} dòng`}
              {!importing && <ArrowRight className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
