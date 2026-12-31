import type { HTMLAttributes } from "react";

export function Card({ className = "", ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...props}
      className={`border border-ink bg-paper p-5 shadow-[4px_4px_0_#0f2740] sm:p-6 ${className}`}
    />
  );
}
