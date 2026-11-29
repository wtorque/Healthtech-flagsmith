// Compares two lab reports with plain arithmetic. No AI and no network: the
// numbers never leave the browser. It shows which values moved toward or away
// from the normal range; it never says whether a doctor visit can be skipped.

export interface LabRow {
  name: string;
  key: string;
  value: number;
  unit: string;
  low: number | null;
  high: number | null;
}
export type Status = 'low' | 'normal' | 'high';
export type Trend = 'better' | 'same' | 'worse';

export interface Comparison {
  key: string;
  name: string;
  before: LabRow;
  after: LabRow;
  beforeStatus: Status | null;
  afterStatus: Status | null;
  trend: Trend;
}
export interface CompareResult {
  rows: Comparison[];
  /** Tests found in only one of the reports, or with different units. */
  skipped: number;
}

const toNumber = (s: string) => Number(s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.'));
const keyOf = (name: string) => name.toLowerCase().replace(/haem/g, 'hem').replace(/[^a-z0-9]/g, '');

const WITH_COLON = /^\s*([^:\n]{2,40}?)\s*:\s*(-?\d+(?:[.,]\d+)?)(.*)$/;
const NO_COLON = /^\s*([A-Za-z][A-Za-z .\/%()]{1,38}?[A-Za-z)])\s+(-?\d+(?:[.,]\d+)?)(.*)$/;

function parseRange(rest: string): { low: number | null; high: number | null } | null {
  const between = rest.match(/(\d+(?:[.,]\d+)?)\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?)/i);
  if (between) {
    const low = toNumber(between[1]!), high = toNumber(between[2]!);
    // "1-0-0" is a dose pattern, not a range.
    return low < high ? { low, high } : null;
  }
  const below = rest.match(/(?:below|less than|under|<)\s*(\d+(?:[.,]\d+)?)/i);
  if (below) return { low: null, high: toNumber(below[1]!) };
  const above = rest.match(/(?:above|more than|over|>)\s*(\d+(?:[.,]\d+)?)/i);
  if (above) return { low: toNumber(above[1]!), high: null };
  return null;
}

// Only lines that carry a reference range count as lab results. That keeps
// ages, phone numbers and prescription doses out of the comparison.
export function parseLabRows(text: string): LabRow[] {
  const rows = new Map<string, LabRow>();
  for (const line of text.split('\n')) {
    const m = WITH_COLON.exec(line) ?? NO_COLON.exec(line);
    if (!m) continue;
    const name = m[1]!.trim();
    if (/^(tab|cap|syp|inj)\b/i.test(name)) continue;
    const range = parseRange(m[3]!);
    if (!range) continue;
    const value = toNumber(m[2]!);
    if (!Number.isFinite(value)) continue;
    const unit = (/^\s*([A-Za-z%µ]+(?:\/[A-Za-z0-9]+)?)/.exec(m[3]!)?.[1] ?? '').replace(/^(low|high|normal)$/i, '');
    const key = keyOf(name);
    if (key && !rows.has(key)) rows.set(key, { name, key, value, unit, ...range });
  }
  return [...rows.values()];
}

export function statusOf(r: LabRow): Status | null {
  if (r.low === null && r.high === null) return null;
  if (r.low !== null && r.value < r.low) return 'low';
  if (r.high !== null && r.value > r.high) return 'high';
  return 'normal';
}

/** How far outside the normal range a value is, as a fraction of the nearest limit. 0 = inside. */
export function gap(r: LabRow): number {
  if (r.low !== null && r.value < r.low) return (r.low - r.value) / Math.abs(r.low || 1);
  if (r.high !== null && r.value > r.high) return (r.value - r.high) / Math.abs(r.high || 1);
  return 0;
}

export function compareReports(before: LabRow[], after: LabRow[]): CompareResult {
  const earlier = new Map(before.map(r => [r.key, r]));
  const rows: Comparison[] = [];
  let skipped = 0;
  for (const a of after) {
    const b = earlier.get(a.key);
    if (!b || (a.unit && b.unit && a.unit.toLowerCase() !== b.unit.toLowerCase())) { skipped++; continue; }
    // The newer report's own range is used when it has one.
    const afterRow = a.low === null && a.high === null ? { ...a, low: b.low, high: b.high } : a;
    const gB = gap(b), gA = gap(afterRow);
    let trend: Trend;
    if (gB === 0 && gA === 0) trend = 'same';
    else if (gA === 0) trend = 'better';
    else if (gB === 0) trend = 'worse';
    else if (gA - gB < -0.02) trend = 'better';
    else if (gA - gB > 0.02) trend = 'worse';
    else trend = 'same';
    rows.push({ key: a.key, name: a.name, before: b, after: afterRow, beforeStatus: statusOf(b), afterStatus: statusOf(afterRow), trend });
  }
  skipped += before.filter(b => !after.some(a => a.key === b.key)).length;
  return { rows, skipped };
}

export function summarize(result: CompareResult) {
  const count = (t: Trend) => result.rows.filter(r => r.trend === t).length;
  const outside = result.rows.filter(r => r.afterStatus !== null && r.afterStatus !== 'normal').length;
  const worse = count('worse');
  return {
    better: count('better'), same: count('same'), worse, outside,
    // Anything worse or still outside the range means "show both reports to the doctor".
    needsDoctor: worse > 0 || outside > 0,
  };
}
