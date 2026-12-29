// #1529: has the reader typed text that was not sent? The forms themselves are the record, so nothing is stored elsewhere.
type Field = { name: string; type: string; value: string };
export type TextForm = { elements: ArrayLike<unknown> };

const TEXT = new Set(["text", "textarea", "search"]);
const sent = new WeakMap<object, string>();

/** The text typed in one form, in field order. Choices such as radio buttons and selects are not text. */
export function textIn(form: TextForm): string {
  const fields = Array.from(form.elements as ArrayLike<Field>).filter((field) => TEXT.has(field.type) && field.value.trim() !== "");
  return fields.length ? JSON.stringify(fields.map((field) => [field.name, field.value.trim()])) : "";
}

/** Call after the owner confirmed the text read at submission. Later edits to the same form count as unsent again. */
export function markSent(form: TextForm, text: string) {
  sent.set(form, text);
}

export const hasUnsentText = (forms: Iterable<TextForm>) =>
  Array.from(forms).some((form) => { const text = textIn(form); return text !== "" && text !== sent.get(form); });
