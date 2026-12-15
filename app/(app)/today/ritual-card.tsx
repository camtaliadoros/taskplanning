import Link from "next/link";
import { loadRitualPrompt } from "@/lib/db/rituals";

const COPY = {
  checkin: { title: "Morning check-in", body: "Set today's hours, pick your top 3.", href: "/checkin" },
  review: { title: "Evening review", body: "Decide what happens to what's left.", href: "/review" },
  plan: { title: "Plan next week", body: "Keep, skip or swap. About 10 minutes.", href: "/week/plan" },
} as const;

/** Today's prompt for the check-in, the review or the weekly plan, when one is due. */
export async function RitualCard() {
  const prompt = await loadRitualPrompt();
  if (!prompt) return null;
  const c = COPY[prompt.kind];
  const waiting = prompt.waiting > 0 && prompt.kind !== "plan" ? ` ${prompt.waiting} from earlier days to decide.` : "";
  return (
    <Link href={c.href} className="flex items-center gap-3 rounded-[14px] border border-line bg-surface px-4 py-3.5">
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{c.title}</span>
        <span className="text-[13px] text-muted">
          {c.body}
          {waiting}
        </span>
      </span>
      <span className="flex min-h-10 items-center rounded-xl bg-fixed px-4 text-sm font-bold text-fixed-ink">Start</span>
    </Link>
  );
}
