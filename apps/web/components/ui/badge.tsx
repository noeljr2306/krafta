import type { ReactNode } from "react";
import type { BookingStatus } from "@krafta/api-client";

const labels: Record<BookingStatus, string> = {
  PENDING: "Request sent",
  ACCEPTED: "Awaiting payment",
  CASH_PENDING: "Cash payment",
  PAID: "In escrow",
  DISPUTED: "Disputed",
  REJECTED: "Not accepted",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

const colors: Record<BookingStatus, string> = {
  PENDING: "bg-amber-100 text-amber-950",
  ACCEPTED: "bg-sky-100 text-sky-950",
  CASH_PENDING: "bg-orange-100 text-orange-950",
  PAID: "bg-emerald-100 text-emerald-950",
  DISPUTED: "bg-red-100 text-red-950",
  REJECTED: "bg-slate-200 text-slate-900",
  COMPLETED: "bg-emerald-200 text-emerald-950",
  CANCELLED: "bg-slate-200 text-slate-900",
};

export function Badge({
  status,
  children,
}: {
  status: BookingStatus;
  children?: ReactNode;
}) {
  return (
    <span className={`inline-flex min-h-7 items-center px-2.5 text-xs font-bold ${colors[status]}`}>
      {children ?? labels[status]}
    </span>
  );
}
