"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./model-page.module.css";

/**
 * A long block that a phone shows behind one button. A wide screen, paper and a page without scripts show the block
 * itself and no button; the style sheet decides that before scripts run. An address that leads into the block, or to
 * the heading `opener` above it, opens it.
 */
export function PhoneFold({ label, opener, children }: { label: string; opener?: string; children: ReactNode }) {
  const panel = useId(), box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The id that an address led to while the block was closed. The browser could not go there.
  const [wanted, setWanted] = useState<string | null>(null);
  useEffect(() => {
    const follow = () => {
      const id = decodeURIComponent(location.hash.slice(1)), target = id && document.getElementById(id);
      if (!target || (id !== opener && !box.current!.contains(target))) return;
      setOpen(true);
      setWanted(id);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [opener]);
  useEffect(() => {
    if (wanted === null) return;
    const target = document.getElementById(wanted)!;
    target.scrollIntoView();
    target.focus({ preventScroll: true });
  }, [wanted]);
  return <div className={styles.fold} data-fold data-open={open || undefined}>
    <button type="button" className={styles.folder} aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>{label}</button>
    <div id={panel} ref={box} className={styles.folded}>{children}</div>
  </div>;
}
