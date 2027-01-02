import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { t } from "../i18n";
import type { UsageInfo } from "../types";
import { limitWindows, remaining, tightestWindow, usageTone } from "../lib/usageTone";
import { Icon } from "./Icon";
import { Select } from "./Select";

export type AccountSort =
  | "best_first"
  | "deadline_asc"
  | "deadline_desc"
  | "remaining_desc"
  | "remaining_asc"
  | "subscription_asc"
  | "subscription_desc";

interface ListedAccount {
  id: string;
  name: string;
  email: string | null;
  subscription_expires_at?: string | null;
  usage?: UsageInfo;
}

interface AccountListProps<T extends ListedAccount> {
  accounts: T[];
  activeAccount: T | undefined;
  loading: boolean;
  error: string | null;
  renderError?: (message: string) => ReactNode;
  /** Provider named in the texts, left out for Codex. */
  label?: string;
  emptyHint: string;
  onAdd: () => void;
  /** `null` while the search is closed. */
  searchQuery: string | null;
  onSearchChange: (query: string) => void;
  sort: AccountSort;
  onSortChange: (sort: AccountSort) => void;
  /** The accounts have an expiry date to sort by. */
  hasExpiry?: boolean;
  /**
   * Without a key of its own, the card of the active account stays in place and
   * shows the new account after a switch.
   */
  renderCard: (account: T, isBest?: boolean, suggestion?: T, wait?: { account: T; at: number }) => ReactNode;
  /** Leaves out accounts that cannot be switched to yet. */
  canSwitch?: (account: T) => boolean;
  /** Actions for all accounts, beside the heading of the list. */
  toolbar?: ReactNode;
  /** Reports that belong above the list. */
  notices?: ReactNode;
  /** A quiet line under the list. */
  footer?: ReactNode;
}

function getPreferredUsedPercent(usage: UsageInfo | undefined): number | null | undefined {
  return usage?.primary_used_percent ?? usage?.secondary_used_percent;
}

function getPreferredResetsAt(usage: UsageInfo | undefined): number | null | undefined {
  return usage?.primary_resets_at ?? usage?.secondary_resets_at;
}

function matchesSearch(account: ListedAccount, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;

  return (
    account.name.toLowerCase().includes(normalizedQuery) ||
    account.email?.toLowerCase().includes(normalizedQuery) === true
  );
}

function sortAccounts<T extends ListedAccount>(accounts: T[], sort: AccountSort): T[] {
  const getResetDeadline = (resetAt: number | null | undefined) =>
    resetAt ?? Number.POSITIVE_INFINITY;

  const getSubscriptionDeadline = (expiresAt: string | null | undefined) => {
    if (!expiresAt) return null;
    const timestamp = new Date(expiresAt).getTime();
    return Number.isNaN(timestamp) ? null : timestamp;
  };

  const compareOptionalNumber = (
    aValue: number | null,
    bValue: number | null,
    direction: "asc" | "desc"
  ) => {
    if (aValue === null && bValue === null) return 0;
    if (aValue === null) return 1;
    if (bValue === null) return -1;
    return direction === "asc" ? aValue - bValue : bValue - aValue;
  };

  const getRemainingPercent = (usedPercent: number | null | undefined) => {
    if (usedPercent === null || usedPercent === undefined) {
      return Number.NEGATIVE_INFINITY;
    }
    return Math.max(0, 100 - usedPercent);
  };

  const getTightest = (usage: UsageInfo | undefined) => {
    const tightest = tightestWindow(usage);
    return tightest ? remaining(tightest.used) : -1;
  };

  return [...accounts].sort((a, b) => {
    if (sort === "best_first") {
      const difference = getTightest(b.usage) - getTightest(a.usage);
      if (difference !== 0) return difference;
    }
    if (
      sort === "subscription_asc" ||
      sort === "subscription_desc"
    ) {
      const subscriptionDiff = compareOptionalNumber(
        getSubscriptionDeadline(a.subscription_expires_at),
        getSubscriptionDeadline(b.subscription_expires_at),
        sort === "subscription_asc" ? "asc" : "desc"
      );
      if (subscriptionDiff !== 0) return subscriptionDiff;

      const deadlineDiff =
        getResetDeadline(getPreferredResetsAt(a.usage)) -
        getResetDeadline(getPreferredResetsAt(b.usage));
      if (deadlineDiff !== 0) return deadlineDiff;

      const remainingDiff =
        getRemainingPercent(getPreferredUsedPercent(b.usage)) -
        getRemainingPercent(getPreferredUsedPercent(a.usage));
      if (remainingDiff !== 0) return remainingDiff;

      return a.name.localeCompare(b.name);
    }

    if (sort === "deadline_asc" || sort === "deadline_desc") {
      const deadlineDiff =
        getResetDeadline(getPreferredResetsAt(a.usage)) -
        getResetDeadline(getPreferredResetsAt(b.usage));
      if (deadlineDiff !== 0) {
        return sort === "deadline_asc" ? deadlineDiff : -deadlineDiff;
      }
      const remainingDiff =
        getRemainingPercent(getPreferredUsedPercent(b.usage)) -
        getRemainingPercent(getPreferredUsedPercent(a.usage));
      if (remainingDiff !== 0) return remainingDiff;
      return a.name.localeCompare(b.name);
    }

    const remainingDiff =
      getRemainingPercent(getPreferredUsedPercent(b.usage)) -
      getRemainingPercent(getPreferredUsedPercent(a.usage));
    if (sort === "remaining_desc" && remainingDiff !== 0) {
      return remainingDiff;
    }
    if (sort === "remaining_asc" && remainingDiff !== 0) {
      return -remainingDiff;
    }
    const deadlineDiff =
      getResetDeadline(getPreferredResetsAt(a.usage)) -
      getResetDeadline(getPreferredResetsAt(b.usage));
    if (deadlineDiff !== 0) return deadlineDiff;
    return a.name.localeCompare(b.name);
  });
}

