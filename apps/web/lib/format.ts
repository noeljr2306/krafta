const DASH = "—";
const DEFAULT_TIME_ZONE = "Africa/Lagos";

type DateInput = Date | string | number | null | undefined;

export function formatNaira(
  amount: number | null | undefined,
): string {
  if (amount == null || !Number.isFinite(amount)) return DASH;

  const formatted = new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: 0,
  }).format(Math.round(Math.abs(amount)));

  return amount < 0 ? `-₦${formatted}` : `₦${formatted}`;
}

function parseDate(value: DateInput): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(
  value: DateInput,
  timeZone = DEFAULT_TIME_ZONE,
): string {
  const date = parseDate(value);
  if (!date) return DASH;

  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatDateTime(
  value: DateInput,
  timeZone = DEFAULT_TIME_ZONE,
): string {
  const date = parseDate(value);
  if (!date) return DASH;

  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}