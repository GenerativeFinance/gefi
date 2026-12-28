"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { sendContactRequest } from "@/app/(public)/contact/actions";
import { CONTACT_DRAFT_COPY, contactDraftState } from "@/lib/site/contact-draft";
import { CONTACT_FIELDS, CONTACT_LIMITS, contactErrors, contactLength, contactRequestIds, contactSnapshot,
  type ContactErrors, type ContactField, type ContactInput, type ContactResult } from "@/lib/site/contact-request";
import { SiteIcon } from "./icon";
import { PendingFact } from "./pending-fact";
import { useBrowserOffline } from "./use-browser-offline";

/**
 * Honest states: idle, invalid, sending, and the answers of `ContactResult`.
 * Entries are never cleared, and a confirmation only appears for a 2xx answer from the configured service.
 * What is sent is a fixed copy, and nothing can be edited while it is on its way. The same content keeps its request
 * number, so a repeat after a lost answer is the same request; changed content is a new one.
 * Entries and request numbers live in this page only.
 */
const TOPICS: readonly { id: string; label: string; hint?: string }[] = [
  { id: "access", label: "Access to save work", hint: "Using your own company data is a separate, later step." },
  { id: "demo", label: "A call back to see a demo (nothing is booked until you confirm a time)" },
  { id: "model", label: "Suggest a model" },
  { id: "privacy", label: "A privacy question" },
];
const FIELD_IDS: Record<ContactField, string> = { topic: "c-topic", name: "c-name", email: "c-email", organisation: "c-org", message: "c-msg" };
const MESSAGE_COUNT_FROM = CONTACT_LIMITS.message * 0.8;

type Phase = "idle" | "sending" | ContactResult["status"];

