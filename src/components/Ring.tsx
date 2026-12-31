import { useId } from "react";
import okUrl from "../assets/scene/ring-ok.webp";
import lowUrl from "../assets/scene/ring-low.webp";
import outUrl from "../assets/scene/ring-out.webp";
import { t } from "../i18n";
import { toneOf } from "../lib/usageTone";

const IMAGE = { ok: okUrl, low: lowUrl, out: outUrl, none: okUrl };

const RADIUS = 40;
const AROUND = 2 * Math.PI * RADIUS;

/** A small copy of the big ring: lit as far round as there is usage left, dark stone for the rest. */
export function Ring({ left, className = "" }: { left: number | null; className?: string }) {
  const id = useId();
  // The last percent still shows as a clean arc. The number carries the exact value.
  const arc = !left ? 0 : left >= 99.5 ? 1 : left < 6 ? 0.001 : Math.max(left / 100, 0.07) - 0.048;
  return (
    <span aria-hidden="true" className={`relative grid shrink-0 place-items-center ${className}`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full">
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="rgb(6 6 18 / 0.86)" strokeWidth="12" />
        <circle cx="50" cy="50" r={RADIUS + 6} fill="none" stroke="rgb(255 255 255 / 0.3)" strokeWidth="0.7" />
        <circle cx="50" cy="50" r={RADIUS - 6} fill="none" stroke="rgb(255 255 255 / 0.2)" strokeWidth="0.7" />
        <mask id={id}>
          <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="#fff" strokeWidth={left !== null && left < 6 ? 10 : 14} strokeLinecap="round"
            strokeDasharray={`${arc * AROUND} ${AROUND}`} transform="rotate(-81.4 50 50)" />
        </mask>
        {arc > 0 && <image href={IMAGE[toneOf(left)]} width="100" height="100" mask={`url(#${id})`} />}
      </svg>
      <span className="relative text-center leading-none">
      <span className={`num block font-bold ${left !== null && left >= 99.5 ? "text-[0.8em] tracking-tighter" : ""}`}>{left === null ? "?" : <>{left.toFixed(0)}<span className="text-[0.62em]">%</span></>}</span>
      {left !== null && <span className="ring-left">{t("left")}</span>}
      </span>
    </span>
  );
}
