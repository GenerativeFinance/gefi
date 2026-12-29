import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../..", import.meta.url).pathname;
const files = readdirSync(root, { recursive: true }).filter(name => name.endsWith(".tsx")).map(name => [name, readFileSync(join(root, name), "utf8")]);

/** The text of a tag that starts at `from`, up to its closing ">" outside braces and quotes. */
function openingTag(source, from) {
  let depth = 0, quote = "";
  for (let at = from; at < source.length; at++) {
    const letter = source[at];
    if (quote) { if (letter === quote) quote = ""; continue; }
    if (letter === "{") depth++; else if (letter === "}") depth--;
    else if (!depth && (letter === '"' || letter === "'")) quote = letter;
    else if (!depth && letter === ">") return source.slice(from, at + 1);
  }
  throw new Error("unclosed tag");
}

/** Every form that opens an address, with its opening tag and what is inside. */
function addressForms(source) {
  return [...source.matchAll(/<(Form|form)\b/g)].flatMap(match => {
    const tag = openingTag(source, match.index), end = source.indexOf(`</${match[1]}>`, match.index);
    return /\saction=/.test(tag) && end > 0 && !/method="post"/i.test(tag) ? [{ tag, inside: source.slice(match.index + tag.length, end) }] : [];
  });
}
/** The opening tags of the fields that a person sees. */
const visibleFields = inside => [...inside.matchAll(/<(select|input)\b/g)].map(match => openingTag(inside, match.index)).filter(field => !/type="hidden"/.test(field));

test("a form that opens an address keeps its fields in step with the page", () => {
  const forms = files.flatMap(([name, source]) => addressForms(source).filter(form => visibleFields(form.inside).length).map(form => [name, form]));
  assert.ok(forms.length >= 25, `found ${forms.length} forms`);
  for (const [name, { tag, inside }] of forms) {
    assert.match(inside, /<FieldsFollowPage values=/, `${name}: put <FieldsFollowPage> inside the form, so that Back and Forward show the right choice`);
    assert.doesNotMatch(tag, /\skey=/, `${name}: a key on the form rebuilds its fields and drops a newer choice`);
    for (const field of visibleFields(inside)) assert.doesNotMatch(field, /\skey=/, `${name}: a key on a field rebuilds it and drops a newer choice`);
  }
});
