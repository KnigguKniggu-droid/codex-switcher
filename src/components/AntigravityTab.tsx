import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { clockOptions, formatClock } from "../lib/clockFormat";
import type { useAntigravity } from "../hooks/useAntigravity";
import type { useCodexClosePreference } from "../hooks/useCodexClosePreference";
import { antigravityUsage, groupOf, groupUsage, quotaGroups } from "../lib/antigravity";
import { limitWindows, remaining, tightestWindow, toneOf } from "../lib/usageTone";
import { invokeBackend, openExternalUrl } from "../lib/platform";
import { CloseAppDialog } from "./CloseAppDialog";
import { Icon } from "./Icon";
import { MaskIcon } from "./MaskIcon";
import { BigNumber, Reset, Track, windowLabel } from "./UsageBar";

const INSTALL_URL = "https://antigravity.google/docs/getting-started";

interface AntigravityTabProps {
  toolbar: ReactNode;
  /** The models whose limits the ring shows. */
  group: string | null;
  onShowGroup: (group: string | null) => void;
  antigravity: ReturnType<typeof useAntigravity>;
  isMasked: boolean;
  onToggleMask: () => void;
  isCloseOpen: boolean;
  setIsCloseOpen: (isOpen: boolean) => void;
  close: ReturnType<typeof useCodexClosePreference>;
  showToast: (message: string, isError?: boolean) => void;
}