/** The accounts of a provider, the active one first. */
export function AccountList<T extends ListedAccount>({
  accounts,
  activeAccount,
  loading,
  error,
  renderError,
  label,
  emptyHint,
  onAdd,
  searchQuery,
  onSearchChange,
  sort,
  onSortChange,
  hasExpiry = false,
  renderCard,
  canSwitch,
  toolbar,
  notices,
  footer,
}: AccountListProps<T>) {
  const normalizedQuery = searchQuery?.trim().toLowerCase() ?? "";
  const shownSort = !hasExpiry && sort.startsWith("subscription") ? "deadline_asc" : sort;
  // While the pointer is on the list, fresh numbers must not move another account under it
  const [isHeld, setIsHeld] = useState(false);
  const shown = useRef<{ sort: AccountSort; ids: string[] }>({ sort: shownSort, ids: [] });
  const otherAccounts = useMemo(() => {
    const sorted = sortAccounts(accounts.filter((account) => account !== activeAccount), shownSort);
    if (!isHeld || shown.current.sort !== shownSort || shown.current.ids.length !== sorted.length) return sorted;
    const byId = new Map(sorted.map((account) => [account.id, account]));
    const added = sorted.filter((account) => !shown.current.ids.includes(account.id));
    // After a switch the previous account takes the place of the new one
    return shown.current.ids.map((id) => byId.get(id) ?? added.shift()!);
  }, [accounts, activeAccount, shownSort, isHeld]);
  useLayoutEffect(() => {
    shown.current = { sort: shownSort, ids: otherAccounts.map((account) => account.id) };
  }, [otherAccounts, shownSort]);
  const visibleOtherAccounts = otherAccounts.filter((account) =>
    matchesSearch(account, normalizedQuery)
  );
  const isActiveVisible =
    activeAccount !== undefined && matchesSearch(activeAccount, normalizedQuery);
  // The one worth switching to: most left on the limit that would stop it first
  const best = useMemo(() => {
    let found: { account: T; left: number } | undefined;
    for (const account of otherAccounts) {
      const tightest = tightestWindow(account.usage);
      const left = tightest ? remaining(tightest.used) : 0;
      if (left > 10 && canSwitch?.(account) !== false && (!found || left > found.left)) found = { account, left };
    }
    return found;
  }, [otherAccounts, canSwitch]);
  const activeTightest = tightestWindow(activeAccount?.usage);
  const suggestion = best && best.left > (activeTightest ? remaining(activeTightest.used) : 0) ? best.account : undefined;
  // The active account says it itself once it runs low
  const activeTone = usageTone(activeAccount?.usage);
  const isSaidAbove = isActiveVisible && (activeTone === "low" || activeTone === "out" || !!activeAccount?.usage?.error);
  // With nowhere to go, the account that has room again first
  const wait = useMemo(() => {
    if (best || accounts.length < 2) return undefined;
    let first: { account: T; at: number } | undefined;
    for (const account of accounts) {
      if (account !== activeAccount && canSwitch?.(account) === false) continue;
      const full = limitWindows(account.usage).filter((limit) => remaining(limit.used) <= 10);
      if (full.length === 0 || full.some((limit) => !limit.resetsAt)) continue;
      const at = Math.max(...full.map((limit) => limit.resetsAt!));
      if (!first || at < first.at) first = { account, at };
    }
    return first;
  }, [accounts, activeAccount, best, canSwitch]);
  // A click aimed at a button just before it changed to another account is dropped
  const suggestedId = isSaidAbove ? suggestion?.id ?? "" : "";
  const targets = [suggestedId, ...otherAccounts.map((account) => account.id)].join();
  const before = useRef<string[]>([]);
  const changed = useRef({ at: -Infinity, ids: [] as string[] });
  useLayoutEffect(() => {
    const now = targets.split(",");
    // Only places that already offered someone else count, not ones that were empty
    const ids = now.filter((id, place) => before.current[place] && before.current[place] !== id);
    if (ids.length > 0) changed.current = { at: performance.now(), ids };
    before.current = now;
  }, [targets]);
  const dropStaleClick = (event: ReactMouseEvent) => {
    const id = (event.target as Element).closest<HTMLElement>("[data-go]")?.dataset.go;
    if (!id || performance.now() - changed.current.at > 500 || !changed.current.ids.includes(id)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const accountsLabel = label ? `${label} ${t("accounts")}` : t("accounts");

  // After a switch the rows slide to their new places
  const list = useRef<HTMLDivElement>(null);
  const spots = useRef(new Map<string, { x: number; y: number }>());
  const order = visibleOtherAccounts.map((account) => account.id).join();
  useLayoutEffect(() => {
    const isStill = !!normalizedQuery || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { x: number; y: number }>();
    for (const row of list.current?.querySelectorAll<HTMLElement>("[data-glass]") ?? []) {
      const id = row.dataset.glass!;
      const old = spots.current.get(id);
      const spot = { x: row.offsetLeft, y: row.offsetTop };
      next.set(id, spot);
      if (isStill || spots.current.size === 0 || (old?.x === spot.x && old.y === spot.y)) continue;
      if (old === undefined) row.animate({ opacity: [0, 1] }, { duration: 200, delay: 260, fill: "backwards" });
      else {
        // Glass drawn by the scene would come a frame late, so a moving tile carries its own
        row.dataset.moving = "";
        const slide = row.animate({ transform: [`translate(${old.x - spot.x}px, ${old.y - spot.y}px)`, "none"] }, { duration: 280, delay: 120, fill: "backwards", easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
        slide.onfinish = slide.oncancel = () => { delete row.dataset.moving; };
      }
    }
    spots.current = next;
  }, [order, normalizedQuery]);

  // Ctrl+1 switches to the first account of the list, Ctrl+2 to the second
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.repeat || !/^[1-9]$/.test(event.key)) return;
      if (document.querySelector("dialog[open]")) return;
      const button = list.current?.children[Number(event.key) - 1]?.querySelector<HTMLButtonElement>("[data-go]");
      if (!button) return;
      event.preventDefault();
      button.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const page = (children: ReactNode) => (
    <div className="w-full px-4 pb-4 sm:px-6">
      {notices}
      {children}
      {footer}
    </div>
  );

  if (loading && accounts.length === 0) {
    return page(
      <div role="status" className="flex min-h-[calc(var(--s)+4rem)] flex-col justify-end">
        <p className="verdict">{t("Loading your accounts")}</p>
        <span className="sr-only">{accountsLabel}</span>
      </div>
    );
  }

  if (error) {
    if (renderError) return page(renderError(error));
    return page(
      <div role="alert" className="flex min-h-[calc(var(--s)+4rem)] max-w-2xl flex-col justify-end">
        <p className="verdict">{t("Failed to load")} {accountsLabel}</p>
        <p className="mt-2 [overflow-wrap:anywhere]">{error}</p>
      </div>
    );
  }

  if (accounts.length === 0) {
    return page(
      <div className="flex min-h-[calc(var(--s)+10.5rem)] flex-col items-start justify-end [@media(max-height:36rem)]:min-h-[calc(var(--s)+4rem)]">
        <h2 className="text-5xl font-extrabold tracking-[-0.022em]">{t("No accounts yet")}</h2>
        <p className="mb-5 mt-3 max-w-lg text-pretty">{t("Sign in to each of your accounts once. The logins stay on this computer, and after that you switch between them here.")}</p>
        <span className="sr-only">{t(emptyHint)}</span>
        <button onClick={onAdd} className="btn btn-solid min-h-12 px-7 text-base">
          <Icon name="plus" />{t("Add account")}
        </button>
      </div>
    );
  }

  return (
    <div onClickCapture={dropStaleClick} className="flex min-h-[calc(100dvh-3rem)] flex-col">
    {isActiveVisible && (
      <section className="contents" aria-label={t("Active Account")}>{renderCard(activeAccount, false, suggestion, wait)}</section>
    )}
    {!activeAccount && !normalizedQuery && (
      <div className="flex min-h-[calc(var(--s)-3rem)] flex-col justify-end px-4 pb-1 sm:px-6">
        <h2 className="verdict">{t("No account in use")}</h2>
        <p className="mt-1.5">{t("Switch to one of the accounts below to use it.")}</p>
      </div>
    )}
    {page(<>
      {normalizedQuery && !isActiveVisible && visibleOtherAccounts.length === 0 && (
        <div className="py-10">
          <h2 className="text-lg font-semibold">{t("No matching accounts")}</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {t("Try a different account name or email address.")}
          </p>
        </div>
      )}

      {searchQuery !== null && (
        <div className="relative w-full">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-gray-500 dark:text-gray-400">
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" strokeLinecap="round" />
            </svg>
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("Search accounts by name or email")}
            aria-label={t("Search accounts")}
            autoFocus
            className="w-full mt-2 rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-10 text-sm text-gray-900 transition-colors placeholder:text-gray-400 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder:text-gray-500 dark:focus:border-gray-600 dark:focus:ring-gray-800"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label={t("Clear account search")}
              className="absolute inset-y-0 right-2 flex items-center px-2 text-gray-400 transition-colors hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="m8 8 8 8M16 8l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      )}

      {(visibleOtherAccounts.length > 0 || !normalizedQuery) && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-4">
            <h2 className="whitespace-nowrap text-lg font-semibold">
              {activeAccount ? t("Other accounts") : t("Accounts")}
              {normalizedQuery && ` (${visibleOtherAccounts.length}${t(" of ")}${otherAccounts.length})`}
            </h2>
            <div className="flex min-w-0 max-w-full items-center gap-1">
              {otherAccounts.length > 1 && <>
              <label htmlFor="other-accounts-sort" className="sr-only text-xs text-gray-500 dark:text-gray-400">
                {t("Sort")}
              </label>
              <Select
                id="other-accounts-sort"
                value={shownSort}
                onChange={(e) =>
                  onSortChange(e.target.value as AccountSort)
                }
                className="h-9 [field-sizing:content] rounded-lg bg-transparent text-sm text-gray-700 hover:bg-gray-200 dark:text-gray-200 dark:hover:bg-gray-800 dark:[&>option]:bg-gray-800"
              >
                <option value="best_first">{t("Most left first")}</option>
                <option value="deadline_asc">{t("Reset: earliest to latest")}</option>
                <option value="deadline_desc">{t("Reset: latest to earliest")}</option>
                <option value="remaining_desc">
                  {t("% remaining: highest to lowest")}
                </option>
                <option value="remaining_asc">
                  {t("% remaining: lowest to highest")}
                </option>
                {hasExpiry && (
                  <>
                    <option value="subscription_asc">
                      {t("Expiry: earliest to latest")}
                    </option>
                    <option value="subscription_desc">
                      {t("Expiry: latest to earliest")}
                    </option>
                  </>
                )}
              </Select>
              </>}
              {toolbar}
            </div>
          </div>
          <div ref={list} onPointerEnter={() => setIsHeld(true)} onPointerLeave={() => setIsHeld(false)} data-across={visibleOtherAccounts.length >= 4 ? "2x2" : visibleOtherAccounts.length} data-many={visibleOtherAccounts.length > 4 || undefined} className="account-list relative mt-1.5 grid gap-2 -mx-2 [@media(min-height:1000px)]:gap-3">
            {visibleOtherAccounts.map((account) => (
              <Fragment key={account.id}>{renderCard(account, account === suggestion && !isSaidAbove)}</Fragment>
            ))}
          </div>
          {otherAccounts.length === 0 && (
            <p className="py-6 text-gray-600 dark:text-gray-300">{t("Add a second account to have somewhere to go when this one runs out.")}</p>
          )}
        </section>
      )}
    </>)}
    </div>
  );
}
