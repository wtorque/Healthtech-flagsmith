"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, MessageSquare, Plus, Search, Send } from "lucide-react";
import { chatApi } from "@/lib/api";
import { getSessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Button, Card, Sheet } from "@/ui";
import { PageHeader, Skeleton } from "@/components/ui";
import { ErrorCard } from "@/components/portal/common";

// Internal staff messaging. Messages are stored by the hospital API and visible to the
// conversation's participants; this page makes no claim about end-to-end encryption.

interface ChatUser {
  id: string;
  email: string;
  role: string;
  profile?: { firstName: string; lastName: string; avatar?: string | null } | null;
}

interface Conversation {
  id: string;
  type: string;
  title?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  participants: Array<{ user: ChatUser }>;
}

interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  messageType: string;
  createdAt: string;
  sender?: ChatUser;
}

const REFRESH_MS = 15_000;
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const userName = (u?: ChatUser | null) =>
  u?.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : (u?.email ?? "Unknown user");
const roleLabel = (role: string) => role.replace(/_/g, " ").toLowerCase();
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-tint font-bold text-accent-fg", className)}
    >
      {name.charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export default function ChatPage() {
  const [meId, setMeId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [convError, setConvError] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [msgError, setMsgError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [filter, setFilter] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const activeRef = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMeId(getSessionUser()?.id ?? null); // eslint-disable-line react-hooks/set-state-in-effect -- session lives in localStorage
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await chatApi.conversations();
      setConversations((res.data as Conversation[]) ?? []);
      setConvError("");
    } catch (e) {
      setConvError(errText(e, "Could not load conversations."));
    }
  }, []);

  const loadMessages = useCallback(async (conversationId: string) => {
    try {
      const res = await chatApi.messages(conversationId);
      // Ignore a response for a conversation the user has already left.
      if (activeRef.current !== conversationId) return;
      setMessages((res.data as ChatMessage[]) ?? []);
      setMsgError("");
      void chatApi.markRead(conversationId).catch(() => {});
    } catch (e) {
      if (activeRef.current === conversationId) setMsgError(errText(e, "Could not load messages."));
    }
  }, []);

  useEffect(() => {
    void loadConversations(); // eslint-disable-line react-hooks/set-state-in-effect -- initial load
  }, [loadConversations]);

  useEffect(() => {
    activeRef.current = activeId;
    if (!activeId) return;
    setMessages(null); // eslint-disable-line react-hooks/set-state-in-effect -- reset thread when switching
    setMsgError("");
    setSendError("");
    setDraft(""); // never carry an unsent message over to another recipient
    void loadMessages(activeId);
  }, [activeId, loadMessages]);

  // Light polling keeps threads current without a socket connection; paused in background tabs.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadConversations();
      if (activeRef.current) void loadMessages(activeRef.current);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [loadConversations, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const partnerName = useCallback(
    (conv: Conversation) => {
      if (conv.title) return conv.title;
      const others = conv.participants.filter((p) => p.user && p.user.id !== meId);
      if (others.length === 0) return "Just you";
      return others.map((p) => userName(p.user)).join(", ");
    },
    [meId],
  );

  const visibleConversations = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!conversations || !q) return conversations ?? [];
    return conversations.filter((c) => {
      const haystack = [partnerName(c), c.lastMessage ?? "", ...c.participants.map((p) => p.user?.email ?? "")].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [conversations, filter, partnerName]);

  const active = conversations?.find((c) => c.id === activeId) ?? null;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !activeId || sending) return;
    setSending(true);
    setSendError("");
    try {
      const res = await chatApi.send(activeId, content);
      setDraft("");
      if (activeRef.current === activeId) setMessages((prev) => [...(prev ?? []), res.data as ChatMessage]);
      void loadConversations();
    } catch (err) {
      setSendError(errText(err, "Message not sent. Try again."));
    } finally {
      setSending(false);
    }
  };

  const onStarted = (conv: Conversation) => {
    setPickerOpen(false);
    setConversations((prev) => (prev?.some((c) => c.id === conv.id) ? prev : [conv, ...(prev ?? [])]));
    setActiveId(conv.id);
    void loadConversations();
  };

  return (
    <div className="animate-fadeIn grid gap-4">
      <PageHeader
        title="Messages"
        subtitle="Internal messages between hospital staff."
        actions={
          <Button size="sm" onClick={() => setPickerOpen(true)}>
            <Plus size={16} aria-hidden /> New message
          </Button>
        }
      />

      {convError && !conversations && <ErrorCard message={convError} onRetry={loadConversations} />}

      <Card padded={false} className="grid min-h-[60dvh] overflow-hidden md:h-[calc(100dvh-220px)] md:grid-cols-[minmax(260px,320px)_1fr]">
        {/* Conversation list */}
        <div className={cn("flex min-h-0 flex-col border-sep md:border-r-[0.5px]", activeId && "hidden md:flex")}>
          <div className="border-b-[0.5px] border-sep p-3">
            <label htmlFor="chat-filter" className="sr-only">Search conversations</label>
            <div className="flex items-center gap-2 rounded-sm bg-surface-2 px-3">
              <Search size={16} className="shrink-0 text-fg-3" aria-hidden />
              <input
                id="chat-filter"
                type="search"
                placeholder="Search conversations"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="min-h-[40px] w-full bg-transparent text-callout text-fg outline-none placeholder:text-fg-3"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {!conversations ? (
              convError ? (
                <p className="p-4 text-footnote text-fg-3">Conversations unavailable.</p>
              ) : (
                <div className="grid gap-2 p-3" aria-busy="true" aria-label="Loading conversations">
                  <Skeleton height={56} />
                  <Skeleton height={56} />
                  <Skeleton height={56} />
                </div>
              )
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center text-footnote text-fg-3">
                <MessageSquare size={28} className="mx-auto mb-2 opacity-50" aria-hidden />
                No conversations yet. Use “New message” to start one.
              </div>
            ) : visibleConversations.length === 0 ? (
              <p className="p-4 text-footnote text-fg-3">No conversations match “{filter}”.</p>
            ) : (
              <ul aria-label="Conversations">
                {visibleConversations.map((conv) => {
                  const title = partnerName(conv);
                  const selected = conv.id === activeId;
                  return (
                    <li key={conv.id}>
                      <button
                        type="button"
                        onClick={() => setActiveId(conv.id)}
                        aria-current={selected ? "true" : undefined}
                        className={cn(
                          "flex w-full items-center gap-3 border-b-[0.5px] border-sep px-4 py-3 text-left transition-colors duration-[120ms] hover:bg-surface-2",
                          selected && "bg-accent-tint hover:bg-accent-tint",
                        )}
                      >
                        <Avatar name={title} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={cn("truncate text-callout font-semibold", selected ? "text-accent-fg" : "text-fg")}>{title}</span>
                            {conv.lastMessageAt && <span className="shrink-0 text-caption text-fg-3">{time(conv.lastMessageAt)}</span>}
                          </span>
                          <span className="block truncate text-footnote text-fg-3">{conv.lastMessage || "No messages yet"}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Thread */}
        <div className={cn("min-h-0 flex-col", activeId ? "flex" : "hidden md:flex")}>
          {active ? (
            <>
              <div className="flex items-center gap-3 border-b-[0.5px] border-sep px-4 py-3">
                <button
                  type="button"
                  onClick={() => setActiveId(null)}
                  className="flex size-10 items-center justify-center rounded-full text-fg-2 hover:bg-surface-2 md:hidden"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={18} aria-hidden />
                </button>
                <Avatar name={partnerName(active)} className="size-9" />
                <div className="min-w-0">
                  <h2 className="truncate text-headline font-semibold text-fg">{partnerName(active)}</h2>
                  <p className="truncate text-caption text-fg-3">
                    {active.participants
                      .filter((p) => p.user && p.user.id !== meId)
                      .map((p) => roleLabel(p.user.role))
                      .join(", ")}
                  </p>
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4" aria-live="polite" aria-relevant="additions">
                {msgError && !messages ? (
                  <ErrorCard message={msgError} onRetry={() => activeId && void loadMessages(activeId)} />
                ) : !messages ? (
                  <div className="grid gap-3" aria-busy="true" aria-label="Loading messages">
                    <Skeleton height={44} width="60%" />
                    <Skeleton height={44} width="45%" />
                  </div>
                ) : messages.length === 0 ? (
                  <p className="m-auto text-callout text-fg-3">No messages yet. Say hello.</p>
                ) : (
                  messages.map((msg) => {
                    const mine = msg.senderId === meId;
                    return (
                      <div key={msg.id} className={cn("flex max-w-[80%] flex-col", mine ? "items-end self-end" : "items-start self-start")}>
                        <span className="mb-1 px-1 text-caption text-fg-3">
                          {mine ? "You" : userName(msg.sender)} · {time(msg.createdAt)}
                        </span>
                        <span
                          className={cn(
                            "whitespace-pre-wrap break-words rounded-lg px-3.5 py-2.5 text-callout",
                            mine ? "bg-accent-fill text-on-accent" : "bg-surface-2 text-fg",
                          )}
                        >
                          {msg.content}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              <form onSubmit={send} className="border-t-[0.5px] border-sep p-3">
                {sendError && (
                  <p role="alert" className="mb-2 text-footnote text-critical">
                    {sendError}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <label htmlFor="chat-draft" className="sr-only">
                    Message to {partnerName(active)}
                  </label>
                  <input
                    id="chat-draft"
                    className="input flex-1"
                    placeholder="Write a message"
                    autoComplete="off"
                    value={draft}
                    maxLength={4000}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <Button type="submit" loading={sending} disabled={!draft.trim()} aria-label="Send message">
                    <Send size={16} aria-hidden />
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <div className="m-auto p-8 text-center text-fg-3">
              <MessageSquare size={40} className="mx-auto mb-3 opacity-40" aria-hidden />
              <p className="text-callout">Select a conversation, or start a new message.</p>
            </div>
          )}
        </div>
      </Card>

      <NewMessageSheet open={pickerOpen} onOpenChange={setPickerOpen} onStarted={onStarted} />
    </div>
  );
}

function NewMessageSheet({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (conv: Conversation) => void;
}) {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<ChatUser[] | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(() => {
      chatApi
        .users(query.trim() || undefined)
        .then((res) => {
          if (stale) return;
          setUsers((res.data as ChatUser[]) ?? []);
          setError("");
        })
        .catch((e) => {
          if (!stale) setError(errText(e, "Could not load staff."));
        });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [open, query]);

  const start = async (u: ChatUser) => {
    setStarting(u.id);
    setError("");
    try {
      const res = await chatApi.startDirect(u.id);
      setQuery("");
      onStarted(res.data as Conversation);
    } catch (e) {
      setError(errText(e, "Could not start the conversation."));
    } finally {
      setStarting(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="New message" description="Choose a colleague to message." size="sm">
      <div className="grid gap-3">
        <div>
          <label htmlFor="chat-user-search" className="label">
            Search staff
          </label>
          <input
            id="chat-user-search"
            type="search"
            className="input"
            placeholder="Name or email"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="text-footnote text-critical">
            {error}
          </p>
        )}
        {!users ? (
          error ? null : (
            <div className="grid gap-2" aria-busy="true" aria-label="Loading staff">
              <Skeleton height={48} />
              <Skeleton height={48} />
            </div>
          )
        ) : users.length === 0 ? (
          <p className="py-4 text-center text-footnote text-fg-3">No staff found.</p>
        ) : (
          <ul className="grid gap-1" aria-label="Staff">
            {users.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => void start(u)}
                  disabled={starting !== null}
                  aria-busy={starting === u.id || undefined}
                  className="flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left transition-colors duration-[120ms] hover:bg-surface-2 disabled:opacity-60"
                >
                  <Avatar name={userName(u)} className="size-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-callout font-semibold text-fg">{userName(u)}</span>
                    <span className="block truncate text-footnote text-fg-3">
                      {roleLabel(u.role)} · {u.email}
                    </span>
                  </span>
                  {starting === u.id && <span className="text-footnote text-fg-3">Opening…</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
