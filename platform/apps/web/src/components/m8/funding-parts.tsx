"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { cashCall, sha256Hex } from "@/lib/m8/authorized-cash";
import type { z } from "zod";
import { usePost } from "./use-report-post";

export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
export const submit = (work: (form: FormData) => Promise<void> | void) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void work(new FormData(event.currentTarget)); };
export const lines = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean);
export const utc = (value: string) => new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
/** `cashCall` for a write, with the key handling of `usePost`. */
export type Send = <T>(path: string, parse: z.ZodType<T>, body?: unknown) => ReturnType<typeof cashCall<T>>;
export const useSend = (): Send => usePost();

export function Choice({ label, name, options, value, onChange, empty }: { label: string; name?: string; options: Record<string, string>; value?: string; onChange?: (value: string) => void; empty?: string }) {
  return <label className="col sm">{label}<select className="btn" name={name} required {...(onChange ? { value: value ?? "", onChange: event => onChange(event.target.value) } : { defaultValue: value ?? (empty ? "" : undefined) })}>
    {empty && <option value="" disabled>{empty}</option>}{Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}
/** The document stays on this computer. Only its SHA-256 goes into the form, under `name` or through `onDigest`. */
export function DocumentDigest({ label, name, value, onDigest, required = true }: { label: string; name?: string; value?: string; onDigest?: (sha256: string) => void; required?: boolean }) {
  const [own, setOwn] = useState(""), shown = value ?? own;
  async function pick(file: File | undefined) { const next = file ? await sha256Hex(await file.arrayBuffer()) : ""; setOwn(next); onDigest?.(next); }
  return <div className="col"><label className="col sm">{label}<input className="btn" type="file" required={required && !shown} onChange={event => void pick(event.target.files?.[0])} /></label>
    {name && <input type="hidden" name={name} value={shown} />}<p className="xs mu" style={{ overflowWrap: "anywhere" }}>{shown ? <>Only this is stored: SHA-256 <code>{shown}</code></> : "The document stays on your computer. Only its SHA-256 is stored."}</p></div>;
}
/** A list of entries of one kind, each with its own fields. */
export function Entries<T extends object>({ title, one, rows, blank, onChange, children, least = 0 }: { title: string; one: string; rows: T[]; blank: () => T; onChange: (rows: T[]) => void; children: (row: T, set: (change: Partial<T>) => void) => ReactNode; least?: number }) {
  return <fieldset className="col sm"><legend className="b">{title}</legend>
    {rows.map((row, index) => <div key={index} role="group" aria-label={`${one} ${index + 1}`} className="col" style={{ borderLeft: "2px solid var(--line, #445)", paddingLeft: 12 }}>
      {children(row, change => onChange(rows.map((other, i) => i === index ? { ...other, ...change } : other)))}
      {rows.length > least && <button type="button" className="btn s wrap" onClick={() => onChange(rows.filter((_, i) => i !== index))}>Remove {one.toLowerCase()} {index + 1}</button>}</div>)}
    <button type="button" className="btn s wrap" onClick={() => onChange([...rows, blank()])}>Add {one.toLowerCase()}</button></fieldset>;
}
export function Text({ label, value, onChange, ...rest }: { label: string; value: string; onChange: (value: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return <label className="col sm">{label}<input className="btn" required value={value} onChange={event => onChange(event.target.value)} {...rest} /></label>;
}
export const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) => <label className="row sm"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /> {label}</label>;
