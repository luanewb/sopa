-- SOPA POS v2.0.4 — Update store name to HÂN AN - MART
UPDATE store_settings
SET store_name = 'HÂN AN - MART',
    store_code = 'HÂ',
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = 1;
