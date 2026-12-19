"use client";

import { useEffect, useState } from "react";
import styles from "./g10-reference.module.css";

/**
 * G10-S12 (#96): the one element that changes on its own is a sentence. It counts down as text, is announced
 * politely at the start and the end only, and is not a time limit on the user. Nothing flashes, spins or moves.
 */
export function RetryCountdown({ seconds = 10 }: { seconds?: number }) {
  const [round, setRound] = useState(0);
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    setLeft(seconds);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const remaining = Math.max(seconds - Math.floor((Date.now() - started) / 1000), 0);
      setLeft(remaining);
      if (!remaining) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [seconds, round]);
  const sentence = left ? `You can retry in ${left} second${left === 1 ? "" : "s"}.` : "You can retry now.";
  return <section className="card col" aria-labelledby="g10-countdown-title" style={{ gap: "8px" }} data-g10-countdown>
    <h2 id="g10-countdown-title" style={{ fontSize: "16px" }}>The retry wait, as text</h2>
    <p className="b" data-g10-countdown-text>{sentence}</p>
    <p className={styles.srOnly} role="status" aria-live="polite">{left === seconds ? `You can retry in ${seconds} seconds.` : left === 0 ? "You can retry now." : ""}</p>
    <p className="sm mu">Example only: no request is waiting. The sentence updates every second on screen and is announced at the start and at the end.</p>
    <button type="button" className={`btn s ${styles.target}`} onClick={() => setRound((n) => n + 1)}>Start the wait again</button>
  </section>;
}

/** Reads the device setting live; there is no in-page switch and no reload is needed. */
export function ReducedMotionReading() {
  const [reduced, setReduced] = useState<boolean | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return <p className="sm" data-g10-reduced={reduced === null ? "unknown" : String(reduced)}>
    This device {reduced === null ? "has not been read yet" : reduced ? "asks for reduced motion" : "does not ask for reduced motion"}. Pages work the same either way.
  </p>;
}
