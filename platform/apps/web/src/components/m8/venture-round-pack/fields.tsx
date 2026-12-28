"use client";

import type { FieldError } from "@/lib/m8/round-pack-inputs";

export const tall = { minHeight: 44 };
const box = { height: 44, maxWidth: "none", width: "100%" };
export type FieldProps = { id: string; label: string; unit?: string; hint?: string; value: string; onChange: (value: string) => void; type?: "text" | "date"; errors: FieldError[] };

/** One input: its label, unit, "You edit", hint and error, all tied to the field. */
export function Field({ id, label, unit, hint, value, onChange, type = "text", errors }: FieldProps) {
  const error = errors.find((entry) => entry.field === id)?.message;
  return (
    <div className="col" style={{ gap: 4, minWidth: 0 }}>
      <label htmlFor={id} className="b">{label}{unit && <span className="mu"> ({unit})</span>}</label>
      <input id={id} className="ctx" style={box} type={type} inputMode={type === "text" ? "decimal" : undefined} autoComplete="off" value={value} onChange={(event) => onChange(event.currentTarget.value)}
        aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} />
      <p id={`${id}-hint`} className="xs mu">You edit{hint && ` · ${hint}`}</p>
      {error && <p id={`${id}-error`} className="sm b">{error}</p>}
    </div>
  );
}

export function Choice({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <div className="col" style={{ gap: 4, minWidth: 0 }}>
      <label htmlFor={id} className="b">{label}</label>
      <select id={id} className="ctx" style={box} value={value} onChange={(event) => onChange(event.currentTarget.value)} aria-describedby={`${id}-hint`}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      <p id={`${id}-hint`} className="xs mu">You edit</p>
    </div>
  );
}

export const focusField = (id: string) => document.getElementById(id)?.focus();

export function ErrorSummary({ id, errors }: { id: string; errors: FieldError[] }) {
  return (
    <div id={id} tabIndex={-1} className="st" role={errors.length ? "alert" : undefined} hidden={errors.length === 0} data-state="inputs-invalid">
      <p className="b">Nothing was sent. {errors.length === 1 ? "One field needs" : `${errors.length} fields need`} a change.</p>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {errors.map((error) => <li key={error.field}><a href={`#${error.field}`} onClick={(event) => { event.preventDefault(); focusField(error.field); }}>
          {document.querySelector(`label[for="${error.field}"]`)?.textContent ?? error.field}</a>: {error.message}</li>)}
      </ul>
    </div>
  );
}

/** A calculated figure. `value` comes from stored output; the hint says how the model defines it. */
export function Figure({ name, value, hint }: { name: string; value: string; hint?: string }) {
  return <><dt>{name}</dt><dd className="any"><span className="b" data-figure={name}>{value}</span> <span className="xs mu">Calculated{hint && ` · ${hint}`}</span></dd></>;
}
