import { redirect } from "next/navigation";

/** The public front door is the guest symptom check; staff and patients sign in from its header. */
export default function HomePage() {
  redirect("/triage");
}
