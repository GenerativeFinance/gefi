"use client";

// G01-S05: organization sign-in hand-off. No identity service is connected (#61), so a valid address leads to an
// honest "not connected yet" state. The e-mail never leaves this field: nothing is fetched, stored or shown elsewhere,
// and nobody is signed in, not even as a demo user or guest.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { isWorkEmail } from "@/lib/m8/organization-sign-in";

type Step = "idle" | "invalid" | "offline" | "not_connected";

const action = "inline-flex min-h-11 w-full items-center justify-center rounded-md border px-3 py-2 text-sm sm:w-auto sm:self-start";

export function OrganizationSignIn({ returnPath }: { returnPath: string }) {
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const stateHeading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef<"summary" | "heading" | "field" | null>(null);

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "summary") summary.current?.focus();
    else if (target === "heading") stateHeading.current?.focus();
    else if (target === "field") field.current?.focus();
  }, [step]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Step = !isWorkEmail(email) ? "invalid" : navigator.onLine ? "not_connected" : "offline";
    const target = next === "invalid" ? "summary" : "heading";
    // The same state again: move focus back to it without waiting for a render.
    if (next === step) return void (target === "summary" ? summary.current : stateHeading.current)?.focus();
    focusNext.current = target;
    setStep(next);
  }

  function backToStart() {
    focusNext.current = "field";
    setStep("idle");
  }

  const fieldId = `${id}-email`;
  const invalid = step === "invalid";

  return (
    <div className="min-w-0 flex flex-col gap-6">
      <form noValidate onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-slate-700 p-4 sm:p-6" aria-labelledby={`${id}-form-title`}>
        <h2 id={`${id}-form-title`} className="text-xl font-semibold">Find your organization</h2>
        {invalid && (
          <div ref={summary} role="alert" tabIndex={-1} aria-labelledby={`${id}-summary-title`} className="flex flex-col gap-1 rounded-md border border-amber-400/70 p-3 focus:outline focus:outline-2 focus:outline-cyan-300">
            <h3 id={`${id}-summary-title`} className="font-semibold">There is a problem with the e-mail address</h3>
            <p><a className="text-cyan-300 underline" href={`#${fieldId}`} onClick={(event) => { event.preventDefault(); field.current?.focus(); }}>
              Enter a work e-mail with one @ and a domain, like name@company.example
            </a></p>
          </div>
        )}
        <div className="grid gap-2">
          <label htmlFor={fieldId} className="font-semibold">Work email</label>
          <p id={`${id}-hint`} className="text-xs text-slate-300">Enter the work e-mail your organization gave you, like name@company.example</p>
          {invalid && <p id={`${id}-error`} className="text-sm text-amber-300">Enter a work e-mail with one @ and a domain.</p>}
          <input
            ref={field}
            id={fieldId}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            spellCheck={false}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
            className="min-h-11 w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100 sm:max-w-md"
            value={email}
            onChange={(event) => setEmail(event.currentTarget.value)}
          />
        </div>
        <button type="submit" className={`${action} border-cyan-400`}>Find my organization</button>
        {step === "idle" && <p className="text-sm text-slate-300">Nothing has been checked yet.</p>}
      </form>

      {step === "offline" && (
        <section className="flex flex-col gap-3 rounded-lg border border-amber-400/60 p-4 sm:p-6" aria-labelledby={`${id}-state`}>
          <h2 ref={stateHeading} id={`${id}-state`} tabIndex={-1} className="text-xl font-semibold focus:outline-none">You are offline</h2>
          <p>Sign-in needs a connection. Your e-mail stays in the field; nothing was sent.</p>
          <button type="button" className={`${action} border-slate-500`} onClick={backToStart}>Back to start</button>
        </section>
      )}
      {step === "not_connected" && (
        <section className="flex flex-col gap-3 rounded-lg border border-slate-500 p-4 sm:p-6" aria-labelledby={`${id}-state`}>
          <h2 ref={stateHeading} id={`${id}-state`} tabIndex={-1} className="text-xl font-semibold focus:outline-none">Organization sign-in is not connected yet</h2>
          <p>
            GeFi cannot look up your organization or send you to its sign-in page yet. Nothing was sent. GeFi does not
            fall back to a demo user or a guest session: this page does not sign you in.
          </p>
          <p>If your organization gave you a GeFi account, sign in with it instead.</p>
          <div className="flex flex-wrap gap-3">
            <Link className={`${action} border-cyan-400 text-cyan-300`} href="/home">Open the demo workspace</Link>
            <Link className={`${action} border-slate-500 text-cyan-300`} href="/contact?topic=access">Request access</Link>
            <Link className={`${action} border-slate-500 text-cyan-300`} href="/sign-in">Sign in with your GeFi account</Link>
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        <Link className={`${action} border-slate-500 text-cyan-300`} href="/contact?topic=access">Request access instead</Link>
        <Link className={`${action} border-slate-700 text-cyan-300`} href="/workspace/access">Cancel</Link>
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-slate-700 p-4 sm:p-6" aria-labelledby={`${id}-how`}>
        <h2 id={`${id}-how`} className="text-xl font-semibold">How organization sign-in works</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Only the domain of your work e-mail is used, to find the one organization with a registered sign-in page.</li>
          <li>“Continue to your organization” is the one point where anything leaves this page: it sends your browser to your organization’s sign-in page. Nothing is sent before you choose it.</li>
          <li>Your organization decides whether you are signed in. GeFi keeps no passwords.</li>
          <li>GeFi then receives only that you are signed in, your organization and the projects granted to you.</li>
          <li>You come back to the return address below, and that page checks your access again before showing anything.</li>
          <li>If your organization refuses or you cancel, GeFi receives no identity and you remain signed out. GeFi cannot see the reason.</li>
          <li>If no organization matches your address, it is not set up with GeFi yet. That is not a refusal of you personally; request access instead.</li>
        </ol>
        <dl className="grid gap-1 text-sm">
          <dt className="font-semibold">Return address</dt>
          <dd className="break-all font-mono">{returnPath}</dd>
        </dl>
      </section>
    </div>
  );
}
