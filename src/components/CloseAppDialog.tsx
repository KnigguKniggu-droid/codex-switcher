import type { ReactNode } from "react";
import { t } from "../i18n";
import { Modal } from "./Modal";
import type { useCodexClosePreference } from "../hooks/useCodexClosePreference";
import type { useDesktopReopen } from "../hooks/useDesktopReopen";

interface CloseAppDialogProps {
  appName: string;
  desktopName: string;
  processCount: number;
  /** The account is switched once the app is closed. */
  isSwitch: boolean;
  /** Accounts can be switched only while it is closed. */
  blocksSwitching?: boolean;
  pendingName?: string;
  close: ReturnType<typeof useCodexClosePreference>;
  /** Left out for an app that stays closed. */
  reopen?: ReturnType<typeof useDesktopReopen>;
  isClosing: boolean;
  /** Why it cannot be confirmed yet. */
  notice?: string;
  error?: string | null;
  busy: boolean;
  closeNote?: string;
  reopenNote?: string;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}

/** Asks before an app is closed, also to switch its account. */
export function CloseAppDialog({
  appName, desktopName, processCount, isSwitch, blocksSwitching = true, pendingName, close, reopen,
  isClosing, notice, error, busy, closeNote, reopenNote, onCancel, onConfirm, children,
}: CloseAppDialogProps) {
  const asksClose = close.preference === "ask";
  const asksReopen = !!reopen?.available && reopen.preference === "ask";
  const isRemembered = (!asksClose || close.remember) && (!asksReopen || !!reopen?.remember);
  const remember = (isOn: boolean) => {
    if (asksClose) close.setRemember(isOn);
    if (asksReopen) reopen?.setRemember(isOn);
  };
  const check = "size-4 shrink-0";

  return (
    <Modal labelledBy="close-app-title" onCancel={busy ? undefined : onCancel}>
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col text-sm">
        <div className="min-h-0 space-y-4 overflow-y-auto p-6">
          <div>
            <h2 id="close-app-title" className="text-3xl font-bold leading-[1.05] tracking-[-0.022em] text-balance [overflow-wrap:anywhere]">
              {pendingName ? t("Switch to {0}?", pendingName) : t("Close {0}?", appName)}
            </h2>
            <p className="mt-3 text-base text-gray-600 dark:text-gray-300">
              {isSwitch && blocksSwitching
                ? t("{0} has to close to change account. Your chats stay where they are.", appName)
                : processCount === 1
                  ? t("This closes {0}.", appName)
                  : t("This closes {0} running {1} processes.", processCount, appName)}
              {closeNote && ` ${closeNote}`}
            </p>
          </div>
          {reopen?.checking && (
            <p className="text-gray-500 dark:text-gray-400">{t("Checking for a desktop app to reopen...")}</p>
          )}
          {reopen && !reopen.checking && !asksReopen && (
            <p className="text-gray-600 dark:text-gray-300">
              {!reopen.available
                ? t("No supported desktop app could be identified for reopening.")
                : reopen.preference === "always"
                  ? t("{0} will reopen automatically.", desktopName)
                  : t("{0} will stay closed.", desktopName)}
              {reopen.available && ` ${t("You can change this in Settings.")}`}
            </p>
          )}
          {(asksReopen || asksClose) && (
            <div className="space-y-3">
              {asksReopen && (
                <label className="flex items-start gap-2.5">
                  <input type="checkbox" checked={reopen.reopen} onChange={(event) => reopen.setReopen(event.target.checked)} disabled={busy} className={`${check} mt-0.5`} />
                  <span>
                    {t("Open {0} again afterwards", desktopName)}
                    {reopenNote && <span className="block text-xs text-gray-500 dark:text-gray-400">{reopenNote}</span>}
                  </span>
                </label>
              )}
              {children}
              <label className="flex items-center gap-2.5">
                <input type="checkbox" checked={isRemembered} onChange={(event) => remember(event.target.checked)} disabled={busy} className={check} />
                {t("Don't ask again")}
              </label>
            </div>
          )}
          {!asksReopen && !asksClose && children}
          {asksClose ? (
            <details open={close.forceClose || undefined} className="text-gray-600 dark:text-gray-300">
              <summary className="w-fit underline underline-offset-4">{t("{0} won't close?", appName)}</summary>
              <label className="mt-3 flex items-start gap-2.5">
                <input type="checkbox" checked={close.forceClose} onChange={(event) => close.setForceClose(event.target.checked)} disabled={busy} className={`${check} mt-0.5`} />
                <span>
                  {t("Force close")} {appName}
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{t("Stops {0} immediately. Unsaved work may be lost.", appName)}</span>
                </span>
              </label>
            </details>
          ) : close.forceClose && (
            <p className="text-red-700 dark:text-red-300">{t("Stops {0} immediately. Unsaved work may be lost.", appName)}</p>
          )}
          {notice && <p role="status" className="text-gray-600 dark:text-gray-300">{notice}</p>}
          {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        </div>
        <div className="flex shrink-0 gap-2 px-6 pb-6">
          <button onClick={onCancel} disabled={busy} className="btn btn-line min-h-12 px-5">{t("Cancel")}</button>
          <button onClick={onConfirm} disabled={isClosing || reopen?.checking || notice !== undefined}
            className={`btn min-h-12 flex-1 px-5 text-base ${close.forceClose ? "bg-red-700 text-white hover:bg-red-800" : "btn-solid"}`}>
            {isClosing
              ? (close.forceClose ? t("Force closing...") : t("Closing..."))
              : isSwitch ? t("Switch account") : t("Close {0}", appName)}
          </button>
        </div>
      </div>
    </Modal>
  );
}
