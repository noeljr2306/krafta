import { redirect } from "next/navigation";
import { AuthLoginForm } from "@/components/auth/login-form";
import { getSession } from "@/lib/api/session";

export default async function LoginPage() {
  const session = await getSession();

  if (session?.user) {
    const role = session.user.role;
    if (role === "ADMIN") redirect("/admin");
    if (role === "PROFESSIONAL") redirect("/professional");
    if (role === "CUSTOMER") redirect("/customer");
    redirect("/");
  }

  return (
    <div className="flex min-h-[85vh] items-center justify-center px-4">
      <AuthLoginForm />
    </div>
  );
}
