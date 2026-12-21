import { Hono } from 'hono';
import { z } from 'zod';
import type { StoreSettings } from '../../shared/types';
import { requireAuth, requireRole, type AppEnv } from '../middleware/auth';

const settingsRoutes = new Hono<AppEnv>();

const updateSettingsSchema = z.object({
  store_name: z.string().trim().min(2, 'Tên cửa hàng tối thiểu 2 ký tự').max(120),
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
  einvoice_config_json: z.string().max(4000).optional(),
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
  return c.json({ store: row });
});

settingsRoutes.put('/', requireAuth, requireRole('admin'), async (c) => {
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

  let einvoiceConfigJson = '{}';
  if (data.einvoice_config_json !== undefined) {
    try {
      const parsedJson = JSON.parse(data.einvoice_config_json);
      if (typeof parsedJson !== 'object' || parsedJson === null || Array.isArray(parsedJson)) {
        return c.json({ error: 'Cấu hình HĐĐT phải là JSON object hợp lệ.' }, 400);
      }
      einvoiceConfigJson = JSON.stringify(parsedJson);
    } catch {
      return c.json({ error: 'Cấu hình HĐĐT không đúng định dạng JSON.' }, 400);
    }
  } else {
    const existing = await c.env.DB.prepare(
      'SELECT einvoice_config_json FROM store_settings WHERE id = 1'
    ).first<{ einvoice_config_json: string }>();
    if (existing) {
      einvoiceConfigJson = existing.einvoice_config_json;
    }
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE store_settings
     SET store_name = ?,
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
         updated_at = ?
     WHERE id = 1`
  )
    .bind(
      data.store_name,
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
      data.einvoice_provider,
      einvoiceConfigJson,
      now
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM store_settings WHERE id = 1').first<StoreSettings>();
  return c.json({ store: updated, message: 'Đã lưu cài đặt cửa hàng.' });
});

export default settingsRoutes;
