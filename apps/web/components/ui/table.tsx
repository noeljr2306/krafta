import type { TableHTMLAttributes } from "react";

export function Table({ className = "", ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto border border-ink bg-paper">
      <table {...props} className={`w-full border-collapse text-left text-sm ${className}`} />
    </div>
  );
}
