/** Public NYU Calendar (LiveWhale). Read-only. Not saved in the team's MySQL events table. */
export type NyuOfficialEvent = {
  id: number;
  title: string;
  start_at: string;
  end_at: string;
  location_name: string | null;
  is_all_day: boolean;
  category?: string | null;
  source_url: string;
  source: 'nyu-calendar';
};

const FEED = 'https://events.nyu.edu/live/json/events/max/100';
export const OFFICIAL_CALENDAR = 'https://events.nyu.edu/';
let cached: NyuOfficialEvent[] | null = null;
let cachedAt = 0;

function asObj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function dateValue(value: unknown): Date | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    if (/^\d{10,13}$/.test(raw)) return dateValue(Number(raw));
    const date = new Date(raw);
    if (!Number.isNaN(date.getTime())) return date;
    // LiveWhale sometimes returns a database datetime without a timezone.
    const other = new Date(raw.replace(' ', 'T'));
    return Number.isNaN(other.getTime()) ? null : other;
  }
  return null;
}
function eventDate(obj: Record<string, unknown>, start: boolean): Date | null {
  const fields = start
    ? ['date_ts', 'date_utc', 'datetime_start', 'start_at', 'start_date', 'date']
    : ['date2_ts', 'date2_utc', 'datetime_end', 'end_at', 'end_date', 'date2'];
  for (const field of fields) {
    const date = dateValue(obj[field]);
    if (date) return date;
  }
  return null;
}
function externalUrl(obj: Record<string, unknown>): string {
  for (const field of ['url', 'canonical_url', 'link']) {
    const value = str(obj[field]);
    if (!value) continue;
    try {
      const url = new URL(value, OFFICIAL_CALENDAR);
      if (url.protocol === 'https:' && url.hostname === 'events.nyu.edu') return url.toString();
    } catch { /* Ignore malformed source URLs. */ }
  }
  return OFFICIAL_CALENDAR;
}
function locationText(obj: Record<string, unknown>): string | null {
  const value = obj.location || obj.location_name || obj.location_title;
  return str(value) || str(asObj(value)?.title) || str(asObj(value)?.name);
}
function toEvent(value: unknown, index: number): NyuOfficialEvent | null {
  const obj = asObj(value);
  if (!obj) return null;
  const title = str(obj.title);
  const start = eventDate(obj, true);
  if (!title || !start) return null;
  const parsedEnd = eventDate(obj, false);
  const end = parsedEnd && parsedEnd > start ? parsedEnd : new Date(start.getTime() + 3600000);
  const id = Number(obj.id);
  return {
    id: -(Number.isSafeInteger(id) && id > 0 ? id : index + 1),
    title: title.replace(/<[^>]+>/g, ''),
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    location_name: locationText(obj),
    is_all_day: obj.is_all_day === true || obj.is_all_day === 1 || obj.is_all_day === '1',
    category: str(obj.event_type) || str(obj.category),
    source_url: externalUrl(obj),
    source: 'nyu-calendar',
  };
}

/** Cache for 10 minutes, per LiveWhale guidance. Caller may cancel with an AbortSignal. */
export async function fetchNyuOfficialEvents(signal?: AbortSignal): Promise<NyuOfficialEvent[]> {
  if (cached && Date.now() - cachedAt < 10 * 60 * 1000) return cached;
  const response = await fetch(FEED, { headers: { Accept: 'application/json' }, signal });
  if (!response.ok) throw new Error(`NYU calendar feed returned ${response.status}.`);
  const payload: unknown = await response.json();
  const data = asObj(payload);
  const rows = Array.isArray(payload) ? payload : data?.data;
  if (!Array.isArray(rows)) throw new Error('Unexpected NYU calendar feed format.');
  const mapped = rows.map((item, index) => toEvent(item, index)).filter((item): item is NyuOfficialEvent => item !== null);
  if (rows.length && !mapped.length) throw new Error('NYU event dates could not be interpreted.');
  cached = mapped;
  cachedAt = Date.now();
  return mapped;
}
