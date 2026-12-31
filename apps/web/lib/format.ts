const Naira = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});

const DateTime = new Intl.DateTimeFormat("en-NG", {
  dateStyle: "medium",
  timeStyle: "short",
});

const DateOnly = new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" });

export function formatNaira(amount: number | null | undefined): string {
  return amount == null ? "Not quoted yet" : Naira.format(amount);
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return value == null ? "Not scheduled" : DateTime.format(new Date(value));
}

export function formatDate(value: string | Date | null | undefined): string {
  return value == null ? "—" : DateOnly.format(new Date(value));
}
