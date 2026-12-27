/**
 * Fixed word rules that turn a typed request into one of the recorded views of a model: which view, which series, which
 * rows, which value axis, and drawing or table. Nothing here is an AI. The rules name only what the views already hold,
 * they never return a value, and a request with a word they do not know is refused with the reason.
 *
 * Pure functions over `model-chart.ts`, so the server, the browser and the tests use the same rules.
 */
import { openingChoice, orderText, periodsOf, scalesOf, type ChartChoice, type ChartView } from "./model-chart.ts";

export type ChartProposal = Readonly<{ ok: true; view: ChartView; choice: ChartChoice; show: "chart" | "table" }>;
export type ChartRefusal = Readonly<{
  ok: false;
  /** Why the request cannot be drawn, in one or two plain sentences. */
  reason: string;
  /** What the rows of this model do hold. */
  holds: string;
  /** The views that match equally well, when the request fits more than one. */
  offers: readonly ChartView[];
}>;
export type ChartAnswer = ChartProposal | ChartRefusal;

export const REQUEST_LENGTH = 160;

/* ---------- words ---------- */

const TIME_WORDS: Readonly<Record<string, string>> = { daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year", annual: "year", annually: "year" };
/** One form for "price", "prices" and "priced". It is used to compare words and is never printed. */
export function stem(word: string): string {
  if (Object.hasOwn(TIME_WORDS, word)) word = TIME_WORDS[word];
  if (word.length > 4 && word.endsWith("ies")) word = `${word.slice(0, -3)}y`;
  else if (/(?:ss|sh|ch|x)es$/.test(word)) word = word.slice(0, -2);
  else if (word.length > 3 && /[^s]s$/.test(word)) word = word.slice(0, -1);
  const end = /^(.{3,})(?:ing|ed|ion)$/.exec(word);
  if (end) word = end[1];
  word = word.replace(/(?<=.{2})e$/, "");
  return word.replace(/([b-df-hj-np-tv-z])\1$/, (_pair, letter: string) => letter);
}

/** Words that ask or join and choose nothing. */
const FILLER = new Set(`a an the of in for to and or on by per each every as at with from through within during please show me see view views chart charts graph
  graphs plot plots draw drawing display picture diagram look let us we i you my our want would like could can give get what which how where is are was were be been has have
  had do does did it its this that these those there their them they about over across versus vs against compare compared comparing comparison beside next-to than
  many much long often all whole entire full everything only just alone axis value-axis along then also so s t it's here`.split(/\s+/));
/** Words for recorded rows in general. They count where a view uses them and are passed over everywhere else. */
const SOFT = new Set(["result", "value", "number", "figure", "data", "row", "record", "model", "test", "case", "made", "up"].map(stem));

type Kind = "time" | "figures" | "forecast" | "chance" | "if" | "advice" | "unit" | "form" | "market" | "period" | "without";
/**
 * Words of requests that recorded rows cannot answer, by the reason. A view can use such a word itself ("Average error by
 * method"). Then the word is taken only together with the word that stands beside it in the view.
 */
const KINDS: readonly (readonly [Kind, RegExp])[] = [
  ["market", /^(?:lives?|actual|actually|real|realtimes?|today|todays|now|current|currently|latest|historic|historical|history|bloomberg|reuters|yahoo|nasdaq|nyse|ticker|quote|quotes)$/],
  ["forecast", /^(?:forecast\w*|predict\w*|project(?:ed|ions?)|future|tomorrow|will|expect\w*|extrapolat\w*|extend\w*|beyond|outlook|upcoming)$/],
  ["figures", /^(?:averag\w*|means?|medians?|totals?|sums?|summed|cumulative|trends?|rolling|moving|smooth\w*|volatil\w*|correlat\w*|deviations?|variance|regression|growth-rate|cagr|sharpe|drawdowns?|percentiles?|quantiles?|add|added|adding|subtract\w*|divid\w*|multipl\w*|ratios?)$/],
  ["figures", /^(?:differences?|differ|gaps?|minus|plus|changes?|spreads?|increases?|decreases?)$/],
  ["chance", /^(?:probab\w*|likel\w*|chances?|odds|confiden\w*|uncertain\w*|var)$/],
  ["if", /^(?:if|suppos\w*|assum\w*|instead|higher|lower|doubl\w*|halv\w*|raised?|reduced?|stress(?:ed)?|scenario-where)$/],
  ["advice", /^(?:best|worst|better|worse|should|optimal|recommend\w*|advice|buy|sell|invest|good|bad|top|right|safe)$/],
  ["unit", /^(?:usd|eur|gbp|jpy|chf|euros?|dollars?|cents?|pounds?|sterling|yen|francs?|currenc\w*|convert\w*|percent\w*|percentage|%|€|£|\$|thousands?|millions?|billions?|bps)$/],
  ["time", /^(?:hours?|hourly|minutes?|days?|daily|weeks?|weekly|months?|monthly|quarters?|quarterly|years?|yearly|annual\w*|dates?|time)$/],
  ["form", /^(?:pie|donut|doughnut|scatter\w*|histograms?|heat|heatmaps?|candle\w*|stacked|waterfall|radar|bubbles?|treemap|box|boxplot|violin|3d|animat\w*|distributions?|map|lines?|bars?|columns?|tables?|area)$/],
  ["period", /^(?:first|second|third|last|previous|next|earlier|later|recent|half|since|before|after|until|till|between|start\w*|end\w*|early|late|\d[\d.q-]*|m-\d\d)$/],
  ["without", /^(?:without|except|excluding|exclude|no|not|hide|remove|drop|omit)$/],
];
const kindOf = (word: string): Kind | null => KINDS.find(([, words]) => words.test(word))?.[0] ?? null;
/** Kinds whose words count only beside the same neighbour as in the view: "average error" is recorded, "average cash" is not. */
const NEEDS_NEIGHBOUR = new Set<Kind | null>(["market", "figures", "chance", "if", "advice", "without"]);
const LOOSE = /^(?:differences?|differ|gaps?|minus|plus|changes?|spreads?|increases?|decreases?|history)$/;
/** Whole phrases that are refused whatever a view is called. */
const PHRASES: readonly (readonly [Kind, RegExp])[] = [
  ["if", /\bwhat if\b|\bwhat happens (?:if|when)\b/],
  ["market", /\breal[- ]time\b|\b(?:real|lives?|actual|true|current) (?:market |share |stock )?(?:data|prices?|markets?|rates?|money|customers?)\b|\bmarket data\b|\bstock market\b|\bs&p\b/],
  ["forecast", /\bnext (?:day|week|month|quarter|year|decade)s?\b|\bin (?:the )?future\b/],
  ["form", /\barea (?:chart|graph|plot)\b|\bwaterfall (?:chart|graph|plot)\b|\bbox plot\b|\blog\w* (?:scale|axis)\b|\b(?:second|two|dual|double) (?:value )?ax[ei]s\b/],
];

const MONTHS = ["jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?", "sept?(?:ember)?", "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?"];
const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’']s\b/g, "").replace(/[’']/g, "").replace(/\s+/g, " ").trim();
/** "Q1 2044" and "January 2028" as the rows write them: "2044q1" and "2028-01". A month without a year becomes "m-01". */
function dates(text: string): string {
  let found = text.replace(/\bq([1-4])(?: of)? (\d{4})\b/g, (_text, quarter, year) => `${year}q${quarter}`).replace(/(?<=\b\d{4}) (?=q[1-4]\b)/g, "");
  MONTHS.forEach((name, index) => {
    const month = String(index + 1).padStart(2, "0");
    found = found.replace(new RegExp(`\\b${name}(?: of)? (\\d{4})\\b`, "g"), (_text, year) => `${year}-${month}`);
    if (name !== "may") found = found.replace(new RegExp(`\\b${name}\\b`, "g"), `m-${month}`);
  });
  return found;
}
const TOKENS = /\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{4}q[1-4]|m-\d\d|\d+(?:\.\d+)?|[a-z]+\d*[a-z]*|[%€£$]/g;
const tokensOf = (text: string): readonly string[] => dates(plain(text)).match(TOKENS) ?? [];
const content = (text: string): readonly string[] => tokensOf(text).filter((word) => !FILLER.has(word));
const stems = (text: string): readonly string[] => content(text).map(stem);