export function ContactForm({ initialTopic }: { initialTopic: string }) {
  const [input, setInput] = useState<ContactInput>({ topic: TOPICS.some((t) => t.id === initialTopic) ? initialTopic : "access",
    name: "", email: "", organisation: "", message: "" });
  const [errors, setErrors] = useState<ContactErrors>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [reference, setReference] = useState<string | null>(null);
  const [repeatIsSafe, setRepeatIsSafe] = useState(false);
  const [sent, setSent] = useState<{ id: string; content: ContactInput } | null>(null);
  const [ids] = useState(() => contactRequestIds());
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const deliveryStatus = useRef<HTMLDivElement>(null);
  const offline = useBrowserOffline();
  const sending = phase === "sending", accepted = phase === "accepted";

  useEffect(() => {
    if (phase !== "idle" && phase !== "invalid" && phase !== "sending") deliveryStatus.current?.focus();
  }, [phase]);

  /** Nothing changes while a request is on its way, so the page always shows what was sent. */
  const change = (field: ContactField, value: string) => { if (!inFlight.current) setInput((held) => ({ ...held, [field]: value })); };

  function refuse(problems: ContactErrors) {
    setErrors(problems);
    setPhase("invalid");
    const first = CONTACT_FIELDS.find((field) => problems[field]);
    if (first) form.current?.querySelector<HTMLElement>(first === "topic" ? 'input[name="topic"]' : `#${FIELD_IDS[first]}`)?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A second submit can come before the page shows the first, so this does not wait for a render.
    if (inFlight.current || accepted) return;
    // Local checks need no connection, so field errors come first even when offline.
    const problems = contactErrors(input);
    if (Object.keys(problems).length) return refuse(problems);
    setErrors({});
    if (offline) {
      // No request is attempted without a connection, so no outcome is claimed.
      deliveryStatus.current?.focus();
      return;
    }
    const content = contactSnapshot(input), id = ids.idFor(content);
    inFlight.current = true;
    setSent({ id, content });
    setPhase("sending");
    let result: ContactResult;
    try {
      result = await sendContactRequest(id, content);
    } catch {
      // The answer was lost between this page and the GeFi server. The request may have gone on.
      result = { status: "unknown", repeatIsSafe: false };
    }
    inFlight.current = false;
    if (result.status === "invalid") return refuse(result.errors);
    if (result.status === "accepted") setReference(result.reference);
    if (result.status === "unknown") setRepeatIsSafe(result.repeatIsSafe);
    // The next try must not use a number that the service holds for something else.
    if (result.status === "conflict") ids.forget(content);
    setPhase(result.status);
  }

  const problems = Object.keys(errors).length;
  const draft = contactDraftState(input, !offline);
  const showOffline = offline && !accepted && !sending;
  const changed = sent !== null && JSON.stringify(contactSnapshot(input)) !== JSON.stringify(sent.content);
  const messageLength = contactLength(input.message);
  const text = (field: "name" | "email" | "organisation" | "message", hint?: string) => ({
    id: FIELD_IDS[field], value: input[field], disabled: accepted, readOnly: sending,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(field, e.target.value),
    "aria-invalid": errors[field] ? true : undefined, "aria-describedby": `${FIELD_IDS[field]}-e${hint ? ` ${hint}` : ""}`,
  });
  const problem = (field: ContactField) => <span id={`${FIELD_IDS[field]}-e`} className="errt">{errors[field] ?? ""}</span>;

  return (
    <form ref={form} className="card" style={{ marginTop: 28, padding: 28 }} noValidate onSubmit={submit}>
      {phase === "invalid" && problems > 0 && (
        <div className="prov err" role="alert" style={{ marginBottom: 18 }}>
          <SiteIcon name="warn" />
          <span><b>{problems === 1 ? "1 field needs attention." : `${problems} fields need attention.`}</b> Nothing was sent. Your text is still here.</span>
        </div>
      )}
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} disabled={accepted} aria-describedby="c-topic-e">
        <legend className="b" style={{ marginBottom: 10 }}>What do you need?</legend>
        <div className="stack" style={{ gap: 4 }}>
          {TOPICS.map((t) => (
            <label key={t.id} className="row" style={{ gap: 10, minHeight: 44, padding: "4px 0", flexWrap: "nowrap" }}>
              <input type="radio" name="topic" value={t.id} checked={input.topic === t.id} aria-disabled={sending || undefined} onChange={() => change("topic", t.id)} />
              <span>{t.label}{t.hint && <span className="sm mu" style={{ display: "block" }}>{t.hint}</span>}</span>
            </label>
          ))}
        </div>
        <div className={errors.topic ? "fld bad" : "fld"}>{problem("topic")}</div>
      </fieldset>
      <div className="g2" style={{ gap: 16, marginTop: 20, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
        <div className={`fld${errors.name ? " bad" : ""}`}>
          <label htmlFor="c-name">Name</label>
          <input autoComplete="name" {...text("name")} />
          {problem("name")}
        </div>
        <div className={`fld${errors.email ? " bad" : ""}`}>
          <label htmlFor="c-email">Work email</label>
          <input type="email" autoComplete="email" {...text("email")} />
          {problem("email")}
        </div>
      </div>
      <div className={`fld${errors.organisation ? " bad" : ""}`} style={{ marginTop: 16 }}>
        <label htmlFor="c-org">Organisation <span className="mu" style={{ fontWeight: 400 }}>(optional)</span></label>
        <input autoComplete="organization" {...text("organisation")} />
        {problem("organisation")}
      </div>
      <div className={`fld${errors.message ? " bad" : ""}`} style={{ marginTop: 16 }}>
        <label htmlFor="c-msg">What would you like to do with GeFi?</label>
        <textarea rows={4} {...text("message", "c-msg-h")} />
        {problem("message")}
        <span id="c-msg-h" className="hint">A sentence is enough. Please don’t include confidential figures.{messageLength > MESSAGE_COUNT_FROM && ` ${messageLength.toLocaleString("en-US")} of ${CONTACT_LIMITS.message.toLocaleString("en-US")} characters.`}</span>
      </div>
      <p className="xs mu" style={{ marginTop: 14 }}>
        When you submit, these details go to GeFi’s web server, which forwards them to the configured contact service only when delivery is available. <Link href="/privacy#your-data">Review processing, recipient, training and retention information</Link> before sending sensitive details.
      </p>
      {!accepted && (
        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn p" type="submit" aria-disabled={sending || undefined} aria-busy={sending} aria-describedby={phase === "idle" || phase === "invalid" ? "c-draft" : undefined}>
            {sending ? "Sending…" : phase === "unknown" && !changed ? "Send again" : phase === "rejected" ? "Try again" : "Send request"}
          </button>
        </div>
      )}
      {(phase === "idle" || phase === "invalid") && draft !== "offline" && (
        <p id="c-draft" className="xs mu" style={{ marginTop: 10 }} data-draft-state={draft}>
          <b>{CONTACT_DRAFT_COPY[draft].heading}</b> {CONTACT_DRAFT_COPY[draft].message}
        </p>
      )}
      <div ref={deliveryStatus} tabIndex={-1} role="status" aria-live="polite" style={{ marginTop: 16 }} data-delivery={phase}>
        {accepted && (
          <div className="prov" style={{ background: "#E6F6EF" }}>
            <SiteIcon name="check" />
            <span><b>Request accepted by the contact service.</b> {reference ? `Reference ${reference}.` : <>It gave no reference. Your request number is <code>{sent?.id}</code>.</>} This does not book a meeting or confirm a reply time. No access was granted. <Link href="/">Back to public home</Link></span>
          </div>
        )}
        {showOffline && (
          <div className="prov wa" id="c-draft" data-draft-state="offline">
            <SiteIcon name="warn" />
            <span><b>{CONTACT_DRAFT_COPY.offline.heading}</b> {CONTACT_DRAFT_COPY.offline.message}</span>
          </div>
        )}
        {phase === "rejected" && (
          <div className="prov err">
            <SiteIcon name="x" />
            <span><b>The contact service did not take your request.</b> Your text is still in the form. You can try again.</span>
          </div>
        )}
        {phase === "conflict" && (
          <div className="prov err">
            <SiteIcon name="x" />
            <span><b>The contact service did not take your request.</b> It already holds another request under the same number. Send it again to use a new number. Your text is still in the form.</span>
          </div>
        )}
        {phase === "unknown" && (
          <div className="prov wa">
            <SiteIcon name="warn" />
            <span>
              <b>We don’t know whether your request arrived.</b> No clear answer came back. Your request number is <code style={{ overflowWrap: "anywhere" }}>{sent?.id}</code>.{" "}
              {changed ? "You have changed the text since. Sending it now makes a second request, and the first may have arrived too."
                : repeatIsSafe ? "You can send it again: the contact service keeps one copy under this number."
                : <>If you send it again, it may arrive twice under this number. To ask whether it arrived, keep the number. A direct contact address: <PendingFact id="direct-contact" /></>}
            </span>
          </div>
        )}
        {phase === "unavailable" && (
          <div className="prov wa">
            <SiteIcon name="clock" />
            <span><b>The contact form isn’t connected yet, so your request wasn’t forwarded.</b> GeFi’s web server received it but could not pass it to the contact service. Your text is still here. Keep a copy and try again later. A direct contact address: <PendingFact id="direct-contact" /></span>
          </div>
        )}
      </div>
    </form>
  );
}
