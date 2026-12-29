export const BOOKING_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "CASH_PENDING",
  "PAID",
  "DISPUTED",
  "REJECTED",
  "COMPLETED",
  "CANCELLED",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type StatusTone = "neutral" | "info" | "warning" | "success" | "danger";

export interface StatusMeta {
  label: string;
  tone: StatusTone;
  /** One neutral sentence about what this status means. */
  description: string;
}

export const STATUS_META: Record<BookingStatus, StatusMeta> = {
  PENDING: {
    label: "Awaiting response",
    tone: "warning",
    description: "Waiting for the professional to respond.",
  },
  ACCEPTED: {
    label: "Accepted",
    tone: "info",
    description: "The professional accepted. The customer chooses how to pay.",
  },
  CASH_PENDING: {
    label: "Cash pending",
    tone: "warning",
    description: "Paying in cash. Both sides need to confirm.",
  },
  PAID: {
    label: "In escrow",
    tone: "info",
    description: "Payment is held in escrow until the job is done.",
  },
  DISPUTED: {
    label: "Disputed",
    tone: "danger",
    description: "An admin is reviewing this booking.",
  },
  REJECTED: {
    label: "Rejected",
    tone: "neutral",
    description: "The professional declined this request.",
  },
  COMPLETED: {
    label: "Completed",
    tone: "success",
    description: "The job is complete and payment is settled.",
  },
  CANCELLED: {
    label: "Cancelled",
    tone: "neutral",
    description: "This booking was cancelled.",
  },
};

function humanize(status: string): string {
  const text = status.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Safe for any string, so a new status from the API never crashes a page. */
export function getStatusMeta(status: string): StatusMeta {
  return (
    STATUS_META[status as BookingStatus] ?? {
      label: humanize(status),
      tone: "neutral",
      description: "",
    }
  );
}
