import { createClient } from "@/lib/db/server";
import { CaptureButton, CaptureDialog } from "./capture-dialog";

/** Loads the areas once and mounts quick capture for every app screen. */
export async function CaptureLoader() {
  const supabase = await createClient();
  const { data: areas } = await supabase.from("areas").select("id, name, colour").order("sort_order");
  return (
    <>
      <CaptureDialog areas={areas ?? []} />
      <CaptureButton className="no-print fixed right-4 bottom-4 z-10 flex size-14 items-center justify-center rounded-full bg-fixed text-fixed-ink shadow-lg md:hidden">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span className="sr-only">Capture a task</span>
      </CaptureButton>
    </>
  );
}
