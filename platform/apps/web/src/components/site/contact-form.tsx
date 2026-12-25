"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { sendContactRequest, type ContactResult } from "@/app/(public)/contact/actions";
import { CONTACT_DRAFT_COPY, CONTACT_EMAIL, contactDraftState } from "@/lib/site/contact-draft";
import { SiteIcon } from "./icon";
import { PendingFact } from "./pending-fact";
import { useBrowserOffline } from "./use-browser-offline";

/**
 * Six honest states: idle, invalid, sending, delivered, failed, unavailable.
 * Input is never cleared unless delivery is confirmed, and a confirmation only
 * appears for a 2xx answer from the configured endpoint.
 * Before sending, a quiet line says whether the draft is complete (held in this page only)
 * or not; offline, nothing is sent and the entries stay.
 */
const TOPICS = [
  { id: "access", label: "Access to save work", hint: "Using your own company data is a separate, later step." },
  { id: "demo", label: "A call back to see a demo (nothing is booked until you confirm a time)" },
  { id: "model", label: "Suggest a model" },
  { id: "privacy", label: "A privacy question" },
];

type Phase = "idle" | "invalid" | "sending" | ContactResult["status"];

export function ContactForm({ initialTopic }: { initialTopic: string }) {
  const [topic, setTopic] = useState(TOPICS.some((t) => t.id === initialTopic) ? initialTopic : "access");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"name" | "email" | "topic", string>>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [reference, setReference] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const deliveryStatus = useRef<HTMLDivElement>(null);
  const offline = useBrowserOffline();

  useEffect(() => {
    if (phase === "delivered" || phase === "failed" || phase === "unavailable") deliveryStatus.current?.focus();
  }, [phase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (phase === "sending") return;
    // Local checks need no connection, so field errors come first even when offline.
    const local: typeof errors = {};
    if (!name.trim()) local.name = "Enter your name.";
    if (!CONTACT_EMAIL.test(email.trim())) local.email = "Enter an email like name@company.com.";
    if (Object.keys(local).length) {
      setErrors(local);
      setPhase("invalid");
      form.current?.querySelector<HTMLInputElement>(local.name ? "#c-name" : "#c-email")?.focus();
      return;
    }
    setErrors({});
    if (offline) {
      // No request is attempted without a connection, so no outcome is claimed.
      deliveryStatus.current?.focus();
      return;
    }
    setPhase("sending");
    let result: ContactResult;
    try {
      result = await sendContactRequest({ topic, name, email, organisation, message });
    } catch {
      result = { status: "failed" };
    }
    if (result.status === "invalid") {
      setErrors(result.errors);
      setPhase("invalid");
      return;
    }
    if (result.status === "delivered") setReference(result.reference);
    setPhase(result.status);
  }

  const count = Object.keys(errors).length;
  const delivered = phase === "delivered";
  const draft = contactDraftState({ name, email, online: !offline });
  const showOffline = offline && !delivered && phase !== "sending";

  return (
    <form ref={form} className="card" style={{ marginTop: 28, padding: 28 }} noValidate onSubmit={submit}>
      {phase === "invalid" && count > 0 && (
        <div className="prov err" role="alert" style={{ marginBottom: 18 }}>
          <SiteIcon name="warn" />
          <span><b>{count === 1 ? "1 field needs attention." : `${count} fields need attention.`}</b> Your text is still here.</span>
        </div>
      )}
      <fieldset style={{ border: 0, padding: 0, margin: 0 }} disabled={delivered}>
        <legend className="b" style={{ marginBottom: 10 }}>What do you need?</legend>
        <div className="stack" style={{ gap: 4 }}>
          {TOPICS.map((t) => (
            <label key={t.id} className="row" style={{ gap: 10, minHeight: 44, padding: "4px 0", flexWrap: "nowrap" }}>
              <input type="radio" name="topic" value={t.id} checked={topic === t.id} onChange={() => setTopic(t.id)} />
              <span>{t.label}{t.hint && <span className="sm mu" style={{ display: "block" }}>{t.hint}</span>}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="g2" style={{ gap: 16, marginTop: 20, gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))" }}>
        <div className={`fld${errors.name ? " bad" : ""}`}>
          <label htmlFor="c-name">Name</label>
          <input id="c-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} disabled={delivered}
            aria-invalid={errors.name ? true : undefined} aria-describedby="c-name-e" />
          <span id="c-name-e" className="errt">{errors.name ?? ""}</span>
        </div>
        <div className={`fld${errors.email ? " bad" : ""}`}>
          <label htmlFor="c-email">Work email</label>
          <input id="c-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={delivered}
            aria-invalid={errors.email ? true : undefined} aria-describedby="c-email-e" />
          <span id="c-email-e" className="errt">{errors.email ?? ""}</span>
        </div>
      </div>
      <div className="fld" style={{ marginTop: 16 }}>
        <label htmlFor="c-org">Organisation <span className="mu" style={{ fontWeight: 400 }}>(optional)</span></label>
        <input id="c-org" autoComplete="organization" value={organisation} onChange={(e) => setOrganisation(e.target.value)} disabled={delivered} />
      </div>
      <div className="fld" style={{ marginTop: 16 }}>
        <label htmlFor="c-msg">What would you like to do with GeFi?</label>
        <textarea id="c-msg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} disabled={delivered} aria-describedby="c-msg-h" />
        <span id="c-msg-h" className="hint">A sentence is enough. Please don’t include confidential figures.</span>
      </div>
      <p className="xs mu" style={{ marginTop: 14 }}>
        When you submit, these details go to GeFi’s web server, which forwards them to the configured contact service only when delivery is available. <Link href="/privacy#your-data">Review processing, recipient, training and retention information</Link> before sending sensitive details.
      </p>
      {!delivered && (
        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn p" type="submit" disabled={phase === "sending"} aria-busy={phase === "sending"} aria-describedby={phase === "idle" || phase === "invalid" ? "c-draft" : undefined}>
            {phase === "sending" ? "Sending…" : phase === "failed" ? "Try again" : "Send request"}
          </button>
        </div>
      )}
      {(phase === "idle" || phase === "invalid") && draft !== "offline" && (
        <p id="c-draft" className="xs mu" style={{ marginTop: 10 }} data-draft-state={draft}>
          <b>{CONTACT_DRAFT_COPY[draft].heading}</b> {CONTACT_DRAFT_COPY[draft].message}
        </p>
      )}
      <div ref={deliveryStatus} tabIndex={-1} role="status" aria-live="polite" style={{ marginTop: 16 }}>
        {delivered && (
          <div className="prov" style={{ background: "#E6F6EF" }}>
            <SiteIcon name="check" />
            <span><b>Request accepted by the contact service.</b>{reference ? ` Reference ${reference}.` : ""} This does not book a meeting or confirm a reply time. No access was granted. <Link href="/">Back to public home</Link></span>
          </div>
        )}
        {showOffline && (
          <div className="prov wa" id="c-draft" data-draft-state="offline">
            <SiteIcon name="warn" />
            <span><b>{CONTACT_DRAFT_COPY.offline.heading}</b> {CONTACT_DRAFT_COPY.offline.message}</span>
          </div>
        )}
        {phase === "failed" && (
          <div className="prov err">
            <SiteIcon name="x" />
            <span><b>Your request wasn’t accepted.</b> The contact service may still have received it, so trying again can send it twice. Your text is still in the form.</span>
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
