"use client";

import { useState } from "react";
import { confirmCashReceived } from "@/app/actions/booking";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, CheckCircle2 } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";

export function CashConfirmButton({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [loading, setLoading] = useState(false);

  async function handle() {
    const ok = await confirm({
      title: "Confirm you received the cash?",
      description: "Only confirm once the customer has paid you in full.",
      confirmLabel: "Yes, I received it",
    });
    if (!ok) return;

    setLoading(true);
    try {
      const result = await confirmCashReceived(bookingId);
      if (result.success) {
        toast.success("Cash payment confirmed");
        router.refresh();
      } else {
        toast.error(result.error || "Failed to confirm");
      }
    } catch {
      toast.error("Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      onClick={handle}
      disabled={loading}
      className="flex items-center gap-2 rounded-xl bg-amber-500/20 border border-amber-500/30 px-4 py-2 text-xs font-bold text-amber-400 hover:bg-amber-500/30 transition disabled:opacity-60"
    >
      {loading ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Confirming...
        </>
      ) : (
        <>
          <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Cash Received
        </>
      )}
    </button>
  );
}
