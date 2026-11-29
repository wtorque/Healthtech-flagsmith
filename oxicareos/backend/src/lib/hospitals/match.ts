import type { HospitalRankingWeights } from '../flagsmith/remote-config';
import type { DoctorType } from '../symptom/contract';

/**
 * Nearest-right-doctor ranking for triage (docs/blueprint/project.md §5). Pure functions so the
 * ranking is unit-tested; weights come from the Flagsmith remote config `hospital_ranking_weights`.
 */

export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  hyderabad: { lat: 17.385, lng: 78.4867 },
  secunderabad: { lat: 17.4399, lng: 78.4983 },
};

const SPECIALTY_WORDS: Record<DoctorType, string[]> = {
  general: ['general', 'physician', 'medicine'],
  pediatrician: ['pediatric', 'paediatric', 'child'],
  gynecologist: ['gyn', 'obstet', 'women'],
  ent: ['ent', 'otolaryng', 'ear'],
  skin: ['derma', 'skin'],
  eye: ['ophthal', 'eye'],
  orthopedic: ['ortho', 'bone'],
  dentist: ['dent'],
  psychiatrist: ['psychiat', 'mental'],
  cardiologist: ['cardio', 'heart'],
  gastro: ['gastro'],
  neurologist: ['neuro'],
};

export const SPECIALTY_LABEL: Record<DoctorType, string> = {
  general: 'General Physician', pediatrician: 'Pediatrician', gynecologist: 'Gynecologist', ent: 'ENT Specialist',
  skin: 'Dermatologist', eye: 'Ophthalmologist', orthopedic: 'Orthopedic Specialist', dentist: 'Dentist',
  psychiatrist: 'Psychiatrist', cardiologist: 'Cardiologist', gastro: 'Gastroenterologist', neurologist: 'Neurologist',
};

/** 1 = exact specialty, 0.4 = a general physician (can always see you first), 0 = other. */
export function specialtyMatch(specialization: string, wanted: DoctorType): number {
  const s = specialization.toLowerCase();
  if (SPECIALTY_WORDS[wanted].some((w) => (w === 'ent' ? /\bent\b/.test(s) : s.includes(w)))) return 1;
  if (SPECIALTY_WORDS.general.some((w) => s.includes(w))) return 0.4;
  return 0;
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface DoctorCandidate {
  id: string;
  name: string;
  specialization: string;
  consultationFee: number;
  rating: number;
  nextAvailableSlot: Date | null;
  hospital: { code: string; name: string; address: string; latitude: number; longitude: number; emergencyPhone: string };
}

export interface RankedDoctor extends DoctorCandidate {
  distanceKm: number;
  score: number;
  reasons: string[];
}

export function rankDoctors(
  doctors: DoctorCandidate[],
  origin: { lat: number; lng: number },
  wanted: DoctorType,
  w: HospitalRankingWeights,
  now: Date = new Date(),
  limit = 5,
): RankedDoctor[] {
  const total = w.specialty + w.distance + w.slot || 1;
  const scored = doctors.map((d) => {
    const distanceKm = haversineKm(origin, { lat: d.hospital.latitude, lng: d.hospital.longitude });
    const match = specialtyMatch(d.specialization, wanted);
    const dist = Math.max(0, 1 - distanceKm / w.radius_km);
    const hours = d.nextAvailableSlot ? Math.max(0, (d.nextAvailableSlot.getTime() - now.getTime()) / 3_600_000) : 72;
    const slot = Math.max(0, 1 - hours / 72);
    const score = (w.specialty * match + w.distance * dist + w.slot * slot) / total;
    const reasons: string[] = [];
    if (match === 1) reasons.push(`${SPECIALTY_LABEL[wanted]} match`);
    else if (match > 0) reasons.push('General physician can see you first');
    reasons.push(`${distanceKm.toFixed(1)} km away`);
    if (hours <= 24) reasons.push('Available within 24 h');
    return { ...d, distanceKm: Math.round(distanceKm * 10) / 10, score: Math.round(score * 1000) / 1000, reasons, match };
  });
  // Doctors who cannot help with this problem are dropped; prefer the search radius, widen if empty.
  const relevant = scored.filter((d) => d.match > 0);
  const inRadius = relevant.filter((d) => d.distanceKm <= w.radius_km);
  const pool = inRadius.length ? inRadius : relevant;
  return pool
    .sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm)
    .slice(0, limit)
    .map(({ match: _m, ...rest }) => rest);
}
