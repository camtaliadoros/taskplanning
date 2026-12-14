"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { endBreak, startBreak, type TimerResult } from "@/app/actions/timer";
import type { TimerData } from "@/lib/db/timer";
import { formatClock, timerView, type TimerView } from "@/lib/planning";

/**
 * Ticks the stored timer once a second and handles what happens on its own:
 * a Pomodoro block running out starts the break, a break running out waits paused.
 * Also keeps the tab title showing the time and picks up changes from other tabs.
 */
export function useTimer(data: TimerData) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  // Start from the server's time; the browser's clock may be off, so measure the
  // difference once per load and tick from there.
  const [nowMs, setNowMs] = useState(() => Date.parse(data.serverNow));

  useEffect(() => {
    const skew = Date.parse(data.serverNow) - Date.now();
    const tick = () => setNowMs(Date.now() + skew);
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [data.serverNow]);
  const now = useMemo(() => new Date(nowMs), [nowMs]);

  // Another tab or device may have changed the timer: reload when this tab comes back, and every minute.
  useEffect(() => {
    const reload = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("focus", reload);
    const id = window.setInterval(reload, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("focus", reload);
      window.clearInterval(id);
    };
  }, [router]);

  const session = data.session;
  const ctx = { estimateMinutes: data.task?.estimate_minutes ?? null, priorSeconds: data.priorSeconds };
  const view: TimerView | null = session ? timerView(session, now, data.settings, ctx) : null;

  function act(fn: () => Promise<TimerResult>, after?: (r: TimerResult) => void) {
    setError("");
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) setError(result.error);
      after?.(result);
      router.refresh();
    });
  }

  // Automatic steps, each fired once per stored state.
  const fired = useRef<string | null>(null);
  const nudged = useRef<string | null>(null);
  const stateKey = session ? `${session.updated_at}|${session.phase}` : null;
  const blockComplete = !!view?.blockComplete && !!view.running;
  const breakComplete = !!view?.breakComplete && !!view.running;
  const nudgeDue = !!view?.nudgeDue;
  const endsAt = view?.phaseEndsAt ?? null;
  const sound = data.settings.sound;
  const breakMinutes = data.settings.pomodoroBreakMinutes;

  useEffect(() => {
    if (!stateKey || fired.current === stateKey) return;
    let step: (() => Promise<TimerResult>) | null = null;
    if (blockComplete) step = () => startBreak(breakMinutes, endsAt);
    else if (breakComplete) step = () => endBreak(false, endsAt);
    if (!step) return;
    fired.current = stateKey;
    if (sound) chime();
    // Not cancelled on cleanup: the key above makes sure it runs exactly once.
    window.setTimeout(() => act(step), 0);
    // act is stable enough for this purpose; the key guards repeats.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey, blockComplete, breakComplete, endsAt, sound, breakMinutes]);

  useEffect(() => {
    if (!nudgeDue || !stateKey || nudged.current === stateKey) return;
    nudged.current = stateKey;
    if (sound) chime();
  }, [nudgeDue, stateKey, sound]);

  // Tab title: the time while a timer runs.
  const title = data.task?.title;
  const clock = view ? formatClock(view.clockSeconds) : null;
  useEffect(() => {
    if (!clock || !title) return;
    const before = document.title;
    document.title = `${clock} · ${title}`;
    return () => {
      document.title = before;
    };
  }, [clock, title]);

  return { view, now, pending, error, setError, act };
}

/** A soft two-note chime, only when the timer sound is on in Settings. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [659.25, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.35;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.15, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 1.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.25);
    });
    window.setTimeout(() => ctx.close(), 2000);
  } catch {
    // No audio available: stay silent.
  }
}
