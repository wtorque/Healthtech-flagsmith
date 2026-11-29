// Ported verbatim from MediSamajh (medicose-ai/health-report-app/src/lib/privacy.ts), same company.
// Rule-based masking of personal details. Runs in the browser before anything
// is sent to the server, and again on the server as a second line of defence.
export interface PrivacySpan { start: number; end: number; type: string }

// Verhoeff detects Aadhaar check-digit errors. Invalid 12-digit groups are
// masked as well: a typo in an identifier must not make it public.
const D = [
  [0,1,2,3,4,5,6,7,8,9], [1,2,3,4,0,6,7,8,9,5],
  [2,3,4,0,1,7,8,9,5,6], [3,4,0,1,2,8,9,5,6,7],
  [4,0,1,2,3,9,5,6,7,8], [5,9,8,7,6,0,4,3,2,1],
  [6,5,9,8,7,1,0,4,3,2], [7,6,5,9,8,2,1,0,4,3],
  [8,7,6,5,9,3,2,1,0,4], [9,8,7,6,5,4,3,2,1,0],
];
const P = [
  [0,1,2,3,4,5,6,7,8,9], [1,5,7,6,2,8,3,0,9,4],
  [5,8,0,3,7,9,6,1,4,2], [8,9,1,6,0,4,3,5,2,7],
  [9,4,5,3,1,2,6,8,7,0], [4,2,8,6,5,7,3,9,0,1],
  [2,7,9,3,8,0,6,4,1,5], [7,0,4,6,9,1,3,2,5,8],
];
export function isValidAadhaar(value: string): boolean {
  const digits = value.replace(/[ \t-]/g, '');
  if (!/^[2-9]\d{11}$/.test(digits)) return false;
  let c = 0;
  [...digits].reverse().forEach((v, i) => { c = D[c]![P[i % 8]![Number(v)]!]!; });
  return c === 0;
}

export function protectText(text: string) {
  const spans: PrivacySpan[] = [];
  function detect(pattern: RegExp, type: string, group = 0) {
    for (const m of text.matchAll(pattern)) {
      const v = m[group];
      if (!v?.trim() || m.index === undefined) continue;
      const start = m.index + (group ? m[0].lastIndexOf(v) : 0), end = start + v.length;
      if (!spans.some(s => start < s.end && end > s.start)) spans.push({ start, end, type });
    }
  }
  detect(/(?:address|residential address|पता|చిరునామా)\s*[:：-]\s*([^\n;|]+)/giu, 'ADDRESS', 1);
  detect(/(?:patient(?:['’]s)?\s*name|patient|name|रोगी\s*का\s*नाम|नाम|రోగి\s*పేరు|పేరు)\s*[:：-]\s*([\p{L}\p{M}][\p{L}\p{M} .’'-]*?)(?=\s+(?:age|sex|gender|phone|email|aadhaar|dob)\b|[,;|\r\n]|\d|$)/giu, 'NAME', 1);
  detect(/(?:\bpatient\s*name|रोगी\s*का\s*नाम|రోగి\s*పేరు)[ \t]+([\p{L}\p{M}][\p{L}\p{M} .’'-]*?)(?=\s+(?:age|sex|gender|phone|email|aadhaar|dob)\b|[,;|\r\n]|\d|$)/giu, 'NAME', 1);
  detect(/(?:\b(?:Mr|Mrs|Ms|Miss|Shri|Smt|Sri)\.?\s+|\b[SW]\/o\.?\s*|(?:श्री|श्रीमती|శ్రీ|శ్రీమతి)\s+)([\p{L}\p{M}]+(?:[ \t]+(?!Age\b|Sex\b|Gender\b|Phone\b|Mobile\b|Email\b)[\p{L}\p{M}]+){0,4})/giu, 'NAME', 1);
  detect(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, 'EMAIL');
  detect(/(?<!\d)\+91[ \t.-]?[6-9](?:[ \t.-]?\d){9}(?!\d)/g, 'PHONE');
  // Run validation for all groups, but redact regardless of checksum validity.
  for (const m of text.matchAll(/(?<!\d)(?:\d[ \t-]?){11}\d(?!\d)/g)) {
    // Two six-digit bounds are a lab range, not an Aadhaar group.
    if (/^\d{6}-\d{6}$/.test(m[0])) continue;
    const start = m.index!, end = start + m[0].length;
    if (!spans.some(s => start < s.end && end > s.start)) spans.push({ start, end, type: 'AADHAAR' });
  }
  detect(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, 'PAN');
  detect(/(?<!\d)(?:(?:\+?91)[ \t.-]?)?[6-9](?:[ \t.-]?\d){9}(?!\d)/g, 'PHONE');
  detect(/(?:date\s*of\s*birth|d\.?o\.?b\.?|जन्म\s*तिथि|పుట్టిన\s*తేదీ)\s*[:：-]?\s*([^\n,;|]+)/giu, 'DOB', 1);
  // Consistent separators and calendar-like fields avoid treating a lab range
  // such as 13.0-17.0 as a date and erasing useful clinical values.
  detect(/(?<![\d.])(?:0?[1-9]|[12]\d|3[01])([\/.-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d{2}(?!\d)/g, 'DOB');
  detect(/(?<!\d)(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?!\d)/g, 'DOB');
  detect(/\bpin(?:[ \t-]*code)?[ \t]*[:：-]?[ \t]*([1-9]\d{5})(?!\d)/gi, 'PIN', 1);
  spans.sort((a, b) => a.start - b.start);
  let maskedText = '', pos = 0;
  for (const s of spans) { maskedText += text.slice(pos, s.start) + `[${s.type}]`; pos = s.end; }
  maskedText += text.slice(pos);
  return { maskedText, count: spans.length, spans };
}
