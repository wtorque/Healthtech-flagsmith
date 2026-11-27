import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, FileUp, Info, Minus, ShieldCheck, TrendingDown, TrendingUp, AlertTriangle } from 'lucide-react';
import { useFlags } from '@flagsmith/flagsmith/react';
import { dictionaries, type Lang, type ErrorKey } from '@/lib/i18n';
import { readFile } from '@/lib/read-file';
import { parseLabRows, compareReports, summarize, type Comparison, type CompareResult, type Trend } from '@/lib/compare';
import { SAMPLE_REPORT, SAMPLE_REPORT_AFTER } from '@/lib/samples';
import { FLAG } from '@/lib/flags';
import { APP_NAME } from '@/lib/brand';

const card = 'rounded-[1.25rem] border border-card-border bg-card shadow-[0_1px_0_hsl(42_26%_82%),0_12px_30px_-18px_hsl(168_40%_20%/.35)]';
const btnPrimary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-lg font-semibold text-primary-foreground transition-transform active:scale-[.98] hover:brightness-110 disabled:opacity-50';
const btnSecondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-accent/30 bg-secondary px-4 text-base font-semibold text-secondary-foreground hover:border-accent/60 disabled:opacity-50';

const TREND_STYLE: Record<Trend, string> = {
  better: 'bg-[#E2F1E6] text-[#1D6B3A]',
  same: 'bg-[#E1ECF7] text-[#1E4E86]',
  worse: 'bg-[#FBE4DD] text-[#A3361B]',
};
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const rangeText = (c: Comparison) => {
  const { low, high } = c.after;
  if (low !== null && high !== null) return `${fmt(low)}–${fmt(high)}`;
  return high !== null ? `< ${fmt(high)}` : low !== null ? `> ${fmt(low)}` : '';
};

