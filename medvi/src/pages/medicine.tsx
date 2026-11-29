// Medicine safety check on its own, used when OxiCareOS sends medicine names. Everything runs in the
// browser from the local reference files, so it keeps working while AI is paused.
import { useEffect, useMemo, useState } from 'react';
import { dictionaries, type Lang } from '@/lib/i18n';
import { loadReference, loadMedicineIndex, detectMedicines, checkInteractions, referenceEmpty, type MedicineIndex } from '@/lib/medicine-safety';
import { BookDoctorButton } from '@/components/book-doctor-button';
import { SafetySection } from '@/pages/home';
import { asPrescriptionLines, namesFrom } from '@/lib/medicine-lines';

type Reference = Awaited<ReturnType<typeof loadReference>>;

export default function MedicinePage({ drugs }: { drugs: string[] }) {
  const [lang, setLang] = useState<Lang>('en');
  const t = dictionaries[lang];
  const [text, setText] = useState(drugs.join('\n'));
  const [ref, setRef] = useState<Reference | null>(null);
  const [refState, setRefState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const [index, setIndex] = useState<MedicineIndex | null>(null);

  useEffect(() => {
    let alive = true;
    loadReference().then((r) => { if (alive) { setRef(r); setRefState('ok'); } }).catch(() => { if (alive) setRefState('failed'); });
    loadMedicineIndex().then((i) => { if (alive && i) setIndex(i); });
    return () => { alive = false; };
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const names = useMemo(() => namesFrom(text), [text]);
  const medicines = useMemo(() => (ref ? detectMedicines(asPrescriptionLines(names), ref, index) : []), [names, ref, index]);
  // Unmatched names are listed separately above, never among the recognised medicines.
  const recognised = useMemo(() => medicines.filter((m) => m.generic), [medicines]);
  const interactions = useMemo(() => (ref && recognised.length > 1 ? checkInteractions(recognised, ref) : []), [recognised, ref]);
  // Say plainly which names were not matched, so silence is never read as "checked and fine".
  const unknown = useMemo(
    () => (ref ? names.filter((n) => !detectMedicines(asPrescriptionLines([n]), ref, index).some((m) => m.generic)) : []),
    [names, ref, index],
  );

  return (
    <div className="relative z-10 min-h-[100dvh]">
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-16 pt-4 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-3xl font-extrabold">{t.medicineCheck.title}</h1>
          <div role="radiogroup" aria-label={t.languageLabel} className="flex gap-0.5 rounded-full bg-muted p-1">
            {(['en', 'hi', 'te'] as Lang[]).map((l) => (
              <button key={l} role="radio" aria-checked={lang === l} onClick={() => setLang(l)} data-testid={`button-lang-${l}`}
                className={`min-h-11 rounded-full px-4 text-base font-semibold ${lang === l ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-card'}`}>
                {dictionaries[l].langName}
              </button>
            ))}
          </div>
        </div>
        <p className="text-lg text-muted-foreground">{t.medicineCheck.hint}</p>
        <label htmlFor="drug-list" className="block text-base font-semibold">{t.medicineCheck.label}</label>
        <textarea id="drug-list" data-testid="input-drugs" value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={1500} spellCheck={false}
          className="w-full rounded-2xl border-2 border-input bg-background p-4 text-lg outline-none focus:border-accent" />
        {unknown.length > 0 && (
          <p role="status" data-testid="text-unrecognised" className="rounded-2xl border-2 border-[#E9C27A] bg-[#FFF1D6] p-4 text-lg font-semibold text-[#7A4E00]">
            {t.medicineCheck.unrecognised} {unknown.join(', ')}
          </p>
        )}
        <SafetySection t={t} lang={lang} refState={refState} refIsEmpty={ref ? referenceEmpty(ref) : true} medicines={recognised} interactions={interactions} explanations={[]} />
        <BookDoctorButton label={t.bookDoctor} />
        <p className="text-center text-base text-muted-foreground">{t.disclaimer}</p>
      </main>
    </div>
  );
}
