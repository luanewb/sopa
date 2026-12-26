import { Hono } from 'hono';
import { z } from 'zod';
import type { AuditLog, StoreSettings } from '../../shared/types';
import { logAudit } from '../lib/audit';
import { getVietnamDayRangeUtc } from '../lib/dates';
import {
  mergeEinvoiceConfigPasswords,
  parseEinvoiceConfig,
  sanitizeEinvoiceConfigForClient,
} from '../lib/einvoice';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const settingsRoutes = new Hono<AppEnv>();

const updateSettingsSchema = z.object({
  store_name: z.string().trim().min(2, 'Tên cửa hàng tối thiểu 2 ký tự').max(120),
  store_code: z.string().trim().max(30).optional().default('CN01'),
  representative: z.string().trim().max(100).optional().default(''),
  website: z.string().trim().max(150).optional().default(''),
  industry: z.string().trim().max(120).optional().default('Siêu thị mini / Tạp hóa'),
  phone: z.string().trim().max(30).default(''),
  address: z.string().trim().max(255).default(''),
  tax_code: z.string().trim().max(30).default(''),
  business_type: z.enum(['hkd', 'company']).default('hkd'),
  vat_included_in_price: z.union([z.number().int().min(0).max(1), z.boolean()]).default(1),
  paper_size: z.enum(['K80', 'K58']).default('K80'),
  receipt_header: z.string().trim().max(120).default('HÓA ĐƠN BÁN HÀNG'),
  receipt_footer: z.string().trim().max(255).default('Cảm ơn quý khách & hẹn gặp lại!'),
  bank_code: z.string().trim().max(20).default(''),
  bank_account: z.string().trim().max(40).default(''),
  bank_owner: z.string().trim().max(100).default(''),
  points_earn_rate: z.coerce.number().int().min(1000).max(10000000).default(10000),
  points_redeem_value: z.coerce.number().int().min(0).max(1000000).default(1000),
  einvoice_provider: z.string().trim().max(40).default(''),
  einvoice_config_json: z.string().max(24000).optional(),
  sales_config_json: z.string().max(8000).optional(),
  print_templates_json: z.string().max(40000).optional(),
});

settingsRoutes.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  if (!row) {
    return c.json({ error: 'Chưa tìm thấy cấu hình cửa hàng.' }, 404);
  }
  if (user.role !== 'admin') {
    const { einvoice_config_json: _hidden, ...safe } = row;
    return c.json({ store: safe });
  }
  return c.json({
    store: {
      ...row,
      einvoice_config_json: sanitizeEinvoiceConfigForClient(row.einvoice_config_json),
    },
  });
});

