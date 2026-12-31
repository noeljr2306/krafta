"use client";

import { useEffect, useState } from "react";

export function ReleaseCountdown({ deadline }: { deadline: string }) {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setRemaining(Math.max(0, new Date(deadline).getTime() - Date.now()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  if (remaining === null) {
    return <p className="text-sm">Release window: calculating…</p>;
  }

  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return (
    <p aria-live="off" className="text-sm">
      {remaining === 0
        ? "The release window has ended."
        : `Release window remaining: ${days}d ${hours}h ${minutes}m ${seconds}s`}
    </p>
  );
}
