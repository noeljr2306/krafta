"use client";

import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster
        position="bottom-right"
        toastOptions={{
          className: "!rounded-none !border !border-ink !bg-paper !text-ink",
        }}
      />
    </>
  );
}