/* ---------- what a view is called ---------- */

/** The part of a title before its colon, or before the comma where an addition such as ", by quarter" begins. A comma in a list cuts nothing. */
const shortTitle = (title: string): string =>
  title.split(/:|, (?=(?:by|compared|with|when|for|in|before|after|until|from|month by|year by|day by|line by|and (?:what|how|which|whether)|payment date by)\b)/)[0];
const hasTime = ({ order }: ChartView): boolean => ["date", "month", "quarter"].includes(order.kind) || /\b(?:week|month|quarter|year|day|time|date|step)s?\b/i.test(`${order.label} ${order.unit ?? ""}`);
function namesOf(view: ChartView) {
  const { title, series, columns, levels, order, unit } = view;
  const title_ = stems(title), labels = [...series, ...columns].map(({ label }) => stems(label));
  const about = [order.label, order.unit ?? "", unit ?? "", order.kind === "name" ? "" : order.kind, hasTime(view) ? "time" : "", isDated(view) ? "date" : "", ...levels.flatMap(({ label, unit: counted }) => [label, counted])].map(stems);
  return { title: title_, labels, about };
}
/** 0 when the title holds every word, 1 when the names of the series are needed, 2 when the order or the unit is needed. Words that no name holds are `missing`. */
function fit(view: ChartView, words: readonly string[]): Readonly<{ level: number; missing: readonly string[] }> {
  const { title, labels, about } = namesOf(view);
  const said = words.map(stem);
  const beside = (at: number, texts: readonly (readonly string[])[]) => texts.some((text) => text.some((word, place) => word === said[at]
    && ((said[at + 1] !== undefined && text[place + 1] === said[at + 1]) || (at > 0 && place > 0 && text[place - 1] === said[at - 1]))));
  const holds = (at: number, texts: readonly (readonly string[])[]) => {
    const kind = kindOf(words[at]);
    if ((NEEDS_NEIGHBOUR.has(kind) && !LOOSE.test(words[at])) || /^\d/.test(words[at])) return beside(at, texts);
    return texts.some((text) => text.includes(said[at]));
  };
  let level = 0;
  const missing = words.filter((_word, at) => {
    const place = [[title], labels, about].findIndex((texts) => holds(at, texts));
    if (place > level) level = place;
    return place < 0 && !SOFT.has(said[at]);
  });
  // A view of errors is offered only when the request asks for errors.
  if (missing.length === 0 && title.includes("error") && !said.includes("error")) return { level, missing: ["error"] };
  return { level, missing };
}

