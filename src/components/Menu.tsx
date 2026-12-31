import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/**
 * Rare actions of one account. It opens in the top layer, so no scrolling list clips it.
 * An item closes it, except one marked `data-keep-open`.
 */
export function Menu({ label, className, icon = "more", children }: { label: string; className: string; icon?: IconName; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const menu = panel.current!;
    menu.showPopover();
    const anchor = trigger.current!.getBoundingClientRect();
    const isAbove = anchor.bottom + menu.offsetHeight + 12 > window.innerHeight && anchor.top > menu.offsetHeight + 12;
    menu.style.top = `${isAbove ? anchor.top - menu.offsetHeight - 6 : Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - menu.offsetHeight - 8))}px`;
    menu.style.setProperty("--from", isAbove ? "bottom right" : "top right");
    menu.style.left = `${Math.max(8, anchor.right - menu.offsetWidth)}px`;
    menu.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const close = () => setIsOpen(false);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        trigger.current?.focus();
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const items = [...panel.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const step = event.key === "ArrowDown" ? 1 : -1;
      const index = items.indexOf(document.activeElement as HTMLElement);
      items[(index + step + items.length) % items.length]?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [isOpen]);

  return (
    <>
      <button ref={trigger} type="button" aria-expanded={isOpen} aria-label={label} title={label}
        onClick={() => setIsOpen((open) => !open)} className={`btn btn-icon ${className}`}>
        <Icon name={icon} />
      </button>
      {isOpen && (
        <div ref={panel} popover="manual" className="menu fixed inset-auto m-0 w-60"
          onClick={(event) => {
            const item = (event.target as Element).closest("button");
            if (item && !item.hasAttribute("data-keep-open")) setIsOpen(false);
          }}>
          {children}
        </div>
      )}
    </>
  );
}
