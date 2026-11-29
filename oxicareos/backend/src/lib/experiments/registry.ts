import { FeatureName } from '../flagsmith/features';

export type Variant = 'A' | 'B';

export interface ExperimentDefinition {
  key: string;
  /** Bump when the variants or metrics change; results are never mixed across versions. */
  version: number;
  featureName: FeatureName;
  name: string;
  hypothesis: string;
  control: Variant;
  variants: Record<Variant, { label: string; description: string }>;
  eligibleRoles: string[];
  primaryEvent: string;
  /** Events the browser may report. */
  clientEvents: readonly string[];
  /** Events only the server records (from observed API behaviour). */
  serverEvents: readonly string[];
  /** Exposed subjects per variant required before any result is interpreted. */
  minSamplePerVariant: number;
}

export const REPORT_ACCESS_EXPERIMENT: ExperimentDefinition = {
  key: 'patient_report_access_experiment',
  version: 1,
  featureName: 'patient_report_access_experiment',
  name: 'Patient report access',
  hypothesis:
    'An improved guided report-access experience will increase the percentage of patients who successfully access their medical reports.',
  control: 'A',
  variants: {
    A: { label: 'Traditional', description: 'Existing flat report table, standard navigation, open from the row.' },
    B: {
      label: 'Guided',
      description:
        'Guided discovery: reports grouped by category, availability indicators, search, new-report highlights and one-step inline access.',
    },
  },
  eligibleRoles: ['PATIENT'],
  primaryEvent: 'report_access_completed',
  clientEvents: ['exposure', 'report_list_viewed', 'report_search_used', 'report_access_started', 'report_access_failed'],
  serverEvents: ['report_access_completed', 'report_access_failed'],
  minSamplePerVariant: 30,
};

/**
 * Guest experiment: which booking call-to-action after triage gets more consented bookings.
 * Guests are identified by an anonymous per-tab id (anon_<uuid>), HMAC-pseudonymised like users.
 */
export const TRIAGE_CTA_EXPERIMENT: ExperimentDefinition = {
  key: 'triage_handoff_cta_experiment',
  version: 1,
  featureName: 'triage_handoff_cta_experiment',
  name: 'Triage hand-off call-to-action',
  hypothesis:
    'Telling guests their symptom summary will be shared with the doctor ("Share summary & book") will increase consented bookings compared with a plain "Book nearest doctor".',
  control: 'A',
  variants: {
    A: { label: 'Book nearest', description: 'Button: "Book nearest doctor".' },
    B: { label: 'Share & book', description: 'Button: "Share my summary & book", with a line on what is shared.' },
  },
  eligibleRoles: ['GUEST'],
  primaryEvent: 'triage_booking_confirmed',
  clientEvents: ['exposure', 'triage_cta_clicked'],
  serverEvents: ['triage_booking_confirmed'],
  minSamplePerVariant: 30,
};

export const EXPERIMENTS: Record<string, ExperimentDefinition> = {
  [REPORT_ACCESS_EXPERIMENT.key]: REPORT_ACCESS_EXPERIMENT,
  [TRIAGE_CTA_EXPERIMENT.key]: TRIAGE_CTA_EXPERIMENT,
};

export function getExperiment(key: string): ExperimentDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(EXPERIMENTS, key) ? EXPERIMENTS[key] : undefined;
}

/**
 * Maps the value Flagsmith returns for the multivariate flag to a variant.
 * Accepts the variant letter or a descriptive value so the dashboard config is forgiving.
 */
export function normalizeVariant(raw: unknown): Variant | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'a' || v === 'control' || v === 'traditional' || v === 'book_nearest') return 'A';
  if (v === 'b' || v === 'treatment' || v === 'guided' || v === 'share_and_book') return 'B';
  return null;
}