const AXIS = /^(?:by|per|each|every|over)$/;
/** The words of a text that name the time its rows go by, such as "year" in "claims by accident year". */
const timeAxes = (text: string): readonly string[] => {
  const tokens = tokensOf(text);
  return tokens.filter((word, at) => kindOf(word) === "time" && (AXIS.test(tokens[at - 1]) || (AXIS.test(tokens[at - 2]) && !FILLER.has(tokens[at - 1]) && kindOf(tokens[at - 1]) === null)));
};
/** The time words that this view cannot answer: its rows do not go by them, and its names use the word in another way. */
function lostTime(view: ChartView, request: string, words: readonly string[]): readonly string[] {
  const order = [view.order.label, view.order.unit ?? "", isDated(view) ? "date" : "", hasTime(view) ? "time" : "", ...timeAxes(view.title)].flatMap(stems), axes = timeAxes(request);
  const names = [view.title, ...[...view.series, ...view.columns].map(({ label }) => label)].map(stems), said = words.map(stem);
  return words.filter((word, at) => kindOf(word) === "time" && !order.includes(said[at]) && (axes.includes(word) || !names.some((name) => name.some((own, place) => own === said[at]
    && ((said[at + 1] !== undefined && name[place + 1] === said[at + 1]) || (at > 0 && place > 0 && name[place - 1] === said[at - 1]))))));
}
/** What a request wants counted: "frauds" in "number of frauds" and in "how many frauds". */
const countedIn = (text: string): readonly string[] => [...text.matchAll(/\b(?:numbers? of|counts? of|how many)(?: the)? ([a-z]+)/g)].map(([, word]) => word);
/** A unit that counts things, such as "payments", and not a share, a price or a measure that names them. */
const COUNTS = /^(?!.*\b(?:share|percent|times|chance|per|for|from|divided|points?|cents|error|value|price|gain|return|money|index|risk|agreement)\b)/;
const counts = (view: ChartView, thing: string): boolean =>
  [view.title, ...[...view.series, ...view.columns].map(({ label }) => label)].some((name) => countedIn(plain(name)).map(stem).includes(stem(thing)))
  || view.units.some(({ label }) => COUNTS.test(label) && stems(label).includes(stem(thing)));
