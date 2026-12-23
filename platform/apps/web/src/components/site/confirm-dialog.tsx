"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * A modal confirmation for the public site (the report-download <dialog>.showModal() pattern).
 * Focus moves to the heading, Tab cycles between Confirm and Cancel, Escape is Cancel, and the
 * parent returns focus to the control that opened it. At narrow widths it is full screen with
 * Confirm above Cancel.
 */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("h2")?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  function trap(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    if (!buttons.length) return;
    const first = buttons[0], last = buttons[buttons.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !buttons.includes(active as HTMLElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !buttons.includes(active as HTMLElement))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={ref}
      className="cdlg"
      aria-labelledby={heading}
      onKeyDown={trap}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id={heading} tabIndex={-1} className="h3" style={{ fontSize: 20 }}>{title}</h2>
      <div className="sm" style={{ marginTop: 10 }}>{children}</div>
      <div className="cdlg-act">
        <button type="button" className="btn p" onClick={onConfirm}>{confirmLabel}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </dialog>
  );
}
