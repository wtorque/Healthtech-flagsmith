// "Book Nearest Doctor on OxiCareOS", released with the `release_hospital_dashboard` flag.
import { Stethoscope } from 'lucide-react';
import { useFlags } from '@flagsmith/flagsmith/react';
import { FLAG } from '@/lib/flags';
import { openOxiCareBooking, type BookingUrgency } from '@/hooks/useOxiCareBridge';

export function BookDoctorButton({ label, urgency = 'tier2' }: { label: string; urgency?: BookingUrgency }) {
  const flags = useFlags([FLAG.dashboard]);
  if (flags[FLAG.dashboard]?.enabled !== true) return null;
  return (
    <button type="button" onClick={() => openOxiCareBooking(urgency)} data-testid="button-book-oxicare"
      className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-7 text-lg font-semibold text-primary-foreground print:hidden">
      <Stethoscope className="h-6 w-6" />{label}
    </button>
  );
}
