"use client";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Heading of an alert panel (or a page h1 on arrival) that receives focus when it appears, so the next
 * tab stop is the first action after it. `autoFocus={false}` keeps it focusable without moving focus.
 */
export function FocusHeading({ id, children, level = 2, className, describedBy, style, autoFocus = true }: { id?: string; children: ReactNode; level?: 1 | 2 | 3; className?: string; describedBy?: string; style?: CSSProperties; autoFocus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (autoFocus) heading.current?.focus(); }, [autoFocus]);
  const Tag = level === 1 ? "h1" : level === 3 ? "h3" : "h2";
  return <Tag id={id} ref={heading} tabIndex={-1} className={className} style={style} aria-describedby={describedBy}>{children}</Tag>;
}
