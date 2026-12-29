"use client";

import { useState } from "react";
import {
  releaseFunds,
  raiseDispute,
  confirmCashPaid,
} from "@/app/actions/booking";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, PartyPopper, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";

interface ReleaseFundsButtonProps {
  bookingId: string;
  paymentMethod?: string | null;
  cashConfirmedByPro?: boolean;
}

function Confetti() {
  const colors = [
    "#f59e0b",
    "#10b981",
    "#3b82f6",
    "#8b5cf6",
    "#ef4444",
    "#ec4899",
    "#14b8a6",
  ];
  // Lazy initialiser: the random values are chosen once, not on every render.
  const [particles] = useState(() =>
    Array.from({ length: 50 }, (_, i) => ({
      id: i,
      color: colors[i % colors.length],
      left: `${Math.random() * 100}%`,
      delay: `${Math.random() * 0.8}s`,
      size: `${6 + Math.random() * 8}px`,
      duration: `${1 + Math.random() * 0.8}s`,
    })),
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {particles.map((p) => (
        <div
          key={p.id}
          className="absolute top-0 rounded-sm"
          style={{
            left: p.left,
            width: p.size,
            height: p.size,
            backgroundColor: p.color,
            animation: `confetti-fall ${p.duration} ${p.delay} linear forwards`,
          }}
        />
      ))}
      <style>{`@keyframes confetti-fall{0%{transform:translateY(-20px) rotate(0deg);opacity:1}100%{transform:translateY(100vh) rotate(720deg);opacity:0}}`}</style>
    </div>
  );
}

export function ReleaseFundsButton({
  bookingId,
  paymentMethod,
  cashConfirmedByPro,
}: ReleaseFundsButtonProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const [loading, setLoading] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [done, setDone] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeLoading, setDisputeLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCash = paymentMethod === "CASH";

  async function handleRelease() {
    const ok = await confirm(
      isCash
        ? {
            title: "Confirm you paid in cash?",
            description: "Only confirm once you have handed over the cash.",
            confirmLabel: "Yes, I paid",
          }
        : {
            title: "Release funds to the professional?",
            description:
              "This confirms the job is complete and cannot be undone.",
            confirmLabel: "Release funds",
          },
    );
    if (!ok) return;
    setLoading(true);
    try {
      const result = isCash
        ? await confirmCashPaid(bookingId)
        : await releaseFunds(bookingId);

      if (result.success) {
        setShowConfetti(true);
        setDone(true);
        setTimeout(() => {
          setShowConfetti(false);
          router.refresh();
        }, 3500);
      } else {
        toast.error(result.error || "Failed");
      }
    } catch {
      toast.error("Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  async function handleDispute() {
    if (!disputeReason.trim()) {
      setError("Please describe the issue");
      return;
    }
    setDisputeLoading(true);
    try {
      const result = await raiseDispute(bookingId, disputeReason);
      if (result.success) {
        setShowDispute(false);
        router.refresh();
      } else {
        setError(result.error || "Failed to raise dispute");
      }
    } catch {
      setError("Something went wrong");
    } finally {
      setDisputeLoading(false);
    }
  }

  if (done) {
    return (
      <>
        {showConfetti && <Confetti />}
        <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-white shadow-lg">
          <PartyPopper className="h-4 w-4" />
          {isCash ? "Cash Confirmed! 🎉" : "Paid & Completed! 🎉"}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="space-y-2">
        <button
          onClick={handleRelease}
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Confirming...
            </>
          ) : (
            <>
              <PartyPopper className="h-4 w-4" />
              {isCash
                ? cashConfirmedByPro
                  ? "Confirm You Paid Cash ✓"
                  : "Confirm Cash Payment"
                : "Release Funds to Professional"}
            </>
          )}
        </button>

        {/* Only show dispute for escrow payments */}
        {!isCash && (
          <button
            onClick={() => setShowDispute(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-100 transition"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Raise a Dispute
          </button>
        )}
      </div>

      <Dialog
        open={showDispute}
        onOpenChange={(open) => {
          setShowDispute(open);
          if (!open) setError(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle
                className="h-5 w-5 text-rose-500"
                aria-hidden="true"
              />
              Raise a Dispute
            </DialogTitle>
            <DialogDescription>
              Funds will be frozen and reviewed by the Krafta admin team. Please
              describe what went wrong.
            </DialogDescription>
          </DialogHeader>

          <Textarea
            value={disputeReason}
            onChange={(e) => {
              setDisputeReason(e.target.value);
              setError(null);
            }}
            rows={4}
            aria-label="What went wrong"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "dispute-error" : undefined}
            placeholder="e.g. The professional didn't complete the work as agreed..."
            className="resize-none"
          />

          {error && (
            <p
              id="dispute-error"
              role="alert"
              className="text-xs font-medium text-rose-600"
            >
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              variant="destructive"
              onClick={handleDispute}
              disabled={disputeLoading}
            >
              {disputeLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Submit Dispute"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
