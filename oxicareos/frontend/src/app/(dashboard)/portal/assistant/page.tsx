"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Send, Plus, Sparkles, RotateCcw, Plug } from "lucide-react";
import { PageHeader, Skeleton, Card, Button, EmptyState, Spinner } from "@/components/ui";
import { ApiError, portalApi } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { formatDate } from "@/lib/utils";
import { EmergencyBanner, ErrorCard, Notice } from "@/components/portal/common";

interface Message { id: string; role: "USER" | "ASSISTANT" | "SYSTEM"; content: string; emergencyFlag: boolean; createdAt: string }
interface Conversation { id: string; title: string | null; updatedAt: string }
interface Status { configured: boolean; consent: { assistant: boolean; reportContext: boolean } }

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "not_configured" }
  | { kind: "failed"; message: string; retry: { content: string; messageId: string } };

function ConsentGate({ onGranted }: { onGranted: () => void }) {
  const [withReports, setWithReports] = useState(false);
  const [busy, setBusy] = useState(false);
  const agree = async () => {
    setBusy(true);
    try {
      await portalApi.setConsent("AI_ASSISTANT", true);
      if (withReports) await portalApi.setConsent("AI_REPORT_CONTEXT", true);
      onGranted();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div style={{ maxWidth: 640, display: "grid", gap: 14 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700, color: "var(--text-primary)" }}>Before you start</h2>
        <ul style={{ fontSize: 14, color: "var(--text-secondary)", lineHeight: 1.7, paddingLeft: 18 }}>
          <li>The assistant explains health information in plain language. It <strong>does not diagnose, prescribe or change your treatment</strong>.</li>
          <li>Always confirm decisions with your doctor. In an emergency call <strong>112</strong> or <strong>108</strong>.</li>
          <li>Your questions are processed by the OxicareOS AI assistant service. Your name and patient ID are not sent.</li>
        </ul>
        <label style={{ display: "flex", gap: 10, fontSize: 13, color: "var(--text-secondary)" }}>
          <input type="checkbox" checked={withReports} onChange={(e) => setWithReports(e.target.checked)} />
          Also let the assistant read my completed lab results so it can explain them (optional, can be changed later).
        </label>
        <div><Button onClick={agree} loading={busy}>I understand, continue</Button></div>
      </div>
    </Card>
  );
}

export default function AssistantPage() {
  const { enabled, loading: flagsLoading } = useFeature("patient_ai_assistant");
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [send, setSend] = useState<SendState>({ kind: "idle" });
  const bottom = useRef<HTMLDivElement>(null);

  const loadStatus = useCallback(async () => {
    setError("");
    try {
      setStatus((await portalApi.aiStatus()).data as Status);
      setConversations(((await portalApi.aiConversations()).data as Conversation[]) ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The assistant is unavailable.");
    }
  }, []);

  useEffect(() => {
    if (enabled) void loadStatus(); // eslint-disable-line react-hooks/set-state-in-effect -- initial data load
  }, [enabled, loadStatus]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, send]);

  const openConversation = async (id: string) => {
    setActiveId(id);
    setSend({ kind: "idle" });
    const res = await portalApi.aiConversation(id);
    setMessages((res.data as { messages: Message[] }).messages);
  };

  const newConversation = async () => {
    const res = await portalApi.aiCreateConversation();
    const c = res.data as Conversation;
    setConversations((list) => [c, ...list]);
    setActiveId(c.id);
    setMessages([]);
    setSend({ kind: "idle" });
    return c.id;
  };

  const submit = async (content: string, retryOfMessageId?: string) => {
    if (!content.trim()) return;
    const id = activeId ?? (await newConversation());
    setSend({ kind: "sending" });
    if (!retryOfMessageId) setDraft("");
    try {
      const res = await portalApi.aiSend(id, content, retryOfMessageId);
      const data = res.data as { userMessage: Message; replies: Message[] };
      setMessages((m) => [...m.filter((x) => x.id !== data.userMessage.id), data.userMessage, ...data.replies]);
      setSend({ kind: "idle" });
    } catch (e) {
      const userMessage = e instanceof ApiError ? (e.data as { userMessage?: Message } | undefined)?.userMessage : undefined;
      if (userMessage) setMessages((m) => [...m.filter((x) => x.id !== userMessage.id), userMessage]);
      if (e instanceof ApiError && e.code === "AI_NOT_CONFIGURED") setSend({ kind: "not_configured" });
      else
        setSend({
          kind: "failed",
          message: e instanceof Error ? e.message : "Something went wrong.",
          retry: { content, messageId: userMessage?.id ?? "" },
        });
    }
  };

  if (flagsLoading) return <Skeleton height={300} borderRadius={16} />;
  if (!enabled) {
    return (
      <Card>
        <EmptyState icon="✨" title="AI assistant isn't available yet" description="This feature is being rolled out gradually. Your care team is always available through appointments." action={<Link href="/portal/appointments" className="btn btn-secondary btn-sm">Request a consultation</Link>} />
      </Card>
    );
  }
  if (error) return <ErrorCard message={error} onRetry={loadStatus} />;
  if (!status) return <Skeleton height={300} borderRadius={16} />;
  if (!status.consent.assistant) return <ConsentGate onGranted={loadStatus} />;

  return (
    <div className="animate-fadeIn" style={{ display: "grid", gap: 16 }}>
      <PageHeader title="AI health assistant" subtitle="Plain-language explanations. Not a diagnosis — your doctor makes clinical decisions." />
      {!status.configured && (
        <Notice>
          <Plug size={14} style={{ display: "inline", marginRight: 4 }} aria-hidden />
          <strong>Integration pending.</strong> The external AI assistant service is not connected to this environment yet, so no answers are generated. Your messages are saved, and emergency guidance still works.
        </Notice>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(200px, 260px) 1fr", gap: 16, minHeight: 480 }}>
        <Card padding="12px">
          <Button size="sm" variant="secondary" onClick={newConversation} style={{ width: "100%", marginBottom: 10 }}><Plus size={14} /> New conversation</Button>
          {conversations.length === 0 && <p style={{ fontSize: 12.5, color: "var(--text-tertiary)", padding: 8 }}>No conversations yet.</p>}
          {conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => openConversation(c.id)}
              className={`nav-item ${activeId === c.id ? "active" : ""}`}
              style={{ width: "100%", textAlign: "left", border: "none", background: activeId === c.id ? undefined : "transparent", cursor: "pointer", display: "block" }}
            >
              <div style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.title ?? "Conversation"}</div>
              <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>{formatDate(c.updatedAt)}</div>
            </button>
          ))}
        </Card>

        <Card padding="0">
          <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 480 }}>
            <div style={{ flex: 1, overflowY: "auto", padding: 20, display: "grid", gap: 12, alignContent: "start", maxHeight: 560 }} aria-live="polite">
              {messages.length === 0 && send.kind === "idle" && (
                <div style={{ textAlign: "center", padding: "40px 10px", color: "var(--text-tertiary)", fontSize: 14 }}>
                  <Sparkles size={22} style={{ color: "var(--primary)", marginBottom: 8 }} aria-hidden />
                  <div>Try: “What does LDL cholesterol mean?” or “How should I prepare for a lipid test?”</div>
                </div>
              )}
              {messages.map((m) =>
                m.role === "SYSTEM" ? (
                  <EmergencyBanner key={m.id} guidance={m.content} />
                ) : (
                  <div key={m.id} style={{ justifySelf: m.role === "USER" ? "end" : "start", maxWidth: "80%" }}>
                    {m.role === "ASSISTANT" && <div style={{ fontSize: 11, color: "var(--text-tertiary)", marginBottom: 4 }}>AI-generated · not medical advice</div>}
                    <div style={{ padding: "10px 14px", borderRadius: 14, fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", background: m.role === "USER" ? "var(--primary)" : "var(--surface-3)", color: m.role === "USER" ? "#fff" : "var(--text-primary)" }}>
                      {m.content}
                    </div>
                  </div>
                ),
              )}
              {send.kind === "sending" && <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "var(--text-tertiary)" }}><Spinner size={16} /> Thinking…</div>}
              {send.kind === "not_configured" && <Notice>Message saved. The assistant service isn&apos;t connected yet, so there is no reply.</Notice>}
              {send.kind === "failed" && (
                <div role="alert" style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, color: "var(--error)" }}>
                  {send.message}
                  <Button size="sm" variant="secondary" onClick={() => submit(send.retry.content, send.retry.messageId || undefined)}><RotateCcw size={13} /> Retry</Button>
                </div>
              )}
              <div ref={bottom} />
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit(draft);
              }}
              style={{ display: "flex", gap: 8, padding: 14, borderTop: "1px solid var(--border-subtle)" }}
            >
              <label htmlFor="ai-input" className="sr-only">Message</label>
              <input id="ai-input" className="input" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} placeholder="Ask about your health or reports…" disabled={send.kind === "sending"} />
              <Button type="submit" disabled={!draft.trim() || send.kind === "sending"} aria-label="Send"><Send size={15} /></Button>
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
}
