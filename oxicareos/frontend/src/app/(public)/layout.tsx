import type { Metadata } from "next";
import Link from "next/link";
import { HeartPulse } from "lucide-react";

export const metadata: Metadata = {
  title: "Symptom check",
  description: "Tell us your symptoms. OxiCareOS helps you see how urgent it is and which doctor to meet.",
};

/** Public pages (no account). Plain solid chrome; content on solid surfaces. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-app text-fg">
      <header className="sticky top-0 z-20 border-b border-sep bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/symptom-check" className="flex items-center gap-2 font-semibold text-fg">
            <HeartPulse size={20} className="text-accent" aria-hidden />
            OxiCareOS
          </Link>
          <Link href="/login" className="text-callout font-medium text-accent-fg hover:underline">
            Sign in
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}
