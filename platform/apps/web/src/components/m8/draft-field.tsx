/** Simple field owner for unsubmitted module drafts; not an API schema. */
export function DraftField({
  name,
  label,
  error,
  type = "text",
  defaultValue,
  maxLength = 1000,
}: {
  name: string;
  label: string;
  error?: string;
  type?: "text" | "email";
  defaultValue?: string;
  maxLength?: number;
}) {
  const id = `draft-field-${name}`;
  return (
    <div className="col">
      <label className="sm" htmlFor={id}>
        {label}
      </label>
      <input
        className="btn"
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        maxLength={maxLength}
        aria-invalid={!!error}
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className={`xs ${error ? "bad-t" : "mu"}`}>
        {error ??
          "Unsubmitted local draft; do not include secrets or protected records."}
      </p>
    </div>
  );
}