settingsRoutes.put('/', requireAuth, requireRole('admin'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Thông tin cài đặt không hợp lệ.',
        details: parsed.error.flatten().fieldErrors,
      },
      400
    );
  }

  const data = parsed.data;
  const vatIncluded =
    typeof data.vat_included_in_price === 'boolean'
      ? data.vat_included_in_price
        ? 1
        : 0
      : data.vat_included_in_price;

  const existing = await c.env.DB.prepare(
    'SELECT einvoice_config_json, sales_config_json, print_templates_json FROM store_settings WHERE id = 1'
  ).first<{
    einvoice_config_json: string;
    sales_config_json?: string;
    print_templates_json?: string;
  }>();

  let einvoiceConfigJson = existing?.einvoice_config_json ?? '{}';
  let syncedEinvoiceProvider = data.einvoice_provider;
  let parsedEinvoiceForSync: ReturnType<typeof parseEinvoiceConfig> | null = null;
  if (data.einvoice_config_json !== undefined) {
    try {
      const parsedJson = JSON.parse(data.einvoice_config_json);
      if (typeof parsedJson !== 'object' || parsedJson === null || Array.isArray(parsedJson)) {
        return c.json({ error: 'Cấu hình HĐĐT phải là JSON object hợp lệ.' }, 400);
      }
      einvoiceConfigJson = mergeEinvoiceConfigPasswords(
        data.einvoice_config_json,
        existing?.einvoice_config_json
      );
      parsedEinvoiceForSync = parseEinvoiceConfig(einvoiceConfigJson, data.einvoice_provider);
      syncedEinvoiceProvider = parsedEinvoiceForSync.provider;
    } catch {
      return c.json({ error: 'Cấu hình HĐĐT không đúng định dạng JSON.' }, 400);
    }
  }

  let salesConfigJson = existing?.sales_config_json ?? '{}';
  if (data.sales_config_json !== undefined) {
    try {
      const parsedJson = JSON.parse(data.sales_config_json);
      if (typeof parsedJson !== 'object' || parsedJson === null || Array.isArray(parsedJson)) {
        return c.json({ error: 'Cấu hình bán hàng không hợp lệ.' }, 400);
      }
      salesConfigJson = JSON.stringify(parsedJson);
    } catch {
      return c.json({ error: 'Cấu hình bán hàng không đúng định dạng JSON.' }, 400);
    }
  }

  // Keep non-sensitive e-invoice flags mirrored inside sales_config_json so POS cashiers can read them
  if (parsedEinvoiceForSync) {
    try {
      const salesObj = JSON.parse(salesConfigJson) as Record<string, unknown>;
      salesObj.einvoice_enabled = parsedEinvoiceForSync.enabled;
      salesObj.issue_einvoice_on_pos = parsedEinvoiceForSync.issue_on_pos;
      salesObj.default_vat_rate = parsedEinvoiceForSync.vat_rate;
      salesConfigJson = JSON.stringify(salesObj);
    } catch {
      // ignore
    }
  }

  let printTemplatesJson = existing?.print_templates_json ?? '{}';
  if (data.print_templates_json !== undefined) {
    try {
      const parsedJson = JSON.parse(data.print_templates_json);
      if (typeof parsedJson !== 'object' || parsedJson === null || Array.isArray(parsedJson)) {
        return c.json({ error: 'Cấu hình mẫu in không hợp lệ.' }, 400);
      }
      printTemplatesJson = JSON.stringify(parsedJson);
    } catch {
      return c.json({ error: 'Cấu hình mẫu in không đúng định dạng JSON.' }, 400);
    }
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE store_settings
     SET store_name = ?,
         store_code = ?,
         representative = ?,
         website = ?,
         industry = ?,
         phone = ?,
         address = ?,
         tax_code = ?,
         business_type = ?,
         vat_included_in_price = ?,
         paper_size = ?,
         receipt_header = ?,
         receipt_footer = ?,
         bank_code = ?,
         bank_account = ?,
         bank_owner = ?,
         points_earn_rate = ?,
         points_redeem_value = ?,
         einvoice_provider = ?,
         einvoice_config_json = ?,
         sales_config_json = ?,
         print_templates_json = ?,
         updated_at = ?
     WHERE id = 1`
  )
    .bind(
      data.store_name,
      data.store_code,
      data.representative,
      data.website,
      data.industry,
      data.phone,
      data.address,
      data.tax_code,
      data.business_type,
      vatIncluded,
      data.paper_size,
      data.receipt_header,
      data.receipt_footer,
      data.bank_code,
      data.bank_account,
      data.bank_owner,
      data.points_earn_rate,
      data.points_redeem_value,
      syncedEinvoiceProvider,
      einvoiceConfigJson,
      salesConfigJson,
      printTemplatesJson,
      now
    )
    .run();

  await logAudit(c.env.DB, user, 'Thiết lập', 'Cập nhật', `Cập nhật cấu hình cửa hàng ${data.store_name}`);

  const updated = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  return c.json({
    store: updated
      ? {
          ...updated,
          einvoice_config_json: sanitizeEinvoiceConfigForClient(updated.einvoice_config_json),
        }
      : updated,
    message: 'Đã lưu cài đặt cửa hàng.',
  });
});

settingsRoutes.get('/audit-logs', requireAuth, requireRole('admin'), async (c) => {
  const from = (c.req.query('from') ?? '').trim();
  const to = (c.req.query('to') ?? '').trim();
  const userId = (c.req.query('user_id') ?? '').trim();
  const moduleQ = (c.req.query('module') ?? '').trim();
  const limit = Math.min(300, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (from) {
    where.push('created_at >= ?');
    params.push(getVietnamDayRangeUtc(from).startIso);
  }
  if (to) {
    where.push('created_at < ?');
    params.push(getVietnamDayRangeUtc(to).endIso);
  }
  if (userId) {
    where.push('user_id = ?');
    params.push(userId);
  }
  if (moduleQ) {
    where.push('(module LIKE ? OR action LIKE ? OR description LIKE ?)');
    params.push(`%${moduleQ}%`, `%${moduleQ}%`, `%${moduleQ}%`);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT ?`
  )
    .bind(...params, limit)
    .all<AuditLog>();

  return c.json({ logs: results });
});

export default settingsRoutes;
