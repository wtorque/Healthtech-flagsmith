/**
 * Removes direct identifiers from text before it is sent to any AI provider.
 *
 * Lab staff sometimes paste report headers ("Name: …, UHID: …, Ph: …") into results, and
 * patients type their own details into chat. The model never needs them, so they are
 * replaced with neutral placeholders. Lab values (e.g. "LDL 138 mg/dL") are left intact:
 * only 10+ digit runs, emails and the patient's own known identifiers are touched.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Phone / Aadhaar / long ID shapes only, so space-separated lab values ("138 42 160") survive:
// 10+ contiguous digits, +91 numbers, 5-5 and 3-3-4 phone groupings, 4-4-4 Aadhaar.
const PHONE_OR_LONG_ID =
  /(?:\+\d{1,3}[\s-]?)?\b\d{10,}\b|\+\d{1,3}[\s-]?\d{5}[\s-]?\d{5}\b|\b\d{5}[\s-]\d{5}\b|\b\d{3}[\s-]\d{3}[\s-]\d{4}\b|\b\d{4}\s\d{4}\s\d{4}\b/g;
// Common hospital ID formats such as HOS-2024-0001, UHID/MRN labels with a value.
const RECORD_ID = /\b(?:HOS|UHID|MRN|IPD|OPD|PID)[\s:#-]*[A-Z0-9-]{3,}\b/gi;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface KnownIdentifiers {
  names?: (string | null | undefined)[];
  values?: (string | null | undefined)[]; // phone, email, patient ID…
}

export function redactIdentifiers(text: string, known: KnownIdentifiers = {}): string {
  let out = text;
  for (const v of known.values ?? []) {
    if (v && v.trim().length >= 4) out = out.replace(new RegExp(escapeRegExp(v.trim()), 'gi'), '[redacted]');
  }
  for (const n of known.names ?? []) {
    if (n && n.trim().length >= 3) out = out.replace(new RegExp(`\\b${escapeRegExp(n.trim())}\\b`, 'gi'), '[name]');
  }
  return out.replace(EMAIL, '[email]').replace(RECORD_ID, '[id]').replace(PHONE_OR_LONG_ID, '[number]');
}
