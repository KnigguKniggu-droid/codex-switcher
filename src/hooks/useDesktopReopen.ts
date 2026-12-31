import { useCallback, useEffect, useState } from "react";
import { invokeBackend, isTauriRuntime } from "../lib/platform";
import {
  DESKTOP_REOPEN_STORAGE_KEY,
  parseDesktopReopenPreference,
  type DesktopReopenPreference,
} from "../lib/desktopReopen";

interface DesktopReopenInfo {
  supported: boolean;
  desktop_count: number;
}

/**
 * Codex is asked for a desktop app to reopen, unless `isSupported` tells already.
 * `inherited` applies while no own choice is saved under `storageKey`; saving `null` returns to it.
 */
export function useDesktopReopen(
  confirmOpen: boolean,
  storageKey = DESKTOP_REOPEN_STORAGE_KEY,
  isSupported?: boolean,
  inherited: DesktopReopenPreference = "ask",
) {
  const [saved, setSaved] = useState<DesktopReopenPreference | null>(() => {
    try {
      const value = window.localStorage.getItem(storageKey);
      return value === null ? null : parseDesktopReopenPreference(value);
    } catch {
      return null;
    }
  });
  const preference = saved ?? inherited;
  const [reopen, setReopen] = useState(false);
  const [remember, setRemember] = useState(false);
  const [info, setInfo] = useState<DesktopReopenInfo | null>(null);
  const [checking, setChecking] = useState(false);
  /** The desktop app has been looked for since the dialog was asked for. */
  const [isKnown, setIsKnown] = useState(false);

  useEffect(() => {
    setIsKnown(false);
    if (!confirmOpen) return;
    let cancelled = false;
    setReopen(preference !== "never");
    setRemember(preference !== "ask");
    setInfo(isSupported === undefined ? null : { supported: isSupported, desktop_count: 1 });
    if (!isTauriRuntime() || isSupported !== undefined) {
      setIsKnown(true);
      return;
    }
    setChecking(true);
    void invokeBackend<DesktopReopenInfo>("get_codex_reopen_info")
      .then((result) => { if (!cancelled) setInfo(result); })
      .catch(() => { if (!cancelled) setInfo(null); })
      .finally(() => {
        if (cancelled) return;
        setChecking(false);
        setIsKnown(true);
      });
    return () => { cancelled = true; };
  }, [confirmOpen, isSupported, preference]);

  const savePreference = useCallback((value: DesktopReopenPreference | null) => {
    // Let the caller report storage failures rather than claiming it was saved.
    if (value === null) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, value);
    setSaved(value);
  }, [storageKey]);

  const available = info?.supported === true && info.desktop_count > 0;
  const rememberSelection = () => {
    if (available && preference === "ask" && remember) {
      savePreference(reopen ? "always" : "never");
    }
  };

  return {
    saved, preference, savePreference, reopen, setReopen, remember, setRemember,
    available, checking, isKnown, rememberSelection,
  };
}
