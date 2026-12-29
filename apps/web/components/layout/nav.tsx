"use client";

import Link from "next/link";
import Image from "next/image";
import { useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

type NavLink = { href: string; label: string; exact?: boolean };

const PUBLIC_LINKS: NavLink[] = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#services", label: "Services" },
  { href: "/auth/signup?role=professional", label: "For professionals" },
];

const ROLE_LINKS: Record<string, NavLink[]> = {
  CUSTOMER: [
    { href: "/customer", label: "Dashboard", exact: true },
    { href: "/customer/technicians", label: "Find professionals" },
  ],
  PROFESSIONAL: [{ href: "/professional", label: "Dashboard", exact: true }],
  ADMIN: [{ href: "/admin", label: "Admin" }],
};

const linkClass =
  "inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-[0.95rem] font-semibold transition-colors hover:border-ink aria-[current=page]:border-ink";
const solidBtn =
  "inline-flex min-h-11 items-center justify-center rounded-[2px] border-2 border-ink bg-ink px-5 text-[0.95rem] font-bold text-paper transition-colors hover:bg-[#1d3f63]";
const ghostBtn =
  "inline-flex min-h-11 items-center justify-center rounded-[2px] border-2 border-ink px-5 text-[0.95rem] font-bold text-ink transition-colors hover:bg-white";

export function Nav() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const here = pathname ?? "/";

  // The menu is open only for the page it was opened on, so changing pages
  // closes it without needing an effect.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === here;
  const close = () => setOpenFor(null);
  const toggle = () => setOpenFor(open ? null : here);
  const menuButton = useRef<HTMLButtonElement>(null);

  const loading = status === "loading";
  const user = session?.user;
  const links = loading
    ? []
    : user
      ? (ROLE_LINKS[user.role] ?? [])
      : PUBLIC_LINKS;

  const firstName = user?.name?.split(" ")[0] ?? "Account";
  const roleLabel = user
    ? user.role.charAt(0) + user.role.slice(1).toLowerCase()
    : "";

  const isCurrent = (l: NavLink) => {
    if (l.href.includes("#") || l.href.includes("?")) return false;
    return l.exact
      ? here === l.href
      : here === l.href || here.startsWith(`${l.href}/`);
  };

  return (
    <header
      className="sticky top-0 z-50 border-b border-ink bg-paper text-ink"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          close();
          menuButton.current?.focus();
        }
      }}
    >
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-[79rem] items-center justify-between gap-6 px-5 py-2.5"
      >
        <Link href="/" className="shrink-0" onClick={close}>
          <Image
            src="/logo.png"
            alt="Krafta"
            width={800}
            height={196}
            className="h-15 w-auto"
            priority
          />
        </Link>

        <ul className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className={linkClass}
                aria-current={isCurrent(l) ? "page" : undefined}
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="hidden items-center gap-3 md:flex">
          {loading ? (
            <span aria-hidden="true" className="block h-11 w-44" />
          ) : user ? (
            <>
              <div className="text-right leading-tight">
                <p className="text-sm font-bold">{firstName}</p>
                <p className="text-xs text-ink-muted">{roleLabel}</p>
              </div>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => signOut({ callbackUrl: "/" })}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/auth/login" className={linkClass}>
                Log in
              </Link>
              <Link href="/auth/signup" className={solidBtn}>
                Get started
              </Link>
            </>
          )}
        </div>

        <button
          ref={menuButton}
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-[2px] border-2 border-ink md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={toggle}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </nav>

      {open && (
        <div
          id="mobile-menu"
          className="border-t border-ink bg-paper md:hidden"
        >
          <div className="mx-auto max-w-[79rem] px-5">
            {user && (
              <p className="border-b border-ink/15 py-4 text-sm">
                <span className="font-bold">{firstName}</span>
                <span className="text-ink-muted"> · {roleLabel}</span>
              </p>
            )}
            <ul>
              {links.map((l) => (
                <li key={l.href} className="border-b border-ink/15">
                  <Link
                    href={l.href}
                    onClick={close}
                    aria-current={isCurrent(l) ? "page" : undefined}
                    className="font-display flex min-h-14 items-center text-[1.6rem] leading-none decoration-2 underline-offset-4 aria-[current=page]:underline"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-3 py-5">
              {user ? (
                <button
                  type="button"
                  className={ghostBtn}
                  onClick={() => signOut({ callbackUrl: "/" })}
                >
                  Sign out
                </button>
              ) : (
                <>
                  <Link
                    href="/auth/signup"
                    className={solidBtn}
                    onClick={close}
                  >
                    Get started
                  </Link>
                  <Link href="/auth/login" className={ghostBtn} onClick={close}>
                    Log in
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
