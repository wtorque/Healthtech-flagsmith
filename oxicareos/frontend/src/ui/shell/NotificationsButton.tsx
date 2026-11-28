"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { Bell } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { notificationApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IconButton } from "../Button";

interface AppNotification {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  actionUrl?: string | null;
  createdAt: string;
}

/** Real notifications (polled every 60 s). Ported from the pre-Clarity navbar. */
export function NotificationsButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    let active = true;
    const load = () =>
      notificationApi
        .list()
        .then((r) => active && setItems((r.data as AppNotification[]) ?? []))
        .catch(() => {});
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Count across everything the API returned (up to 50); only the list is trimmed for display.
  const unread = items.filter((n) => !n.isRead).length;
  const visible = items.slice(0, 8);

  const openItem = (n: AppNotification) => {
    setOpen(false);
    if (!n.isRead) {
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      notificationApi.markRead(n.id).catch(() => {});
    }
    // Only same-origin paths: resolve with the URL parser (handles "/\evil.com", tabs, etc.)
    // and never follow a notification off-site.
    if (n.actionUrl) {
      try {
        const u = new URL(n.actionUrl, window.location.origin);
        if (u.origin === window.location.origin) router.push(u.pathname + u.search + u.hash);
      } catch {
        // Malformed URL: ignore.
      }
    }
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setAnnouncement("");
      }}
    >
      <Popover.Trigger asChild>
        <IconButton label="Notifications" badge={unread}>
          <Bell size={19} aria-hidden />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Notifications"
          className="z-[80] w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-lg bg-surface shadow-2 outline-none animate-[scaleIn_160ms_both] forced-colors:border forced-colors:border-[CanvasText]"
        >
          <div className="flex items-center justify-between border-b-[0.5px] border-sep px-4 py-3">
            <span className="text-headline font-semibold text-fg">Notifications</span>
            {/* Stays mounted (aria-disabled) so keyboard focus is not lost when used (WCAG 2.4.3). */}
            <button
              type="button"
              aria-disabled={unread === 0}
              className="text-footnote font-semibold text-accent-fg hover:underline aria-disabled:cursor-default aria-disabled:text-fg-3 aria-disabled:no-underline"
              onClick={() => {
                if (unread === 0) return;
                setItems((l) => l.map((x) => ({ ...x, isRead: true })));
                setAnnouncement("All notifications marked as read");
                notificationApi.markAllRead().catch(() => {});
              }}
            >
              Mark all read
            </button>
            <span role="status" className="sr-only">
              {announcement}
            </span>
          </div>
          {visible.length === 0 ? (
            <p className="px-4 py-8 text-center text-footnote text-fg-3">You&apos;re all caught up.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto">
              {visible.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openItem(n)}
                    className={cn("flex w-full gap-3 border-b-[0.5px] border-sep px-4 py-3 text-left last:border-b-0 hover:bg-surface-2", !n.isRead && "bg-accent-tint/50")}
                  >
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.isRead ? "bg-transparent" : "bg-accent")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-callout text-fg", !n.isRead && "font-semibold")}>
                        {n.title}
                        {!n.isRead && <span className="sr-only"> (unread)</span>}
                      </span>
                      <span className="mt-0.5 block text-footnote text-fg-2">{n.message}</span>
                      <span className="mt-0.5 block text-caption text-fg-3">{formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
