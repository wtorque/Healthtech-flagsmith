"use client";

import { useState, useEffect, useRef } from "react";
import {
  MessageSquare,
  Send,
  Search,
  User,
  Plus,
  CheckCheck,
  Paperclip,
  Clock,
  Users,
  Shield,
  Circle,
} from "lucide-react";

interface ChatUser {
  id: string;
  email: string;
  role: string;
  profile?: {
    firstName: string;
    lastName: string;
    avatar?: string;
  };
}

interface Conversation {
  id: string;
  type: string;
  title?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  participants: Array<{
    user: ChatUser;
  }>;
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

export default function ChatPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [availableUsers, setAvailableUsers] = useState<ChatUser[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

  const getHeaders = () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("token") || "" : "";
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
  };

  useEffect(() => {
    fetchConversations();
    fetchUsers();
  }, []);

  useEffect(() => {
    if (activeConv) {
      fetchMessages(activeConv.id);
    }
  }, [activeConv]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const fetchConversations = async () => {
    try {
      const res = await fetch(`${API_BASE}/chat/conversations`, { headers: getHeaders() });
      const data = await res.json();
      if (data.success && data.data) {
        setConversations(data.data);
        if (data.data.length > 0 && !activeConv) {
          setActiveConv(data.data[0]);
        }
      }
    } catch (err) {
      console.error("Failed to fetch conversations", err);
    }
  };

  const fetchUsers = async () => {
    try {
      const res = await fetch(`${API_BASE}/chat/users`, { headers: getHeaders() });
      const data = await res.json();
      if (data.success && data.data) {
        setAvailableUsers(data.data);
      }
    } catch (err) {
      console.error("Failed to fetch chat users", err);
    }
  };

  const fetchMessages = async (convId: string) => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/chat/conversations/${convId}/messages`, { headers: getHeaders() });
      const data = await res.json();
      if (data.success && data.data) {
        setMessages(data.data);
      }
    } catch (err) {
      console.error("Failed to fetch messages", err);
    } finally {
      setLoading(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeConv) return;

    const content = inputText;
    setInputText("");

    try {
      const res = await fetch(`${API_BASE}/chat/conversations/${activeConv.id}/messages`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ content, messageType: "TEXT" }),
      });

      const data = await res.json();
      if (data.success && data.data) {
        setMessages((prev) => [...prev, data.data]);
        fetchConversations();
      }
    } catch (err) {
      console.error("Failed to send message", err);
    }
  };

  const startDirectChat = async (recipientId: string) => {
    try {
      const res = await fetch(`${API_BASE}/chat/conversations`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ recipientId, type: "DIRECT" }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        setActiveConv(data.data);
        setShowNewChatModal(false);
        fetchConversations();
      }
    } catch (err) {
      console.error("Failed to start chat", err);
    }
  };

  const getPartnerName = (conv: Conversation) => {
    if (conv.title) return conv.title;
    const partner = conv.participants.find((p) => p.user);
    if (partner?.user.profile) {
      return `${partner.user.profile.firstName} ${partner.user.profile.lastName}`;
    }
    return partner?.user.email || "Conversation";
  };

  const filteredUsers = availableUsers.filter((u) => {
    const name = `${u.profile?.firstName || ""} ${u.profile?.lastName || ""} ${u.email}`.toLowerCase();
    return name.includes(searchQuery.toLowerCase());
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 120px)", gap: "16px" }}>
      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: 800, letterSpacing: "-0.02em" }}>Messages & Internal Chat</h1>
          <p style={{ fontSize: "14px", color: "var(--text-tertiary)" }}>
            Real-time secure communication between doctors, nurses, and hospital staff
          </p>
        </div>
        <button
          onClick={() => setShowNewChatModal(true)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            background: "linear-gradient(135deg, #2563EB 0%, #0D9488 100%)",
            color: "#fff",
            border: "none",
            borderRadius: "10px",
            padding: "10px 16px",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            boxShadow: "0 4px 12px rgba(37,99,235,0.25)",
          }}
        >
          <Plus size={18} /> New Message
        </button>
      </div>

      {/* Main Chat Layout Container */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(280px, 340px) 1fr",
          flex: 1,
          background: "var(--card-bg, #111)",
          border: "1px solid var(--border-subtle, #222)",
          borderRadius: "16px",
          overflow: "hidden",
        }}
        className="chat-container-responsive"
      >
        {/* Sidebar Conversations List */}
        <div
          style={{
            borderRight: "1px solid var(--border-subtle, #222)",
            display: "flex",
            flexDirection: "column",
            background: "rgba(255,255,255,0.01)",
          }}
        >
          {/* Search Bar */}
          <div style={{ padding: "16px", borderBottom: "1px solid var(--border-subtle, #222)" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: "rgba(255,255,255,0.05)",
                borderRadius: "10px",
                padding: "8px 12px",
                border: "1px solid var(--border-subtle, #333)",
              }}
            >
              <Search size={16} style={{ color: "var(--text-tertiary)" }} />
              <input
                type="text"
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "var(--text-primary)",
                  fontSize: "14px",
                  width: "100%",
                }}
              />
            </div>
          </div>

          {/* Conversations */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {conversations.length === 0 ? (
              <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-tertiary)", fontSize: "14px" }}>
                <MessageSquare size={32} style={{ margin: "0 auto 12px", opacity: 0.4 }} />
                No active conversations yet. Start a new message!
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = activeConv?.id === conv.id;
                const title = getPartnerName(conv);

                return (
                  <div
                    key={conv.id}
                    onClick={() => setActiveConv(conv)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "14px 16px",
                      cursor: "pointer",
                      borderBottom: "1px solid rgba(255,255,255,0.03)",
                      background: isSelected ? "rgba(37,99,235,0.12)" : "transparent",
                      borderLeft: isSelected ? "3px solid #2563EB" : "3px solid transparent",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div
                      style={{
                        width: "42px",
                        height: "42px",
                        borderRadius: "50%",
                        background: "linear-gradient(135deg, #1E293B, #334155)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 700,
                        color: "#38BDF8",
                        flexShrink: 0,
                      }}
                    >
                      {title.charAt(0).toUpperCase()}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "4px" }}>
                        <h4 style={{ fontSize: "14px", fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {title}
                        </h4>
                        {conv.lastMessageAt && (
                          <span style={{ fontSize: "11px", color: "var(--text-tertiary)", flexShrink: 0 }}>
                            {new Date(conv.lastMessageAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        )}
                      </div>
                      <p style={{ fontSize: "12px", color: "var(--text-tertiary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {conv.lastMessage || "No messages yet"}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Main Active Chat Area */}
        {activeConv ? (
          <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            {/* Active Header */}
            <div
              style={{
                padding: "16px 20px",
                borderBottom: "1px solid var(--border-subtle, #222)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "rgba(255,255,255,0.01)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div
                  style={{
                    width: "38px",
                    height: "38px",
                    borderRadius: "50%",
                    background: "linear-gradient(135deg, #0284C7, #0D9488)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#fff",
                    fontWeight: 700,
                  }}
                >
                  {getPartnerName(activeConv).charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 style={{ fontSize: "16px", fontWeight: 700, margin: 0 }}>{getPartnerName(activeConv)}</h3>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#10B981" }}>
                    <Circle size={8} fill="#10B981" /> Active encrypted chat
                  </div>
                </div>
              </div>
            </div>

            {/* Messages Scroll Area */}
            <div style={{ flex: 1, padding: "20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" }}>
              {loading ? (
                <div style={{ textAlign: "center", color: "var(--text-tertiary)", padding: "40px 0" }}>Loading messages...</div>
              ) : messages.length === 0 ? (
                <div style={{ textAlign: "center", color: "var(--text-tertiary)", padding: "60px 0" }}>
                  <MessageSquare size={40} style={{ margin: "0 auto 12px", opacity: 0.3 }} />
                  <p>Send a message to start conversation!</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const senderName = msg.sender?.profile
                    ? `${msg.sender.profile.firstName} ${msg.sender.profile.lastName}`
                    : msg.sender?.email || "User";

                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        maxWidth: "75%",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "11px",
                          color: "var(--text-tertiary)",
                          marginBottom: "4px",
                          marginLeft: "4px",
                        }}
                      >
                        {senderName} • {new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </div>
                      <div
                        style={{
                          background: "rgba(37,99,235,0.2)",
                          border: "1px solid rgba(37,99,235,0.4)",
                          color: "var(--text-primary)",
                          padding: "10px 14px",
                          borderRadius: "14px",
                          fontSize: "14px",
                          lineHeight: "1.4",
                        }}
                      >
                        {msg.content}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <form
              onSubmit={handleSendMessage}
              style={{
                padding: "16px 20px",
                borderTop: "1px solid var(--border-subtle, #222)",
                display: "flex",
                alignItems: "center",
                gap: "12px",
                background: "rgba(0,0,0,0.2)",
              }}
            >
              <input
                type="text"
                placeholder="Type your medical note or message..."
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                style={{
                  flex: 1,
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid var(--border-subtle, #333)",
                  borderRadius: "10px",
                  padding: "12px 16px",
                  color: "var(--text-primary)",
                  fontSize: "14px",
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                style={{
                  background: inputText.trim() ? "linear-gradient(135deg, #2563EB 0%, #0D9488 100%)" : "rgba(255,255,255,0.1)",
                  color: "#fff",
                  border: "none",
                  borderRadius: "10px",
                  padding: "12px 18px",
                  cursor: inputText.trim() ? "pointer" : "not-allowed",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "all 0.2s ease",
                }}
              >
                <Send size={18} />
              </button>
            </form>
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", color: "var(--text-tertiary)" }}>
            <MessageSquare size={48} style={{ opacity: 0.3, marginBottom: "16px" }} />
            <h3>Select a conversation to start messaging</h3>
          </div>
        )}
      </div>

      {/* New Message Modal */}
      {showNewChatModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "20px",
          }}
        >
          <div
            style={{
              background: "var(--card-bg, #18181B)",
              border: "1px solid var(--border-subtle, #333)",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "460px",
              padding: "24px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ fontSize: "18px", fontWeight: 700 }}>New Message</h3>
              <button onClick={() => setShowNewChatModal(false)} style={{ background: "none", border: "none", color: "#aaa", cursor: "pointer", fontSize: "18px" }}>
                ✕
              </button>
            </div>

            <div style={{ marginBottom: "16px" }}>
              <input
                type="text"
                placeholder="Search staff or doctor by name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid var(--border-subtle, #333)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  color: "#fff",
                  fontSize: "14px",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ maxHeight: "300px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
              {filteredUsers.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#888", fontSize: "14px" }}>No users found</div>
              ) : (
                filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => startDirectChat(u.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      cursor: "pointer",
                      background: "rgba(255,255,255,0.03)",
                      transition: "background 0.15s ease",
                    }}
                  >
                    <div
                      style={{
                        width: "36px",
                        height: "36px",
                        borderRadius: "50%",
                        background: "#2563EB",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 700,
                        color: "#fff",
                      }}
                    >
                      {u.profile?.firstName?.charAt(0) || u.email.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontSize: "14px", fontWeight: 600 }}>
                        {u.profile ? `${u.profile.firstName} ${u.profile.lastName}` : u.email}
                      </div>
                      <div style={{ fontSize: "12px", color: "#888" }}>{u.role}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