/** Whether the request names only what stands behind the comma of a title, such as "the cash gap" of a forecast that missed it by most. */
function onlyAside(view: ChartView, words: readonly string[]): boolean {
  const head = new Set(stems(shortTitle(view.title))), title = new Set(stems(view.title)), own = words.filter((word) => kindOf(word) !== "time").map(stem);
  const whole = [...view.series, ...view.columns].some(({ label }) => { const name = stems(label); return name.length > 0 && name.every((word) => own.includes(word)); });
  return !whole && own.some((word) => title.has(word)) && !own.some((word) => head.has(word));
}

/* ---------- which rows and which series ---------- */

const isDated = ({ order }: ChartView) => ["date", "month", "quarter"].includes(order.kind);
/** The rows that the words name, as a ready period of the view. `null` when they name rows that the view cannot show alone. */
function periodFor(view: ChartView, tokens: readonly string[]): Readonly<{ id: string; used: readonly number[] }> | null {
  const periods = periodsOf(view);
  const sequence = (label: string) => {
    const wanted = tokensOf(label.replace(/^All: /, "").replaceAll("_", " "));
    if (wanted.length === 0) return null;
    const at = tokens.findIndex((_token, index) => wanted.every((word, place) => tokens[index + place] === word));
    return at < 0 ? null : wanted.map((_word, place) => at + place);
  };
  const named = [...periods].filter(({ label }) => !/^All \d/.test(label)).sort((a, b) => b.label.length - a.label.length)
    .flatMap(({ id, label }) => { const used = sequence(label); return used ? [{ id, used }] : []; });
  if (named.length > 0) return named[0];
  if (!isDated(view)) return { id: "all", used: [] };
  const matches = (token: string, order: string) => token.startsWith("m-") ? order.slice(4, 7) === token.slice(1) : order.toLowerCase().startsWith(token);
  const used = tokens.flatMap((token, index) => /^\d{4}(?:q[1-4]|-\d{2}(?:-\d{2})?)?$|^m-\d\d$/.test(token) ? [index] : []);
  if (used.length === 0) return { id: "all", used };
  const parts = used.map((index) => view.rows.flatMap(({ order }, row) => matches(tokens[index], order) ? [row] : []));
  if (parts.some((rows) => rows.length === 0) || parts.length > 2) return null;
  const rows = parts.flat(), first = Math.min(...rows), last = Math.max(...rows);
  if (parts.length === 1 && last - first + 1 !== rows.length) return null;
  const found = periods.find((period) => period.first === first && period.last === last);
  return found ? { id: found.id, used } : null;
}

const ONLY = /^(?:only|just|alone)$/;
/**
 * The series that the request names beside the title of the view. Null when it names none of its own: then the opening
 * ones are shown. `only` says that the request wants them alone.
 */
function seriesFor(view: ChartView, request: string): Readonly<{ series: readonly string[] | null; only: boolean }> {
  const text = ` ${tokensOf(request).join(" ")} `;
  const [title, short] = [view.title, shortTitle(view.title)].map((name) => ` ${tokensOf(name).join(" ")} `);
  let rest = text.includes(title) ? text.replace(title, " | ") : text.replace(short, " | ");
  const only = rest.split(" ").some((word) => ONLY.test(word));
  if (view.series.length < 2) return { series: null, only: false };
  // Whole names first, the longest before the others, so that a name inside a longer one is not taken twice.
  const whole = new Set([...view.series].sort((a, b) => b.label.length - a.label.length).filter(({ label }) => {
    const name = ` ${tokensOf(label).join(" ")} `;
    if (!rest.includes(name)) return false;
    rest = rest.replace(name, " | ");
    return true;
  }).map(({ id }) => id));
  // Then single words that some names hold and others do not. A name that fits less well than another one is left out.
  const said = new Set(content(rest).filter((word) => kindOf(word) !== "time").map(stem)), inTitle = new Set(stems(view.title));
  const labels = view.series.map(({ label }) => stems(label));
  const hits = labels.map((label) => new Set(label.filter((word) => said.has(word) && !labels.every((other) => other.includes(word)))));
  const named = hits.flatMap((own, at) => own.size > 0 && !hits.some((other) => other.size > own.size && [...own].every((word) => other.has(word))) ? [at] : []);
  // A word that also stands in the title is a weak sign: it counts beside a clearer one, or where the request fits most of a name.
  const clear = named.some((at) => [...hits[at]].some((word) => !inTitle.has(word)));
  const most = (at: number) => { const share = hits[at].size / labels[at].length; return whole.size > 0 ? share > 0.5 : only && share >= 0.5; };
  const found = view.series.filter(({ id }, at) => whole.has(id) || (named.includes(at) && (clear || most(at)))).map(({ id }) => id);
  return { series: found.length > 0 ? found : null, only };
}