function ReportBox({ label, value, onChange, onFile, busy, testId, chooseLabel }: {
  label: string; value: string; onChange: (v: string) => void; onFile: (f: File | undefined) => void;
  busy: boolean; testId: string; chooseLabel: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className={`${card} p-4`}>
      <label htmlFor={testId} className="text-lg font-bold">{label}</label>
      <textarea id={testId} data-testid={testId} value={value} maxLength={30000} spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 min-h-[14rem] w-full rounded-2xl border-2 border-input bg-background p-3 font-mono text-[0.9rem] leading-relaxed outline-none focus:border-accent" />
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" className="hidden"
        data-testid={`${testId}-file`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <button className={`${btnSecondary} mt-3`} disabled={busy} onClick={() => fileRef.current?.click()}>
        <FileUp className="h-5 w-5" />{chooseLabel}
      </button>
    </div>
  );
}

export default function ComparePage() {
  const [lang, setLang] = useState<Lang>('en');
  const t = dictionaries[lang];
  const flags = useFlags([FLAG.compare]);
  const available = flags[FLAG.compare]?.enabled === true;
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [result, setResult] = useState<CompareResult | null>(null);

  const load = async (file: File | undefined, set: (v: string) => void) => {
    if (!file) return;
    setError(null); setBusy(true);
    try { set(await readFile(file, () => {})); setResult(null); }
    catch (e) {
      const m = e instanceof Error ? e.message : '';
      setError((['PDF_NO_TEXT', 'PDF_TOO_LONG', 'FILE_TYPE', 'FILE_TOO_LARGE', 'OCR_FAILED'] as string[]).includes(m) ? (m as ErrorKey) : 'generic');
    } finally { setBusy(false); }
  };
  const run = () => setResult(compareReports(parseLabRows(before), parseLabRows(after)));
  const summary = result ? summarize(result) : null;

  return (
    <div className="relative z-10 min-h-[100dvh]">
      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <a href="#" className="flex items-center gap-2.5" data-testid="link-home">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary text-primary-foreground"><ShieldCheck className="h-6 w-6" /></div>
            <div className="font-display text-2xl font-bold leading-none text-primary">{APP_NAME}</div>
          </a>
          <div role="radiogroup" aria-label={t.languageLabel} className="flex rounded-2xl border-2 border-border bg-card p-1">
            {(['en', 'hi', 'te'] as Lang[]).map((l) => (
              <button key={l} role="radio" aria-checked={lang === l} onClick={() => setLang(l)} data-testid={`button-lang-${l}`}
                className={`min-h-11 rounded-xl px-3.5 text-base font-semibold ${lang === l ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-muted'}`}>
                {dictionaries[l].langName}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 pb-16 pt-6">
        <a href="#" className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-primary"><ArrowLeft className="h-5 w-5" />{t.compareBack}</a>
        <h1 className="font-display text-[2rem] font-bold leading-tight md:text-5xl">{t.compareTitle}</h1>

        {!available ? (
          <p className={`${card} p-5 text-lg font-semibold`} data-testid="compare-unavailable">{t.compareUnavailable}</p>
        ) : (
          <>
            <p className="max-w-2xl text-lg text-muted-foreground">{t.compareIntro}</p>
            <div className="grid gap-4 md:grid-cols-2">
              <ReportBox label={t.earlierReport} value={before} onChange={(v) => { setBefore(v); setResult(null); }} busy={busy}
                onFile={(f) => load(f, setBefore)} testId="input-before" chooseLabel={t.chooseFile} />
              <ReportBox label={t.newerReport} value={after} onChange={(v) => { setAfter(v); setResult(null); }} busy={busy}
                onFile={(f) => load(f, setAfter)} testId="input-after" chooseLabel={t.chooseFile} />
            </div>
            {error && (
              <div role="alert" className="flex gap-3 rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-4 text-lg text-[#7A4E00]">
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0" />{t.errors[error]}
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row">
              <button className={btnPrimary} disabled={busy || !before.trim() || !after.trim()} onClick={run} data-testid="button-compare">
                {t.compareRun}<ArrowRight className="h-6 w-6" />
              </button>
              <button className={btnSecondary} onClick={() => { setBefore(SAMPLE_REPORT); setAfter(SAMPLE_REPORT_AFTER); setResult(null); }} data-testid="button-compare-sample">
                {t.compareSample}
              </button>
            </div>

            {result && summary && (
              result.rows.length === 0 ? (
                <p role="alert" className={`${card} p-5 text-lg font-semibold`} data-testid="compare-empty">{t.compareNothing}</p>
              ) : (
                <section className="space-y-4" data-testid="compare-result">
                  <div className={`${card} p-5`} data-testid="compare-summary" data-advice={summary.needsDoctor ? 'doctor' : 'mention'}>
                    <p className="text-xl font-bold">{t.compareCounts(summary.better, summary.same, summary.worse)}</p>
                    <p className="mt-2 text-lg">{summary.needsDoctor ? t.compareDoctor : t.compareMention}</p>
                  </div>
                  <ul className={`${card} divide-y divide-border p-2`}>
                    {result.rows.map((c) => {
                      const Icon = c.trend === 'better' ? TrendingDown : c.trend === 'worse' ? TrendingUp : Minus;
                      return (
                        <li key={c.key} className="p-3" data-testid="compare-row" data-trend={c.trend}>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-lg font-bold">{c.name}</span>
                            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-base font-bold ${TREND_STYLE[c.trend]}`}>
                              <Icon className="h-4 w-4" />{t.trend[c.trend]}
                            </span>
                          </div>
                          <div className="mt-1 text-base">
                            <span className="font-mono">{fmt(c.before.value)}</span> → <b className="font-mono">{fmt(c.after.value)}</b> {c.after.unit}
                            {c.afterStatus && <span className="ml-2 text-muted-foreground">({t.status[c.afterStatus]})</span>}
                          </div>
                          {rangeText(c) && <div className="text-sm text-muted-foreground">{t.range}: <span className="font-mono">{rangeText(c)}</span></div>}
                        </li>
                      );
                    })}
                  </ul>
                  {result.skipped > 0 && <p className="text-base text-muted-foreground">{t.compareSkipped(result.skipped)}</p>}
                  <p className="flex gap-2 rounded-2xl border-2 border-accent/30 bg-secondary p-4 text-lg font-semibold text-secondary-foreground">
                    <Info className="mt-1 h-5 w-5 shrink-0" />{t.compareNote} {t.disclaimer}
                  </p>
                </section>
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}
