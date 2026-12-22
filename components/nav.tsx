"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { CaptureButton } from "@/components/tasks/capture-dialog";

const LINKS = [
  { href: "/today", label: "Today" },
  { href: "/timer", label: "Timer" },
  { href: "/week", label: "Week" },
  { href: "/week/plan", label: "Plan the week" },
  { href: "/cycle", label: "Cycle" },
  { href: "/backlog", label: "Backlog" },
  { href: "/routines", label: "Routines" },
  { href: "/blocked", label: "Blocked" },
  { href: "/insights", label: "Insights" },
  { href: "/settings", label: "Settings" },
];

/** Sidebar on wide screens, a scrolling tab row on phones. */
export function Nav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="no-print flex shrink-0 flex-col gap-0.5 border-b border-line bg-surface px-3 py-3 md:w-56 md:border-r md:border-b-0 md:px-3.5 md:py-6"
    >
      <span className="hidden px-3 pb-4 text-lg font-bold tracking-[-0.01em] md:block">Planner</span>
      <CaptureButton className="mb-3.5 hidden min-h-11 items-center justify-center gap-2 rounded-xl bg-fixed text-[15px] font-bold text-fixed-ink md:flex">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Capture
      </CaptureButton>
      <ul className="flex gap-1 overflow-x-auto md:flex-col md:gap-0.5">
        {LINKS.map(({ href, label }) => {
          const active = pathname === href || (pathname.startsWith(`${href}/`) && !LINKS.some((l) => l.href !== href && l.href.startsWith(href) && pathname.startsWith(l.href)));
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-[10px] px-3 text-[15px] whitespace-nowrap md:min-h-10 ${
                  active ? "bg-chip font-bold text-ink" : "font-semibold text-ink-soft hover:text-ink"
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      <form action={signOut} className="mt-auto hidden pt-6 md:block">
        <button type="submit" className="min-h-10 px-3 text-sm font-semibold text-muted hover:text-ink">
          Sign out
        </button>
      </form>
    </nav>
  );
}