/* ---------- refusals ---------- */

const quoted = (words: readonly string[]): string => words.map((word) => `“${word}”`).join(", ");
const unique = (items: readonly string[]): readonly string[] => [...new Set(items)];
/** The titles of the first views and how many more there are. */
function holdsOf(views: readonly ChartView[]): string {
  const shown = views.slice(0, 3).map(({ title }) => title);
  return `The rows of this model hold: ${quoted(shown)}${views.length > shown.length ? ` and ${views.length - shown.length} more in the list of views` : ""}.`;
}
const spanOf = (view: ChartView): string => {
  const { rows, order } = view;
  return order.kind === "name" || rows.some(({ name }) => name !== undefined) ? `${rows.length} rows by ${order.label.toLowerCase()}`
    : `${order.label.toLowerCase()} ${rows[0].order} to ${rows.at(-1)!.order}`;
};
const periodSentence = (view: ChartView): string => {
  const parts = periodsOf(view);
  return parts.length === 1 ? `“${view.title}” has one set of rows, ${spanOf(view)}, and is always shown whole.`
    : `“${view.title}” can show ${spanOf(view)}, or one of these: ${parts.slice(1).map(({ label }) => label.replaceAll("_", " ")).join(", ")}.`;
};
function reasonFor(kind: Kind, views: readonly ChartView[]): string {
  switch (kind) {
    case "time": case "period": return `The rows can be cut only where the record cuts them, and rows are never added together or split. They hold: ${unique(views.map(spanOf)).slice(0, 4).join("; ")}. To read one row, use “Previous” and “Next” below a chart.`;
    case "figures": return "The word matcher does not work out averages, totals, trends, differences or any other new figure. A chart shows recorded values only.";
    case "forecast": return "Nothing is forecast here. The rows end where the recorded test ended, and nothing later is calculated.";
    case "chance": return "The word matcher does not work out probabilities, risks or ranges. A chart shows recorded values only.";
    case "if": return "A request cannot change an input or try another assumption. The rows come from tests that have already run.";
    case "advice": return "The word matcher does not judge what is good or best, and nothing here is advice. A chart shows recorded values only.";
    case "unit": return `Values are shown in their recorded unit and are never converted. The units here are: ${unique(views.flatMap(({ units }) => units.map(({ label }) => label))).slice(0, 5).join("; ")}.`;
    case "form": return "That form is not offered. A recorded view is drawn as lines or as bars, as its rows allow, and every view can be read as a table.";
    case "market": return `There is no market data and no live data here, only the rows of recorded tests. Their data label: ${unique(views.map(({ data }) => data.label)).join("; ")}.`;
    case "without": return "The word matcher cannot leave something out. Name what you want to see, or untick a name under “Shown here”.";
  }
}

/* ---------- the matcher ---------- */

const FORM = /\b(?:as )?(?:an? )?(line|bar|column)s? (?:chart|graph|plot)s?\b|\bas (?:an? )?(line|bar|column)s?\b/;
const TABLE = /\b(?:as|in) (?:an? |the )?table\b|\btable of\b|^(?:the )?table\b/;
const FITTED = /\b(?:with |on )?(?:an? |the )?(?:fitted|fit)(?: value)? axis\b|\bfit(?:ted)? to (?:the )?values\b|\bzoom(?:ed)?(?: in)?\b|\bclose-?up\b|\bfitted\b/;
const ZERO = /\b(?:with )?(?:an? |the )?(?:value )?axis (?:starting |that starts )?(?:from|at) zero\b|\bfrom zero\b|\bstart(?:ing|s)? (?:from|at) zero\b/;

