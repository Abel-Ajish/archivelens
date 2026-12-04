"use client";

import { useEffect, useRef, useState } from "react";

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return online;
}

export function OfflineBanner() {
  const online = useOnlineStatus();
  const [restored, setRestored] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      setRestored(false);
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setRestored(true);
      const timer = setTimeout(() => setRestored(false), 3200);
      return () => clearTimeout(timer);
    }
  }, [online]);

  if (!online) {
    return (
      <div
        className="fixed right-0 bottom-0 left-0 z-50 bg-rose px-4 py-3 text-center text-sm text-card"
        role="alert"
      >
        You appear to be offline. Archive requests are paused until your connection returns.
      </div>
    );
  }

  if (restored) {
    return (
      <div
        className="fixed right-0 bottom-0 left-0 z-50 bg-ink px-4 py-2.5 text-center text-sm text-card"
        role="status"
        aria-live="polite"
      >
        Connection restored — you can retry any paused archive lookups.
      </div>
    );
  }

  return null;
}
