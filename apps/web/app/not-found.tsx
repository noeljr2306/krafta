import Link from "next/link";
import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/states/empty-state";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-5 py-16">
      <EmptyState
        icon={SearchX}
        title="Page not found"
        description="The page you’re looking for doesn’t exist, or you don’t have access to it."
        action={
          <Button asChild>
            <Link href="/">Back to home</Link>
          </Button>
        }
      />
    </div>
  );
}
