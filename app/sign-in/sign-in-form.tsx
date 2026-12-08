"use client";

import { useActionState } from "react";
import { sendMagicLink, type SignInState } from "@/app/actions/auth";

export function SignInForm({ linkError }: { linkError: boolean }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(sendMagicLink, {
    status: "idle",
  });

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          className="h-11 rounded-lg border border-line-strong bg-surface px-3 text-[15px] font-normal"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-xl bg-fixed px-5 text-[15px] font-bold text-fixed-ink disabled:opacity-60"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      <p role="status" className="min-h-5 text-sm text-ink-soft">
        {state.message ?? (linkError ? "That link has expired or was already used. Ask for a new one." : "")}
      </p>
    </form>
  );
}
