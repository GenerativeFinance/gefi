"use client";
import { useEffect, useState } from "react";
import { LEARNING_EVENTS, learningEventState, learningEventTime } from "@/lib/m8/learning-content";

export function LearningEvents() {
  const [zone, setZone] = useState("UTC"), [localZone, setLocalZone] = useState("UTC"), [now, setNow] = useState<number | null>(null);
  useEffect(() => { const local = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; setLocalZone(local); setZone(local); setNow(Date.now()); }, []);
  const zones = [...new Set([localZone, "UTC", "Europe/Zurich", "America/New_York", "Asia/Tokyo"])];
  return <section className="col" aria-labelledby="learning-events-heading">
    <h2 className="b" id="learning-events-heading">Event times and availability</h2>
    <p className="sm mu">Labelled schedule examples, not an announced webinar programme. No speakers, attendance, registration or recording receipts are claimed.</p>
    <label className="col sm">Display event timezone<select className="btn" value={zone} onChange={e => setZone(e.target.value)}>{zones.map(value => <option key={value} value={value}>{value}{value === localZone ? " · browser timezone" : ""}</option>)}</select></label>
    <p className="sm" role="status">{now === null ? "Reading your browser timezone…" : `Times in ${zone}. Original UTC instants are available in each event's details.`}</p>
    <div className="g2">{LEARNING_EVENTS.map(event => <article className="card col" key={event.id} aria-label={event.title}>
      <h3 className="b">{event.title}</h3>
      <p className="sm b">{now === null ? "Checking schedule…" : learningEventState(event, now)}</p>
      <p className="sm"><time dateTime={event.startsAt}>{learningEventTime(event.startsAt, zone)}</time> – <time dateTime={event.endsAt}>{learningEventTime(event.endsAt, zone)}</time></p>
      <p className="sm mu">{event.note}</p>
      <details className="xs"><summary>Original schedule (UTC)</summary><p>{event.startsAt} – {event.endsAt}</p></details>
    </article>)}</div>
  </section>;
}
