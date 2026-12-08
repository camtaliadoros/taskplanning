"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/db/server";

export type SignInState = { status: "idle" | "sent" | "error"; message?: string };

/** Sends a magic link, but only to the one allowed address. */
export async function sendMagicLink(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const allowed = (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();

  if (!email) return { status: "error", message: "Enter your email address." };
  // Same message either way, so the page doesn't reveal which address is allowed.
  const sentMessage = "If that address can sign in, a link is on its way. Check your inbox.";
  if (!allowed || email !== allowed) return { status: "sent", message: sentMessage };

  const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/confirm` },
  });
  if (error) return { status: "error", message: "Couldn't send the link. Try again in a minute." };
  return { status: "sent", message: sentMessage };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}