/** What a view shows before anybody chooses, as a proposal. */
export const proposeView = (view: ChartView): ChartProposal => ({ ok: true, view, choice: openingChoice(view), show: view.form === "table" ? "table" : "chart" });

/** The recorded view that a typed request asks for, or the reason why there is none. `views` are the views of one model and never empty. */
export function askForChart(request: string, views: readonly ChartView[]): ChartAnswer {
  const refuse = (reason: string, offers: readonly ChartView[] = []): ChartRefusal => ({ ok: false, reason, holds: holdsOf(views), offers });
  let text = plain(request.slice(0, REQUEST_LENGTH));
  if (!/[a-z\d]/.test(text)) return refuse("Type what you want to see first.");
  for (const [kind, phrase] of PHRASES) if (phrase.test(text)) return refuse(reasonFor(kind, views));

  // What the request says about the look comes out first, so that the rest is about the rows.
  const cut = (pattern: RegExp) => { const found = pattern.exec(text); if (found) text = `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.trim(); return found; };
  const fitted = cut(FITTED) !== null, zero = cut(ZERO) !== null, asTable = cut(TABLE) !== null, drawn = cut(FORM);
  if (fitted && zero) return refuse("The value axis can start at zero or fit the values, not both. Name one.");
  const tokens = tokensOf(text);
  if (!tokens.some((token) => !FILLER.has(token) && !SOFT.has(stem(token))) && views.length > 1) return refuse("Name what you want to see. Every word of that request fits all views.");

  const things = countedIn(text);
  const read = views.map((view) => {
    const period = periodFor(view, tokens);
    // Words that name rows of this view are read. A date that names no rows of it is not a word that the matcher does not know.
    const words = tokens.filter((token, index) => !FILLER.has(token) && !period?.used.includes(index) && !(period === null && /^\d{4}\b|^m-/.test(token)));
    const { level, missing } = fit(view, words);
    return { view, period, words, level, missing: unique([...missing, ...lostTime(view, text, words)]), counted: things.every((thing) => counts(view, thing)) };
  });
  let found = read.filter(({ view, words, missing, counted }) => missing.length === 0 && counted && !onlyAside(view, words));
  const asked = tokens.filter((token) => !FILLER.has(token) && !SOFT.has(stem(token)));
  if (found.length > 0 && views.length > 1 && asked.length > 0 && asked.every((token) => kindOf(token) !== null && !/^\d/.test(token) && kindOf(token) !== "time" && !LOOSE.test(token))) found = [];
  if (found.length === 0) {
    const unknown = unique(tokens.filter((token) => read.every(({ words, missing }) => words.includes(token) && missing.includes(token))));
    const kinds = (unknown.length > 0 ? unknown : tokens).map(kindOf), kind = KINDS.find(([name]) => kinds.includes(name))?.[0];
    const strange = unknown.filter((token) => kindOf(token) === null);
    // One word of a long row name does not name the row.
    const rowNamed = strange.length > 0 && kind === undefined && views.some((view) => view.rows.some((row) => { const name = stems(orderText(row)); return strange.every((token) => name.includes(stem(token))) && strange.length * 2 >= name.length; }));
    if (rowNamed) return refuse("A chart shows every row of its period, so one row cannot be drawn alone. Open the view and step to the row with “Previous” and “Next”, or read it in the table.");
    const aside = unknown.length === 0 && asked.length > 1 && read.find(({ view, words, missing }) => missing.length === 0 && onlyAside(view, words));
    if (aside) return refuse(`“${aside.view.title}” names these words, but its rows show something else.`);
    if (kind !== undefined) return refuse(reasonFor(kind, views));
    if (things.length > 0 && !read.some(({ counted }) => counted)) return refuse(`No recorded view counts this: ${quoted(unique(things))}.`);
    if (strange.length > 0) return refuse(`These words match nothing in the recorded rows: ${quoted(strange.slice(0, 4))}.`);
    return refuse("No single view holds all of these words. One chart shows one view, and two views are not drawn together.");
  }
  // A whole title wins over a view that only shares its words. Then a match in the title wins over one in the names of the series.
  const said = stems(text);
  const titled = found.filter(({ view }) => stems(view.title).every((word) => said.includes(word)));
  const length = Math.max(0, ...titled.map(({ view }) => stems(view.title).length));
  if (titled.length > 0) found = titled.filter(({ view }) => stems(view.title).length === length);
  const level = Math.min(...found.map((item) => item.level));
  found = found.filter((item) => item.level === level);
  if (found.length > 1) return refuse(`That request fits ${found.length} views. Choose the one that you mean.`, found.map(({ view }) => view));

  const [{ view, period }] = found;
  if (period === null) return refuse(periodSentence(view));
  const bars = drawn !== null && !(drawn[1] ?? drawn[2]).startsWith("line");
  if (drawn && view.form !== (bars ? "bars" : "line")) return refuse(view.form === "table" ? `“${view.title}” is a table only, because its columns have different units.`
    : `“${view.title}” is drawn as ${view.form === "line" ? "lines, because its rows have an order" : "bars, because its rows are separate cases or steps"}. It cannot be drawn as ${bars ? "bars" : "lines"}.`);
  if (fitted && !scalesOf(view).includes("fit")) return refuse(view.form === "table" ? `“${view.title}” is a table and has no value axis.` : `“${view.title}” is drawn as bars. Bars always start at zero, because their length is the value.`);
  const { series, only } = seriesFor(view, text);
  if (only && series === null) return refuse(`The word matcher cannot tell what to show alone. “${view.title}” holds: ${view.series.map(({ label }) => label).join("; ")}.`);
  const opening = openingChoice(view);
  return { ok: true, view, show: asTable || view.form === "table" ? "table" : "chart", choice: { series: series ?? opening.series, period: period.id, scale: fitted ? "fit" : "zero" } };
}

/* ---------- examples ---------- */

/**
 * Three requests that work for this model, each of another kind and about another view as far as the model has them. Every
 * example is tried with the matcher, so none is printed that would be refused.
 */
export function exampleRequests(views: readonly ChartView[]): readonly string[] {
  const nameOf = (view: ChartView): string | null => [shortTitle(view.title), view.title].find((name) => {
    const answer = askForChart(name, views);
    return answer.ok && answer.view === view && answer.choice.series.join() === openingChoice(view).series.join();
  }) ?? null;
  const named = views.flatMap((view) => { const name = nameOf(view); return name === null ? [] : [{ view, name }]; });
  const works = (request: string, view: ChartView, choice: Partial<ChartChoice>, show?: "table") => {
    const answer = askForChart(request, views), wanted = { ...openingChoice(view), ...choice };
    return answer.ok && answer.view === view && answer.choice.series.join() === wanted.series.join() && answer.choice.period === wanted.period && answer.choice.scale === wanted.scale && (show === undefined || answer.show === show);
  };
  const table = ({ view, name }: (typeof named)[number]) => works(`${name}, as a table`, view, {}, "table") ? `${name}, as a table` : null;
  const plain = ({ name }: (typeof named)[number]) => name;
  const kinds: readonly ((item: (typeof named)[number]) => string | null)[] = [
    ({ view, name }) => scalesOf(view).length > 1 && works(`${name}, fitted axis`, view, { scale: "fit" }) ? `${name}, fitted axis` : null,
    ({ view, name }) => {
      const period = periodsOf(view)[1], request = period && `${name}, ${period.label.replaceAll("_", " ")}`;
      return period && works(request, view, { period: period.id }) ? request : null;
    },
    ({ view, name }) => view.series.length < 2 ? null : [...view.series].sort((a, b) => Number(b.role === "result") - Number(a.role === "result")).map(({ id, label }) => ({ id, request: `${name}: ${label}` }))
      .find(({ id, request }) => request.length <= REQUEST_LENGTH && works(request, view, { series: [id] }))?.request ?? null,
    (item) => item.view.form === "table" ? null : table(item),
    plain, plain, plain,
    // Only a model with too few views reaches this one: a view that is always a table needs no request for a table.
    table,
  ];
  const found: { view: ChartView; request: string }[] = [];
  for (const fresh of [true, false]) for (const kind of kinds) {
    if (found.length === 3) break;
    const options = named.filter(({ view }) => !fresh || !found.some((item) => item.view === view))
      .flatMap((item) => { const request = kind(item); return request === null || found.some((other) => other.request === request) ? [] : [{ view: item.view, request }]; });
    const shortest = options.sort((a, b) => a.request.length - b.request.length)[0];
    if (shortest) found.push(shortest);
  }
  return found.map(({ request }) => request);
}
