import { Badge } from "@/components/ui/badge";
import { getStatusMeta, type StatusTone } from "@/lib/booking-status";
import { cn } from "@/lib/utils";

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  info: "border-sky-200 bg-sky-50 text-sky-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  danger: "border-rose-200 bg-rose-50 text-rose-800",
};

export function StatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const { label, tone } = getStatusMeta(status);
  return (
    <Badge
      variant="outline"
      className={cn("whitespace-nowrap", TONE_CLASSES[tone], className)}
    >
      {label}
    </Badge>
  );
}