export function AntigravityTab({
  toolbar,
  group,
  onShowGroup,
  antigravity,
  isMasked,
  onToggleMask,
  isCloseOpen,
  setIsCloseOpen,
  close,
  showToast,
}: AntigravityTabProps) {
  const { isInstalled, checkInstalled, quota, auto, changeAuto, running, error, mayReadAlone } = antigravity;
  const { isAutoElsewhere, warmsPartner, readQuota, processInfo, checkProcesses } = antigravity;
  const picked = useRef(group);
  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  // Pointing at a group shows it in the ring, a click keeps it there
  const point = (name: string | null) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => onShowGroup(name ?? picked.current), name ? 110 : 40);
  };
  const [isClosing, setIsClosing] = useState(false);
  const [closeCheck, setCloseCheck] = useState<"running" | "done" | "failed">("running");
  const [closeError, setCloseError] = useState<string | null>(null);

  // The count shown so far can be some seconds old
  useEffect(() => {
    if (!isCloseOpen) return;
    setCloseCheck("running");
    setCloseError(null);
    let isOutdated = false;
    void checkProcesses().then((info) => {
      if (!isOutdated) setCloseCheck(info ? "done" : "failed");
    });
    return () => {
      isOutdated = true;
    };
  }, [checkProcesses, isCloseOpen]);

  const handleClose = async () => {
    setIsClosing(true);
    setCloseError(null);
    try {
      try {
        // Otherwise the choice is only for this time
        if (close.remember) close.rememberSelection();
      } catch (err) {
        showToast(t("Could not save preference: {0}", String(err)), true);
      }
      await invokeBackend("antigravity_close_app", { force: close.forceClose });
      const after = await checkProcesses();
      if (!after) {
        setCloseError(t("Could not check whether Antigravity closed. Try again."));
        return;
      }
      if (after.count > 0) {
        setCloseError(
          t("Antigravity is still running.{0}", close.forceClose ? "" : t("Try again with Force close."))
        );
        return;
      }
      setIsCloseOpen(false);
      showToast(t("Closed Antigravity."));
    } catch (err) {
      setCloseError(String(err));
    } finally {
      setIsClosing(false);
    }
  };
  const closeDialog = isCloseOpen && (
    <CloseAppDialog
      appName="Antigravity"
      desktopName="Antigravity"
      processCount={processInfo?.count ?? 0}
      isSwitch={false}
      blocksSwitching={false}
      notice={
        closeCheck === "failed"
          ? t("Could not check whether Antigravity is running. Cancel and try again.")
          : closeCheck === "running"
            ? t("Checking whether Antigravity is running...")
            : undefined
      }
      error={closeError}
      // The choice is always offered, with the saved one selected
      close={{ ...close, preference: "ask" }}
      isClosing={isClosing}
      busy={isClosing}
      onCancel={() => setIsCloseOpen(false)}
      onConfirm={() => void handleClose()}
    />
  );

  if (isInstalled === null && !error) return closeDialog || null;
  if (isInstalled === false) {
    return (
      <div className="mx-auto flex min-h-[calc(var(--s)+9rem)] max-w-6xl flex-col items-start justify-end px-4 pb-8 sm:px-6">
        {closeDialog}
        <h2 className="verdict mb-2">
          {t("Antigravity CLI is not installed")}
        </h2>
        <p className="mb-5 max-w-lg text-pretty">
          {t("This tab needs Google's Antigravity command line tool. Install it, then check again.")}
        </p>
        <div className="flex gap-2">
          <button
            onClick={() => void openExternalUrl(INSTALL_URL)}
            className="btn btn-solid min-h-12 px-6 text-base"
          >
            {t("How to install")}
          </button>
          <button
            onClick={() => void checkInstalled()}
            className="btn btn-line min-h-12 px-5"
          >
            {t("Check again")}
          </button>
          {auto?.enabled && (
            <button
              onClick={() => void changeAuto({ enabled: false })}
              className="btn btn-line min-h-12 px-5"
            >
              {t("Turn off auto warm-up")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const groups = quota ? quotaGroups(quota) : [];
  const shown = group !== null && groups.includes(group) ? group : groups[0];
  const tightest = quota ? tightestWindow(groupUsage(quota, group)) : null;
  const left = tightest && remaining(tightest.used);
  const tone = toneOf(left);
  const verdict = left === null ? t("Usage not read yet")
    : left < 1 ? t("Used up") : tone === "out" ? t("Almost out") : tone === "low" ? t("Running low") : t("Good to go");

  return (
    <section className="pb-8">
      {closeDialog}
      <div className="hero">
        <div className="hero-side left-4 top-2 sm:left-6">
          <h3 className={`hero-name truncate ${isMasked && quota?.email ? "select-none blur-sm" : ""}`}>
            {quota?.email?.split("@")[0] ?? "Antigravity"}
          </h3>
          <p className={`truncate text-sm text-white/90 ${isMasked && quota?.email ? "select-none blur-sm" : ""}`}>
            {quota?.email ? `@${quota.email.split("@")[1] ?? ""}` : t("Account signed in to Antigravity")}
          </p>
        </div>
        <div className="right-3 top-1.5 flex items-center gap-1 sm:right-5">
          {toolbar}
          {quota?.email && (
            <button onClick={onToggleMask} className="btn btn-icon btn-field" title={isMasked ? t("Show info") : t("Hide info")}>
              <MaskIcon masked={isMasked} />
            </button>
          )}
        </div>
        {quota && groups.map((name, index) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === shown}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") point(name); }}
            onPointerLeave={() => point(null)}
            onClick={() => {
              window.clearTimeout(hoverTimer.current);
              picked.current = name;
              onShowGroup(name);
            }}
            className={`hero-side hero-meters quota-group text-left ${index % 2 ? "right-4 sm:right-6" : "left-4 sm:left-6"}`}
          >
            {limitWindows(antigravityUsage(quota)).filter((limit) => groupOf(limit.name ?? "") === name).map((limit) => (
              <span key={limit.id} className="block">
                <span className="block truncate font-semibold">{windowLabel(limit)}</span>
                <span className="block whitespace-nowrap"><span className="num quota-num font-bold leading-none">{remaining(limit.used).toFixed(0)}%</span> {t("left")}</span>
                <Track limit={limit} onField />
                <span className="quota-reset mt-1 block text-xs text-white/90"><Reset limit={limit} isShort /></span>
              </span>
            ))}
          </button>
        ))}
        {tightest && left !== null && (
          <div className="hero-center">
            <BigNumber value={left} />
            <p className="mt-3 text-sm font-medium">
              {tightest.minutes === 300 ? t("left right now") : t("left for this week")}
              <span className="block font-semibold">{shown}</span>
            </p>
          </div>
        )}
        <div className="hero-say flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="verdict">{verdict}</p>
            {error && <p role="alert" className="mt-1.5 max-w-xl text-pretty">{error}</p>}
            {quota && (
              <p className="mt-1.5 flex items-center gap-1 text-sm">
                {t("Last updated: {0}", formatClock(new Date(quota.read_at * 1000)))}
                <button onClick={readQuota} disabled={running !== null} className="btn btn-icon btn-field" title={t("Refresh usage")}>
                  <Icon name="refresh" className={`size-4.5 ${running === "quota" ? "animate-spin" : ""}`} />
                </button>
              </p>
            )}
          </div>
          {!quota && (
            <button onClick={readQuota} disabled={running !== null} className="btn btn-white min-h-12 px-7 text-base">
              {running === "quota" ? t("Reading...") : t("Read usage")}
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid gap-2 px-4 min-[720px]:grid-cols-2">
      <div data-glass="antigravity-warmup" className="slab px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={antigravity.warmUp}
          disabled={running !== null || !quota?.email}
          title={
            !quota?.email
              ? t("Read the usage first")
              : running === "warmup"
                ? t("Sending warm-up request...")
                : t("Send one short message for each chosen group whose 5h window is closed")
          }
          aria-label={t("Warm up")}
          className="btn btn-white"
        >
          <Icon name="bolt" className={`size-4.5 ${running === "warmup" ? "animate-pulse" : ""}`} />{t("Warm up")}
        </button>
        <button
          onClick={antigravity.toggleAuto}
          disabled={!antigravity.canToggleAuto}
          aria-pressed={!!auto?.enabled}
          title={auto?.enabled ? t("Disable auto warm-up") : t("Enable auto warm-up")}
          className="btn btn-line"
        >
          <Icon name="repeat" />{t("Auto warm-up")} {auto?.enabled ? t("on") : t("off")}
        </button>
      </div>
      {auto?.enabled && (
        <p className="mt-3 text-xs text-gray-200">
          {auto.problem ? t("Auto warm-up is waiting: {0}. ", auto.problem) : ""}
          {auto.next_at
            ? t("Next auto warm-up check: {0}", new Date(auto.next_at * 1000).toLocaleString([], { weekday: "short", ...clockOptions() }))
            : t("Auto warm-up starts in a moment")}
        </p>
      )}
      {isAutoElsewhere && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          {t("Auto is on for")} <span className={isMasked ? "select-none blur-sm" : ""}>{auto?.email}</span>{t(", not for the account shown. To use this one, switch auto off and on again.")}
        </p>
      )}
      <p className="mt-3 text-xs text-gray-200">
        {t("This tab runs Google's agy with the account signed in to Antigravity.")}{" "}
        {mayReadAlone
          ? t("While it is open, the usage is read every 5 minutes.")
          : t("Once you have read the usage, it is read every 5 minutes while this tab is open.")}{" "}
        {t("To use another account, switch in Antigravity.")}
      </p>
      </div>
      <div data-glass="antigravity-partner" className="slab px-5 py-4">
      <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
        <input
          type="checkbox"
          checked={warmsPartner}
          onChange={(e) => void changeAuto({ withPartner: e.target.checked, email: quota?.email })}
          disabled={!auto || !quota?.email || running === "warmup" || isAutoElsewhere}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          {t("Also warm up the Claude and GPT models inside Antigravity")}
          <span className="block text-xs text-gray-200">
            {t("Not your accounts in the Claude and Codex tabs. A message used about 1% of the weekly Claude & GPT quota in Antigravity when tried.")}
          </span>
        </span>
      </label>
      </div>
      </div>
    </section>
  );
}
