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

/**
 * Parse a date (`YYYY-MM-DD`) or datetime (`YYYY-MM-DDTHH:mm` / `YYYY-MM-DD HH:mm[:ss]`)
 * interpreted in Vietnam timezone (UTC+7) to a UTC ISO string.
 * When `isEnd` is true and no seconds are provided on a datetime string,
 * adds 60s so `created_at < endIso` includes the entire selected end minute.
 */
export function parseVietnamDateTimeToUtcIso(input: string, isEnd = false): string {
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const range = getVietnamDayRangeUtc(trimmed);
    return isEnd ? range.endIso : range.startIso;
  }
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    const hasSeconds = m[6] !== undefined;
    const ss = hasSeconds ? Number(m[6]) : 0;
    let ms = Date.UTC(y, mo - 1, d, hh, mm, ss, 0) - VN_OFFSET_MS;
    if (isEnd) {
      ms += hasSeconds ? 1000 : 60_000;
    }
    return new Date(ms).toISOString();
  }
  const fallback = new Date(trimmed);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback.toISOString();
  }
  const range = getVietnamDayRangeUtc(trimmed.slice(0, 10));
  return isEnd ? range.endIso : range.startIso;
}
