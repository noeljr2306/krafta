"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
      className="m-auto w-[min(100%-2rem,34rem)] border border-ink bg-paper p-0 text-ink shadow-[8px_8px_0_#0f2740] backdrop:bg-ink/50"
    >
      <div className="flex items-start justify-between gap-5 border-b border-ink/20 p-5 sm:p-6">
        <div>
          <h2 className="font-display text-xl font-bold">{title}</h2>
          {description && <p className="mt-1 text-sm leading-6 text-ink-muted">{description}</p>}
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="grid size-10 shrink-0 place-items-center border border-ink/30 hover:bg-white"
          aria-label="Close dialog"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </dialog>
  );
}
