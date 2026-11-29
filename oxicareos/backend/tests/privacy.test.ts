import { describe, expect, it } from 'vitest';
import { buildTraits, sanitizeTraits } from '../src/lib/flagsmith/traits';
import { subjectIdFor } from '../src/lib/flagsmith/subject';
import { normalizeVariant } from '../src/lib/experiments/registry';
import { sanitizeProperties } from '../src/lib/experiments/events';
import { screenForEmergency } from '../src/lib/ai/red-flags';
import { detectFileType, pathForKey } from '../src/lib/uploads';

describe('Flagsmith traits', () => {
  it('only the 5 allowlisted, non-sensitive traits survive', () => {
    const traits = sanitizeTraits({
      role: 'patient',
      hospital_id: 'hosp_hyd_01',
      preferred_lang: 'hi',
      auth_method: 'password',
      experiment_cohort: 'real',
      email: 'priya@example.com',
      diagnosis: 'Hypertension',
      patientId: 'HOS-2024-0001',
      platform: 'web',
    });
    expect(Object.keys(traits).sort()).toEqual(['auth_method', 'experiment_cohort', 'hospital_id', 'preferred_lang', 'role']);
  });

  it('drops unknown languages and malformed hospital codes', () => {
    expect(buildTraits({ role: 'DOCTOR', isSynthetic: false, hospitalCode: 'Apollo<script>', preferredLang: 'fr' })).toEqual({
      role: 'doctor',
      auth_method: 'password',
      experiment_cohort: 'real',
    });
    expect(buildTraits({ role: 'GUEST', isSynthetic: true, hospitalCode: 'hosp_hyd_02', preferredLang: 'te' })).toEqual({
      role: 'guest',
      auth_method: 'guest',
      experiment_cohort: 'synthetic',
      hospital_id: 'hosp_hyd_02',
      preferred_lang: 'te',
    });
  });
});

describe('subject pseudonyms', () => {
  it('are stable, distinct and do not contain the user ID', () => {
    const id = '3f0c1f5e-1111-4222-8333-944444444444';
    expect(subjectIdFor(id)).toBe(subjectIdFor(id));
    expect(subjectIdFor(id)).not.toBe(subjectIdFor('another-user'));
    expect(subjectIdFor(id)).toMatch(/^sub_[0-9a-f]{32}$/);
    expect(subjectIdFor(id)).not.toContain(id.slice(0, 8));
  });
});

describe('variant normalisation', () => {
  it('maps Flagsmith values to variants', () => {
    expect(normalizeVariant('A')).toBe('A');
    expect(normalizeVariant('guided')).toBe('B');
    expect(normalizeVariant(' Treatment ')).toBe('B');
    expect(normalizeVariant('C')).toBeNull();
    expect(normalizeVariant(true)).toBeNull();
  });
});

describe('event properties', () => {
  it('drop free text and identifiers', () => {
    expect(
      sanitizeProperties({ category: 'BLOOD', resultCount: 3, title: 'Lipid Profile', results: 'LDL 138', reportId: 'lab_x', surface: 'table' }),
    ).toEqual({ category: 'BLOOD', resultCount: 3, surface: 'table' });
    expect(sanitizeProperties({ category: 'Lipid Profile' })).toBeUndefined();
  });
});

describe('emergency screen', () => {
  it('flags red-flag symptoms', () => {
    expect(screenForEmergency('I have crushing chest pain since an hour').emergency).toBe(true);
    expect(screenForEmergency("I can't breathe properly").categories).toContain('breathing');
    expect(screenForEmergency('I want to end my life').categories).toContain('self_harm');
  });
  it('does not flag routine questions', () => {
    expect(screenForEmergency('What does LDL mean in my lipid report?').emergency).toBe(false);
  });
});

describe('uploads', () => {
  it('detects real file types from magic bytes', () => {
    expect(detectFileType(Buffer.from('%PDF-1.4\n...'))?.mime).toBe('application/pdf');
    expect(detectFileType(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
  });
  it('rejects path traversal in storage keys', () => {
    expect(() => pathForKey('../../.env')).toThrow();
  });
});
