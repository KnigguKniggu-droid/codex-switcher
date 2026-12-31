import { t } from "../i18n";
export function BetaBadge() {
  return (
    <span className="beta rounded border border-current/40 px-1.5 py-0.5 text-xs font-medium leading-none">
      {t("Beta")}
    </span>
  );
}
