"use client";

import { useLayoutEffect, useRef } from "react";

type Field = HTMLSelectElement | HTMLInputElement;
type Choices = Map<string, string>;

/** What a person chose after a form was sent, on its way to the same form of the page that comes. Emptied after each update. */
const onTheWay = new Map<string, Choices | null>();

/**
 * Put this inside a form that opens another address of its own page. The named fields show what the page shows, also after
 * Back and Forward. A choice made after the form was sent, while its page is still loading, is newer than that page and stays.
 * Do not give the form or its fields a `key` for this: a rebuilt field loses the focus.
 */
export function FieldsFollowPage({ values }: { values: Record<string, string> }) {
  const place = useRef<HTMLSpanElement>(null);
  const page = JSON.stringify(values);

  useLayoutEffect(() => {
    const form = place.current!.closest("form")!, shown: Record<string, string> = JSON.parse(page);
    const id = `${form.getAttribute("action")} ${Object.keys(shown).join()}`;
    let newer: Choices | null = null;
    if (onTheWay.has(id)) show(form, shown, onTheWay.get(id));
    // After Back or Forward to a page that is loaded again, the browser puts the last choice back.
    else if (performance.getEntriesByType("navigation").some(entry => (entry as PerformanceNavigationTiming).type === "back_forward")) show(form, shown);

    // A form sent as the page shows it brings no other page.
    const sent = () => { newer = Object.entries(shown).some(([name, value]) => fieldOf(form, name)?.value !== value) ? new Map() : null; };
    const chosen = ({ target }: Event) => { if (isField(target)) newer?.set(target.name, target.value); };
    const left = () => { newer = null; };
    // A page that the browser kept while the person was away still holds the choice that led away from it.
    const returned = (event: PageTransitionEvent) => { if (event.persisted) show(form, shown); };
    form.addEventListener("submit", sent);
    form.addEventListener("input", chosen);
    window.addEventListener("popstate", left);
    window.addEventListener("pageshow", returned);
    return () => {
      form.removeEventListener("submit", sent);
      form.removeEventListener("input", chosen);
      window.removeEventListener("popstate", left);
      window.removeEventListener("pageshow", returned);
      onTheWay.set(id, newer);
      queueMicrotask(() => onTheWay.delete(id));
    };
  }, [page]);
  return <span ref={place} hidden data-fields-follow-page />;
}

const isField = (node: unknown): node is Field => node instanceof HTMLSelectElement || node instanceof HTMLInputElement;
const fieldOf = (form: HTMLFormElement, name: string) => { const field = form.elements.namedItem(name); return isField(field) ? field : null; };

/** The new page can offer other options: a newer choice that it does not offer gives way to what the page shows. */
function show(form: HTMLFormElement, values: Record<string, string>, newer?: Choices | null) {
  for (const [name, value] of Object.entries(values)) {
    const field = fieldOf(form, name), choice = newer?.get(name);
    if (!field) continue;
    if (choice !== undefined) field.value = choice;
    if (choice === undefined || field.value !== choice) field.value = value;
  }
}
