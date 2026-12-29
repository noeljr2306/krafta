"use client";

import { useState } from "react";
import { deleteUser } from "@/app/actions/admin";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";

interface DeleteUserButtonProps {
  userId: string;
}

export function DeleteUserButton({ userId }: DeleteUserButtonProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const [loading, setLoading] = useState(false);

  async function handleDelete() {
    const ok = await confirm({
      title: "Delete this user?",
      description: "This permanently deletes the account and cannot be undone.",
      confirmLabel: "Delete user",
      destructive: true,
    });
    if (!ok) return;

    setLoading(true);
    const result = await deleteUser(userId);
    if (result.success) {
      toast.success("User deleted");
      router.refresh();
    } else {
      toast.error(result.error || "Failed to delete user");
      setLoading(false);
    }
  }

  return (
    <button
      onClick={handleDelete}
      disabled={loading}
      className="rounded-full bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-60"
    >
      {loading ? "..." : "Delete"}
    </button>
  );
}
