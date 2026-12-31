import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { Icon } from "./Icon";
import { formatScheduleTime } from "../lib/clockFormat";
import { nextWarmupTime, normalizeTimedWarmupTimes, readTimedWarmupTimes } from "../lib/autoWarmup";

interface WarmupActionsProps {
  warmingAll: boolean;
  warmupDisabled: boolean;
  onWarmupAll: () => void;
  /** There is only one account to warm up. */
  isSingle?: boolean;
  /** Set when only some accounts have it on. */
  autoCount?: string;
  autoEnabled: boolean;
  autoDisabled: boolean;
  autoTitle: string;
  onToggleAuto: () => void;
  hostSchedule?: { hostTime: string; timeZone: string };
  timerDisabled?: boolean;
  timerError?: string | null;
  timerEnabled: boolean;
  timerRunning: boolean;
  timerTimes: string[];
  onTimerEnabledChange: (enabled: boolean) => void;
  onTimerTimesChange: (times: string[]) => void | Promise<boolean>;
}

/** Warm-up buttons of the selected provider. */
export function WarmupActions({
  warmingAll,
  warmupDisabled,
  onWarmupAll,
  isSingle = false,
  autoCount,
  autoEnabled,
  autoDisabled,
  autoTitle,
  onToggleAuto,
  timerEnabled,
  hostSchedule,
  timerDisabled,
  timerError,
  timerRunning,
  timerTimes,
  onTimerEnabledChange,
  onTimerTimesChange,
}: WarmupActionsProps) {
  const [isTimerOpen, setIsTimerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const legacyTimes = hostSchedule && isTimerOpen && !timerTimes.length ? readTimedWarmupTimes() : [];
  const nextTime = timerEnabled ? nextWarmupTime(timerTimes, hostSchedule?.hostTime) : undefined;
  const timerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const repeated = timerTimes.includes(draft);
  const panelRef = useRef<HTMLDivElement>(null);

  // The toolbar wraps on small windows. Measure its real edge, and keep the
  // time input reachable even with a long list or an on-screen keyboard.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || !isTimerOpen) return;
    const viewport = window.visualViewport;
    const fit = () => {
      const anchor = panel.offsetParent?.getBoundingClientRect();
      if (!anchor) return;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
      panel.style.maxHeight = `${bottom - 24}px`;
      // Moves up over its button rather than hiding the end of the list
      const hidden = Math.max(0, anchor.bottom + panel.offsetHeight + 14 - bottom);
      panel.style.top = `calc(100% - ${hidden}px)`;
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit);
    viewport?.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
      viewport?.removeEventListener("resize", fit);
    };
  }, [isTimerOpen]);

  useEffect(() => {
    if (!isTimerOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (!timerRef.current?.contains(event.target as Node)) setIsTimerOpen(false);
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsTimerOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isTimerOpen]);

  const addTime = async () => {
    if (timerDisabled || repeated) return;
    const [time] = normalizeTimedWarmupTimes([draft]);
    if (!time) return;
    const saved = await onTimerTimesChange(normalizeTimedWarmupTimes([...timerTimes, time]));
    if (saved !== false) setDraft(current => current === draft ? "" : current);
  };

  const isElsewhere = hostSchedule && hostSchedule.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hint = "block text-xs text-gray-600 dark:text-gray-300";

  return (
    <div className="relative" ref={timerRef}>
      <button
        type="button"
        onClick={() => setIsTimerOpen((prev) => !prev)}
        ref={triggerRef}
        aria-expanded={isTimerOpen}
        className="btn btn-quiet"
        title={t("Start 5-hour windows early")}
      >
        <Icon name="bolt" className={`size-4.5 ${warmingAll || timerRunning ? "animate-pulse" : ""}`} />
        {t("Warm-up")}
        {nextTime ? <span className="max-[719px]:hidden">{formatScheduleTime(nextTime)}</span> : autoEnabled && <span>{t("on")}</span>}
      </button>
      {isTimerOpen && (
        <div
          ref={panelRef}
          className="menu covers-action absolute -right-20 z-50 my-1.5 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3.5 overflow-y-auto overscroll-contain !p-4 text-sm"
        >
          <p className="text-pretty text-gray-600 dark:text-gray-300">
            {t("A warm-up sends one tiny message. It starts the 5-hour window now, so it also refills sooner.")}
          </p>
          <button type="button" onClick={onWarmupAll} disabled={warmingAll || warmupDisabled} className="btn btn-solid shrink-0">
            {warmingAll
              ? (isSingle ? t("Warming this account") : t("Warming all accounts"))
              : (isSingle ? t("Warm up this account") : t("Warm up all accounts"))}
          </button>
          <label className="flex items-start justify-between gap-3">
            <span>
              <span className="font-medium">{t("Automatic")}</span>
              <span className={hint}>{autoCount ?? autoTitle}</span>
            </span>
            <input type="checkbox" role="switch" checked={autoEnabled} disabled={autoDisabled} onChange={onToggleAuto} className="switch" />
          </label>
          <div>
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="font-medium">{t("At set times")}</span>
                {!isSingle && <span className={hint}>{t("Every account, once at each time")}</span>}
                {isElsewhere && (
                  <span className={hint}>{t("Host time")} {formatScheduleTime(hostSchedule.hostTime)} {hostSchedule.timeZone}</span>
                )}
              </span>
              <input type="checkbox" role="switch" checked={timerEnabled} disabled={timerDisabled}
                onChange={(e) => onTimerEnabledChange(e.target.checked)} className="switch" />
            </label>
            {timerError && <p role="alert" className="mt-2 shrink-0 text-xs text-red-700 dark:text-red-300">{timerError}</p>}
            {legacyTimes.length > 0 && (
              <button type="button" className="mt-2 max-h-20 shrink-0 overflow-y-auto text-left text-xs text-blue-700 underline dark:text-blue-300" disabled={timerDisabled} onClick={() => onTimerTimesChange(legacyTimes)}>
                {t("Use previous times ({0})", legacyTimes.map(time => formatScheduleTime(time)).join(", "))}
              </button>
            )}
            <div className="mt-2 min-h-8 space-y-1 overflow-y-auto">
              {timerTimes.length === 0 ? (
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {timerEnabled ? t("Add a time to begin.") : t("No times added yet.")}
                </p>
              ) : (
                timerTimes.map((time) => (
                  <div
                    key={time}
                    className="flex items-center justify-between rounded-md bg-gray-100 px-2.5 py-1 text-sm dark:bg-gray-700"
                  >
                    <span className=" text-gray-800 dark:text-gray-100">{formatScheduleTime(time)}</span>
                    <button
                      type="button"
                      disabled={timerDisabled}
                      onClick={() => onTimerTimesChange(timerTimes.filter((entry) => entry !== time))}
                      aria-label={t("Remove {0}", formatScheduleTime(time))}
                      className="grid size-7 place-items-center rounded text-gray-500 hover:text-red-700 dark:text-gray-300 dark:hover:text-red-300"
                      title={t("Remove {0}", formatScheduleTime(time))}
                    >
                      <Icon name="close" className="size-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="mt-2 flex shrink-0 items-center gap-2">
              <input
                type="time"
                aria-label={t("Warm-up time")}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void addTime();
                }}
                className="h-9 min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
              />
              <button
                type="button"
                onClick={addTime}
                disabled={!draft || repeated || timerDisabled}
                className="btn btn-line"
              >
                {t("Add")}
              </button>
            </div>
            {repeated && <p role="status" className="mt-1 text-xs text-gray-600 dark:text-gray-300">{t("This time is already scheduled.")}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
