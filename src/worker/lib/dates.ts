/**
 * Timezone helpers for Vietnam (UTC+7).
 * D1 stores timestamps as ISO UTC strings (e.g. 2026-12-21T03:00:00.000Z).
 */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getVietnamDateKey(date = new Date()): string {
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getVietnamDayRangeUtc(dateKey: string): { startIso: string; endIso: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const startUtcMs = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0) - VN_OFFSET_MS;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;
  return {
    startIso: new Date(startUtcMs).toISOString(),
    endIso: new Date(endUtcMs).toISOString(),
  };
}

export function compactDateKey(dateKey = getVietnamDateKey()): string {
  return dateKey.replace(/-/g, '');
}
