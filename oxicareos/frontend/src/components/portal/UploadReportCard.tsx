"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { portalApi } from "@/lib/api";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { REPORT_CATEGORY_LABELS, type ReportCategory } from "@/types/portal";

const UPLOAD_CATEGORIES: ReportCategory[] = ["BLOOD", "IMAGING", "CARDIAC", "URINE", "DISCHARGE", "PRESCRIPTION", "OTHER"];
const MAX_BYTES = 5 * 1024 * 1024;

/** Upload an earlier report (PDF/PNG/JPEG ≤ 5 MB). The server re-validates type and size. */
export function UploadReportCard({ onUploaded }: { onUploaded: () => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return setError("Choose a file to upload.");
    if (file.size > MAX_BYTES) return setError("File is larger than 5 MB.");
    if (!["application/pdf", "image/png", "image/jpeg"].includes(file.type)) return setError("Only PDF, PNG or JPEG files are accepted.");
    setBusy(true);
    try {
      await portalApi.uploadReport(form);
      toast("success", "Report uploaded");
      setOpen(false);
      onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Upload size={15} /> Upload a previous report
      </Button>
    );
  }

  return (
    <form onSubmit={submit} className="card" style={{ padding: 20, display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", alignItems: "end" }}>
      <div>
        <label className="label" htmlFor="upload-title">Report name</label>
        <input id="upload-title" name="title" className="input" required minLength={2} maxLength={120} placeholder="e.g. Blood test, Apollo 2025" />
      </div>
      <div>
        <label className="label" htmlFor="upload-category">Type</label>
        <select id="upload-category" name="category" className="input" defaultValue="OTHER">
          {UPLOAD_CATEGORIES.map((c) => <option key={c} value={c}>{REPORT_CATEGORY_LABELS[c]}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="upload-date">Report date</label>
        <input id="upload-date" name="reportDate" type="date" className="input" max={new Date().toISOString().slice(0, 10)} />
      </div>
      <div>
        <label className="label" htmlFor="upload-file">File (PDF, PNG, JPEG · max 5 MB)</label>
        <input id="upload-file" ref={fileRef} name="file" type="file" accept="application/pdf,image/png,image/jpeg" className="input" required />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button type="submit" loading={busy}>Upload</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {error && <p role="alert" style={{ gridColumn: "1 / -1", fontSize: 13, color: "var(--error)" }}>{error}</p>}
    </form>
  );
}
