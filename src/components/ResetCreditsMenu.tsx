import { useId, useLayoutEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import type { RedemptionReport } from "../hooks/useWarmupPolicy";
import { t } from "../i18n";
import type { AccountResetCredits } from "../types";
import { formatResetCreditDateTime, getResetCreditDetails } from "../lib/resetCredits";

function formatExpiryDetail(expiresAt: string | null, compact = false): string {
  const expiry = formatResetCreditDateTime(expiresAt, { compact });
  if (expiry === "No expiry" || expiry === "Expiry unavailable") return t(expiry);
  return t("Expires {0}", expiry);
}

export interface AutomaticReset {
  enabled: boolean;
  saving: boolean;
  last?: RedemptionReport;
  setEnabled: (enabled: boolean, onError: (message: string) => void) => void;
}

function resultLabel(result: RedemptionReport) {
  switch (result.outcome) {
    case "reset": return t("Limits reset");
    case "nothing_to_reset": return t("Nothing to reset");
    case "already_redeemed": return t("Already redeemed");
    case "no_credit": return t("Credit unavailable");
    default: return t("Reset unconfirmed. Check your account before trying manually.");
  }
}

export function ResetCreditsMenu({
  accountName,
  automatic,
  resetCredits,
  unverified,
  onField = false,
  isOpen,
  setIsOpen,
}: {
  accountName: string | null;
  automatic?: AutomaticReset;
  resetCredits: AccountResetCredits | null;
  unverified: boolean;
  onField?: boolean;
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}) {
  const [error, setError] = useState("");
  const titleId = useId();
  const hintId = useId();
  const accountId = useId();
  const checkbox = useRef<HTMLInputElement>(null);
  const closeRequested = useRef(false);
  const saving = automatic?.saving;
  const close = () => {
    if (saving) closeRequested.current = true;
    else setIsOpen(false);
  };

  useLayoutEffect(() => {
    if (!isOpen || saving) return;
    // Restore focus after the checkbox was disabled. Honor Escape during the
    // write, but keep a failed change visible so it can be retried.
    if (closeRequested.current && !error) setIsOpen(false);
    else checkbox.current?.focus({ preventScroll: true });
    closeRequested.current = false;
  }, [isOpen, saving, error, setIsOpen]);

  const { count, available, nextExpiry } = getResetCreditDetails(resetCredits);
  if (!automatic && !count) return null;

  const unknownDetails = Math.max(0, count - available.length);
  const expiryDate = nextExpiry ? new Date(nextExpiry) : null;
  const lastDay = expiryDate && !Number.isNaN(expiryDate.getTime())
    ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(expiryDate) : null;
  const countLabel = count === 1 ? t("1 reset") : t("{0} resets", count);
  const setting = automatic?.enabled ? t("Auto-reset on") : t("Auto-reset off");

  return (
    <>
      {(count > 0 || automatic?.enabled) && <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setError("");
          setIsOpen(true);
        }}
        className={`flex min-w-0 max-w-full items-center gap-1 rounded py-0.5 ${onField
          ? "text-white/85 hover:bg-black/20 hover:text-white"
          : `hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-100`}`}
        title={nextExpiry ? `${countLabel} · ${formatExpiryDetail(nextExpiry)}`
          : count ? countLabel : t("Automatic reset settings")}
      >
        {count > 0 && (
          <>
            <span className="truncate font-medium">
              {!lastDay ? countLabel : count === 1 ? t("1 reset until {0}", lastDay) : t("{0} resets, next until {1}", count, lastDay)}
            </span>
          </>
        )}
        {(!count || automatic?.enabled) && (
          <span className="shrink-0">{count > 0 && "· "}{setting}</span>
        )}
        <svg className="h-3 w-3 shrink-0" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="m4.5 3 3 3-3 3" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
        </svg>
      </button>}

      {isOpen && (
        <Modal labelledBy={titleId} describedBy={accountId} onCancel={close}>
          <div className="flex max-h-[calc(100dvh-2rem)] flex-col text-left text-sm">
            <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5 sm:p-6 [@media(max-height:28rem)]:space-y-2 [@media(max-height:28rem)]:py-3">
              <div>
                <h2 id={titleId} className="text-3xl font-bold tracking-[-0.022em]">{t("Reset credits")}</h2>
                <p id={accountId} className="truncate text-gray-500 dark:text-gray-400">{accountName || t("Account details hidden")}</p>
                <p className="mt-3 text-pretty">{t("A reset credit refills this account's usage before the normal reset time.")}</p>
              </div>
              {automatic && (
                <div>
                  <label className="flex cursor-pointer items-start gap-2 font-medium">
                    <input
                      ref={checkbox}
                      type="checkbox"
                      aria-describedby={hintId}
                      className="mt-0.5 h-4 w-4 shrink-0"
                      checked={automatic.enabled}
                      disabled={saving}
                      onChange={event => {
                        setError("");
                        automatic.setEnabled(event.target.checked, setError);
                      }}
                    />
                    {t("Use resets in the last minute before expiry")}
                  </label>
                  <p id={hintId} className="ml-6 mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-300">
                    {t("Uses the credit even if you still have usage left. Codex Switcher must be open.")}
                  </p>
                  {error && <p role="alert" className="mt-2 text-xs leading-relaxed text-red-600 dark:text-red-400">{error}</p>}
                  {automatic.last && (
                    <p role="status" className="mt-2 text-xs text-gray-600 dark:text-gray-300">
                      {formatResetCreditDateTime(new Date(automatic.last.at).toISOString())} · {resultLabel(automatic.last)}
                    </p>
                  )}
                </div>
              )}
              {unverified && (
                <p role="status" className="text-amber-700 dark:text-amber-300">
                  {t("Reset credits could not be checked. Your reset count may be out of date.")}
                </p>
              )}
              {resetCredits ? (
                <div>
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span>{t("Available resets")}</span>
                    <span>{count}</span>
                  </div>
                  {!available.length && nextExpiry && (
                    <p className="mt-2 text-gray-600 dark:text-gray-300">{formatExpiryDetail(nextExpiry)}</p>
                  )}
                  <ol className="divide-y divide-gray-100 dark:divide-gray-800">
                    {available.map((credit) => (
                      <li key={credit.id} className="flex items-start gap-2.5 py-2">
                                                <div className="min-w-0">
                          {credit.title?.trim() && <p className="truncate font-medium">{credit.title}</p>}
                          <p className="text-gray-600 dark:text-gray-300">{formatExpiryDetail(credit.expires_at)}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {unknownDetails > 0 && !(count === 1 && nextExpiry) && (
                    <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {unknownDetails === 1
                        ? t("No expiry details for 1 credit.")
                        : t("No expiry details for {0} credits.", unknownDetails)}
                    </p>
                  )}
                </div>
              ) : !unverified && <p role="status">{t("Checking resets…")}</p>}
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 px-5 py-3 sm:px-6 [@media(max-height:28rem)]:py-2">
              {available.length > 0 && <p className="mr-auto text-xs text-gray-500 dark:text-gray-400">{t("Times shown in your local time")}</p>}
              <button
                type="button"
                onClick={close}
                disabled={saving}
                className="btn btn-solid px-5"
              >
                {saving ? t("Working…") : t("Done")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
