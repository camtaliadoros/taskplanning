import { redirect } from "next/navigation";

/** The Blocked list lives beside the Backlog, as in the design. */
export default function BlockedPage() {
  redirect("/backlog#blocked");
}
