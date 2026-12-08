"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createTask } from "@/app/actions/tasks";
import { SIZE_PRESETS } from "@/lib/planning/tasks";
import { AreaDot } from "./chips";
import type { AreaOption } from "./types";

export const OPEN_CAPTURE_EVENT = "open-capture";
const LAST_AREA_KEY = "capture:lastArea";

export function openCapture() {
  window.dispatchEvent(new Event(OPEN_CAPTURE_EVENT));
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/**
 * Quick capture from any screen. Press C (or the Capture button), type a title,
 * press Enter. Saves in the background so it feels instant.
 */
export function CaptureDialog({ areas }: { areas: AreaOption[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [areaId, setAreaId] = useState(areas[0]?.id ?? "");
  const [size, setSize] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [, startTransition] = useTransition();

  useEffect(() => {
    const open = () => {
      const saved = window.localStorage.getItem(LAST_AREA_KEY);
      if (saved && areas.some((a) => a.id === saved)) setAreaId(saved);
      setMessage("");
      dialog.current?.showModal();
      input.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "c" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener(OPEN_CAPTURE_EVENT, open);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_CAPTURE_EVENT, open);
      window.removeEventListener("keydown", onKey);
    };
  }, [areas]);

  function submit(formData: FormData) {
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return;
    window.localStorage.setItem(LAST_AREA_KEY, areaId);
    dialog.current?.close();
    if (input.current) input.current.value = "";
    setSize(null);
    startTransition(async () => {
      const result = await createTask(formData);
      if (result.ok) router.refresh();
      else {
        setMessage(result.error);
        dialog.current?.showModal();
        if (input.current) input.current.value = title;
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="capture-title"
      className="no-print m-auto w-[min(560px,calc(100vw-32px))] rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/30"
    >
      <form action={submit} className="flex flex-col gap-4 p-5">
        <h2 id="capture-title" className="text-lg font-bold">Capture</h2>
        <label className="flex min-h-[52px] items-center gap-2.5 rounded-[14px] border-[1.5px] border-ink bg-surface pr-2 pl-4">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="text-muted">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <input
            ref={input}
            name="title"
            required
            autoComplete="off"
            placeholder="Add a task… just the title is fine"
            aria-label="New task title"
            className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
          />
          <kbd className="rounded-md bg-chip px-2 py-1 font-sans text-xs text-muted">Enter</kbd>
        </label>

        <input type="hidden" name="area_id" value={areaId} />
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Area</legend>
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === areaId}
              onClick={() => setAreaId(a.id)}
              className={`flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold ${
                a.id === areaId ? "border-[1.5px] border-ink bg-fixed text-fixed-ink" : "border border-line bg-surface"
              }`}
            >
              <AreaDot colour={a.colour} className="size-2" />
              {a.name}
            </button>
          ))}
        </fieldset>

        <input type="hidden" name="estimate_minutes" value={size ?? ""} />
        <fieldset className="flex flex-wrap items-center gap-1.5">
          <legend className="sr-only">Size</legend>
          <span className="mr-1 text-[13px] text-muted">Size</span>
          {SIZE_PRESETS.map((s) => (
            <button
              key={s.minutes}
              type="button"
              aria-pressed={size === s.minutes}
              onClick={() => setSize(size === s.minutes ? null : s.minutes)}
              className={`min-h-9 rounded-full px-3.5 text-[13px] font-semibold ${
                size === s.minutes ? "border-[1.5px] border-ink bg-chip" : "border border-dashed border-line-strong"
              }`}
            >
              {s.label}
            </button>
          ))}
        </fieldset>

        {message ? <p role="alert" className="text-sm font-semibold">{message}</p> : null}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 rounded-xl border border-line-strong bg-surface px-4 text-[15px] font-semibold">
            Cancel
          </button>
          <button type="submit" className="min-h-11 rounded-xl bg-fixed px-5 text-[15px] font-bold text-fixed-ink">
            Add to backlog
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function CaptureButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={openCapture} className={className} aria-keyshortcuts="C">
      {children}
    </button>
  );
}
