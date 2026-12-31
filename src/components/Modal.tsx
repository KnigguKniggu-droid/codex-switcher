import { type ReactNode, useLayoutEffect, useRef } from "react";

type Props = {
  labelledBy: string;
  describedBy?: string;
  wide?: boolean;
  onCancel?: () => void;
  children: ReactNode;
};

// Keep keyboard focus and Escape in the active dialog, including in WebKit.
// The body of each dialog can scroll independently of its action buttons.
export function Modal({ labelledBy, describedBy, wide, onCancel, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
      // Scene.tsx draws the glass and moves the ring aside
      data-glass="dialog"
      data-wide={wide ? "" : undefined}
      className="pane slab text-gray-900 dark:text-gray-100"
    >
      {children}
    </dialog>
  );
}
